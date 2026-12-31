"use client";
export const runtime = 'edge';

import { useCallback, useEffect, useMemo, useRef, useState, memo } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ChevronLeft, ChevronRight, Flame, Star, TrendingUp, Clock, Sparkles, Layers, Film, Tv, Heart, Trophy, Bookmark, Play, Clapperboard, Compass, Zap, Award } from "lucide-react";
import { fetchJson, filterReleasedSafeContent, isTmdbAnime, filterExcludeAnime } from "@/lib/utils";
import type { AnimeItem } from "@/components/AnimeCard";
import { fetchClientAnime } from "@/lib/anilist-client";
import { HeroBanner } from "@/components/HeroBanner";
import { HeroSkeleton } from "@/components/HeroSkeleton";
import { HeroAnnouncement } from "@/components/HeroAnnouncement";
import { MediaRow } from "@/components/MediaRow";
import { AnimeRow } from "@/components/AnimeRow";
import { Sidebar } from "@/components/Sidebar";
import { usePageContentReady } from "@/lib/pageLoad";
import { useTheme } from "@/context/ThemeContext";

const ContinueWatching = dynamic(
  () => import("@/components/ContinueWatching").then((m) => m.ContinueWatching),
  { ssr: false }
);
const TrendingProvidersHub = dynamic(
  () => import("@/components/TrendingProvidersHub").then((m) => m.TrendingProvidersHub),
  { ssr: false }
);

const INITIAL_COLLECTIONS: any[] = [];

const TRENDING_ACCENT_ICON = <TrendingUp className="w-5 h-5 text-red-500" />;
const STAR_ACCENT_ICON = <Star className="w-5 h-5 text-amber-400 fill-amber-400" />;

const MOOD_CATEGORIES = [
  { id: 'k-dramas',        name: 'K-Dramas',       color: '#C4006E', icon: '🌸', iconBg: '#E91E8C' },
  { id: 'superhero',       name: 'Superheroes',    color: '#1565C0', icon: '⚡', iconBg: '#2979FF' },
  { id: 'action-packed',   name: 'Adrenaline',     color: '#B74300', icon: '💥', iconBg: '#F4511E' },
  { id: 'horror-thriller', name: 'Horror',         color: '#6A0000', icon: '👁️', iconBg: '#B71C1C' },
  { id: 'sci-fi-fantasy',  name: 'Sci-Fi',         color: '#00607A', icon: '🛸', iconBg: '#0097A7' },
  { id: 'rom-com',         name: 'Romance',        color: '#880037', icon: '💋', iconBg: '#E91E63' },
  { id: 'fantasy-magic',   name: 'Fantasy',        color: '#1B5E20', icon: '🧙', iconBg: '#2E7D32' },
  { id: 'feel-good-comedy',name: 'Comedy',         color: '#E65100', icon: '😂', iconBg: '#FF9800' },
  { id: 'true-crime',      name: 'True Crime',     color: '#1A237E', icon: '🔪', iconBg: '#283593' },
  { id: 'documentary',     name: 'Documentary',    color: '#4E342E', icon: '🎥', iconBg: '#6D4C41' },
] as const;

// Languages to exclude from home page (Indian content — most don't have working sources)
const EXCLUDED_LANGS = new Set(["hi", "te", "ta", "ml", "kn", "bn", "mr", "gu", "pa", "ur"]);

interface MediaItem {
  id: number;
  title?: string;
  name?: string;
  poster_path?: string;
  backdrop_path?: string;
  media_type?: string;
  vote_average?: number;
  vote_count?: number;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  original_language?: string;
  genre_ids?: number[];
}

interface Genre {
  id: number;
  name: string;
}

// ─── Global Home Cache (persists in memory across client-side page navigations) ──
let globalHomeCache: {
  trending: MediaItem[];
  popular: MediaItem[];
  topRated: MediaItem[];
  topRatedMovies: MediaItem[];
  topRatedTv: MediaItem[];
  topRatedMoviesPool?: MediaItem[];
  topRatedTvPool?: MediaItem[];
  recent: MediaItem[];
  trendingMoviesToday: MediaItem[];
  trendingTvToday: MediaItem[];
  popularTv?: MediaItem[];
  trendingAnime?: AnimeItem[];
  popularAnime?: AnimeItem[];
  heroTrendingFeed: MediaItem[];
  heroPopularFeed: MediaItem[];
  heroTopRatedFeed: MediaItem[];
  heroFeed: MediaItem[];
  heroPool: MediaItem[];
  recommended: MediaItem[];
  genres: Genre[];
  animeList: AnimeItem[];
  collections: any[];
  spotlightBanner?: any | null;
  customSections?: any[];
} | null = null;

let globalCustomSectionsCache: any[] | null = null;
let globalCustomSectionsCachedAt = 0;
let globalSpotlightCachedAt = 0;
const SESSION_CUSTOM_SECTIONS_KEY = "sv_custom_sections_v2";

function saveCustomSectionsToSession(sections: any[]): void {
  if (typeof window === "undefined") return;
  try { sessionStorage.setItem(SESSION_CUSTOM_SECTIONS_KEY, JSON.stringify(sections)); } catch {}
}

function loadCustomSectionsFromSession(): any[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(SESSION_CUSTOM_SECTIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

let globalSpotlightCache: { fetched: boolean; spotlight: any | null } | null = null;
const SESSION_SPOTLIGHT_KEY = "sv_spotlight_banner_v2";

function saveSpotlightToSession(spotlight: any | null): void {
  if (typeof window === "undefined") return;
  try { sessionStorage.setItem(SESSION_SPOTLIGHT_KEY, JSON.stringify({ fetched: true, spotlight })); } catch {}
}

function loadSpotlightFromSession(): { fetched: boolean; spotlight: any | null } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_SPOTLIGHT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && "fetched" in parsed) {
        return parsed;
      }
    }
  } catch {}
  return null;
}

const SESSION_HOME_FEED_KEY = "sv_home_feed_v7";

function orderHeroPool(pool: MediaItem[]): MediaItem[] {
  if (!Array.isArray(pool) || pool.length <= 1) return pool || [];
  const getRank = (item: MediaItem): number => {
    const anilistId = (item as any)?.anilistId;
    const isAnime =
      item?.media_type === "anime" ||
      Boolean(anilistId) ||
      isTmdbAnime(item) ||
      (Boolean(item?.genre_ids?.includes(16)) && item?.original_language === "ja");
    if (isAnime) return 2; // 3rd: Anime
    const isTv =
      item?.media_type === "tv" ||
      (Boolean(item?.first_air_date) && !item?.release_date) ||
      (Boolean(item?.name) && !item?.title);
    if (isTv) return 1; // 2nd: TV Show
    return 0; // 1st: Movie
  };
  return [...pool].sort((a, b) => getRank(a) - getRank(b));
}

function saveHomeFeedToStorage(feed: Partial<NonNullable<typeof globalHomeCache>>): void {
  if (typeof window === "undefined" || !feed) return;
  try {
    const serialized = {
      trending: (feed.trending || []).slice(0, 20),
      popular: (feed.popular || []).slice(0, 40),
      topRated: (feed.topRated || []).slice(0, 20),
      topRatedMovies: (feed.topRatedMoviesPool || feed.topRatedMovies || []).slice(0, 80),
      topRatedTv: (feed.topRatedTvPool || feed.topRatedTv || []).slice(0, 80),
      recent: (feed.recent || []).slice(0, 20),
      trendingMoviesToday: (feed.trendingMoviesToday || []).slice(0, 20),
      trendingTvToday: (feed.trendingTvToday || []).slice(0, 20),
      popularTv: (feed.popularTv || []).slice(0, 40),
      trendingAnime: (feed.trendingAnime || []).slice(0, 50),
      popularAnime: (feed.popularAnime || []).slice(0, 50),
      animeList: (feed.animeList || []).slice(0, 20),
      genres: (feed.genres || []).slice(0, 18),
      heroPool: (feed.heroPool || []).slice(0, 3),
      timestamp: Date.now(),
    };
    localStorage.setItem(SESSION_HOME_FEED_KEY, JSON.stringify(serialized));
  } catch {}
}

function loadHomeFeedFromStorage(): Partial<NonNullable<typeof globalHomeCache>> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SESSION_HOME_FEED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.trending) && parsed.trending.length > 0) {
        return parsed;
      }
    }
  } catch {}
  return null;
}

const SESSION_HERO_POOL_KEY = "sv_home_hero_pool_v6";
const HERO_CACHE_TTL = 5 * 60 * 1000; // 5-minute TTL for SPA back-navigation within a session
const ANILIST_CACHE_KEY = "sv_home_anilist_items_v2";

function saveCachedAniListItems(items: AnimeItem[]): void {
  if (typeof window === "undefined" || !Array.isArray(items) || items.length === 0) return;
  try {
    const valid = items.filter((i) => i && i.id && i.name);
    if (valid.length > 0) {
      localStorage.setItem(ANILIST_CACHE_KEY, JSON.stringify(valid.slice(0, 80)));
    }
  } catch {}
}

function loadCachedAniListItems(): AnimeItem[] {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(ANILIST_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {}
  }
  return [];
}

function saveHeroPoolToSession(pool: MediaItem[]): void {
  if (typeof window === "undefined" || !Array.isArray(pool) || pool.length === 0) return;
  try {
    // Keep exactly 3 slides (Movie, TV, Anime)
    localStorage.setItem(
      SESSION_HERO_POOL_KEY,
      JSON.stringify({ pool: pool.slice(0, 3), timestamp: Date.now() })
    );
  } catch {}
}

function isHeroSessionStale(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = localStorage.getItem(SESSION_HERO_POOL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.timestamp === "number") {
        return Date.now() - parsed.timestamp > HERO_CACHE_TTL;
      }
    }
  } catch {}
  return true;
}

function shuffleArray<T>(array: T[] | null | undefined): T[] {
  if (!Array.isArray(array)) return [];
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const SEEN_HERO_KEY = "sv_seen_hero_v4";
const SEEN_ALLTIME_MOVIES_KEY = "sv_seen_alltime_movies_v1";
const SEEN_ALLTIME_TV_KEY = "sv_seen_alltime_tv_v1";

function loadSeenList(storageKey: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.ids)) {
        return parsed.ids.map(String);
      }
    }
  } catch {}
  return [];
}

function saveSeenList(storageKey: string, ids: string[], maxLen: number): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ids: ids.slice(-maxLen), ts: Date.now() }));
  } catch {}
}

function pickFreshRowItems<T extends { id: number | string; title?: string; name?: string }>(
  pool: T[],
  count: number,
  seenStorageKey: string
): T[] {
  if (!Array.isArray(pool) || pool.length === 0) return [];

  const seenPoolIds = new Set<string>();
  const seenPoolTitles = new Set<string>();
  const deduped: T[] = [];
  for (const item of pool) {
    if (!item || item.id === undefined || item.id === null) continue;
    const idStr = String(item.id);
    const titleKey = (item.title || item.name || "").toLowerCase().trim();
    if (seenPoolIds.has(idStr) || (titleKey && seenPoolTitles.has(titleKey))) continue;
    seenPoolIds.add(idStr);
    if (titleKey) seenPoolTitles.add(titleKey);
    deduped.push(item);
  }

  const shuffledPool = shuffleArray(deduped);
  const history = loadSeenList(seenStorageKey);
  const historyOrder = new Map<string, number>();
  history.forEach((entryId, idx) => historyOrder.set(entryId, idx));

  const unseen: T[] = [];
  const previouslySeen: T[] = [];
  for (const item of shuffledPool) {
    if (historyOrder.has(String(item.id))) {
      previouslySeen.push(item);
    } else {
      unseen.push(item);
    }
  }

  // If unseen items run short, backfill with the least-recently-seen titles first
  previouslySeen.sort(
    (a, b) => (historyOrder.get(String(a.id)) ?? 0) - (historyOrder.get(String(b.id)) ?? 0)
  );

  const selected = shuffleArray([...unseen, ...previouslySeen].slice(0, count));
  const selectedIds = selected.map((item) => String(item.id));
  const selectedIdSet = new Set(selectedIds);
  const updatedHistory = [
    ...history.filter((entryId) => !selectedIdSet.has(entryId)),
    ...selectedIds,
  ];
  const cap = Math.max(count * 2, Math.min(90, Math.floor(deduped.length * 0.7)));
  saveSeenList(seenStorageKey, updatedHistory, cap);

  return selected;
}

interface HeroPoolSources {
  trendingMovies: MediaItem[];
  popularMovies: MediaItem[];
  trendingTv: MediaItem[];
  popularTv: MediaItem[];
  trendingAnime: AnimeItem[];
  popularAnime: AnimeItem[];
  fallbackFeed?: MediaItem[];
}

function buildHeroPool(sources: HeroPoolSources): MediaItem[] {
  const isValidHeroCandidate = (i: MediaItem) => {
    if (!i || !i.id) return false;
    if ((i as any).adult) return false;
    if (!i.backdrop_path || !i.poster_path) return false;
    if (!i.overview || i.overview.trim().length < 20) return false;
    if (EXCLUDED_LANGS.has(i.original_language || "")) return false;
    if ((i.vote_average || 0) < 6.2) return false;
    if ((i.vote_count || 0) < 80) return false;
    return true;
  };

  const cleanMediaList = (list: MediaItem[], filterFn: (m: MediaItem) => boolean): MediaItem[] => {
    if (!Array.isArray(list)) return [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const filtered: MediaItem[] = [];
    for (const item of list) {
      if (!isValidHeroCandidate(item) || !filterFn(item)) continue;
      const idKey = String(item.id);
      const titleKey = (item.title || item.name || "").toLowerCase().trim();
      if (seenIds.has(idKey) || (titleKey && seenTitles.has(titleKey))) continue;
      seenIds.add(idKey);
      if (titleKey) seenTitles.add(titleKey);
      filtered.push(item);
    }
    return shuffleArray(filtered);
  };

  const isMovieFilter = (i: MediaItem) =>
    !isTmdbAnime(i) &&
    !(i.genre_ids?.includes(16) && i.original_language === "ja") &&
    (i.media_type === "movie" || (!!i.title && !i.name));

  const isTvFilter = (i: MediaItem) =>
    !isTmdbAnime(i) &&
    !(i.genre_ids?.includes(16) && i.original_language === "ja") &&
    (i.media_type === "tv" || (!!i.name && !i.title));

  const mapAnimeToMediaItem = (a: AnimeItem): MediaItem => {
    const parsedRating = a.rating ? parseFloat(a.rating) : NaN;
    return {
      id: (Number(a.id) || a.id) as any,
      anilistId: String(a.id),
      title: a.name,
      name: a.name,
      poster_path: a.poster || a.bannerImage || "",
      backdrop_path: a.bannerImage || a.poster || "",
      media_type: "anime" as const,
      vote_average: Number.isFinite(parsedRating) ? parsedRating : 8.5,
      vote_count: 500,
      overview: (a.description || "").replace(/<[^>]*>/g, "").trim(),
      release_date: a.seasonYear ? `${a.seasonYear}-01-01` : "",
      original_language: "ja",
      genre_ids: [16],
      isTmdbAnime: false,
    } as unknown as MediaItem;
  };

  const filterAnimeList = (list: AnimeItem[]): MediaItem[] => {
    if (!Array.isArray(list)) return [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const filtered: MediaItem[] = [];
    for (const a of list) {
      if (!a || !a.id || !a.name || !(a.poster || a.bannerImage)) continue;
      const mapped = mapAnimeToMediaItem(a);
      if (!isValidHeroCandidate(mapped)) continue;
      const idKey = String(mapped.id);
      const titleKey = (mapped.title || mapped.name || "").toLowerCase().trim();
      if (seenIds.has(idKey) || (titleKey && seenTitles.has(titleKey))) continue;
      seenIds.add(idKey);
      if (titleKey) seenTitles.add(titleKey);
      filtered.push(mapped);
    }
    return shuffleArray(filtered);
  };

  // Movie lists
  const trendingMovies = cleanMediaList(sources.trendingMovies, isMovieFilter);
  const popularMovies = cleanMediaList(sources.popularMovies, isMovieFilter);

  // TV lists
  const trendingTv = cleanMediaList(sources.trendingTv, isTvFilter);
  const popularTv = cleanMediaList(sources.popularTv, isTvFilter);

  // Anime lists
  let trendingAnime = filterAnimeList(sources.trendingAnime);
  let popularAnime = filterAnimeList(sources.popularAnime);

  // If AniList popular or trending is empty, supplement with TMDB anime fallback
  if (trendingAnime.length < 2 || popularAnime.length < 2) {
    const tmdbAnime = cleanMediaList(
      sources.fallbackFeed || [],
      (i) => isTmdbAnime(i) || (Boolean(i.genre_ids?.includes(16)) && i.original_language === "ja")
    );
    if (trendingAnime.length < 2) trendingAnime = shuffleArray([...trendingAnime, ...tmdbAnime.slice(0, 10)]);
    if (popularAnime.length < 2) popularAnime = shuffleArray([...popularAnime, ...tmdbAnime.slice(10)]);
  }

  // Rolling 90-entry FIFO queue (stored as [idKey, titleKey] pairs -> max 180 entries)
  const seenKeys = loadSeenList(SEEN_HERO_KEY).slice(-180);
  const seenSet = new Set(seenKeys);

  const getHeroSeenKeys = (item: MediaItem): [string, string] => {
    const idKey = `${item.media_type || "media"}:${item.id}`;
    const normTitle = (item.title || item.name || "").toLowerCase().trim();
    const titleKey = normTitle ? `title:${normTitle}` : idKey;
    return [idKey, titleKey];
  };

  const isSeen = (item: MediaItem) => {
    const [idKey, titleKey] = getHeroSeenKeys(item);
    return seenSet.has(idKey) || seenSet.has(titleKey);
  };

  // 50/50 balance picker across full unseen pools between trending and popular
  const pick5050 = (trendingCandidates: MediaItem[], popularCandidates: MediaItem[]): MediaItem | null => {
    const isTrendingTurn = Math.random() < 0.5;
    const primaryBucket = isTrendingTurn ? trendingCandidates : popularCandidates;
    const secondaryBucket = isTrendingTurn ? popularCandidates : trendingCandidates;

    let pool = primaryBucket.filter((c) => !isSeen(c));
    if (pool.length === 0) {
      pool = secondaryBucket.filter((c) => !isSeen(c));
    }

    if (pool.length === 0) {
      const bucketResetKeys = new Set<string>();
      for (const c of [...primaryBucket, ...secondaryBucket]) {
        const [idKey, titleKey] = getHeroSeenKeys(c);
        bucketResetKeys.add(idKey);
        bucketResetKeys.add(titleKey);
      }
      for (let idx = seenKeys.length - 1; idx >= 0; idx--) {
        if (bucketResetKeys.has(seenKeys[idx])) {
          seenSet.delete(seenKeys[idx]);
          seenKeys.splice(idx, 1);
        }
      }
      pool = primaryBucket.length > 0 ? primaryBucket : secondaryBucket;
    }

    if (pool.length === 0) return null;

    const chosen = pool[Math.floor(Math.random() * pool.length)];
    if (chosen) {
      const [idKey, titleKey] = getHeroSeenKeys(chosen);
      seenKeys.push(idKey);
      seenSet.add(idKey);
      if (titleKey !== idKey) {
        seenKeys.push(titleKey);
        seenSet.add(titleKey);
      }
    }
    return chosen;
  };

  const movieSlide = pick5050(trendingMovies, popularMovies);
  const tvSlide = pick5050(trendingTv, popularTv);
  const animeSlide = pick5050(trendingAnime, popularAnime);

  saveSeenList(SEEN_HERO_KEY, seenKeys, 180);

  return orderHeroPool([movieSlide, tvSlide, animeSlide].filter(Boolean) as MediaItem[]);
}

function LazySection({ children, show, placeholderHeight = 0 }: { children: React.ReactNode; show: boolean; placeholderHeight?: number }) {
  return show ? (
    <section
      style={{
        contentVisibility: "auto",
        containIntrinsicSize: `auto ${placeholderHeight || 360}px`,
      }}
    >
      {children}
    </section>
  ) : (
    <div className="relative" style={{ height: placeholderHeight || undefined }}>
      {placeholderHeight > 0 && <div className="absolute inset-0 skeleton-pulse rounded-xl" />}
    </div>
  );
}

// ─── Section heading ──────────────────────────────────────────────────────────
function SectionHeading({
  title,
  subtitle,
  icon: Icon,
  href,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  href?: string;
}) {
  return (
    <div className="flex items-center justify-between mb-6">
      <div className="flex items-center gap-3">
        <div className="w-8 h-[2px] bg-gradient-to-r from-[#7288AE] to-transparent rounded-full" />
        <div>
          <div className="flex items-center gap-2">
            {Icon && <Icon className="w-4 h-4 text-[#7288AE]" />}
            <h2 className="text-lg font-black text-[#EAE0CF] tracking-tight">{title}</h2>
          </div>
          {subtitle && (
            <p className="text-[9px] text-[#7288AE]/50 font-semibold tracking-[0.15em] uppercase mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {href && (
        <Link
          href={href}
          className="flex items-center gap-1 text-xs font-semibold text-white/40 hover:text-[#7288AE] transition-colors group"
        >
          See all <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
        </Link>
      )}
    </div>
  );
}

const FranchiseCard = memo(function FranchiseCard({
  col,
  visibilityClass,
}: {
  col: any;
  visibilityClass: string;
}) {
  const initialSrc = col.poster_path
    ? col.poster_path.startsWith("http")
      ? col.poster_path
      : `https://image.tmdb.org/t/p/w342${col.poster_path}`
    : null;

  const [imgSrc, setImgSrc] = useState<string | null>(initialSrc);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setImgSrc(initialSrc);
    setHasError(false);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setIsLoaded(true);
    } else {
      setIsLoaded(false);
    }
  }, [initialSrc]);

  // Network adaptive fallback on slow connection (>5s)
  useEffect(() => {
    if (isLoaded || hasError || !imgSrc) return;
    const timer = setTimeout(() => {
      if (!isLoaded && !hasError && imgSrc.includes("/w780/")) {
        setImgSrc((prev) => (prev ? prev.replace("/w780/", "/w500/") : null));
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [imgSrc, isLoaded, hasError]);

  const handleImageError = () => {
    if (imgSrc && imgSrc.includes("/w780/")) {
      setImgSrc(imgSrc.replace("/w780/", "/w500/"));
    } else if (imgSrc && imgSrc.includes("/w500/")) {
      setImgSrc(imgSrc.replace("/w500/", "/w342/"));
    } else if (imgSrc && imgSrc.includes("/w342/")) {
      setImgSrc(imgSrc.replace("/w342/", "/w185/"));
    } else {
      setHasError(true);
    }
  };

  const showImg = imgSrc && !hasError;

  return (
    <Link
      href={`/browse/franchise/${col.id}`}
      prefetch={false}
      className={`${visibilityClass} group relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#4B5694]/5 aspect-[2/3] hover:border-white/40 hover:scale-[1.02] hover:-translate-y-1 hover:shadow-xl hover:shadow-black/50 transition-all duration-300 focus:outline-none`}
    >
      {!isLoaded && (
        <div className="absolute inset-0 bg-[#4B5694]/10" />
      )}

      {showImg ? (
        <>
          <img
            ref={imgRef}
            src={imgSrc}
            alt={col.name}
            className={`w-full h-full object-cover transition-opacity duration-500 ease-out group-hover:scale-105 ${
              isLoaded ? "opacity-90 group-hover:opacity-100" : "opacity-0"
            }`}
            loading="lazy"
            decoding="async"
            onLoad={() => setIsLoaded(true)}
            onError={handleImageError}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-transparent opacity-80 group-hover:opacity-100 transition-opacity" />
        </>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center p-3 bg-gradient-to-br from-[#262E36]/90 to-[#12161B] text-center select-none">
          <Layers className="w-6 h-6 text-white/20 mb-1.5" />
          <span className="text-center font-bold text-white/70 text-xs line-clamp-2">{col.name}</span>
        </div>
      )}

      <div className="absolute bottom-0 left-0 right-0 p-2.5 sm:p-3 translate-y-1 group-hover:translate-y-0 transition-transform">
        <h4 className="text-white font-bold text-xs sm:text-[13px] tracking-tight line-clamp-2 drop-shadow-md leading-tight mb-0.5">
          {col.name}
        </h4>
        <span className="text-[9px] uppercase tracking-wider text-white/50 font-black drop-shadow-md">
          Collection
        </span>
      </div>
    </Link>
  );
});

// ─── Main component ───────────────────────────────────────────────────────────
export default function Home() {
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

  const [heroIndex, setHeroIndex] = useState(0);
  const [trending, setTrending] = useState<MediaItem[]>(() => globalHomeCache?.trending || loadHomeFeedFromStorage()?.trending || []);
  const [popular, setPopular] = useState<MediaItem[]>(() => globalHomeCache?.popular || loadHomeFeedFromStorage()?.popular || []);
  const [topRated, setTopRated] = useState<MediaItem[]>(() => globalHomeCache?.topRated || loadHomeFeedFromStorage()?.topRated || []);
  const [topRatedMovies, setTopRatedMovies] = useState<MediaItem[]>(() => {
    if (globalHomeCache?.topRatedMovies?.length) return globalHomeCache.topRatedMovies;
    const stored = loadHomeFeedFromStorage()?.topRatedMovies;
    return stored?.length ? stored.slice(0, 24) : [];
  });
  const [topRatedTv, setTopRatedTv] = useState<MediaItem[]>(() => {
    if (globalHomeCache?.topRatedTv?.length) return globalHomeCache.topRatedTv;
    const stored = loadHomeFeedFromStorage()?.topRatedTv;
    return stored?.length ? stored.slice(0, 24) : [];
  });
  const [recent, setRecent] = useState<MediaItem[]>(() => globalHomeCache?.recent || loadHomeFeedFromStorage()?.recent || []);
  const [trendingMoviesToday, setTrendingMoviesToday] = useState<MediaItem[]>(() => globalHomeCache?.trendingMoviesToday || loadHomeFeedFromStorage()?.trendingMoviesToday || []);
  const [trendingTvToday, setTrendingTvToday] = useState<MediaItem[]>(() => globalHomeCache?.trendingTvToday || loadHomeFeedFromStorage()?.trendingTvToday || []);
  const [heroTrendingFeed, setHeroTrendingFeed] = useState<MediaItem[]>(() => globalHomeCache?.heroTrendingFeed || []);
  const [heroPopularFeed, setHeroPopularFeed] = useState<MediaItem[]>(() => globalHomeCache?.heroPopularFeed || []);
  const [heroTopRatedFeed, setHeroTopRatedFeed] = useState<MediaItem[]>(() => globalHomeCache?.heroTopRatedFeed || []);
  const [heroFeed, setHeroFeed] = useState<MediaItem[]>(() => globalHomeCache?.heroFeed || []);
  const [heroPool, setHeroPool] = useState<MediaItem[]>(() => {
    if (globalHomeCache?.heroPool && globalHomeCache.heroPool.length > 0) {
      return orderHeroPool(globalHomeCache.heroPool);
    }
    const storedHero = loadHomeFeedFromStorage()?.heroPool;
    if (storedHero && storedHero.length > 0) {
      return orderHeroPool(storedHero);
    }
    return [];
  });
  const [recommended, setRecommended] = useState<MediaItem[]>(() => globalHomeCache?.recommended || loadHomeFeedFromStorage()?.recommended || []);
  const [genres, setGenres] = useState<Genre[]>(() => globalHomeCache?.genres || loadHomeFeedFromStorage()?.genres || []);
  const [isLoading, setIsLoading] = useState(() => {
    if (globalHomeCache?.heroPool && globalHomeCache.heroPool.length > 0) return false;
    const stored = loadHomeFeedFromStorage();
    if (stored?.trending && stored.trending.length > 0) return false;
    return true;
  });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [animeList, setAnimeList] = useState<AnimeItem[]>(() => globalHomeCache?.animeList || loadHomeFeedFromStorage()?.animeList || loadCachedAniListItems());
  const [collections, setCollections] = useState<any[]>(() =>
    (globalHomeCache?.collections && globalHomeCache.collections.length > 0)
      ? globalHomeCache.collections
      : INITIAL_COLLECTIONS
  );
  const [animeLoading, setAnimeLoading] = useState(() => {
    if (globalHomeCache?.animeList && globalHomeCache.animeList.length > 0) return false;
    if (loadHomeFeedFromStorage()?.animeList?.length) return false;
    if (loadCachedAniListItems().length > 0) return false;
    return true;
  });
  const [heroArtworkReady, setHeroArtworkReady] = useState(true);
  const [revealedSections, setRevealedSections] = useState(() => {
    if (globalHomeCache?.trending?.length || loadHomeFeedFromStorage()?.trending?.length) {
      return 8;
    }
    return 2;
  });
  const [moodSeed, setMoodSeed] = useState("");
  const [customSections, setCustomSections] = useState<any[]>(() => {
    if (globalCustomSectionsCache !== null) {
      return globalCustomSectionsCache;
    }
    if (globalHomeCache?.customSections && globalHomeCache.customSections.length > 0) {
      return globalHomeCache.customSections;
    }
    return loadCustomSectionsFromSession();
  });
  const [spotlightBanner, setSpotlightBanner] = useState<any | null>(() => {
    if (globalSpotlightCache !== null) {
      return globalSpotlightCache.spotlight;
    }
    if (globalHomeCache?.spotlightBanner !== undefined) {
      return globalHomeCache.spotlightBanner;
    }
    const sessionCached = loadSpotlightFromSession();
    if (sessionCached) {
      globalSpotlightCache = sessionCached;
      return sessionCached.spotlight;
    }
    return null;
  });
  const heroTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [timerReset, setTimerReset] = useState(0);
  // Immediately mark page ready so returning via top-left CineStream logo never stalls on NavigationLoader
  usePageContentReady(true);

  const heroPoolLengthRef = useRef(0);

  useEffect(() => {
    setMoodSeed(`${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`);
  }, []);

  // Listen to spotlight updates (e.g. from Admin Panel saves)
  useEffect(() => {
    const handleSpotlightUpdate = (e: any) => {
      const data = e.detail;
      if (data?.enabled && data.title) {
        const sp = {
          id: data.id || "spotlight",
          title: data.title,
          tagline: data.tagline,
          description: data.description,
          backdrop_path: data.backdropPath || data.backdrop_path,
          poster_path: data.posterPath || data.poster_path,
          target_url: data.targetUrl || data.target_url,
          media_type: data.mediaType || data.media_type || "movie",
          badge: data.badge || "Spotlight",
        };
        globalSpotlightCache = { fetched: true, spotlight: sp };
        if (globalHomeCache) globalHomeCache.spotlightBanner = sp;
        saveSpotlightToSession(sp);
        setSpotlightBanner(sp);
      } else {
        globalSpotlightCache = { fetched: true, spotlight: null };
        if (globalHomeCache) globalHomeCache.spotlightBanner = null;
        saveSpotlightToSession(null);
        setSpotlightBanner(null);
      }
    };
    window.addEventListener("sv:spotlight-updated", handleSpotlightUpdate);
    return () => window.removeEventListener("sv:spotlight-updated", handleSpotlightUpdate);
  }, []);

  // Touch swipe gesture states for mobile Hero banner
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [touchEndX, setTouchEndX] = useState<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.targetTouches[0].clientX);
    setTouchEndX(null);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEndX(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = () => {
    if (touchStartX === null || touchEndX === null) return;
    const distance = touchStartX - touchEndX;
    const isLeftSwipe = distance > 50;
    const isRightSwipe = distance < -50;
    if (isLeftSwipe && heroPool.length > 1) {
      navigateHero(1);
    } else if (isRightSwipe && heroPool.length > 1) {
      navigateHero(-1);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const ADMIN_CACHE_TTL = 30 * 60_000; // 30 minutes

    // Fetch admin-curated custom homepage sections — only if cache is stale
    if (globalCustomSectionsCache === null || Date.now() - globalCustomSectionsCachedAt > ADMIN_CACHE_TTL) {
      fetchJson<{ sections?: any[] }>("/api/home-sections", { cacheTtlMs: ADMIN_CACHE_TTL })
        .then((data) => {
          if (data?.sections && Array.isArray(data.sections) && !cancelled) {
            globalCustomSectionsCache = data.sections;
            globalCustomSectionsCachedAt = Date.now();
            if (globalHomeCache) globalHomeCache.customSections = data.sections;
            saveCustomSectionsToSession(data.sections);
            setCustomSections(data.sections);
          }
        })
        .catch(() => {});
    }

    // Fetch spotlight banner — only if cache is stale
    if (!globalSpotlightCache || Date.now() - globalSpotlightCachedAt > ADMIN_CACHE_TTL) {
      fetchJson<{ enabled?: boolean; spotlight?: any }>("/api/spotlight", { cacheTtlMs: ADMIN_CACHE_TTL })
        .then((data) => {
          if (cancelled) return;
          if (data?.enabled && data.spotlight) {
            globalSpotlightCache = { fetched: true, spotlight: data.spotlight };
            globalSpotlightCachedAt = Date.now();
            if (globalHomeCache) globalHomeCache.spotlightBanner = data.spotlight;
            saveSpotlightToSession(data.spotlight);
            setSpotlightBanner(data.spotlight);
          } else {
            globalSpotlightCache = { fetched: true, spotlight: null };
            globalSpotlightCachedAt = Date.now();
            if (globalHomeCache) globalHomeCache.spotlightBanner = null;
            saveSpotlightToSession(null);
            setSpotlightBanner(null);
          }
        })
        .catch(() => {});
    }

    if (globalHomeCache && globalHomeCache.heroPool && globalHomeCache.heroPool.length > 0) {
      // Hydrate states from cache on back-navigation, even if React state
      // was not properly initialized (e.g. router cache preserved component)
      if (isLoading) setIsLoading(false);
      if (animeLoading) setAnimeLoading(false);
      if (heroPool.length === 0) {
        setHeroPool(orderHeroPool(globalHomeCache.heroPool));
      }
      if (globalHomeCache.customSections && globalHomeCache.customSections.length > 0) {
        setCustomSections(globalHomeCache.customSections);
      }
      if (loadError) setLoadError(null);

      // Only rebuild hero pool when the localStorage TTL has actually expired — same gate
      // used by SPA navigation. This prevents back-navigation from changing the hero mid-session.
      if (isHeroSessionStale() && globalHomeCache.heroFeed && globalHomeCache.heroFeed.length > 0) {
        const freshPool = buildHeroPool({
          trendingMovies: [...(globalHomeCache.trendingMoviesToday || []), ...(globalHomeCache.trending || []).filter((i) => i.media_type === "movie")],
          popularMovies: [...(globalHomeCache.popular || []), ...(globalHomeCache.topRatedMoviesPool || globalHomeCache.topRatedMovies || [])],
          trendingTv: [...(globalHomeCache.trendingTvToday || []), ...(globalHomeCache.trending || []).filter((i) => i.media_type === "tv")],
          popularTv: [...(globalHomeCache.popularTv || []), ...(globalHomeCache.topRatedTvPool || globalHomeCache.topRatedTv || [])],
          trendingAnime: globalHomeCache.trendingAnime || [],
          popularAnime: globalHomeCache.popularAnime || globalHomeCache.animeList || loadCachedAniListItems(),
          fallbackFeed: globalHomeCache.heroFeed,
        });
        if (freshPool.length >= 3) {
          setHeroPool(freshPool);
          saveHeroPoolToSession(freshPool);
          globalHomeCache.heroPool = freshPool;
        }
      } else {
        setHeroPool(orderHeroPool(globalHomeCache.heroPool));
      }
      return;
    }

    // Safety timeout: never let the loading skeleton show indefinitely
    const loadingTimeout = setTimeout(() => {
      if (cancelled) return;
      setIsLoading(false);
      setAnimeLoading(false);
    }, 5000);

    const load = async () => {
      if (heroPool.length === 0) {
        setIsLoading(true);
      }
      setLoadError(null);

      try {
        let resolvedTrendingAnime: AnimeItem[] = [];
        let resolvedPopularAnime: AnimeItem[] = [];

        // Consolidated home endpoint for content rows below the hero
        const homePromise = fetchJson<{
          trending: { results: MediaItem[] };
          popularMovies: { results: MediaItem[] };
          topRatedMovies: { results: MediaItem[] };
          nowPlaying: { results: MediaItem[] };
          popularTv: { results: MediaItem[] };
          topRatedTv: { results: MediaItem[] };
          onTheAir: { results: MediaItem[] };
          animeMovies: { results: MediaItem[] };
          animeTv: { results: MediaItem[] };
          trendingMoviesToday: { results: MediaItem[] };
          trendingTvToday: { results: MediaItem[] };
          genres: { genres: Genre[] };
        }>("/api/tmdb/home?v=5", { cacheTtlMs: 600000 }).catch(() => null);

        // Fetch both trending and all-time popular anime
        const trendingAnimePromise = fetchClientAnime("trending", 1).catch(() => ({ items: [] }));
        const popularAnimePromise = fetchClientAnime("popular", 1).catch(() => ({ items: [] }));
        const animePromise = Promise.all([
          trendingAnimePromise,
          popularAnimePromise,
        ]).then(([trendingRes, popularRes]) => {
          const combined = [...(trendingRes.items || []), ...(popularRes.items || [])];
          const uniqueMap = new Map<string, AnimeItem>();
          combined.forEach((item) => {
            if (item && item.id && !uniqueMap.has(item.id)) {
              uniqueMap.set(item.id, item);
            }
          });
          return {
            items: Array.from(uniqueMap.values()),
            trending: trendingRes.items || [],
            popular: popularRes.items || [],
            hasMore: true
          };
        }).catch(() => ({ items: [], trending: [], popular: [] }));
        const collectionsPromise = fetchJson<{ collections: any[] }>("/api/tmdb/collections", { cacheTtlMs: 86400000 }).catch(() => ({ collections: [] }));

        // Attach background handler for anime so slow AniList queries never block TMDB home rows
        animePromise.then((animeResponse) => {
          if (cancelled) return;
          resolvedTrendingAnime = (animeResponse as any)?.trending || [];
          resolvedPopularAnime = (animeResponse as any)?.popular || [];
          const rawDynamicAnime = ((animeResponse as any)?.items && (animeResponse as any).items.length > 0)
            ? (animeResponse as any).items
            : (resolvedTrendingAnime.length > 0)
              ? resolvedTrendingAnime
              : loadCachedAniListItems();

          if (rawDynamicAnime.length > 0) {
            saveCachedAniListItems(rawDynamicAnime);
          }

          const finalAnimeList = rawDynamicAnime.slice(0, 18);
          setAnimeList(finalAnimeList);
          setAnimeLoading(false);

          if (globalHomeCache) {
            globalHomeCache.animeList = finalAnimeList;
            globalHomeCache.trendingAnime = resolvedTrendingAnime;
            globalHomeCache.popularAnime = resolvedPopularAnime;
            saveHomeFeedToStorage(globalHomeCache);
          }
        }).catch(() => {
          if (!cancelled) setAnimeLoading(false);
        });

        // Await homeData directly so movies, TV, and hero banner render without AniList GraphQL latency
        const homeData = await homePromise;
        if (cancelled) return;

        if (homeData) {
          const trendingSafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.trending?.results || [])
              .filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""))
          );
          const popularSafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.popularMovies?.results || []).map(
              (i) => ({ ...i, media_type: "movie" as const })
            ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""))
          );
          const heroTopSafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.topRatedTv?.results || []).map(
              (i) => ({ ...i, media_type: "tv" as const })
            ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""))
          );
          const heroRecentSafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.nowPlaying?.results || []).map(
              (i) => ({ ...i, media_type: "movie" as const })
            ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""))
          );

          const topRatedMovieSafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.topRatedMovies?.results || []).map(
              (i) => ({ ...i, media_type: "movie" as const })
            ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""))
          );
          const popularTvSafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.popularTv?.results || []).map(
              (i) => ({ ...i, media_type: "tv" as const })
            ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""))
          );
          const onTheAirSafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.onTheAir?.results || []).map(
              (i) => ({ ...i, media_type: "tv" as const })
            ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""))
          );
          const animeMovieSafe = filterReleasedSafeContent(homeData.animeMovies?.results || []).map(
            (i) => ({ ...i, media_type: "movie" as const, genre_ids: i.genre_ids || [16], original_language: "ja" })
          ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""));
          const animeTvSafe = filterReleasedSafeContent(homeData.animeTv?.results || []).map(
            (i) => ({ ...i, media_type: "tv" as const, genre_ids: i.genre_ids || [16], original_language: "ja" })
          ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""));
          const trendingMoviesTodaySafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.trendingMoviesToday?.results || []).map(
              (i) => ({ ...i, media_type: "movie" as const })
            ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || ""))
          );
          const trendingTvTodaySafe = filterExcludeAnime(
            filterReleasedSafeContent(homeData.trendingTvToday?.results || []).map(
              (i) => ({ ...i, media_type: "tv" as const })
            ).filter((i) => !EXCLUDED_LANGS.has(i.original_language || "") && i.original_language !== "ja")
          );

          // Dynamic AniList anime fallback from cache while background query resolves
          const cachedAnime = loadCachedAniListItems();
          const initialAnimeList = (cachedAnime && cachedAnime.length > 0) ? cachedAnime.slice(0, 18) : (globalHomeCache?.animeList || []);
          if (initialAnimeList.length > 0 && resolvedTrendingAnime.length === 0) {
            setAnimeList(initialAnimeList);
            setAnimeLoading(false);
          }

          const recPool = filterExcludeAnime([...popularSafe, ...heroTopSafe, ...trendingSafe, ...heroRecentSafe]);

          const fullHeroFeed = [
            ...trendingSafe,
            ...popularSafe,
            ...heroTopSafe,
            ...heroRecentSafe,
            ...topRatedMovieSafe,
            ...popularTvSafe,
            ...onTheAirSafe,
            ...animeMovieSafe,
            ...animeTvSafe,
            ...trendingMoviesTodaySafe,
            ...trendingTvTodaySafe,
          ];

          const storedFeed = loadHomeFeedFromStorage();
          const effectiveTrendingAnime =
            resolvedTrendingAnime.length > 0
              ? resolvedTrendingAnime
              : (globalHomeCache?.trendingAnime?.length
                  ? globalHomeCache.trendingAnime
                  : (storedFeed?.trendingAnime?.length ? storedFeed.trendingAnime : cachedAnime));
          const effectivePopularAnime =
            resolvedPopularAnime.length > 0
              ? resolvedPopularAnime
              : (globalHomeCache?.popularAnime?.length
                  ? globalHomeCache.popularAnime
                  : (storedFeed?.popularAnime?.length ? storedFeed.popularAnime : cachedAnime));

          // Build a fresh randomized hero pool on every full page load
          const chosenHeroPool = buildHeroPool({
            trendingMovies: [...trendingMoviesTodaySafe, ...trendingSafe.filter((i) => i.media_type === "movie")],
            popularMovies: [...popularSafe, ...topRatedMovieSafe],
            trendingTv: [...trendingTvTodaySafe, ...trendingSafe.filter((i) => i.media_type === "tv")],
            popularTv: [...popularTvSafe, ...heroTopSafe, ...onTheAirSafe],
            trendingAnime: effectiveTrendingAnime,
            popularAnime: effectivePopularAnime,
            fallbackFeed: fullHeroFeed,
          });

          const pickedAllTimeMovies = pickFreshRowItems(topRatedMovieSafe, 24, SEEN_ALLTIME_MOVIES_KEY);
          const pickedAllTimeTv = pickFreshRowItems(heroTopSafe, 24, SEEN_ALLTIME_TV_KEY);
          const shuffledPopularMovies = shuffleArray(popularSafe);
          const shuffledTopTv = shuffleArray(heroTopSafe);

          setTrending(trendingSafe);
          setPopular(shuffledPopularMovies);
          setTopRated(shuffledTopTv);
          setTopRatedMovies(pickedAllTimeMovies);
          setTopRatedTv(pickedAllTimeTv);
          setRecent(heroRecentSafe);
          setTrendingMoviesToday(trendingMoviesTodaySafe);
          setTrendingTvToday(trendingTvTodaySafe);
          setRecommended(shuffleArray(recPool));
          setGenres((homeData.genres?.genres || []).slice(0, 18));
          setHeroTrendingFeed([...trendingSafe, ...trendingMoviesTodaySafe, ...trendingTvTodaySafe]);
          setHeroPopularFeed([...popularSafe, ...popularTvSafe, ...heroRecentSafe]);
          setHeroTopRatedFeed([...heroTopSafe, ...topRatedMovieSafe]);
          saveHeroPoolToSession(chosenHeroPool);
          setHeroPool(chosenHeroPool);

          if (chosenHeroPool.length > 0) {
            // Preload hero slide 1 backdrop image immediately
            if (typeof document !== "undefined" && chosenHeroPool[0]?.backdrop_path) {
              const bg = chosenHeroPool[0].backdrop_path;
              const link = document.createElement("link");
              link.rel = "preload";
              link.as = "image";
              link.href = bg.startsWith("http") ? bg : `https://image.tmdb.org/t/p/w1280${bg}`;
              link.fetchPriority = "high";
              document.head.appendChild(link);
            }

            // Pre-warm logos and TMDB artwork for hero items so artwork displays first with 0 delay
            chosenHeroPool.slice(0, 3).forEach((hItem) => {
              const hTitle = hItem.title || hItem.name || "";
              const anilistId = (hItem as any)?.anilistId;
              const isAnime = hItem.media_type === "anime" || !!anilistId || isTmdbAnime(hItem);
              const isTv = hItem.media_type === "tv" || (!isAnime && !!hItem.first_air_date && !hItem.release_date);
              const isMovie = hItem.media_type === "movie" || (!isAnime && !isTv);
              const effectiveId = (hItem as any)?.tmdbId || hItem.id;
              const cacheKey = `${effectiveId || hItem.id}-${hTitle}`;

              fetch(`/api/tmdb/logo?id=${effectiveId}&type=${isAnime ? "anime" : isMovie ? "movie" : "tv"}&title=${encodeURIComponent(hTitle)}`)
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => {
                  const rawLogo = typeof d?.logoUrl === "string" ? d.logoUrl.trim() : "";
                  const validLogo =
                    rawLogo &&
                    rawLogo !== "null" &&
                    rawLogo !== "__NONE__" &&
                    (rawLogo.startsWith("http") || rawLogo.startsWith("/"))
                      ? rawLogo
                      : null;
                  if (validLogo) {
                    try { sessionStorage.setItem(`logo_v7_${cacheKey}`, validLogo); } catch {}
                    const img = new Image();
                    img.onerror = () => {
                      try { sessionStorage.setItem(`logo_v7_${cacheKey}`, "null"); } catch {}
                    };
                    img.src = validLogo;
                  } else if (d && typeof d === "object") {
                    try { sessionStorage.setItem(`logo_v7_${cacheKey}`, "null"); } catch {}
                  }
                  if (d?.backdropUrl || d?.posterUrl) {
                    try {
                      sessionStorage.setItem(`artwork_v1_${cacheKey}`, JSON.stringify({
                        backdropUrl: d.backdropUrl || null,
                        posterUrl: d.posterUrl || null,
                      }));
                    } catch {}
                    if (d.backdropUrl) {
                      const bImg = new Image();
                      bImg.src = d.backdropUrl;
                      // Update heroPool item only if backdrop_path actually changed
                      setHeroPool((prev) => {
                        const target = prev.find((item) => item.id === hItem.id);
                        if (!target || target.backdrop_path === d.backdropUrl) return prev;
                        return prev.map((item) =>
                          item.id === hItem.id
                            ? { ...item, backdrop_path: d.backdropUrl, poster_path: d.posterUrl || item.poster_path }
                            : item
                        );
                      });
                    }
                  }
                })
                .catch(() => {});
            });
          }

          // Release hero and top rows immediately
          setIsLoading(false);

          collectionsPromise.then((collectionsData) => {
            if (cancelled) return;
            const validCollections = (collectionsData?.collections && collectionsData.collections.length > 0)
              ? collectionsData.collections
              : INITIAL_COLLECTIONS;
            setCollections(validCollections);
            if (globalHomeCache) globalHomeCache.collections = validCollections;
          }).catch(() => {});

          globalHomeCache = {
            trending: trendingSafe,
            popular: shuffledPopularMovies,
            topRated: shuffledTopTv,
            topRatedMovies: pickedAllTimeMovies,
            topRatedTv: pickedAllTimeTv,
            topRatedMoviesPool: topRatedMovieSafe,
            topRatedTvPool: heroTopSafe,
            recent: heroRecentSafe,
            trendingMoviesToday: trendingMoviesTodaySafe,
            trendingTvToday: trendingTvTodaySafe,
            popularTv: popularTvSafe,
            trendingAnime: effectiveTrendingAnime,
            popularAnime: effectivePopularAnime,
            heroTrendingFeed: [...trendingSafe, ...trendingMoviesTodaySafe, ...trendingTvTodaySafe],
            heroPopularFeed: [...popularSafe, ...popularTvSafe, ...heroRecentSafe],
            heroTopRatedFeed: [...heroTopSafe, ...topRatedMovieSafe],
            heroFeed: fullHeroFeed,
            heroPool: chosenHeroPool,
            recommended: recPool,
            genres: (homeData.genres?.genres || []).slice(0, 18),
            animeList: initialAnimeList.length > 0 ? initialAnimeList : (globalHomeCache?.animeList || []),
            collections: INITIAL_COLLECTIONS,
            spotlightBanner: globalSpotlightCache?.spotlight ?? spotlightBanner ?? null,
            customSections: globalCustomSectionsCache ?? (customSections.length > 0 ? customSections : undefined),
          };
          saveHomeFeedToStorage(globalHomeCache);
        } else {
          setIsLoading(false);
          setAnimeLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : "Failed to load content");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
          setAnimeLoading(false);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
      clearTimeout(loadingTimeout);
    };
  }, []);

  const activeHeroCandidate = heroPool[heroIndex] || heroPool[0] || null;
  const hero = spotlightBanner ? {
    id: spotlightBanner.id || "spotlight",
    title: spotlightBanner.title,
    name: spotlightBanner.title,
    overview: spotlightBanner.description || "",
    backdrop_path: spotlightBanner.backdrop_path || spotlightBanner.backdropPath || "",
    poster_path: spotlightBanner.poster_path || spotlightBanner.posterPath || "",
    media_type: spotlightBanner.media_type || spotlightBanner.mediaType || "movie",
    vote_average: 9.2,
    release_date: "",
    isSpotlight: true,
    targetUrl: spotlightBanner.target_url || spotlightBanner.targetUrl || "",
    badge: spotlightBanner.badge || "Spotlight",
  } : activeHeroCandidate;

  // Keep the ref in sync for use inside callbacks (avoids stale closure)
  useEffect(() => { heroPoolLengthRef.current = heroPool.length; }, [heroPool]);

  // ── Manual navigation helpers (reset the auto-rotation timer) ──────────────
  const goToHero = useCallback((index: number) => {
    setHeroIndex(index);
    setTimerReset((c) => c + 1);
  }, []);

  const navigateHero = useCallback((dir: 1 | -1) => {
    setHeroIndex((prev) => (prev + dir + heroPoolLengthRef.current) % heroPoolLengthRef.current);
    setTimerReset((c) => c + 1);
  }, []);

  // ── Clamp heroIndex when heroPool shrinks (safety net) ──────────────────
  useEffect(() => {
    if (heroPool.length > 0 && heroIndex >= heroPool.length) {
      setHeroIndex(0);
    }
  }, [heroPool.length, heroIndex]);

  // ── Preload hero artwork: Slide 0 immediately, and next 2 slides sequentially in background ──
  useEffect(() => {
    if (!heroPool || heroPool.length === 0) return;

    // Helper to preload a single slide's backdrop and logo
    const preloadItem = (item: MediaItem, priority: "high" | "low" = "low") => {
      const path = item.backdrop_path || item.poster_path;
      if (path) {
        const fastUrl = path.startsWith("http") ? path : `https://image.tmdb.org/t/p/w1280${path}`;
        const img = new Image();
        if (priority === "high") {
          img.fetchPriority = "high";
        }
        img.src = fastUrl;
      }

      // Preload logo artwork
      const title = item.title || item.name || "";
      const anilistId = (item as any)?.anilistId;
      const isAnime = item.media_type === "anime" || !!anilistId || isTmdbAnime(item);
      const isTv = item.media_type === "tv" || (!isAnime && !!item.first_air_date && !item.release_date);
      const isMovie = item.media_type === "movie" || (!isAnime && !isTv);
      const effectiveId = (item as any)?.tmdbId || item.id;
      const mediaType = isAnime ? "anime" : isMovie ? "movie" : "tv";
      const cacheKey = `${effectiveId || item.id}-${title}`;

      const cached = typeof window !== "undefined" ? sessionStorage.getItem(`logo_v7_${cacheKey}`) : null;
      const isValidCachedLogo =
        !!cached &&
        cached !== "null" &&
        cached !== "__NONE__" &&
        (cached.startsWith("http") || cached.startsWith("/"));
      if (isValidCachedLogo) {
        const normalizedCached =
          cached.includes("image.tmdb.org/t/p/") &&
          !cached.includes("/t/p/original/") &&
          /\.svg(\?.*)?$/i.test(cached)
            ? cached.replace(/\.svg(\?.*)?$/i, ".png$1")
            : cached;
        if (normalizedCached !== cached) {
          try { sessionStorage.setItem(`logo_v7_${cacheKey}`, normalizedCached); } catch {}
        }
        const logoImg = new Image();
        if (priority === "high") logoImg.fetchPriority = "high";
        logoImg.onerror = () => {
          try { sessionStorage.setItem(`logo_v7_${cacheKey}`, "null"); } catch {}
        };
        logoImg.src = normalizedCached;
      }

      const cachedArt = typeof window !== "undefined" ? sessionStorage.getItem(`artwork_v1_${cacheKey}`) : null;
      if (cachedArt) {
        try {
          const parsed = JSON.parse(cachedArt);
          if (parsed?.backdropUrl) {
            const bImg = new Image();
            if (priority === "high") bImg.fetchPriority = "high";
            bImg.src = parsed.backdropUrl;
          }
        } catch {}
      }

      if (!cached && title) {
        fetch(`/api/tmdb/logo?id=${effectiveId}&type=${mediaType}&title=${encodeURIComponent(title)}`, {
          cache: "force-cache",
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            const rawLogo = typeof data?.logoUrl === "string" ? data.logoUrl.trim() : "";
            const validLogo =
              rawLogo &&
              rawLogo !== "null" &&
              rawLogo !== "__NONE__" &&
              (rawLogo.startsWith("http") || rawLogo.startsWith("/"))
                ? rawLogo
                : null;
            if (validLogo) {
              try { sessionStorage.setItem(`logo_v7_${cacheKey}`, validLogo); } catch {}
              const logoImg = new Image();
              logoImg.onerror = () => {
                try { sessionStorage.setItem(`logo_v7_${cacheKey}`, "null"); } catch {}
              };
              logoImg.src = validLogo;
            } else if (data && typeof data === "object") {
              try { sessionStorage.setItem(`logo_v7_${cacheKey}`, "null"); } catch {}
            }
            if (data?.backdropUrl) {
              try {
                sessionStorage.setItem(`artwork_v1_${cacheKey}`, JSON.stringify({
                  backdropUrl: data.backdropUrl || null,
                  posterUrl: data.posterUrl || null,
                }));
              } catch {}
              const bImg = new Image();
              bImg.src = data.backdropUrl;
            }
          })
          .catch(() => {});
      }
    };

    // Phase 1: Only fetch & preload the first slide's artwork immediately
    const currentSlide = heroPool[heroIndex] || heroPool[0];
    if (currentSlide) {
      preloadItem(currentSlide, "high");
    }

    // Phase 2: ONLY AFTER first slide artwork is ready, prefetch the next 2 slides during the 10-second idle window
    if (heroArtworkReady && heroPool.length > 1) {
      const timer = setTimeout(() => {
        const next1 = heroPool[(heroIndex + 1) % heroPool.length];
        const next2 = heroPool[(heroIndex + 2) % heroPool.length];
        if (next1) preloadItem(next1, "low");
        if (next2) preloadItem(next2, "low");
      }, 400);

      return () => clearTimeout(timer);
    }
  }, [heroPool, heroIndex, heroArtworkReady]);

  // ── Auto-rotation timer (10 seconds, resets on manual nav) ─────────────
  useEffect(() => {
    if (heroPool.length <= 1) return;
    if (heroTimerRef.current) clearInterval(heroTimerRef.current);
    heroTimerRef.current = setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroPoolLengthRef.current);
    }, 10000);
    return () => {
      if (heroTimerRef.current) clearInterval(heroTimerRef.current);
    };
  }, [heroPool, timerReset]);

  const rawActiveBackdropUrl = hero?.backdrop_path
    ? hero.backdrop_path.startsWith("http")
      ? hero.backdrop_path
      : `https://image.tmdb.org/t/p/w300${hero.backdrop_path}`
    : hero?.poster_path
    ? hero.poster_path.startsWith("http")
      ? hero.poster_path
      : `https://image.tmdb.org/t/p/w342${hero.poster_path}`
    : null;
  const activeBackdropUrl = rawActiveBackdropUrl
    ? rawActiveBackdropUrl.replace(/\/t\/p\/(original|w1280|w780)\//, "/t/p/w300/")
    : null;

  // Smooth ambient backdrop & color crossfading
  const [ambientBackdrop, setAmbientBackdrop] = useState<{ current: string | null; previous: string | null }>({
    current: activeBackdropUrl,
    previous: null,
  });

  useEffect(() => {
    if (activeBackdropUrl && activeBackdropUrl !== ambientBackdrop.current) {
      setAmbientBackdrop((prev) => ({
        current: activeBackdropUrl,
        previous: prev.current,
      }));
      const t = setTimeout(() => {
        setAmbientBackdrop((prev) => ({ ...prev, previous: null }));
      }, 1100);
      return () => clearTimeout(t);
    }
  }, [activeBackdropUrl, ambientBackdrop.current]);

  // ── Hero renders immediately (native fetchPriority="high" image pipeline, zero JS decode stall) ──
  useEffect(() => {
    setHeroArtworkReady(Boolean(hero));
  }, [hero]);

  // ── Modular Progressive Hydration of Sections Below the Hero ─────────
  useEffect(() => {
    if (heroArtworkReady) {
      const raf = requestAnimationFrame(() => setRevealedSections(8));
      return () => cancelAnimationFrame(raf);
    }
  }, [heroArtworkReady]);

  return (
    <div className={`relative min-h-screen ${pageBgClass} text-foreground pb-20 overflow-x-clip`}>
      {/* Ambient Hero Backdrop Glow — ONLY active for the "global" theme! */}
      {isGlobalTheme && (ambientBackdrop.current || ambientBackdrop.previous) && (
        <div
          className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
          style={{
            transform: "translate3d(0, 0, 0)",
            contain: "strict",
            backfaceVisibility: "hidden",
          }}
        >
          {ambientBackdrop.previous && (
            <img
              src={ambientBackdrop.previous}
              alt=""
              decoding="async"
              className="absolute top-0 left-0 w-[25%] h-[25%] origin-top-left object-cover blur-[16px] opacity-0 scale-[4.5] saturate-[1.85] transition-opacity duration-1000 ease-in-out pointer-events-none"
              style={{
                backfaceVisibility: "hidden",
              }}
              aria-hidden
            />
          )}
          {ambientBackdrop.current && (
            <img
              key={ambientBackdrop.current}
              src={ambientBackdrop.current}
              alt=""
              decoding="async"
              className="absolute top-0 left-0 w-[25%] h-[25%] origin-top-left object-cover blur-[16px] opacity-[0.76] scale-[4.5] saturate-[1.85] transition-opacity duration-1000 ease-in-out pointer-events-none animate-in fade-in duration-1000"
              style={{
                backfaceVisibility: "hidden",
              }}
              aria-hidden
            />
          )}
          {/* Subtle uniform overlay allowing light and vibrant hero colors to permeate the entire home page */}
          <div className="absolute inset-0 bg-[#07080d]/25" />
        </div>
      )}



      <style jsx global>{`
        @keyframes heroProgress {
          from { width: 0%; }
          to { width: 100%; }
        }
      `}</style>

      <Sidebar />
      <main className="relative z-10 w-full bleed-header">

        {/* ─── HERO BANNER ─── */}
        {hero && heroArtworkReady ? (
          <div
            className="relative group/hero select-none animate-in fade-in duration-500"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            {/* Top-Left Fixed Live Announcement */}
            <HeroAnnouncement />

            <HeroBanner key={`${hero.id}-${(hero as any).anilistId || ''}-${heroIndex}`} item={hero} />
            {/* Hero dot / progress pill timer indicators */}
            {!spotlightBanner && heroPool.length > 1 && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 z-30">
                {heroPool.map((_, i) => {
                  const isActive = i === heroIndex;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => goToHero(i)}
                      className={`transition-all duration-300 rounded-full cursor-pointer relative overflow-hidden flex items-center ${
                        isActive
                          ? "w-11 h-2.5 bg-white/20 shadow-lg ring-1 ring-white/30"
                          : "w-2 h-2 bg-white/30 hover:bg-white/60"
                      }`}
                      aria-label={`Go to slide ${i + 1}`}
                    >
                      {isActive && (
                        <span
                          key={`timer-${heroIndex}-${timerReset}`}
                          className="absolute inset-y-0 left-0 bg-white rounded-full"
                          style={{
                            animation: "heroProgress 10s linear forwards",
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {/* Hero Left/Right navigation buttons — ONLY show in normal auto-rotation mode */}
            {!spotlightBanner && heroPool.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => navigateHero(-1)}
                  className="hidden md:flex absolute left-4 lg:left-8 top-1/2 -translate-y-1/2 z-30 w-10 lg:w-12 h-10 lg:h-12 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 items-center justify-center text-white transition-all active:scale-90 group focus:outline-none backdrop-blur-md shadow-lg duration-300 opacity-70 lg:opacity-0 lg:group-hover/hero:opacity-100"
                  aria-label="Previous slide"
                >
                  <ChevronLeft className="w-5 lg:w-6 h-5 lg:h-6 group-hover:-translate-x-0.5 transition-transform text-white" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateHero(1)}
                  className="hidden md:flex absolute right-4 lg:right-8 top-1/2 -translate-y-1/2 z-30 w-10 lg:w-12 h-10 lg:h-12 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 items-center justify-center text-white transition-all active:scale-90 group focus:outline-none backdrop-blur-md shadow-lg duration-300 opacity-70 lg:opacity-0 lg:group-hover/hero:opacity-100"
                  aria-label="Next slide"
                >
                  <ChevronRight className="w-5 lg:w-6 h-5 lg:h-6 group-hover:translate-x-0.5 transition-transform text-white" />
                </button>
              </>
            )}
          </div>
        ) : (
          !loadError && (
            <HeroSkeleton />
          )
        )}

        {loadError && (
          <div className="w-full px-4 sm:px-6 md:px-8 lg:px-12 pt-6">
            <div className="rounded-2xl border border-[#7288AE]/20 bg-[#4B5694]/10 p-4 text-sm text-[#7288AE]">
              {loadError}
            </div>
          </div>
        )}

        {/* ─── CONTINUE WATCHING ─── */}
        <ContinueWatching />

        <div className="w-full px-3 md:px-6 lg:px-8 xl:px-10 py-6 space-y-7">

          {/* ─── TOP 10 MOVIES TODAY ─── */}
          <LazySection show={revealedSections >= 1} placeholderHeight={380}>
            <MediaRow
              title="Top 10 Movies Today"
              items={trendingMoviesToday}
              isLoading={isLoading}
              isTop10={true}
              accentIcon={TRENDING_ACCENT_ICON}
            />
          </LazySection>

          {/* ─── TOP 10 SHOWS TODAY ─── */}
          <LazySection show={revealedSections >= 1} placeholderHeight={380}>
            <MediaRow
              title="Top 10 Shows Today"
              items={trendingTvToday}
              isLoading={isLoading}
              isTop10={true}
              accentIcon={TRENDING_ACCENT_ICON}
            />
          </LazySection>

          {/* ─── TOP 10 ANIME TODAY ─── */}
          <LazySection show={revealedSections >= 1} placeholderHeight={380}>
            <AnimeRow
              title="Top 10 Anime Today"
              items={animeList}
              isLoading={animeLoading}
              isTop10={true}
              seeAllHref="/anime"
            />
          </LazySection>

          {/* ─── THEMATIC UNIVERSE (BROWSE BY MOOD) ─── */}
          <LazySection show={revealedSections >= 1} placeholderHeight={220}>
            <SectionHeading title="Browse by Mood" subtitle="Pick your vibe" />
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-5 2xl:grid-cols-10 gap-2.5 md:gap-3">
              {MOOD_CATEGORIES.map((g) => (
                <Link
                  key={g.id}
                  href={`/browse/theme/${g.id}?shuffle=1${moodSeed ? `&seed=${encodeURIComponent(moodSeed)}` : ""}`}
                  prefetch={false}
                  className="group relative overflow-hidden rounded-xl flex flex-col justify-between p-3.5 h-[92px] transition-all duration-300 hover:brightness-110 hover:scale-[1.02] active:scale-[0.98] ring-1 ring-white/[0.06] shadow-[0_10px_24px_rgba(0,0,0,0.18)]"
                  style={{ backgroundColor: g.color }}
                >
                  {/* Title */}
                  <span className="text-white font-black text-base leading-tight tracking-tight drop-shadow-sm z-10 relative">
                    {g.name}
                  </span>

                  {/* Rotated poster-card element — Spotify style */}
                  <div
                    className="absolute bottom-[-8px] right-[-8px] w-[62px] h-[62px] rounded-lg shadow-2xl flex items-center justify-center text-3xl rotate-[20deg] transition-transform duration-500 group-hover:scale-105"
                    style={{ backgroundColor: g.iconBg, boxShadow: `0 8px 24px rgba(0,0,0,0.5)` }}
                  >
                    {g.icon}
                  </div>
                </Link>
              ))}
            </div>
          </LazySection>

          {/* ─── 2. ALL-TIME POPULAR MOVIES ─── */}
          <LazySection show={revealedSections >= 2} placeholderHeight={360}>
            <MediaRow
              title="All-Time Popular Movies"
              items={topRatedMovies}
              isLoading={isLoading}
              largeTitle={true}
              seeAllHref="/browse/movies/popular"
              accentIcon={STAR_ACCENT_ICON}
            />
          </LazySection>

          {/* ─── 3. ALL-TIME POPULAR TV SHOWS ─── */}
          <LazySection show={revealedSections >= 3} placeholderHeight={360}>
            <MediaRow
              title="All-Time Popular TV Shows"
              items={topRatedTv}
              isLoading={isLoading}
              largeTitle={true}
              seeAllHref="/browse/tv/popular"
              accentIcon={STAR_ACCENT_ICON}
            />
          </LazySection>

          {/* ─── STREAMING SERVICES HUB ─── */}
          <LazySection show={revealedSections >= 4} placeholderHeight={380}>
            <TrendingProvidersHub />
          </LazySection>

          {/* ─── EPIC FRANCHISES ─── */}
          {collections.length > 0 && (
            <LazySection show={revealedSections >= 6} placeholderHeight={300}>
              <SectionHeading
                title="Epic Franchises"
                subtitle="Binge your favorite universes in order"
                href="/browse/franchises"
              />
              <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8 2xl:grid-cols-9 3xl:grid-cols-10 gap-2 sm:gap-2.5">
                {collections.slice(0, 20).map((col, idx) => {
                  const visibilityClass =
                    idx < 8
                      ? "block"
                      : idx < 10
                      ? "hidden sm:block"
                      : idx < 12
                      ? "hidden md:block"
                      : idx < 14
                      ? "hidden lg:block"
                      : idx < 16
                      ? "hidden xl:block"
                      : idx < 18
                      ? "hidden 2xl:block"
                      : "hidden 3xl:block";

                  return (
                    <FranchiseCard
                      key={col.id}
                      col={col}
                      visibilityClass={visibilityClass}
                    />
                  );
                })}
              </div>
              {collections.length > 0 && (
                <div className="mt-7 pb-8 pt-1 flex justify-center">
                  <Link
                    href="/browse/franchises"
                    className="group relative inline-flex items-center gap-3 px-8 py-3.5 rounded-full bg-[#262E36]/95 hover:bg-white/15 backdrop-blur-xl border border-white/20 text-[#D3D1CE] hover:text-white text-sm font-extrabold tracking-wide shadow-[0_8px_24px_rgba(0,0,0,0.45)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.6)] hover:border-white/35 hover:scale-[1.03] active:scale-95 transition-all duration-300 overflow-hidden sheen-wrapper cursor-pointer"
                  >
                    <Layers className="w-4 h-4 text-[#D3D1CE] transition-transform duration-300" />
                    <span>View More Franchises</span>
                    <ChevronRight className="w-4 h-4 text-[#D3D1CE] group-hover:translate-x-1 transition-transform duration-300" />
                  </Link>
                </div>
              )}
            </LazySection>
          )}

          {/* ─── DYNAMIC CUSTOM HOMEPAGE SECTIONS (Admin Controlled) ─── */}
          {customSections.map((sec, secIdx) => {
            let IconComponent = Film;
            if (sec.icon === "Sparkles") IconComponent = Sparkles;
            else if (sec.icon === "Flame") IconComponent = Flame;
            else if (sec.icon === "Tv") IconComponent = Tv;
            else if (sec.icon === "Star") IconComponent = Star;
            else if (sec.icon === "Heart") IconComponent = Heart;
            else if (sec.icon === "Trophy") IconComponent = Trophy;
            else if (sec.icon === "Bookmark") IconComponent = Bookmark;
            else if (sec.icon === "Play") IconComponent = Play;
            else if (sec.icon === "Clapperboard") IconComponent = Clapperboard;
            else if (sec.icon === "Compass") IconComponent = Compass;
            else if (sec.icon === "Zap") IconComponent = Zap;
            else if (sec.icon === "Award") IconComponent = Award;

            return (
              <LazySection key={sec.id || secIdx} show={true} placeholderHeight={360}>
                <MediaRow
                  title={sec.title}
                  items={sec.items || []}
                  isLoading={false}
                  accentIcon={<IconComponent className="w-4 h-4 text-primary" />}
                />
              </LazySection>
            );
          })}

          {/* ─── FOOTER TAG ─── */}
          <footer className="border-t border-white/10 pt-10 pb-8 flex flex-col items-center justify-center gap-4">
            <div className="flex items-center gap-2">
              <img src="/logo-icon.svg" alt="CineStream" className="w-7 h-7 opacity-90" />
              <span className="text-base font-black tracking-widest text-[#D3D1CE]">
                CINE<span className="text-[#B3B7BA]">STREAM</span>
              </span>
            </div>
            <div className="flex flex-col items-center text-center gap-2">
              <p className="text-xs sm:text-sm text-white/70 font-semibold tracking-wide">
                Movies. TV. Anime. All in one place.
              </p>
              <p className="text-[10px] sm:text-xs text-white/40 max-w-md px-4 font-medium leading-relaxed">
                CineStream does not host any media, it only provides media from open sources!
              </p>
            </div>
          </footer>

        </div>
      </main>
    </div>
  );
}
