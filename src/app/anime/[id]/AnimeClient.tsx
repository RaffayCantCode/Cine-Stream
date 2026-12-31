"use client";

import React, { Component, type ReactNode, useEffect, useCallback, useMemo } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Sidebar } from "@/components/Sidebar";
import { AnimeCard } from "@/components/AnimeCard";
import { usePageContentReady } from "@/lib/pageLoad";
import { useMediaLogo } from "@/components/MediaLogo";
import { cn } from "@/lib/utils";
import { withAlpha, readableTextOn } from "@/lib/cover-palette";
import { useTheme } from "@/context/ThemeContext";
import type { SeasonInfo } from "@/lib/anime-fetch";
import type { FranchiseNodeItem } from "@/components/AnimeSeasonSelector";
import { ANIME_EMBED_ORIGINS, prewarmEmbedOrigins } from "@/lib/embed-warmup";
import {
  formatStartDateIso,
  getSafeAnimeTitle,
  getSafeAnimeDescription,
  isLikelyJapaneseText,
} from "@/lib/anime-client-meta";
import { useAnimeData } from "./useAnimeData";
import { useAnimeProgress } from "./useAnimeProgress";
import { AnimeHero } from "./AnimeHero";
import { AnimeEpisodesSection } from "./AnimeEpisodesSection";
import { ArrowLeft } from "lucide-react";

export { getSafeAnimeTitle, getSafeAnimeDescription };

// ─────────────────────────────────────────────────────────────────────────────
// ERROR BOUNDARY (auto-retries once silently for transient hydration issues)
// ─────────────────────────────────────────────────────────────────────────────

class AnimeContentErrorBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { hasError: boolean; error: Error | null; retryCount: number }
> {
  private autoRetryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(props: { children: ReactNode; fallback?: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null, retryCount: 0 };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("[AnimeContentErrorBoundary] Caught exception:", error, errorInfo);
    if (this.state.retryCount < 1) {
      this.autoRetryTimer = setTimeout(() => {
        this.setState((prev) => ({
          hasError: false,
          error: null,
          retryCount: prev.retryCount + 1,
        }));
      }, 100);
    }
  }

  componentWillUnmount() {
    if (this.autoRetryTimer) clearTimeout(this.autoRetryTimer);
  }

  render() {
    if (this.state.hasError && this.state.retryCount >= 1) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div className="px-5 md:px-12 max-w-screen-2xl mx-auto pt-16">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center backdrop-blur-xl max-w-lg mx-auto space-y-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/20 text-purple-300 flex items-center justify-center mx-auto text-xl font-bold">
              !
            </div>
            <div className="text-xl font-black text-white">
              Something went wrong displaying this anime
            </div>
            <div className="text-sm text-white/60">
              An unexpected rendering issue occurred. You can retry or head back to the anime
              directory.
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, error: null, retryCount: 0 })}
                className="px-5 py-2.5 rounded-xl bg-white text-black text-sm font-bold hover:bg-white/90 transition-all active:scale-95 shadow-md cursor-pointer"
              >
                Retry
              </button>
              <Link
                href="/anime"
                className="px-5 py-2.5 rounded-xl bg-[#4B5694] hover:bg-[#5a67ad] text-white text-sm font-bold transition-all active:scale-95 shadow-md"
              >
                Back to Anime
              </Link>
            </div>
          </div>
        </div>
      );
    }
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#7288AE] animate-spin" />
        </div>
      );
    }
    return this.props.children;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ORCHESTRATOR
// ─────────────────────────────────────────────────────────────────────────────

export default function AnimeClient({ initialData }: { initialData?: any | null } = {}) {
  const params = useParams();
  const id = (params?.id as string) || "";

  const {
    anime,
    error,
    isHidden,
    seasons,
    franchiseNodes,
    currentSeason,
    currentSeasonInfo,
    currentSeasonId,
    currentSeasonNumber,
    episodes,
    dedupedCurrentEps,
    episodesLoading,
    seasonOverview,
    seasonTotalEpisodes,
    rangeLoading,
    loadedRangesRef,
    recommendations,
    recsLoading,
    coverPalette,
    loadEpisodeBatch,
    selectSeason,
  } = useAnimeData(id, initialData);

  // Resolve TMDB title logo in parallel (non-blocking; clean text fallback in AnimeHero)
  const animeTitle = getSafeAnimeTitle(anime?.name || (anime as any)?.title || "");
  const effectiveInitialLogo = initialData?.logoUrl || anime?.logoUrl || null;
  const { logoUrl, matchedTitle: tmdbMatchedTitle } = useMediaLogo(
    anime ? id : "",
    "anime",
    anime ? animeTitle : "",
    effectiveInitialLogo
  );
  const rawEffectiveLogo = logoUrl || anime?.logoUrl || initialData?.logoUrl || null;
  const effectiveLogo = rawEffectiveLogo
    ? rawEffectiveLogo.replace(/(\/t\/p\/w\d+\/[^?#]+)\.svg(?=($|[?#]))/i, "$1.png")
    : null;

  // Derived display metadata
  const displayPoster =
    (currentSeasonInfo as any)?.coverImage || currentSeason?.coverImage || anime?.poster || "";

  const isViewingMainSeason =
    !currentSeasonId ||
    String(currentSeasonId) === String(anime?.id || "") ||
    String(currentSeasonId) === String(id || "");

  const displayTitle = useMemo(() => {
    const rawSeasonTitle = getSafeAnimeTitle(
      (currentSeasonInfo as any)?.title ||
        (currentSeasonInfo as any)?.name ||
        currentSeason?.name ||
        ""
    );
    const rawAnimeTitle = getSafeAnimeTitle(anime?.name || "");
    const rawTmdbTitle = getSafeAnimeTitle(tmdbMatchedTitle || "");

    if (
      isViewingMainSeason &&
      anime?.hasEnglishTitle &&
      rawAnimeTitle &&
      !isLikelyJapaneseText(rawAnimeTitle)
    ) {
      return rawAnimeTitle;
    }
    if (
      isViewingMainSeason &&
      !anime?.hasEnglishTitle &&
      rawTmdbTitle &&
      !isLikelyJapaneseText(rawTmdbTitle)
    ) {
      return rawTmdbTitle;
    }
    if (rawSeasonTitle && !isLikelyJapaneseText(rawSeasonTitle)) return rawSeasonTitle;
    if (rawAnimeTitle && !isLikelyJapaneseText(rawAnimeTitle)) return rawAnimeTitle;
    if (rawTmdbTitle && !isLikelyJapaneseText(rawTmdbTitle)) return rawTmdbTitle;
    return rawSeasonTitle || rawAnimeTitle || "";
  }, [
    anime?.hasEnglishTitle,
    anime?.name,
    currentSeason?.name,
    currentSeasonInfo,
    isViewingMainSeason,
    tmdbMatchedTitle,
  ]);

  const displayYear =
    (currentSeasonInfo as any)?.seasonYear || currentSeason?.seasonYear || anime?.seasonYear || null;
  const displayFormat = getSafeAnimeTitle(
    (currentSeasonInfo as any)?.format ||
      (currentSeasonInfo as any)?.type ||
      anime?.format ||
      anime?.type ||
      "Anime"
  );
  const displayStatus = getSafeAnimeTitle(
    currentSeason?.status || (currentSeasonInfo as any)?.status || anime?.status || ""
  );

  const isMovieFormat =
    anime?.format === "MOVIE" ||
    anime?.type === "MOVIE" ||
    (currentSeasonInfo as any)?.seasonLabel?.toLowerCase().startsWith("movie") ||
    (currentSeasonInfo as any)?.format === "MOVIE";
  const isSpecialFormat =
    isMovieFormat ||
    (currentSeasonInfo as any)?.seasonLabel?.toLowerCase().startsWith("ova") ||
    (currentSeasonInfo as any)?.seasonLabel?.toLowerCase().startsWith("special") ||
    (currentSeasonInfo as any)?.format === "OVA" ||
    (currentSeasonInfo as any)?.format === "SPECIAL";
  const isSingleItem = (dedupedCurrentEps.length <= 1 && isSpecialFormat) || isMovieFormat;

  const isUpcoming = Boolean(
    anime?.isUpcoming || anime?.status === "upcoming" || (currentSeasonInfo as any)?.isUpcoming
  );
  const isUnavailable = Boolean(
    anime?.isUnavailable ||
      anime?.status === "unavailable" ||
      (currentSeasonInfo as any)?.isUnavailable
  );

  const animeDescription =
    seasonOverview ||
    (currentSeasonInfo as any)?.description ||
    (currentSeason as any)?.description ||
    anime?.description ||
    "";

  const rawSeasonInfoTotal =
    (currentSeasonInfo as any)?.totalEpisodes ||
    (currentSeasonInfo as any)?.episodes ||
    currentSeason?.totalEpisodes ||
    anime?.totalEpisodes ||
    0;
  const cleanSeasonInfoTotal = rawSeasonInfoTotal === 1500 ? 0 : rawSeasonInfoTotal;
  const episodeCount = isMovieFormat
    ? 1
    : Math.max(seasonTotalEpisodes || 0, cleanSeasonInfoTotal, dedupedCurrentEps.length, 1);

  // Progress, watched badges, inline player & `/watch/anime/[id]/[episode]` handoff
  const progress = useAnimeProgress({
    id,
    anime,
    initialData,
    seasons,
    franchiseNodes,
    currentSeason,
    currentSeasonInfo,
    currentSeasonId,
    currentSeasonNumber,
    displayTitle,
    displayPoster,
    episodes,
    dedupedCurrentEps,
  });

  // Never hide the page behind a blank spinner once preview seed OR browser AniList OR /meta exists!
  const isPageReady = Boolean(id && (anime || error || isHidden));
  usePageContentReady(isPageReady);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [id]);

  useEffect(() => {
    if (typeof document !== "undefined" && displayTitle) {
      document.title = `${displayTitle} - CineStream`;
    }
  }, [displayTitle]);

  useEffect(() => {
    prewarmEmbedOrigins(ANIME_EMBED_ORIGINS);
  }, []);

  const handleSeasonClick = useCallback(
    (season: SeasonInfo | FranchiseNodeItem) => {
      const sId = String(season.id);
      if (sId === String(currentSeasonId)) return;
      progress.setIsPlaying(false);
      progress.setSelectedEp(null);
      progress.setEpisodeNotice(null);

      selectSeason(sId, {
        tmdbId: (season as any).tmdbId,
        tmdbSeason: (season as any).tmdbSeasonNumber,
        episodeOffset: (season as any).episodeOffset,
        seasonName: (season as any).name || (season as any).title,
        totalEpisodes: (season as any).totalEpisodes || (season as any).episodes,
        malId: (season as any).idMal,
        startDate: formatStartDateIso((season as any).startDate),
        isUpcoming: Boolean((season as any).isUpcoming),
        isUnavailable: Boolean((season as any).isUnavailable),
      });

      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("seasonId", sId);
        const sNum =
          (season as any).tmdbSeasonNumber ||
          (season.seasonLabel?.match(/season\s*(\d+)/i) ? parseInt(RegExp.$1, 10) : null);
        if (sNum && sNum > 1) {
          url.searchParams.set("season", String(sNum));
        } else {
          url.searchParams.delete("season");
        }
        url.searchParams.delete("episode");
        window.history.replaceState({}, "", url.toString());
      }
    },
    [currentSeasonId, progress, selectSeason]
  );

  // Theme & CSS variables
  const { theme } = useTheme();
  const pageBgClass = useMemo(() => {
    const map: Record<string, string> = {
      global: "bg-[#07080d]",
      glass: "bg-transparent",
      oled: "bg-[#000000]",
      cinema: "bg-[#140509]",
      wisteria: "bg-[#0e071c]",
      solaris: "bg-[#100b05]",
    };
    return map[theme] || "bg-[#07080d]";
  }, [theme]);

  const accentVars = useMemo(
    () =>
      ({
        "--anime-accent": coverPalette.accent,
        "--anime-accent-2": coverPalette.accent2,
        "--anime-accent-contrast": readableTextOn(coverPalette.accentRgb),
        "--anime-accent-08": withAlpha(coverPalette.accentRgb, 0.08),
        "--anime-accent-15": withAlpha(coverPalette.accentRgb, 0.15),
        "--anime-accent-25": withAlpha(coverPalette.accentRgb, 0.25),
        "--anime-accent-40": withAlpha(coverPalette.accentRgb, 0.4),
        "--anime-accent-2-12": withAlpha(coverPalette.accent2Rgb, 0.12),
        "--anime-accent-2-25": withAlpha(coverPalette.accent2Rgb, 0.25),
        "--anime-accent-2-40": withAlpha(coverPalette.accent2Rgb, 0.4),
      }) as React.CSSProperties,
    [coverPalette]
  );

  if (!id) {
    return (
      <div className={`relative min-h-screen ${pageBgClass} text-foreground pb-20`}>
        <Sidebar />
        <div className="min-h-screen w-full flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#7288AE] animate-spin" />
        </div>
      </div>
    );
  }

  return (
    <div
      style={accentVars}
      className={`relative min-h-screen ${pageBgClass} text-foreground pb-20 overflow-x-clip transition-colors duration-500`}
    >
      <Sidebar />

      <AnimeContentErrorBoundary>
        <main className="relative z-10 w-full pt-0 bleed-header select-none">
          {!isPageReady ? (
            <div className="min-h-screen w-full flex items-center justify-center">
              <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#7288AE] animate-spin" />
            </div>
          ) : error || !anime || isHidden ? (
            <div className="px-5 md:px-12 max-w-screen-2xl mx-auto pt-16">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center backdrop-blur-xl max-w-lg mx-auto space-y-3">
                <div className="text-xl font-bold text-white mb-2">Title Unavailable</div>
                <div className="text-sm text-white/50 mb-4">
                  {error ||
                    "This anime is currently not available to view. Please check back later or explore other anime."}
                </div>
                <Link
                  href="/anime"
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#4B5694] hover:bg-[#5a67ad] text-white rounded-xl text-sm font-bold transition-all"
                >
                  <ArrowLeft className="w-4 h-4" /> Back to Anime
                </Link>
              </div>
            </div>
          ) : (
            <>
              <AnimeHero
                id={id}
                anime={anime}
                coverPalette={coverPalette}
                effectiveLogo={effectiveLogo}
                displayTitle={displayTitle}
                displayPoster={displayPoster}
                displayYear={displayYear}
                displayFormat={displayFormat}
                displayStatus={displayStatus}
                animeDescription={animeDescription}
                episodeCount={episodeCount}
                isMovieFormat={isMovieFormat}
                isUpcoming={isUpcoming}
                isUnavailable={isUnavailable}
                episodesLoading={episodesLoading}
                dedupedCurrentEps={dedupedCurrentEps}
                hasActiveProgress={progress.hasActiveProgress}
                playingSeason={progress.playingSeason}
                playingEpisode={progress.playingEpisode}
                currentSeasonNumber={currentSeasonNumber}
                selectedEp={progress.selectedEp}
                onWatchEpisode={progress.handleWatchEpisode}
              />

              <div className="mx-auto w-full max-w-screen-2xl px-4 sm:px-6 md:px-10 lg:px-12 xl:px-14">
                <div className="mt-5 flex items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
                  <Link
                    href="/anime"
                    className="inline-flex items-center gap-2 text-sm text-white/40 transition-colors hover:text-white"
                  >
                    <ArrowLeft className="h-4 w-4" /> Back to Anime
                  </Link>
                  <span className="hidden items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/25 sm:flex">
                    <span className="h-px w-8 bg-white/15" />
                    Stream in HD
                  </span>
                </div>

                {progress.episodeNotice && (
                  <div className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm font-semibold text-amber-200">
                    {progress.episodeNotice}
                  </div>
                )}

                <AnimeEpisodesSection
                  id={id}
                  anime={anime}
                  seasons={seasons}
                  franchiseNodes={franchiseNodes}
                  currentSeason={currentSeason}
                  currentSeasonInfo={currentSeasonInfo}
                  currentSeasonId={currentSeasonId}
                  currentSeasonNumber={currentSeasonNumber}
                  displayTitle={displayTitle}
                  displayPoster={displayPoster}
                  coverPalette={coverPalette}
                  dedupedCurrentEps={dedupedCurrentEps}
                  episodesLoading={episodesLoading}
                  seasonTotalEpisodes={seasonTotalEpisodes}
                  rangeLoading={rangeLoading}
                  loadedRangesRef={loadedRangesRef}
                  loadEpisodeBatch={loadEpisodeBatch}
                  isMovieFormat={isMovieFormat}
                  isSingleItem={isSingleItem}
                  isUpcoming={isUpcoming}
                  isUnavailable={isUnavailable}
                  siteSettings={progress.siteSettings}
                  updateSiteSettings={progress.updateSiteSettings}
                  isInlinePlayer={progress.isInlinePlayer}
                  playingSeason={progress.playingSeason}
                  playingEpisode={progress.playingEpisode}
                  hasActiveProgress={progress.hasActiveProgress}
                  selectedEp={progress.selectedEp}
                  isPlaying={progress.isPlaying}
                  isTheaterMode={progress.isTheaterMode}
                  onToggleTheater={progress.handleToggleTheater}
                  playerRef={progress.playerRef}
                  isEpisodeMarkedWatched={progress.isEpisodeMarkedWatched}
                  hasWatchedAny={progress.hasWatchedAny}
                  toggleEpisodeWatched={progress.toggleEpisodeWatched}
                  markSeasonWatched={progress.markSeasonWatched}
                  onWatchEpisode={progress.handleWatchEpisode}
                  onResetWatched={progress.handleResetWatched}
                  onSelectSeason={handleSeasonClick}
                />

                {/* Recommendations */}
                {recommendations.length > 0 && (
                  <>
                    <div className="mt-16 mb-6 px-5 md:px-0">
                      <h2 className="text-lg md:text-2xl font-black text-white tracking-tight flex items-center gap-3">
                        <div
                          className="w-1.5 h-6 rounded-full"
                          style={{
                            backgroundImage: `linear-gradient(to bottom, ${coverPalette.accent2}, ${coverPalette.accent})`,
                          }}
                        />
                        You May Like
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8 4xl:grid-cols-10 gap-x-4 gap-y-6 px-5 md:px-0 pt-3 -mt-3">
                      {recommendations.slice(0, 20).map((item: any, i: number) => {
                        const cls =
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
                          <div key={item.id} className={cls}>
                            <AnimeCard item={item} index={i} />
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                {recsLoading && !recommendations.length && (
                  <>
                    <div className="mt-16 mb-6 px-5 md:px-0">
                      <h2 className="text-lg md:text-2xl font-black text-white tracking-tight flex items-center gap-3">
                        <div
                          className="w-1.5 h-6 rounded-full"
                          style={{
                            backgroundImage: `linear-gradient(to bottom, ${coverPalette.accent2}, ${coverPalette.accent})`,
                          }}
                        />
                        You May Like
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8 4xl:grid-cols-10 gap-x-4 gap-y-6 px-5 md:px-0 pt-3 -mt-3">
                      {Array.from({ length: 20 }).map((_, i) => {
                        const cls =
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
                          <div
                            key={i}
                            className={cn(
                              "aspect-[2/3] w-full shrink-0 rounded-2xl shimmer",
                              cls
                            )}
                            style={{ animationDelay: `${i * 80}ms` }}
                          />
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </main>
      </AnimeContentErrorBoundary>
    </div>
  );
}
