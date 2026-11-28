"use client";

import { useEffect, useState, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Sidebar } from "@/components/Sidebar";
import { MangaItem, MangaChapter } from "@/lib/manga-fetch";
import { resolveMangaKind } from "@/lib/manga-theme";
import {
  buildPaletteFromSeed,
  extractCoverPalette,
  getCachedCoverPalette,
  proxiedImageUrl,
  readableTextOn,
  setCachedCoverPalette,
  withAlpha,
  type CoverPalette,
} from "@/lib/cover-palette";
import { 
  getLocalMangaProgress, 
  fetchServerMangaProgress, 
  saveServerMangaProgress,
  MangaReadingProgress,
  isChapterRead,
  toggleChapterReadStatus
} from "@/lib/manga-history";
import { useWatchlist } from "@/context/WatchlistContext";
import { fetchJson } from "@/lib/utils";
import { useTheme } from "@/context/ThemeContext";
import { 
  BookOpen, 
  ArrowLeft, 
  ArrowUpDown, 
  Search, 
  Play, 
  Loader2, 
  Users, 
  ChevronDown, 
  ChevronUp,
  Bookmark,
  CheckCircle2,
  Check
} from "lucide-react";
import { format } from "date-fns";
import { usePageContentReady } from "@/lib/pageLoad";
import { AmbientBackdropGlow } from "@/components/AmbientBackdropGlow";

export interface MangaDetailsClientProps {
  id: string;
  initialManga?: MangaItem | null;
  initialChapters?: MangaChapter[];
}

export default function MangaDetailsClient({
  id,
  initialManga = null,
  initialChapters = [],
}: MangaDetailsClientProps) {
  const { data: session, status: authStatus } = useSession();
  const isAuthed = authStatus === "authenticated" && !!session?.user?.id;

  const [manga, setManga] = useState<MangaItem | null>(initialManga);
  const [isDetailsLoading, setIsDetailsLoading] = useState(!initialManga);

  const [chapters, setChapters] = useState<MangaChapter[]>(initialChapters);
  const [isChaptersLoading, setIsChaptersLoading] = useState(initialChapters.length === 0);

  const [error, setError] = useState<string | null>(null);

  // Default order: Latest to Oldest (Descending)
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [chapterSearch, setChapterSearch] = useState("");
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const descRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState<MangaReadingProgress | null>(() =>
    typeof window !== "undefined" ? getLocalMangaProgress(id) : null
  );
  const [readTick, setReadTick] = useState(0);

  const [sessionCover, setSessionCover] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const saved = sessionStorage.getItem(`cs_manga_cover_${id}`);
      return saved && !saved.includes("icon-512.png") ? saved : null;
    } catch {
      return null;
    }
  });
  const [sessionType, setSessionType] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return sessionStorage.getItem(`cs_manga_type_${id}`) || null;
    } catch {
      return null;
    }
  });
  const [fallbackCoverOverride, setFallbackCoverOverride] = useState<string | null>(null);
  const coverFailoverTierRef = useRef<number>(0);

  useEffect(() => {
    coverFailoverTierRef.current = 0;
    setFallbackCoverOverride(null);
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(`cs_manga_cover_${id}`);
        if (saved && !saved.includes("icon-512.png")) {
          setSessionCover(saved);
        }
        const savedType = sessionStorage.getItem(`cs_manga_type_${id}`);
        if (savedType) {
          setSessionType(savedType);
        }
      } catch {}
    }
  }, [id]);

  const effectiveType = useMemo(() => {
    return resolveMangaKind({
      type: manga?.type || initialManga?.type || sessionType,
      tags: manga?.tags,
      title: manga?.title || initialManga?.title,
      id,
    });
  }, [manga?.type, manga?.tags, manga?.title, initialManga?.type, initialManga?.title, id, sessionType]);

  const effectiveCover = useMemo(() => {
    if (fallbackCoverOverride) return fallbackCoverOverride;
    if (manga?.coverImage && !manga.coverImage.includes("icon-512.png")) {
      return manga.coverImage;
    }
    if (sessionCover && !sessionCover.includes("icon-512.png")) {
      return sessionCover;
    }
    return manga?.coverImage || "/icon-512.png";
  }, [fallbackCoverOverride, manga?.coverImage, sessionCover]);

  // Dynamic cover-extracted palette (applies to both Manga & Manhwa — no hardcoded violet/monochrome theme)
  const paletteCacheId = `manga-${id}`;
  const [coverPalette, setCoverPalette] = useState<CoverPalette>(() => {
    if (typeof window !== "undefined") {
      const cached = getCachedCoverPalette(paletteCacheId);
      if (cached) return cached;
    }
    return buildPaletteFromSeed(`${id}|${initialManga?.title || ""}`);
  });

  useEffect(() => {
    const cached = getCachedCoverPalette(paletteCacheId);
    if (cached) {
      setCoverPalette(cached);
    } else {
      setCoverPalette(buildPaletteFromSeed(`${id}|${manga?.title || initialManga?.title || ""}`));
    }
  }, [paletteCacheId, id, manga?.title, initialManga?.title]);

  useEffect(() => {
    if (!effectiveCover || effectiveCover.includes("icon-512.png")) return;
    let cancelled = false;
    const sampleUrl = effectiveCover.startsWith("http")
      ? proxiedImageUrl(effectiveCover)
      : effectiveCover;

    extractCoverPalette(sampleUrl)
      .then((extracted) => {
        if (cancelled) return null;
        if (extracted) return extracted;
        return effectiveCover.startsWith("http") ? extractCoverPalette(effectiveCover) : null;
      })
      .then((palette) => {
        if (!cancelled && palette) {
          setCoverPalette(palette);
          setCachedCoverPalette(paletteCacheId, palette);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [effectiveCover, paletteCacheId]);

  const accent = coverPalette.accent;
  const accent2 = coverPalette.accent2;
  const accentRgb = coverPalette.accentRgb;
  const accent2Rgb = coverPalette.accent2Rgb;
  const accentGradient = `linear-gradient(135deg, ${accent} 0%, ${accent2} 100%)`;
  const ctaTextColor = readableTextOn(accentRgb);

  const primaryCtaStyle = useMemo(
    () => ({
      background: accentGradient,
      color: ctaTextColor,
      boxShadow: `0 18px 42px -14px ${withAlpha(accentRgb, 0.72)}`,
    }),
    [accentGradient, ctaTextColor, accentRgb]
  );

  // Smart 3-tier cover failover (direct -> edge image-proxy -> alternate manga source -> placeholder)
  const handleCoverError = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const target = e.currentTarget;
      const rawUrl =
        (manga?.coverImage && !manga.coverImage.includes("icon-512.png") ? manga.coverImage : null) ||
        sessionCover ||
        "";

      // Tier 1: Try sessionCover if different from failing src
      if (coverFailoverTierRef.current < 1 && sessionCover && target.src !== sessionCover && !sessionCover.includes("icon-512.png")) {
        coverFailoverTierRef.current = 1;
        setFallbackCoverOverride(sessionCover);
        return;
      }

      // Tier 2: Retry through same-origin Edge image proxy (bypasses Asura/WeebCentral hotlink blocks)
      if (coverFailoverTierRef.current < 2 && rawUrl.startsWith("https://")) {
        coverFailoverTierRef.current = 2;
        const proxied = `/api/image-proxy?url=${encodeURIComponent(rawUrl)}`;
        setFallbackCoverOverride(proxied);
        return;
      }

      // Tier 3: Ask alternate manga source for a working cover by title
      if (coverFailoverTierRef.current < 3 && manga?.title) {
        coverFailoverTierRef.current = 3;
        const srcParam = manga.source ? `&excludeSource=${encodeURIComponent(manga.source)}` : "";
        fetch(`/api/manga/cover-fallback?title=${encodeURIComponent(manga.title)}${srcParam}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data?.coverUrl && typeof data.coverUrl === "string") {
              try {
                sessionStorage.setItem(`cs_manga_cover_${id}`, data.coverUrl);
              } catch {}
              setFallbackCoverOverride(data.coverUrl);
            } else {
              setFallbackCoverOverride("/icon-512.png");
            }
          })
          .catch(() => {
            setFallbackCoverOverride("/icon-512.png");
          });
        return;
      }

      // Tier 4: Final fallback
      if (!target.src.includes("icon-512.png")) {
        setFallbackCoverOverride("/icon-512.png");
      }
    },
    [id, manga?.coverImage, manga?.title, manga?.source, sessionCover]
  );

  const { isSaved, toggle } = useWatchlist();
  const inWatchlist = manga ? isSaved(manga.id, effectiveType) : false;

  // Check if description text overflows 3 lines
  useEffect(() => {
    const el = descRef.current;
    if (!el) return;
    const checkOverflow = () => {
      if (!isDescExpanded) {
        setCanExpand(el.scrollHeight > el.clientHeight + 4);
      }
    };
    checkOverflow();
    window.addEventListener("resize", checkOverflow);
    return () => window.removeEventListener("resize", checkOverflow);
  }, [manga?.description, isDescExpanded]);

  // Shell signals ready after mount so NavigationLoader hides properly
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);
  usePageContentReady(isMounted);

  const lastProgressFetchRef = useRef<number>(0);

  // Fetch reading progress strictly based on active auth status
  const refreshProgress = useCallback(async (isBackground = false) => {
    if (isBackground && Date.now() - lastProgressFetchRef.current < 60_000) {
      return;
    }

    if (authStatus === "loading") {
      const local = getLocalMangaProgress(id);
      if (local) setProgress(local);
      return;
    }

    if (isAuthed) {
      try {
        lastProgressFetchRef.current = Date.now();
        const serverP = await fetchServerMangaProgress(id);
        if (serverP) {
          setProgress(serverP);
        } else {
          const local = getLocalMangaProgress(id);
          if (local) {
            setProgress(local);
            saveServerMangaProgress(local, true).catch(() => {});
          }
        }
      } catch (err) {
        console.warn("[MangaDetailsClient] Failed to fetch server progress:", err);
      }
    } else {
      setProgress(getLocalMangaProgress(id));
    }
  }, [authStatus, isAuthed, id]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    refreshProgress(false);

    const handleImmediateUpdate = () => {
      refreshProgress(false);
      setReadTick((t) => t + 1);
    };

    const handleBackgroundUpdate = () => {
      refreshProgress(true);
      setReadTick((t) => t + 1);
    };

    window.addEventListener("cinestream:manga-history-updated", handleImmediateUpdate);
    window.addEventListener("cinestream:manga-read-chapters-updated", handleImmediateUpdate);
    window.addEventListener("pageshow", handleBackgroundUpdate);
    window.addEventListener("focus", handleBackgroundUpdate);
    window.addEventListener("visibilitychange", handleBackgroundUpdate);
    window.addEventListener("storage", handleImmediateUpdate);

    let isMountedLocal = true;
    let savedTitleHint = "";
    try {
      savedTitleHint = sessionStorage.getItem(`cs_manga_title_${id}`) || "";
    } catch {}
    const titleQs = savedTitleHint ? `title=${encodeURIComponent(savedTitleHint)}` : "";

    // 1. Fetch metadata/details if not provided (passes title hint for cross-source failover)
    if (!initialManga) {
      setIsDetailsLoading(true);
      fetchJson<{ success: boolean; item: MangaItem }>(
        `/api/manga/details/${id}${titleQs ? `?${titleQs}` : ""}`
      )
        .then((data) => {
          if (!isMountedLocal) return;
          if (data.success && data.item) {
            setManga(data.item);
            if (data.item.title) {
              try {
                sessionStorage.setItem(`cs_manga_title_${id}`, data.item.title);
              } catch {}
            }
          } else {
            setError("Failed to load manga details");
          }
        })
        .catch((err: any) => {
          if (!isMountedLocal) return;
          console.error("Failed to load manga details:", err);
          setError(err.message || "Failed to load manga details");
        })
        .finally(() => {
          if (isMountedLocal) setIsDetailsLoading(false);
        });
    }

    // 2. Fetch chapters if not provided (passes title hint for cross-source failover)
    if (initialChapters.length === 0) {
      setIsChaptersLoading(true);
      fetchJson<{ success: boolean; chapters: MangaChapter[] }>(
        `/api/manga/chapters/${id}?order=asc&limit=500${titleQs ? `&${titleQs}` : ""}`
      )
        .then((data) => {
          if (!isMountedLocal) return;
          if (data.success && data.chapters) {
            setChapters(data.chapters || []);
          }
        })
        .catch((err: any) => {
          if (!isMountedLocal) return;
          console.warn("Failed to load chapters:", err);
        })
        .finally(() => {
          if (isMountedLocal) setIsChaptersLoading(false);
        });
    }

    return () => {
      isMountedLocal = false;
      window.removeEventListener("cinestream:manga-history-updated", handleImmediateUpdate);
      window.removeEventListener("cinestream:manga-read-chapters-updated", handleImmediateUpdate);
      window.removeEventListener("pageshow", handleBackgroundUpdate);
      window.removeEventListener("focus", handleBackgroundUpdate);
      window.removeEventListener("visibilitychange", handleBackgroundUpdate);
      window.removeEventListener("storage", handleImmediateUpdate);
    };
  }, [id, initialManga, initialChapters.length, refreshProgress]);

  // Smart chapter failover retry: if initial chapter fetch returned 0 (e.g. direct bookmark without session title hint),
  // retry once with the resolved manga.title so the server can pull chapters from an alternate source!
  const chapterFailoverTriedRef = useRef<string | null>(null);
  useEffect(() => {
    if (isChaptersLoading || chapters.length > 0 || !manga?.title) return;
    if (chapterFailoverTriedRef.current === id) return;
    chapterFailoverTriedRef.current = id;

    let active = true;
    setIsChaptersLoading(true);
    fetchJson<{ success: boolean; chapters: MangaChapter[] }>(
      `/api/manga/chapters/${id}?order=asc&limit=500&title=${encodeURIComponent(manga.title)}`,
      { skipCache: true }
    )
      .then((data) => {
        if (active && data.success && Array.isArray(data.chapters) && data.chapters.length > 0) {
          setChapters(data.chapters);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsChaptersLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, isChaptersLoading, chapters.length, manga?.title]);

  // Filter and sort chapters in strict descending (latest to oldest) or ascending order
  const filteredChapters = useMemo(() => {
    let result = [...chapters];

    if (chapterSearch.trim()) {
      const q = chapterSearch.toLowerCase().trim();
      result = result.filter(
        (c) =>
          c.chapterNumber.toLowerCase().includes(q) ||
          (c.title && c.title.toLowerCase().includes(q))
      );
    }

    result.sort((a, b) => {
      const numA = parseFloat(a.chapterNumber) || 0;
      const numB = parseFloat(b.chapterNumber) || 0;
      return sortOrder === "desc" ? numB - numA : numA - numB;
    });

    return result;
  }, [chapters, chapterSearch, sortOrder]);

  // First chapter (numerical Chapter 1 or lowest chapter)
  const firstChapter = useMemo(() => {
    if (chapters.length === 0) return null;
    return [...chapters].sort((a, b) => (parseFloat(a.chapterNumber) || 0) - (parseFloat(b.chapterNumber) || 0))[0];
  }, [chapters]);

  // Resume chapter based on active reading progress
  const resumeChapter = useMemo(() => {
    if (!progress || chapters.length === 0) return null;
    return chapters.find((c) => c.id === progress.chapterId) || null;
  }, [progress, chapters]);

  useEffect(() => {
    if (manga?.coverImage && !manga.coverImage.includes("icon-512.png")) {
      try {
        sessionStorage.setItem(`cs_manga_cover_${id}`, manga.coverImage);
      } catch {}
    }
    if (effectiveType) {
      try {
        sessionStorage.setItem(`cs_manga_type_${id}`, effectiveType);
      } catch {}
    }
    if (manga?.title) {
      try {
        sessionStorage.setItem(`cs_manga_title_${id}`, manga.title);
      } catch {}
    }
  }, [id, manga?.coverImage, effectiveType, manga?.title]);

  const effectiveBanner = useMemo(() => {
    if (fallbackCoverOverride && !fallbackCoverOverride.includes("icon-512.png")) {
      return fallbackCoverOverride;
    }
    if (manga?.bannerImage && !manga.bannerImage.includes("icon-512.png")) {
      return manga.bannerImage;
    }
    return effectiveCover;
  }, [fallbackCoverOverride, manga?.bannerImage, effectiveCover]);

  const mangaBackdropUrl =
    effectiveBanner && !effectiveBanner.includes("icon-512.png") ? effectiveBanner : null;

  const { theme: globalTheme } = useTheme();
  const isGlobalTheme = globalTheme === "global";

  const pageBgClass = useMemo(() => {
    switch (globalTheme) {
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
  }, [globalTheme]);

  return (
    <div
      className={`relative min-h-screen ${pageBgClass} text-foreground pb-24 select-none overflow-x-clip transition-colors duration-500`}
      style={
        {
          "--manga-accent": accent,
          "--manga-accent-2": accent2,
        } as React.CSSProperties
      }
    >
      {/* Ambient Backdrop Glow - adapts to cover colors on global theme */}
      <AmbientBackdropGlow backdropUrl={mangaBackdropUrl} opacity={0.45} overlayClassName="bg-[#07080d]/55" />

      {/* Cover-extracted dynamic radial ambient wash */}
      <div
        className="pointer-events-none fixed inset-0 z-0 transition-all duration-700"
        style={{
          background: `radial-gradient(ellipse 65% 45% at 18% 8%, ${withAlpha(accentRgb, 0.24)} 0%, transparent 62%), radial-gradient(ellipse 55% 45% at 85% 24%, ${withAlpha(accent2Rgb, 0.16)} 0%, transparent 62%)`,
        }}
      />

      <Sidebar />

      <main className="relative z-10 w-full pt-8 md:pt-24 lg:pt-28">
        {/* Error State */}
        {error && !manga && (
          <div className="max-w-4xl mx-auto px-6 py-20 text-center">
            <BookOpen className="w-16 h-16 text-zinc-700 mx-auto mb-4" />
            <h2 className="text-2xl font-black text-white mb-2">Failed to Load Manga</h2>
            <p className="text-sm text-zinc-400 mb-6">{error}</p>
            <Link
              href="/manga"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-primary text-primary-foreground font-black text-sm"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Manga Hub</span>
            </Link>
          </div>
        )}

        {/* DETAILS HERO SECTION (Modular / Fast Render) */}
        {isDetailsLoading ? (
          <div className="w-full px-5 sm:px-8 md:px-12 py-8 animate-pulse">
            <div className="flex flex-col md:flex-row gap-8 lg:gap-12">
              <div className="w-48 sm:w-60 md:w-72 aspect-[2/3] rounded-3xl bg-white/[0.04]" />
              <div className="flex-1 space-y-4 pt-4">
                <div className="h-8 w-2/3 bg-white/[0.04] rounded-2xl" />
                <div className="h-4 w-1/3 bg-white/[0.04] rounded-xl" />
                <div className="h-20 w-full bg-white/[0.04] rounded-2xl" />
              </div>
            </div>
          </div>
        ) : manga && (
          <div className="relative overflow-hidden border-b border-white/10 pb-12 pt-4">
            {/* Cover-extracted hero wash */}
            <div
              className="absolute inset-0 pointer-events-none transition-all duration-700"
              style={{
                background: `linear-gradient(120deg, ${withAlpha(accentRgb, 0.22)} 0%, transparent 46%, ${withAlpha(accent2Rgb, 0.14)} 100%)`,
              }}
            />
            <div
              className="absolute inset-x-0 bottom-0 h-[3px] transition-all duration-700"
              style={{ background: accentGradient }}
            />

            <div className="relative w-full px-5 sm:px-8 md:px-12">
              <div className="flex flex-col md:flex-row gap-8 lg:gap-12 items-start">
                
                {/* Poster Cover */}
                <div
                  className="w-48 sm:w-60 md:w-72 aspect-[2/3] shrink-0 rounded-3xl overflow-hidden shadow-2xl border relative group mx-auto md:mx-0 transition-all duration-500"
                  style={{
                    borderColor: withAlpha(accentRgb, 0.35),
                    boxShadow: `0 25px 60px -15px ${withAlpha(accentRgb, 0.45)}`,
                  }}
                >
                  <div
                    className="absolute inset-0 z-10 rounded-3xl pointer-events-none"
                    style={{ boxShadow: `inset 0 0 0 1px ${withAlpha(accentRgb, 0.45)}` }}
                  />
                  <img
                    src={effectiveCover}
                    alt={manga.title}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    onError={handleCoverError}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <div
                    className="absolute top-3 left-3 z-20 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider backdrop-blur-md border shadow-lg"
                    style={{
                      background: withAlpha(accentRgb, 0.85),
                      borderColor: withAlpha(accent2Rgb, 0.6),
                      color: ctaTextColor,
                    }}
                  >
                    {effectiveType}
                  </div>
                </div>

                {/* Info & Metadata */}
                <div className="flex-1 space-y-5 text-left w-full">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Link
                      href="/manga"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-extrabold text-white bg-black/50 hover:bg-black/70 border border-white/25 hover:border-white/45 backdrop-blur-xl shadow-lg transition-all duration-200 hover:-translate-x-0.5 active:scale-95"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" style={{ color: accent }} />
                      <span>{effectiveType === "manhwa" ? "All Manhwa" : effectiveType === "manhua" ? "All Manhua" : "All Manga"}</span>
                    </Link>

                    <span
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider border backdrop-blur-md"
                      style={{
                        color: accent,
                        borderColor: withAlpha(accentRgb, 0.45),
                        background: withAlpha(accentRgb, 0.14),
                      }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: accentGradient }} />
                      {effectiveType}
                    </span>
                  </div>

                  <h1 className="text-3xl sm:text-4xl md:text-5xl font-black text-white tracking-tight leading-tight drop-shadow-sm">
                    {manga.title}
                  </h1>
                  <div
                    className="h-[3px] w-24 rounded-full -mt-2 transition-all duration-700"
                    style={{ background: accentGradient }}
                  />

                  {/* Status & Metadata Badges */}
                  <div className="flex flex-wrap items-center gap-2.5 text-xs font-bold">
                    <span
                      className="px-3.5 py-1 rounded-full border capitalize font-black"
                      style={{
                        background: withAlpha(accentRgb, 0.18),
                        color: accent,
                        borderColor: withAlpha(accentRgb, 0.4),
                      }}
                    >
                      {manga.status}
                    </span>
                    {manga.releaseYear && (
                      <span className="px-3 py-1 rounded-full bg-white/[0.08] text-white/90 border border-white/[0.12]">
                        {manga.releaseYear}
                      </span>
                    )}
                    {chapters.length > 0 ? (
                      <span className="px-3 py-1 rounded-full bg-white/[0.08] text-white/90 border border-white/[0.12]">
                        {chapters.length} Chapters
                      </span>
                    ) : isChaptersLoading ? (
                      <span
                        className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/[0.1] flex items-center gap-1.5"
                        style={{ color: accent }}
                      >
                        <Loader2 className="w-3 h-3 animate-spin" style={{ color: accent }} />
                        <span>Loading Chapters...</span>
                      </span>
                    ) : null}
                    {manga.authors && manga.authors.length > 0 && (
                      <span className="text-white/75 flex items-center gap-1.5 ml-2 font-semibold">
                        <Users className="w-3.5 h-3.5" style={{ color: accent }} />
                        <span>{manga.authors.join(", ")}</span>
                      </span>
                    )}
                  </div>

                  {/* Synopsis */}
                  <div className="max-w-3xl text-sm leading-relaxed text-zinc-200 font-medium">
                    <div
                      ref={descRef}
                      className={`whitespace-pre-line text-zinc-200/90 ${
                        !isDescExpanded ? "line-clamp-3" : "line-clamp-none"
                      }`}
                    >
                      {manga.description}
                    </div>
                    {canExpand && (
                      <button
                        type="button"
                        onClick={() => setIsDescExpanded((prev) => !prev)}
                        style={{ color: accent }}
                        className="inline-flex items-center gap-1.5 text-xs font-black hover:opacity-80 mt-2.5 py-1 px-2.5 -ml-2.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer touch-manipulation focus:outline-none select-none"
                      >
                        <span>{isDescExpanded ? "Show Less" : "Read More"}</span>
                        {isDescExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>

                  {/* Genre Tags */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {manga.tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-3 py-1 rounded-xl text-[11px] font-bold bg-white/[0.06] text-white/85 border"
                        style={{ borderColor: withAlpha(accentRgb, 0.22) }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  {/* Call to Action Buttons */}
                  <div className="flex flex-wrap items-center gap-3 sm:gap-4 pt-2">
                    {resumeChapter ? (
                      <Link
                        href={`/manga/${manga.id}/read/${resumeChapter.id}?title=${encodeURIComponent(manga.title)}&ch=${encodeURIComponent(progress?.chapterNumber || "")}&cover=${encodeURIComponent(effectiveCover)}&type=${encodeURIComponent(effectiveType)}`}
                        style={primaryCtaStyle}
                        className="inline-flex items-center gap-2.5 font-extrabold px-7 sm:px-8 py-3.5 sm:py-4 rounded-2xl text-xs sm:text-sm transition-all duration-300 hover:scale-[1.03] hover:brightness-110 active:scale-95 cursor-pointer touch-manipulation"
                      >
                        <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
                        <span>Continue Chapter {progress?.chapterNumber}</span>
                      </Link>
                    ) : firstChapter ? (
                      <Link
                        href={`/manga/${manga.id}/read/${firstChapter.id}?title=${encodeURIComponent(manga.title)}&ch=${encodeURIComponent(firstChapter.chapterNumber)}&cover=${encodeURIComponent(effectiveCover)}&type=${encodeURIComponent(effectiveType)}`}
                        style={primaryCtaStyle}
                        className="inline-flex items-center gap-2.5 font-extrabold px-7 sm:px-8 py-3.5 sm:py-4 rounded-2xl text-xs sm:text-sm transition-all duration-300 hover:scale-[1.03] hover:brightness-110 active:scale-95 cursor-pointer touch-manipulation"
                      >
                        <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
                        <span>Start Reading (Ch. {firstChapter.chapterNumber})</span>
                      </Link>
                    ) : isChaptersLoading ? (
                      <div className="flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-white/[0.06] border border-white/10 text-white/70 text-xs font-bold">
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>Loading Chapters...</span>
                      </div>
                    ) : null}

                    {/* Bookmark / Watchlist Button */}
                    <button
                      onClick={() => {
                        if (!manga) return;
                        toggle({
                          mediaId: manga.id,
                          mediaType: effectiveType,
                          title: manga.title,
                          posterPath: effectiveCover,
                        });
                      }}
                      style={
                        inWatchlist
                          ? {
                              background: withAlpha(accentRgb, 0.2),
                              borderColor: accent,
                              color: accent,
                              boxShadow: `0 10px 26px -10px ${withAlpha(accentRgb, 0.5)}`,
                            }
                          : undefined
                      }
                      className={`flex items-center gap-2 px-6 py-3.5 sm:py-4 rounded-2xl font-extrabold text-xs sm:text-sm border transition-all duration-300 active:scale-95 cursor-pointer touch-manipulation ${
                        inWatchlist
                          ? ""
                          : "bg-white/[0.08] hover:bg-white/[0.15] border-white/15 text-white"
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${inWatchlist ? "fill-current" : ""}`} />
                      <span>{inWatchlist ? "In Watchlist" : "Add to Watchlist"}</span>
                    </button>
                  </div>

                </div>
              </div>
            </div>
          </div>
        )}

        {/* CHAPTERS SECTION (Streams in modularly) */}
        <div className="w-full px-5 sm:px-8 md:px-12 pt-10 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-white/10">
            <div className="flex items-center gap-3">
              <div
                className="w-1.5 h-6 rounded-full"
                style={{
                  background: accentGradient,
                  boxShadow: `0 0 12px ${withAlpha(accentRgb, 0.7)}`,
                }}
              />
              <h2 className="text-2xl font-black text-white tracking-tight">
                Chapters {chapters.length > 0 && `(${chapters.length})`}
              </h2>
            </div>

            {/* Filter Search & Order Toggle */}
            {chapters.length > 0 && (
              <div className="flex items-center gap-3">
                <div className="relative flex-1 sm:w-64">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40 pointer-events-none" />
                  <input
                    type="text"
                    value={chapterSearch}
                    onChange={(e) => setChapterSearch(e.target.value)}
                    placeholder="Search chapter number..."
                    className="w-full h-10 pl-10 pr-4 bg-white/[0.04] border border-white/10 rounded-xl text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-white/40 transition-colors"
                  />
                </div>

                <button
                  onClick={() => setSortOrder(sortOrder === "desc" ? "asc" : "desc")}
                  style={{
                    background: withAlpha(accentRgb, 0.16),
                    borderColor: withAlpha(accentRgb, 0.42),
                    color: accent,
                  }}
                  className="flex items-center gap-2 h-10 px-4 rounded-xl border text-xs font-black hover:brightness-125 transition-all cursor-pointer shadow-sm touch-manipulation"
                  title="Toggle chapter order"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" style={{ color: accent }} />
                  <span>{sortOrder === "desc" ? "Latest First" : "Oldest First"}</span>
                </button>
              </div>
            )}
          </div>

          {/* Chapter Items List or Skeletons */}
          {isChaptersLoading ? (
            <div className="flex flex-col gap-2.5 w-full">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-16 rounded-2xl bg-white/[0.03] animate-pulse border border-white/[0.04]" />
              ))}
            </div>
          ) : filteredChapters.length > 0 ? (
            <div className="flex flex-col gap-2.5 w-full">
              {filteredChapters.map((ch) => {
                const isCurrentRead = progress?.chapterId === ch.id;
                const isRead = isCurrentRead || isChapterRead(manga?.id || id, ch.id, ch.chapterNumber, progress?.chapterNumber);

                return (
                    <Link
                    key={ch.id}
                    href={`/manga/${manga?.id || id}/read/${ch.id}?title=${encodeURIComponent(manga?.title || "")}&ch=${encodeURIComponent(ch.chapterNumber)}&cover=${encodeURIComponent(effectiveCover)}&type=${encodeURIComponent(effectiveType)}`}
                    style={
                      isCurrentRead
                        ? {
                            background: withAlpha(accentRgb, 0.16),
                            borderColor: withAlpha(accentRgb, 0.55),
                            color: accent,
                          }
                        : undefined
                    }
                    className={`group relative flex items-center justify-between px-5 py-4 rounded-2xl border transition-all duration-200 cursor-pointer touch-manipulation active:scale-[0.99] ${
                      isCurrentRead
                        ? "shadow-md"
                        : isRead
                        ? "bg-card/30 border-white/[0.05] text-white/70 hover:border-white/25 hover:text-white"
                        : "bg-card/50 border-white/[0.08] hover:bg-white/[0.07] hover:border-white/25 text-white"
                    }`}
                  >
                    {/* Left: Chapter Number & Title */}
                    <div className="flex items-center gap-4 min-w-0 pr-4">
                      <div
                        style={
                          isCurrentRead
                            ? { background: accentGradient, color: ctaTextColor }
                            : undefined
                        }
                        className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs shrink-0 ${
                          isCurrentRead
                            ? ""
                            : isRead
                            ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                            : "bg-white/[0.06] text-white/75 group-hover:bg-white/[0.14] group-hover:text-white transition-colors"
                        }`}
                      >
                        {ch.chapterNumber}
                      </div>

                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`font-extrabold text-sm sm:text-base tracking-tight truncate transition-colors ${
                            isRead && !isCurrentRead ? "text-white/80" : ""
                          }`}>
                            {ch.title || `Chapter ${ch.chapterNumber}`}
                          </span>
                          {isCurrentRead ? (
                            <span
                              style={{
                                background: withAlpha(accentRgb, 0.25),
                                color: accent,
                                borderColor: withAlpha(accentRgb, 0.45),
                              }}
                              className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase border"
                            >
                              Current Read
                            </span>
                          ) : isRead ? (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              <span>Read</span>
                            </span>
                          ) : null}
                        </div>
                        {ch.title && ch.title !== `Chapter ${ch.chapterNumber}` && (
                          <span className="text-xs text-white/40 truncate font-medium">
                            Chapter {ch.chapterNumber}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Right: Date, Read Toggle Button & Play Indicator */}
                    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                      {ch.publishAt && !isNaN(new Date(ch.publishAt).getTime()) && (
                        <span className="text-xs text-zinc-400 font-semibold hidden sm:inline mr-1">
                          {format(new Date(ch.publishAt), "MMM d, yyyy")}
                        </span>
                      )}

                      {/* Interactive 1-Click Mark as Read/Unread */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleChapterReadStatus(manga?.id || id, ch.id, ch.chapterNumber);
                          setReadTick((t) => t + 1);
                        }}
                        title={isRead ? "Mark as Unread" : "Mark as Read"}
                        className={`p-2 rounded-xl border transition-all cursor-pointer touch-manipulation active:scale-90 ${
                          isRead
                            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25"
                            : "bg-white/[0.04] border-white/10 text-white/40 hover:text-white hover:bg-white/[0.08]"
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>

                      <div
                        style={
                          isCurrentRead
                            ? { background: accentGradient, color: ctaTextColor }
                            : undefined
                        }
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                          isCurrentRead
                            ? ""
                            : "bg-white/[0.06] text-white/50 group-hover:bg-white/20 group-hover:text-white"
                        }`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-16 bg-white/[0.02] border border-white/[0.06] rounded-3xl p-6">
              <BookOpen className="w-10 h-10 text-white/20 mx-auto mb-3" />
              <h3 className="text-base font-bold text-white mb-1">No chapters match your search</h3>
              <p className="text-xs text-white/50">Try clearing the search filter.</p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
