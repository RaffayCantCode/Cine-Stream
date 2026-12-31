"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import Link from "next/link";
import { Film, Sparkles, ChevronDown, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SeasonInfo } from "@/lib/anime-fetch";
import { preloadAnimePageData } from "@/lib/anime-cache";
import {
  getSafeAnimeTitle,
  classifyAnimeEntry,
  sortFranchiseEntries,
  assignSeasonBadges,
} from "@/lib/anime-season-classifier";

export interface FranchiseNodeItem {
  id: string | number;
  anilistId?: string | number | null;
  idMal?: string | number | null;
  title: string;
  episodes?: number | null;
  totalEpisodes?: number | null;
  format?: string | null;
  season?: string | null;
  seasonYear?: number | null;
  coverImage?: string | null;
  seasonLabel?: string | null;
  matchingSeason?: SeasonInfo | null;
  duration?: number | null;
  tmdbId?: number | null;
  tmdbSeasonNumber?: number | null;
  episodeOffset?: number | null;
  shortLabel?: string;
}

interface AnimeSeasonSelectorProps {
  franchiseNodes: FranchiseNodeItem[];
  currentSeasons?: SeasonInfo[];
  currentAnimeId: string;
  currentSeasonId?: string;
  animeTitle?: string;
  onSelectSeason?: (season: SeasonInfo | FranchiseNodeItem) => void;
}

function getSafeTitle(val: unknown): string {
  return getSafeAnimeTitle(val);
}

export function AnimeSeasonSelector({
  franchiseNodes,
  currentSeasons = [],
  currentAnimeId,
  currentSeasonId,
  animeTitle,
  onSelectSeason,
}: AnimeSeasonSelectorProps) {
  const [moviesOpen, setMoviesOpen] = useState(false);
  const [specialsOpen, setSpecialsOpen] = useState(false);

  const moviesRef = useRef<HTMLDivElement>(null);
  const specialsRef = useRef<HTMLDivElement>(null);

  // Close dropdowns on click outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent | TouchEvent) {
      if (moviesRef.current && !moviesRef.current.contains(e.target as Node)) {
        setMoviesOpen(false);
      }
      if (specialsRef.current && !specialsRef.current.contains(e.target as Node)) {
        setSpecialsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  // Categorize franchise items into: seasons, movies, specials
  const { seasons, movies, specials } = useMemo(() => {
    // 1. Determine base source: franchiseNodes is the curated multi-part source.
    // currentSeasons is only a fallback when franchiseNodes has 0 or 1 item.
    const rawNodes = (franchiseNodes && franchiseNodes.length > 1)
      ? franchiseNodes
      : (currentSeasons && currentSeasons.length > 0)
        ? currentSeasons.map(s => ({
            id: String(s.id),
            idMal: s.idMal,
            title: getSafeTitle(s.name || s.seasonLabel || "Season"),
            episodes: s.totalEpisodes,
            totalEpisodes: s.totalEpisodes,
            format: (s.seasonLabel || "").startsWith("Movie") ? "MOVIE" : (s.seasonLabel || "").startsWith("OVA") ? "OVA" : "TV",
            seasonYear: s.seasonYear,
            seasonLabel: s.seasonLabel || null,
            coverImage: s.coverImage,
          }))
        : (franchiseNodes || []);

    const sourceNodes: FranchiseNodeItem[] = rawNodes.map(node => ({
      ...node,
      title: getSafeTitle(node.title || (node as any).name || (node as any).seasonLabel || "Season"),
    }));

    const combined: FranchiseNodeItem[] = [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();

    for (const item of sourceNodes) {
      const sId = String(item.id || "").trim().toLowerCase();
      const numId = sId.replace(/\D/g, "");
      const titleKey = getSafeTitle(item.title).toLowerCase().replace(/[^a-z0-9]/g, "").trim();
      const yearKey = item.seasonYear ? String(item.seasonYear) : "";

      // Deduplicate by exact ID
      if (seenIds.has(sId)) continue;
      // Deduplicate by numeric ID only for fallback tmdb entries (avoid blocking distinct anime)
      if (numId && sId.startsWith("tmdb-") && seenIds.has(numId)) continue;
      // Deduplicate by title + year (e.g. duplicate entries from 1-hop relations)
      const fullTitleKey = `${titleKey}::${yearKey}`;
      if (titleKey && yearKey && seenTitles.has(fullTitleKey)) continue;

      seenIds.add(sId);
      if (numId) seenIds.add(numId);
      if (titleKey && yearKey) seenTitles.add(fullTitleKey);
      combined.push(item);
    }

    const specialsList: FranchiseNodeItem[] = [];
    const moviesList: FranchiseNodeItem[] = [];
    const rawSeasons: FranchiseNodeItem[] = [];

    for (const item of combined) {
      const kind = classifyAnimeEntry(item);
      if (kind === "special" || kind === "ova") {
        specialsList.push(item);
      } else if (kind === "movie") {
        moviesList.push(item);
      } else {
        rawSeasons.push(item);
      }
    }

    // Helper to check if a node corresponds to the currently opened anime/season
    const cleanCurrId = String(currentAnimeId || "").trim().toLowerCase();
    const cleanCurrSeasonId = String(currentSeasonId || "").trim().toLowerCase();
    const isNodeActive = (item: FranchiseNodeItem): boolean => {
      const ids = [
        item.id ? String(item.id).trim().toLowerCase() : "",
        item.anilistId ? String(item.anilistId).trim().toLowerCase() : "",
        item.idMal ? String(item.idMal).trim().toLowerCase() : "",
      ].filter(Boolean);
      return Boolean(
        (cleanCurrId && ids.includes(cleanCurrId)) ||
        (cleanCurrSeasonId && ids.includes(cleanCurrSeasonId))
      );
    };

    // Filter out unreleased placeholder seasons with 0 episodes from future years or without release dates,
    // NEVER dropping the currently opened anime/season so S2+ never falls back to the S1 box.
    const currentYear = new Date().getFullYear();
    const validSeasons = rawSeasons.filter((item) => {
      if (isNodeActive(item)) return true;
      const status = String((item as any).status || "").toUpperCase();
      const eps = item.totalEpisodes || item.episodes || 0;
      const yr = item.seasonYear;
      if ((!eps || eps === 0) && (status === "NOT_YET_RELEASED" || status === "UNRELEASED" || !yr || yr > currentYear)) {
        return false;
      }
      return true;
    });

    const sourceIndexMap = new Map<string, number>();
    sourceNodes.forEach((x, idx) => sourceIndexMap.set(String(x.id), idx));

    const sortedSeasons = sortFranchiseEntries(validSeasons, sourceIndexMap);
    const finalSeasons: FranchiseNodeItem[] = assignSeasonBadges(sortedSeasons).map((s) => ({
      ...s,
      shortLabel: s.shortLabel,
    }));

    // Sort movies and specials chronologically, preserving source order when years are equal
    moviesList.sort((a, b) => {
      const yA = a.seasonYear || 9999;
      const yB = b.seasonYear || 9999;
      if (yA !== yB) return yA - yB;
      return (sourceIndexMap.get(String(a.id)) ?? 0) - (sourceIndexMap.get(String(b.id)) ?? 0);
    });

    specialsList.sort((a, b) => {
      const yA = a.seasonYear || 9999;
      const yB = b.seasonYear || 9999;
      if (yA !== yB) return yA - yB;
      return (sourceIndexMap.get(String(a.id)) ?? 0) - (sourceIndexMap.get(String(b.id)) ?? 0);
    });

    return {
      seasons: finalSeasons,
      movies: moviesList,
      specials: specialsList,
    };
  }, [franchiseNodes, currentSeasons, currentAnimeId, currentSeasonId]);

  const cleanCurrentId = String(currentAnimeId || "").trim().toLowerCase();
  const cleanSeasonId = String(currentSeasonId || "").trim().toLowerCase();

  // Exactly ONE entry in the entire selector must be active at any given moment.
  // Hook MUST run unconditionally before the early return below (React Rules of Hooks).
  const activeItemId = useMemo(() => {
    const allItems = [...seasons, ...movies, ...specials];
    if (allItems.length === 0) return "";

    // 1. If cleanSeasonId is set and matches an item directly
    if (cleanSeasonId) {
      const match = allItems.find((it) => String(it.id).trim().toLowerCase() === cleanSeasonId);
      if (match) return String(match.id);
      const anilistMatch = allItems.find(
        (it) => it.anilistId && String(it.anilistId).trim().toLowerCase() === cleanSeasonId
      );
      if (anilistMatch) return String(anilistMatch.id);
      const malMatch = allItems.find(
        (it) => it.idMal && String(it.idMal).trim().toLowerCase() === cleanSeasonId
      );
      if (malMatch) return String(malMatch.id);
    }

    // 2. Otherwise match currentAnimeId
    if (cleanCurrentId) {
      const match = allItems.find((it) => String(it.id).trim().toLowerCase() === cleanCurrentId);
      if (match) return String(match.id);
      const anilistMatch = allItems.find(
        (it) => it.anilistId && String(it.anilistId).trim().toLowerCase() === cleanCurrentId
      );
      if (anilistMatch) return String(anilistMatch.id);
      const malMatch = allItems.find(
        (it) => it.idMal && String(it.idMal).trim().toLowerCase() === cleanCurrentId
      );
      if (malMatch) return String(malMatch.id);
    }

    // 3. Fallback: first TV season, or first overall item
    return seasons[0]?.id ? String(seasons[0].id) : (allItems[0]?.id ? String(allItems[0].id) : "");
  }, [seasons, movies, specials, cleanSeasonId, cleanCurrentId]);

  // If there are no multi-part entries to switch between (e.g. standalone movie or single 1-season show with no specials/movies), don't show the bar
  const totalEntries = seasons.length + movies.length + specials.length;
  if (totalEntries <= 1) {
    return null;
  }

  const isItemActive = (item: FranchiseNodeItem) => {
    if (!item?.id || !activeItemId) return false;
    return String(item.id) === activeItemId;
  };

  const isAnyMovieActive = movies.some(isItemActive);
  const isAnySpecialActive = specials.some(isItemActive);

  return (
    <div className="w-full flex items-center justify-end gap-2 flex-wrap mb-3 select-none">
      {/* Main TV Seasons */}
      {seasons.map((s) => {
        const active = isItemActive(s);
        const targetId = s.anilistId || s.id;
        const isCurrentShow =
          String(targetId).trim().toLowerCase() === cleanCurrentId ||
          String(s.id).trim().toLowerCase() === cleanCurrentId;
        return (
          <Link
            key={`season-pill-${s.id}`}
            href={`/anime/${targetId}`}
            title={getSafeTitle(s.title)}
            onMouseEnter={() => {
              if (!isCurrentShow) preloadAnimePageData(targetId, s);
            }}
            onPointerDown={() => {
              if (!isCurrentShow) preloadAnimePageData(targetId, s);
            }}
            onClick={(e) => {
              if (isCurrentShow && onSelectSeason) {
                e.preventDefault();
                onSelectSeason(s);
              }
            }}
            className={cn(
              "px-3.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-all duration-200 flex items-center gap-1.5 shadow-sm active:scale-95 shrink-0",
              active
                ? "bg-primary text-primary-foreground shadow-md shadow-primary/30 ring-1 ring-primary/40 font-black"
                : "bg-white/[0.06] text-white/70 hover:bg-white/[0.14] hover:text-white border border-white/[0.08]"
            )}
          >
            <span>{s.shortLabel}</span>
            {s.seasonYear && (
              <span className={cn("text-[10px] font-bold tracking-tight inline", active ? "text-primary-foreground/95" : "text-white/80")}>
                {s.seasonYear}
              </span>
            )}
          </Link>
        );
      })}

      {/* Vertical divider if we have movies or specials */}
      {(movies.length > 0 || specials.length > 0) && seasons.length > 0 && (
        <div className="w-px h-5 bg-white/10 shrink-0 self-center mx-0.5 hidden sm:block" />
      )}

      {/* Movies Dropdown */}
      {movies.length > 0 && (
        <div className="relative" ref={moviesRef}>
          <button
            onClick={() => {
              setMoviesOpen((v) => !v);
              setSpecialsOpen(false);
            }}
            className={cn(
              "px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 flex items-center gap-2 shadow-sm border shrink-0 active:scale-95",
              isAnyMovieActive
                ? "bg-purple-600/30 text-purple-200 border-purple-500/40 ring-1 ring-purple-500/30"
                : "bg-white/[0.06] text-white/75 hover:bg-white/[0.12] hover:text-white border-white/[0.08]"
            )}
            aria-expanded={moviesOpen}
          >
            <Film className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            <span>Movies</span>
            <span className="text-[10px] font-black px-1.5 py-0.2 rounded-full bg-white/10 text-white/70">
              {movies.length}
            </span>
            <ChevronDown className={cn("w-3.5 h-3.5 transition-transform duration-200 opacity-60", moviesOpen && "rotate-180")} />
          </button>

          {moviesOpen && (
            <div className="absolute right-0 mt-2 z-50 w-72 sm:w-80 rounded-2xl border border-white/15 bg-zinc-950/95 backdrop-blur-2xl shadow-2xl p-1.5 space-y-1 max-h-80 overflow-y-auto animate-in fade-in-0 zoom-in-95 duration-150">
              <div className="px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-white/40 border-b border-white/[0.06] mb-1">
                Theatrical Movies ({movies.length})
              </div>
              {movies.map((m) => {
                const active = isItemActive(m);
                return (
                  <Link
                    key={`movie-${m.id}`}
                    href={`/anime/${m.anilistId || m.id}`}
                    onClick={() => setMoviesOpen(false)}
                    className={cn(
                      "w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors group",
                      active
                        ? "bg-purple-500/20 text-purple-200 border border-purple-500/30"
                        : "text-white/80 hover:bg-white/[0.08] hover:text-white"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold truncate group-hover:text-white">{getSafeTitle(m.title)}</div>
                      <div className="text-[10px] text-white/70 mt-0.5 flex items-center gap-2">
                        {m.seasonYear && <span className="text-white/90 font-medium">{m.seasonYear}</span>}
                        <span>Movie</span>
                      </div>
                    </div>
                    {active && <Check className="w-4 h-4 text-purple-400 shrink-0" />}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Specials Dropdown */}
      {specials.length > 0 && (
        <div className="relative" ref={specialsRef}>
          <button
            onClick={() => {
              setSpecialsOpen((v) => !v);
              setMoviesOpen(false);
            }}
            className={cn(
              "px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 flex items-center gap-2 shadow-sm border shrink-0 active:scale-95",
              isAnySpecialActive
                ? "bg-amber-600/30 text-amber-200 border-amber-500/40 ring-1 ring-amber-500/30"
                : "bg-white/[0.06] text-white/75 hover:bg-white/[0.12] hover:text-white border-white/[0.08]"
            )}
            aria-expanded={specialsOpen}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Specials</span>
            <span className="text-[10px] font-black px-1.5 py-0.2 rounded-full bg-white/10 text-white/70">
              {specials.length}
            </span>
            <ChevronDown className={cn("w-3.5 h-3.5 transition-transform duration-200 opacity-60", specialsOpen && "rotate-180")} />
          </button>

          {specialsOpen && (
            <div className="absolute right-0 mt-2 z-50 w-72 sm:w-80 rounded-2xl border border-white/15 bg-zinc-950/95 backdrop-blur-2xl shadow-2xl p-1.5 space-y-1 max-h-80 overflow-y-auto animate-in fade-in-0 zoom-in-95 duration-150">
              <div className="px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-white/40 border-b border-white/[0.06] mb-1">
                OVAs & Specials ({specials.length})
              </div>
              {specials.map((sp) => {
                const active = isItemActive(sp);
                const isOva = (sp.format || "").toUpperCase() === "OVA" || (sp.seasonLabel || "").toLowerCase().startsWith("ova");
                return (
                  <Link
                    key={`special-${sp.id}`}
                    href={`/anime/${sp.anilistId || sp.id}`}
                    onClick={() => setSpecialsOpen(false)}
                    className={cn(
                      "w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors group",
                      active
                        ? "bg-amber-500/20 text-amber-200 border border-amber-500/30"
                        : "text-white/80 hover:bg-white/[0.08] hover:text-white"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold truncate group-hover:text-white">{getSafeTitle(sp.title)}</div>
                      <div className="text-[10px] text-white/70 mt-0.5 flex items-center gap-2">
                        {sp.seasonYear && <span className="text-white/90 font-medium">{sp.seasonYear}</span>}
                        <span className={isOva ? "text-amber-300" : "text-white/70"}>
                          {isOva ? "OVA" : "Special"}
                        </span>
                        {(sp.totalEpisodes || sp.episodes) && (
                          <span>{sp.totalEpisodes || sp.episodes} eps</span>
                        )}
                      </div>
                    </div>
                    {active && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
