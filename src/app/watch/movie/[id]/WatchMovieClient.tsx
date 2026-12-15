"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { CinemaPlayer, type CinemaPlayerMetadata } from "@/components/player/CinemaPlayer";
import { ServerOption } from "@/components/player/ServerSelectorModal";
import { getStreamingSources, StreamingSource } from "@/lib/streaming-fetch";
import { fetchSourceConfig, SOURCE_TAG_LABELS, type SourceTag, type SourceConfigEntry, type SourceCategory } from "@/lib/streaming-config";
import { fetchJson } from "@/lib/utils";
import { NativeHlsPlayer } from "@/components/player/NativeHlsPlayer";
import { declarePageReady } from "@/lib/pageLoad";
import { getSiteSettings } from "@/lib/user-settings";
import { MOVIE_TV_EMBED_ORIGINS, preconnectEmbedOrigins, prewarmEmbedOrigins } from "@/lib/embed-warmup";

interface Movie {
  id: number;
  title: string;
  tagline?: string;
  overview: string;
  backdrop_path?: string;
  poster_path?: string;
  vote_average?: number;
  vote_count?: number;
  release_date?: string;
  runtime?: number;
}

export default function WatchMovieClient({ movieId }: { movieId: number }) {
  const router = useRouter();
  const { data: session } = useSession();

  useEffect(() => {
    if (getSiteSettings().playerStyle === "inline") {
      router.replace(`/movie/${movieId}?autoplay=1`);
    }
  }, [movieId, router]);
  const [movie, setMovie] = useState<Movie | null>(null);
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
    const base = getStreamingSources("movie", movieId);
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
  }, [movieId, sourceConfig]);

  // Dismiss any incoming navigation loader immediately upon watch page hydration
  useEffect(() => {
    declarePageReady();
  }, []);

  const [activeSource, setActiveSource] = useState<StreamingSource>(() => {
    const base = getStreamingSources("movie", movieId);
    return base[0] || {
      url: `https://embedmaster.link/v29psuwudy778gxesg/movie/${movieId}`,
      name: "Source 1",
      type: "embedmaster",
      quality: "Best",
      tag: "best",
    };
  });

  const userSelectedTypeRef = useRef<string | null>(null);
  const [switchNonce, setSwitchNonce] = useState(0);

  // Reset per-movie source selection override when navigating to a different movie
  useEffect(() => {
    userSelectedTypeRef.current = null;
  }, [movieId]);

  useEffect(() => {
    if (typeof window !== "undefined" && sources.length > 0) {
      // If the user explicitly switched sources in this session, keep their chosen
      // provider type even if async sourceConfig arrives and re-computes `sources`.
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
        sessionStorage.removeItem("cinestream_movie_source");
      } catch {}
      const savedSource = sessionStorage.getItem(`cinestream_movie_source_${movieId}`);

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
  }, [sources, movieId]);

  useEffect(() => {
    let cancelled = false;
    const fetchMovie = async () => {
      try {
        let activeMovie = movie && Number(movie.id) === Number(movieId) ? movie : null;
        if (!activeMovie) {
          try {
            const cached = sessionStorage.getItem(`cinestream_movie_${movieId}`);
            if (cached) {
              activeMovie = JSON.parse(cached);
              if (!cancelled) setMovie(activeMovie);
            }
          } catch {}
        }
        if (!activeMovie) {
          activeMovie = await fetchJson<Movie>(`/api/tmdb/movie/${movieId}`);
          if (cancelled) return;
          setMovie(activeMovie);
        }

        // Record watch history
        if (activeMovie && !cancelled) {
          if (session?.user) {
            fetch("/api/watch-history", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                mediaId: activeMovie.id,
                mediaType: "movie",
                title: activeMovie.title,
                posterPath: activeMovie.poster_path ?? null,
                backdropPath: activeMovie.backdrop_path ?? null,
              }),
            }).catch(() => {});
          }

          // Optimistically update localStorage cache for Continue Watching & Because You Watched
          try {
            const saved = localStorage.getItem("cinestream_cw_cache");
            const parsed = saved ? JSON.parse(saved) : { items: [] };
            const items: any[] = Array.isArray(parsed.items) ? parsed.items : [];

            const updatedItem = {
              id: activeMovie.id,
              mediaId: activeMovie.id,
              mediaType: "movie",
              title: activeMovie.title,
              posterPath: activeMovie.poster_path ?? null,
              backdropPath: activeMovie.backdrop_path ?? null,
              watchedAt: new Date().toISOString(),
            };

            const filtered = items.filter((it) => !(it.mediaId === activeMovie.id && it.mediaType === "movie"));
            filtered.unshift(updatedItem);
            localStorage.setItem("cinestream_cw_cache", JSON.stringify({ items: filtered.slice(0, 30) }));
            window.dispatchEvent(new Event("cinestream_watch_history_updated"));
          } catch {}
        }
      } catch (err) {
        if (!cancelled && (!movie || Number(movie.id) !== Number(movieId))) {
          setError(err instanceof Error ? err.message : "Failed to load movie");
        }
      }
    };
    fetchMovie();
    return () => {
      cancelled = true;
    };
  }, [movieId, session]);

  // Client navigations skip blocking metadata generation, so keep the tab title
  // in sync with the movie name once details arrive.
  useEffect(() => {
    if (!movie?.title) return;
    document.title = `Watch ${movie.title} | Cine-Stream`;
  }, [movie]);

  // Preconnect & pre-warm embed domains early for lightning-fast, reliable iframe startup
  useEffect(() => {
    preconnectEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
    prewarmEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
  }, []);

  const posterUrl = movie?.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : null;
  const backdropUrl = movie?.backdrop_path ? `https://image.tmdb.org/t/p/original${movie.backdrop_path}` : null;
  const year = movie?.release_date ? movie.release_date.slice(0, 4) : "";
  const rating = movie?.vote_average ?? 0;

  const metadata: CinemaPlayerMetadata = {
    title: movie?.title || "",
    year,
    rating,
    overview: movie?.overview || "",
    posterUrl,
    backdropUrl,
    backUrl: `/movie/${movieId}`,
    tmdbId: movieId,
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
      {/* Pure Cinema Video Player */}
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
                sessionStorage.setItem(`cinestream_movie_source_${movieId}`, found.type);
                const url = new URL(window.location.href);
                url.searchParams.set("source", found.type);
                window.history.replaceState(null, "", url.toString());
              } catch {}
            }
          }
        }}
      >
        <NativeHlsPlayer
          key={`${movieId}-${activeSource.type}-${switchNonce}`}
          mediaType="movie"
          mediaId={movieId}
          fallbackIframeUrl={activeSource.url}
          server={activeSource.type}
          title={movie?.title || "CineStream"}
          poster={backdropUrl || posterUrl || undefined}
        />
      </CinemaPlayer>
    </div>
  );
}
