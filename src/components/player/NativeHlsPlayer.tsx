"use client";

import { useEffect, useRef, useState, useCallback, useMemo, memo } from "react";
import type Hls from "hls.js";
import {
  Loader2,
  AlertCircle,
  Play,
  RotateCcw,
  SkipForward,
  Server,
  WifiOff,
  Wifi,
  X,
  AlertTriangle,
} from "lucide-react";
import { useEmbedConnection } from "@/hooks/useEmbedConnection";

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
  alternateIframeUrls?: readonly string[];
  isPlaying?: boolean;
  onTogglePlay?: (playing: boolean) => void;
  customSubtitle?: { url: string; label: string; lang?: string } | null;
  onModeChange?: (mode: "native" | "iframe") => void;
  server?: string;
  sourceName?: string;
  reloadKey?: number;
  autoUnlock?: boolean;
  onNextSource?: () => void;
  onOpenSources?: () => void;
}

function appendCustomSubtitleParam(
  url: string,
  customSubtitle?: { url: string; label: string; lang?: string } | null
): string {
  if (!url || !customSubtitle?.url) {
    return url;
  }
  const sep = url.includes("?") ? "&" : "?";
  if (url.includes("embedmaster.link/")) {
    return `${url}${sep}sub_url[]=${encodeURIComponent(customSubtitle.url)}&sub_label[]=${encodeURIComponent(
      customSubtitle.label || "Custom Subtitle"
    )}`;
  }
  if (url.includes("vidora.ac/")) {
    return `${url}${sep}sub_url=${encodeURIComponent(customSubtitle.url)}&sub_label=${encodeURIComponent(
      customSubtitle.label || "External Subtitle"
    )}`;
  }
  return url;
}

function buildMegaPlayAlternates(
  primaryUrl: string | undefined,
  mediaId: number | string | undefined,
  episode: number
): string[] {
  if (!primaryUrl || !primaryUrl.includes("megaplay.buzz")) return [];
  const alts: string[] = [];
  const addWithParam = (cdn: string) => {
    try {
      const u = new URL(primaryUrl);
      u.searchParams.set("s", cdn);
      alts.push(u.toString());
    } catch {
      const sep = primaryUrl.includes("?") ? "&" : "?";
      alts.push(`${primaryUrl}${sep}s=${cdn}`);
    }
  };
  addWithParam("tcdn");
  addWithParam("bcdn");
  const numericAni = mediaId ? String(mediaId).replace(/\D/g, "") : "";
  if (numericAni && !primaryUrl.includes(`/stream/ani/${numericAni}/`)) {
    alts.push(`https://megaplay.buzz/stream/ani/${numericAni}/${episode}/sub`);
  }
  return alts;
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
  alternateIframeUrls,
  isPlaying: externalIsPlaying,
  onTogglePlay,
  customSubtitle,
  onModeChange,
  server = "auto",
  sourceName,
  reloadKey = 0,
  autoUnlock = false,
  onNextSource,
  onOpenSources,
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
        try {
          hlsRef.current.destroy();
        } catch {}
        hlsRef.current = null;
      }
    };
  }, []);

  // Source 1 (AnimePlay/MegaPlay) Click-to-Play protection so browser autoplay policy
  // receives a user gesture on first visit. Never re-locks on manual Reload.
  const isAnimePlaySource =
    mediaType === "anime" &&
    (server === "animeplay" ||
      server === "animesub" ||
      (fallbackIframeUrl?.includes("megaplay.buzz") ?? false));

  const [isClickUnlocked, setIsClickUnlocked] = useState(!isAnimePlaySource || autoUnlock);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Stabilize callback/config props via refs so parent re-renders never tear down HLS.js
  const startProgressRef = useRef(startProgress);
  startProgressRef.current = startProgress;
  const autoPlayRef = useRef(autoPlay);
  autoPlayRef.current = autoPlay;
  const effectivePrimaryUrlRef = useRef("");
  const onQualitiesLoadedRef = useRef(onQualitiesLoaded);
  onQualitiesLoadedRef.current = onQualitiesLoaded;
  const onSubtitlesLoadedRef = useRef(onSubtitlesLoaded);
  onSubtitlesLoadedRef.current = onSubtitlesLoaded;
  const onAudioTracksLoadedRef = useRef(onAudioTracksLoaded);
  onAudioTracksLoadedRef.current = onAudioTracksLoaded;

  // Reset Click-to-Play lock ONLY when the actual source/media/episode identity changes
  const sourceIdentity = `${mediaType}:${mediaId ?? ""}:${season}:${episode}:${server}`;
  const lastSourceIdentityRef = useRef(sourceIdentity);
  useEffect(() => {
    if (lastSourceIdentityRef.current !== sourceIdentity) {
      lastSourceIdentityRef.current = sourceIdentity;
      setIsClickUnlocked(!isAnimePlaySource || autoUnlock);
    }
  }, [sourceIdentity, isAnimePlaySource, autoUnlock]);

  // If user clicks Reload while on Click-to-Play, treat that click as their gesture
  const prevReloadKeyForUnlockRef = useRef(reloadKey);
  useEffect(() => {
    if (reloadKey !== prevReloadKeyForUnlockRef.current) {
      prevReloadKeyForUnlockRef.current = reloadKey;
      if (isAnimePlaySource && !isClickUnlocked) {
        setIsClickUnlocked(true);
      }
    }
  }, [reloadKey, isAnimePlaySource, isClickUnlocked]);

  // Build effective primary + alternate URLs (preserving custom subtitles for EmbedMaster
  // and automatic CDN mirror rotation for MegaPlay)
  const effectivePrimaryUrl = useMemo(
    () => appendCustomSubtitleParam(fallbackIframeUrl || "", customSubtitle),
    [fallbackIframeUrl, customSubtitle]
  );
  effectivePrimaryUrlRef.current = effectivePrimaryUrl;

  const effectiveAlternates = useMemo(() => {
    const list: string[] = [];
    if (alternateIframeUrls) {
      for (const alt of alternateIframeUrls) {
        if (alt) list.push(appendCustomSubtitleParam(alt, customSubtitle));
      }
    }
    if (isAnimePlaySource && fallbackIframeUrl) {
      for (const megaAlt of buildMegaPlayAlternates(fallbackIframeUrl, mediaId, episode)) {
        if (!list.includes(megaAlt)) list.push(megaAlt);
      }
    }
    return list;
  }, [alternateIframeUrls, customSubtitle, isAnimePlaySource, fallbackIframeUrl, mediaId, episode]);

  // Track EmbedMaster / Iframe Playback State to Detect Internal "Next Episode" Clicks
  const hasEmbedBootedRef = useRef(false);
  const lastEmbedTimeRef = useRef(0);
  const embedDurationRef = useRef(0);
  const megaProbeRef = useRef({ hasDuration: false, hasProgress: false, receivedReply: false });

  const handleCleanIframeLoad = useCallback(
    (_iframe: HTMLIFrameElement) => {
      // If the embedded player had already booted and been playing this episode,
      // a subsequent top-level iframe load means the user clicked the source's
      // internal "Next episode" button. Advance Cine-Stream to stay in sync.
      if (mediaType !== "movie" && hasEmbedBootedRef.current && lastEmbedTimeRef.current > 30) {
        hasEmbedBootedRef.current = false;
        lastEmbedTimeRef.current = 0;
        window.dispatchEvent(new CustomEvent("cinestream:iframe-next-episode"));
        if (onEnded) onEnded();
      }
    },
    [mediaType, onEnded]
  );

  // Shared, race-free iframe connection lifecycle hook (zero false-alarm disconnects)
  const connection = useEmbedConnection({
    url: effectivePrimaryUrl,
    alternateUrls: effectiveAlternates,
    sourceKey: sourceIdentity,
    enabled: useIframeFallback && Boolean(effectivePrimaryUrl) && (!isAnimePlaySource || isClickUnlocked),
    reloadSignal: reloadKey,
    sourceName: sourceName || "This source",
    onCleanLoad: handleCleanIframeLoad,
  });

  // Reset per-source playback tracking whenever source, episode, or primary URL changes
  useEffect(() => {
    hasEmbedBootedRef.current = false;
    lastEmbedTimeRef.current = 0;
    embedDurationRef.current = 0;
    megaProbeRef.current = { hasDuration: false, hasProgress: false, receivedReply: false };
  }, [sourceIdentity, effectivePrimaryUrl]);

  // Passive MegaPlay bridge listener (never auto-reloads or kills a running/loading stream)
  useEffect(() => {
    if (
      !useIframeFallback ||
      !isAnimePlaySource ||
      !isClickUnlocked ||
      connection.status !== "ready"
    ) {
      return;
    }

    megaProbeRef.current = { hasDuration: false, hasProgress: false, receivedReply: false };

    const ping = () => {
      if (megaProbeRef.current.hasDuration) return;
      try {
        iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ cmd: "GET_TIME" }), "*");
      } catch {}
    };
    ping();
    const pingTimer = setInterval(ping, 1500);

    // Only stop polling after 20s; never auto-reload behind the user's back
    const stopTimer = setTimeout(() => {
      clearInterval(pingTimer);
    }, 20000);

    return () => {
      clearInterval(pingTimer);
      clearTimeout(stopTimer);
    };
  }, [
    useIframeFallback,
    isAnimePlaySource,
    isClickUnlocked,
    connection.status,
    connection.iframeKey,
  ]);

  const handleClickUnlock = useCallback((e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setIsClickUnlocked(true);
  }, []);

  // ── Step 1: Immediate Direct / Iframe Source Selection ──
  useEffect(() => {
    if (directSrc) {
      setStreamUrl(directSrc);
      setUseIframeFallback(false);
      setIsLoading(false);
      return;
    }
    setUseIframeFallback(true);
    setIsLoading(false);
  }, [directSrc]);

  // ── Step 2: Initialize HLS.js (lazily loaded) or Native Playback ──
  useEffect(() => {
    const video = videoRef.current;
    if (useIframeFallback || !streamUrl) {
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {}
        hlsRef.current = null;
      }
      return;
    }
    if (!video) return;

    let cancelled = false;
    let networkRecoveries = 0;
    let mediaRecoveries = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let waitingForOnline = false;
    let onLoadedMetadata: (() => void) | null = null;
    let onWindowOnline: (() => void) | null = null;
    setIsLoading(true);
    setError(null);

    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {}
      hlsRef.current = null;
    }

    const setupHls = async () => {
      try {
        const { default: HlsLib } = await import("hls.js");
        if (cancelled) return;

        if (HlsLib.isSupported()) {
          const hls = new HlsLib({
            enableWorker: true,
            preferManagedMediaSource: true,
            lowLatencyMode: false,
            startLevel: -1,
            testBandwidth: true,
            capLevelToPlayerSize: true,
            abrEwmaDefaultEstimate: 250000,
            abrBandWidthFactor: 0.8,
            abrBandWidthUpFactor: 0.5,
            maxStarvationDelay: 4,
            maxBufferLength: 30,
            maxMaxBufferLength: 60,
            backBufferLength: 15,
            maxBufferHole: 0.3,
            nudgeOffset: 0.1,
            nudgeOnVideoHole: true,
            fragLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 10000,
                maxLoadTimeMs: 60000,
                timeoutRetry: {
                  maxNumRetry: 4,
                  retryDelayMs: 500,
                  maxRetryDelayMs: 4000,
                },
                errorRetry: {
                  maxNumRetry: 6,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 16000,
                },
              },
            },
            manifestLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 10000,
                maxLoadTimeMs: 20000,
                timeoutRetry: {
                  maxNumRetry: 3,
                  retryDelayMs: 500,
                  maxRetryDelayMs: 4000,
                },
                errorRetry: {
                  maxNumRetry: 4,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 8000,
                },
              },
            },
            playlistLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 10000,
                maxLoadTimeMs: 20000,
                timeoutRetry: {
                  maxNumRetry: 3,
                  retryDelayMs: 500,
                  maxRetryDelayMs: 4000,
                },
                errorRetry: {
                  maxNumRetry: 4,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 8000,
                },
              },
            },
          });

          hlsRef.current = hls;
          hls.loadSource(streamUrl);
          hls.attachMedia(video);

          // Resume loading immediately when connectivity returns instead of burning retries offline
          onWindowOnline = () => {
            if (cancelled || hlsRef.current !== hls) return;
            if (waitingForOnline || networkRecoveries > 0) {
              waitingForOnline = false;
              networkRecoveries = 0;
              hls.startLoad();
            }
          };
          window.addEventListener("online", onWindowOnline);

          hls.on(HlsLib.Events.MANIFEST_PARSED, (_, data) => {
            if (cancelled) return;
            networkRecoveries = 0;
            mediaRecoveries = 0;
            setIsLoading(false);

            const mappedQualities: QualityLevel[] = data.levels.map((lvl, index) => ({
              id: index,
              height: lvl.height,
              label: lvl.height ? `${lvl.height}p` : `Level ${index + 1}`,
              bitrate: lvl.bitrate,
            }));
            setQualities(mappedQualities);
            onQualitiesLoadedRef.current?.(mappedQualities);

            if (hls.audioTracks && hls.audioTracks.length > 0) {
              const mappedAudio: AudioTrack[] = hls.audioTracks.map((t, index) => ({
                id: index,
                label: t.name || t.lang || `Audio ${index + 1}`,
                lang: t.lang || "und",
              }));
              setAudioTracks(mappedAudio);
              onAudioTracksLoadedRef.current?.(mappedAudio);
            }

            if (hls.subtitleTracks && hls.subtitleTracks.length > 0) {
              const mappedSubs: SubtitleTrack[] = hls.subtitleTracks.map((s, index) => ({
                id: index,
                label: s.name || s.lang || `Subtitle ${index + 1}`,
                lang: s.lang || "und",
              }));
              setSubtitles((prev) => (prev.length > 0 ? prev : mappedSubs));
              onSubtitlesLoadedRef.current?.(mappedSubs);
            }

            if (startProgressRef.current > 0) {
              video.currentTime = startProgressRef.current;
            }

            if (autoPlayRef.current) {
              video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
            }
          });

          hls.on(HlsLib.Events.ERROR, (_, data) => {
            if (cancelled) return;
            if (data.fatal) {
              switch (data.type) {
                case HlsLib.ErrorTypes.NETWORK_ERROR:
                  if (typeof navigator !== "undefined" && navigator.onLine === false) {
                    waitingForOnline = true;
                    break;
                  }
                  if (networkRecoveries < 3) {
                    const attemptNum = networkRecoveries;
                    networkRecoveries += 1;
                    const delayMs = Math.min(1000 * Math.pow(2, attemptNum), 4000);
                    if (retryTimer) clearTimeout(retryTimer);
                    retryTimer = setTimeout(() => {
                      retryTimer = null;
                      if (!cancelled && hlsRef.current === hls) {
                        if (typeof navigator !== "undefined" && navigator.onLine === false) {
                          waitingForOnline = true;
                        } else {
                          hls.startLoad();
                        }
                      }
                    }, delayMs);
                  } else {
                    hls.destroy();
                    hlsRef.current = null;
                    if (effectivePrimaryUrlRef.current) {
                      setUseIframeFallback(true);
                    } else {
                      setError("Network error while loading stream.");
                    }
                    setIsLoading(false);
                  }
                  break;
                case HlsLib.ErrorTypes.MEDIA_ERROR:
                  if (mediaRecoveries === 0) {
                    mediaRecoveries += 1;
                    hls.recoverMediaError();
                  } else if (mediaRecoveries === 1) {
                    mediaRecoveries += 1;
                    hls.swapAudioCodec();
                    hls.recoverMediaError();
                  } else {
                    hls.destroy();
                    hlsRef.current = null;
                    if (effectivePrimaryUrlRef.current) {
                      setUseIframeFallback(true);
                    } else {
                      setError("Media decoding error during playback.");
                    }
                    setIsLoading(false);
                  }
                  break;
                default:
                  hls.destroy();
                  hlsRef.current = null;
                  if (effectivePrimaryUrlRef.current) {
                    setUseIframeFallback(true);
                  } else {
                    setError("Unable to play this stream.");
                  }
                  setIsLoading(false);
                  break;
              }
            }
          });
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = streamUrl;
          onLoadedMetadata = () => {
            if (cancelled) return;
            setIsLoading(false);
            if (startProgressRef.current > 0) video.currentTime = startProgressRef.current;
            if (autoPlayRef.current) {
              video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
            }
          };
          video.addEventListener("loadedmetadata", onLoadedMetadata);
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
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (onWindowOnline) {
        window.removeEventListener("online", onWindowOnline);
      }
      if (onLoadedMetadata && video) {
        video.removeEventListener("loadedmetadata", onLoadedMetadata);
      }
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {}
        hlsRef.current = null;
      }
    };
  }, [streamUrl, useIframeFallback]);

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
        video.closest(".fixed.inset-0") ||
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

  // ── Verified postMessage listener for active iframe ONLY ──
  useEffect(() => {
    if (!useIframeFallback) return;

    const handleEmbedMessage = (e: MessageEvent) => {
      if (!e.data) return;

      // Strictly ignore messages from anything other than our currently mounted iframe
      const currentWin = iframeRef.current?.contentWindow;
      if (!currentWin || e.source !== currentWin) return;

      let data = e.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== "object") return;

      // MegaPlay (Source 1 Anime) handle-bridge health probe reply
      if (data.event === "CURRENT_TIME") {
        megaProbeRef.current.receivedReply = true;
        const dur = Number(data.duration) || 0;
        const t = Number(data.time) || 0;
        if (dur > 0) {
          megaProbeRef.current.hasDuration = true;
          embedDurationRef.current = dur;
          connection.reportPlaybackActive();
        }
        if (dur > 0 && t >= 1.5) {
          megaProbeRef.current.hasProgress = true;
          hasEmbedBootedRef.current = true;
          lastEmbedTimeRef.current = t;
          if (onProgress) onProgress(t, dur);
        }
        return;
      }

      // VidNest / AnimePahe explicit error or time signals
      if (data.event === "error") {
        connection.reportPlaybackWarning(
          `${sourceName || "This source"} reported a playback error. Try reloading or switching sources.`
        );
        return;
      }

      const vidTime =
        data.event === "time" && typeof data.time === "number"
          ? (data.time as number)
          : data.type === "watching-log" && typeof data.currentTime === "number"
          ? (data.currentTime as number)
          : null;
      if (vidTime !== null) {
        hasEmbedBootedRef.current = true;
        lastEmbedTimeRef.current = vidTime;
        connection.reportPlaybackActive();
        if (onProgress) onProgress(vidTime, Number(data.duration) || 0);
      }

      // Source 2 (EmbedMaster) emits { source: "embedmaster_player", event: "...", info: ... }
      if (data.source === "embedmaster_player") {
        const evt = String(data.event || "");
        if (evt === "play" || evt === "duration") {
          hasEmbedBootedRef.current = true;
          connection.reportPlaybackActive();
        }
        if (evt === "duration" && typeof data.info === "number" && data.info > 0) {
          embedDurationRef.current = data.info;
        }
        if (evt === "time" && typeof data.info === "number") {
          const t = data.info;
          if (t > 2) {
            hasEmbedBootedRef.current = true;
            connection.reportPlaybackActive();
          }
          if (onProgress) onProgress(t, embedDurationRef.current);

          if (mediaType !== "movie") {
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
          }
          lastEmbedTimeRef.current = t;
        }
        if (evt === "ended" && mediaType !== "movie") {
          window.dispatchEvent(new CustomEvent("cinestream:iframe-next-episode"));
          if (onEnded) onEnded();
        }
        if (evt === "error") {
          connection.reportPlaybackWarning(
            `${sourceName || "This source"} encountered a playback interruption.`
          );
        }
      }

      // NovusCloud episode end event
      if (data.type === "NEXT_EPISODE" && mediaType !== "movie") {
        if (onEnded) onEnded();
        return;
      }

      // VidGold / CineZo / Vidora / VidLink / Yenime / AniSrc standard PLAYER_EVENT bridge
      if (data.type === "PLAYER_EVENT" && data.data && typeof data.data === "object") {
        const pEvt = String(data.data.event || data.data.player_status || "");
        const curT =
          typeof data.data.currentTime === "number"
            ? data.data.currentTime
            : typeof data.data.player_progress === "number"
            ? data.data.player_progress
            : null;
        const durT =
          typeof data.data.duration === "number" && data.data.duration > 0
            ? data.data.duration
            : typeof data.data.player_duration === "number" && data.data.player_duration > 0
            ? data.data.player_duration
            : embedDurationRef.current;

        if (durT > 0) {
          embedDurationRef.current = durT;
        }
        if (pEvt === "play" || pEvt === "playing" || pEvt === "seeked" || pEvt === "loadedmetadata") {
          hasEmbedBootedRef.current = true;
          connection.reportPlaybackActive();
        }
        if ((pEvt === "timeupdate" || pEvt === "playing") && curT !== null) {
          if (curT > 0.5) {
            hasEmbedBootedRef.current = true;
            connection.reportPlaybackActive();
          }
          lastEmbedTimeRef.current = curT;
          if (onProgress) onProgress(curT, durT);
        }
        if ((pEvt === "ended" || pEvt === "completed") && mediaType !== "movie") {
          if (onEnded) onEnded();
        }
        if (pEvt === "error") {
          connection.reportPlaybackWarning(
            `${sourceName || "This source"} encountered a playback interruption.`
          );
        }
      }

      // VidBolt events ({ type: "ready" | "play" | "timeupdate" | "durationchange" | "ended", time, duration })
      if (
        data.type === "ready" ||
        data.type === "play" ||
        data.type === "timeupdate" ||
        data.type === "durationchange" ||
        data.type === "ended"
      ) {
        if (data.type === "durationchange" && typeof data.duration === "number" && data.duration > 0) {
          embedDurationRef.current = data.duration;
        }
        if (data.type === "ready" || data.type === "play") {
          hasEmbedBootedRef.current = true;
          connection.reportPlaybackActive();
        }
        if (data.type === "timeupdate" && typeof data.time === "number") {
          if (data.time > 0) {
            hasEmbedBootedRef.current = true;
            connection.reportPlaybackActive();
          }
          lastEmbedTimeRef.current = data.time;
          if (onProgress) onProgress(data.time, embedDurationRef.current);
        }
        if (data.type === "ended" && mediaType !== "movie") {
          if (onEnded) onEnded();
        }
      }

      // Vidarium official Events API ({ type: "vidarium", event: "ready" | "play" | "time" | "ended" | "error", ... })
      if (data.type === "vidarium") {
        const vEvt = String(data.event || "");
        const curT = typeof data.time === "number" ? data.time : null;
        const durT =
          typeof data.duration === "number" && data.duration > 0
            ? data.duration
            : embedDurationRef.current;

        if (durT > 0) {
          embedDurationRef.current = durT;
        }
        if (vEvt === "ready" || vEvt === "play" || vEvt === "seeked") {
          hasEmbedBootedRef.current = true;
          connection.reportPlaybackActive();
        }
        if (vEvt === "time" && curT !== null) {
          if (curT > 0) {
            hasEmbedBootedRef.current = true;
            connection.reportPlaybackActive();
          }
          lastEmbedTimeRef.current = curT;
          if (onProgress) onProgress(curT, durT);
        }
        if (vEvt === "ended" && mediaType !== "movie") {
          if (onEnded) onEnded();
        }
        if (vEvt === "error") {
          connection.reportPlaybackWarning(
            data.reason === "nostream"
              ? `${sourceName || "This source"} has no stream available for this title. Try another source.`
              : `${sourceName || "This source"} reported a playback error. Try reloading or switching sources.`
          );
        }
      }
    };

    window.addEventListener("message", handleEmbedMessage);
    return () => window.removeEventListener("message", handleEmbedMessage);
  }, [
    useIframeFallback,
    mediaType,
    onEnded,
    onProgress,
    sourceName,
    connection.reportPlaybackActive,
    connection.reportPlaybackWarning,
  ]);

  // ── Fallback Iframe Mode (awaiting deterministic source resolution) ──
  if (useIframeFallback && !effectivePrimaryUrl && !directSrc) {
    return (
      <div
        className="absolute inset-0 w-full h-full bg-black flex flex-col items-center justify-center gap-2.5 overflow-hidden"
        style={{ width: "100%", height: "100%" }}
      >
        <div className="w-9 h-9 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        <span className="text-[11px] font-bold uppercase tracking-widest text-white/65">
          Connecting to stream...
        </span>
      </div>
    );
  }

  // ── Fallback Iframe Mode ──
  if (useIframeFallback && effectivePrimaryUrl) {
    if (isAnimePlaySource && !isClickUnlocked) {
      return (
        <button
          type="button"
          onClick={handleClickUnlock}
          aria-label="Start playback"
          className="w-full h-full relative bg-black flex items-center justify-center overflow-hidden select-none cursor-pointer group border-0 p-0 text-left appearance-none outline-none focus:outline-none touch-manipulation z-20"
        >
          {poster && (
            <div
              className="absolute inset-0 bg-cover bg-center blur-md opacity-30 scale-105 transition-transform duration-700 pointer-events-none"
              style={{ backgroundImage: `url(${poster})` }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/70 to-black/90 pointer-events-none" />
          <div className="absolute w-72 h-72 rounded-full bg-primary/25 blur-3xl pointer-events-none animate-pulse" />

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

    const showLoadingOverlay = connection.isOverlayVisible;

    return (
      <div
        className="absolute inset-0 w-full h-full bg-black flex items-center justify-center overflow-hidden"
        style={{ width: "100%", height: "100%" }}
      >
        {connection.status === "offline" || connection.status === "error" ? (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-black via-zinc-950 to-black p-6 z-20">
            <div className="text-center max-w-md space-y-5">
              <div
                className={`w-16 h-16 mx-auto rounded-2xl flex items-center justify-center border ${
                  connection.status === "offline"
                    ? "bg-amber-500/10 border-amber-400/20 text-amber-400"
                    : "bg-rose-500/10 border-rose-400/20 text-rose-400"
                }`}
              >
                {connection.status === "offline" ? (
                  <WifiOff className="w-8 h-8" />
                ) : (
                  <AlertCircle className="w-8 h-8" />
                )}
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
                  {connection.status === "offline"
                    ? "Connection Interrupted"
                    : `${sourceName || "Source"} Unavailable`}
                </h3>
                <p className="text-xs sm:text-sm text-white/60 leading-relaxed">
                  {connection.errorMessage ||
                    "Could not connect to this streaming source. Try retrying or switching to another source."}
                </p>
              </div>

              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => connection.retry({ rotateMirror: true })}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-white text-xs font-bold border border-white/15 transition-all flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                  <span>Retry Source</span>
                </button>
                {onNextSource && (
                  <button
                    type="button"
                    onClick={onNextSource}
                    className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 active:scale-95 text-primary-foreground text-xs font-bold border border-white/15 transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Next Source</span>
                  </button>
                )}
                {onOpenSources && (
                  <button
                    type="button"
                    onClick={onOpenSources}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-white text-xs font-bold border border-white/15 transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <Server className="w-3.5 h-3.5 text-emerald-400" />
                    <span>All Sources</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {connection.shouldMountIframe && connection.activeUrl ? (
              <iframe
                key={connection.iframeKey}
                ref={iframeRef}
                src={connection.activeUrl}
                width="100%"
                height="100%"
                frameBorder={0}
                className="w-full h-full border-0 block bg-black pointer-events-auto"
                style={{
                  width: "100%",
                  height: "100%",
                  minWidth: "100%",
                  minHeight: "100%",
                  border: 0,
                  backgroundColor: "#000000",
                }}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="origin"
                title={title || "Video Stream"}
                onError={connection.handleIframeError}
                onLoad={connection.handleIframeLoad}
              />
            ) : null}

            {/* Opaque Dark Cinema Connecting Curtain (prevents white subdocument flashes & broken error frames) */}
            {showLoadingOverlay && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#050508]/95 backdrop-blur-xs pointer-events-none z-10 transition-opacity duration-300">
                <div className="w-9 h-9 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                <span className="text-[11px] font-bold uppercase tracking-widest text-white/75">
                  Connecting to stream...
                </span>
              </div>
            )}

            {/* Slow-Connection Non-Blocking Pill: Keeps the iframe live and dismissible */}
            {connection.status === "slow" && (
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-zinc-950/95 border border-white/15 backdrop-blur-xl shadow-[0_16px_40px_rgba(0,0,0,0.9)] max-w-[calc(100%-2rem)]">
                <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
                <span className="text-xs font-semibold text-white/85 whitespace-nowrap">
                  Having trouble?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => connection.retry({ rotateMirror: true })}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> Retry
                  </button>
                  {onNextSource && (
                    <button
                      type="button"
                      onClick={onNextSource}
                      className="px-2.5 py-1 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <SkipForward className="w-3 h-3" /> Next
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={connection.dismissNotices}
                    aria-label="Dismiss loading hint"
                    className="p-1 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Non-Blocking Mid-Playback Network / Stream Recovery Banner */}
            {(connection.networkNotice || connection.playbackWarning) &&
              connection.status === "ready" && (
                <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-zinc-950/95 border border-amber-400/25 backdrop-blur-xl shadow-[0_16px_40px_rgba(0,0,0,0.9)] max-w-[calc(100%-2rem)]">
                  {connection.networkNotice === "offline" ? (
                    <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : connection.networkNotice === "restored" ? (
                    <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <span className="text-xs font-semibold text-white/85">
                    {connection.networkNotice === "offline"
                      ? "Connection lost — playback may pause until back online."
                      : connection.networkNotice === "restored"
                      ? "Back online. Reload source if playback stalled."
                      : connection.playbackWarning}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => connection.retry({ rotateMirror: true })}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> Reload
                    </button>
                    {onNextSource && (
                      <button
                        type="button"
                        onClick={onNextSource}
                        className="px-2.5 py-1 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <SkipForward className="w-3 h-3" /> Next
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={connection.dismissNotices}
                      aria-label="Dismiss notice"
                      className="p-1 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
          </>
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

  const currentFontSize = subtitleSettings?.fontSize
    ? fontSizeMap[subtitleSettings.fontSize] || "text-base"
    : "text-base";
  const currentFontColor = subtitleSettings?.fontColor || "#FFFFFF";
  const currentBgColor = subtitleSettings?.bgColor || "#000000";
  const currentBgOpacity =
    subtitleSettings?.bgOpacity !== undefined ? subtitleSettings.bgOpacity / 100 : 0.6;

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
