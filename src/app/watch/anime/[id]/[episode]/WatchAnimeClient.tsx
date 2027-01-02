"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { mutate } from "swr";
import { CinemaPlayer, type CinemaPlayerMetadata } from "@/components/player/CinemaPlayer";
import { ServerOption } from "@/components/player/ServerSelectorModal";
import { DrawerSeason } from "@/components/player/EpisodeDrawer";
import { NativeHlsPlayer } from "@/components/player/NativeHlsPlayer";
import { usePageContentReady, declarePageReady } from "@/lib/pageLoad";
import { fetchSourceConfig, peekCachedSourceConfig, SOURCE_TAG_LABELS, type SourceConfigEntry, type SourceTag, type SourceCategory } from "@/lib/streaming-config";
import type { SeasonInfo } from "@/lib/anime-fetch";
import { markEpisodesWatchedUpTo, getSiteSettings } from "@/lib/user-settings";
import { isEpisodeUpcoming } from "@/lib/episode-availability";
import { ANIME_EMBED_ORIGINS, preconnectEmbedOrigins } from "@/lib/embed-warmup";
import { buildAnimeEmbedUrls } from "@/lib/anime-embed-urls";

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
  { key: "animeplay",   name: "Source 1", type: "animeplay",   quality: "Recommended", tag: "recommended" },
  { key: "novuscloud",  name: "Source 2", type: "novuscloud",  quality: "Best",        tag: "best" },
  { key: "yenime",      name: "Source 3", type: "yenime",      quality: "Best",        tag: "best" },
  { key: "anisrc",      name: "Source 4", type: "anisrc",      quality: "Good",        tag: "good" },
  { key: "justplay",    name: "Source 5", type: "justplay",    quality: "Good",        tag: "good" },
  { key: "embedmaster", name: "Source 6", type: "embedmaster", quality: "Backup",      tag: "backup" },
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
  // and preconnect anime embed origins (single idempotent pass).
  useEffect(() => {
    declarePageReady();
    preconnectEmbedOrigins(ANIME_EMBED_ORIGINS);
  }, []);

  // Load and listen to streaming source configuration
  useEffect(() => {
    const cached = peekCachedSourceConfig();
    if (cached?.anime) {
      setSourceConfig(cached.anime);
    }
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

  const buildOrderedAnimeServers = useCallback(
    (cfg: SourceConfigEntry[] | null | undefined): ServerOption[] => {
      if (!cfg || cfg.length === 0) return DEFAULT_ANIME_SERVERS;

      const byKey = new Map(DEFAULT_ANIME_SERVERS.map((s) => [s.key, s]));
      const ordered: ServerOption[] = [];

      cfg.forEach((entry, idx) => {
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
    },
    []
  );

  const servers: ServerOption[] = useMemo(
    () => buildOrderedAnimeServers(sourceConfig),
    [sourceConfig, buildOrderedAnimeServers]
  );

  const [forcedSource, setForcedSource] = useState<string>("animeplay");
  const [sourceResolved, setSourceResolved] = useState(false);
  const [switchNonce, setSwitchNonce] = useState(0);
  const userSelectedKeyRef = useRef<string | null>(null);
  usePageContentReady(!isLoading);

  useEffect(() => {
    userSelectedKeyRef.current = null;
    setSourceResolved(false);
  }, [animeId]);

  // Restore current/preferred source from URL query param or sessionStorage (scoped to animeId)
  useEffect(() => {
    const effectiveServers = buildOrderedAnimeServers(
      sourceConfig ?? peekCachedSourceConfig()?.anime ?? null
    );
    if (typeof window !== "undefined" && effectiveServers.length > 0) {
      // Preserve explicit user choice even when async sourceConfig arrives and re-computes `servers`
      if (userSelectedKeyRef.current) {
        const pinned = effectiveServers.find((s) => s.key === userSelectedKeyRef.current);
        if (pinned) {
          setForcedSource((prev) => (prev === pinned.key ? prev : pinned.key));
          setSourceResolved(true);
          return;
        }
      }

      const urlParams = new URLSearchParams(window.location.search);
      const sourceParam = urlParams.get("source");
      if (sourceParam) {
        try {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("source");
          window.history.replaceState(null, "", cleanUrl.toString());
        } catch {}
      }
      // Clean up legacy global preference so new entries start fresh on Source 1
      try {
        sessionStorage.removeItem("cinestream_anime_source");
      } catch {}
      const savedSource = sessionStorage.getItem(`cinestream_anime_source_${animeId}`);

      let resolvedKey: string | undefined;

      if (sourceParam) {
        const match = effectiveServers.find(
          (s) =>
            s.key === sourceParam ||
            s.type === sourceParam ||
            s.name.toLowerCase() === sourceParam.toLowerCase()
        );
        if (match) {
          resolvedKey = match.key;
        } else {
          const num = parseInt(sourceParam, 10);
          if (!isNaN(num) && num >= 1 && num <= effectiveServers.length) {
            resolvedKey = effectiveServers[num - 1].key;
          }
        }
      }

      if (!resolvedKey && savedSource) {
        const match = effectiveServers.find((s) => s.key === savedSource || s.type === savedSource);
        if (match) {
          resolvedKey = match.key;
        } else {
          const num = parseInt(savedSource, 10);
          if (!isNaN(num) && num >= 1 && num <= effectiveServers.length) {
            resolvedKey = effectiveServers[num - 1].key;
          }
        }
      }

      const defaultServer =
        effectiveServers.find((s) => s.tag !== "not_working") || effectiveServers[0];
      const activeKey = resolvedKey || defaultServer.key;
      if (activeKey && !userSelectedKeyRef.current && defaultServer.tag !== "not_working") {
        userSelectedKeyRef.current = activeKey;
      }
      setForcedSource((prev) => (prev === activeKey ? prev : activeKey));
      setSourceResolved(true);
    }
  }, [servers, sourceConfig, animeId, buildOrderedAnimeServers]);

  const handleSelectServer = useCallback((srvKey: string) => {
    userSelectedKeyRef.current = srvKey;
    setForcedSource(srvKey);
    setSwitchNonce((n) => n + 1);
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(`cinestream_anime_source_${animeId}`, srvKey);
        const url = new URL(window.location.href);
        if (url.searchParams.has("source")) {
          url.searchParams.delete("source");
          window.history.replaceState(null, "", url.toString());
        }
      } catch {}
    }
  }, [animeId]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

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

        const res = await fetch(`/api/anime/${encodeURIComponent(animeId)}`, { signal: controller.signal });
        if (cancelled) return;
        if (res.ok) {
          const json = await res.json();
          if (cancelled) return;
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
          signal: controller.signal,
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
        if (cancelled) return;

        if (alRes.ok) {
          const alJson = await alRes.json();
          if (cancelled) return;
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
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load anime details");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadAnime();
    return () => {
      cancelled = true;
      controller.abort();
    };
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
    let cancelled = false;
    const controller = new AbortController();
    const tmdbQuery = anime?.tmdbId ? `&tmdbId=${anime.tmdbId}&tmdbSeason=${anime.tmdbSeason || 1}` : "";
    const nameQuery = anime?.name ? `&seasonName=${encodeURIComponent(anime.name)}` : "";
    const totQuery = anime?.totalEpisodes ? `&totalEpisodes=${anime.totalEpisodes}` : "";
    fetch(`/api/anime/${animeId}/episodes?seasonId=${encodeURIComponent(animeId)}${tmdbQuery}${nameQuery}${totQuery}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json?.success && Array.isArray(json?.data?.episodes)) {
          setAnimeEpisodes(json.data.episodes);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [animeId, anime?.tmdbId, anime?.tmdbSeason, anime?.name, anime?.totalEpisodes]);

  const cappedEpisodes = useMemo(() => {
    const maxEp = anime?.totalEpisodes && anime.totalEpisodes > 0 ? anime.totalEpisodes : null;
    if (!maxEp) return animeEpisodes;
    return animeEpisodes.filter((ep) => ep.episodeNum <= maxEp);
  }, [animeEpisodes, anime?.totalEpisodes]);

  const totalEps = anime?.totalEpisodes || anime?.episodes?.sub || (cappedEpisodes.length > 0 ? cappedEpisodes.length : 12);
  const ratingNum = anime?.rating ? parseFloat(anime.rating) : 0;
  const currentEpDetail = cappedEpisodes.find((e) => e.episodeNum === episodeNumber);

  // Deduplicate watch-history POSTs between handleSelectEpisode and the post-navigation effect
  const lastHistoryPostRef = useRef<{ key: string; ts: number }>({ key: "", ts: 0 });

  // ── Reliably record watch history in Database and localStorage cache on every episode change ──
  useEffect(() => {
    if (!anime || !animeId) return;

    const currentSeasonNum = anime.seasonNumber || 1;
    const numericId = Number(anime.id) || (anime.tmdbId ? Number(anime.tmdbId) : parseInt(animeId, 10) || 0);
    const epTitle = currentEpDetail?.title || `Episode ${episodeNumber}`;
    const historyKey = `anime:${numericId}:${currentSeasonNum}:${episodeNumber}:${epTitle}`;
    if (
      lastHistoryPostRef.current.key === historyKey &&
      Date.now() - lastHistoryPostRef.current.ts < 10_000
    ) {
      return;
    }
    lastHistoryPostRef.current = { key: historyKey, ts: Date.now() };

    const payload = {
      mediaId: numericId,
      mediaType: "anime" as const,
      title: anime.name,
      posterPath: anime.poster ?? null,
      backdropPath: anime.bannerImage ?? null,
      season: currentSeasonNum,
      episode: episodeNumber,
      episodeName: epTitle,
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
        lastHistoryPostRef.current = {
          key: `anime:${numericId}:${currentSeasonNum}:${newEp}:${epTitle}`,
          ts: Date.now(),
        };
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
      router.push(`/watch/anime/${animeId}/${newEp}`);
    },
    [router, animeId, anime, forcedSource, cappedEpisodes]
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

  const { primaryUrl: activeIframeUrl, alternateUrls: activeAlternateUrls } = useMemo(() => {
    return buildAnimeEmbedUrls({
      provider: forcedSource,
      animeId: animeId || anime?.id || "",
      malId: anime?.idMal,
      episode: episodeNumber,
      tmdbId: anime?.tmdbId,
      tmdbSeason: currentEpDetail?.tmdbSeasonNumber ?? anime?.tmdbSeason,
      isMovie: anime?.format === "MOVIE",
      episodeOffset: anime?.episodeOffset,
      tmdbEpisode: currentEpDetail?.tmdbEpisodeNumber,
    });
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
          key={`${animeId}-${episodeNumber}-${forcedSource}-${switchNonce}`}
          mediaType="anime"
          mediaId={animeId}
          episode={episodeNumber}
          fallbackIframeUrl={sourceResolved ? activeIframeUrl : undefined}
          alternateIframeUrls={activeAlternateUrls}
          server={forcedSource}
          autoUnlock={switchNonce > 0}
          title={`${anime.name} - Episode ${episodeNumber}`}
          poster={anime.bannerImage || anime.poster}
        />
      </CinemaPlayer>
    </div>
  );
}
