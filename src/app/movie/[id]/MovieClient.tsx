"use client";

import { useEffect, useState, useRef, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import dynamic from "next/dynamic";
import { Play, Star, Clock, Calendar, Film } from "lucide-react";
import { format } from "date-fns";
import { Sidebar } from "@/components/Sidebar";
import { MediaRow } from "@/components/MediaRow";
import { GridMediaCard } from "@/components/GridMediaCard";
import { CastRow } from "@/components/CastRow";
import { WatchlistButton } from "@/components/WatchlistButton";
import { CinematicHero, useCinematicHero } from "@/components/CinematicHero";
import { MediaDetailLoadingShell } from "@/components/MediaDetailLoadingShell";


import { usePageContentReady } from "@/lib/pageLoad";
import { fetchJson, peekCachedJson, shuffleArray, getRecommendationReason } from "@/lib/utils";
import { AmbientBackdropGlow } from "@/components/AmbientBackdropGlow";
import { useTheme } from "@/context/ThemeContext";
import { EndsAtBadge } from "@/components/EndsAtBadge";
import { MediaSpecsCard } from "@/components/MediaSpecsCard";
import { useSiteSettings } from "@/lib/user-settings";
import { MOVIE_TV_EMBED_ORIGINS, prewarmEmbedOrigins } from "@/lib/embed-warmup";

const VideoPlayer = dynamic(() => import("@/components/VideoPlayer").then((m) => m.VideoPlayer), { ssr: false });

function MovieHeroTrailerButton() {
  const { playTrailer, hasTrailer } = useCinematicHero();
  if (!hasTrailer) return null;
  return (
    <button
      onClick={playTrailer}
      className="flex items-center gap-2 bg-white/10 hover:bg-white/20 active:scale-95 text-white font-bold px-6 py-4 rounded-xl text-sm transition-all border border-white/15 backdrop-blur-md shadow-lg cursor-pointer"
    >
      <Film className="w-4 h-4 text-[#7288AE] shrink-0" />
      <span>Trailer</span>
    </button>
  );
}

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
  adult?: boolean;
  genres?: { id: number; name: string }[];
  credits?: { cast: { id: number; name: string; character: string; profile_path?: string }[] };
  similar?: { results: any[] };
  recommendations?: { results: any[] };
  videos?: { results: any[] };
}

interface MovieClientProps {
  initialData?: Movie | null;
  initialHidden?: boolean;
}

function cacheMovieForWatch(data: Movie) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(`cinestream_movie_${data.id}`, JSON.stringify(data));
  } catch {}
}

export default function MovieClient({ initialData, initialHidden = false }: MovieClientProps) {
  const router = useRouter();
  const params = useParams();
  const id = Number(params.id);
  const { status } = useSession();
  const initialMovie = initialData && Number(initialData.id) === id
    ? initialData
    : (typeof window !== "undefined" && id ? peekCachedJson<Movie>(`/api/tmdb/movie/${id}`) : null);
  const [movie, setMovie] = useState<Movie | null>(initialMovie);
  const [isLoading, setIsLoading] = useState(!initialMovie && !initialHidden);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("cinestream_movie_theater_mode") === "true";
      } catch {}
    }
    return false;
  });
  const [error, setError] = useState<string | null>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const { settings: siteSettings } = useSiteSettings();
  const isInlinePlayer = siteSettings.playerStyle === "inline";

  const handleToggleTheater = () => {
    setIsTheaterMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("cinestream_movie_theater_mode", String(next));
      } catch {}
      return next;
    });
  };
  const activeLogo = useMemo(() => {
    const logos = (movie as any)?.images?.logos;
    if (!logos || !Array.isArray(logos) || logos.length === 0) return null;
    const englishLogo = logos.find((l: any) => l.iso_639_1 === "en" && l.file_path);
    const nullLangLogo = logos.find((l: any) => (!l.iso_639_1 || l.iso_639_1 === "null") && l.file_path);
    const jaLogo = logos.find((l: any) => l.iso_639_1 === "ja" && l.file_path);
    const chosen = englishLogo || nullLangLogo || jaLogo || logos[0];
    return chosen?.file_path ? `https://image.tmdb.org/t/p/w500${chosen.file_path}` : null;
  }, [movie]);
  // The loading shell is already on screen; never keep the full-screen route
  // loader up while the detail API request is still in flight.
  usePageContentReady(true);

  // Client navigations skip blocking metadata generation, so keep the tab
  // title accurate once the details arrive.
  useEffect(() => {
    if (!movie?.title) return;
    const year = movie.release_date ? ` (${String(movie.release_date).slice(0, 4)})` : "";
    document.title = `${movie.title}${year} - CineStream`;
  }, [movie]);

  const { theme } = useTheme();
  const isGlobalTheme = theme === "global";

  const pageBgClass = useMemo(() => {
    switch (theme) {
      case "global":
        return "bg-[#07080d]";
      case "glass":
        return "bg-transparent";
      case "oled":
        return "bg-[#000000]";
      case "cinema":
        return "bg-[#140509]";
      case "wisteria":
        return "bg-[#0e071c]";
      case "solaris":
        return "bg-[#100b05]";
      default:
        return "bg-[#07080d]";
    }
  }, [theme]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    setIsPlaying(false);
    autoPlayHandledRef.current = false;

    const provided = initialData && Number(initialData.id) === id ? initialData : null;
    if (provided) {
      setMovie(provided);
      setError(null);
      setIsLoading(false);
      cacheMovieForWatch(provided);
      return;
    }

    if (initialHidden) {
      setMovie(null);
      setIsLoading(false);
      return;
    }

    const cached = id ? peekCachedJson<Movie>(`/api/tmdb/movie/${id}`) : null;
    if (cached && Number(cached.id) === id) {
      setMovie(cached);
      setError(null);
      setIsLoading(false);
      cacheMovieForWatch(cached);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    let preloadLink: HTMLLinkElement | null = null;

    const fetchMovie = async () => {
      setIsLoading(true);
      setMovie(null);
      setError(null);
      try {
        const data = await fetchJson<Movie>(`/api/tmdb/movie/${id}`, {
          signal: controller.signal,
        });
        if (cancelled) return;

        const backdropSrc = data.backdrop_path
          ? `https://image.tmdb.org/t/p/w1280${data.backdrop_path}`
          : null;
        // Preload backdrop immediately — starts download before React renders
        if (backdropSrc) {
          preloadLink = document.createElement("link");
          preloadLink.rel = "preload";
          preloadLink.as = "image";
          preloadLink.href = backdropSrc;
          preloadLink.fetchPriority = "high";
          document.head.appendChild(preloadLink);
        }
        setMovie(data);
        cacheMovieForWatch(data);
      } catch (error) {
        if (cancelled || controller.signal.aborted) return;
        setMovie(null);
        setError(error instanceof Error ? error.message : "Failed to fetch movie");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    fetchMovie();
    return () => {
      cancelled = true;
      controller.abort();
      if (preloadLink && preloadLink.parentNode) {
        preloadLink.parentNode.removeChild(preloadLink);
      }
    };
  }, [id, initialData, initialHidden]);

  const autoPlayHandledRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined" || !movie || status === "loading") return;
    if (autoPlayHandledRef.current) return;
    
    autoPlayHandledRef.current = true;
    const searchParams = new URLSearchParams(window.location.search);
    const autoPlay = searchParams.get("autoplay") === "1";
    
    if (autoPlay) {
      if (isInlinePlayer) {
        if (status === "authenticated") {
          fetch("/api/watch-history", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mediaId: movie.id,
              mediaType: "movie",
              title: movie.title,
              posterPath: movie.poster_path ?? null,
              backdropPath: movie.backdrop_path ?? null,
            }),
          }).catch(() => {});
        }
        setIsPlaying(true);
      } else {
        router.push(`/watch/movie/${id}`);
      }
    }
  }, [movie, id, router, status, isInlinePlayer]);

  // Prefetch watch page route & pre-warm embed origins for instant, reliable startup
  useEffect(() => {
    prewarmEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
    if (id && !isInlinePlayer) {
      router.prefetch(`/watch/movie/${id}`);
    }
  }, [id, router, isInlinePlayer]);

  // Scroll smoothly to inline player when started on details page
  useEffect(() => {
    if (!isInlinePlayer || !isPlaying) return;
    const timer = setTimeout(() => {
      playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
    return () => clearTimeout(timer);
  }, [isInlinePlayer, isPlaying]);

  const handleWatch = async () => {
    if (status === "authenticated" && movie) {
      fetch("/api/watch-history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: movie.id,
          mediaType: "movie",
          title: movie.title,
          posterPath: movie.poster_path ?? null,
          backdropPath: movie.backdrop_path ?? null,
        }),
      }).catch(() => {});

      try {
        const saved = localStorage.getItem("cinestream_cw_cache");
        const parsed = saved ? JSON.parse(saved) : { items: [] };
        const items: any[] = Array.isArray(parsed.items) ? parsed.items : [];

        const updatedItem = {
          id: movie.id,
          mediaId: movie.id,
          mediaType: "movie",
          title: movie.title,
          posterPath: movie.poster_path ?? null,
          backdropPath: movie.backdrop_path ?? null,
          watchedAt: new Date().toISOString(),
        };

        const filtered = items.filter((it) => !(it.mediaId === movie.id && it.mediaType === "movie"));
        filtered.unshift(updatedItem);
        localStorage.setItem("cinestream_cw_cache", JSON.stringify({ items: filtered.slice(0, 30) }));
        window.dispatchEvent(new Event("cinestream_watch_history_updated"));
      } catch {}
    }

    if (isInlinePlayer) {
      setIsPlaying(true);
      setTimeout(() => {
        playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
      return;
    }

    router.push(`/watch/movie/${id}`);
  };


  if (isLoading) {
    return <MediaDetailLoadingShell mediaType="movie" />;
  }

  if (!movie || (movie as any).isHidden) {
    return (
      <div className="min-h-screen bg-background text-foreground pb-24">
        <Sidebar />
        <main className="w-full">
          <div className="pt-24 px-6 md:px-12 w-full">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-white/80 max-w-lg mx-auto text-center space-y-3">
              <div className="text-xl font-bold text-white">Title Unavailable</div>
              <p className="text-sm text-zinc-400">
                This title is currently not available to view. Please check back later or browse other titles.
              </p>
              <div className="pt-2">
                <Link href="/" className="inline-flex px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow">
                  Browse Catalog
                </Link>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const backdropUrl = movie.backdrop_path
    ? `https://image.tmdb.org/t/p/w1280${movie.backdrop_path}`
    : null;
  const posterUrl = movie.poster_path
    ? `https://image.tmdb.org/t/p/w342${movie.poster_path}`
    : null;

  const score = movie.vote_average ?? 0;
  const scoreColor =
    score >= 7.5 ? "text-emerald-400" : score >= 5 ? "text-amber-400" : "text-red-400";

  const trailerId = movie.videos?.results?.find((v: any) => v.type === "Trailer" && v.site === "YouTube")?.key;
  const ambientBackdrop = backdropUrl || (movie.poster_path ? `https://image.tmdb.org/t/p/w1280${movie.poster_path}` : null);

  return (
    <div className={`relative min-h-screen ${pageBgClass} text-foreground pb-24 overflow-x-clip transition-colors duration-500`}>
      {/* Ambient Backdrop Glow - changes background color according to media backdrop colors (global theme only) */}
      <AmbientBackdropGlow backdropUrl={ambientBackdrop} />

      <Sidebar />

      <main className="relative z-10 w-full bleed-header">
        <CinematicHero
          backdropPath={movie.backdrop_path || movie.poster_path}
          trailerId={trailerId}
          title={movie.title}
          theme="movie"
        >
          <div className="pb-4 md:pb-8 px-4 sm:px-6 md:px-10 lg:px-12 xl:px-14 w-full flex flex-col md:flex-row gap-6 md:gap-8 items-start md:items-center">
          {posterUrl && (
            <div
              className="hidden md:block shrink-0"
            >
              <img
                src={posterUrl}
                alt={movie.title}
                className="w-44 sm:w-48 md:w-52 lg:w-60 rounded-2xl shadow-2xl ring-1 ring-white/10 aspect-[2/3] object-cover"
                fetchPriority="high"
                decoding="async"
                width={320}
                height={480}
              />
            </div>
          )}

          <div className="flex-1 space-y-3 sm:space-y-3.5 w-full">
            <div>
              {activeLogo ? (
                <div className="mb-4 sm:mb-5 max-w-[280px] sm:max-w-[340px] md:max-w-[420px] lg:max-w-[480px]">
                  <img
                    src={activeLogo}
                    alt={movie.title}
                    className="max-h-20 sm:max-h-24 md:max-h-28 lg:max-h-32 w-auto object-contain object-left drop-shadow-[0_4px_24px_rgba(0,0,0,0.95)]"
                  />
                </div>
              ) : (
                <h1 className="font-black text-2xl sm:text-4xl md:text-5xl lg:text-6xl text-white leading-tight tracking-tight mb-1">
                  {movie.title}
                </h1>
              )}
              {movie.tagline && (
                <p className="text-red-400 font-bold italic text-xs sm:text-sm md:text-base tracking-wide drop-shadow-[0_2px_12px_rgba(239,68,68,0.4)]">
                  {movie.tagline}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3.5 text-sm sm:text-base font-extrabold">
              {score > 0 && movie.vote_count && movie.vote_count > 20 && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-400 font-black shadow-sm text-sm sm:text-base">
                  <Star className="w-4 h-4 sm:w-4.5 sm:h-4.5 fill-current text-emerald-400" />
                  <span className="tracking-tight">{score.toFixed(1)}</span>
                  <span className="text-white/40 font-bold text-xs">/10</span>
                </div>
              )}
              {movie.release_date && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/[0.08] border border-white/15 text-white font-extrabold text-xs sm:text-sm shadow-sm">
                  <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white/70" />
                  <span>{format(new Date(movie.release_date), "yyyy")}</span>
                </div>
              )}
              {movie.runtime ? (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/[0.08] border border-white/15 text-white font-extrabold text-xs sm:text-sm shadow-sm">
                  <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white/70" />
                  <span>{Math.floor(movie.runtime / 60)}h {movie.runtime % 60}m</span>
                </div>
              ) : null}
              <div className="px-2.5 py-1 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-300 font-black text-xs sm:text-sm shadow-sm">
                {(movie as any).contentRating || (movie.adult ? "R" : "PG-13")}
              </div>
              <div className="flex flex-wrap gap-2 ml-0.5">
                {movie.genres?.map((g) => (
                  <span
                    key={g.id}
                    className="px-3.5 py-1 bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 rounded-full text-xs sm:text-sm font-extrabold text-white shadow-sm transition-colors"
                  >
                    {g.name}
                  </span>
                ))}
                {Array.isArray((movie as any).customTags) && (movie as any).customTags.map((tag: string, i: number) => (
                  <span
                    key={i}
                    className="px-3 py-1 bg-purple-500/20 border border-purple-500/40 rounded-full text-xs sm:text-sm font-extrabold text-purple-300 shadow-sm"
                  >
                    🏷️ {tag}
                  </span>
                ))}
              </div>
            </div>

            <p
              className="text-white/65 text-xs sm:text-sm md:text-base leading-relaxed max-w-2xl line-clamp-2 sm:line-clamp-3"
            >
              {movie.overview}
            </p>

            <div className="flex items-center flex-wrap gap-2.5 sm:gap-4 w-full pt-1">
              {(movie as any).isUpcoming || (movie as any).status === "upcoming" ? (
                <div className="flex items-center gap-2.5 px-4 py-3 bg-amber-500/15 border border-amber-500/30 rounded-xl text-amber-300 text-xs sm:text-sm font-semibold">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
                  <span>This entry is upcoming. Please check back later.</span>
                </div>
              ) : (movie as any).isUnavailable || (movie as any).status === "unavailable" ? (
                <div className="flex items-center gap-2.5 px-4 py-3 bg-zinc-800/80 border border-zinc-700/60 rounded-xl text-zinc-300 text-xs sm:text-sm font-semibold">
                  <span className="w-2.5 h-2.5 rounded-full bg-zinc-400 shrink-0" />
                  <span>This title is currently unavailable on this site. Please check back later.</span>
                </div>
              ) : (
                <button
                  onClick={handleWatch}
                  className="group flex items-center gap-2 bg-[#E11D48] hover:bg-[#F43F5E] text-white font-extrabold px-6 sm:px-8 py-3.5 sm:py-4 rounded-xl text-xs sm:text-sm transition-all duration-300 shadow-xl shadow-black/40 hover:scale-[1.03] active:scale-95 border border-rose-400/20 cursor-pointer"
                >
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5 group-hover:scale-110 transition-transform text-white" />
                  Watch Now
                </button>
              )}

              <WatchlistButton
                mediaId={movie.id}
                mediaType="movie"
                title={movie.title}
                posterPath={movie.poster_path ?? null}
                backdropPath={movie.backdrop_path ?? null}
              />

              <MovieHeroTrailerButton />
            </div>

            {/* Clickable Director & Studio Pills */}
            {(() => {
              const directors = Array.isArray((movie.credits as any)?.crew)
                ? (movie.credits as any).crew.filter((c: any) => c?.job === "Director").slice(0, 3)
                : [];
              if (directors.length === 0) return null;
              return (
                <div className="flex items-center gap-2 flex-wrap pt-1 text-xs sm:text-sm">
                  <span className="text-white/45 font-medium">Directed by</span>
                  {directors.map((d: any) => (
                    <Link
                      key={d.id}
                      href={`/person/${d.id}`}
                      className="font-bold text-white/90 hover:text-white underline decoration-white/25 hover:decoration-white underline-offset-4 transition-colors"
                    >
                      {d.name}
                    </Link>
                  ))}
                </div>
              );
            })()}
          </div>

          {/* Right-Side Cinejoy-Style Specs Table + Monochrome Studio Logos */}
          <MediaSpecsCard
            mediaType="movie"
            status={(movie as any).status || "Released"}
            releaseDate={
              movie.release_date
                ? format(new Date(movie.release_date), "MMM d, yyyy")
                : null
            }
            runtimeMinutes={movie.runtime}
            language={(movie as any).original_language}
            budget={(movie as any).budget}
            revenue={(movie as any).revenue}
            studios={
              Array.isArray((movie as any).production_companies)
                ? (movie as any).production_companies
                : []
            }
          />
          </div>
        </CinematicHero>

      {isInlinePlayer && isPlaying && (
        <div
          ref={playerRef}
          className={`mx-auto mt-8 mb-4 scroll-mt-20 md:scroll-mt-24 transition-all duration-300 ${
            isTheaterMode ? "w-full max-w-none px-2 sm:px-4 md:px-6" : "w-full px-4 sm:px-6 md:px-10 lg:px-12 xl:px-14"
          }`}
        >
          <VideoPlayer
            type="movie"
            id={id}
            title={movie.title}
            startProgress={typeof window !== "undefined" ? Number(new URLSearchParams(window.location.search).get("t") || 0) : 0}
            isTheaterMode={isTheaterMode}
            onToggleTheater={handleToggleTheater}
          />
        </div>
      )}

      <div className="w-full px-4 sm:px-6 md:px-10 lg:px-12 xl:px-14 mt-8 space-y-14">
        {(((movie.credits as any)?.cast && (movie.credits as any).cast.length > 0) || ((movie.credits as any)?.crew && (movie.credits as any).crew.length > 0)) && (
          <CastRow cast={(movie.credits as any).cast || []} crew={(movie.credits as any).crew || []} />
        )}

        {(() => {
          const recs = movie.recommendations?.results || [];
          const similar = movie.similar?.results || [];
          const seen = new Set<number>();
          const merged: any[] = [];
          const sourceGenres = movie.genres?.map((g: any) => g.id) || [];
          const scoreItem = (item: any, source: "recommendation" | "similar") => {
            const targetGenres = item.genre_ids || [];
            const genreMatches = sourceGenres.filter((g: number) => targetGenres.includes(g)).length;
            const rating = Number(item.vote_average || 0);
            const votes = Math.min(Number(item.vote_count || 0), 2500) / 2500;
            return genreMatches * 120 + rating * 10 + votes * 40 + (source === "recommendation" ? 35 : 0);
          };
          for (const item of recs) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
            item.reason = getRecommendationReason(sourceGenres, item.genre_ids || []);
            item.relevanceScore = scoreItem(item, "recommendation");
            merged.push({ ...item, media_type: item.media_type || "movie" });
          }
          for (const item of similar) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
            item.reason = getRecommendationReason(sourceGenres, item.genre_ids || []);
            item.relevanceScore = scoreItem(item, "similar");
            merged.push({ ...item, media_type: item.media_type || "movie" });
            if (merged.length >= 20) break;
          }
          const filtered = merged
            .filter(item => item.poster_path || item.backdrop_path)
            .sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));
          if (filtered.length >= 6) {
            return (
              <section className="pt-4">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-1 h-5 bg-primary rounded-full" />
                  <h2 className="text-base font-bold text-white tracking-wide">More Like This</h2>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8 4xl:grid-cols-10 gap-x-4 gap-y-6 pt-3 -mt-3">
                  {filtered.slice(0, 20).map((item: any, i: number) => {
                    const visibilityClass =
                      i < 4
                        ? "block"
                        : i < 6
                        ? "hidden sm:block"
                        : i < 8
                        ? "hidden md:block"
                        : i < 10
                        ? "hidden lg:block"
                        : i < 12
                        ? "hidden xl:block"
                        : i < 14
                        ? "hidden 2xl:block"
                        : i < 16
                        ? "hidden 3xl:block"
                        : "hidden 4xl:block";
                    return (
                      <div key={item.id} className={visibilityClass}>
                        <GridMediaCard item={item} index={i} />
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          }
          return null;
        })()}
        </div>
      </main>
    </div>
  );
}
