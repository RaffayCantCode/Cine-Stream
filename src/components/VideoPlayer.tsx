"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import {
  AlertCircle,
  Check,
  Cloud,
  Server,
  Maximize2,
  Minimize2,
  ChevronDown,
  RotateCcw,
  Loader2,
  SkipForward,
  X,
  WifiOff,
  Wifi,
  AlertTriangle,
} from "lucide-react";
import { StreamingSource, getStreamingSources } from "@/lib/streaming-fetch";
import {
  fetchSourceConfig,
  orderMovieSources,
  peekCachedSourceConfig,
  SOURCE_TAG_LABELS,
  TAG_STYLES,
  type SourceTag,
} from "@/lib/streaming-config";
import {
  MOVIE_TV_EMBED_ORIGINS,
  preconnectEmbedOrigins,
} from "@/lib/embed-warmup";
import { useEmbedConnection } from "@/hooks/useEmbedConnection";

interface VideoPlayerProps {
  type: "movie" | "tv";
  id: number;
  season?: number;
  episode?: number;
  title?: string;
  startProgress?: number;
  onProgress?: (time: number) => void;
  onEpisodeChange?: (season: number, episode: number) => void;
  onVideoEnd?: () => void;
  forcedSource?: string;
  forceReloadCount?: number;
  isTheaterMode?: boolean;
  onToggleTheater?: () => void;
}

const QUALITY_STYLES: Record<StreamingSource["quality"], string> = {
  Best: "bg-emerald-400/15 text-emerald-300 border-emerald-300/25",
  Stable: "bg-violet-400/15 text-violet-300 border-violet-300/25",
  Good: "bg-cyan-400/15 text-cyan-300 border-cyan-300/25",
  Ok: "bg-amber-400/15 text-amber-300 border-amber-300/25",
  Backup: "bg-zinc-400/15 text-zinc-300 border-zinc-300/25",
};

// Per-media source key: each movie/show remembers its own preferred source independently per user
const getSourcePrefKey = (type: string, id: number, userId: string) =>
  `sv_src_${userId}_${type}_${id}`;

export function VideoPlayer({
  type,
  id,
  season,
  episode,
  title,
  startProgress,
  onProgress,
  onEpisodeChange,
  onVideoEnd,
  forcedSource,
  forceReloadCount = 0,
  isTheaterMode,
  onToggleTheater,
}: VideoPlayerProps) {
  const { data: session, status: sessionStatus } = useSession();
  const userId = session?.user?.id || "guest";
  const initialProgressRef = useRef(startProgress);
  const [sourceConfig, setSourceConfig] = useState<{ key: string; tag: SourceTag }[] | null>(null);

  useEffect(() => {
    let active = true;
    const cached = peekCachedSourceConfig();
    if (cached?.movie) {
      setSourceConfig(cached.movie);
    }
    fetchSourceConfig().then((cfg) => {
      if (active) setSourceConfig(cfg.movie);
    });
    return () => {
      active = false;
    };
  }, []);

  const sources = useMemo(() => {
    const base = getStreamingSources(type, id, season, episode, initialProgressRef.current);
    return orderMovieSources(base, sourceConfig);
  }, [type, id, season, episode, sourceConfig]);

  const sourcePrefKey = getSourcePrefKey(type, id, userId);
  const globalPrefKey = `sv_src_global_${userId}_${type}`;

  // Track selected provider type (string) deterministically during SSR & hydration
  // (never read localStorage inside useState initializer to avoid hydration mismatch).
  const [selectedType, setSelectedType] = useState<string>(() => {
    if (forcedSource) {
      const match = sources.find((s) => s.type === forcedSource || s.name === forcedSource);
      if (match) return match.type;
    }
    return sources[0]?.type || "vidy";
  });
  const [prefResolved, setPrefResolved] = useState<boolean>(
    () => type !== "tv" || Boolean(forcedSource)
  );
  const [switchNonce, setSwitchNonce] = useState(0);
  const userPickedRef = useRef(false);
  const loadedPrefKeyRef = useRef<string | null>(null);

  // Reset userPickedRef when navigating to a different movie/show
  useEffect(() => {
    userPickedRef.current = false;
    loadedPrefKeyRef.current = null;
    if (type === "tv" && !forcedSource) {
      setPrefResolved(false);
    } else {
      setPrefResolved(true);
    }
  }, [type, id, forcedSource]);

  // Restore saved TV preference once session resolves (unless user already picked a source)
  useEffect(() => {
    if (type !== "tv" || forcedSource) {
      setPrefResolved(true);
      return;
    }
    if (sessionStatus === "loading" || userPickedRef.current) return;
    if (loadedPrefKeyRef.current === sourcePrefKey) {
      setPrefResolved(true);
      return;
    }
    loadedPrefKeyRef.current = sourcePrefKey;

    try {
      const saved = localStorage.getItem(sourcePrefKey) || localStorage.getItem(globalPrefKey);
      if (saved) {
        const found = sources.find((s) => s.type === saved || s.name === saved);
        if (found) setSelectedType(found.type);
      }
    } catch {}
    setPrefResolved(true);
  }, [sessionStatus, sourcePrefKey, globalPrefKey, sources, forcedSource, type]);

  // Apply forcedSource prop when explicitly passed
  useEffect(() => {
    if (!forcedSource) return;
    const found = sources.find((s) => s.type === forcedSource || s.name === forcedSource);
    if (found) {
      setSelectedType(found.type);
    }
  }, [forcedSource, sources]);

  const currentSource = useMemo(() => {
    return sources.find((s) => s.type === selectedType) || sources[0];
  }, [sources, selectedType]);

  const [showSources, setShowSources] = useState(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const sourcesMenuRef = useRef<HTMLDivElement>(null);

  // Lightweight DNS + preconnect hints (refreshes sockets on mount & whenever Sources menu opens)
  useEffect(() => {
    preconnectEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
  }, []);

  useEffect(() => {
    if (showSources) {
      preconnectEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
    }
  }, [showSources]);

  // Shared race-free iframe connection lifecycle (zero false-alarm disconnects)
  const sourceKey = `${type}:${id}:${season ?? 0}:${episode ?? 0}:${currentSource?.type ?? "none"}:${switchNonce}`;
  const connection = useEmbedConnection({
    url: currentSource?.url,
    sourceKey,
    enabled: prefResolved && Boolean(currentSource?.url),
    reloadSignal: forceReloadCount,
    sourceName: currentSource?.name || "This source",
  });

  const isLoading = connection.status === "connecting" || connection.status === "slow";
  const isError = connection.status === "error" || connection.status === "offline";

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

  const handleSourceChange = useCallback(
    (source: StreamingSource) => {
      userPickedRef.current = true;
      setSelectedType(source.type);
      setSwitchNonce((n) => n + 1);
      setShowSources(false);
      if (type === "tv") {
        try {
          localStorage.setItem(sourcePrefKey, source.type);
          localStorage.setItem(globalPrefKey, source.type);
        } catch {}
      }
    },
    [type, sourcePrefKey, globalPrefKey]
  );

  // Manual fallback: switch to the next source in the list (user initiated)
  const switchToNext = useCallback(() => {
    if (sources.length <= 1) return;
    const currentIndex = sources.findIndex((s) => s.type === currentSource?.type);
    const nextIndex = (currentIndex + 1) % sources.length;
    const nextSource = sources[nextIndex];
    if (nextSource) {
      handleSourceChange(nextSource);
    }
  }, [sources, currentSource, handleSourceChange]);

  const autoPlayTriggeredRef = useRef(false);
  useEffect(() => {
    autoPlayTriggeredRef.current = false;
  }, [season, episode, currentSource?.type]);

  // Listen to verified postMessage events from ONLY the currently mounted iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!event.data) return;
      const currentWin = iframeRef.current?.contentWindow;
      if (!currentWin || event.source !== currentWin) return;

      let parsedMsg = event.data;
      if (typeof parsedMsg === "string") {
        try {
          parsedMsg = JSON.parse(parsedMsg);
        } catch {
          return;
        }
      }
      if (!parsedMsg || typeof parsedMsg !== "object") return;

      if (parsedMsg.source === "embedmaster_player") {
        if (parsedMsg.event === "play" || parsedMsg.event === "time") {
          connection.reportPlaybackActive();
        }
        if (parsedMsg.event === "error") {
          connection.reportPlaybackWarning(
            `${currentSource?.name || "This source"} encountered a playback interruption.`
          );
          return;
        }
        if (parsedMsg.event === "ended") {
          if (onVideoEnd && !autoPlayTriggeredRef.current) {
            autoPlayTriggeredRef.current = true;
            onVideoEnd();
          }
          return;
        }
      }

      if (parsedMsg.type === "PLAYER_EVENT" && parsedMsg.data && typeof parsedMsg.data === "object") {
        const pEvt = String(parsedMsg.data.event || "");
        const curT =
          typeof parsedMsg.data.currentTime === "number" ? parsedMsg.data.currentTime : null;
        if (pEvt === "play" || pEvt === "playing" || pEvt === "seeked" || pEvt === "loadedmetadata") {
          connection.reportPlaybackActive();
        }
        if (pEvt === "timeupdate" && curT !== null) {
          if (curT > 0.5) connection.reportPlaybackActive();
          if (onProgress) onProgress(curT);
        }
        if (pEvt === "ended") {
          if (onVideoEnd && !autoPlayTriggeredRef.current) {
            autoPlayTriggeredRef.current = true;
            onVideoEnd();
          }
        }
        if (pEvt === "error") {
          connection.reportPlaybackWarning(
            `${currentSource?.name || "This source"} encountered a playback interruption.`
          );
        }
      }

      if (parsedMsg.type === "ready" || parsedMsg.type === "play" || parsedMsg.type === "timeupdate") {
        // VidBolt events
        if (parsedMsg.type !== "timeupdate" || (typeof parsedMsg.time === "number" && parsedMsg.time > 0)) {
          connection.reportPlaybackActive();
        }
        if (parsedMsg.type === "timeupdate" && typeof parsedMsg.time === "number" && onProgress) {
          onProgress(parsedMsg.time);
        }
      }
      if (parsedMsg.type === "ended" && onVideoEnd && !autoPlayTriggeredRef.current) {
        autoPlayTriggeredRef.current = true;
        onVideoEnd();
      }

      if (parsedMsg.type === "vidarium") {
        const vEvt = String(parsedMsg.event || "");
        if (vEvt === "ready" || vEvt === "play" || vEvt === "seeked") {
          connection.reportPlaybackActive();
        }
        if (vEvt === "time" && typeof parsedMsg.time === "number") {
          if (parsedMsg.time > 0) connection.reportPlaybackActive();
          if (onProgress) onProgress(parsedMsg.time);
        }
        if (vEvt === "ended") {
          if (onVideoEnd && !autoPlayTriggeredRef.current) {
            autoPlayTriggeredRef.current = true;
            onVideoEnd();
          }
        }
        if (vEvt === "error") {
          connection.reportPlaybackWarning(
            parsedMsg.reason === "nostream"
              ? `${currentSource?.name || "This source"} has no stream available for this title. Try another source.`
              : `${currentSource?.name || "This source"} encountered a playback interruption.`
          );
        }
      }

      if (parsedMsg.type === "video.ended" || parsedMsg.type === "video.next") {
        if (onProgress && parsedMsg.type === "video.ended") onProgress(999999);
        if (onVideoEnd && !autoPlayTriggeredRef.current) {
          autoPlayTriggeredRef.current = true;
          onVideoEnd();
        }
      }

      if (parsedMsg.type === "video.progress" && parsedMsg.data) {
        const { time, duration } = parsedMsg.data;
        const evSeason = parsedMsg.data.season || parsedMsg.meta?.season;
        const evEpisode = parsedMsg.data.episode || parsedMsg.meta?.episode;

        const actualSeason = evSeason || season || 0;
        const actualEpisode = evEpisode || episode || 0;

        if ((evSeason && evSeason !== season) || (evEpisode && evEpisode !== episode)) {
          if (onEpisodeChange) onEpisodeChange(actualSeason, actualEpisode);
        }

        if (typeof time === "number") {
          connection.reportPlaybackActive();
          if (onProgress) onProgress(time);

          if (typeof duration === "number" && duration > 0 && time >= duration - 2) {
            if (onVideoEnd && !autoPlayTriggeredRef.current) {
              autoPlayTriggeredRef.current = true;
              onVideoEnd();
            }
          }
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [
    id,
    type,
    season,
    episode,
    onProgress,
    onEpisodeChange,
    onVideoEnd,
    currentSource?.name,
    connection.reportPlaybackActive,
    connection.reportPlaybackWarning,
  ]);

  useEffect(() => {
    if (!onToggleTheater) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        onToggleTheater();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onToggleTheater]);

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
            <Cloud
              className={`w-3.5 h-3.5 shrink-0 ${showSources ? "text-black" : "text-emerald-400"}`}
            />
            <span>{currentSource?.name || "Sources"}</span>
            {currentSource?.tag ? (
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide leading-none ${
                  showSources
                    ? "bg-black/10 text-black border-black/15"
                    : TAG_STYLES[currentSource.tag as SourceTag] || TAG_STYLES.good
                }`}
              >
                {SOURCE_TAG_LABELS[currentSource.tag as SourceTag] || currentSource.tag}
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
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                showSources ? "rotate-180 text-black/70" : "text-white/60"
              }`}
            />
          </button>

          {sources.length > 1 && (
            <button
              type="button"
              onClick={switchToNext}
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
                  <h4 className="text-xs font-extrabold text-white tracking-wide">
                    Stream Sources
                  </h4>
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
                {sources.map((source) => {
                  const isActive = currentSource?.type === source.type;
                  const tagKey = source.tag as SourceTag | undefined;
                  const tagLabel =
                    tagKey && SOURCE_TAG_LABELS[tagKey]
                      ? SOURCE_TAG_LABELS[tagKey]
                      : source.quality;
                  const tagStyle =
                    (tagKey && TAG_STYLES[tagKey]) || QUALITY_STYLES[source.quality];

                  return (
                    <button
                      key={source.type}
                      type="button"
                      onClick={() => handleSourceChange(source)}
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
                        {isActive && !isLoading && !isError && (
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
              {isTheaterMode ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span>{isTheaterMode ? "Standard" : "Theater"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => connection.retry()}
            className="flex items-center gap-1.5 h-9 px-3.5 bg-white/[0.08] hover:bg-white/15 border border-white/10 text-white/90 hover:text-white rounded-full text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95"
            title="Reload Video Source"
          >
            <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Reload</span>
          </button>
        </div>
      </div>

      {/* Non-blocking mid-playback network / stream recovery bar */}
      {(connection.networkNotice || connection.playbackWarning) &&
        connection.status === "ready" && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs font-semibold shadow-lg">
            <div className="flex items-center gap-2 min-w-0">
              {connection.networkNotice === "offline" ? (
                <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
              ) : connection.networkNotice === "restored" ? (
                <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span className="truncate">
                {connection.networkNotice === "offline"
                  ? "Connection lost — waiting to reconnect."
                  : connection.networkNotice === "restored"
                  ? "Connection restored. Reload source if playback stalled."
                  : connection.playbackWarning}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => connection.retry()}
                className="px-3 py-1.5 bg-amber-500/25 hover:bg-amber-500/40 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reload
              </button>
              {sources.length > 1 && (
                <button
                  type="button"
                  onClick={switchToNext}
                  className="px-3 py-1.5 bg-[#4B5694] hover:bg-[#7288AE] text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" /> Next Source
                </button>
              )}
              <button
                type="button"
                onClick={connection.dismissNotices}
                aria-label="Dismiss"
                className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      <div
        ref={playerContainerRef}
        className="w-full aspect-video rounded-2xl overflow-hidden shadow-2xl bg-black ring-1 ring-white/10 relative"
      >
        {isError ? (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-black via-zinc-900 to-black">
            <div className="text-center p-8 max-w-sm">
              <div
                className={`w-16 h-16 mx-auto mb-4 rounded-2xl flex items-center justify-center ${
                  connection.status === "offline"
                    ? "bg-amber-500/10 text-amber-400"
                    : "bg-red-500/10 text-red-400/80"
                }`}
              >
                {connection.status === "offline" ? (
                  <WifiOff className="w-9 h-9" />
                ) : (
                  <AlertCircle className="w-10 h-10" />
                )}
              </div>
              <p className="text-white/75 text-sm mb-5 font-medium">
                {connection.errorMessage || `${currentSource?.name || "Source"} failed to load.`}
              </p>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => connection.retry()}
                  className="px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" /> Try Again
                </button>
                {sources.length > 1 && (
                  <button
                    type="button"
                    onClick={switchToNext}
                    className="px-5 py-2.5 bg-[#4B5694] hover:bg-[#7288AE] text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" /> Next Source
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSources(true)}
                  className="px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
                >
                  <Server className="w-4 h-4" /> Browse All
                </button>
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
                className="w-full h-full border-0 bg-black"
                style={{
                  backgroundColor: "#000000",
                }}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
                allowFullScreen={true}
                referrerPolicy="origin"
                title={title || "Watch"}
                onLoad={connection.handleIframeLoad}
                onError={connection.handleIframeError}
              />
            ) : null}

            {connection.isOverlayVisible && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#050508]/95 backdrop-blur-xs pointer-events-none z-10 transition-opacity duration-300">
                <div className="w-9 h-9 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                <span className="text-[11px] font-bold uppercase tracking-widest text-white/75">
                  Connecting to stream...
                </span>
              </div>
            )}

            {connection.status === "slow" && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-4 py-2 rounded-2xl bg-zinc-950/95 border border-white/15 backdrop-blur-xl shadow-2xl max-w-[calc(100%-1.5rem)]">
                <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
                <span className="text-xs font-semibold text-white/85 whitespace-nowrap">
                  Having trouble?
                </span>
                <button
                  type="button"
                  onClick={() => connection.retry()}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold cursor-pointer flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Retry
                </button>
                {sources.length > 1 && (
                  <button
                    type="button"
                    onClick={switchToNext}
                    className="px-2.5 py-1 rounded-lg bg-[#4B5694] hover:bg-[#7288AE] text-white text-[11px] font-bold cursor-pointer flex items-center gap-1"
                  >
                    <SkipForward className="w-3 h-3" /> Next
                  </button>
                )}
                <button
                  type="button"
                  onClick={connection.dismissNotices}
                  aria-label="Dismiss"
                  className="p-1 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
