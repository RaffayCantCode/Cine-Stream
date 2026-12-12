"use client";

import { useEffect, useRef, useState, useCallback, memo } from "react";
import type Hls from "hls.js";
import { Loader2, AlertCircle, Play } from "lucide-react";
import {
  invalidateOriginWarmup,
  isOriginWarmed,
  warmEmbedOrigin,
  preconnectEmbedOrigins,
} from "@/lib/embed-warmup";

export interface SubtitleTrack {
  id: number;
  label: string;
  lang: string;
  url?: string;
}

export interface QualityLevel {
  id: number;
  height: number;
  label: string;
  bitrate: number;
}

export interface AudioTrack {
  id: number;
  label: string;
  lang: string;
}

interface NativeHlsPlayerProps {
  mediaType?: "movie" | "tv" | "anime";
  mediaId?: number | string;
  season?: number;
  episode?: number;
  directSrc?: string;
  poster?: string;
  title?: string;
  startProgress?: number;
  onProgress?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  autoPlay?: boolean;
  playbackRate?: number;
  subtitleSettings?: {
    fontSize?: string;
    fontColor?: string;
    bgColor?: string;
    bgOpacity?: number;
  };
  selectedSubtitleId?: number;
  onQualitiesLoaded?: (qualities: QualityLevel[]) => void;
  onSubtitlesLoaded?: (subtitles: SubtitleTrack[]) => void;
  onAudioTracksLoaded?: (audioTracks: AudioTrack[]) => void;
  fallbackIframeUrl?: string;
  isPlaying?: boolean;
  onTogglePlay?: (playing: boolean) => void;
  customSubtitle?: { url: string; label: string; lang?: string } | null;
  onModeChange?: (mode: "native" | "iframe") => void;
  server?: string;
  reloadKey?: number;
}

export const NativeHlsPlayer = memo(function NativeHlsPlayer({
  mediaType = "movie",
  mediaId,
  season = 1,
  episode = 1,
  directSrc,
  poster,
  title,
  startProgress = 0,
  onProgress,
  onEnded,
  autoPlay = true,
  playbackRate = 1,
  subtitleSettings,
  selectedSubtitleId = -1,
  onQualitiesLoaded,
  onSubtitlesLoaded,
  onAudioTracksLoaded,
  fallbackIframeUrl,
  isPlaying: externalIsPlaying,
  onTogglePlay,
  customSubtitle,
  onModeChange,
  server = "auto",
  reloadKey = 0,
}: NativeHlsPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [streamUrl, setStreamUrl] = useState<string | null>(directSrc || null);
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [qualities, setQualities] = useState<QualityLevel[]>([]);
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([]);
  const [activeQuality, setActiveQuality] = useState<number>(-1); // -1 = Auto
  const [useIframeFallback, setUseIframeFallback] = useState(!directSrc);

  const [isLoading, setIsLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Unconditionally destroy Hls and its Web Worker thread upon unmounting
  useEffect(() => {
    return () => {
      if (hlsRef.current) {
        try { hlsRef.current.destroy(); } catch {}
        hlsRef.current = null;
      }
    };
  }, []);

  // Source 1 (AnimePlay/Megaplay) Click-to-Play protection.
  // If reloadKey > 0, the user just clicked Reload as their gesture, so skip re-locking.
  const isAnimePlaySource =
    mediaType === "anime" &&
    (server === "animeplay" ||
      server === "animesub" ||
      (fallbackIframeUrl?.includes("megaplay.buzz") ?? false));

  const [isClickUnlocked, setIsClickUnlocked] = useState(!isAnimePlaySource || reloadKey > 0);
  const [liveIframeUrl, setLiveIframeUrl] = useState(
    !isAnimePlaySource || reloadKey > 0 ? (fallbackIframeUrl || "") : ""
  );
  // Start deterministic on SSR & initial client render to avoid hydration mismatch.
  const [isOriginReady, setIsOriginReady] = useState(false);
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const iframeLoadedRef = useRef(false);
  const iframeMountedAtRef = useRef<number>(0);
  const loadWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const megaProbeRef = useRef({ hasDuration: false, hasProgress: false });
  const megaHealCountRef = useRef(0);
  const [isMegaHealing, setIsMegaHealing] = useState(false);

  // Reset auto-recovery state whenever the target URL or explicit reloadKey changes
  useEffect(() => {
    setAutoRetryCount(0);
    setIframeLoaded(false);
    setIsMegaHealing(false);
    iframeLoadedRef.current = false;
    megaProbeRef.current = { hasDuration: false, hasProgress: false };
    megaHealCountRef.current = 0;
    if (loadWatchdogRef.current) {
      clearTimeout(loadWatchdogRef.current);
      loadWatchdogRef.current = null;
    }
  }, [fallbackIframeUrl, reloadKey]);

  // Pre-warm embed origin in Chromium's cross-site iframe partition so the first
  // iframe navigation never hits a cold DNS/TLS/QUIC reset or connection lost error.
  useEffect(() => {
    if (!fallbackIframeUrl) {
      setIsOriginReady(true);
      return;
    }

    preconnectEmbedOrigins([fallbackIframeUrl]);

    const forceWarm = reloadKey > 0 || autoRetryCount > 0;
    if (!forceWarm && isOriginWarmed(fallbackIframeUrl)) {
      setIsOriginReady(true);
      return;
    }

    let cancelled = false;
    setIsOriginReady(false);
    warmEmbedOrigin(fallbackIframeUrl, { force: forceWarm }).then(() => {
      if (!cancelled) setIsOriginReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [fallbackIframeUrl, reloadKey, autoRetryCount]);

  // Automatic silent self-healing: if the mounted iframe hangs without firing onLoad
  // within 7.5s, re-warm the origin and remount automatically (up to 2 retries).
  useEffect(() => {
    const shouldMountIframe =
      useIframeFallback &&
      Boolean(fallbackIframeUrl) &&
      (!isAnimePlaySource || isClickUnlocked) &&
      isOriginReady;

    if (!shouldMountIframe) return;

    iframeMountedAtRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    setIframeLoaded(false);
    iframeLoadedRef.current = false;

    if (loadWatchdogRef.current) {
      clearTimeout(loadWatchdogRef.current);
      loadWatchdogRef.current = null;
    }

    if (autoRetryCount >= 2) return;

    loadWatchdogRef.current = setTimeout(() => {
      loadWatchdogRef.current = null;
      if (iframeLoadedRef.current) return;
      if (fallbackIframeUrl) {
        invalidateOriginWarmup(fallbackIframeUrl);
      }
      setAutoRetryCount((c) => (c < 2 ? c + 1 : c));
    }, 7500);

    return () => {
      if (loadWatchdogRef.current) {
        clearTimeout(loadWatchdogRef.current);
        loadWatchdogRef.current = null;
      }
    };
  }, [useIframeFallback, fallbackIframeUrl, isAnimePlaySource, isClickUnlocked, isOriginReady, autoRetryCount]);

  const maxAutoRetries = isAnimePlaySource ? 3 : 2;
  const triggerSilentAutoRetry = useCallback(() => {
    if (autoRetryCount >= maxAutoRetries) return;
    if (fallbackIframeUrl) {
      invalidateOriginWarmup(fallbackIframeUrl);
    }
    setIframeLoaded(false);
    setIsOriginReady(false);
    setTimeout(() => {
      setAutoRetryCount((c) => (c < maxAutoRetries ? c + 1 : c));
    }, 250);
  }, [autoRetryCount, maxAutoRetries, fallbackIframeUrl]);

  // ── Source 1 (MegaPlay) silent self-heal for Error Code 232011 ─────────
  // MegaPlay occasionally boots with a dead/blocked initial stream (JW Player
  // Error 232011) even though the iframe HTML fired onLoad normally.
  // MegaPlay's handle-bridge responds to { cmd: "GET_TIME" } with its live
  // { event: "CURRENT_TIME", time, duration }. If duration stays 0 (manifest
  // failed) or playback never advances past 1.5s during initial startup, we
  // silently reload the iframe (and rotate MegaPlay's CDN param on subsequent
  // attempts) so the error self-heals automatically without manual reload.
  useEffect(() => {
    if (!useIframeFallback || !isAnimePlaySource || !isClickUnlocked || !iframeLoaded) return;

    megaProbeRef.current = { hasDuration: false, hasProgress: false };

    const ping = () => {
      try {
        iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ cmd: "GET_TIME" }), "*");
      } catch {}
    };
    ping();
    const pingTimer = setInterval(ping, 800);

    const heal = () => {
      if (megaHealCountRef.current >= 3) {
        setIsMegaHealing(false);
        return;
      }
      megaHealCountRef.current += 1;
      setIsMegaHealing(true);
      if (fallbackIframeUrl) {
        invalidateOriginWarmup(fallbackIframeUrl);
      }
      iframeLoadedRef.current = false;
      setIframeLoaded(false);
      setIsOriginReady(false);
      setTimeout(() => {
        setAutoRetryCount((c) => c + 1);
      }, 200);
    };

    // Manifest never loaded (duration === 0 after 6s) -> silent reload
    const deadTimer = setTimeout(() => {
      if (!megaProbeRef.current.hasDuration) heal();
    }, 6000);

    // Duration loaded or frame froze on startup (Error 232011 on first segment) -> silent reload
    const stallTimer = setTimeout(() => {
      if (
        megaProbeRef.current.hasDuration &&
        !megaProbeRef.current.hasProgress &&
        megaHealCountRef.current < 2
      ) {
        heal();
      } else {
        setIsMegaHealing(false);
      }
    }, 10500);

    return () => {
      clearInterval(pingTimer);
      clearTimeout(deadTimer);
      clearTimeout(stallTimer);
    };
  }, [useIframeFallback, isAnimePlaySource, isClickUnlocked, iframeLoaded, fallbackIframeUrl, autoRetryCount]);

  const lastSourceKeyRef = useRef(`${server}-${mediaId}-${episode}`);
  useEffect(() => {
    const currentKey = `${server}-${mediaId}-${episode}`;
    if (lastSourceKeyRef.current !== currentKey) {
      lastSourceKeyRef.current = currentKey;
      if (isAnimePlaySource) {
        setIsClickUnlocked(false);
        setLiveIframeUrl("");
      } else {
        setIsClickUnlocked(true);
        setLiveIframeUrl(fallbackIframeUrl || "");
      }
    } else {
      if (!isAnimePlaySource || isClickUnlocked) {
        if (fallbackIframeUrl && liveIframeUrl !== fallbackIframeUrl) {
          setLiveIframeUrl(fallbackIframeUrl);
        }
      }
    }
  }, [server, mediaId, episode, isAnimePlaySource, isClickUnlocked, fallbackIframeUrl, liveIframeUrl]);

  const handleClickUnlock = useCallback((e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setIsClickUnlocked(true);
    if (fallbackIframeUrl) {
      setLiveIframeUrl(fallbackIframeUrl);
    }
  }, [fallbackIframeUrl]);

  // ── Step 1: Immediate Direct / Iframe Source Selection ──
  useEffect(() => {
    if (directSrc) {
      setStreamUrl(directSrc);
      setUseIframeFallback(false);
      setIsLoading(false);
      return;
    }

    // Default to clean embed iframe immediately (bypassing slow direct HLS scraping)
    setUseIframeFallback(true);
    setIsLoading(false);
  }, [directSrc]);

  // ── Step 2: Initialize HLS.js (lazily loaded) or Native Playback ──
  useEffect(() => {
    const video = videoRef.current;
    if (useIframeFallback || !streamUrl) {
      if (hlsRef.current) {
        try { hlsRef.current.destroy(); } catch {}
        hlsRef.current = null;
      }
      return;
    }
    if (!video) return;

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch {}
      hlsRef.current = null;
    }

    const setupHls = async () => {
      try {
        const { default: HlsLib } = await import("hls.js");
        if (cancelled) return;

        if (HlsLib.isSupported()) {
          const hls = new HlsLib({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 90,
            maxBufferLength: 60,
            maxMaxBufferLength: 120,
          });

          hlsRef.current = hls;
          hls.loadSource(streamUrl);
          hls.attachMedia(video);

          hls.on(HlsLib.Events.MANIFEST_PARSED, (_, data) => {
            if (cancelled) return;
            setIsLoading(false);

            // Quality levels
            const mappedQualities: QualityLevel[] = data.levels.map((lvl, index) => ({
              id: index,
              height: lvl.height,
              label: lvl.height ? `${lvl.height}p` : `Level ${index + 1}`,
              bitrate: lvl.bitrate,
            }));
            setQualities(mappedQualities);
            if (onQualitiesLoaded) onQualitiesLoaded(mappedQualities);

            // Audio tracks
            if (hls.audioTracks && hls.audioTracks.length > 0) {
              const mappedAudio: AudioTrack[] = hls.audioTracks.map((t, index) => ({
                id: index,
                label: t.name || t.lang || `Audio ${index + 1}`,
                lang: t.lang || "und",
              }));
              setAudioTracks(mappedAudio);
              if (onAudioTracksLoaded) onAudioTracksLoaded(mappedAudio);
            }

            // Subtitle tracks in manifest
            if (hls.subtitleTracks && hls.subtitleTracks.length > 0) {
              const mappedSubs: SubtitleTrack[] = hls.subtitleTracks.map((s, index) => ({
                id: index,
                label: s.name || s.lang || `Subtitle ${index + 1}`,
                lang: s.lang || "und",
              }));
              setSubtitles((prev) => (prev.length > 0 ? prev : mappedSubs));
              if (onSubtitlesLoaded) onSubtitlesLoaded(mappedSubs);
            }

            if (startProgress > 0) {
              video.currentTime = startProgress;
            }

            if (autoPlay) {
              video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
            }
          });

          hls.on(HlsLib.Events.ERROR, (_, data) => {
            if (data.fatal) {
              switch (data.type) {
                case HlsLib.ErrorTypes.NETWORK_ERROR:
                  hls.startLoad();
                  break;
                case HlsLib.ErrorTypes.MEDIA_ERROR:
                  hls.recoverMediaError();
                  break;
                default:
                  hls.destroy();
                  // Graceful fallback to sandbox iframe
                  setUseIframeFallback(true);
                  setIsLoading(false);
                  break;
              }
            }
          });
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = streamUrl;
          video.addEventListener("loadedmetadata", () => {
            if (cancelled) return;
            setIsLoading(false);
            if (startProgress > 0) video.currentTime = startProgress;
            if (autoPlay) video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
          });
        } else {
          setUseIframeFallback(true);
          setIsLoading(false);
        }
      } catch {
        if (!cancelled) {
          setUseIframeFallback(true);
          setIsLoading(false);
        }
      }
    };

    void setupHls();

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [streamUrl, useIframeFallback, autoPlay, startProgress, onQualitiesLoaded, onSubtitlesLoaded, onAudioTracksLoaded]);

  // ── Sync Playback Rate ──
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // ── Sync External Play State ──
  useEffect(() => {
    if (externalIsPlaying === undefined || !videoRef.current) return;
    if (externalIsPlaying && videoRef.current.paused) {
      videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
    } else if (!externalIsPlaying && !videoRef.current.paused) {
      videoRef.current.pause();
      setIsPlaying(false);
    }
  }, [externalIsPlaying]);

  // ── Sync Native Video Controls Fullscreen with Cinema Container ──
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const getTargetContainer = () => {
      return (
        video.closest('[data-cinema-player="true"]') ||
        video.closest('.fixed.inset-0') ||
        document.documentElement
      ) as HTMLElement;
    };

    const originalRequestFullscreen = video.requestFullscreen?.bind(video);
    const customFullscreen = function (this: HTMLVideoElement, options?: FullscreenOptions) {
      const target = getTargetContainer();
      if (target.requestFullscreen) return target.requestFullscreen(options);
      if ((target as any).webkitRequestFullscreen) return (target as any).webkitRequestFullscreen();
      if ((target as any).mozRequestFullScreen) return (target as any).mozRequestFullScreen();
      if ((target as any).msRequestFullscreen) return (target as any).msRequestFullscreen();
      return originalRequestFullscreen ? originalRequestFullscreen(options) : Promise.resolve();
    };

    try {
      video.requestFullscreen = customFullscreen;
      (video as any).webkitRequestFullscreen = customFullscreen;
      (video as any).mozRequestFullScreen = customFullscreen;
      (video as any).msRequestFullscreen = customFullscreen;
    } catch {}

    return () => {
      if (originalRequestFullscreen) {
        try {
          video.requestFullscreen = originalRequestFullscreen;
        } catch {}
      }
    };
  }, [useIframeFallback, streamUrl]);

  // ── Time & Progress Updates ──
  const handleTimeUpdate = useCallback(() => {
    if (!videoRef.current) return;
    const cur = videoRef.current.currentTime;
    const dur = videoRef.current.duration || 0;
    setCurrentTime(cur);
    setDuration(dur);
    if (onProgress) onProgress(cur, dur);
  }, [onProgress]);

  useEffect(() => {
    if (onModeChange) {
      onModeChange(mediaType === "anime" || useIframeFallback ? "iframe" : "native");
    }
  }, [mediaType, useIframeFallback, onModeChange]);

  // ── Track EmbedMaster / Iframe Playback State to Detect Internal "Next Episode" Clicks ──
  const hasEmbedBootedRef = useRef(false);
  const lastEmbedTimeRef = useRef(0);
  const embedDurationRef = useRef(0);
  const rawIframeUrl = liveIframeUrl || fallbackIframeUrl;
  // On MegaPlay silent retries:
  // attempt 0 -> default URL, attempt 1 -> fresh reload of default URL (same as manual Reload),
  // attempt 2 -> ?s=tcdn, attempt 3 -> ?s=bcdn (MegaPlay's built-in alternate CDNs).
  const retryAdjustedIframeUrl = (() => {
    if (!rawIframeUrl) return rawIframeUrl;
    if (!isAnimePlaySource || !rawIframeUrl.includes("megaplay.buzz") || autoRetryCount <= 1) {
      return rawIframeUrl;
    }
    const cdnParam = autoRetryCount === 2 ? "tcdn" : "bcdn";
    try {
      const u = new URL(rawIframeUrl);
      u.searchParams.set("s", cdnParam);
      return u.toString();
    } catch {
      const sep = rawIframeUrl.includes("?") ? "&" : "?";
      return `${rawIframeUrl}${sep}s=${cdnParam}`;
    }
  })();
  const effectiveIframeUrl =
    retryAdjustedIframeUrl && retryAdjustedIframeUrl.includes("embedmaster.link/") && customSubtitle?.url
      ? `${retryAdjustedIframeUrl}${retryAdjustedIframeUrl.includes("?") ? "&" : "?"}sub_url[]=${encodeURIComponent(
          customSubtitle.url
        )}&sub_label[]=${encodeURIComponent(customSubtitle.label || "Custom Subtitle")}`
      : retryAdjustedIframeUrl;

  useEffect(() => {
    hasEmbedBootedRef.current = false;
    lastEmbedTimeRef.current = 0;
    embedDurationRef.current = 0;
  }, [effectiveIframeUrl, mediaId, season, episode, server]);

  useEffect(() => {
    if (!useIframeFallback || mediaType === "movie") return;

    const handleEmbedMessage = (e: MessageEvent) => {
      if (!e.data) return;
      let data = e.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== "object") return;

      // MegaPlay (Source 1) handle-bridge health probe reply
      if (
        data.event === "CURRENT_TIME" &&
        iframeRef.current?.contentWindow &&
        e.source === iframeRef.current.contentWindow
      ) {
        const dur = Number(data.duration) || 0;
        const t = Number(data.time) || 0;
        if (dur > 0) {
          megaProbeRef.current.hasDuration = true;
          embedDurationRef.current = dur;
          setIsMegaHealing(false);
        }
        if (dur > 0 && t >= 1.5) {
          megaProbeRef.current.hasProgress = true;
          hasEmbedBootedRef.current = true;
          lastEmbedTimeRef.current = t;
        }
        return;
      }

      // Source 1 (EmbedMaster) emits { source: "embedmaster_player", event: "...", info: ... }
      if (data.source === "embedmaster_player") {
        const evt = String(data.event || "");
        if (evt === "play" || evt === "duration") {
          hasEmbedBootedRef.current = true;
        }
        if (evt === "duration" && typeof data.info === "number" && data.info > 0) {
          embedDurationRef.current = data.info;
        }
        if (evt === "time" && typeof data.info === "number") {
          const t = data.info;
          if (t > 2) {
            hasEmbedBootedRef.current = true;
          }
          // If the user was near the end of the episode and the iframe reset to 0 on a new episode
          const prevT = lastEmbedTimeRef.current;
          const dur = embedDurationRef.current;
          if (
            prevT > 120 &&
            ((dur > 0 && prevT >= Math.max(dur * 0.85, dur - 180)) || prevT > 900) &&
            t >= 0 &&
            t < 10
          ) {
            lastEmbedTimeRef.current = 0;
            window.dispatchEvent(new CustomEvent("cinestream:iframe-next-episode"));
            if (onEnded) onEnded();
            return;
          }
          lastEmbedTimeRef.current = t;
        }
        if (evt === "ended") {
          window.dispatchEvent(new CustomEvent("cinestream:iframe-next-episode"));
          if (onEnded) onEnded();
        }
      }
    };

    window.addEventListener("message", handleEmbedMessage);
    return () => window.removeEventListener("message", handleEmbedMessage);
  }, [useIframeFallback, mediaType, onEnded]);

  // ── Fallback Iframe Mode ──
  if (useIframeFallback && fallbackIframeUrl) {
    if (isAnimePlaySource && !isClickUnlocked) {
      return (
        <button
          type="button"
          onClick={handleClickUnlock}
          aria-label="Start playback"
          className="w-full h-full relative bg-black flex items-center justify-center overflow-hidden select-none cursor-pointer group border-0 p-0 text-left appearance-none outline-none focus:outline-none touch-manipulation z-20"
        >
          {/* Poster backdrop with blur and dark gradient */}
          {poster && (
            <div
              className="absolute inset-0 bg-cover bg-center blur-md opacity-30 scale-105 transition-transform duration-700 pointer-events-none"
              style={{ backgroundImage: `url(${poster})` }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/70 to-black/90 pointer-events-none" />

          {/* Ambient glow */}
          <div className="absolute w-72 h-72 rounded-full bg-primary/25 blur-3xl pointer-events-none animate-pulse" />

          {/* Center Play Button & Title */}
          <div className="relative z-10 flex flex-col items-center justify-center gap-5 p-8 rounded-3xl bg-zinc-950/70 border border-white/10 group-hover:border-primary/50 backdrop-blur-xl shadow-[0_25px_60px_rgba(0,0,0,0.9)] group-hover:scale-105 active:scale-95 transition-all duration-300 pointer-events-none">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-gradient-to-tr from-primary to-violet-500 flex items-center justify-center shadow-2xl shadow-primary/50 group-hover:shadow-primary/70 group-hover:scale-110 transition-all duration-300 ring-4 ring-white/10">
              <Play className="w-10 h-10 sm:w-12 sm:h-12 text-white fill-white ml-1.5 transition-transform duration-200" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-lg sm:text-xl font-black text-white tracking-wide group-hover:text-primary transition-colors">
                Click to Play
              </h3>
              <p className="text-xs text-white/50 font-medium">
                Tap anywhere to start stream
              </p>
            </div>
          </div>
        </button>
      );
    }

    return (
      <div
        className="absolute inset-0 w-full h-full bg-black flex items-center justify-center overflow-hidden"
        style={{ width: "100%", height: "100%" }}
      >
        {effectiveIframeUrl && isOriginReady ? (
          <>
            <iframe
              key={`${effectiveIframeUrl}-${autoRetryCount}`}
              ref={iframeRef}
              src={effectiveIframeUrl}
              width="100%"
              height="100%"
              frameBorder={0}
              className="w-full h-full border-0 block pointer-events-auto"
              style={{ width: "100%", height: "100%", minWidth: "100%", minHeight: "100%", border: 0 }}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen *; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="origin"
              title={title || "Video Stream"}
              onError={() => {
                triggerSilentAutoRetry();
              }}
              onLoad={(e) => {
                // Detect instant chrome-error://chromewebdata/ load on cold connection reset (<75ms)
                const now = typeof performance !== "undefined" ? performance.now() : Date.now();
                const elapsed = now - (iframeMountedAtRef.current || now);
                if (autoRetryCount === 0 && elapsed >= 0 && elapsed < 75) {
                  triggerSilentAutoRetry();
                  return;
                }

                if (loadWatchdogRef.current) {
                  clearTimeout(loadWatchdogRef.current);
                  loadWatchdogRef.current = null;
                }
                iframeLoadedRef.current = true;
                setIframeLoaded(true);

                // If the embedded player had already booted and been playing this episode,
                // a subsequent top-level iframe load means the user clicked the source's
                // internal "Next episode" button. Advance Cine-Stream to stay in sync.
                if (mediaType !== "movie" && hasEmbedBootedRef.current && lastEmbedTimeRef.current > 30) {
                  hasEmbedBootedRef.current = false;
                  lastEmbedTimeRef.current = 0;
                  window.dispatchEvent(new CustomEvent("cinestream:iframe-next-episode"));
                  if (onEnded) onEnded();
                  return;
                }

                const iframe = e.currentTarget;
                if (iframe?.contentWindow) {
                  const doc = typeof document !== "undefined" ? (document as any) : {};
                  const isFull = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement);
                  const sendSync = () => {
                    try {
                      iframe.contentWindow?.postMessage({ megaFullscreenState: isFull }, "*");
                      iframe.contentWindow?.postMessage(JSON.stringify({ megaFullscreenState: isFull }), "*");
                      iframe.contentWindow?.postMessage({ command: isFull ? "enterFullscreen" : "exitFullscreen" }, "*");
                      iframe.contentWindow?.postMessage(JSON.stringify({ command: isFull ? "enterFullscreen" : "exitFullscreen" }), "*");
                      iframe.contentWindow?.postMessage({ type: isFull ? "enterFullscreen" : "exitFullscreen" }, "*");
                      iframe.contentWindow?.postMessage({ event: isFull ? "fullscreen_on" : "fullscreen_off" }, "*");
                    } catch {}
                  };
                  sendSync();
                  setTimeout(sendSync, 300);
                  setTimeout(sendSync, 1000);
                  setTimeout(sendSync, 2500);
                  setTimeout(sendSync, 5000);
                }
              }}
            />
            {(!iframeLoaded || isMegaHealing) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 pointer-events-none z-10">
                <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                <span className="text-[11px] font-bold uppercase tracking-widest text-white/60">
                  {autoRetryCount > 0 || isMegaHealing ? "Reconnecting to stream..." : "Connecting to stream..."}
                </span>
              </div>
            )}
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-black">
            <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/50">
              {autoRetryCount > 0 ? "Reconnecting to stream..." : "Connecting to stream..."}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Subtitle styling rules
  const fontSizeMap: Record<string, string> = {
    small: "text-xs md:text-sm",
    medium: "text-sm md:text-lg",
    large: "text-base md:text-2xl",
  };

  const currentFontSize = subtitleSettings?.fontSize ? fontSizeMap[subtitleSettings.fontSize] || "text-base" : "text-base";
  const currentFontColor = subtitleSettings?.fontColor || "#FFFFFF";
  const currentBgColor = subtitleSettings?.bgColor || "#000000";
  const currentBgOpacity = subtitleSettings?.bgOpacity !== undefined ? subtitleSettings.bgOpacity / 100 : 0.6;

  return (
    <div className="w-full h-full relative bg-black select-none overflow-hidden flex items-center justify-center">
      <video
        ref={videoRef}
        controls
        poster={poster}
        playsInline
        crossOrigin="anonymous"
        className="w-full h-full object-contain"
        onTimeUpdate={handleTimeUpdate}
        onPlay={() => {
          setIsPlaying(true);
          if (onTogglePlay) onTogglePlay(true);
        }}
        onPause={() => {
          setIsPlaying(false);
          if (onTogglePlay) onTogglePlay(false);
        }}
        onEnded={() => {
          setIsPlaying(false);
          if (onEnded) onEnded();
        }}
        onWaiting={() => setIsLoading(true)}
        onPlaying={() => setIsLoading(false)}
      >
        {/* Custom OpenSubtitles Track */}
        {customSubtitle?.url && (
          <track
            key="custom-opensubtitles"
            kind="subtitles"
            label={customSubtitle.label || "OpenSubtitles"}
            srcLang={customSubtitle.lang || "en"}
            src={customSubtitle.url}
            default
          />
        )}

        {/* Render WebVTT subtitle tracks */}
        {subtitles.map((sub) =>
          sub.url ? (
            <track
              key={sub.id || sub.lang}
              kind="subtitles"
              label={sub.label}
              srcLang={sub.lang}
              src={sub.url}
              default={!customSubtitle?.url && (sub.lang === "en" || sub.id === 1)}
            />
          ) : null
        )}
      </video>

      {/* Loading Spinner */}
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-xs pointer-events-none z-20">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="w-12 h-12 text-primary animate-spin drop-shadow-xl" />
            <span className="text-xs font-bold text-white/90 tracking-widest uppercase">
              Loading Stream...
            </span>
          </div>
        </div>
      )}

      {/* Error View */}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/85 z-30 p-6">
          <div className="text-center max-w-md space-y-4">
            <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
            <p className="text-white text-sm font-medium">{error}</p>
          </div>
        </div>
      )}
    </div>
  );
});
