"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { mutate } from "swr";
import { CinemaPlayer, type CinemaPlayerMetadata } from "@/components/player/CinemaPlayer";
import { ServerOption } from "@/components/player/ServerSelectorModal";
import { DrawerSeason } from "@/components/player/EpisodeDrawer";
import { NativeHlsPlayer } from "@/components/player/NativeHlsPlayer";
import { usePageContentReady, declarePageReady } from "@/lib/pageLoad";
import { fetchSourceConfig, SOURCE_TAG_LABELS, type SourceConfigEntry, type SourceTag, type SourceCategory } from "@/lib/streaming-config";
import type { SeasonInfo } from "@/lib/anime-fetch";
import { markEpisodesWatchedUpTo, getSiteSettings } from "@/lib/user-settings";
import { isEpisodeUpcoming } from "@/lib/episode-availability";
import { ANIME_EMBED_ORIGINS, preconnectEmbedOrigins, prewarmEmbedOrigins } from "@/lib/embed-warmup";

function buildAnimeIframeUrl(
  provider: string,
  animeId: string,
  malId: string | null | undefined,
  episode: number,
  tmdbId?: number | null,
  tmdbSeason?: number | null,
  isMovie?: boolean,
  episodeOffset?: number | null,
  tmdbEpisode?: number | null
): string {
  const cleanNumeric = (id: string | null | undefined): string | null => {
    if (!id) return null;
    const digits = id.replace(/\D/g, "");
    return digits || null;
  };
  const primaryId = cleanNumeric(animeId) || cleanNumeric(malId) || "";
  const malClean = cleanNumeric(malId);
  const effectiveTmdbSeason = tmdbSeason || 1;
  const effectiveTmdbEpisode = tmdbEpisode != null ? tmdbEpisode : ((episode || 1) + (episodeOffset || 0));

  switch (provider) {
    case "animeplay":
    case "megaplay":
      // MegaPlay's /stream/mal/{malId} route has near-100% coverage across all seasons
      // (including sequels/recent titles where /stream/ani/{aniId} returns 410).
      if (malClean) return `https://megaplay.buzz/stream/mal/${malClean}/${episode}/sub`;
      return primaryId ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub` : "";
    case "vidnest":
      return primaryId ? `https://vidnest.fun/anime/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide` : "";
    case "embedmaster":
      if (tmdbId) {
        return isMovie
          ? `https://embedmaster.link/v29psuwudy778gxesg/movie/${tmdbId}`
          : `https://embedmaster.link/v29psuwudy778gxesg/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`;
      }
      return primaryId ? `https://vidnest.fun/animepahe/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide` : "";
    case "animepahe":
      return primaryId ? `https://vidnest.fun/animepahe/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide` : "";
    case "bingr": {
      const bingrMal = malClean || primaryId;
      if (primaryId) return `https://bingr.st/watch/anime/${primaryId}/${episode}`;
      if (bingrMal) return `https://bingr.st/watch/anime/mal-${bingrMal}/${episode}`;
      if (tmdbId) return isMovie ? `https://bingr.st/watch/movie/${tmdbId}` : `https://bingr.st/watch/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`;
      return "";
    }
    case "vidsrc":
      if (tmdbId) {
        return isMovie
          ? `https://vidsrc.sh/embed/movie/${tmdbId}`
          : `https://vidsrc.sh/embed/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`;
      }
      if (malClean) return `https://megaplay.buzz/stream/mal/${malClean}/${episode}/sub`;
      return primaryId ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub` : "";
    default:
      if (malClean) return `https://megaplay.buzz/stream/mal/${malClean}/${episode}/sub`;
      return primaryId ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub` : "";
  }
}

interface AnimeInfo {
  id: string;
  idMal?: string | null;
  name: string;
  jname?: string | null;
  poster: string;
  bannerImage?: string | null;
  format?: string | null;
  seasonYear?: number | null;
  status?: string | null;
  rating?: string | null;
  genres?: string[];
  description?: string;
  episodes?: { sub: number | null; dub: number | null };
  totalEpisodes?: number | null;
  tmdbId?: number | null;
  tmdbSeason?: number | null;
  seasonNumber?: number | null;
  episodeOffset?: number | null;
  countryOfOrigin?: string | null;
  seasons?: SeasonInfo[];
}

interface WatchAnimeClientProps {
  animeId: string;
  episodeNumber: number;
}

const DEFAULT_ANIME_SERVERS: ServerOption[] = [
  { key: "animeplay", name: "Source 1", type: "animeplay", quality: "Recommended", tag: "recommended" },
  { key: "vidnest",   name: "Source 2", type: "vidnest",   quality: "Best",        tag: "best" },
  { key: "animepahe", name: "Source 3", type: "animepahe", quality: "Good",        tag: "good" },
  { key: "embedmaster", name: "Source 4", type: "embedmaster", quality: "Good",    tag: "good" },
  { key: "vidsrc",    name: "Source 5", type: "vidsrc",    quality: "Stable",      tag: "stable" },
  { key: "bingr",     name: "Binge",    type: "bingr",     quality: "Backup",      tag: "backup" },
];

export default function WatchAnimeClient({ animeId, episodeNumber }: WatchAnimeClientProps) {
  const router = useRouter();
  const { data: session } = useSession();

  useEffect(() => {
    if (getSiteSettings().playerStyle === "inline") {
      const search = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
      const sParam = search?.get("season");
      const seasonSuffix = sParam ? `&season=${encodeURIComponent(sParam)}` : "";
      router.replace(`/anime/${animeId}?episode=${episodeNumber}${seasonSuffix}&autoplay=1`);
    }
  }, [animeId, episodeNumber, router]);

  // Keep initial SSR & client hydration state deterministic; hydrate cached anime in effect.
  const [anime, setAnime] = useState<AnimeInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sourceConfig, setSourceConfig] = useState<SourceConfigEntry[] | null>(null);

  // Dismiss any incoming navigation loader immediately upon watch page hydration
  // and preconnect/pre-warm all anime embed origins.
  useEffect(() => {
    declarePageReady();
    preconnectEmbedOrigins(ANIME_EMBED_ORIGINS);
    prewarmEmbedOrigins(ANIME_EMBED_ORIGINS);
  }, []);

  // Load and listen to streaming source configuration
  useEffect(() => {
    fetchSourceConfig().then((cfg) => {
      if (cfg?.anime) setSourceConfig(cfg.anime);
    });

    const handleUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<Record<SourceCategory, SourceConfigEntry[]>>;
      if (customEvent.detail?.anime) {
        setSourceConfig(customEvent.detail.anime);
      } else {
        fetchSourceConfig(true).then((cfg) => {
          if (cfg?.anime) setSourceConfig(cfg.anime);
        });
      }
    };

    window.addEventListener("cinestream_streaming_sources_updated", handleUpdate);
    return () => {
      window.removeEventListener("cinestream_streaming_sources_updated", handleUpdate);
    };
  }, []);

  const servers: ServerOption[] = useMemo(() => {
    if (!sourceConfig || sourceConfig.length === 0) return DEFAULT_ANIME_SERVERS;

    const byKey = new Map(DEFAULT_ANIME_SERVERS.map((s) => [s.key, s]));
    const ordered: ServerOption[] = [];

    sourceConfig.forEach((entry, idx) => {
      const base = byKey.get(entry.key);
      const tag = entry.tag as SourceTag;
      const quality = SOURCE_TAG_LABELS[tag] || "Best";
      if (base) {
        ordered.push({ ...base, name: `Source ${idx + 1}`, quality, tag });
      } else {
        ordered.push({
          key: entry.key,
          name: `Source ${idx + 1}`,
          type: entry.key,
          quality,
          tag,
        });
      }
    });

    DEFAULT_ANIME_SERVERS.forEach((s) => {
      if (!ordered.some((o) => o.key === s.key)) {
        ordered.push({ ...s, name: `Source ${ordered.length + 1}` });
      }
    });

    return ordered;
  }, [sourceConfig]);

  const [forcedSource, setForcedSource] = useState<string>("animeplay");
  usePageContentReady(!isLoading);

  // Restore current/preferred source from URL query param or sessionStorage (scoped to animeId)
  useEffect(() => {
    if (typeof window !== "undefined" && servers.length > 0) {
      const urlParams = new URLSearchParams(window.location.search);
      const sourceParam = urlParams.get("source");
      // Clean up legacy global preference so new entries start fresh on Source 1
      try {
        sessionStorage.removeItem("cinestream_anime_source");
      } catch {}
      const savedSource = sessionStorage.getItem(`cinestream_anime_source_${animeId}`);

      let resolvedKey: string | undefined;

      if (sourceParam) {
        const num = parseInt(sourceParam, 10);
        if (!isNaN(num) && num >= 1 && num <= servers.length) {
          resolvedKey = servers[num - 1].key;
        } else {
          const match = servers.find((s) => s.key === sourceParam || s.type === sourceParam || s.name.toLowerCase() === sourceParam.toLowerCase());
          if (match) resolvedKey = match.key;
        }
      }

      if (!resolvedKey && savedSource) {
        const num = parseInt(savedSource, 10);
        if (!isNaN(num) && num >= 1 && num <= servers.length) {
          resolvedKey = servers[num - 1].key;
        } else {
          const match = servers.find((s) => s.key === savedSource || s.type === savedSource);
          if (match) resolvedKey = match.key;
        }
      }

      const activeKey = resolvedKey || servers[0].key;
      setForcedSource((prev) => (prev === activeKey ? prev : activeKey));
    }
  }, [servers, animeId]);

  const handleSelectServer = useCallback((srvKey: string) => {
    setForcedSource(srvKey);
    if (typeof window !== "undefined") {
      const serverIdx = servers.findIndex((s) => s.key === srvKey);
      const sourceNum = serverIdx >= 0 ? serverIdx + 1 : 1;
      sessionStorage.setItem(`cinestream_anime_source_${animeId}`, String(sourceNum));
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("source", String(sourceNum));
        window.history.replaceState(null, "", url.toString());
      } catch {}
    }
  }, [servers, animeId]);

  useEffect(() => {
    const loadAnime = async () => {
      let hasCached = false;
      try {
        const cached = sessionStorage.getItem(`cinestream_anime_${animeId}`);
        if (cached) {
          setAnime(JSON.parse(cached));
          setIsLoading(false);
          hasCached = true;
        }
      } catch {}
      if (!hasCached) setIsLoading(true);
      try {
        const urlParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const requestedSeasonNum = urlParams ? parseInt(urlParams.get("season") || "", 10) : NaN;
        const requestedSeasonId = urlParams ? urlParams.get("seasonId") : null;

        const res = await fetch(`/api/anime/${encodeURIComponent(animeId)}`);
        if (res.ok) {
          const json = await res.json();
          const a = json?.data?.anime || json?.data;
          if (a) {
            const isChinese = a.countryOfOrigin === "CN" || /[\u4e00-\u9fa5]/.test(a.jname || "") || /[\u4e00-\u9fa5]/.test(a.name || "");
            
            let matchingSeason = a.seasons?.find((s: any) => String(s.id) === String(animeId));
            if (!matchingSeason && requestedSeasonId) {
              matchingSeason = a.seasons?.find((s: any) => String(s.id) === String(requestedSeasonId));
            }
            if ((!matchingSeason || String(matchingSeason.id) === String(a.seasons?.[0]?.id)) && !isNaN(requestedSeasonNum) && requestedSeasonNum > 0) {
              const byNum = a.seasons?.find((s: any) => {
                const sNum = s.tmdbSeasonNumber || (s.seasonLabel?.match(/season\s*(\d+)/i) ? parseInt(RegExp.$1, 10) : null);
                return sNum === requestedSeasonNum;
              });
              if (byNum) matchingSeason = byNum;
            }
            if (!matchingSeason) {
              matchingSeason = a.seasons?.[0];
            }

            const resolvedSeasonNum =
              (matchingSeason?.tmdbSeasonNumber && matchingSeason.tmdbSeasonNumber > 0 ? matchingSeason.tmdbSeasonNumber : null) ||
              (matchingSeason?.seasonLabel?.match(/season\s*(\d+)/i) ? parseInt(matchingSeason.seasonLabel.match(/season\s*(\d+)/i)![1], 10) : null) ||
              (matchingSeason?.name?.match(/season\s*(\d+)/i) ? parseInt(matchingSeason.name.match(/season\s*(\d+)/i)![1], 10) : null) ||
              (!isNaN(requestedSeasonNum) && requestedSeasonNum > 0 ? requestedSeasonNum : null) ||
              (a.seasons ? Math.max(a.seasons.findIndex((s: any) => String(s.id) === String(matchingSeason?.id || animeId)) + 1, 1) : 1) ||
              1;

            const trueEpCount = matchingSeason?.totalEpisodes || a.anime?.totalEpisodes || a.totalEpisodes || a.episodes?.sub || (Array.isArray(a.episodes) ? a.episodes.length : null);
            const resolvedSeasonId = matchingSeason?.id ? String(matchingSeason.id) : String(a.id || animeId);
            const resolvedMalId = matchingSeason?.idMal
              ? String(matchingSeason.idMal)
              : a.idMal
              ? String(a.idMal)
              : null;
            setAnime({
              ...a,
              id: resolvedSeasonId,
              idMal: resolvedMalId,
              name: a.name || a.title?.english || a.title?.romaji || a.title,
              poster: matchingSeason?.coverImage || a.poster || a.coverImage?.extraLarge || a.coverImage?.large,
              bannerImage: matchingSeason?.bannerImage || a.bannerImage || a.backdrop,
              totalEpisodes: trueEpCount,
              tmdbId: matchingSeason?.tmdbId || a.tmdbId || null,
              tmdbSeason: matchingSeason?.tmdbSeasonNumber || a.tmdbSeason || resolvedSeasonNum || 1,
              seasonNumber: resolvedSeasonNum,
              episodeOffset: matchingSeason?.episodeOffset || 0,
              countryOfOrigin: a.countryOfOrigin || (isChinese ? "CN" : null),
              seasons: a.seasons,
            });
            return;
          }
        }

        const alRes = await fetch("https://graphql.anilist.co", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: `
              query ($id: Int) {
                Media(id: $id, type: ANIME) {
                  id
                  idMal
                  title { romaji english native }
                  coverImage { extraLarge large }
                  bannerImage
                  format
                  seasonYear
                  status
                  averageScore
                  genres
                  description
                  episodes
                  countryOfOrigin
                }
              }
            `,
            variables: { id: parseInt(animeId, 10) || 0 },
          }),
        });

        if (alRes.ok) {
          const alJson = await alRes.json();
          const media = alJson?.data?.Media;
          if (media) {
            const isChinese = media.countryOfOrigin === "CN" || /[\u4e00-\u9fa5]/.test(media.title?.native || "");
            const rawTitle = media.title?.english || media.title?.romaji || media.title?.native || "";
            const titleSeasonMatch = rawTitle.match(/season\s*(\d+)/i) || rawTitle.match(/(\d+)(?:st|nd|rd|th)\s+season/i);
            const resolvedSeasonNum = !isNaN(requestedSeasonNum) && requestedSeasonNum > 0
              ? requestedSeasonNum
              : titleSeasonMatch
              ? parseInt(titleSeasonMatch[1], 10)
              : 1;

            setAnime({
              id: String(media.id),
              idMal: media.idMal ? String(media.idMal) : null,
              name: media.title.english || media.title.romaji || media.title.native,
              jname: media.title.native,
              poster: media.coverImage.extraLarge || media.coverImage.large,
              bannerImage: media.bannerImage,
              format: media.format,
              seasonYear: media.seasonYear,
              seasonNumber: resolvedSeasonNum,
              tmdbSeason: resolvedSeasonNum,
              status: media.status,
              rating: media.averageScore ? (media.averageScore / 10).toFixed(1) : undefined,
              genres: media.genres,
              description: media.description?.replace(/<[^>]*>/g, ""),
              totalEpisodes: media.episodes,
              episodes: { sub: media.episodes, dub: null },
              countryOfOrigin: media.countryOfOrigin || (isChinese ? "CN" : null),
            });
            return;
          }
        }

        throw new Error("Could not find anime info");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load anime details");
      } finally {
        setIsLoading(false);
      }
    };

    loadAnime();
  }, [animeId]);

  // ── TMDB ID Resolver for Donghua and Universal sources (Source 3 & Source 6) ──
  useEffect(() => {
    if (!anime || anime.tmdbId) return;
    const titleToSearch = anime.name || anime.jname;
    if (!titleToSearch) return;

    let isMounted = true;
    const clean = titleToSearch.replace(/\b(season|part|2nd|3rd|4th|5th|final)\b.*$/i, "").trim() || titleToSearch;

    fetch(`/api/tmdb/search?query=${encodeURIComponent(clean)}&type=tv&include_anime=true`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!isMounted || !data?.results?.length) return;
        const match = data.results.find((r: any) => r.genre_ids?.includes(16)) || data.results[0];
        if (match?.id) {
          setAnime((prev) => (prev ? { ...prev, tmdbId: match.id, tmdbSeason: 1 } : null));
        }
      })
      .catch(() => {});

    return () => { isMounted = false; };
  }, [anime?.name, anime?.jname, anime?.tmdbId]);

  // Load detailed anime episodes list with thumbnails, titles, and filler tags
  const [animeEpisodes, setAnimeEpisodes] = useState<any[]>([]);
  useEffect(() => {
    if (!animeId) return;
    const tmdbQuery = anime?.tmdbId ? `&tmdbId=${anime.tmdbId}&tmdbSeason=${anime.tmdbSeason || 1}` : "";
    const nameQuery = anime?.name ? `&seasonName=${encodeURIComponent(anime.name)}` : "";
    const totQuery = anime?.totalEpisodes ? `&totalEpisodes=${anime.totalEpisodes}` : "";
    fetch(`/api/anime/${animeId}/episodes?seasonId=${encodeURIComponent(animeId)}${tmdbQuery}${nameQuery}${totQuery}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.success && Array.isArray(json?.data?.episodes)) {
          setAnimeEpisodes(json.data.episodes);
        }
      })
      .catch(() => {});
  }, [animeId, anime?.tmdbId, anime?.tmdbSeason, anime?.name, anime?.totalEpisodes]);

  const cappedEpisodes = useMemo(() => {
    const maxEp = anime?.totalEpisodes && anime.totalEpisodes > 0 ? anime.totalEpisodes : null;
    if (!maxEp) return animeEpisodes;
    return animeEpisodes.filter((ep) => ep.episodeNum <= maxEp);
  }, [animeEpisodes, anime?.totalEpisodes]);

  const totalEps = anime?.totalEpisodes || anime?.episodes?.sub || (cappedEpisodes.length > 0 ? cappedEpisodes.length : 12);
  const ratingNum = anime?.rating ? parseFloat(anime.rating) : 0;
  const currentEpDetail = cappedEpisodes.find((e) => e.episodeNum === episodeNumber);

  // ── Reliably record watch history in Database and localStorage cache on every episode change ──
  useEffect(() => {
    if (!anime || !animeId) return;

    const currentSeasonNum = anime.seasonNumber || 1;
    const numericId = Number(anime.id) || (anime.tmdbId ? Number(anime.tmdbId) : parseInt(animeId, 10) || 0);

    const payload = {
      mediaId: numericId,
      mediaType: "anime" as const,
      title: anime.name,
      posterPath: anime.poster ?? null,
      backdropPath: anime.bannerImage ?? null,
      season: currentSeasonNum,
      episode: episodeNumber,
      episodeName: currentEpDetail?.title || `Episode ${episodeNumber}`,
    };

    // 1. Optimistically update localStorage cache & SWR for Continue Watching with 0ms delay
    try {
      const saved = localStorage.getItem("cinestream_cw_cache");
      const parsed = saved ? JSON.parse(saved) : { items: [] };
      const items: any[] = Array.isArray(parsed.items) ? parsed.items : [];

      const updatedItem = {
        id: numericId,
        mediaId: numericId,
        mediaType: "anime" as const,
        title: anime.name,
        posterPath: anime.poster ?? null,
        backdropPath: anime.bannerImage ?? null,
        season: currentSeasonNum,
        episode: episodeNumber,
        episodeName: currentEpDetail?.title || `Episode ${episodeNumber}`,
        watchedAt: new Date().toISOString(),
      };

      const filtered = items.filter(
        (it) => !(Number(it.mediaId) === numericId && it.mediaType === "anime")
      );
      filtered.unshift(updatedItem);
      const nextItems = filtered.slice(0, 30);
      localStorage.setItem(
        "cinestream_cw_cache",
        JSON.stringify({ items: nextItems, cachedAt: Date.now() })
      );
      mutate("/api/watch-history", { items: nextItems }, false);
      window.dispatchEvent(new Event("cinestream_watch_history_updated"));

      // Also update active anime tracker for the details page
      localStorage.setItem(
        "cinestream_active_anime_show",
        JSON.stringify({
          id: String(anime.id || animeId),
          mediaId: numericId,
          title: anime.name,
          season: currentSeasonNum,
          episodeNum: episodeNumber,
        })
      );
      markEpisodesWatchedUpTo("anime", String(animeId), episodeNumber, 1);
      if (anime.id && String(anime.id) !== String(animeId)) {
        markEpisodesWatchedUpTo("anime", String(anime.id), episodeNumber, currentSeasonNum);
      }
    } catch {}

    // 2. Post to database with keepalive and revalidate SWR when finished
    fetch("/api/watch-history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify(payload),
    })
      .then(() => {
        mutate("/api/watch-history");
        window.dispatchEvent(new Event("cinestream_watch_history_updated"));
      })
      .catch(() => {});
  }, [anime, animeId, episodeNumber, currentEpDetail?.title]);

  const handleSelectEpisode = useCallback(
    (newEp: number) => {
      if (anime) {
        const currentSeasonNum = anime.seasonNumber || 1;
        const numericId =
          Number(anime.id) || (anime.tmdbId ? Number(anime.tmdbId) : parseInt(animeId, 10) || 0);
        const targetEpDetail = cappedEpisodes.find((e) => Number(e.episodeNum) === Number(newEp));
        const epTitle = targetEpDetail?.title || `Episode ${newEp}`;

        const payload = {
          mediaId: numericId,
          mediaType: "anime" as const,
          title: anime.name,
          posterPath: anime.poster ?? null,
          backdropPath: anime.bannerImage ?? null,
          season: currentSeasonNum,
          episode: newEp,
          episodeName: epTitle,
        };

        try {
          const saved = localStorage.getItem("cinestream_cw_cache");
          const parsed = saved ? JSON.parse(saved) : { items: [] };
          const items: any[] = Array.isArray(parsed.items) ? parsed.items : [];

          const updatedItem = {
            id: numericId,
            mediaId: numericId,
            mediaType: "anime" as const,
            title: anime.name,
            posterPath: anime.poster ?? null,
            backdropPath: anime.bannerImage ?? null,
            season: currentSeasonNum,
            episode: newEp,
            episodeName: epTitle,
            watchedAt: new Date().toISOString(),
          };

          const filtered = items.filter(
            (it) => !(Number(it.mediaId) === numericId && it.mediaType === "anime")
          );
          filtered.unshift(updatedItem);
          const nextItems = filtered.slice(0, 30);
          localStorage.setItem(
            "cinestream_cw_cache",
            JSON.stringify({ items: nextItems, cachedAt: Date.now() })
          );
          mutate("/api/watch-history", { items: nextItems }, false);
          window.dispatchEvent(new Event("cinestream_watch_history_updated"));

          localStorage.setItem(
            "cinestream_active_anime_show",
            JSON.stringify({
              id: String(anime.id || animeId),
              mediaId: numericId,
              title: anime.name,
              season: currentSeasonNum,
              episodeNum: newEp,
            })
          );
          markEpisodesWatchedUpTo("anime", String(animeId), newEp, 1);
          if (anime.id && String(anime.id) !== String(animeId)) {
            markEpisodesWatchedUpTo("anime", String(anime.id), newEp, currentSeasonNum);
          }
        } catch {}

        // Persist immediately with keepalive so navigating away never drops the new episode
        fetch("/api/watch-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify(payload),
        })
          .then(() => {
            mutate("/api/watch-history");
            window.dispatchEvent(new Event("cinestream_watch_history_updated"));
          })
          .catch(() => {});
      }
      const serverIdx = servers.findIndex((s) => s.key === forcedSource);
      const sourceNum = serverIdx >= 0 ? serverIdx + 1 : 1;
      router.push(`/watch/anime/${animeId}/${newEp}?source=${sourceNum}`);
    },
    [router, animeId, anime, forcedSource, servers, cappedEpisodes]
  );

  const releasedEpisodeCount = useMemo(() => {
    if (cappedEpisodes.length > 0) {
      const released = cappedEpisodes.filter((ep) => ep.isReleased !== false);
      return released.length;
    }
    if (anime?.episodes?.sub && anime.episodes.sub > 0) {
      return anime.episodes.sub;
    }
    const statusStr = String(anime?.status || "").toLowerCase();
    const isOngoing =
      statusStr.includes("releasing") ||
      statusStr.includes("ongoing") ||
      statusStr.includes("airing");
    if (isOngoing) {
      return episodeNumber;
    }
    return totalEps;
  }, [cappedEpisodes, anime?.episodes?.sub, anime?.status, episodeNumber, totalEps]);

  const handleAutoNext = useCallback(() => {
    const nextEpNum = episodeNumber + 1;
    const nextEpObj = cappedEpisodes.find((e) => Number(e.episodeNum) === nextEpNum);
    if (nextEpObj) {
      if (nextEpObj.isReleased === false) return;
      if (nextEpObj.releasedDate && isEpisodeUpcoming(nextEpObj.releasedDate)) return;
      handleSelectEpisode(nextEpNum);
      return;
    }
    if (episodeNumber < releasedEpisodeCount) {
      handleSelectEpisode(nextEpNum);
    }
  }, [episodeNumber, cappedEpisodes, releasedEpisodeCount, handleSelectEpisode]);

  const metadata: CinemaPlayerMetadata = useMemo(() => {
    if (!anime) {
      return {
        title: "",
        season: 1,
        episode: episodeNumber,
        backUrl: `/anime/${animeId}`,
      };
    }
    return {
      title: anime.name,
      episodeTitle: currentEpDetail?.title || `Episode ${episodeNumber}`,
      season: 1,
      episode: episodeNumber,
      year: anime.seasonYear || "",
      rating: ratingNum > 0 ? ratingNum : undefined,
      overview: currentEpDetail?.description || anime.description,
      posterUrl: anime.poster,
      backdropUrl: anime.bannerImage || anime.poster,
      backUrl: `/anime/${animeId}`,
      tmdbId: anime.tmdbId,
    };
  }, [anime, currentEpDetail, episodeNumber, animeId, ratingNum]);

  // Client navigations skip blocking metadata generation, so keep the tab title
  // in sync with the anime name once details arrive.
  useEffect(() => {
    if (!anime?.name) return;
    document.title = `Watch ${anime.name} Ep ${episodeNumber} | Cine-Stream`;
  }, [anime, episodeNumber]);

  const drawerSeason: DrawerSeason[] = useMemo(() => {
    return [
      {
        id: 1,
        season_number: 1,
        name: "Episodes",
        episodes: cappedEpisodes.length > 0
          ? cappedEpisodes.map((ep) => ({
              id: ep.episodeId || ep.episodeNum,
              episode_number: ep.episodeNum,
              name: ep.title || `Episode ${ep.episodeNum}`,
              overview: ep.description || undefined,
              still_path: ep.thumbnail || undefined,
              isFiller: Boolean(ep.isFiller),
              runtime: ep.runtime || undefined,
              vote_average: ep.vote_average || undefined,
              air_date: ep.releasedDate || undefined,
              isReleased: ep.isReleased !== false,
            }))
          : Array.from({ length: totalEps }).map((_, idx) => ({
              id: idx + 1,
              episode_number: idx + 1,
              name: `Episode ${idx + 1}`,
              isReleased: idx + 1 <= releasedEpisodeCount,
            })),
      },
    ];
  }, [cappedEpisodes, totalEps, releasedEpisodeCount]);

  const activeIframeUrl = useMemo(() => {
    return buildAnimeIframeUrl(
      forcedSource,
      animeId || anime?.id || "",
      anime?.idMal,
      episodeNumber,
      anime?.tmdbId,
      currentEpDetail?.tmdbSeasonNumber ?? anime?.tmdbSeason,
      anime?.format === "MOVIE",
      anime?.episodeOffset,
      currentEpDetail?.tmdbEpisodeNumber
    );
  }, [forcedSource, animeId, anime, episodeNumber, currentEpDetail]);

  if (isLoading && !anime) {
    return (
      <div className="fixed inset-0 w-full h-[100dvh] bg-black flex flex-col items-center justify-center text-white space-y-4">
        <div className="w-12 h-12 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        <span className="text-xs font-bold uppercase tracking-widest text-white/60">Loading Anime Stream...</span>
      </div>
    );
  }

  if (error || !anime) {
    return (
      <div className="fixed inset-0 w-full h-[100dvh] bg-black flex flex-col items-center justify-center p-6 text-white text-center space-y-4">
        <h2 className="text-2xl font-black">Anime Unavailable</h2>
        <p className="text-sm text-white/50 max-w-md">{error || "Could not retrieve anime stream details."}</p>
        <Link href={`/anime/${animeId}`} className="px-6 py-3 rounded-2xl bg-primary text-white font-bold text-xs">
          Return to Anime Page
        </Link>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 w-full h-[100dvh] bg-black text-white overflow-hidden select-none overscroll-none">
      {/* Pure Cinema Video Player with Episodes Drawer */}
      <CinemaPlayer
        metadata={metadata}
        servers={servers}
        activeServer={servers.find((s) => s.key === forcedSource) || servers[0]}
        onSelectServer={(srv) => handleSelectServer(srv.key)}
        seasons={drawerSeason}
        onSelectEpisode={(_, ep) => handleSelectEpisode(ep)}
        isAnime={true}
      >
        <NativeHlsPlayer
          key={`${animeId}-${episodeNumber}-${forcedSource}`}
          mediaType="anime"
          mediaId={animeId}
          episode={episodeNumber}
          fallbackIframeUrl={activeIframeUrl}
          server={forcedSource}
          title={`${anime.name} - Episode ${episodeNumber}`}
          poster={anime.bannerImage || anime.poster}
        />
      </CinemaPlayer>
    </div>
  );
}
