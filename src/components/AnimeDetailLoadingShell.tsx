"use client";

import React, { useEffect, useState, useMemo } from "react";
import { useParams } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { declarePageReady } from "@/lib/pageLoad";
import { useTheme } from "@/context/ThemeContext";
import { getAnimePreview } from "@/lib/anime-cache";
import {
  buildPaletteFromColor,
  buildPaletteFromSeed,
  getCachedCoverPalette,
  readableTextOn,
  withAlpha,
  type CoverPalette,
} from "@/lib/cover-palette";
import { Star, Tv } from "lucide-react";

/**
 * Instant Frame-1 shell for `/anime/[id]`.
 *
 * Mirrors `MediaDetailLoadingShell`: commits immediately on navigation, reads
 * `getAnimePreview(id)` + `getCachedCoverPalette(id)`, paints the exact Anime
 * hero layout (palette glow, poster, title, genres, rating, Series Info rail,
 * and skeleton episode cards), and calls `declarePageReady()` so the full-screen
 * navigation loader dismisses right away.
 */
export function AnimeDetailLoadingShell() {
  const params = useParams();
  const id = String(params?.id ?? "");
  const { theme } = useTheme();

  const [preview, setPreview] = useState<any | null>(() =>
    typeof window !== "undefined" && id ? getAnimePreview(id) : null
  );
  const [palette, setPalette] = useState<CoverPalette>(() => {
    if (typeof window !== "undefined" && id) {
      const cached = getCachedCoverPalette(id);
      if (cached) return cached;
      const p = getAnimePreview(id);
      const fromColor = buildPaletteFromColor(p?.coverColor);
      if (fromColor) return fromColor;
      return buildPaletteFromSeed(`${id}|${p?.name || ""}`);
    }
    return buildPaletteFromSeed(id || "anime");
  });

  useEffect(() => {
    if (!id) return;
    const p = getAnimePreview(id);
    setPreview(p);
    const resolved =
      getCachedCoverPalette(id) ||
      buildPaletteFromColor(p?.coverColor) ||
      buildPaletteFromSeed(`${id}|${p?.name || ""}`);
    setPalette(resolved);
    // Dismiss the full-screen navigation loader immediately on Frame 1.
    declarePageReady();
  }, [id]);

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

  const accentVars = useMemo(
    () =>
      ({
        "--anime-accent": palette.accent,
        "--anime-accent-2": palette.accent2,
        "--anime-accent-contrast": readableTextOn(palette.accentRgb),
        "--anime-accent-08": withAlpha(palette.accentRgb, 0.08),
        "--anime-accent-15": withAlpha(palette.accentRgb, 0.15),
        "--anime-accent-25": withAlpha(palette.accentRgb, 0.25),
        "--anime-accent-40": withAlpha(palette.accentRgb, 0.4),
        "--anime-accent-2-12": withAlpha(palette.accent2Rgb, 0.12),
        "--anime-accent-2-25": withAlpha(palette.accent2Rgb, 0.25),
        "--anime-accent-2-40": withAlpha(palette.accent2Rgb, 0.4),
      }) as React.CSSProperties,
    [palette]
  );

  const score = useMemo(() => {
    const r = parseFloat(String(preview?.rating || "0"));
    return !Number.isNaN(r) && r > 0 ? (r > 10 ? r / 10 : r) : 0;
  }, [preview?.rating]);

  const genres: string[] = Array.isArray(preview?.genres)
    ? preview.genres
        .map((g: any) => (typeof g === "string" ? g : g?.name || ""))
        .filter(Boolean)
        .slice(0, 6)
    : [];

  return (
    <div
      style={accentVars}
      className={`relative min-h-screen ${pageBgClass} text-foreground pb-20 overflow-x-clip transition-colors duration-500`}
    >
      <Sidebar />

      <main className="relative z-10 w-full pt-0 bleed-header select-none">
        {/* Hero section — exact grid match to AnimeHero so transition has zero layout shift */}
        <section className="relative isolate overflow-hidden">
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
                  palette.accentRgb,
                  0.34
                )}, transparent 58%), radial-gradient(ellipse at 88% 8%, ${withAlpha(
                  palette.accent2Rgb,
                  0.22
                )}, transparent 55%)`,
              }}
            />
            <div
              className="absolute -left-24 top-4 h-72 w-72 rounded-full blur-[110px]"
              style={{ backgroundColor: withAlpha(palette.accentRgb, 0.28) }}
            />
            <div
              className="absolute right-0 top-0 h-80 w-80 rounded-full blur-[120px]"
              style={{ backgroundColor: withAlpha(palette.accent2Rgb, 0.2) }}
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

          <div className="relative mx-auto w-full max-w-screen-2xl px-4 pb-7 pt-[calc(4.5rem+env(safe-area-inset-top))] sm:px-6 sm:pt-20 md:px-10 md:pt-24 lg:px-12 xl:px-14 xl:pt-32">
            <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] md:items-start md:gap-x-6 md:gap-y-4 lg:grid-cols-[minmax(0,270px)_minmax(0,1fr)] lg:gap-x-8 xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,300px)] xl:gap-x-8 2xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)_minmax(0,320px)]">
              {/* Poster */}
              <div className="relative order-1 shrink-0 self-start md:col-start-1 md:row-start-1 md:w-full">
                <div
                  className="absolute -inset-3 rounded-[2rem] blur-xl"
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${withAlpha(
                      palette.accentRgb,
                      0.42
                    )} 0%, ${withAlpha(palette.accent2Rgb, 0.26)} 55%, transparent 100%)`,
                  }}
                />
                <div className="relative w-40 overflow-hidden rounded-[1.6rem] border border-white/[0.12] bg-white/[0.03] shadow-[0_28px_80px_-14px_rgba(0,0,0,0.95)] ring-1 ring-inset ring-white/[0.06] sm:w-52 md:w-full">
                  <div className="aspect-[2/3]">
                    {preview?.poster ? (
                      <img
                        src={preview.poster}
                        alt={preview.name || ""}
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
                {score > 0 && (
                  <div className="absolute -bottom-2.5 -right-2 flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-[#0b0d12]/95 px-2.5 py-1.5 shadow-xl backdrop-blur-md sm:-right-3">
                    <Star className="h-3.5 w-3.5 fill-current text-amber-300" />
                    <span className="text-[13px] font-black text-white">{score.toFixed(1)}</span>
                    <span className="text-[10px] font-bold text-white/35">/10</span>
                  </div>
                )}
              </div>

              {/* Title & details */}
              <div className="order-2 min-w-0 space-y-2.5 sm:space-y-3.5 md:col-start-2 md:row-span-2 md:row-start-1 md:self-start md:pt-1 xl:row-span-1">
                <div>
                  {preview?.name ? (
                    <h1 className="break-words text-3xl font-black leading-[1.02] tracking-tight text-white sm:text-4xl lg:text-5xl xl:text-[3.5rem]">
                      {preview.name}
                    </h1>
                  ) : (
                    <div className="h-12 w-3/4 max-w-lg rounded-xl bg-white/10 animate-pulse" />
                  )}
                  {preview?.jname && (
                    <p className="mt-1 text-xs font-semibold italic text-[#9db2d8] sm:text-sm">
                      {preview.jname}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {preview?.format || preview?.type ? (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.16em]"
                      style={{
                        borderColor: "var(--anime-accent-40)",
                        backgroundColor: "var(--anime-accent-15)",
                        color: "var(--anime-accent)",
                      }}
                    >
                      <Tv className="h-3 w-3" />
                      {preview.format || preview.type}
                    </span>
                  ) : (
                    <div className="h-6 w-16 rounded-lg bg-white/10 animate-pulse" />
                  )}
                  <div className="h-6 w-24 rounded-lg bg-white/[0.06] animate-pulse" />
                </div>

                {genres.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {genres.map((g) => (
                      <span
                        key={g}
                        className="rounded-full border px-2.5 py-1 text-[10px] font-bold"
                        style={{
                          borderColor: "var(--anime-accent-2-40)",
                          backgroundColor: "var(--anime-accent-2-12)",
                          color: palette.accent2,
                        }}
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="h-6 w-16 rounded-full bg-white/[0.06] animate-pulse" />
                    ))}
                  </div>
                )}

                {preview?.description ? (
                  <p className="max-w-2xl text-xs leading-relaxed text-white/60 sm:text-sm md:text-[15px] line-clamp-3">
                    {preview.description}
                  </p>
                ) : (
                  <div className="space-y-2 max-w-2xl">
                    <div className="h-4 w-full rounded bg-white/[0.07] animate-pulse" />
                    <div className="h-4 w-11/12 rounded bg-white/[0.07] animate-pulse" />
                    <div className="h-4 w-2/3 rounded bg-white/[0.07] animate-pulse" />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <div className="h-12 w-36 rounded-xl bg-white/10 animate-pulse" />
                  <div className="h-12 w-40 rounded-xl bg-white/[0.07] animate-pulse" />
                </div>
              </div>

              {/* Series info rail skeleton */}
              <aside className="relative order-3 flex w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025] p-3 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl md:col-start-1 md:row-start-2 xl:col-start-3 xl:row-start-1 xl:self-start">
                <div
                  className="absolute inset-x-6 top-0 h-px"
                  style={{
                    backgroundImage: `linear-gradient(to right, transparent, ${withAlpha(
                      palette.accentRgb,
                      0.75
                    )}, transparent)`,
                  }}
                />
                <div className="flex items-center justify-between gap-3 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: palette.accent }}
                    />
                    <span className="text-[10px] font-black uppercase tracking-[0.24em] text-white/40">
                      Series info
                    </span>
                  </div>
                  <div className="h-4 w-10 rounded bg-white/10 animate-pulse" />
                </div>
                <div className="space-y-1.5">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="h-8 w-full rounded-lg bg-white/[0.04] animate-pulse" />
                  ))}
                </div>
              </aside>
            </div>
          </div>
        </section>

        {/* Skeleton Episodes Section */}
        <div className="mx-auto w-full max-w-screen-2xl px-4 sm:px-6 md:px-10 lg:px-12 xl:px-14 mt-10 space-y-6">
          <div className="flex items-center gap-3 border-b border-white/[0.06] pb-4">
            <div
              className="w-1.5 h-6 rounded-full"
              style={{
                backgroundImage: `linear-gradient(to bottom, ${palette.accent2}, ${palette.accent})`,
              }}
            />
            <div className="h-7 w-28 rounded-lg bg-white/10 animate-pulse" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-3.5 md:gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="aspect-video w-full rounded-xl bg-white/[0.05] animate-pulse" />
                <div className="h-3.5 w-3/4 rounded bg-white/[0.05] animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
