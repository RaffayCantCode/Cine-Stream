"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { mutate } from "swr";
import { CinemaPlayer, type CinemaPlayerMetadata } from "@/components/player/CinemaPlayer";
import { ServerOption } from "@/components/player/ServerSelectorModal";
import { DrawerSeason } from "@/components/player/EpisodeDrawer";
import { getStreamingSources, StreamingSource } from "@/lib/streaming-fetch";
import { fetchSourceConfig, SOURCE_TAG_LABELS, type SourceTag, type SourceConfigEntry, type SourceCategory } from "@/lib/streaming-config";
import { fetchJson } from "@/lib/utils";
import { NativeHlsPlayer } from "@/components/player/NativeHlsPlayer";
import { declarePageReady } from "@/lib/pageLoad";
import { markEpisodesWatchedUpTo, getSiteSettings } from "@/lib/user-settings";
import { MOVIE_TV_EMBED_ORIGINS, preconnectEmbedOrigins, prewarmEmbedOrigins } from "@/lib/embed-warmup";

interface Episode {
  id: number;
  episode_number: number;
  season_number: number;
  name: string;
  overview?: string;
  still_path?: string | null;
  air_date?: string;
  runtime?: number;
  vote_average?: number;
}

interface Season {
  id: number;
  season_number: number;
  name: string;
  episodes?: Episode[];
}

interface TvShow {
  id: number;
  name: string;
  tagline?: string;
  overview: string;
  backdrop_path?: string;
  poster_path?: string;
  vote_average?: number;
  vote_count?: number;
  first_air_date?: string;
  number_of_seasons?: number;
  seasons?: Season[];
}

interface WatchTvClientProps {
  showId: number;
  seasonNumber: number;
  episodeNumber: number;
}

export default function WatchTvClient({ showId, seasonNumber, episodeNumber }: WatchTvClientProps) {
  const router = useRouter();
  const { data: session } = useSession();

  useEffect(() => {
    if (getSiteSettings().playerStyle === "inline") {
      router.replace(`/tv/${showId}?season=${seasonNumber}&episode=${episodeNumber}&autoplay=1`);
    }
  }, [showId, seasonNumber, episodeNumber, router]);

  const [show, setShow] = useState<TvShow | null>(null);
  const [seasonData, setSeasonData] = useState<Season | null>(null);
  const [allSeasonsData, setAllSeasonsData] = useState<DrawerSeason[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [sourceConfig, setSourceConfig] = useState<SourceConfigEntry[] | null>(null);

  useEffect(() => {
    fetchSourceConfig().then((cfg) => {
      if (cfg?.movie) setSourceConfig(cfg.movie);
    });

    const handleUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<Record<SourceCategory, SourceConfigEntry[]>>;
      if (customEvent.detail?.movie) {
        setSourceConfig(customEvent.detail.movie);
      } else {
        fetchSourceConfig(true).then((cfg) => {
          if (cfg?.movie) setSourceConfig(cfg.movie);
        });
      }
    };

    window.addEventListener("cinestream_streaming_sources_updated", handleUpdate);
    return () => {
      window.removeEventListener("cinestream_streaming_sources_updated", handleUpdate);
    };
  }, []);

  const sources = useMemo(() => {
    const base = getStreamingSources("tv", showId, seasonNumber, episodeNumber);
    if (!sourceConfig || sourceConfig.length === 0) {
      return base.map((s, idx) => ({ ...s, name: `Source ${idx + 1}` }));
    }
    const byType = new Map(base.map((s) => [s.type, s]));
    const ordered: StreamingSource[] = [];
    sourceConfig.forEach((entry) => {
      const key = entry.key === "vixsrc" || entry.key === "vidlove" || entry.key === "bingr" ? "vidbolt" : entry.key;
      const src = byType.get(key);
      if (src && !ordered.some((o) => o.type === src.type)) {
        ordered.push({
          ...src,
          tag: entry.tag,
          quality: (SOURCE_TAG_LABELS[entry.tag] as any) || src.quality,
        });
      }
    });
    base.forEach((s) => {
      if (!ordered.some((o) => o.type === s.type)) ordered.push(s);
    });

    // Guarantee EmbedMaster is Source 1, VidBolt is Source 2, and Vidy is Source 3
    const emIdx = ordered.findIndex((s) => s.type === "embedmaster");
    if (emIdx > 0) {
      const [em] = ordered.splice(emIdx, 1);
      ordered.unshift(em);
    }
    const vidboltIdx = ordered.findIndex((s) => s.type === "vidbolt");
    if (vidboltIdx !== -1 && vidboltIdx !== 1) {
      const [bolt] = ordered.splice(vidboltIdx, 1);
      ordered.splice(1, 0, bolt);
    }
    const vidyIdx = ordered.findIndex((s) => s.type === "vidy");
    if (vidyIdx !== -1 && vidyIdx !== 2) {
      const [vidy] = ordered.splice(vidyIdx, 1);
      ordered.splice(2, 0, vidy);
    }

    return ordered.map((s, index) => ({
      ...s,
      name: `Source ${index + 1}`,
    }));
  }, [showId, seasonNumber, episodeNumber, sourceConfig]);

  // Dismiss any incoming navigation loader immediately upon watch page hydration
  useEffect(() => {
    declarePageReady();
  }, []);

  const [activeSource, setActiveSource] = useState<StreamingSource>(() => {
    const base = getStreamingSources("tv", showId, seasonNumber, episodeNumber);
    return base[0] || {
      url: `https://embedmaster.link/v29psuwudy778gxesg/tv/${showId}/${seasonNumber}/${episodeNumber}`,
      name: "Source 1",
      type: "embedmaster",
      quality: "Best",
      tag: "best",
    };
  });

  const userSelectedTypeRef = useRef<string | null>(null);
  const [switchNonce, setSwitchNonce] = useState(0);

  // Reset per-show source selection override when navigating to a different show
  useEffect(() => {
    userSelectedTypeRef.current = null;
  }, [showId]);

  useEffect(() => {
    if (typeof window !== "undefined" && sources.length > 0) {
      // Preserve the user's chosen provider type across episode changes and
      // async sourceConfig updates so switching sources never snaps back.
      if (userSelectedTypeRef.current) {
        const pinned = sources.find((s) => s.type === userSelectedTypeRef.current);
        if (pinned) {
          setActiveSource((prev) =>
            prev.type === pinned.type && prev.url === pinned.url && prev.name === pinned.name
              ? prev
              : pinned
          );
          return;
        }
      }

      const urlParams = new URLSearchParams(window.location.search);
      const sourceParam = urlParams.get("source");
      // Clean up legacy global preference so new entries start fresh on Source 1
      try {
        sessionStorage.removeItem("cinestream_tv_source");
      } catch {}
      const savedSource = sessionStorage.getItem(`cinestream_tv_source_${showId}`);

      let selected: StreamingSource | undefined;
      if (sourceParam) {
        selected = sources.find((s) => s.type === sourceParam || s.name.toLowerCase() === sourceParam.toLowerCase());
        if (!selected) {
          const num = parseInt(sourceParam, 10);
          if (!isNaN(num) && num >= 1 && num <= sources.length) {
            selected = sources[num - 1];
          }
        }
      }

      if (!selected && savedSource) {
        selected = sources.find((s) => s.type === savedSource);
        if (!selected) {
          const num = parseInt(savedSource, 10);
          if (!isNaN(num) && num >= 1 && num <= sources.length) {
            selected = sources[num - 1];
          }
        }
      }

      if (!selected) {
        selected = sources[0];
      }

      setActiveSource((prev) =>
        prev.type === selected!.type && prev.url === selected!.url && prev.name === selected!.name
          ? prev
          : selected!
      );
    }
  }, [sources, showId]);

  // Cache of fetched season episode lists (per show) so switching seasons in the
  // player drawer shows episodes and doesn't refetch on every navigation.
  const seasonEpisodesCacheRef = useRef<{ showId: number; map: Map<number, Episode[]> }>({ showId, map: new Map() });
  if (seasonEpisodesCacheRef.current.showId !== showId) {
    seasonEpisodesCacheRef.current = { showId, map: new Map() };
  }

  useEffect(() => {
    let cancelled = false;
    const cache = seasonEpisodesCacheRef.current.map;

    const loadShowAndSeason = async () => {
      try {
        let activeShow = show && Number(show.id) === Number(showId) ? show : null;
        if (!activeShow) {
          try {
            const cached = sessionStorage.getItem(`cinestream_tv_${showId}`);
            if (cached) {
              activeShow = JSON.parse(cached);
              setShow(activeShow);
            }
          } catch {}
        }
        if (!activeShow) {
          activeShow = await fetchJson<TvShow>(`/api/tmdb/tv/${showId}`);
          if (cancelled) return;
          setShow(activeShow);
          if (activeShow) {
            try {
              sessionStorage.setItem(`cinestream_tv_${showId}`, JSON.stringify(activeShow));
            } catch {}
          }
        }

        let activeSeason: Season | null =
          seasonData && (seasonData.season_number == null || seasonData.season_number === seasonNumber)
            ? seasonData
            : null;
        if (!activeSeason) {
          if ((activeShow as any)?._initialSeasonNum === seasonNumber && (activeShow as any)?._initialSeasonData) {
            activeSeason = (activeShow as any)._initialSeasonData;
          } else if (cache.has(seasonNumber)) {
            activeSeason = { id: 0, season_number: seasonNumber, name: `Season ${seasonNumber}`, episodes: cache.get(seasonNumber) };
          } else {
            activeSeason = await fetchJson<Season>(`/api/tmdb/tv/${showId}/season/${seasonNumber}`).catch(() => null);
          }
          if (cancelled) return;
          if (activeSeason) setSeasonData(activeSeason);
        }
        if (activeSeason?.episodes?.length) cache.set(seasonNumber, activeSeason.episodes);

        // Preload all seasons summary for EpisodeDrawer
        if (activeShow?.seasons) {
          const drawerSeasons = activeShow.seasons.filter((s) => s.season_number > 0);
          const buildSeasons = (): DrawerSeason[] =>
            drawerSeasons.map((s) => ({
              id: s.id,
              season_number: s.season_number,
              name: s.name || `Season ${s.season_number}`,
              episodes: cache.get(s.season_number) || [],
            }));
          setAllSeasonsData(buildSeasons());

          // Fetch episode lists for the remaining seasons in the background
          // (adjacent seasons first so prev/next season navigation works quickly).
          const missing = drawerSeasons
            .map((s) => s.season_number)
            .filter((n) => !cache.has(n))
            .sort((a, b) => Math.abs(a - seasonNumber) - Math.abs(b - seasonNumber));

          const CONCURRENCY = 3;
          let cursor = 0;
          const worker = async () => {
            while (!cancelled && cursor < missing.length) {
              const n = missing[cursor++];
              const data = await fetchJson<Season>(`/api/tmdb/tv/${showId}/season/${n}`).catch(() => null);
              if (cancelled) return;
              if (data?.episodes) {
                cache.set(n, data.episodes);
                setAllSeasonsData(buildSeasons());
              }
            }
          };
          await Promise.all(Array.from({ length: Math.min(CONCURRENCY, missing.length) }, worker));
        }
      } catch (err) {
        if (!cancelled && !show) {
          setError(err instanceof Error ? err.message : "Failed to load TV show");
        }
      }
    };

    loadShowAndSeason();
    return () => {
      cancelled = true;
    };
  }, [showId, seasonNumber, episodeNumber]);

  const currentEpisodeData = useMemo(() => {
    return seasonData?.episodes?.find((e) => e.episode_number === episodeNumber);
  }, [seasonData, episodeNumber]);

  // Client navigations skip blocking metadata generation, so keep the tab title
  // in sync with the show name once details arrive.
  useEffect(() => {
    if (!show?.name) return;
    document.title = `Watch ${show.name} S${seasonNumber} E${episodeNumber} | Cine-Stream`;
  }, [show, seasonNumber, episodeNumber]);

  // ── Reliably record watch history in Database and localStorage cache on every episode change ──
  useEffect(() => {
    if (!show || !showId) return;

    const numericShowId = Number(show.id || showId);
    const payload = {
      mediaId: numericShowId,
      mediaType: "tv" as const,
      title: show.name,
      posterPath: show.poster_path ?? null,
      backdropPath: show.backdrop_path ?? null,
      season: seasonNumber,
      episode: episodeNumber,
      episodeName: currentEpisodeData?.name || `Episode ${episodeNumber}`,
    };

    // 1. Optimistically update localStorage cache & SWR for Continue Watching with 0ms delay
    try {
      const saved = localStorage.getItem("cinestream_cw_cache");
      const parsed = saved ? JSON.parse(saved) : { items: [] };
      const items: any[] = Array.isArray(parsed.items) ? parsed.items : [];

      const updatedItem = {
        id: numericShowId,
        mediaId: numericShowId,
        mediaType: "tv" as const,
        title: show.name,
        posterPath: show.poster_path ?? null,
        backdropPath: show.backdrop_path ?? null,
        season: seasonNumber,
        episode: episodeNumber,
        episodeName: currentEpisodeData?.name || `Episode ${episodeNumber}`,
        watchedAt: new Date().toISOString(),
      };

      const filtered = items.filter(
        (it) => !(Number(it.mediaId) === numericShowId && it.mediaType === "tv")
      );
      filtered.unshift(updatedItem);
      const nextItems = filtered.slice(0, 30);
      localStorage.setItem(
        "cinestream_cw_cache",
        JSON.stringify({ items: nextItems, cachedAt: Date.now() })
      );
      mutate("/api/watch-history", { items: nextItems }, false);
      window.dispatchEvent(new Event("cinestream_watch_history_updated"));

      // Also update active tv tracker for the details page
      localStorage.setItem(
        "cinestream_active_tv_show",
        JSON.stringify({
          id: String(numericShowId),
          mediaId: numericShowId,
          title: show.name,
          season: seasonNumber,
          episode: episodeNumber,
        })
      );
      markEpisodesWatchedUpTo("tv", numericShowId, episodeNumber, seasonNumber);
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
  }, [show, showId, seasonNumber, episodeNumber, currentEpisodeData?.name]);

  const handleSelectEpisode = useCallback(
    (newSeason: number, newEpisode: number) => {
      if (show) {
        const numericShowId = Number(show.id || showId);
        const targetSeasonEps =
          allSeasonsData.find((s) => Number(s.season_number) === Number(newSeason))?.episodes ||
          (Number(seasonData?.season_number) === Number(newSeason) ? seasonData?.episodes : []) ||
          [];
        const targetEpData = targetSeasonEps.find(
          (e) => Number(e.episode_number) === Number(newEpisode)
        );
        const epTitle = targetEpData?.name || `Episode ${newEpisode}`;

        const payload = {
          mediaId: numericShowId,
          mediaType: "tv" as const,
          title: show.name,
          posterPath: show.poster_path ?? null,
          backdropPath: show.backdrop_path ?? null,
          season: newSeason,
          episode: newEpisode,
          episodeName: epTitle,
        };

        try {
          const saved = localStorage.getItem("cinestream_cw_cache");
          const parsed = saved ? JSON.parse(saved) : { items: [] };
          const items: any[] = Array.isArray(parsed.items) ? parsed.items : [];

          const updatedItem = {
            id: numericShowId,
            mediaId: numericShowId,
            mediaType: "tv" as const,
            title: show.name,
            posterPath: show.poster_path ?? null,
            backdropPath: show.backdrop_path ?? null,
            season: newSeason,
            episode: newEpisode,
            episodeName: epTitle,
            watchedAt: new Date().toISOString(),
          };

          const filtered = items.filter(
            (it) => !(Number(it.mediaId) === numericShowId && it.mediaType === "tv")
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
            "cinestream_active_tv_show",
            JSON.stringify({
              id: String(numericShowId),
              mediaId: numericShowId,
              title: show.name,
              season: newSeason,
              episode: newEpisode,
            })
          );
          markEpisodesWatchedUpTo("tv", numericShowId, newEpisode, newSeason);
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
      const sourceType = activeSource.type || "embedmaster";
      router.push(`/watch/tv/${showId}/${newSeason}/${newEpisode}?source=${encodeURIComponent(sourceType)}`);
    },
    [router, show, showId, sources, activeSource.type, allSeasonsData, seasonData]
  );

  // Preconnect & pre-warm embed domains early for lightning-fast, reliable iframe startup
  useEffect(() => {
    preconnectEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
    prewarmEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
  }, []);

  const posterUrl = show?.poster_path ? `https://image.tmdb.org/t/p/w500${show.poster_path}` : null;
  const backdropUrl = show?.backdrop_path ? `https://image.tmdb.org/t/p/original${show.backdrop_path}` : null;
  const year = show?.first_air_date ? show.first_air_date.slice(0, 4) : "";
  const rating = show?.vote_average ?? 0;

  const metadata: CinemaPlayerMetadata = {
    title: show?.name || "",
    episodeTitle: currentEpisodeData?.name,
    season: seasonNumber,
    episode: episodeNumber,
    year,
    rating,
    overview: currentEpisodeData?.overview || show?.overview || "",
    posterUrl,
    backdropUrl,
    backUrl: `/tv/${showId}`,
    tmdbId: showId,
  };

  const serverOptions: ServerOption[] = sources.map((s) => ({
    key: s.type,
    name: s.name,
    type: s.type,
    quality: s.quality,
    tag: s.tag as SourceTag,
  }));

  return (
    <div className="fixed inset-0 w-full h-[100dvh] bg-black text-white overflow-hidden select-none overscroll-none">
      {/* Pure Cinema Video Player with Episodes Drawer */}
      <CinemaPlayer
        metadata={metadata}
        servers={serverOptions}
        activeServer={{
          key: activeSource.type,
          name: activeSource.name,
          type: activeSource.type,
          quality: activeSource.quality,
          tag: activeSource.tag as SourceTag,
        }}
        onSelectServer={(srv) => {
          const found = sources.find((s) => s.type === srv.key || s.name === srv.name);
          if (found) {
            userSelectedTypeRef.current = found.type;
            setActiveSource(found);
            setSwitchNonce((n) => n + 1);
            if (typeof window !== "undefined") {
              try {
                sessionStorage.setItem(`cinestream_tv_source_${showId}`, found.type);
                const url = new URL(window.location.href);
                url.searchParams.set("source", found.type);
                window.history.replaceState(null, "", url.toString());
              } catch {}
            }
          }
        }}
        seasons={allSeasonsData}
        onSelectEpisode={handleSelectEpisode}
      >
        <NativeHlsPlayer
          key={`${showId}-${seasonNumber}-${episodeNumber}-${activeSource.type}-${switchNonce}`}
          mediaType="tv"
          mediaId={showId}
          season={seasonNumber}
          episode={episodeNumber}
          fallbackIframeUrl={activeSource.url}
          server={activeSource.type}
          title={`${show?.name || "CineStream"} S${seasonNumber}E${episodeNumber}`}
          poster={backdropUrl || posterUrl || undefined}
        />
      </CinemaPlayer>
    </div>
  );
}
