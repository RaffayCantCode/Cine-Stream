"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import type { SeasonInfo } from "@/lib/anime-fetch";
import type { CoverPalette } from "@/lib/cover-palette";
import { AnimeSeasonSelector, type FranchiseNodeItem } from "@/components/AnimeSeasonSelector";
import {
  EpisodeViewSelector,
  EpisodeListView,
  EpisodeGridView,
  EpisodeNumbersView,
  EpisodePagination,
  EpisodeChunkBar,
  EpisodeControlsToolbar,
  type EpisodeItem,
  type EpisodeViewMode,
} from "@/components/episodes/EpisodeViews";
import type { SiteSettings } from "@/lib/user-settings";
import {
  getSafeAnimeTitle,
  type AnimeDetail,
  type Episode,
  type FranchiseNode,
} from "@/lib/anime-client-meta";
import { ChevronLeft, ChevronRight, RotateCcw, Filter } from "lucide-react";
import { cn } from "@/lib/utils";

const AnimePlayer = dynamic(
  () => import("@/components/AnimePlayer").then((m) => m.AnimePlayer),
  { ssr: false }
);

export interface AnimeEpisodesSectionProps {
  id: string;
  anime: AnimeDetail;
  seasons: SeasonInfo[];
  franchiseNodes: FranchiseNode[];
  currentSeason: SeasonInfo | null;
  currentSeasonInfo: any;
  currentSeasonId: string;
  currentSeasonNumber: number;
  displayTitle: string;
  displayPoster: string;
  coverPalette: CoverPalette;
  dedupedCurrentEps: Episode[];
  episodesLoading: boolean;
  seasonTotalEpisodes: number | null;
  rangeLoading: boolean;
  loadedRangesRef: React.MutableRefObject<Set<string>>;
  loadEpisodeBatch: (
    seasonId: string,
    epStart: number,
    epEnd: number,
    background?: boolean
  ) => Promise<void>;
  isMovieFormat: boolean;
  isSingleItem: boolean;
  isUpcoming: boolean;
  isUnavailable: boolean;
  // Progress & player props
  siteSettings: SiteSettings;
  updateSiteSettings: (partial: Partial<SiteSettings>) => void;
  isInlinePlayer: boolean;
  playingSeason: number;
  playingEpisode: number;
  hasActiveProgress: boolean;
  selectedEp: Episode | null;
  isPlaying: boolean;
  isTheaterMode: boolean;
  onToggleTheater: () => void;
  playerRef: React.RefObject<HTMLDivElement | null>;
  isEpisodeMarkedWatched: (episodeNum: number) => boolean;
  hasWatchedAny: boolean;
  toggleEpisodeWatched: (episodeNum: number) => void;
  markSeasonWatched: (episodeNumbers: number[]) => void;
  onWatchEpisode: (ep: Episode) => void;
  onResetWatched: () => void;
  onSelectSeason: (season: SeasonInfo | FranchiseNodeItem) => void;
}

export function AnimeEpisodesSection({
  id,
  anime,
  seasons,
  franchiseNodes,
  currentSeason,
  currentSeasonInfo,
  currentSeasonId,
  currentSeasonNumber,
  displayTitle,
  displayPoster,
  coverPalette,
  dedupedCurrentEps,
  episodesLoading,
  seasonTotalEpisodes,
  rangeLoading,
  loadedRangesRef,
  loadEpisodeBatch,
  isMovieFormat,
  isSingleItem,
  isUpcoming,
  isUnavailable,
  siteSettings,
  updateSiteSettings,
  isInlinePlayer,
  playingSeason,
  playingEpisode,
  hasActiveProgress,
  selectedEp,
  isPlaying,
  isTheaterMode,
  onToggleTheater,
  playerRef,
  isEpisodeMarkedWatched,
  hasWatchedAny,
  toggleEpisodeWatched,
  markSeasonWatched,
  onWatchEpisode,
  onResetWatched,
  onSelectSeason,
}: AnimeEpisodesSectionProps) {
  const episodeView: EpisodeViewMode = siteSettings.animeEpisodeViewMode;

  const [episodeSearchQuery, setEpisodeSearchQuery] = useState("");
  const [episodeSortOrder, setEpisodeSortOrder] = useState<"asc" | "desc">("asc");
  const [hideFillers, setHideFillers] = useState(false);
  const [episodePage, setEpisodePage] = useState(1);
  const [listChunkIndex, setListChunkIndex] = useState(0);

  // Only reset page/chunk/filters when `currentSeasonId` ACTUALLY changes (never wipe on mount!)
  const prevSeasonIdRef = useRef<string>(currentSeasonId);
  useEffect(() => {
    if (prevSeasonIdRef.current !== currentSeasonId) {
      prevSeasonIdRef.current = currentSeasonId;
      setEpisodePage(1);
      setListChunkIndex(0);
      setEpisodeSearchQuery("");
      setHideFillers(false);
    }
  }, [currentSeasonId]);

  // Synchronize chunk bar and grid pagination to active episode
  useEffect(() => {
    const knownTotal = seasonTotalEpisodes || dedupedCurrentEps.length;
    const gridSize = knownTotal > 500 ? 50 : 25;
    const listChunkSize = knownTotal > 300 ? 25 : knownTotal > 100 ? 20 : 10;
    if (hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber) && playingEpisode) {
      setEpisodePage(Math.floor((playingEpisode - 1) / gridSize) + 1);
      setListChunkIndex(Math.floor((playingEpisode - 1) / listChunkSize));
    } else if (selectedEp?.episodeNum) {
      setEpisodePage(Math.floor((selectedEp.episodeNum - 1) / gridSize) + 1);
      setListChunkIndex(Math.floor((selectedEp.episodeNum - 1) / listChunkSize));
    }
    // Intentionally omit dedupedCurrentEps.length so loading Page 2+ batches never snaps back to Page 1.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasActiveProgress, playingSeason, currentSeasonNumber, playingEpisode, selectedEp?.episodeNum]);

  // Trigger modular 50-episode batch fetch + next-batch background prefetch for long-running shows
  useEffect(() => {
    const infoTotal = (currentSeasonInfo as any)?.totalEpisodes;
    const knownSeasonTotal =
      seasonTotalEpisodes || (infoTotal && infoTotal !== 1500 ? infoTotal : 0);
    if (!currentSeasonId || episodesLoading || knownSeasonTotal <= 60) return;

    const BATCH = 50;
    const isBatchCovered = (start: number, end: number) => {
      const key = `${currentSeasonId}:${start}-${end}`;
      if (loadedRangesRef.current.has(key)) return true;
      let count = 0;
      for (const ep of dedupedCurrentEps) {
        if (ep.episodeNum >= start && ep.episodeNum <= end) count++;
      }
      return count >= Math.min(end - start + 1, 5);
    };

    // Jump directly to a searched episode number (e.g. "500" or "1071")
    const qNumMatch = episodeSearchQuery.trim().match(/^(?:ep?\.?\s*)?(\d+)$/i);
    if (qNumMatch) {
      const targetEpNum = parseInt(qNumMatch[1], 10);
      if (targetEpNum >= 1 && targetEpNum <= knownSeasonTotal) {
        const bStart = Math.floor((targetEpNum - 1) / BATCH) * BATCH + 1;
        const bEnd = Math.min(bStart + BATCH - 1, knownSeasonTotal);
        if (!isBatchCovered(bStart, bEnd)) {
          void loadEpisodeBatch(currentSeasonId, bStart, bEnd, false);
        }
      }
      return;
    }

    let rangeStartEp = 1;
    let rangeEndEp = 1;
    if (episodeView === "grid") {
      const gridSize = knownSeasonTotal > 500 ? 50 : 25;
      if (episodeSortOrder === "desc") {
        rangeEndEp = Math.max(1, knownSeasonTotal - (episodePage - 1) * gridSize);
        rangeStartEp = Math.max(1, rangeEndEp - gridSize + 1);
      } else {
        rangeStartEp = (episodePage - 1) * gridSize + 1;
        rangeEndEp = Math.min(episodePage * gridSize, knownSeasonTotal);
      }
    } else if (episodeView === "list") {
      const listChunkSize = knownSeasonTotal > 300 ? 25 : knownSeasonTotal > 100 ? 20 : 10;
      if (episodeSortOrder === "desc") {
        rangeEndEp = Math.max(1, knownSeasonTotal - listChunkIndex * listChunkSize);
        rangeStartEp = Math.max(1, rangeEndEp - listChunkSize + 1);
      } else {
        rangeStartEp = listChunkIndex * listChunkSize + 1;
        rangeEndEp = Math.min((listChunkIndex + 1) * listChunkSize, knownSeasonTotal);
      }
    } else {
      return;
    }

    const firstBatchStart = Math.floor((rangeStartEp - 1) / BATCH) * BATCH + 1;
    const lastBatchStart = Math.floor((rangeEndEp - 1) / BATCH) * BATCH + 1;
    for (let bStart = firstBatchStart; bStart <= lastBatchStart; bStart += BATCH) {
      const bEnd = Math.min(bStart + BATCH - 1, knownSeasonTotal);
      if (!isBatchCovered(bStart, bEnd)) {
        void loadEpisodeBatch(currentSeasonId, bStart, bEnd, false);
      }
    }

    // Silently prefetch the next 50-episode batch in the active sort direction
    if (episodeSortOrder === "desc") {
      const prevStart = firstBatchStart - BATCH;
      if (prevStart >= 1) {
        const prevEnd = Math.min(prevStart + BATCH - 1, knownSeasonTotal);
        if (!isBatchCovered(prevStart, prevEnd)) {
          void loadEpisodeBatch(currentSeasonId, prevStart, prevEnd, true);
        }
      }
    } else {
      const nextStart = lastBatchStart + BATCH;
      if (nextStart <= knownSeasonTotal) {
        const nextEnd = Math.min(nextStart + BATCH - 1, knownSeasonTotal);
        if (!isBatchCovered(nextStart, nextEnd)) {
          void loadEpisodeBatch(currentSeasonId, nextStart, nextEnd, true);
        }
      }
    }
  }, [
    currentSeasonId,
    episodesLoading,
    seasonTotalEpisodes,
    currentSeasonInfo,
    episodeView,
    episodePage,
    listChunkIndex,
    episodeSortOrder,
    episodeSearchQuery,
    dedupedCurrentEps,
    loadEpisodeBatch,
    loadedRangesRef,
  ]);

  // Convert raw episodes -> EpisodeItem for EpisodeViews
  // IMPORTANT: Pass `null` cleanly when an episode has no still thumbnail so EpisodeViews
  // renders its styled `EP NN` placeholder card — NEVER stamp `bannerImage || displayPoster`
  // onto TV episode cards (only Movies/single-entry specials use displayPoster).
  const episodeToItem = useCallback(
    (ep: Episode): EpisodeItem => {
      const unreleased = ep.isReleased === false;
      const thumbSrc = unreleased
        ? ep.thumbnail || null
        : ep.thumbnail || (isSingleItem && displayPoster ? displayPoster : null);
      const isSameSeason =
        Number(playingSeason) === Number(currentSeasonNumber) || !playingSeason;
      const isWatching = Boolean(
        hasActiveProgress && isSameSeason && Number(playingEpisode) === Number(ep.episodeNum)
      );
      const isSelected =
        isWatching ||
        (Boolean(selectedEp) &&
          (selectedEp?.episodeId === ep.episodeId ||
            Number(selectedEp?.episodeNum) === Number(ep.episodeNum)) &&
          isSameSeason);
      const isWatched =
        !unreleased &&
        (isEpisodeMarkedWatched(ep.episodeNum) ||
          Boolean(
            hasActiveProgress && isSameSeason && Number(playingEpisode) >= Number(ep.episodeNum)
          ));

      return {
        key: `${currentSeasonId}-${ep.episodeNum}-${ep.episodeId || "ep"}`,
        number: ep.episodeNum,
        title: ep.title || (isSingleItem ? displayTitle : `Episode ${ep.episodeNum}`),
        description: ep.description || null,
        thumbnail: thumbSrc,
        airDate: ep.releasedDate || null,
        runtime: ep.runtime || null,
        rating: ep.vote_average || null,
        hasRating: Boolean(
          ep.vote_average && ep.vote_average > 0 && ep.vote_count && ep.vote_count > 5
        ),
        isFiller: Boolean(ep.isFiller),
        isReleased: ep.isReleased !== false,
        isSelected,
        isPlaying: isPlaying && isSelected,
        isWatched,
        portrait: isSingleItem,
        spoilerFree: siteSettings.spoilerFreeMode,
        onToggleWatched: () => toggleEpisodeWatched(ep.episodeNum),
        onClick: () => onWatchEpisode(ep),
      };
    },
    [
      currentSeasonId,
      currentSeasonNumber,
      displayPoster,
      displayTitle,
      hasActiveProgress,
      isEpisodeMarkedWatched,
      isPlaying,
      isSingleItem,
      onWatchEpisode,
      playingEpisode,
      playingSeason,
      selectedEp,
      siteSettings.spoilerFreeMode,
      toggleEpisodeWatched,
    ]
  );

  const episodeItems = useMemo(
    () => dedupedCurrentEps.map(episodeToItem),
    [dedupedCurrentEps, episodeToItem]
  );

  const hasFillerEpisodes = useMemo(
    () => dedupedCurrentEps.some((ep) => Boolean(ep.isFiller)),
    [dedupedCurrentEps]
  );

  const rootAnimeId = useMemo(() => {
    const rootS = seasons[0];
    const rId = rootS?.id || anime?.id;
    if (!rId || String(rId).startsWith("kitsu-")) {
      if (anime?.id && /^\d+$/.test(String(anime.id))) return String(anime.id);
      if (anime?.idMal) return `mal-${anime.idMal}`;
      return String(anime?.id || rId || "");
    }
    return String(rId);
  }, [seasons, anime?.id, anime?.idMal]);

  const showResetButton = Boolean(
    hasWatchedAny ||
      (hasActiveProgress &&
        (Number(playingSeason) === Number(currentSeasonNumber) || !playingSeason) &&
        Number(playingEpisode) > 0)
  );

  return (
    <>
      {/* Inline Details-Page Anime Player */}
      {isInlinePlayer && isPlaying && selectedEp && (
        <div
          ref={playerRef}
          className={`mt-8 scroll-mt-20 md:scroll-mt-24 select-none ${
            isTheaterMode
              ? "space-y-6"
              : "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start"
          }`}
        >
          <div className="w-full min-w-0">
            <AnimePlayer
              key={`${currentSeasonId}-${selectedEp.episodeNum}-${selectedEp.episodeId || "ep"}`}
              animeId={String(currentSeason?.id || currentSeasonId || anime.id || id)}
              malId={
                String(
                  (currentSeasonInfo as any)?.idMal || currentSeason?.idMal || anime.idMal || ""
                ) || null
              }
              animeTitle={displayTitle || anime.name}
              episode={selectedEp.episodeNum}
              rootAnimeId={rootAnimeId}
              rootMalId={
                seasons[0]?.idMal
                  ? String(seasons[0].idMal)
                  : anime?.idMal
                  ? String(anime.idMal)
                  : null
              }
              episodeOffset={
                (currentSeason as any)?.episodeOffset ||
                (currentSeasonInfo as any)?.episodeOffset ||
                0
              }
              tmdbId={
                (currentSeason as any)?.tmdbId ||
                (currentSeasonInfo as any)?.tmdbId ||
                anime?.tmdbId ||
                null
              }
              tmdbSeason={
                (currentSeason as any)?.tmdbSeasonNumber ||
                (currentSeasonInfo as any)?.tmdbSeasonNumber ||
                currentSeasonNumber ||
                null
              }
              isMovie={isMovieFormat}
              startProgress={
                typeof window !== "undefined"
                  ? Number(new URLSearchParams(window.location.search).get("t") || 0)
                  : 0
              }
              onAutoNext={() => {
                if (!siteSettings.autoNextEpisode) return;
                const curIdx = dedupedCurrentEps.findIndex(
                  (e) => e.episodeNum === selectedEp.episodeNum
                );
                if (curIdx >= 0 && curIdx < dedupedCurrentEps.length - 1) {
                  const nxt = dedupedCurrentEps[curIdx + 1];
                  if (nxt && nxt.isReleased !== false) onWatchEpisode(nxt);
                }
              }}
              isTheaterMode={isTheaterMode}
              onToggleTheater={onToggleTheater}
            />

            {(() => {
              const curIdx = dedupedCurrentEps.findIndex(
                (e) => e.episodeNum === selectedEp.episodeNum
              );
              const prevEpItem = curIdx > 0 ? dedupedCurrentEps[curIdx - 1] : null;
              const nextEpItem =
                curIdx >= 0 && curIdx < dedupedCurrentEps.length - 1
                  ? dedupedCurrentEps[curIdx + 1]
                  : null;
              return (
                <div className="mt-4 flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3 min-w-0">
                    {isSingleItem ? (
                      <span className="text-base sm:text-lg font-black text-white truncate">
                        {selectedEp.title || displayTitle || anime?.name}
                      </span>
                    ) : (
                      <>
                        <span className="text-base sm:text-lg font-black text-white shrink-0">
                          Episode {selectedEp.episodeNum}
                        </span>
                        {selectedEp.title && (
                          <span className="text-sm text-white/50 truncate">
                            — {selectedEp.title}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        prevEpItem && prevEpItem.isReleased !== false && onWatchEpisode(prevEpItem)
                      }
                      disabled={!prevEpItem || prevEpItem.isReleased === false}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] disabled:opacity-30 text-white/70 hover:text-white text-xs font-bold transition-all cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" /> Prev
                    </button>
                    {dedupedCurrentEps.length > 0 && (
                      <span className="text-xs sm:text-sm text-white/40 px-2 font-medium">
                        {Math.max(curIdx + 1, 1)} / {dedupedCurrentEps.length}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        nextEpItem && nextEpItem.isReleased !== false && onWatchEpisode(nextEpItem)
                      }
                      disabled={!nextEpItem || nextEpItem.isReleased === false}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary hover:bg-primary/85 disabled:opacity-30 text-primary-foreground text-xs font-bold transition-all shadow-lg cursor-pointer"
                    >
                      Next <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>

          <aside
            className={`w-full shrink-0 rounded-2xl border border-white/[0.06] bg-white/[0.02] overflow-hidden flex flex-col ${
              isTheaterMode ? "max-h-[380px]" : "xl:w-[340px] max-h-[60vh] xl:max-h-[70vh]"
            }`}
          >
            <div className="p-4 border-b border-white/[0.06] bg-white/[0.01] flex items-center justify-between">
              <div className="text-sm font-bold text-white">Episode Queue</div>
              <span className="text-xs font-normal text-white/40">
                {dedupedCurrentEps.length} eps
              </span>
            </div>
            <div
              className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${
                isTheaterMode
                  ? "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2"
                  : "space-y-1"
              }`}
            >
              {dedupedCurrentEps.map((ep) => {
                const isActiveEp = selectedEp.episodeNum === ep.episodeNum;
                const isUnreleased = ep.isReleased === false;
                return (
                  <button
                    key={`anime-queue-${ep.episodeNum}`}
                    type="button"
                    onClick={() => onWatchEpisode(ep)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl transition-all flex items-center gap-3 cursor-pointer ${
                      isActiveEp
                        ? "bg-primary text-primary-foreground font-bold shadow-md"
                        : isUnreleased
                        ? "bg-white/[0.025] text-white/30 hover:bg-amber-400/10 hover:text-amber-200 border border-amber-400/10"
                        : "bg-white/[0.04] text-white/55 hover:bg-white/[0.08] hover:text-white"
                    }`}
                  >
                    <span className="text-sm font-black w-10 shrink-0">E{ep.episodeNum}</span>
                    <span className="text-xs truncate flex-1 line-clamp-1">
                      {ep.title || `Episode ${ep.episodeNum}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      )}

      {/* Episodes Section */}
      <section id="anime-episodes-section" className="mt-10 space-y-4">
        <AnimeSeasonSelector
          franchiseNodes={franchiseNodes}
          currentSeasons={seasons}
          currentAnimeId={id}
          currentSeasonId={currentSeasonId}
          animeTitle={displayTitle || getSafeAnimeTitle(anime.name)}
          onSelectSeason={onSelectSeason}
        />

        {/* Episodes Header */}
        <div
          id="anime-episodes-list"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.06] pb-4"
        >
          <div className="flex items-center gap-3">
            <div
              className="w-1.5 h-6 rounded-full shadow-lg"
              style={{
                backgroundImage: `linear-gradient(to bottom, ${coverPalette.accent2}, ${coverPalette.accent})`,
              }}
            />
            <h2 className="text-2xl font-black text-white tracking-tight">Episodes</h2>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap justify-end">
            {hasFillerEpisodes && (
              <button
                type="button"
                onClick={() => {
                  setHideFillers((v) => !v);
                  setEpisodePage(1);
                  setListChunkIndex(0);
                }}
                aria-pressed={hideFillers}
                title="Hide filler episodes to show canon episodes only"
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold transition-all cursor-pointer active:scale-95",
                  hideFillers
                    ? "bg-amber-400/20 border-amber-400/40 text-amber-300 shadow-sm"
                    : "bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-white/75 hover:text-white"
                )}
              >
                <Filter className="w-3.5 h-3.5 text-amber-300" />
                <span>{hideFillers ? "Canon Only" : "Hide Fillers"}</span>
              </button>
            )}

            {showResetButton && (
              <button
                type="button"
                onClick={onResetWatched}
                title="Reset watched episode badges for this season"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] hover:border-white/20 text-xs font-semibold text-white/75 hover:text-white transition-all cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                <span>Reset Watched</span>
              </button>
            )}

            {!isSingleItem && !isUpcoming && !isUnavailable && dedupedCurrentEps.length > 0 && (
              <EpisodeViewSelector
                mode={episodeView}
                onChange={(mode) => updateSiteSettings({ animeEpisodeViewMode: mode })}
                views={["list", "grid", "numbers"]}
              />
            )}
          </div>
        </div>

        {/* Episodes Controls Toolbar */}
        {!episodesLoading && !isUpcoming && !isUnavailable && dedupedCurrentEps.length > 0 && (
          <EpisodeControlsToolbar
            searchQuery={episodeSearchQuery}
            onSearchChange={(q) => {
              setEpisodeSearchQuery(q);
              setEpisodePage(1);
              setListChunkIndex(0);
            }}
            sortOrder={episodeSortOrder}
            onToggleSortOrder={() => {
              setEpisodeSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
              setEpisodePage(1);
              setListChunkIndex(0);
            }}
            spoilerFree={siteSettings.spoilerFreeMode}
            onToggleSpoilerFree={() =>
              updateSiteSettings({ spoilerFreeMode: !siteSettings.spoilerFreeMode })
            }
            onMarkSeasonWatched={() => {
              const totalKnown = Math.max(seasonTotalEpisodes || 0, dedupedCurrentEps.length);
              if (totalKnown > dedupedCurrentEps.length) {
                const nextUnreleased = anime?.nextAiringEpisode?.episode || null;
                const maxReleased =
                  nextUnreleased && nextUnreleased > 1
                    ? Math.min(totalKnown, nextUnreleased - 1)
                    : totalKnown;
                const allNums = Array.from({ length: maxReleased }, (_, i) => i + 1);
                markSeasonWatched(allNums);
              } else {
                const releasedNums = dedupedCurrentEps
                  .filter((ep) => ep.isReleased !== false)
                  .map((ep) => ep.episodeNum);
                markSeasonWatched(releasedNums);
              }
            }}
            onResetWatched={onResetWatched}
            hasWatchedAny={showResetButton}
            totalEpisodes={Math.max(seasonTotalEpisodes || 0, dedupedCurrentEps.length)}
          />
        )}

        {/* Episodes Body */}
        {(() => {
          if (episodesLoading && dedupedCurrentEps.length === 0) {
            return (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-3.5 md:gap-4 py-2">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div key={idx} className="space-y-2">
                    <div className="aspect-video w-full rounded-xl bg-white/[0.05] animate-pulse" />
                    <div className="h-3.5 w-3/4 rounded bg-white/[0.05] animate-pulse" />
                  </div>
                ))}
              </div>
            );
          }

          if (isUpcoming) {
            return (
              <div className="p-10 text-center rounded-2xl border border-amber-500/30 bg-amber-950/20 backdrop-blur-md my-4">
                <div className="text-4xl mb-3">⏳</div>
                <h3 className="text-lg font-black text-amber-300 mb-1">Upcoming Anime Release</h3>
                <p className="text-xs text-zinc-300/80 max-w-md mx-auto leading-relaxed">
                  This entry is scheduled as Upcoming. Episodes and streaming will be available as
                  soon as it premieres!
                </p>
              </div>
            );
          }

          if (isUnavailable) {
            return (
              <div className="p-10 text-center rounded-2xl border border-zinc-700/50 bg-zinc-900/40 backdrop-blur-md my-4">
                <div className="text-4xl mb-3">🔒</div>
                <h3 className="text-lg font-black text-zinc-300 mb-1">Currently Unavailable</h3>
                <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
                  This title is currently unavailable for streaming on this site. Please check back
                  later.
                </p>
              </div>
            );
          }

          if (dedupedCurrentEps.length === 0) {
            const isNotYet =
              anime.status === "NOT_YET_RELEASED" ||
              anime.status === "NOT_YET_AIRED" ||
              anime.status === "Not Yet Aired";
            return (
              <div className="p-10 text-center rounded-2xl border border-emerald-500/25 bg-emerald-950/20 backdrop-blur-md my-4">
                <div className="text-4xl mb-3">📅</div>
                <h3 className="text-lg font-black text-emerald-300 mb-1">
                  {isNotYet ? "Not Yet Released" : "No Episodes Available"}
                </h3>
                <p className="text-xs text-zinc-300/80 max-w-md mx-auto leading-relaxed">
                  {isNotYet
                    ? `This anime season (${anime.seasonYear || "Upcoming"}) has not started broadcasting yet.`
                    : "No episodes are currently available for this season."}
                </p>
              </div>
            );
          }

          const qTrim = episodeSearchQuery.trim().toLowerCase();
          const isSearching = Boolean(qTrim);
          const isFiltering = isSearching || hideFillers;
          const isDescending = episodeSortOrder === "desc";

          const baseFiltered = hideFillers
            ? episodeItems.filter((it) => !it.isFiller)
            : episodeItems;

          const filteredByQuery = isSearching
            ? baseFiltered.filter(
                (it) =>
                  String(it.number) === qTrim.replace(/^ep?\.?\s*/i, "") ||
                  (it.title || "").toLowerCase().includes(qTrim) ||
                  (it.description || "").toLowerCase().includes(qTrim)
              )
            : baseFiltered;

          const activeEpisodeItems = isDescending
            ? [...filteredByQuery].sort((a, b) => b.number - a.number)
            : filteredByQuery;

          const infoTotalEps = (currentSeasonInfo as any)?.totalEpisodes;
          const effectiveTotalEps = isFiltering
            ? activeEpisodeItems.length
            : Math.max(
                seasonTotalEpisodes || 0,
                infoTotalEps && infoTotalEps !== 1500 ? infoTotalEps : 0,
                episodeItems.length
              );

          if (episodeView === "numbers") {
            let numberItems = activeEpisodeItems;
            if (isSearching && numberItems.length === 0 && rangeLoading) {
              return (
                <div className="flex items-center justify-center py-10 text-xs font-bold text-white/50">
                  Loading episode...
                </div>
              );
            }
            if (!isFiltering && effectiveTotalEps > activeEpisodeItems.length) {
              const byNum = new Map(activeEpisodeItems.map((it) => [it.number, it]));
              const nextUnreleasedNum = anime?.nextAiringEpisode?.episode || null;
              const built: EpisodeItem[] = Array.from({ length: effectiveTotalEps }, (_, idx) => {
                const n = idx + 1;
                const existing = byNum.get(n);
                if (existing) return existing;
                const isReleased = nextUnreleasedNum ? n < nextUnreleasedNum : true;
                return {
                  key: `${currentSeasonId}-${n}-lazy`,
                  number: n,
                  title: `Episode ${n}`,
                  isReleased,
                  isWatched: isEpisodeMarkedWatched(n),
                  isPlaying:
                    hasActiveProgress &&
                    Number(playingSeason) === Number(currentSeasonNumber) &&
                    playingEpisode === n,
                  onClick: () =>
                    onWatchEpisode({
                      episodeId: `${currentSeasonId}-${n}`,
                      episodeNum: n,
                      title: `Episode ${n}`,
                      seasonId: String(currentSeasonId),
                      isReleased,
                    }),
                };
              });
              numberItems = isDescending ? built.reverse() : built;
            }
            return (
              <div key={`numbers-${currentSeasonId}`}>
                <EpisodeNumbersView items={numberItems} />
              </div>
            );
          }

          if (episodeView === "grid") {
            const gridSize = effectiveTotalEps > 500 ? 50 : 25;
            const totalPages = Math.ceil(effectiveTotalEps / gridSize);
            const activePage = Math.min(Math.max(1, episodePage), Math.max(1, totalPages));
            let sliced: EpisodeItem[];
            if (!isFiltering && effectiveTotalEps > activeEpisodeItems.length) {
              if (isDescending) {
                const highEp = Math.max(1, effectiveTotalEps - (activePage - 1) * gridSize);
                const lowEp = Math.max(1, highEp - gridSize + 1);
                sliced = activeEpisodeItems.filter(
                  (it) => it.number >= lowEp && it.number <= highEp
                );
              } else {
                const startEp = (activePage - 1) * gridSize + 1;
                const endEp = Math.min(activePage * gridSize, effectiveTotalEps);
                sliced = activeEpisodeItems.filter(
                  (it) => it.number >= startEp && it.number <= endEp
                );
              }
            } else {
              sliced = activeEpisodeItems.slice((activePage - 1) * gridSize, activePage * gridSize);
            }
            const onPageChange = (p: number) => {
              setEpisodePage(p);
              document
                .getElementById("anime-episodes-section")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            };
            return (
              <div key={`grid-${currentSeasonId}-${activePage}-${episodeSortOrder}`}>
                {totalPages > 1 && (
                  <div className="mb-6">
                    <EpisodePagination
                      currentPage={activePage}
                      totalPages={totalPages}
                      totalItems={effectiveTotalEps}
                      itemsPerPage={gridSize}
                      onPageChange={onPageChange}
                    />
                  </div>
                )}
                {sliced.length === 0 && rangeLoading ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-3.5 md:gap-4">
                    {Array.from({ length: Math.min(gridSize, 12) }).map((_, idx) => (
                      <div key={idx} className="space-y-2">
                        <div className="aspect-video w-full rounded-xl bg-white/[0.04] animate-pulse" />
                        <div className="h-3.5 w-3/4 rounded bg-white/[0.04] animate-pulse" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <EpisodeGridView items={sliced} layout="comfortable" />
                )}
                {totalPages > 1 && (
                  <div className="mt-8">
                    <EpisodePagination
                      currentPage={activePage}
                      totalPages={totalPages}
                      totalItems={effectiveTotalEps}
                      itemsPerPage={gridSize}
                      onPageChange={onPageChange}
                    />
                  </div>
                )}
              </div>
            );
          }

          // List view
          const CHUNK = effectiveTotalEps > 300 ? 25 : effectiveTotalEps > 100 ? 20 : 10;
          const totalChunks = Math.ceil(effectiveTotalEps / CHUNK);
          const activeChunk = Math.min(Math.max(0, listChunkIndex), Math.max(0, totalChunks - 1));
          let slicedChunk: EpisodeItem[];
          if (!isFiltering && effectiveTotalEps > activeEpisodeItems.length) {
            if (isDescending) {
              const highEp = Math.max(1, effectiveTotalEps - activeChunk * CHUNK);
              const lowEp = Math.max(1, highEp - CHUNK + 1);
              slicedChunk = activeEpisodeItems.filter(
                (it) => it.number >= lowEp && it.number <= highEp
              );
            } else {
              const chunkStartEp = activeChunk * CHUNK + 1;
              const chunkEndEp = Math.min((activeChunk + 1) * CHUNK, effectiveTotalEps);
              slicedChunk = activeEpisodeItems.filter(
                (it) => it.number >= chunkStartEp && it.number <= chunkEndEp
              );
            }
          } else {
            slicedChunk = activeEpisodeItems.slice(
              activeChunk * CHUNK,
              activeChunk * CHUNK + CHUNK
            );
          }
          const onChunkChange = (c: number) => {
            setListChunkIndex(c);
            document
              .getElementById("anime-episodes-section")
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          };

          return (
            <div key={`list-${currentSeasonId}-${activeChunk}-${episodeSortOrder}`}>
              {effectiveTotalEps > CHUNK && (
                <div className="flex justify-end mt-2 mb-6">
                  <EpisodeChunkBar
                    totalEpisodes={effectiveTotalEps}
                    chunkSize={CHUNK}
                    activeChunkIndex={activeChunk}
                    onChunkChange={onChunkChange}
                    activeEpisodeNumber={
                      hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber)
                        ? playingEpisode
                        : selectedEp?.episodeNum
                    }
                  />
                </div>
              )}
              {slicedChunk.length === 0 && rangeLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: Math.min(CHUNK, 10) }).map((_, idx) => (
                    <div key={idx} className="h-24 w-full rounded-xl bg-white/[0.04] animate-pulse" />
                  ))}
                </div>
              ) : (
                <EpisodeListView items={slicedChunk} />
              )}
              {effectiveTotalEps > CHUNK && (
                <div className="flex justify-end mt-8 pt-4 border-t border-white/[0.06]">
                  <EpisodeChunkBar
                    totalEpisodes={effectiveTotalEps}
                    chunkSize={CHUNK}
                    activeChunkIndex={activeChunk}
                    onChunkChange={onChunkChange}
                    activeEpisodeNumber={
                      hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber)
                        ? playingEpisode
                        : selectedEp?.episodeNum
                    }
                  />
                </div>
              )}
            </div>
          );
        })()}
      </section>
    </>
  );
}
