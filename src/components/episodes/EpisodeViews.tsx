"use client";

import { useState, useEffect, useRef, useMemo, memo, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  List,
  LayoutGrid,
  Hash,
  Play,
  Lock,
  Star,
  Clock,
  Check,
  Search,
  X,
  ArrowUpDown,
  EyeOff,
  Eye,
  CheckCircle2,
  RotateCcw,
  Info,
  Calendar,
} from "lucide-react";

export type EpisodeViewMode = "list" | "grid" | "numbers";

export interface EpisodeItem {
  key: string;
  number: number;
  title: string;
  description?: string | null;
  thumbnail?: string | null;
  airDate?: string | null;
  runtime?: number | null;
  rating?: number | null;
  hasRating?: boolean;
  isFiller?: boolean;
  isReleased: boolean;
  isSelected?: boolean;
  isPlaying?: boolean;
  isWatched?: boolean;
  portrait?: boolean;
  spoilerFree?: boolean;
  onToggleWatched?: () => void;
  onClick: () => void;
}

const VIEW_ICONS: Record<EpisodeViewMode, ReactNode> = {
  list: <List className="w-4 h-4" />,
  grid: <LayoutGrid className="w-4 h-4" />,
  numbers: <Hash className="w-4 h-4" />,
};

const VIEW_LABELS: Record<EpisodeViewMode, string> = {
  list: "List",
  grid: "Grid",
  numbers: "Numbers",
};

// ── View Selector ───────────────────────────────────────────────────────────
interface EpisodeViewSelectorProps {
  mode: EpisodeViewMode;
  onChange: (mode: EpisodeViewMode) => void;
  views?: EpisodeViewMode[];
}

export function EpisodeViewSelector({ mode, onChange, views = ["list", "grid"] }: EpisodeViewSelectorProps) {
  return (
    <div className="inline-flex items-center gap-1 p-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] shadow-sm backdrop-blur-sm">
      {views.map((view) => (
        <button
          key={view}
          onClick={() => onChange(view)}
          aria-pressed={mode === view}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all duration-200",
            mode === view
              ? "bg-white/[0.1] text-white shadow-sm ring-1 ring-white/10"
              : "text-white/45 hover:text-white/85 hover:bg-white/[0.04]"
          )}
        >
          {VIEW_ICONS[view]}
          {VIEW_LABELS[view]}
        </button>
      ))}
    </div>
  );
}

// ── Helpers ─────────────────────────────────────────────────────────────────
function formatAirDate(dateValue?: string | null): string | null {
  if (!dateValue) return null;
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatEpisodeNumber(num: number): string {
  return String(num).padStart(2, "0");
}

function handleKeyClick(e: KeyboardEvent, onClick: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    onClick();
  }
}

// ── Episode Controls Toolbar (Search + Sort + Spoiler-Free + Mark Season Watched) ──
export interface EpisodeControlsToolbarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  sortOrder: "asc" | "desc";
  onToggleSortOrder: () => void;
  spoilerFree: boolean;
  onToggleSpoilerFree: () => void;
  onMarkSeasonWatched?: () => void;
  onResetWatched?: () => void;
  hasWatchedAny?: boolean;
  totalEpisodes?: number;
}

export const EpisodeControlsToolbar = memo(function EpisodeControlsToolbar({
  searchQuery,
  onSearchChange,
  sortOrder,
  onToggleSortOrder,
  spoilerFree,
  onToggleSpoilerFree,
  onMarkSeasonWatched,
  onResetWatched,
  hasWatchedAny = false,
  totalEpisodes = 0,
}: EpisodeControlsToolbarProps) {
  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] backdrop-blur-xl p-2.5 sm:p-3 mb-5">
      {/* Search Input */}
      <div className="relative flex-1 min-w-[200px] max-w-md">
        <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={`Search ${totalEpisodes > 0 ? `${totalEpisodes} ` : ""}episodes by title or #...`}
          className="w-full h-9 pl-9 pr-8 rounded-xl bg-white/[0.05] hover:bg-white/[0.08] focus:bg-white/[0.09] border border-white/[0.1] focus:border-white/30 text-xs sm:text-sm font-semibold text-white placeholder:text-white/35 focus:outline-none transition-all"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/45 hover:text-white p-0.5 rounded-full cursor-pointer"
            aria-label="Clear episode search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Oldest / Newest Sort Toggle */}
        <button
          type="button"
          onClick={onToggleSortOrder}
          title={sortOrder === "asc" ? "Sorted Oldest First (Click for Newest)" : "Sorted Newest First (Click for Oldest)"}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-extrabold text-white/80 hover:text-white transition-all cursor-pointer active:scale-95"
        >
          <ArrowUpDown className="w-3.5 h-3.5 text-sky-400" />
          <span>{sortOrder === "asc" ? "Oldest" : "Newest"}</span>
        </button>

        {/* Spoiler-Free Toggle */}
        <button
          type="button"
          onClick={onToggleSpoilerFree}
          title="Keep thumbnails and synopses of unwatched episodes blurred to prevent spoilers"
          className={cn(
            "inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-extrabold transition-all cursor-pointer active:scale-95",
            spoilerFree
              ? "bg-amber-400/20 border-amber-400/40 text-amber-300 shadow-sm"
              : "bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white/75 hover:text-white"
          )}
        >
          {spoilerFree ? (
            <EyeOff className="w-3.5 h-3.5 text-amber-300" />
          ) : (
            <Eye className="w-3.5 h-3.5 text-white/50" />
          )}
          <span>Spoiler-Free</span>
        </button>

        {/* Mark Season Watched */}
        {onMarkSeasonWatched && (
          <button
            type="button"
            onClick={onMarkSeasonWatched}
            title="Mark all released episodes in this season as watched"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-xs font-extrabold text-emerald-300 transition-all cursor-pointer active:scale-95"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Mark Season Watched</span>
          </button>
        )}

        {/* Reset Watched */}
        {hasWatchedAny && onResetWatched && (
          <button
            type="button"
            onClick={onResetWatched}
            title="Reset watched episodes for this season"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/30 text-xs font-extrabold text-white/70 hover:text-rose-300 transition-all cursor-pointer active:scale-95"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </div>
  );
});

// ── Robust Episode Thumbnail Component with Shimmer & Fallback ───────────────
const EpisodeThumbnailImage = memo(function EpisodeThumbnailImage({
  thumbnail,
  title,
  number,
  blurSpoiler = false,
}: {
  thumbnail?: string | null;
  title: string;
  number: number;
  blurSpoiler?: boolean;
}) {
  const [imgSrc, setImgSrc] = useState<string | null>(thumbnail || null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setImgSrc(thumbnail || null);
    setHasError(false);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setIsLoaded(true);
    } else {
      setIsLoaded(false);
    }
  }, [thumbnail]);

  // Network-adaptive fallback on slow internet: if high-res still stalls >5s, try w300
  useEffect(() => {
    if (isLoaded || hasError || !imgSrc) return;
    const timer = setTimeout(() => {
      if (!isLoaded && !hasError && (imgSrc.includes("/w780/") || imgSrc.includes("/original/"))) {
        setImgSrc((prev) => prev ? prev.replace(/\/w780\/|\/original\//, "/w300/") : null);
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [imgSrc, isLoaded, hasError]);

  const handleImageError = () => {
    if (imgSrc && imgSrc.includes("/w780/")) {
      setImgSrc(imgSrc.replace("/w780/", "/w500/"));
    } else if (imgSrc && imgSrc.includes("/w500/")) {
      setImgSrc(imgSrc.replace("/w500/", "/w300/"));
    } else if (imgSrc && imgSrc.includes("/w300/")) {
      setImgSrc(imgSrc.replace("/w300/", "/w185/"));
    } else if (imgSrc && imgSrc.includes("/w185/")) {
      setImgSrc(imgSrc.replace("/w185/", "/original/"));
    } else {
      setHasError(true);
    }
  };

  const showImg = imgSrc && !hasError;

  return (
    <div className="relative w-full h-full overflow-hidden bg-white/[0.04]">
      {/* Ambient glass shimmer skeleton — stays active while downloading on slow internet */}
      {!isLoaded && (
        <div className="absolute inset-0 bg-gradient-to-br from-white/[0.08] via-white/[0.02] to-transparent animate-pulse pointer-events-none" />
      )}

      {showImg ? (
        <img
          ref={imgRef}
          src={imgSrc}
          alt={title}
          loading="lazy"
          decoding="async"
          onLoad={() => setIsLoaded(true)}
          onError={handleImageError}
          className={cn(
            "w-full h-full object-cover transition-all duration-500 ease-out",
            !blurSpoiler && "group-hover:scale-105",
            isLoaded ? "opacity-100" : "opacity-0",
            blurSpoiler && "blur-2xl scale-125 brightness-[0.65]"
          )}
        />
      ) : (
        /* Polished fallback when thumbnail is unavailable — NEVER a flat black box */
        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#262E36]/90 to-[#12161B] p-2 text-center select-none">
          <Play className="w-6 h-6 sm:w-8 sm:h-8 text-white/20 mb-1" />
          <span className="text-[10px] sm:text-xs font-black text-white/30 tracking-widest uppercase">
            EP {formatEpisodeNumber(number)}
          </span>
        </div>
      )}
    </div>
  );
});

// ── List Card (Netflix-Style Cinematic Row) ───────────────────────────────────
export const EpisodeListCard = memo(function EpisodeListCard({ item }: { item: EpisodeItem }) {
  const isUpcoming = item.isReleased === false;
  const dateLabel = formatAirDate(item.airDate);
  const isSpoilerProtected = Boolean(item.spoilerFree && !item.isWatched && !item.isPlaying);

  return (
    <div
      onClick={item.onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => handleKeyClick(e, item.onClick)}
      title={`Episode ${item.number}${item.isFiller ? " (Filler)" : ""}`}
      className={cn(
        "group relative flex flex-col md:flex-row items-start md:items-center gap-4 sm:gap-6 p-3.5 sm:p-5 rounded-2xl border transition-colors transition-shadow duration-200 cursor-pointer select-none touch-manipulation overflow-hidden w-full",
        item.isSelected
          ? "border-primary/50 bg-gradient-to-r from-primary/15 via-white/[0.03] to-white/[0.01] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.6)] ring-1 ring-primary/30"
          : isUpcoming
          ? "bg-white/[0.015] border-white/[0.05] hover:bg-white/[0.035] hover:border-white/[0.1]"
          : "bg-white/[0.03] hover:bg-white/[0.065] border-white/[0.07] hover:border-white/[0.18] hover:shadow-[0_16px_36px_-12px_rgba(0,0,0,0.7)]"
      )}
    >
      {/* Top subtle highlight */}
      <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/15 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />

      {/* Large Netflix-style episode number index (desktop only) */}
      <div className="hidden md:flex shrink-0 w-10 items-center justify-center">
        <span className="text-2xl lg:text-3xl font-black text-white/30 group-hover:text-white transition-colors duration-200">
          {item.number}
        </span>
      </div>

      {/* 16:9 Thumbnail */}
      <div
        className={cn(
          "relative shrink-0 overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/10 transition-all duration-300 group-hover:ring-white/25 group-hover:shadow-lg",
          item.portrait
            ? "w-28 sm:w-36 md:w-40 aspect-[2/3]"
            : "w-full md:w-56 lg:w-64 xl:w-72 aspect-video"
        )}
      >
        <EpisodeThumbnailImage
          thumbnail={item.thumbnail}
          title={item.title}
          number={item.number}
          blurSpoiler={isSpoilerProtected}
        />

        {isSpoilerProtected && !isUpcoming && (
          <div className="absolute bottom-2.5 left-2.5 z-20 px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-md border border-amber-400/35 text-[9px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1 pointer-events-none">
            <EyeOff className="w-2.5 h-2.5" />
            <span>Spoiler-Free</span>
          </div>
        )}

        {/* Hover vignette */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

        {/* Episode badge on mobile (where left index is hidden) */}
        <div className="md:hidden absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-white/20 text-[10px] font-black text-white">
          E{item.number}
        </div>

        {/* Selected / Current / Watched pill badge on thumbnail */}
        {item.isSelected ? (
          <div className="absolute top-2.5 left-2.5 z-20 px-2 py-0.5 rounded-md bg-emerald-500 text-black text-[9px] font-black uppercase tracking-wider shadow-lg flex items-center gap-1 border border-emerald-300">
            <span className="w-1.5 h-1.5 rounded-full bg-black animate-pulse" />
            Current
          </div>
        ) : item.isWatched && !isUpcoming ? (
          <div className="absolute top-2.5 left-2.5 z-20 px-2 py-0.5 rounded-md bg-sky-500/90 text-black text-[9px] font-black uppercase tracking-wider shadow-lg flex items-center gap-1 border border-sky-300">
            <Check className="w-2.5 h-2.5 stroke-[3]" />
            Watched
          </div>
        ) : null}

        {/* Runtime badge */}
        {item.runtime && item.runtime > 0 && (
          <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-md text-white/90 text-[10px] font-bold tracking-tight border border-white/15 shadow-sm">
            {item.runtime}m
          </div>
        )}

        {/* Hover play button */}
        {!isUpcoming && (
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
            <div className="w-12 h-12 rounded-full bg-white/95 text-black flex items-center justify-center shadow-[0_4px_24px_rgba(0,0,0,0.8)] transform scale-80 group-hover:scale-100 transition-all duration-300">
              <Play className="w-5 h-5 fill-black text-black ml-0.5" />
            </div>
          </div>
        )}

        {/* Upcoming lock badge */}
        {isUpcoming && (
          <div className="absolute inset-0 z-10 bg-black/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-1.5">
            <Lock className="w-5 h-5 text-white/60" />
            <span className="text-[9px] font-black uppercase tracking-widest text-white/70">Upcoming</span>
          </div>
        )}
      </div>

      {/* Row Information Column */}
      <div className="flex-1 min-w-0 flex flex-col justify-center space-y-1.5 w-full">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h4 className={`font-black text-base sm:text-lg tracking-tight transition-colors ${
              item.isSelected ? "text-emerald-400" : "text-white group-hover:text-primary"
            }`}>
              {item.title}
            </h4>
            {item.isFiller && (
              <span className="px-2 py-0.5 rounded-md bg-amber-400/15 text-amber-300 border border-amber-400/25 text-[10px] font-black uppercase tracking-wider">
                Filler
              </span>
            )}
          </div>

          {/* Selected / Playing / Watched pill */}
          {item.isSelected ? (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500 text-black text-[10px] font-black tracking-wider uppercase shadow-lg shadow-emerald-500/30 border border-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-black animate-pulse" />
              <span>{item.isPlaying ? "Playing" : "Current"}</span>
            </div>
          ) : item.isWatched && !isUpcoming ? (
            <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 text-[10px] font-black tracking-wider uppercase border border-sky-400/30">
              <Check className="w-3 h-3 stroke-[2.5]" />
              <span>Watched</span>
            </div>
          ) : null}
        </div>

        {/* Full Plot Description across the row */}
        {item.description && (
          <p
            className={cn(
              "text-white/65 text-xs sm:text-sm leading-relaxed line-clamp-2 md:line-clamp-3 font-normal max-w-5xl transition-all duration-300",
              isSpoilerProtected && "blur-[6px] select-none pointer-events-none opacity-60"
            )}
          >
            {item.description}
          </p>
        )}

        {/* Metadata row */}
        <div className="flex items-center gap-3 pt-1 text-xs text-white/45 flex-wrap">
          {item.runtime && item.runtime > 0 && (
            <span className="flex items-center gap-1 font-semibold text-white/60">
              <Clock className="w-3.5 h-3.5" /> {item.runtime} min
            </span>
          )}
          {dateLabel && <span>• {dateLabel}</span>}
          {item.hasRating && item.rating != null && !isNaN(Number(item.rating)) && (
            <span className="flex items-center gap-1 text-amber-300 font-bold bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 rounded-md text-[11px] ml-1">
              <Star className="w-3 h-3 fill-current" /> {Number(item.rating).toFixed(1)}
            </span>
          )}
        </div>
      </div>

      {/* Far Right Action Icons */}
      <div className="hidden lg:flex shrink-0 items-center justify-center gap-2.5 pl-4 pr-2">
        {!isUpcoming && item.onToggleWatched && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              item.onToggleWatched?.();
            }}
            title={item.isWatched ? "Mark as unwatched" : "Mark as watched"}
            className={cn(
              "w-9 h-9 rounded-full border flex items-center justify-center transition-all duration-200 cursor-pointer",
              item.isWatched
                ? "bg-sky-500/20 border-sky-400/50 text-sky-300 hover:bg-sky-500/35"
                : "bg-white/[0.04] border-white/10 text-white/35 hover:text-white hover:border-white/30"
            )}
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
          </button>
        )}
        <div className="w-11 h-11 rounded-full bg-white/[0.04] border border-white/10 group-hover:bg-primary group-hover:text-primary-foreground group-hover:border-primary/50 text-white/40 flex items-center justify-center transition-all duration-300 shadow-sm">
          <Play className="w-4 h-4 fill-current ml-0.5" />
        </div>
      </div>
    </div>
  );
});

export const EpisodeListView = memo(function EpisodeListView({ items, className }: { items: EpisodeItem[]; className?: string }) {
  return (
    <div className={cn("w-full space-y-3 sm:space-y-3.5", className)}>
      {items.map((item) => (
        <EpisodeListCard key={item.key} item={item} />
      ))}
    </div>
  );
});

// ── Grid Card ───────────────────────────────────────────────────────────────
export const EpisodeGridCard = memo(function EpisodeGridCard({ item }: { item: EpisodeItem }) {
  const isUpcoming = item.isReleased === false;
  const isSpoilerProtected = Boolean(item.spoilerFree && !item.isWatched && !item.isPlaying);
  const [infoOpen, setInfoOpen] = useState(false);
  const dateLabel = formatAirDate(item.airDate);
  const hasRating = Boolean(item.hasRating && item.rating != null && !isNaN(Number(item.rating)));
  const hasExtraInfo = Boolean(dateLabel || item.description || (item.runtime && item.runtime > 0) || hasRating);

  return (
    <div
      onClick={item.onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => handleKeyClick(e, item.onClick)}
      title={`Episode ${item.number}${item.isFiller ? " (Filler)" : ""}`}
      className={cn(
        "group relative flex flex-col cursor-pointer select-none touch-manipulation transition-transform duration-200 will-change-transform",
        isUpcoming ? "opacity-70 hover:opacity-95" : !infoOpen && "hover:-translate-y-1"
      )}
    >
      {/* Thumbnail */}
      <div
        className={cn(
          "relative w-full aspect-video overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/10 transition-colors transition-shadow duration-200",
          item.isSelected ? "ring-2 ring-emerald-500 shadow-[0_0_25px_rgba(16,185,129,0.35)]" : "group-hover:ring-white/30 group-hover:shadow-[0_12px_28px_-8px_rgba(0,0,0,0.8)]"
        )}
      >
        <EpisodeThumbnailImage
          thumbnail={item.thumbnail}
          title={item.title}
          number={item.number}
          blurSpoiler={isSpoilerProtected}
        />

        {isSpoilerProtected && !isUpcoming && (
          <div className="absolute bottom-2.5 left-2.5 z-20 px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-md border border-amber-400/35 text-[9px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1 pointer-events-none">
            <EyeOff className="w-2.5 h-2.5" />
            <span>Spoiler-Free</span>
          </div>
        )}

        {/* Gradient shade */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20 opacity-60 group-hover:opacity-100 transition-opacity duration-200" />

        {/* Episode number badge — top-left floating glass pill */}
        <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-white/20 shadow-md">
          <span className="text-white text-[10px] sm:text-xs font-black tracking-wider">
            E{formatEpisodeNumber(item.number)}
          </span>
        </div>

        {/* Runtime badge — bottom-right */}
        {item.runtime && item.runtime > 0 && (
          <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 backdrop-blur-md text-white/90 text-[10px] font-bold tracking-tight border border-white/15 shadow-sm">
            {item.runtime}m
          </div>
        )}

        {/* Filler tag */}
        {item.isFiller && (
          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-amber-400/90 text-black text-[10px] font-black uppercase tracking-wider shadow-lg shadow-black/40">
            Filler
          </span>
        )}

        {/* Selected / playing / watched badge */}
        {item.isSelected ? (
          <div className="absolute top-2 right-2 z-20 flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-500 text-black text-[9px] font-black tracking-wider uppercase shadow-xl border border-emerald-300">
            <span className="w-1.5 h-1.5 rounded-full bg-black animate-pulse" />
            <span>{item.isPlaying ? "Playing" : "Current"}</span>
          </div>
        ) : item.isWatched && !isUpcoming ? (
          <div className="absolute top-2 right-2 z-20 flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/90 text-black text-[9px] font-black tracking-wider uppercase shadow-xl border border-sky-300">
            <Check className="w-2.5 h-2.5 stroke-[3]" />
            <span>Watched</span>
          </div>
        ) : null}

        {/* Play overlay */}
        {!isUpcoming && (
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/95 text-black flex items-center justify-center shadow-[0_4px_24px_rgba(0,0,0,0.8)] transform scale-80 group-hover:scale-100 transition-all duration-200">
              <Play className="w-4 h-4 fill-black text-black ml-0.5" />
            </div>
          </div>
        )}

        {/* Upcoming overlay */}
        {isUpcoming && (
          <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px] flex flex-col items-center justify-center gap-1">
            <Lock className="w-4 h-4 text-white/60" />
            <span className="text-[9px] font-black uppercase tracking-widest text-white/70">Upcoming</span>
          </div>
        )}
      </div>

      {/* Episode title + info toggle + quick watched toggle */}
      <div className="mt-2 flex items-center justify-between gap-1.5">
        <h3
          className={cn(
            "text-xs sm:text-sm font-bold leading-snug line-clamp-1 truncate transition-colors duration-200 tracking-tight flex-1 min-w-0",
            item.isSelected ? "text-emerald-400 font-extrabold" : "text-white/90 group-hover:text-white"
          )}
        >
          {item.title}
        </h3>
        <div className="flex items-center gap-1 shrink-0">
          {hasExtraInfo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setInfoOpen((prev) => !prev);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                }
              }}
              aria-expanded={infoOpen}
              aria-label={infoOpen ? "Hide episode details" : "Show episode details"}
              title={infoOpen ? "Hide episode details" : "Episode details"}
              className={cn(
                "w-6 h-6 rounded-full border shrink-0 flex items-center justify-center transition-all cursor-pointer",
                infoOpen
                  ? "bg-primary/25 border-primary/60 text-primary shadow-sm"
                  : "bg-white/[0.04] border-white/10 text-white/45 hover:text-white hover:bg-white/[0.1] hover:border-white/30"
              )}
            >
              <Info className="w-3 h-3" />
            </button>
          )}
          {!isUpcoming && item.onToggleWatched && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                item.onToggleWatched?.();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                }
              }}
              title={item.isWatched ? "Mark as unwatched" : "Mark as watched"}
              className={cn(
                "w-6 h-6 rounded-full border shrink-0 flex items-center justify-center transition-all cursor-pointer",
                item.isWatched
                  ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
                  : "bg-white/[0.04] border-white/10 text-white/30 hover:text-white hover:border-white/30 opacity-0 group-hover:opacity-100"
              )}
            >
              <Check className="w-3 h-3 stroke-[2.5]" />
            </button>
          )}
        </div>
      </div>

      {/* Expandable Episode Details Dropdown */}
      {infoOpen && hasExtraInfo && (
        <div
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="mt-2 rounded-xl border border-white/[0.1] bg-white/[0.04] backdrop-blur-md p-2.5 sm:p-3 space-y-2 text-left shadow-lg cursor-default animate-fade-in"
        >
          {(dateLabel || (item.runtime && item.runtime > 0) || hasRating) && (
            <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-white/60">
              {dateLabel && (
                <span className="inline-flex items-center gap-1 font-semibold text-white/80">
                  <Calendar className="w-3 h-3 text-white/50 shrink-0" />
                  <span>{dateLabel}</span>
                </span>
              )}
              {item.runtime && item.runtime > 0 && (
                <span className="inline-flex items-center gap-1 font-semibold text-white/65">
                  <Clock className="w-3 h-3 text-white/45 shrink-0" />
                  <span>{item.runtime} min</span>
                </span>
              )}
              {hasRating && (
                <span className="inline-flex items-center gap-0.5 text-amber-300 font-bold bg-amber-400/10 border border-amber-400/20 px-1.5 py-0.5 rounded text-[10px]">
                  <Star className="w-2.5 h-2.5 fill-current" />
                  <span>{Number(item.rating).toFixed(1)}</span>
                </span>
              )}
            </div>
          )}

          {item.description && (
            isSpoilerProtected ? (
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
                  <EyeOff className="w-3 h-3" />
                  <span>Hidden in Spoiler-Free mode</span>
                </div>
                <p className="text-[11px] sm:text-xs text-white/55 leading-relaxed line-clamp-3 blur-[6px] select-none pointer-events-none opacity-60">
                  {item.description}
                </p>
              </div>
            ) : (
              <p className="text-[11px] sm:text-xs text-white/70 leading-relaxed select-text">
                {item.description}
              </p>
            )
          )}
        </div>
      )}
    </div>
  );
});

export const EpisodeGridView = memo(function EpisodeGridView({
  items,
  layout = "default",
}: {
  items: EpisodeItem[];
  /** "comfortable" fits four roomier cards per row on detail pages. */
  layout?: "default" | "comfortable";
}) {
  return (
    <div
      className={cn(
        "grid w-full items-start",
        layout === "comfortable"
          ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-3.5 md:gap-4"
          : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-5 3xl:grid-cols-6 4xl:grid-cols-7 gap-3.5 sm:gap-4 md:gap-5"
      )}
    >
      {items.map((item) => (
        <EpisodeGridCard key={item.key} item={item} />
      ))}
    </div>
  );
});

// ── Numbers View (Dynamic episode navigation for series of any size) ──────
interface NumbersTierConfig {
  tier: 1 | 2 | 3 | 4;
  gridClass: string;
  boxClass: string;
  lockIconClass: string;
  fillerDotClass: string;
}

function getTierConfig(count: number): NumbersTierConfig {
  if (count <= 12) {
    return {
      tier: 1,
      gridClass: "grid grid-cols-6 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12 gap-2",
      boxClass: "rounded-lg text-xs sm:text-sm font-bold p-1 min-h-[44px]",
      lockIconClass: "w-2.5 h-2.5 top-1 left-1",
      fillerDotClass: "w-1.5 h-1.5 top-1.5 right-1.5",
    };
  }
  if (count <= 50) {
    return {
      tier: 2,
      gridClass: "grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(46px,1fr))] gap-1.5",
      boxClass: "rounded-lg text-xs sm:text-sm font-bold p-1 min-h-[40px] sm:min-h-[46px]",
      lockIconClass: "w-2 h-2 top-0.5 left-0.5",
      fillerDotClass: "w-1 h-1 top-1 right-1",
    };
  }
  if (count <= 100) {
    return {
      tier: 3,
      gridClass: "grid grid-cols-[repeat(auto-fill,minmax(36px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(42px,1fr))] gap-1.5",
      boxClass: "rounded-lg text-xs font-bold p-0.5 min-h-[36px] sm:min-h-[42px]",
      lockIconClass: "w-2 h-2 top-0.5 left-0.5",
      fillerDotClass: "w-1 h-1 top-0.5 right-0.5",
    };
  }
  // Tier 4: > 100 episodes (spacious compact grid for 100 to 1000+ episode series)
  return {
    tier: 4,
    gridClass: "grid grid-cols-[repeat(auto-fill,minmax(36px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(42px,1fr))] gap-1.5",
    boxClass: "rounded-lg p-0.5 min-h-[36px] sm:min-h-[42px]",
    lockIconClass: "w-2 h-2 top-0.5 left-0.5",
    fillerDotClass: "w-1 h-1 top-0.5 right-0.5",
  };
}

function getNumberFontSize(num: number, tier: 1 | 2 | 3 | 4): string {
  if (tier === 1) {
    if (num >= 1000) return "text-xs font-black tracking-tighter";
    if (num >= 100) return "text-xs sm:text-sm font-bold tracking-tight";
    return "text-xs sm:text-sm font-bold";
  }
  if (tier === 2) {
    if (num >= 1000) return "text-[11px] font-black tracking-tighter";
    if (num >= 100) return "text-xs sm:text-sm font-bold tracking-tight";
    return "text-xs sm:text-sm font-bold";
  }
  if (tier === 3) {
    if (num >= 1000) return "text-[10px] sm:text-[11px] font-black tracking-tighter leading-none";
    if (num >= 100) return "text-[11px] sm:text-xs font-extrabold tracking-tight";
    return "text-xs sm:text-sm font-bold";
  }
  // Tier 4: > 100 episodes
  if (num >= 1000) return "text-[10px] sm:text-[11px] font-black tracking-tighter leading-none";
  if (num >= 100) return "text-[11px] sm:text-xs font-extrabold tracking-tight";
  return "text-xs sm:text-sm font-bold";
}

export const EpisodeNumbersView = memo(function EpisodeNumbersView({ items }: { items: EpisodeItem[] }) {
  const count = items.length;
  const config = getTierConfig(count);

  const [activeRange, setActiveRange] = useState<string>("all");

  // Create range chunks for long series (over 100 episodes)
  const ranges = useMemo(() => {
    if (count <= 100) return [];
    const chunkSize = 100;
    const list: { label: string; start: number; end: number }[] = [];
    for (let i = 0; i < count; i += chunkSize) {
      const start = i + 1;
      const end = Math.min(i + chunkSize, count);
      list.push({ label: `${start}–${end}`, start, end });
    }
    return list;
  }, [count]);

  const displayedItems = useMemo(() => {
    if (activeRange === "all" || ranges.length === 0) return items;
    const selected = ranges.find((r) => r.label === activeRange);
    if (!selected) return items;
    return items.filter((item) => item.number >= selected.start && item.number <= selected.end);
  }, [items, activeRange, ranges]);

  return (
    <div className="space-y-3">
      {/* Range Pills for > 100 episode series */}
      {ranges.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap overflow-x-auto pb-1 scrollbar-none">
          <button
            onClick={() => setActiveRange("all")}
            className={cn(
              "px-2.5 py-1 rounded-lg text-xs font-bold transition-all duration-150 shrink-0",
              activeRange === "all"
                ? "bg-primary text-white shadow-md shadow-primary/20"
                : "bg-white/[0.04] text-white/60 hover:text-white hover:bg-white/[0.08]"
            )}
          >
            All ({count})
          </button>
          {ranges.map((r) => (
            <button
              key={r.label}
              onClick={() => setActiveRange(r.label)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-xs font-bold transition-all duration-150 shrink-0",
                activeRange === r.label
                  ? "bg-primary text-white shadow-md shadow-primary/20"
                  : "bg-white/[0.04] text-white/60 hover:text-white hover:bg-white/[0.08]"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}

      {/* Dynamic Episode Numbers Grid */}
      <div className={config.gridClass}>
        {displayedItems.map((item) => {
          const isUpcoming = item.isReleased === false;
          const fontClass = getNumberFontSize(item.number, config.tier);

          return (
            <button
              key={item.key}
              onClick={item.onClick}
              disabled={isUpcoming}
              title={`Episode ${item.number}${item.isFiller ? " (Filler)" : ""}`}
              className={cn(
                "relative aspect-square transition-all duration-150 flex items-center justify-center select-none",
                config.boxClass,
                fontClass,
                item.isSelected
                  ? "bg-emerald-500 text-black font-black shadow-lg shadow-emerald-500/30 scale-105 ring-2 ring-emerald-300 z-10"
                  : isUpcoming
                  ? "bg-white/[0.03] text-white/20 border border-white/[0.05] cursor-not-allowed"
                  : item.isWatched
                  ? "bg-sky-500/20 text-sky-200 border border-sky-400/40 hover:bg-sky-500/30 hover:text-white"
                  : item.isFiller
                  ? "bg-white/[0.05] text-amber-300/90 border border-amber-400/25 hover:bg-amber-400/15 hover:text-amber-200 hover:border-amber-400/40"
                  : "bg-white/[0.06] text-white/70 border border-white/[0.07] hover:bg-white/[0.12] hover:text-white hover:border-white/20"
              )}
            >
              {item.number}
              {item.isSelected ? (
                <span className="absolute -top-1.5 -right-1.5 z-20 px-1 py-0.2 rounded-full bg-emerald-400 text-black text-[7px] font-black uppercase tracking-tight shadow-md border border-emerald-300">
                  Cur
                </span>
              ) : item.isWatched && !isUpcoming ? (
                <span className="absolute -top-1 -right-1 z-10 w-3.5 h-3.5 rounded-full bg-sky-400 text-black flex items-center justify-center shadow border border-sky-200">
                  <Check className="w-2 h-2 stroke-[3.5]" />
                </span>
              ) : null}
              {isUpcoming ? (
                <Lock className={cn("absolute text-white/35", config.lockIconClass)} />
              ) : item.isFiller && !item.isSelected ? (
                <span className={cn("absolute rounded-full bg-amber-400", config.fillerDotClass)} />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Legend & Stats Footer */}
      <div className="flex items-center justify-between gap-4 pt-1 text-[10px] font-bold uppercase tracking-widest text-white/40 flex-wrap">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-sm bg-amber-400/80" /> Filler
          </span>
          <span className="flex items-center gap-1.5">
            <Lock className="w-2.5 h-2.5 text-white/40" /> Upcoming
          </span>
        </div>
        <div className="text-white/30 text-[9px]">
          {count} {count === 1 ? "Episode" : "Episodes"} &bull; {config.tier === 1 ? "Standard View" : config.tier === 2 ? "Compact View" : config.tier === 3 ? "Dense View" : "Micro View"}
        </div>
      </div>
    </div>
  );
});

// ── Episode Pagination Component (for clean 50-episode page navigation) ────
export interface EpisodePaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  itemsPerPage?: number;
  onPageChange: (page: number) => void;
  className?: string;
}

export function EpisodePagination({
  currentPage,
  totalPages,
  totalItems,
  itemsPerPage = 50,
  onPageChange,
  className,
}: EpisodePaginationProps) {
  if (totalPages <= 1) return null;

  const startItem = (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, totalItems);

  const getPageNumbers = (): (number | "...")[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | "...")[] = [];
    pages.push(1);
    if (currentPage > 3) {
      pages.push("...");
    }
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (currentPage < totalPages - 2) {
      pages.push("...");
    }
    pages.push(totalPages);
    return pages;
  };

  const pageNumbers = getPageNumbers();

  return (
    <div className={cn("flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 pb-2 border-t border-white/[0.06] mt-6", className)}>
      <div className="text-xs text-white/50 font-medium">
        Showing episodes <span className="text-white font-bold">{startItem}–{endItem}</span> of <span className="text-white font-bold">{totalItems.toLocaleString()}</span>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap justify-center">
        <button
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage <= 1}
          className="px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs font-bold text-white/70 hover:text-white hover:bg-white/[0.08] disabled:opacity-30 disabled:pointer-events-none transition-all select-none"
        >
          ← Prev
        </button>

        {pageNumbers.map((p, idx) => {
          if (p === "...") {
            return (
              <span key={`ellipsis-${idx}`} className="px-2 py-1 text-xs font-bold text-white/30 select-none">
                ...
              </span>
            );
          }
          const isCurrent = p === currentPage;
          const rangeStart = (p - 1) * itemsPerPage + 1;
          const rangeEnd = Math.min(p * itemsPerPage, totalItems);
          return (
            <button
              key={p}
              onClick={() => onPageChange(p)}
              title={`Episodes ${rangeStart}–${rangeEnd}`}
              aria-current={isCurrent ? "page" : undefined}
              style={
                isCurrent
                  ? {
                      backgroundImage:
                        "linear-gradient(135deg, var(--anime-accent, #4B5694) 0%, var(--anime-accent-2, #7288AE) 100%)",
                      color: "var(--anime-accent-contrast, #ffffff)",
                      boxShadow: "0 10px 22px -8px rgba(0,0,0,0.65)",
                    }
                  : undefined
              }
              className={cn(
                "min-w-[36px] h-[36px] px-2.5 rounded-xl text-xs font-black transition-all flex items-center justify-center select-none",
                isCurrent
                  ? "ring-1 ring-white/20 scale-105"
                  : "bg-white/[0.04] border border-white/[0.08] text-white/70 hover:text-white hover:bg-white/[0.08]"
              )}
            >
              {p}
            </button>
          );
        })}

        <button
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          disabled={currentPage >= totalPages}
          className="px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs font-bold text-white/70 hover:text-white hover:bg-white/[0.08] disabled:opacity-30 disabled:pointer-events-none transition-all select-none"
        >
          Next →
        </button>
      </div>
    </div>
  );
}

// ── Episode Chunk Selector ([1–10] [11–20] ... batch pills) ─────────────────
export interface EpisodeChunkBarProps {
  totalEpisodes: number;
  chunkSize?: number;
  activeChunkIndex: number;
  onChunkChange: (index: number) => void;
  activeEpisodeNumber?: number;
  className?: string;
}

export const EpisodeChunkBar = memo(function EpisodeChunkBar({
  totalEpisodes,
  chunkSize = 10,
  activeChunkIndex,
  onChunkChange,
  activeEpisodeNumber,
  className,
}: EpisodeChunkBarProps) {
  const totalChunks = Math.ceil(totalEpisodes / chunkSize);
  if (totalChunks <= 1) return null;

  // Compact windowed navigation + jump selector for long-running series (e.g. 500–1200+ episodes)
  // so we never render 100+ wrapping buttons twice in the DOM.
  if (totalChunks > 12) {
    const visibleIndices = new Set<number>([0, totalChunks - 1]);
    for (let i = Math.max(0, activeChunkIndex - 1); i <= Math.min(totalChunks - 1, activeChunkIndex + 1); i++) {
      visibleIndices.add(i);
    }
    const sortedIndices = Array.from(visibleIndices).sort((a, b) => a - b);
    const items: (number | "...")[] = [];
    for (let i = 0; i < sortedIndices.length; i++) {
      if (i > 0 && sortedIndices[i] - sortedIndices[i - 1] > 1) {
        items.push("...");
      }
      items.push(sortedIndices[i]);
    }

    return (
      <div className={cn("flex items-center justify-end gap-2 flex-wrap select-none", className)}>
        <span className="text-xs font-black uppercase tracking-wider text-white/50 shrink-0">
          Episodes:
        </span>
        <button
          type="button"
          onClick={() => onChunkChange(Math.max(0, activeChunkIndex - 1))}
          disabled={activeChunkIndex <= 0}
          className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-bold text-white/75 hover:text-white disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
        >
          ← Prev
        </button>

        {items.map((item, i) => {
          if (item === "...") {
            return (
              <span key={`chunk-gap-${i}`} className="px-1 text-xs font-bold text-white/30">
                ...
              </span>
            );
          }
          const start = item * chunkSize + 1;
          const end = Math.min((item + 1) * chunkSize, totalEpisodes);
          const isActive = item === activeChunkIndex;
          const containsPlaying =
            activeEpisodeNumber != null && activeEpisodeNumber >= start && activeEpisodeNumber <= end;
          return (
            <button
              key={item}
              type="button"
              onClick={() => onChunkChange(item)}
              className={cn(
                "h-9 px-3 rounded-xl text-xs font-black transition-all duration-150 flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0",
                isActive
                  ? "bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-2 ring-primary/40"
                  : "bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-white/75 hover:text-white"
              )}
            >
              {containsPlaying && !isActive && (
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
              )}
              <span>{start}–{end}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onChunkChange(Math.min(totalChunks - 1, activeChunkIndex + 1))}
          disabled={activeChunkIndex >= totalChunks - 1}
          className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-bold text-white/75 hover:text-white disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
        >
          Next →
        </button>

        <select
          aria-label="Jump to episode range"
          value={activeChunkIndex}
          onChange={(e) => onChunkChange(Number(e.target.value))}
          className="h-9 px-2.5 rounded-xl bg-[#111521] border border-white/[0.14] text-xs font-bold text-white/90 focus:outline-none focus:border-primary cursor-pointer"
        >
          {Array.from({ length: totalChunks }, (_, idx) => {
            const start = idx * chunkSize + 1;
            const end = Math.min((idx + 1) * chunkSize, totalEpisodes);
            return (
              <option key={idx} value={idx} className="bg-[#0b0e17] text-white">
                Ep {start}–{end}
              </option>
            );
          })}
        </select>
      </div>
    );
  }

  return (
    <div className={cn("flex items-center justify-end gap-2.5 overflow-x-auto pb-1 scrollbar-none select-none flex-wrap", className)}>
      <span className="text-xs font-black uppercase tracking-wider text-white/50 shrink-0 mr-1">
        Episodes:
      </span>
      {Array.from({ length: totalChunks }, (_, idx) => {
        const start = idx * chunkSize + 1;
        const end = Math.min((idx + 1) * chunkSize, totalEpisodes);
        const isActive = idx === activeChunkIndex;
        const containsPlaying =
          activeEpisodeNumber != null && activeEpisodeNumber >= start && activeEpisodeNumber <= end;

        return (
          <button
            key={idx}
            type="button"
            onClick={() => onChunkChange(idx)}
            className={cn(
              "h-10 px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all duration-200 flex items-center gap-2 whitespace-nowrap cursor-pointer shrink-0 shadow-sm",
              isActive
                ? "bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-2 ring-primary/40 scale-[1.03]"
                : "bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] hover:border-white/20 text-white/75 hover:text-white"
            )}
          >
            {containsPlaying && !isActive && (
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            )}
            <span>{start}–{end}</span>
          </button>
        );
      })}
    </div>
  );
});


