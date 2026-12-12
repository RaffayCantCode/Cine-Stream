"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import { Cloud, Server, RotateCcw, SkipForward, ChevronDown, Check, Loader2, Maximize2, Minimize2, Tv, Play, AlertTriangle, X } from "lucide-react";
import { fetchSourceConfig, SOURCE_TAG_LABELS, TAG_STYLES, type SourceTag } from "@/lib/streaming-config";
import {
  ANIME_EMBED_ORIGINS,
  invalidateOriginWarmup,
  isOriginWarmed,
  preconnectEmbedOrigins,
  prewarmEmbedOrigins,
  warmEmbedOrigin,
} from "@/lib/embed-warmup";

interface ProviderSource {
  name: string;
  provider: "animeplay" | "vidnest" | "embedmaster" | "vixsrc" | "bingr" | "smashystream" | "vidlink" | "123embed" | "vidsrc" | "2embed" | "animepahe" | "megaplay" | "autoembed" | "animesub" | "videasy" | "vidcore";
  color: string;
  quality: "best" | "good" | "backup" | "recommended" | "stable";
  tag?: SourceTag;
}

interface AnimePlayerProps {
  animeId: string;
  malId?: string | null;
  animeTitle: string;
  episode: number;
  rootAnimeId?: string | null;
  rootMalId?: string | null;
  episodeOffset?: number;
  tmdbId?: number | null;
  tmdbSeason?: number | null;
  isMovie?: boolean;
  startProgress?: number;
  onAutoNext?: () => void;
  onProgress?: (time: number) => void;
  forcedSource?: string;
  forceReloadCount?: number;
  isTheaterMode?: boolean;
  onToggleTheater?: () => void;
}

const PROVIDERS: ProviderSource[] = [
  { name: "Source 1", provider: "animeplay",   color: "from-[#4B5694]/30 to-[#7288AE]/20", quality: "recommended" },
  { name: "Source 2", provider: "vidnest",     color: "from-[#e63946]/30 to-[#ff6b6b]/20", quality: "best" },
  { name: "Source 3", provider: "animepahe",   color: "from-[#6366f1]/30 to-[#818cf8]/20", quality: "good" },
  { name: "Source 4", provider: "embedmaster", color: "from-[#10b981]/30 to-[#34d399]/20", quality: "good" },
  { name: "Source 5", provider: "vidsrc",      color: "from-[#8b5cf6]/30 to-[#a78bfa]/20", quality: "stable" },
  { name: "Binge",    provider: "bingr",       color: "from-[#f59e0b]/30 to-[#fbbf24]/20", quality: "backup" },
];

const QUALITY_STYLES: Record<string, string> = {
  recommended: "bg-violet-400/15 text-violet-300 border-violet-300/25",
  best:        "bg-emerald-400/15 text-emerald-300 border-emerald-300/25",
  good:        "bg-cyan-400/15 text-cyan-300 border-cyan-300/25",
  stable:      "bg-violet-400/15 text-violet-300 border-violet-300/25",
  backup:      "bg-amber-400/15 text-amber-300 border-amber-300/25",
};

function buildProviderUrl(
  provider: string,
  animeId: string,
  malId: string | null | undefined,
  rootAnimeId: string | null | undefined,
  rootMalId: string | null | undefined,
  episode: number,
  episodeOffset: number,
  tmdbId: number | null | undefined,
  tmdbSeason: number | null | undefined,
  startProgress?: number,
  isMovie?: boolean,
  retryAttempt?: number
): string {
  // Extract numeric digits from IDs
  const cleanNumeric = (id: string | null | undefined): string | null => {
    if (!id) return null;
    const digits = id.replace(/\D/g, "");
    return digits || null;
  };

  const curAni = cleanNumeric(animeId);
  const curMal = cleanNumeric(malId);
  const mainAni = cleanNumeric(rootAnimeId) || curAni;
  const isSequel = Boolean(curAni && mainAni && curAni !== mainAni);
  const absEp = (episodeOffset || 0) + episode;
  const aniId = curAni || mainAni;
  const malClean = cleanNumeric(rootMalId) || curMal;
  const hasOwnMal = Boolean(curMal && curMal !== malClean);
  const malId_ = hasOwnMal ? (isSequel ? curMal : malClean) : (curMal || malClean);
  
  // Safe primaryId: prioritize numeric AniList ID, then MAL ID, then raw digits
  let primaryId = aniId || malId_ || "";
  if (!primaryId && typeof window !== "undefined") {
    const match = window.location.pathname.match(/\/anime\/(\d+)/);
    if (match?.[1]) primaryId = match[1];
  }

  switch (provider) {
    case "animeplay": {
      if (!primaryId && !malId_) return "";
      const attempt = retryAttempt || 0;
      const base = malId_
        ? `https://megaplay.buzz/stream/mal/${malId_}/${episode}/sub`
        : `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub`;
      const alt = malId_ && primaryId
        ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub`
        : base;
      const mirrors: string[] = [
        base,
        base, // attempt 1: fresh reload of primary mirror (cures cold 232011)
        `${base}?s=tcdn`,
        `${base}?s=bcdn`,
        alt,
      ];
      return mirrors[attempt % mirrors.length] || "";
    }
    case "vidnest": {
      if (!primaryId) return "";
      const attempt = retryAttempt || 0;
      const mirrors = [
        `https://vidnest.fun/anime/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
        `https://vidnest.fun/animepahe/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
      ];
      return mirrors[attempt % mirrors.length];
    }
    case "embedmaster": {
      if (tmdbId) {
        return isMovie
          ? `https://embedmaster.link/v29psuwudy778gxesg/movie/${tmdbId}`
          : `https://embedmaster.link/v29psuwudy778gxesg/tv/${tmdbId}/${tmdbSeason || 1}/${absEp}`;
      }
      if (primaryId) {
        return `https://vidnest.fun/animepahe/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`;
      }
      return "";
    }
    case "animepahe": {
      if (!primaryId) return "";
      const attempt = retryAttempt || 0;
      const mirrors = [
        `https://vidnest.fun/animepahe/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
        `https://vidnest.fun/anime/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
      ];
      return mirrors[attempt % mirrors.length];
    }
    case "animesub": {
      const targetId = malId_ || primaryId;
      if (!targetId) return "";
      const attempt = retryAttempt || 0;
      const mirrors = [
        `https://megaplay.buzz/stream/mal/${targetId}/${episode}/sub`,
        `https://vidnest.fun/anime/${primaryId || targetId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
      ];
      return mirrors[attempt % mirrors.length];
    }
    case "vidsrc": {
      if (tmdbId) {
        const attempt = retryAttempt || 0;
        const mirrors = [
          isMovie
            ? `https://vidsrc.sh/embed/movie/${tmdbId}`
            : `https://vidsrc.sh/embed/tv/${tmdbId}/${tmdbSeason || 1}/${absEp}`,
          isMovie
            ? `https://vidsrc.sh/embed/movie?tmdb=${tmdbId}`
            : `https://vidsrc.sh/embed/tv?tmdb=${tmdbId}&season=${tmdbSeason || 1}&episode=${absEp}`,
          isMovie
            ? `https://vidlink.pro/movie/${tmdbId}`
            : `https://vidlink.pro/tv/${tmdbId}/${tmdbSeason || 1}/${absEp}`,
        ];
        return mirrors[attempt % mirrors.length];
      }
      if (malId_) return `https://megaplay.buzz/stream/mal/${malId_}/${episode}/sub`;
      return primaryId ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub` : "";
    }
    case "vidcore": {
      if (tmdbId) {
        return isMovie
          ? `https://vidcore.org/embed/movie/${tmdbId}`
          : `https://vidcore.org/embed/tv/${tmdbId}/${tmdbSeason || 1}/${absEp}`;
      }
      if (malId_) return `https://megaplay.buzz/stream/mal/${malId_}/${episode}/sub`;
      return primaryId ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub` : "";
    }
    case "videasy": {
      if (tmdbId) {
        return isMovie
          ? `https://embedmaster.link/v29psuwudy778gxesg/movie/${tmdbId}`
          : `https://embedmaster.link/v29psuwudy778gxesg/tv/${tmdbId}/${tmdbSeason || 1}/${absEp}`;
      }
      if (malId_) return `https://megaplay.buzz/stream/mal/${malId_}/${episode}/sub`;
      return primaryId ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub` : "";
    }
    case "bingr": {
      if (aniId) {
        return `https://bingr.st/watch/anime/${aniId}/${episode}`;
      }
      if (malId_) {
        return `https://bingr.st/watch/anime/mal-${malId_}/${episode}`;
      }
      if (tmdbId) {
        return isMovie
          ? `https://bingr.st/watch/movie/${tmdbId}`
          : `https://bingr.st/watch/tv/${tmdbId}/${tmdbSeason || 1}/${absEp}`;
      }
      return primaryId ? `https://bingr.st/watch/anime/${primaryId}/${episode}` : "";
    }
    case "aniwave":
    case "vidlink":
    case "autoembed":
    case "2embed":
    case "vixsrc":
    case "smashystream":
    case "123embed":
    case "megaplay":
      if (malId_) return `https://megaplay.buzz/stream/mal/${malId_}/${episode}/sub`;
      return primaryId ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub` : "";
    default:
      return "";
  }
}

export function AnimePlayer({
  animeId,
  malId,
  animeTitle,
  episode,
  rootAnimeId,
  rootMalId,
  episodeOffset,
  tmdbId,
  tmdbSeason,
  isMovie,
  startProgress,
  onAutoNext,
  onProgress,
  forcedSource,
  forceReloadCount,
  isTheaterMode,
  onToggleTheater
}: AnimePlayerProps) {
  const { data: session, status } = useSession();
  const userId = session?.user?.id || "guest";
  const effectiveAnimeId = rootAnimeId || animeId;
  const sourcePrefKey = `sv_src_anime_${userId}_${effectiveAnimeId}`;
  const globalPrefKey = `sv_src_global_${userId}_anime`;

  const [providerConfig, setProviderConfig] = useState<{ key: string; tag: SourceTag }[] | null>(null);

  useEffect(() => {
    let active = true;
    fetchSourceConfig().then((cfg) => {
      if (active) setProviderConfig(cfg.anime);
    });
    return () => { active = false; };
  }, []);

  // Effective provider list: admin order/tags when configured, else defaults.
  const providers = useMemo<ProviderSource[]>(() => {
    if (!providerConfig) return PROVIDERS.map((p, i) => ({ ...p, name: `Source ${i + 1}` }));
    const byKey = new Map<string, ProviderSource>(PROVIDERS.map((p) => [p.provider, p]));
    const ordered: ProviderSource[] = [];
    providerConfig.forEach((entry) => {
      const base = byKey.get(entry.key);
      if (base) ordered.push({ ...base, tag: entry.tag });
    });
    PROVIDERS.forEach((p) => {
      if (!ordered.find((o) => o.provider === p.provider)) ordered.push(p);
    });
    return ordered.map((p, index) => ({
      ...p,
      name: `Source ${index + 1}`,
    }));
  }, [providerConfig]);

  const [sourceIndex, setSourceIndex] = useState(() => {
    try {
      const saved = localStorage.getItem(sourcePrefKey) || localStorage.getItem(globalPrefKey);
      if (saved !== null && !forcedSource) {
        // Key is now provider string (e.g. "animepahe", "vidnest")
        const byProvider = PROVIDERS.findIndex(p => p.provider === saved);
        if (byProvider >= 0) return byProvider;
        // Legacy: index-based fallback
        const idx = parseInt(saved, 10);
        if (!isNaN(idx) && idx >= 0 && idx < PROVIDERS.length) return idx;
      }
    } catch {}
    return 0;
  });
  const [isSourceLoaded, setIsSourceLoaded] = useState(false);
  const [showSources, setShowSources] = useState(false);

  useEffect(() => {
    if (status === "loading" || isSourceLoaded) return;
    try {
      const saved = localStorage.getItem(sourcePrefKey) || localStorage.getItem(globalPrefKey);
      if (saved !== null && !forcedSource) {
        const byProvider = PROVIDERS.findIndex(p => p.provider === saved);
        if (byProvider >= 0) setSourceIndex(byProvider);
        else {
          const idx = parseInt(saved, 10);
          if (!isNaN(idx) && idx >= 0 && idx < PROVIDERS.length) setSourceIndex(idx);
        }
      }
    } catch {}
    setIsSourceLoaded(true);
  }, [status, sourcePrefKey, globalPrefKey, isSourceLoaded, forcedSource]);

  useEffect(() => {
    if (forcedSource) {
      // Match by provider string or display name for backwards compatibility
      const byProvider = PROVIDERS.findIndex(p => p.provider === forcedSource || p.name === forcedSource);
      if (byProvider >= 0) {
        setSourceIndex(byProvider);
        setRetryCount(prev => prev + 1);
      }
    } else if (forceReloadCount) {
      setRetryCount(prev => prev + 1);
    }
  }, [forcedSource, forceReloadCount]);

  const handleSourceChange = (index: number, provider: string) => {
    setSourceIndex(index);
    setHasError(false);
    setIsLoading(true);
    setBlackScreenWarning(false);
    playbackStartedRef.current = false;
    setShowSources(false);
    setRetryCount(0);
    setIframeReady(false);
    setNeedsClickUnlock(false);
    setLiveIframeSrc("");
    try {
      localStorage.setItem(sourcePrefKey, provider);
      localStorage.setItem(globalPrefKey, provider);
    } catch {}
  };

  const [currentUrl, setCurrentUrl] = useState("");
  const [liveIframeSrc, setLiveIframeSrc] = useState("");
  const [needsClickUnlock, setNeedsClickUnlock] = useState(false);
  const [blackScreenWarning, setBlackScreenWarning] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
  const [retryCount, setRetryCount] = useState(0);
  const [iframeReady, setIframeReady] = useState(false);
  const [isOriginReady, setIsOriginReady] = useState(false);
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  const iframeMountedAtRef = useRef<number>(0);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const playbackStartedRef = useRef(false);
  const delayTimerRef = useRef<NodeJS.Timeout | null>(null);
  const blackScreenTimerRef = useRef<NodeJS.Timeout | null>(null);
  const currentProviderRef = useRef<string>(PROVIDERS[0]?.provider || "animeplay");
  useEffect(() => {
    const p = providers[sourceIndex];
    if (p) currentProviderRef.current = p.provider;
  }, [sourceIndex, providers]);

  // Apply the admin-configured provider order once loaded, keeping the
  // currently selected provider selected (by type) so playback isn't disturbed.
  useEffect(() => {
    if (!providerConfig) return;
    setSourceIndex((prev) => {
      const current = providers[prev] || providers[0];
      const want = current?.provider || providers[0]?.provider;
      const idx = providers.findIndex((p) => p.provider === want);
      return idx >= 0 && idx !== prev ? idx : prev;
    });
  }, [providerConfig, providers]);

  const currentSource = providers[sourceIndex] || providers[0];
  const nextSourceName = providers[(sourceIndex + 1) % providers.length]?.name || "";

  const markPlaybackStarted = useCallback(() => {
    playbackStartedRef.current = true;
    setIsLoading(false);
    setBlackScreenWarning(false);
    if (blackScreenTimerRef.current) {
      clearTimeout(blackScreenTimerRef.current);
      blackScreenTimerRef.current = null;
    }
  }, []);

  // When user clicks the unlock overlay for Source 1, inject the src with a tiny delay
  // so the iframe is fully mounted and the click event serves as the user gesture for autoplay
  const handleClickUnlock = useCallback(() => {
    setNeedsClickUnlock(false);
    const url = resolvedUrls["animeplay"] || currentUrl;
    if (url) {
      if (delayTimerRef.current) clearTimeout(delayTimerRef.current);
      delayTimerRef.current = setTimeout(() => {
        setLiveIframeSrc(url);
      }, 50);
    }
  }, [resolvedUrls, currentUrl]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (delayTimerRef.current) clearTimeout(delayTimerRef.current);
      if (blackScreenTimerRef.current) clearTimeout(blackScreenTimerRef.current);
    };
  }, []);

  // Watchdog: detect if an active stream is stuck on a black screen or unresponsive
  useEffect(() => {
    setBlackScreenWarning(false);
    if (blackScreenTimerRef.current) {
      clearTimeout(blackScreenTimerRef.current);
      blackScreenTimerRef.current = null;
    }

    const activeUrl = currentSource.provider === "animeplay" ? liveIframeSrc : currentUrl;
    if (activeUrl && !playbackStartedRef.current && !needsClickUnlock) {
      blackScreenTimerRef.current = setTimeout(() => {
        if (!playbackStartedRef.current) {
          console.warn("[AnimePlayer] Black screen or unresponsiveness detected, prompting reset");
          setBlackScreenWarning(true);
        }
      }, 4500);
    }

    return () => {
      if (blackScreenTimerRef.current) clearTimeout(blackScreenTimerRef.current);
    };
  }, [liveIframeSrc, currentUrl, currentSource.provider, retryCount, needsClickUnlock]);

  // Preconnect & background pre-warm all anime embed domains so iframe DNS + TCP/TLS starts early
  useEffect(() => {
    preconnectEmbedOrigins(ANIME_EMBED_ORIGINS);
    prewarmEmbedOrigins(ANIME_EMBED_ORIGINS);
  }, []);

  // Ensure active source origin is warmed in Chromium's cross-site iframe partition before mounting iframe
  const activeEmbedTargetUrl = currentSource.provider === "animeplay" ? (liveIframeSrc || currentUrl) : currentUrl;
  useEffect(() => {
    setAutoRetryCount(0);
  }, [activeEmbedTargetUrl, retryCount]);

  useEffect(() => {
    if (!activeEmbedTargetUrl) {
      setIsOriginReady(true);
      return;
    }
    const forceWarm = retryCount > 0 || autoRetryCount > 0;
    if (!forceWarm && isOriginWarmed(activeEmbedTargetUrl)) {
      setIsOriginReady(true);
      return;
    }
    let cancelled = false;
    setIsOriginReady(false);
    warmEmbedOrigin(activeEmbedTargetUrl, { force: forceWarm }).then(() => {
      if (!cancelled) setIsOriginReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [activeEmbedTargetUrl, retryCount, autoRetryCount]);

  // Automatic silent self-healing if iframe hangs without loading within 7.5s
  useEffect(() => {
    const activeSrc = currentSource.provider === "animeplay" ? liveIframeSrc : currentUrl;
    if (!activeSrc || !isOriginReady || needsClickUnlock || hasError) return;
    iframeMountedAtRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (iframeReady || autoRetryCount >= 2) return;

    const timer = setTimeout(() => {
      invalidateOriginWarmup(activeSrc);
      setIsOriginReady(false);
      setAutoRetryCount((c) => (c < 2 ? c + 1 : c));
    }, 7500);
    return () => clearTimeout(timer);
  }, [currentSource.provider, liveIframeSrc, currentUrl, isOriginReady, needsClickUnlock, hasError, iframeReady, autoRetryCount]);

  const initialProgressRef = useRef(startProgress);

  // Pre-resolve all provider URLs so switching is instant
  useEffect(() => {
    const urls: Record<string, string> = {};
    providers.forEach(p => {
      urls[p.provider] = buildProviderUrl(
        p.provider, animeId, malId, rootAnimeId, rootMalId,
        episode, episodeOffset || 0, tmdbId, tmdbSeason, initialProgressRef.current, isMovie, retryCount
      );
    });
    setResolvedUrls(urls);
    setIsLoading(true);
    setHasError(false);
    setIframeReady(false);
  }, [animeId, malId, episode, rootAnimeId, rootMalId, episodeOffset, tmdbId, tmdbSeason, isMovie, providers, retryCount]);

  // When the source index or retry count changes, load the embed.
  useEffect(() => {
    const url = resolvedUrls[currentSource.provider] || buildProviderUrl(
      currentSource.provider, animeId, malId, rootAnimeId, rootMalId,
      episode, episodeOffset || 0, tmdbId, tmdbSeason, initialProgressRef.current, isMovie, retryCount
    );
    if (!url) return;

    if (delayTimerRef.current) {
      clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }

    playbackStartedRef.current = false;
    setIsLoading(true);
    setHasError(false);
    setCurrentUrl(url);
    setIframeReady(false);

    if (currentSource.provider === "animeplay" && retryCount === 0) {
      setNeedsClickUnlock(true);
      setLiveIframeSrc("");
    } else {
      setNeedsClickUnlock(false);
      setLiveIframeSrc(url);
    }
  }, [sourceIndex, resolvedUrls, retryCount, currentSource.provider, animeId, malId, rootAnimeId, rootMalId, episode, episodeOffset, tmdbId, tmdbSeason, isMovie, providers]);

  // Scroll player into view on episode change
  useEffect(() => {
    if (playerRef.current) {
      playerRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [episode]);

  const autoPlayTriggeredRef = useRef(false);

  // ── Source 1 (MegaPlay) silent self-heal ───────────────────────────────
  // The embed sometimes boots with a dead stream ("Playback failed … Error
  // Code: 232011") that a reload cures (reload also rotates the mirror).
  // The error is rendered inside a cross-origin iframe so it can't be read
  // directly, but the embed answers {cmd:"GET_TIME"} with its real duration.
  // A duration of 0 after a grace period means the stream never loaded, so we
  // reload it automatically instead of showing the error to the viewer.
  const streamProbeRef = useRef({ hasDuration: false, hasProgress: false });
  const silentHealRef = useRef({ key: "", count: 0 });

  useEffect(() => {
    if (currentSource.provider !== "animeplay" || !iframeReady || hasError) return;

    const healKey = `${animeId}|${episode}|${currentSource.provider}`;
    if (silentHealRef.current.key !== healKey) {
      silentHealRef.current = { key: healKey, count: 0 };
    }
    streamProbeRef.current = { hasDuration: false, hasProgress: false };

    const ping = () => {
      try {
        iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ cmd: "GET_TIME" }), "*");
      } catch {}
    };
    ping();
    const pingTimer = setInterval(ping, 800);

    const MAX_SILENT_HEALS = 3;
    const heal = () => {
      if (silentHealRef.current.count >= MAX_SILENT_HEALS) return;
      silentHealRef.current.count += 1;
      const target = liveIframeSrc || currentUrl;
      if (target) invalidateOriginWarmup(target);
      playbackStartedRef.current = false;
      setIframeReady(false);
      setIsOriginReady(false);
      // Bumping retryCount remounts the iframe and rotates the MegaPlay mirror/CDN,
      // exactly what the manual Reload button does.
      setRetryCount((c) => c + 1);
    };

    // Stream never reported a duration -> manifest failed to load (Error 232011).
    const deadTimer = setTimeout(() => {
      if (!streamProbeRef.current.hasDuration) heal();
    }, 6000);
    // Duration known or poster loaded but playback never advanced past 1.5s -> silent reload.
    const stallTimer = setTimeout(() => {
      if (
        streamProbeRef.current.hasDuration &&
        !streamProbeRef.current.hasProgress &&
        silentHealRef.current.count < 2
      ) {
        heal();
      }
    }, 10500);

    return () => {
      clearInterval(pingTimer);
      clearTimeout(deadTimer);
      clearTimeout(stallTimer);
    };
  }, [currentSource.provider, iframeReady, hasError, animeId, episode, retryCount, autoRetryCount, liveIframeSrc, currentUrl]);

  // Listen to postMessage for progress + playback-detection events:
  // - VidLink emits video.ended / video.next / video.progress
  // - VidNest / AnimePahe embeds emit { event: "time" | "complete" | "error" }
  //   and { type: "watching-log", currentTime, duration }
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!event.data) return;

      // Some embeds (MegaPlay) post JSON *strings*; normalise to an object.
      let data: Record<string, any>;
      if (typeof event.data === "string") {
        try {
          const parsed = JSON.parse(event.data);
          if (!parsed || typeof parsed !== "object") return;
          data = parsed;
        } catch {
          return;
        }
      } else if (typeof event.data === "object") {
        data = event.data as Record<string, any>;
      } else {
        return;
      }

      // ── MegaPlay (Source 1) player health probe reply ──────────────────
      if (
        data.event === "CURRENT_TIME" &&
        iframeRef.current?.contentWindow &&
        event.source === iframeRef.current.contentWindow
      ) {
        const dur = Number(data.duration) || 0;
        const t = Number(data.time) || 0;
        if (dur > 0) streamProbeRef.current.hasDuration = true;
        if (dur > 0 && t >= 1.5) {
          streamProbeRef.current.hasProgress = true;
          markPlaybackStarted();
        }
        return;
      }

      // String payloads are only used for the MegaPlay probe above; keep the
      // pre-existing behaviour (object messages only) for everything else.
      if (typeof event.data === "string") return;

      // ── VidNest playback signals ────────────────────────────────────────
      const vidTime =
        data.event === "time" && typeof data.time === "number"
          ? (data.time as number)
          : data.type === "watching-log" && typeof data.currentTime === "number"
            ? (data.currentTime as number)
            : null;
      const vidDuration =
        typeof data.duration === "number"
          ? (data.duration as number)
          : null;

      if (vidTime !== null) {
        markPlaybackStarted();

        if (typeof vidTime === "number") {
          if (onProgress) onProgress(vidTime);

          if (vidDuration && vidDuration > 0 && vidTime >= vidDuration - 2) {
            if (onAutoNext && !autoPlayTriggeredRef.current) {
              autoPlayTriggeredRef.current = true;
              onAutoNext();
            }
          }
        }
      }

      if (data.event === "complete") {
        markPlaybackStarted();
        if (onProgress) onProgress(999999);
        if (onAutoNext && !autoPlayTriggeredRef.current) {
          autoPlayTriggeredRef.current = true;
          onAutoNext();
        }
      }

      if (data.event === "error") {
        setHasError(true);
        setIsLoading(false);
      }

      // ── VidLink events ───────────────────────────────────────────────────
      if (data.type === 'video.ended' || data.type === 'video.next') {
        if (onProgress && (data.type as any) === 'video.ended') onProgress(999999);
        if (onAutoNext && !autoPlayTriggeredRef.current) {
          autoPlayTriggeredRef.current = true;
          onAutoNext();
        }
      }

      if (data.type === 'video.progress' && data.data) {
        const { time, duration } = data.data;
        if (typeof time === 'number') {
          if (onProgress) onProgress(time);

          if (typeof duration === 'number' && duration > 0 && time >= duration - 2) {
            if (onAutoNext && !autoPlayTriggeredRef.current) {
              autoPlayTriggeredRef.current = true;
              onAutoNext();
            }
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [animeId, episode, tmdbSeason, onProgress, onAutoNext, markPlaybackStarted]);

  // Only send seek/play postMessages for VidLink — others don't support it
  useEffect(() => {
    if (iframeReady && iframeRef.current?.contentWindow && startProgress !== undefined && currentSource.provider === "vidlink") {
      iframeRef.current.contentWindow.postMessage({ type: "player.seek", data: startProgress }, "*");
      iframeRef.current.contentWindow.postMessage({ type: "player.play" }, "*");
    }
  }, [startProgress, forceReloadCount, iframeReady, currentSource.provider]);

  const switchSource = useCallback(() => {
    setSourceIndex(prev => {
      const next = (prev + 1) % providers.length;
      try {
        localStorage.setItem(sourcePrefKey, providers[next].provider);
        localStorage.setItem(globalPrefKey, providers[next].provider);
      } catch {}
      return next;
    });
    setHasError(false);
    setIsLoading(true);
    setRetryCount(0);
    setIframeReady(false);
    setNeedsClickUnlock(false);
    setLiveIframeSrc("");
  }, [sourcePrefKey, globalPrefKey, providers]);

  const retrySource = useCallback(() => {
    const targetUrl = resolvedUrls[currentSource.provider] || currentUrl;
    if (targetUrl) {
      invalidateOriginWarmup(targetUrl);
    }
    setHasError(false);
    setIsLoading(true);
    setBlackScreenWarning(false);
    playbackStartedRef.current = false;
    setIframeReady(false);
    setIsOriginReady(false);
    setNeedsClickUnlock(false);
    setRetryCount(prev => prev + 1);
  }, [currentSource.provider, resolvedUrls, currentUrl]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        if (playerRef.current?.requestFullscreen) {
          await playerRef.current.requestFullscreen();
        } else if (iframeRef.current?.requestFullscreen) {
          await iframeRef.current.requestFullscreen();
        }
      } else {
        await document.exitFullscreen();
      }
    } catch { /* ignore */ }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement)?.isContentEditable) return;
      if (e.key === "t" || e.key === "T") {
        onToggleTheater?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onToggleTheater]);

  const sourcesMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showSources) return;
    const handleOutside = (e: MouseEvent) => {
      if (sourcesMenuRef.current && !sourcesMenuRef.current.contains(e.target as Node)) {
        setShowSources(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowSources(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [showSources]);

  return (
    <div className="w-full space-y-3">
      <div className="flex items-center justify-between gap-3">
        {/* Left Side: Modern Sources popover trigger & Next Source */}
        <div ref={sourcesMenuRef} className="relative flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setShowSources((prev) => !prev)}
            className={`flex items-center gap-2 h-9 px-3.5 rounded-full text-xs font-bold transition-all cursor-pointer shrink-0 active:scale-95 ${
              showSources
                ? "bg-white text-black shadow-md"
                : "bg-white/[0.08] hover:bg-white/15 text-white/95 border border-white/10"
            }`}
          >
            <Cloud className={`w-3.5 h-3.5 shrink-0 ${showSources ? "text-black" : "text-emerald-400"}`} />
            <span>{currentSource.name}</span>
            {currentSource?.tag ? (
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide leading-none ${
                  showSources
                    ? "bg-black/10 text-black border-black/15"
                    : TAG_STYLES[currentSource.tag] || TAG_STYLES.good
                }`}
              >
                {SOURCE_TAG_LABELS[currentSource.tag] || currentSource.tag}
              </span>
            ) : currentSource?.quality ? (
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide leading-none ${
                  showSources
                    ? "bg-black/10 text-black border-black/15"
                    : QUALITY_STYLES[currentSource.quality]
                }`}
              >
                {currentSource.quality}
              </span>
            ) : null}
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${showSources ? "rotate-180 text-black/70" : "text-white/60"}`} />
          </button>

          {providers.length > 1 && (
            <button
              type="button"
              onClick={switchSource}
              className="flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white/80 hover:text-white text-xs font-bold transition-all cursor-pointer shrink-0 active:scale-95"
              title="Switch to next streaming source"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Next Source</span>
            </button>
          )}

          {showSources && (
            <div className="absolute top-full left-0 mt-2 z-40 w-72 sm:w-80 bg-[#141418]/95 border border-white/15 rounded-2xl p-4 shadow-[0_25px_70px_rgba(0,0,0,0.95)] backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-150 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Server className="w-3.5 h-3.5 text-primary" />
                  <h4 className="text-xs font-extrabold text-white tracking-wide">Stream Sources</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSources(false)}
                  className="text-white/50 hover:text-white transition-colors cursor-pointer p-1 rounded-lg hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {providers.map((source, index) => {
                  const isActive = sourceIndex === index;
                  const tagLabel = source.tag
                    ? SOURCE_TAG_LABELS[source.tag] || source.tag
                    : source.quality;
                  const tagStyle = source.tag
                    ? TAG_STYLES[source.tag] || TAG_STYLES.good
                    : QUALITY_STYLES[source.quality];

                  return (
                    <button
                      key={source.provider}
                      type="button"
                      onClick={() => handleSourceChange(index, source.provider)}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left text-xs font-bold transition-all cursor-pointer ${
                        isActive
                          ? "bg-white/15 text-white ring-1 ring-white/30 shadow-md"
                          : "text-white/70 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isActive
                              ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                              : "bg-white/30"
                          }`}
                        />
                        <span className="truncate">{source.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border tracking-wide uppercase ${tagStyle}`}
                        >
                          {tagLabel}
                        </span>
                        {isActive && !isLoading && !hasError && (
                          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        )}
                        {isActive && isLoading && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-white/80 shrink-0" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Side: Theater Mode & Reload */}
        <div className="flex items-center gap-2 shrink-0 ml-auto">
          {onToggleTheater && (
            <button
              type="button"
              onClick={onToggleTheater}
              className={`flex items-center gap-1.5 h-9 px-3.5 rounded-full border text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95 ${
                isTheaterMode
                  ? "bg-white text-black border-white"
                  : "bg-white/[0.08] hover:bg-white/15 border-white/10 text-white/90 hover:text-white"
              }`}
              title="Toggle Theater Mode [T]"
            >
              {isTheaterMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{isTheaterMode ? "Standard" : "Theater"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={retrySource}
            className="flex items-center gap-1.5 h-9 px-3.5 bg-white/[0.08] hover:bg-white/15 border border-white/10 text-white/90 hover:text-white rounded-full text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95"
            title="Reload video player"
          >
            <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Reload</span>
          </button>
        </div>
      </div>

      {blackScreenWarning && !hasError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold shadow-lg animate-fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Black screen or stream not playing?</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={retrySource}
              className="px-3 py-1.5 bg-amber-500/25 hover:bg-amber-500/40 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Source
            </button>
            {providers.length > 1 && (
              <button
                onClick={switchSource}
                className="px-3 py-1.5 bg-[#4B5694] hover:bg-[#7288AE] text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" /> Switch Source
              </button>
            )}
          </div>
        </div>
      )}

      <div
        ref={playerRef}
        className="w-full aspect-video rounded-2xl overflow-hidden shadow-2xl bg-black ring-1 ring-white/10 relative"
      >
        {hasError ? (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-black via-zinc-900 to-black">
            <div className="text-center p-8 max-w-sm">
              <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-red-500/10 flex items-center justify-center">
                <RotateCcw className="w-10 h-10 text-red-400/60" />
              </div>
              <p className="text-white/60 text-sm mb-5 font-medium">
                {currentSource.name} failed to load
              </p>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                <button
                  onClick={retrySource}
                  className="px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" /> Try Again
                </button>
                {providers.length > 1 && (
                  <button
                    onClick={switchSource}
                    className="px-5 py-2.5 bg-[#4B5694] hover:bg-[#7288AE] text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                  >
                    <SkipForward className="w-4 h-4" /> Next Source
                  </button>
                )}
                <button
                  onClick={() => setShowSources(true)}
                  className="px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                >
                  <Server className="w-4 h-4" /> Browse All
                </button>
              </div>
            </div>
          </div>
        ) : needsClickUnlock ? (
          <button
            onClick={handleClickUnlock}
            className="w-full h-full flex flex-col items-center justify-center gap-4 bg-gradient-to-b from-black/80 via-black/95 to-black group cursor-pointer select-none"
            aria-label="Click to start Source 1"
          >
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#4B5694] to-[#7288AE] flex items-center justify-center shadow-2xl shadow-[#4B5694]/40 group-hover:scale-110 active:scale-95 transition-transform duration-200 ring-4 ring-[#7288AE]/30">
              <Play className="w-9 h-9 text-white fill-white ml-1" />
            </div>
            <div className="text-center space-y-1">
              <p className="text-white font-bold text-base tracking-wide">Click to Play</p>
              <p className="text-white/40 text-xs">Source 1 • Tap to start playback</p>
            </div>
          </button>
        ) : (
          (currentSource.provider === "animeplay" ? liveIframeSrc : currentUrl) && isOriginReady ? (
            <iframe
              key={`${currentSource.provider}-${retryCount}-${autoRetryCount}`}
              ref={iframeRef}
              src={currentSource.provider === "animeplay" ? liveIframeSrc : currentUrl}
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen *; gyroscope; picture-in-picture; web-share; microphone"
              allowFullScreen={true}
              referrerPolicy="origin"
              title={`${animeTitle} - Episode ${episode}`}
              onLoad={() => {
                const now = typeof performance !== "undefined" ? performance.now() : Date.now();
                const elapsed = now - (iframeMountedAtRef.current || now);
                if (autoRetryCount === 0 && elapsed >= 0 && elapsed < 75) {
                  const srcUrl = currentSource.provider === "animeplay" ? liveIframeSrc : currentUrl;
                  if (srcUrl) invalidateOriginWarmup(srcUrl);
                  setIsOriginReady(false);
                  setTimeout(() => setAutoRetryCount((c) => (c < 2 ? c + 1 : c)), 250);
                  return;
                }
                setIsLoading(false);
                setHasError(false);
                setIframeReady(true);
                playbackStartedRef.current = true;
              }}
              onError={() => {
                if (autoRetryCount < 2) {
                  const srcUrl = currentSource.provider === "animeplay" ? liveIframeSrc : currentUrl;
                  if (srcUrl) invalidateOriginWarmup(srcUrl);
                  setIsOriginReady(false);
                  setTimeout(() => setAutoRetryCount((c) => (c < 2 ? c + 1 : c)), 250);
                  return;
                }
                console.warn(`[AnimePlayer] ${currentSource.name} failed to load`);
                setHasError(true);
                setIsLoading(false);
              }}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-black">
              <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/50">
                Connecting to stream...
              </span>
            </div>
          )
        )}
      </div>
    </div>
  );
}
