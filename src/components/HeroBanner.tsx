"use client";

import { memo, useEffect, useLayoutEffect, useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Play, Info, Star, Calendar, Sparkles } from "lucide-react";
import { isTmdbAnime, cn } from "@/lib/utils";
import { WatchlistButton } from "@/components/WatchlistButton";
import { useTheme } from "@/context/ThemeContext";
import { useSiteSettings } from "@/lib/user-settings";
import { prefetchMediaDetails } from "@/lib/media-preview-cache";
import { preloadAnimePageData } from "@/lib/anime-cache";

interface MediaItem {
  id: number | string;
  anilistId?: string | number;
  title?: string;
  name?: string;
  backdrop_path?: string;
  poster_path?: string;
  media_type?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  overview?: string;
  original_language?: string;
  genre_ids?: number[];
  isTmdbAnime?: boolean;
}

interface HeroBannerProps {
  item: MediaItem;
}

const logoCache = new Map<string, string | null>();
const LOGO_FETCH_TIMEOUT_MS = 4000;
const LOGO_RENDER_GRACE_MS = 2000;
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function normalizeLogoUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined" || trimmed === "__NONE__") {
    return null;
  }
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://") && !trimmed.startsWith("/")) {
    return null;
  }
  // TMDB CDN returns 404 for .svg files under resized prefixes like /t/p/w500/*.svg.
  // Swapping .svg -> .png asks TMDB's CDN to rasterize and serve a valid PNG.
  if (
    trimmed.includes("image.tmdb.org/t/p/") &&
    !trimmed.includes("/t/p/original/") &&
    /\.svg(\?.*)?$/i.test(trimmed)
  ) {
    return trimmed.replace(/\.svg(\?.*)?$/i, ".png$1");
  }
  return trimmed;
}

function getCachedLogo(key: string): string | null | undefined {
  if (logoCache.has(key)) return logoCache.get(key);
  if (typeof window !== "undefined") {
    try {
      const saved =
        sessionStorage.getItem(`logo_v7_${key}`) ??
        localStorage.getItem(`logo_v7_${key}`);
      if (saved !== null) {
        if (saved === "null" || saved === "__NONE__" || saved === "") {
          logoCache.set(key, null);
          return null;
        }
        const normalized = normalizeLogoUrl(saved);
        if (normalized) {
          logoCache.set(key, normalized);
          return normalized;
        }
      }
    } catch {}
  }
  return undefined;
}

function saveLogoToCache(key: string, url: string | null) {
  const normalized = normalizeLogoUrl(url);
  logoCache.set(key, normalized);
  if (typeof window !== "undefined") {
    try {
      if (normalized) {
        sessionStorage.setItem(`logo_v7_${key}`, normalized);
      } else {
        sessionStorage.setItem(`logo_v7_${key}`, "null");
      }
    } catch {}
  }
}

export const HeroBanner = memo(function HeroBanner({ item }: HeroBannerProps) {
  let activeTheme = "global";
  try {
    const themeContext = useTheme();
    if (themeContext?.theme) activeTheme = themeContext.theme;
  } catch {}
  const isGlobalTheme = activeTheme === "global";

  const heroThemeStyles = useMemo(() => {
    switch (activeTheme) {
      case "oled":
        return {
          bottom: "from-[#000000] via-[#000000]/80 to-transparent",
          side: "from-[#000000]/90 via-[#000000]/40 to-transparent",
          mobile: "from-[#000000] via-[#000000]/50 to-transparent",
        };
      case "glass":
        return {
          bottom: "from-[#080d1e]/85 via-[#080d1e]/40 to-transparent",
          side: "from-[#080d1e]/80 via-[#080d1e]/25 to-transparent",
          mobile: "from-[#080d1e]/85 via-[#080d1e]/35 to-transparent",
        };
      case "cinema":
        return {
          bottom: "from-[#140509] via-[#140509]/80 to-transparent",
          side: "from-[#140509]/90 via-[#140509]/40 to-transparent",
          mobile: "from-[#140509] via-[#140509]/50 to-transparent",
        };
      case "wisteria":
        return {
          bottom: "from-[#0e071c] via-[#0e071c]/80 to-transparent",
          side: "from-[#0e071c]/90 via-[#0e071c]/40 to-transparent",
          mobile: "from-[#0e071c] via-[#0e071c]/50 to-transparent",
        };
      case "solaris":
        return {
          bottom: "from-[#100b05] via-[#100b05]/80 to-transparent",
          side: "from-[#100b05]/90 via-[#100b05]/40 to-transparent",
          mobile: "from-[#100b05] via-[#100b05]/50 to-transparent",
        };
      default:
        return null;
    }
  }, [activeTheme]);

  const router = useRouter();
  const { settings: siteSettings } = useSiteSettings();
  const isInlinePlayer = siteSettings.playerStyle === "inline";
  const [highResLoaded, setHighResLoaded] = useState(false);

  const [usePoster, setUsePoster] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  const title = (
    item?.title ||
    item?.name ||
    (item as any)?.original_title ||
    (item as any)?.original_name ||
    ""
  ).trim();
  const anilistId = (item as any)?.anilistId;
  const isAnime = item?.media_type === "anime" || !!anilistId || isTmdbAnime(item);
  const isTv = item?.media_type === "tv" || (!isAnime && !!item?.first_air_date && !item?.release_date);
  const isMovie = item?.media_type === "movie" || (!isAnime && !isTv);
  const effectiveId = (item as any)?.tmdbId || item?.id;
  const cacheKey = `${effectiveId || item?.id}-${title}`;
  const providedLogoUrl = normalizeLogoUrl((item as any)?.logoUrl);

  const logoImgRef = useRef<HTMLImageElement | null>(null);

  const [tmdbArtwork, setTmdbArtwork] = useState<{ backdropUrl: string | null; posterUrl: string | null }>(() => {
    if ((item as any)?.backdropUrl || (item as any)?.backdrop_url) {
      return {
        backdropUrl: (item as any).backdropUrl || (item as any).backdrop_url,
        posterUrl: (item as any).posterUrl || (item as any).poster_url || null,
      };
    }
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(`artwork_v1_${cacheKey}`);
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return { backdropUrl: null, posterUrl: null };
  });

  const [logoState, setLogoState] = useState<{
    key: string;
    url: string | null;
    status: "cached" | "fetching" | "done";
  }>(() => {
    if (providedLogoUrl) {
      saveLogoToCache(cacheKey, providedLogoUrl);
      return { key: cacheKey, url: providedLogoUrl, status: "cached" };
    }
    const cached = getCachedLogo(cacheKey);
    if (cached !== undefined) {
      return { key: cacheKey, url: cached, status: "cached" };
    }
    if (!item?.id && !title) {
      return { key: cacheKey, url: null, status: "done" };
    }
    return { key: cacheKey, url: null, status: "fetching" };
  });

  const [logoImgState, setLogoImgState] = useState<{
    url: string | null;
    status: "loading" | "loaded" | "failed";
  }>({ url: null, status: "loading" });
  const [expiredWaitKey, setExpiredWaitKey] = useState<string | null>(null);

  const isCurrentLogoState = logoState.key === cacheKey;
  const logoUrl = isCurrentLogoState ? logoState.url : providedLogoUrl;
  const logoStatus = isCurrentLogoState ? logoState.status : providedLogoUrl ? "cached" : "fetching";
  const logoImgLoaded = Boolean(logoUrl) && logoImgState.url === logoUrl && logoImgState.status === "loaded";
  const logoImgFailed = Boolean(logoUrl) && logoImgState.url === logoUrl && logoImgState.status === "failed";
  const logoWaitExpired = expiredWaitKey === cacheKey;

  // Reset load states and load logo & artwork on item change
  useEffect(() => {
    setUsePoster(false);
    setImgFailed(false);
    setImgLoaded(false);

    // Sync tmdbArtwork for the new slide so previous slide artwork never leaks
    if ((item as any)?.backdropUrl || (item as any)?.backdrop_url) {
      setTmdbArtwork({
        backdropUrl: (item as any).backdropUrl || (item as any).backdrop_url,
        posterUrl: (item as any).posterUrl || (item as any).poster_url || null,
      });
    } else if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(`artwork_v1_${cacheKey}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          setTmdbArtwork({
            backdropUrl: parsed?.backdropUrl || null,
            posterUrl: parsed?.posterUrl || null,
          });
        } else {
          setTmdbArtwork({ backdropUrl: null, posterUrl: null });
        }
      } catch {
        setTmdbArtwork({ backdropUrl: null, posterUrl: null });
      }
    } else {
      setTmdbArtwork({ backdropUrl: null, posterUrl: null });
    }

    if (!item?.id && !title) {
      setLogoState({ key: cacheKey, url: null, status: "done" });
      return;
    }

    if (providedLogoUrl) {
      saveLogoToCache(cacheKey, providedLogoUrl);
      setLogoState({ key: cacheKey, url: providedLogoUrl, status: "done" });
      return;
    }

    const cached = getCachedLogo(cacheKey);
    if (cached !== undefined) {
      setLogoState({ key: cacheKey, url: cached, status: "cached" });
      return;
    }

    setLogoState({ key: cacheKey, url: null, status: "fetching" });
    let isMounted = true;
    const controller = new AbortController();
    const fetchTimeout = setTimeout(() => controller.abort(), LOGO_FETCH_TIMEOUT_MS);
    const mediaType = isAnime ? "anime" : isMovie ? "movie" : "tv";

    fetch(`/api/tmdb/logo?id=${encodeURIComponent(String(effectiveId ?? ""))}&type=${mediaType}&title=${encodeURIComponent(title)}`, {
      cache: "force-cache",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!isMounted) return;
        clearTimeout(fetchTimeout);
        const url = normalizeLogoUrl(data?.logoUrl);
        // Only negative-cache when the API returned a clean response confirming no logo
        if (data && typeof data === "object") {
          saveLogoToCache(cacheKey, url);
        }
        setLogoState({ key: cacheKey, url, status: "done" });
        if (data?.backdropUrl || data?.posterUrl) {
          const art = {
            backdropUrl: data.backdropUrl || null,
            posterUrl: data.posterUrl || null,
          };
          setTmdbArtwork(art);
          try {
            sessionStorage.setItem(`artwork_v1_${cacheKey}`, JSON.stringify(art));
          } catch {}
        }
      })
      .catch(() => {
        if (!isMounted) return;
        clearTimeout(fetchTimeout);
        setLogoState({ key: cacheKey, url: null, status: "done" });
      });

    return () => {
      isMounted = false;
      clearTimeout(fetchTimeout);
      controller.abort();
    };
  }, [item?.id, effectiveId, title, isMovie, isAnime, cacheKey, providedLogoUrl]);

  // Synchronously verify already-cached <img> elements before paint so preloaded
  // logos never get stuck at opacity-0 when onLoad does not re-fire, and broken
  // cached images (complete && naturalWidth === 0) fall back to text immediately.
  useIsomorphicLayoutEffect(() => {
    if (!logoUrl || logoImgFailed || logoImgLoaded) return;
    const img = logoImgRef.current;
    if (!img || !img.complete) return;

    if (img.naturalWidth >= 16 && img.naturalHeight >= 8) {
      setLogoImgState({ url: logoUrl, status: "loaded" });
    } else {
      setLogoImgState({ url: logoUrl, status: "failed" });
      saveLogoToCache(cacheKey, null);
    }
  }, [logoUrl, logoImgFailed, logoImgLoaded, cacheKey]);

  // Never leave an empty/skeleton gap if the logo lookup or CDN image download stalls:
  // after LOGO_RENDER_GRACE_MS, show the clean text title fallback automatically.
  // If the artwork finishes loading cleanly afterward, it still upgrades smoothly.
  useEffect(() => {
    if (logoImgLoaded || logoImgFailed || logoWaitExpired) return;
    if (logoStatus !== "fetching" && !logoUrl) return;

    const timer = setTimeout(() => {
      const img = logoImgRef.current;
      if (logoUrl && img && img.complete) {
        if (img.naturalWidth >= 16 && img.naturalHeight >= 8) {
          setLogoImgState({ url: logoUrl, status: "loaded" });
          return;
        }
        setLogoImgState({ url: logoUrl, status: "failed" });
        saveLogoToCache(cacheKey, null);
        return;
      }
      setExpiredWaitKey(cacheKey);
    }, LOGO_RENDER_GRACE_MS);

    return () => clearTimeout(timer);
  }, [logoStatus, logoUrl, logoImgLoaded, logoImgFailed, logoWaitExpired, cacheKey]);

  // Dedicated fallback: For anime missing a widescreen backdrop, query TMDB search with include_anime=true
  useEffect(() => {
    if (!isAnime || tmdbArtwork.backdropUrl) return;
    const isCoverOnly = !item?.backdrop_path || item.backdrop_path === item.poster_path || (item.backdrop_path && (item.backdrop_path.includes("/cover/") || item.backdrop_path.includes("/media/anime/cover/")));
    if (!isCoverOnly) return;

    let isMounted = true;
    const clean = title.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    if (!clean) return;

    fetch(`/api/tmdb/search?query=${encodeURIComponent(clean)}&type=tv&include_anime=true`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!isMounted) return;
        const results = d?.results || [];
        const match = results.find((r: any) => r && r.backdrop_path);
        if (match?.backdrop_path) {
          const bgUrl = `https://image.tmdb.org/t/p/original${match.backdrop_path}`;
          const postUrl = match.poster_path ? `https://image.tmdb.org/t/p/w780${match.poster_path}` : null;
          const art = { backdropUrl: bgUrl, posterUrl: postUrl };
          setTmdbArtwork(art);
          try {
            sessionStorage.setItem(`artwork_v1_${cacheKey}`, JSON.stringify(art));
          } catch {}
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [isAnime, tmdbArtwork.backdropUrl, item?.backdrop_path, item?.poster_path, title, cacheKey]);

  const resolveHighResImageUrl = (path?: string | null) =>
    path
      ? path.startsWith("http")
        ? path
        : `https://image.tmdb.org/t/p/original${path}`
      : null;

  const resolveFastImageUrl = (path?: string | null) =>
    path
      ? path.startsWith("http")
        ? path.includes("/original/")
          ? path.replace("/original/", "/w1280/")
          : path
        : `https://image.tmdb.org/t/p/w1280${path}`
      : null;

  const isPortraitPoster = (url?: string | null) =>
    !!url && (url.includes("/cover/") || url.includes("/media/anime/cover/"));

  const hasGenuineBackdrop =
    item?.backdrop_path &&
    item.backdrop_path !== item.poster_path &&
    !isPortraitPoster(item.backdrop_path);

  const backdropSource =
    tmdbArtwork.backdropUrl ||
    (hasGenuineBackdrop ? item?.backdrop_path : null) ||
    (!usePoster ? item?.backdrop_path : item?.poster_path);

  const fastBackdropUrl = resolveFastImageUrl(backdropSource);
  const highResBackdropUrl = resolveHighResImageUrl(backdropSource);
  const posterUrl =
    tmdbArtwork.posterUrl ||
    (item?.poster_path
      ? item.poster_path.startsWith("http")
        ? item.poster_path
        : `https://image.tmdb.org/t/p/w780${item.poster_path}`
      : null);

  useEffect(() => {
    setHighResLoaded(false);
    if (!highResBackdropUrl || typeof window === "undefined") return;

    const img = new window.Image();
    img.src = highResBackdropUrl;
    if (img.complete) {
      setHighResLoaded(true);
      return;
    }
    img.onload = () => setHighResLoaded(true);
  }, [highResBackdropUrl]);

  let link = (item as any)?.targetUrl || (item as any)?.target_url;
  if (!link && item) {
    if (anilistId || item.media_type === "anime") {
      const animeId = anilistId || item.id;
      link = `/anime/${animeId}`;
    } else if (isTv) {
      link = `/tv/${item.id}`;
    } else {
      link = `/movie/${item.id}`;
    }
  }

  const warmHeroTarget = useCallback(() => {
    if (!item || !link) return;
    if (link.startsWith("/anime/")) {
      const targetId = link.slice(7).split(/[/?#]/)[0];
      if (targetId) preloadAnimePageData(targetId, item);
    } else if (link.startsWith("/tv/")) {
      const targetId = link.slice(4).split(/[/?#]/)[0];
      prefetchMediaDetails("tv", targetId || item.id, item);
    } else if (link.startsWith("/movie/")) {
      const targetId = link.slice(7).split(/[/?#]/)[0];
      prefetchMediaDetails("movie", targetId || item.id, item);
    }
    router.prefetch(link);
  }, [item, link, router]);

  if (!item) return null;

  // Direct watch link (routes to inline details-page player or dedicated /watch page)
  let watchLink = link;
  if (isInlinePlayer) {
    if (anilistId || item.media_type === "anime") {
      const animeId = anilistId || item.id;
      watchLink = `/anime/${animeId}?autoplay=1`;
    } else if (isTv) {
      watchLink = `/tv/${item.id}?autoplay=1`;
    } else {
      watchLink = `/movie/${item.id}?autoplay=1`;
    }
  } else {
    if (anilistId || item.media_type === "anime") {
      const animeId = anilistId || item.id;
      watchLink = `/watch/anime/${animeId}/1`;
    } else if (isTv) {
      watchLink = `/watch/tv/${item.id}/1/1`;
    } else {
      watchLink = `/watch/movie/${item.id}`;
    }
  }

  const year = (item.release_date || item.first_air_date || "").slice(0, 4);
  const rating = item.vote_average ?? 0;

  const isPosterOnly =
    isAnime &&
    !tmdbArtwork.backdropUrl &&
    !hasGenuineBackdrop &&
    (usePoster ||
      !item.backdrop_path ||
      item.backdrop_path === item.poster_path ||
      isPortraitPoster(highResBackdropUrl));

  const showBackdrop = !imgFailed && (!!fastBackdropUrl || !!highResBackdropUrl) && !isPosterOnly;
  const showPosterCard = !!posterUrl && !imgFailed;

  return (
    <section className="relative w-full h-[85svh] min-h-[500px] max-h-[720px] sm:h-[60vw] sm:max-h-[630px] md:h-[75vh] flex items-end bg-transparent overflow-hidden">
      {showBackdrop ? (
        <div 
          className="absolute inset-0 overflow-hidden pointer-events-none"
          style={{
            maskImage: "linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 60%, rgba(0,0,0,0.85) 75%, rgba(0,0,0,0.35) 90%, rgba(0,0,0,0) 100%)",
            WebkitMaskImage: "linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 60%, rgba(0,0,0,0.85) 75%, rgba(0,0,0,0.35) 90%, rgba(0,0,0,0) 100%)",
            transform: "translate3d(0, 0, 0)",
            backfaceVisibility: "hidden",
          }}
        >
          {/* Fast baseline backdrop for instant first render */}
          {fastBackdropUrl && (
            <img
              key={`fast-${fastBackdropUrl}`}
              src={fastBackdropUrl}
              alt={title}
              className="w-full h-full object-cover object-center md:object-top"
              style={{
                filter: "brightness(0.92) saturate(1.1)",
              }}
              loading="eager"
              fetchPriority="high"
              onLoad={() => setImgLoaded(true)}
              onError={() => {
                if (!usePoster && item.poster_path && item.poster_path !== item.backdrop_path) {
                  setUsePoster(true);
                } else {
                  setImgFailed(true);
                }
              }}
            />
          )}

          {/* Ultra-high quality original resolution backdrop (crossfades in when ready) */}
          {highResBackdropUrl && highResLoaded && (
            <img
              key={`hires-${highResBackdropUrl}`}
              src={highResBackdropUrl}
              alt={title}
              className="absolute inset-0 w-full h-full object-cover object-center md:object-top transition-opacity duration-500 ease-out"
              style={{
                filter: "brightness(0.92) saturate(1.1)",
              }}
              aria-hidden
            />
          )}
          {/* In non-global themes, blend hero seamlessly into the theme background */}
          {heroThemeStyles ? (
            <>
              <div className={`absolute inset-x-0 bottom-0 h-48 sm:h-52 bg-gradient-to-t ${heroThemeStyles.bottom} pointer-events-none z-10`} />
              <div className={`hidden md:block absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r ${heroThemeStyles.side} pointer-events-none z-10`} />
              <div className={`md:hidden absolute inset-0 bg-gradient-to-t ${heroThemeStyles.mobile} pointer-events-none z-10`} />
            </>
          ) : (
            <>
              {/* Subtle text legibility shadows only — NO solid color bottom block */}
              <div className="hidden md:block absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-black/80 via-black/25 to-transparent" />
              <div className="md:hidden absolute inset-0 bg-gradient-to-t from-[#07080d]/90 via-black/35 to-transparent pointer-events-none" />
            </>
          )}
          <div className="absolute top-0 inset-x-0 h-24 bg-gradient-to-b from-black/50 to-transparent" />
        </div>
      ) : (
        <div 
          className="absolute inset-0 overflow-hidden"
          style={{
            maskImage: "linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 60%, rgba(0,0,0,0.5) 85%, rgba(0,0,0,0) 100%)",
            WebkitMaskImage: "linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 60%, rgba(0,0,0,0.5) 85%, rgba(0,0,0,0) 100%)",
          }}
        >
          {showPosterCard && posterUrl && (
            <img
              key={posterUrl}
              src={posterUrl}
              alt=""
              className="w-full h-full object-cover object-center blur-3xl scale-125 opacity-[0.25]"
              aria-hidden
            />
          )}
          <div className="hidden md:block absolute inset-y-0 left-0 w-full bg-gradient-to-r from-black/85 via-black/40 to-transparent" />
          <div className="md:hidden absolute inset-x-0 bottom-0 h-[65%] bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

          {showPosterCard && posterUrl && (
            <div className="hidden md:flex absolute right-6 lg:right-12 xl:right-16 top-1/2 -translate-y-1/2 w-[200px] lg:w-[240px] xl:w-[270px] aspect-[2/3] rounded-2xl overflow-hidden shadow-[0_25px_60px_rgba(0,0,0,0.6)] ring-1 ring-white/15 z-10">
              <img
                key={`poster-card-${posterUrl}`}
                src={posterUrl}
                alt={title}
                className="w-full h-full object-cover"
                loading="eager"
                onError={() => setImgFailed(true)}
              />
            </div>
          )}
        </div>
      )}

      <div className="relative z-10 w-full px-5 md:pl-20 md:pr-12 lg:pl-24 lg:pr-16 xl:pl-28 xl:pr-20 pb-8 sm:pb-10 md:pb-14">
        <div
          key={String(item.id)}
          className="w-full max-w-full sm:max-w-xl md:max-w-2xl flex flex-col items-center text-center md:items-start md:text-left mx-auto md:mx-0 bg-transparent p-0 animate-fade-in-up"
        >
          {/* Spotlight / Custom Badge Tagline */}
          {(item as any).badge && (
            <div className="mb-2.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30 shadow-md backdrop-blur-sm">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                {(item as any).badge}
              </span>
            </div>
          )}

          {/* Official ClearArt Logo OR Stylized Cinema Typography */}
          {(() => {
            const canRenderLogoImg = Boolean(logoUrl) && !logoImgFailed;
            const showLoadedLogo = canRenderLogoImg && logoImgLoaded;
            const isAwaitingLogo =
              !showLoadedLogo &&
              !logoWaitExpired &&
              (logoStatus === "fetching" || canRenderLogoImg);
            const showTitleFallback = !showLoadedLogo && !isAwaitingLogo && Boolean(title);

            return (
              <div className="relative mb-6 sm:mb-7 md:mb-8 flex items-center justify-center md:justify-start min-h-[52px] sm:min-h-[64px] md:min-h-[84px] w-full max-w-[92%] sm:max-w-xl md:max-w-2xl">
                {/* Logo Image — stays out of flow while decoding so it never creates an empty gap or shifts layout */}
                {canRenderLogoImg && logoUrl && (
                  <img
                    ref={logoImgRef}
                    key={`logo-${cacheKey}-${logoUrl}`}
                    src={logoUrl}
                    alt={title}
                    className={
                      showLoadedLogo
                        ? "relative max-h-24 sm:max-h-28 md:max-h-36 max-w-[85%] sm:max-w-[380px] md:max-w-[460px] w-auto object-contain drop-shadow-[0_10px_25px_rgba(0,0,0,0.95)] transition-all duration-300 ease-out opacity-100 scale-100"
                        : "absolute left-0 top-0 max-h-24 sm:max-h-28 md:max-h-36 max-w-[85%] sm:max-w-[380px] md:max-w-[460px] w-auto object-contain opacity-0 scale-95 pointer-events-none"
                    }
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth < 16 || img.naturalHeight < 8) {
                        setLogoImgState({ url: logoUrl, status: "failed" });
                        saveLogoToCache(cacheKey, null);
                        return;
                      }
                      setLogoImgState({ url: logoUrl, status: "loaded" });
                    }}
                    onError={() => {
                      setLogoImgState({ url: logoUrl, status: "failed" });
                      saveLogoToCache(cacheKey, null);
                    }}
                  />
                )}

                {/* Brief visible shimmer while resolving/downloading logo (auto-falls back to text after grace window) */}
                {isAwaitingLogo && (
                  <div
                    aria-hidden
                    className="h-10 sm:h-12 md:h-14 w-48 sm:w-60 md:w-72 rounded-xl bg-white/[0.08] border border-white/[0.06] skeleton-pulse"
                  />
                )}

                {/* Stylized Typography — shown whenever no usable logo artwork is available, failed, or timed out */}
                {showTitleFallback && (
                  <h1
                    className="text-white font-black line-clamp-2 drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)] tracking-tight select-text animate-in fade-in duration-300"
                    style={{
                      fontSize:
                        title.length > 40
                          ? "clamp(1.8rem, 3.6vw, 2.8rem)"
                          : title.length > 25
                          ? "clamp(2.2rem, 4.6vw, 3.5rem)"
                          : "clamp(2.5rem, 5.4vw, 4.2rem)",
                      letterSpacing: "-0.02em",
                      lineHeight: 1.05,
                    }}
                  >
                    {title}
                  </h1>
                )}
              </div>
            );
          })()}

          {/* High-Impact Details Row (Rating, Year, Media Type, Quality) BELOW artwork */}
          <div className="flex flex-wrap justify-center md:justify-start items-center gap-2 sm:gap-2.5 mb-3.5">
            {rating > 0 && (
              <span className="flex items-center gap-1.5 bg-emerald-500/20 text-emerald-300 text-xs font-black px-2.5 py-1 rounded-xl border border-emerald-500/35 shadow-sm backdrop-blur-sm">
                <Star className="w-3.5 h-3.5 fill-emerald-400 text-emerald-400" />
                <span>{rating.toFixed(1)}</span>
              </span>
            )}
            {year && (
              <span className="flex items-center gap-1.5 bg-white/[0.08] text-white/90 font-bold text-xs px-2.5 py-1 rounded-xl border border-white/15 shadow-sm backdrop-blur-sm">
                <Calendar className="w-3.5 h-3.5 text-white/60" />
                <span>{year}</span>
              </span>
            )}
            <span
              className={cn(
                "flex items-center gap-1.5 text-xs font-black px-3 py-1 rounded-xl uppercase tracking-wider backdrop-blur-md border transition-all shadow-sm",
                isAnime
                  ? "bg-purple-500/20 text-purple-200 border-purple-400/35 shadow-purple-500/10"
                  : isMovie
                  ? "bg-rose-500/20 text-rose-200 border-rose-500/35 shadow-rose-500/10"
                  : "bg-emerald-500/20 text-emerald-200 border-emerald-400/35 shadow-emerald-500/10"
              )}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
              {isAnime ? "Anime" : isMovie ? "Movie" : "TV Series"}
            </span>
          </div>

          {/* Overview */}
          {item.overview && (
            <p
              className="text-white/90 text-xs sm:text-sm md:text-[15px] leading-relaxed mb-5 max-w-xl line-clamp-3 select-text"
              style={{ textShadow: "0 2px 6px rgba(0,0,0,0.85)" }}
            >
              {item.overview}
            </p>
          )}

          {/* Action buttons matching Whisper Man reference */}
          <div className="flex flex-wrap justify-center md:justify-start items-center gap-3">
            <Link
              href={watchLink}
              prefetch={true}
              onMouseEnter={warmHeroTarget}
              onPointerDown={warmHeroTarget}
              className="inline-flex items-center gap-2 bg-white hover:bg-white/90 active:scale-95 text-black font-extrabold px-6 sm:px-7 py-3.5 rounded-2xl text-xs sm:text-sm transition-all duration-300 shadow-[0_10px_28px_rgba(255,255,255,0.25)] hover:scale-[1.03] cursor-pointer"
            >
              <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
              <span>Watch Now</span>
            </Link>

            <WatchlistButton
              mediaId={parseInt(String(item.id).replace(/\D/g, ""), 10) || 0}
              mediaType={isAnime ? "anime" : isTv ? "tv" : "movie"}
              title={title}
              posterPath={item.poster_path ?? null}
              backdropPath={item.backdrop_path ?? null}
            />

            <Link
              href={link}
              onMouseEnter={warmHeroTarget}
              onPointerDown={warmHeroTarget}
              onFocus={warmHeroTarget}
              className="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 active:scale-95 text-white font-bold px-5 py-3.5 rounded-2xl text-xs sm:text-sm transition-all duration-200 border border-white/20 backdrop-blur-md shadow-md"
            >
              <Info className="w-4 h-4" />
              <span>More Info</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
});
