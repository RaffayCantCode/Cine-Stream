"use client";

import React, { useEffect, useState, useMemo } from "react";
import { WatchlistButton } from "@/components/WatchlistButton";
import { cn } from "@/lib/utils";
import { withAlpha, readableTextOn, type CoverPalette } from "@/lib/cover-palette";
import {
  formatAnimeStatus,
  formatAiredRange,
  formatSeasonLabel,
  getSafeAnimeTitle,
  type AnimeDetail,
  type Episode,
} from "@/lib/anime-client-meta";
import {
  Star,
  Play,
  Film,
  CalendarDays,
  ListVideo,
  Radio,
  Clock,
  Tv,
  X,
  Building2,
  Sparkles,
  ChevronDown,
} from "lucide-react";

function MetaStat({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5 transition-colors hover:border-white/[0.14] hover:bg-white/[0.055] md:flex-row md:items-center md:justify-between md:gap-3">
      <span className="flex shrink-0 items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/35">
        <Icon className="h-3 w-3 text-[color:var(--anime-accent)]" />
        {label}
      </span>
      <span className="min-w-0 text-[13px] font-black text-white md:text-right">{value}</span>
    </div>
  );
}

function TrailerButton({ trailerId, onClick }: { trailerId?: string | null; onClick: () => void }) {
  if (!trailerId) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-5 py-3.5 text-sm font-bold text-white shadow-lg backdrop-blur-md transition-all hover:bg-white/20 active:scale-95 sm:px-6 sm:py-4 cursor-pointer"
    >
      <Film className="h-4 w-4 shrink-0 text-[color:var(--anime-accent)]" />
      <span>Trailer</span>
    </button>
  );
}

export interface AnimeHeroProps {
  id: string;
  anime: AnimeDetail;
  coverPalette: CoverPalette;
  effectiveLogo: string | null;
  displayTitle: string;
  displayPoster: string;
  displayYear: number | null;
  displayFormat: string;
  displayStatus: string;
  animeDescription: string;
  episodeCount: number;
  isMovieFormat: boolean;
  isUpcoming: boolean;
  isUnavailable: boolean;
  episodesLoading: boolean;
  dedupedCurrentEps: Episode[];
  hasActiveProgress: boolean;
  playingSeason: number;
  playingEpisode: number;
  currentSeasonNumber: number;
  selectedEp: Episode | null;
  onWatchEpisode: (ep: Episode) => void;
}

export function AnimeHero({
  id,
  anime,
  coverPalette,
  effectiveLogo,
  displayTitle,
  displayPoster,
  displayYear,
  displayFormat,
  displayStatus,
  animeDescription,
  episodeCount,
  isMovieFormat,
  isUpcoming,
  isUnavailable,
  episodesLoading,
  dedupedCurrentEps,
  hasActiveProgress,
  playingSeason,
  playingEpisode,
  currentSeasonNumber,
  selectedEp,
  onWatchEpisode,
}: AnimeHeroProps) {
  const [logoImgError, setLogoImgError] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [trailerOpen, setTrailerOpen] = useState(false);

  useEffect(() => {
    setLogoImgError(false);
  }, [effectiveLogo, id]);

  useEffect(() => {
    setDescExpanded(false);
  }, [animeDescription, id]);

  useEffect(() => {
    setTrailerOpen(false);
  }, [id]);

  useEffect(() => {
    if (!trailerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTrailerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [trailerOpen]);

  const watchButtonStyle = useMemo(
    () =>
      ({
        backgroundImage: `linear-gradient(135deg, ${coverPalette.accent} 0%, ${coverPalette.accent2} 100%)`,
        color: readableTextOn(coverPalette.accentRgb),
      }) as React.CSSProperties,
    [coverPalette]
  );

  const animeScore = useMemo(() => {
    const r = parseFloat(String(anime?.rating || anime?.score || "0"));
    return !Number.isNaN(r) && r > 0 ? (r > 10 ? r / 10 : r) : 0;
  }, [anime?.rating, anime?.score]);

  const isLongDescription = animeDescription.length > 200;
  const airedRange = formatAiredRange(anime?.startDate, anime?.endDate);
  const studioName = (Array.isArray(anime?.studios) ? anime.studios : []).filter(Boolean)[0] || null;
  const seasonLabel = formatSeasonLabel(anime?.season, anime?.seasonYear);
  const statusMeta = formatAnimeStatus(displayStatus);
  const statusLabel =
    statusMeta.style === "airing"
      ? "Ongoing"
      : statusMeta.style === "upcoming"
      ? "Upcoming"
      : "Completed";
  const statusDotClass =
    statusMeta.style === "airing"
      ? "bg-emerald-400 animate-pulse"
      : statusMeta.style === "upcoming"
      ? "bg-sky-400"
      : "bg-white/50";

  const watchlistMediaId = parseInt(String(anime.id).replace(/\D/g, ""), 10) || 0;
  const safeBaseTitle = getSafeAnimeTitle(anime.name);
  const cleanLogo =
    typeof effectiveLogo === "string" &&
    effectiveLogo.trim() !== "" &&
    effectiveLogo !== "__NONE__" &&
    effectiveLogo !== "null"
      ? effectiveLogo.trim()
      : null;
  const showLogo = Boolean(cleanLogo && !logoImgError);

  return (
    <>
      <section className="relative isolate overflow-hidden">
        {/* Ambient Cover Palette Glow Backdrop */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            maskImage: "linear-gradient(to bottom, black 0%, black 62%, transparent 100%)",
            WebkitMaskImage: "linear-gradient(to bottom, black 0%, black 62%, transparent 100%)",
          }}
        >
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `radial-gradient(ellipse at 12% -10%, ${withAlpha(
                coverPalette.accentRgb,
                0.34
              )}, transparent 58%), radial-gradient(ellipse at 88% 8%, ${withAlpha(
                coverPalette.accent2Rgb,
                0.22
              )}, transparent 55%)`,
            }}
          />
          <div
            className="absolute -left-24 top-4 h-72 w-72 rounded-full blur-[110px]"
            style={{ backgroundColor: withAlpha(coverPalette.accentRgb, 0.28) }}
          />
          <div
            className="absolute right-0 top-0 h-80 w-80 rounded-full blur-[120px]"
            style={{ backgroundColor: withAlpha(coverPalette.accent2Rgb, 0.2) }}
          />
          <div
            className="absolute inset-0 opacity-[0.05]"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.45) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.45) 1px, transparent 1px)",
              backgroundSize: "72px 72px",
              maskImage: "linear-gradient(to bottom, black, transparent 78%)",
              WebkitMaskImage: "linear-gradient(to bottom, black, transparent 78%)",
            }}
          />
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
        </div>

        {/* Vertical Japanese Title Watermark */}
        {anime.jname && (
          <div
            aria-hidden
            className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 select-none [writing-mode:vertical-rl] text-5xl font-black tracking-[0.4em] text-white/[0.035] xl:block"
          >
            {anime.jname}
          </div>
        )}

        <div className="relative mx-auto w-full max-w-screen-2xl px-4 pb-7 pt-[calc(4.5rem+env(safe-area-inset-top))] sm:px-6 sm:pt-20 md:px-10 md:pt-24 lg:px-12 xl:px-14 xl:pt-32">
          <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] md:items-start md:gap-x-6 md:gap-y-4 lg:grid-cols-[minmax(0,270px)_minmax(0,1fr)] lg:gap-x-8 xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,300px)] xl:gap-x-8 2xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)_minmax(0,320px)]">
            {/* Poster */}
            <div className="relative order-1 shrink-0 self-start md:col-start-1 md:row-start-1 md:w-full">
              <div
                className="absolute -inset-3 rounded-[2rem] blur-xl"
                style={{
                  backgroundImage: `linear-gradient(135deg, ${withAlpha(
                    coverPalette.accentRgb,
                    0.42
                  )} 0%, ${withAlpha(coverPalette.accent2Rgb, 0.26)} 55%, transparent 100%)`,
                }}
              />
              <div className="relative w-40 overflow-hidden rounded-[1.6rem] border border-white/[0.12] bg-white/[0.03] shadow-[0_28px_80px_-14px_rgba(0,0,0,0.95)] ring-1 ring-inset ring-white/[0.06] sm:w-52 md:w-full">
                <div className="aspect-[2/3]">
                  {displayPoster ? (
                    <img
                      src={displayPoster}
                      alt={displayTitle}
                      className="h-full w-full object-cover"
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                    />
                  ) : (
                    <div className="h-full w-full bg-white/[0.05] animate-pulse" />
                  )}
                </div>
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
              </div>
              {animeScore > 0 && (
                <div className="absolute -bottom-2.5 -right-2 flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-[#0b0d12]/95 px-2.5 py-1.5 shadow-xl backdrop-blur-md sm:-right-3">
                  <Star className="h-3.5 w-3.5 fill-current text-amber-300" />
                  <span className="text-[13px] font-black text-white">{animeScore.toFixed(1)}</span>
                  <span className="text-[10px] font-bold text-white/35">/10</span>
                </div>
              )}
            </div>

            {/* Title, metadata pills, synopsis & CTAs */}
            <div className="order-2 min-w-0 space-y-2.5 sm:space-y-3.5 md:col-start-2 md:row-span-2 md:row-start-1 md:self-start md:pt-1 xl:row-span-1">
              <div>
                <h1 className="sr-only">{displayTitle}</h1>
                {showLogo && cleanLogo ? (
                  <div className="mb-2 max-w-[260px] sm:max-w-[320px] md:max-w-[390px] lg:max-w-[430px]">
                    <img
                      src={cleanLogo}
                      alt={displayTitle}
                      onError={() => setLogoImgError(true)}
                      onLoad={(e) => {
                        if (e.currentTarget.naturalWidth === 0) setLogoImgError(true);
                      }}
                      className="max-h-14 w-auto object-contain object-left drop-shadow-[0_6px_30px_rgba(0,0,0,0.95)] sm:max-h-16 md:max-h-20 lg:max-h-24"
                    />
                    {displayTitle &&
                    safeBaseTitle &&
                    displayTitle.toLowerCase() !== safeBaseTitle.toLowerCase() ? (
                      <div className="mt-2 text-sm font-black tracking-wide text-white/90">
                        {displayTitle}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <h1 className="select-text break-words text-3xl font-black leading-[1.02] tracking-tight text-white sm:text-4xl lg:text-5xl xl:text-[3.5rem]">
                    {displayTitle}
                  </h1>
                )}
                {anime.jname && (
                  <p className="mt-1 select-text text-xs font-semibold italic text-[#9db2d8] sm:text-sm">
                    {anime.jname}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.16em]"
                  style={{
                    borderColor: "var(--anime-accent-40)",
                    backgroundColor: "var(--anime-accent-15)",
                    color: "var(--anime-accent)",
                  }}
                >
                  <Tv className="h-3 w-3" />
                  {displayFormat}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.16em]",
                    statusMeta.style === "airing"
                      ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                      : statusMeta.style === "upcoming"
                      ? "border-sky-400/25 bg-sky-400/10 text-sky-300"
                      : "border-white/10 bg-white/[0.04] text-white/55"
                  )}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", statusDotClass)} />
                  {statusLabel}
                </span>
                {Array.isArray(anime.customTags) &&
                  anime.customTags.slice(0, 3).map((tag, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-purple-400/40 bg-purple-600/30 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-purple-200"
                    >
                      {tag}
                    </span>
                  ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(Array.isArray(anime.genres) ? anime.genres : []).slice(0, 6).map((g: any, i: number) => {
                  const label = typeof g === "string" ? g : g?.name || "";
                  if (!label) return null;
                  return (
                    <span
                      key={typeof g === "string" ? g : g?.id || i}
                      className="rounded-full border px-2.5 py-1 text-[10px] font-bold"
                      style={{
                        borderColor: "var(--anime-accent-2-40)",
                        backgroundColor: "var(--anime-accent-2-12)",
                        color: coverPalette.accent2,
                      }}
                    >
                      {label}
                    </span>
                  );
                })}
              </div>

              {animeDescription && (
                <div>
                  <p
                    className={cn(
                      "max-w-2xl select-text text-xs leading-relaxed text-white/60 sm:text-sm md:text-[15px]",
                      isLongDescription && !descExpanded && "line-clamp-2 sm:line-clamp-3"
                    )}
                  >
                    {animeDescription}
                  </p>
                  {isLongDescription && (
                    <button
                      type="button"
                      onClick={() => setDescExpanded((v) => !v)}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[color:var(--anime-accent)] transition-all hover:brightness-125 sm:text-sm cursor-pointer"
                    >
                      {descExpanded ? "Read less" : "Read more"}
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 transition-transform sm:h-4 sm:w-4",
                          descExpanded && "rotate-180"
                        )}
                      />
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {isUpcoming ? (
                  <>
                    <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-300 sm:px-4 sm:py-3 sm:text-sm">
                      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-400" />
                      <span>This entry is upcoming. Please check back later.</span>
                    </div>
                    <WatchlistButton
                      mediaId={watchlistMediaId}
                      mediaType="anime"
                      title={displayTitle || safeBaseTitle}
                      posterPath={anime.poster || null}
                    />
                    <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                  </>
                ) : isUnavailable ? (
                  <>
                    <div className="flex items-center gap-2.5 rounded-xl border border-zinc-700/60 bg-zinc-800/80 px-3.5 py-2.5 text-xs font-semibold text-zinc-300 sm:px-4 sm:py-3 sm:text-sm">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-400" />
                      <span>This title is currently unavailable on this site. Please check back later.</span>
                    </div>
                    <WatchlistButton
                      mediaId={watchlistMediaId}
                      mediaType="anime"
                      title={displayTitle || safeBaseTitle}
                      posterPath={anime.poster || null}
                    />
                    <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                  </>
                ) : dedupedCurrentEps.length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const activeEp =
                          (hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber)
                            ? dedupedCurrentEps.find(
                                (e) => Number(e.episodeNum) === Number(playingEpisode)
                              )
                            : null) || selectedEp;
                        const target =
                          activeEp ||
                          dedupedCurrentEps.find((ep) => ep.isReleased !== false) ||
                          dedupedCurrentEps[0];
                        if (target) onWatchEpisode(target);
                      }}
                      style={watchButtonStyle}
                      className="group flex items-center gap-2 rounded-xl px-6 py-3.5 text-xs font-bold shadow-xl shadow-black/30 transition-all duration-200 hover:brightness-110 active:scale-95 sm:px-8 sm:py-4 sm:text-sm cursor-pointer"
                    >
                      <Play className="h-4 w-4 fill-current transition-transform group-hover:scale-110 sm:h-5 sm:w-5" />
                      {isMovieFormat
                        ? `Watch ${
                            dedupedCurrentEps.length > 1
                              ? `Movie ${dedupedCurrentEps[0]?.episodeNum || 1}`
                              : "Movie"
                          }`
                        : hasActiveProgress && playingEpisode
                        ? `Watch Ep ${playingEpisode}`
                        : `Watch Ep ${selectedEp?.episodeNum || dedupedCurrentEps[0]?.episodeNum || 1}`}
                    </button>
                    <WatchlistButton
                      mediaId={watchlistMediaId}
                      mediaType="anime"
                      title={displayTitle || safeBaseTitle}
                      posterPath={anime.poster || null}
                    />
                    <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                  </>
                ) : episodesLoading ? (
                  <>
                    <div className="h-12 w-36 animate-pulse rounded-xl bg-white/10" />
                    <WatchlistButton
                      mediaId={watchlistMediaId}
                      mediaType="anime"
                      title={displayTitle || safeBaseTitle}
                      posterPath={anime.poster || null}
                    />
                    <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled
                      className="flex cursor-not-allowed items-center gap-2 rounded-xl bg-white/10 px-6 py-3.5 text-xs font-bold text-white/30 sm:px-8 sm:py-4 sm:text-sm"
                    >
                      No Episodes Available
                    </button>
                    <WatchlistButton
                      mediaId={watchlistMediaId}
                      mediaType="anime"
                      title={displayTitle || safeBaseTitle}
                      posterPath={anime.poster || null}
                    />
                    <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                  </>
                )}
              </div>
            </div>

            {/* Vertical Series Info Specs Rail */}
            <aside className="relative order-3 flex w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025] p-3 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl md:col-start-1 md:row-start-2 xl:col-start-3 xl:row-start-1 xl:self-start">
              <div
                className="absolute inset-x-6 top-0 h-px"
                style={{
                  backgroundImage: `linear-gradient(to right, transparent, ${withAlpha(
                    coverPalette.accentRgb,
                    0.75
                  )}, transparent)`,
                }}
              />
              <div className="flex items-center justify-between gap-3 pb-2.5">
                <div className="flex items-center gap-2">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: coverPalette.accent,
                      boxShadow: `0 0 10px ${withAlpha(coverPalette.accentRgb, 0.9)}`,
                    }}
                  />
                  <span className="text-[10px] font-black uppercase tracking-[0.24em] text-white/40">
                    Series info
                  </span>
                </div>
                <span
                  className="rounded-md border px-1.5 py-0.5 text-[9px] font-black tracking-wider"
                  style={{
                    borderColor: "var(--anime-accent-25)",
                    backgroundColor: "var(--anime-accent-08)",
                    color: "var(--anime-accent)",
                  }}
                >
                  {displayYear || displayFormat || "ANIME"}
                </span>
              </div>
              <p
                className="break-words whitespace-normal pb-2.5 text-sm font-bold leading-snug text-white/90"
                title={displayTitle || safeBaseTitle}
              >
                {displayTitle || safeBaseTitle}
              </p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-1">
                <MetaStat icon={Tv} label="Format" value={isMovieFormat ? "Movie" : displayFormat} />
                <MetaStat
                  icon={ListVideo}
                  label="Episodes"
                  value={isMovieFormat ? "1" : `${episodeCount}`}
                />
                {anime?.duration ? (
                  <MetaStat icon={Clock} label="Duration" value={`${anime.duration} min`} />
                ) : null}
                {airedRange ? (
                  <MetaStat icon={CalendarDays} label="Aired" value={airedRange} />
                ) : null}
                {animeScore > 0 ? (
                  <MetaStat icon={Star} label="Score" value={animeScore.toFixed(1)} />
                ) : null}
                {studioName ? (
                  <MetaStat
                    icon={Building2}
                    label="Studio"
                    value={
                      <span className="block truncate" title={studioName}>
                        {studioName}
                      </span>
                    }
                  />
                ) : null}
                {seasonLabel ? (
                  <MetaStat icon={Sparkles} label="Season" value={seasonLabel} />
                ) : null}
                <MetaStat
                  icon={Radio}
                  label="Status"
                  value={
                    <span className="inline-flex items-center gap-1.5">
                      <span className={cn("h-1.5 w-1.5 rounded-full", statusDotClass)} />
                      {statusLabel}
                    </span>
                  }
                />
              </div>
            </aside>
          </div>
        </div>
      </section>

      {/* Trailer Modal */}
      {trailerOpen && anime?.trailerId && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-3 backdrop-blur-md sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`${displayTitle} trailer`}
          onClick={() => setTrailerOpen(false)}
        >
          <div
            className="relative aspect-video w-full max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setTrailerOpen(false)}
              className="absolute right-3 top-3 z-10 rounded-full border border-white/20 bg-black/80 p-2 text-white transition-colors hover:bg-red-600 cursor-pointer"
              aria-label="Close trailer"
            >
              <X className="h-5 w-5" />
            </button>
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${anime.trailerId}?autoplay=1&mute=0&controls=1&rel=0&playsinline=1`}
              className="h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              title={`${displayTitle} Trailer`}
            />
          </div>
        </div>
      )}
    </>
  );
}
