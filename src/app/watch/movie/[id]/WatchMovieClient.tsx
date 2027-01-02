"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { CinemaPlayer, type CinemaPlayerMetadata } from "@/components/player/CinemaPlayer";
import { ServerOption } from "@/components/player/ServerSelectorModal";
import { getStreamingSources, StreamingSource } from "@/lib/streaming-fetch";
import { fetchSourceConfig, orderMovieSources, peekCachedSourceConfig, type SourceTag, type SourceConfigEntry, type SourceCategory } from "@/lib/streaming-config";
import { fetchJson } from "@/lib/utils";
import { NativeHlsPlayer } from "@/components/player/NativeHlsPlayer";
import { declarePageReady } from "@/lib/pageLoad";
import { getSiteSettings } from "@/lib/user-settings";
import { MOVIE_TV_EMBED_ORIGINS, preconnectEmbedOrigins } from "@/lib/embed-warmup";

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
    const cached = peekCachedSourceConfig();
    if (cached?.movie) {
      setSourceConfig(cached.movie);
    }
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
    return orderMovieSources(base, sourceConfig);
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

  const [sourceResolved, setSourceResolved] = useState(false);
  const userSelectedTypeRef = useRef<string | null>(null);
  const [switchNonce, setSwitchNonce] = useState(0);

  // Reset per-movie source selection override when navigating to a different movie
  useEffect(() => {
    userSelectedTypeRef.current = null;
    setSourceResolved(false);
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
          setSourceResolved(true);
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

      const effectiveConfig = sourceConfig ?? peekCachedSourceConfig()?.movie ?? null;
      const effectiveSources = effectiveConfig
        ? orderMovieSources(getStreamingSources("movie", movieId), effectiveConfig)
        : sources;

      let selected: StreamingSource | undefined;
      if (sourceParam) {
        selected = effectiveSources.find(
          (s) => s.type === sourceParam || s.name.toLowerCase() === sourceParam.toLowerCase()
        );
        if (!selected) {
          const num = parseInt(sourceParam, 10);
          if (!isNaN(num) && num >= 1 && num <= effectiveSources.length) {
            selected = effectiveSources[num - 1];
          }
        }
      }

      if (!selected && savedSource) {
        selected = effectiveSources.find((s) => s.type === savedSource);
        if (!selected) {
          const num = parseInt(savedSource, 10);
          if (!isNaN(num) && num >= 1 && num <= effectiveSources.length) {
            selected = effectiveSources[num - 1];
          }
        }
      }

      if (!selected) {
        selected =
          effectiveSources.find((s) => s.tag !== "not_working") || effectiveSources[0];
      }

      // Lock in the initially resolved provider type so background config revalidation
      // never tears down an already-connecting stream mid-handshake (unless flagged not_working).
      if (selected && !userSelectedTypeRef.current && selected.tag !== "not_working") {
        userSelectedTypeRef.current = selected.type;
      }

      setActiveSource((prev) =>
        prev.type === selected!.type && prev.url === selected!.url && prev.name === selected!.name
          ? prev
          : selected!
      );
      setSourceResolved(true);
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

  // Preconnect embed domains early (single idempotent pass)
  useEffect(() => {
    preconnectEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
  }, []);

  const posterUrl = movie?.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : null;
  const backdropUrl = movie?.backdrop_path ? `https://image.tmdb.org/t/p/w1280${movie.backdrop_path}` : null;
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
                if (url.searchParams.has("source")) {
                  url.searchParams.delete("source");
                  window.history.replaceState(null, "", url.toString());
                }
              } catch {}
            }
          }
        }}
      >
        <NativeHlsPlayer
          key={`${movieId}-${activeSource.type}-${switchNonce}`}
          mediaType="movie"
          mediaId={movieId}
          fallbackIframeUrl={sourceResolved ? activeSource.url : undefined}
          server={activeSource.type}
          title={movie?.title || "CineStream"}
          poster={backdropUrl || posterUrl || undefined}
        />
      </CinemaPlayer>
    </div>
  );
}
