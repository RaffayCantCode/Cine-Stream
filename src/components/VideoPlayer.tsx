"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { AlertCircle, Check, Cloud, Server, Maximize2, Minimize2, ChevronDown, RotateCcw, Loader2, SkipForward, X } from "lucide-react";
import { StreamingSource, getStreamingSources } from "@/lib/streaming-fetch";
import { fetchSourceConfig, SOURCE_TAG_LABELS, TAG_STYLES, type SourceTag } from "@/lib/streaming-config";
import {
  MOVIE_TV_EMBED_ORIGINS,
  invalidateOriginWarmup,
  isOriginWarmed,
  preconnectEmbedOrigins,
  prewarmEmbedOrigins,
  warmEmbedOrigin,
} from "@/lib/embed-warmup";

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

const SOURCE_STYLES: Record<string, { bg: string; badge: string }> = {
  vidlove:     { bg: "bg-rose-600",  badge: "bg-rose-500/20 text-rose-300" },
  vidcore:     { bg: "bg-indigo-600", badge: "bg-indigo-500/20 text-indigo-300" },
  videasy:     { bg: "bg-indigo-600", badge: "bg-indigo-500/20 text-indigo-300" },
  embedmaster: { bg: "bg-emerald-600", badge: "bg-emerald-500/20 text-emerald-300" },
  vidlink:     { bg: "bg-violet-600", badge: "bg-violet-500/20 text-violet-300" },
  bingr:       { bg: "bg-amber-600", badge: "bg-amber-500/20 text-amber-300" },
  vidbolt:     { bg: "bg-teal-600",  badge: "bg-teal-500/20 text-teal-300" },
  autoembed:   { bg: "bg-rose-600",  badge: "bg-rose-500/20 text-rose-300" },
  vidnest:     { bg: "bg-emerald-600", badge: "bg-emerald-500/20 text-emerald-300" },
  vidy:        { bg: "bg-emerald-600", badge: "bg-emerald-500/20 text-emerald-300" },
  vidsrc:      { bg: "bg-blue-600",  badge: "bg-blue-500/20 text-blue-300" },
  vidrift:     { bg: "bg-fuchsia-600", badge: "bg-fuchsia-500/20 text-fuchsia-300" },
  "123embed":  { bg: "bg-emerald-600", badge: "bg-emerald-500/20 text-emerald-300" },
};

const QUALITY_STYLES: Record<StreamingSource["quality"], string> = {
  Best:   "bg-emerald-400/15 text-emerald-300 border-emerald-300/25",
  Stable: "bg-violet-400/15 text-violet-300 border-violet-300/25",
  Good:   "bg-cyan-400/15 text-cyan-300 border-cyan-300/25",
  Ok:     "bg-amber-400/15 text-amber-300 border-amber-300/25",
  Backup: "bg-zinc-400/15 text-zinc-300 border-zinc-300/25",
};

const DEFAULT_TIMEOUT = 12000;

// Per-media source key: each movie/show remembers its own preferred source independently per user
const getSourcePrefKey = (type: string, id: number, userId: string) => `sv_src_${userId}_${type}_${id}`;

export function VideoPlayer({ type, id, season, episode, title, startProgress, onProgress, onEpisodeChange, onVideoEnd, forcedSource, forceReloadCount, isTheaterMode, onToggleTheater }: VideoPlayerProps) {
  const { data: session, status } = useSession();
  const userId = session?.user?.id || "guest";
  const initialProgressRef = useRef(startProgress);
  const [sourceConfig, setSourceConfig] = useState<{ key: string; tag: SourceTag }[] | null>(null);

  useEffect(() => {
    let active = true;
    fetchSourceConfig().then((cfg) => {
      if (active) setSourceConfig(cfg.movie);
    });
    return () => { active = false; };
  }, []);

  const sources = useMemo(() => {
    const base = getStreamingSources(type, id, season, episode, initialProgressRef.current);
    if (!sourceConfig || sourceConfig.length === 0) {
      return base.map((s, idx) => ({ ...s, name: `Source ${idx + 1}` }));
    }
    const byType = new Map(base.map((s) => [s.type, s]));
    const ordered: StreamingSource[] = [];
    sourceConfig.forEach((entry) => {
      const key = entry.key === "vixsrc" || entry.key === "vidlove" || entry.key === "bingr" ? "vidbolt" : entry.key;
      const src = byType.get(key);
      if (src && !ordered.some((o) => o.type === src.type)) {
        ordered.push({ ...src, tag: entry.tag });
      }
    });
    base.forEach((s) => {
      if (!ordered.some((o) => o.type === s.type)) ordered.push(s);
    });

    const vidyIdx = ordered.findIndex((s) => s.type === "vidy");
    if (vidyIdx > 0) {
      const [vidy] = ordered.splice(vidyIdx, 1);
      ordered.unshift(vidy);
    }
    const emIdx = ordered.findIndex((s) => s.type === "embedmaster");
    if (emIdx !== -1 && emIdx !== 1) {
      const [em] = ordered.splice(emIdx, 1);
      ordered.splice(1, 0, em);
    }
    const vidboltIdx = ordered.findIndex((s) => s.type === "vidbolt");
    if (vidboltIdx !== -1 && vidboltIdx !== 2) {
      const [bolt] = ordered.splice(vidboltIdx, 1);
      ordered.splice(2, 0, bolt);
    }

    return ordered.map((s, idx) => ({ ...s, name: `Source ${idx + 1}` }));
  }, [type, id, season, episode, sourceConfig]);
  const sourcePrefKey = getSourcePrefKey(type, id, userId);
  const globalPrefKey = `sv_src_global_${userId}_${type}`;

  const [currentSource, setCurrentSource] = useState<StreamingSource>(() => {
    if (type === "tv") {
      try {
        const saved = localStorage.getItem(sourcePrefKey) || localStorage.getItem(globalPrefKey);
        if (saved && !forcedSource) {
          const found = sources.find((s: StreamingSource) => s.type === saved) ||
                        sources.find((s: StreamingSource) => s.name === saved);
          if (found) return found;
        }
      } catch {}
    }
    return sources[0];
  });
  const [isSourceLoaded, setIsSourceLoaded] = useState(false);

  useEffect(() => {
    if (status === "loading" || isSourceLoaded) return;
    if (type === "tv") {
      try {
        const saved = localStorage.getItem(sourcePrefKey) || localStorage.getItem(globalPrefKey);
        if (saved && !forcedSource) {
          const found = sources.find(s => s.type === saved) ||
                        sources.find(s => s.name === saved);
          if (found) setCurrentSource(found);
        }
      } catch {}
    }
    setIsSourceLoaded(true);
  }, [status, sourcePrefKey, globalPrefKey, sources, isSourceLoaded, forcedSource, type]);

  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showSources, setShowSources] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [isOriginReady, setIsOriginReady] = useState(false);
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  const iframeMountedAtRef = useRef<number>(0);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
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

  // Manual fallback: switch to the next source in the list (user initiated)
  const switchToNext = useCallback(() => {
    const currentIndex = sources.findIndex((s) => s.type === currentSource?.type);
    const nextIndex = (currentIndex + 1) % sources.length;
    if (nextIndex === currentIndex) {
      setError("All sources failed to load.");
      setIsLoading(false);
      return;
    }
    const nextSource = sources[nextIndex];
    setCurrentSource(nextSource);
    setError(null);
    setIsLoading(true);
    setRetryCount(0);
    if (type === "tv") {
      try {
        localStorage.setItem(sourcePrefKey, nextSource.type);
        localStorage.setItem(globalPrefKey, nextSource.type);
      } catch {}
    }
  }, [sources, currentSource, sourcePrefKey, globalPrefKey, type]);


  // Sources are all shown always — if an embed fails the user sees the error and can pick another

  // Preconnect & pre-warm all embed provider domains so iframe DNS + TCP + TLS starts early
  useEffect(() => {
    preconnectEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
    prewarmEmbedOrigins(MOVIE_TV_EMBED_ORIGINS);
  }, []);

  // Ensure the active source origin is warmed in Chromium's cross-site iframe partition
  // before mounting the iframe, preventing cold ERR_CONNECTION_RESET / ERR_QUIC_PROTOCOL_ERROR.
  useEffect(() => {
    setAutoRetryCount(0);
  }, [currentSource?.url, retryCount]);

  useEffect(() => {
    const url = currentSource?.url;
    if (!url) {
      setIsOriginReady(true);
      return;
    }
    const forceWarm = retryCount > 0 || autoRetryCount > 0;
    if (!forceWarm && isOriginWarmed(url)) {
      setIsOriginReady(true);
      return;
    }
    let cancelled = false;
    setIsOriginReady(false);
    warmEmbedOrigin(url, { force: forceWarm }).then(() => {
      if (!cancelled) setIsOriginReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [currentSource?.url, retryCount, autoRetryCount]);

  // Automatic silent self-healing if iframe hangs without firing onLoad within 7.5s
  useEffect(() => {
    const url = currentSource?.url;
    if (!url || !isOriginReady || error) return;
    iframeMountedAtRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!isLoading || autoRetryCount >= 2) return;

    const timer = setTimeout(() => {
      invalidateOriginWarmup(url);
      setIsOriginReady(false);
      setAutoRetryCount((c) => (c < 2 ? c + 1 : c));
    }, 7500);
    return () => clearTimeout(timer);
  }, [currentSource?.url, isOriginReady, error, isLoading, autoRetryCount]);

  const autoPlayTriggeredRef = useRef(false);

  useEffect(() => {
    autoPlayTriggeredRef.current = false;
  }, [season, episode]);

  const isLoadingRef = useRef(isLoading);
  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  // Listen to postMessage for progress updates (e.g., from VidLink)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!event.data) return;
      if (isLoadingRef.current) return; // Ignore messages from the old page while the new page is loading
      
      // Handle EmbedMaster ended events
      let parsedMsg = event.data;
      if (typeof parsedMsg === "string") {
        try {
          parsedMsg = JSON.parse(parsedMsg);
        } catch {}
      }
      if (parsedMsg && parsedMsg.source === "embedmaster_player" && parsedMsg.event === "ended") {
        if (onVideoEnd && !autoPlayTriggeredRef.current) {
          autoPlayTriggeredRef.current = true;
          onVideoEnd();
        }
        return;
      }

      // Handle generic ended/next events
      if (event.data.type === 'video.ended' || event.data.type === 'video.next') {
        if (onProgress && (event.data.type as any) === 'video.ended') onProgress(999999); // max out progress
        if (onVideoEnd && !autoPlayTriggeredRef.current) {
          autoPlayTriggeredRef.current = true;
          onVideoEnd();
        }
      }
      
      // VidLink emits 'video.progress'
      if (event.data.type === 'video.progress' && event.data.data) {
        const { time, duration } = event.data.data;
        const evSeason = event.data.data.season || event.data.meta?.season;
        const evEpisode = event.data.data.episode || event.data.meta?.episode;
        
        // If the iframe player changed episodes internally, we should ideally notify the parent.
        // For now, if we detect internal episode change, we just use those for saving progress, 
        // but the parent URL might still be out of sync unless we emit an event.
        const actualSeason = evSeason || season || 0;
        const actualEpisode = evEpisode || episode || 0;

        if ((evSeason && evSeason !== season) || (evEpisode && evEpisode !== episode)) {
          if (onEpisodeChange) onEpisodeChange(actualSeason, actualEpisode);
        }

        if (typeof time === 'number') {
          if (onProgress) onProgress(time);

          if (typeof duration === 'number' && duration > 0 && time >= duration - 2) {
            if (onVideoEnd && !autoPlayTriggeredRef.current) {
              autoPlayTriggeredRef.current = true;
              onVideoEnd();
            }
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [id, type, season, episode, onProgress, onEpisodeChange, onVideoEnd]);

  useEffect(() => {
    setCurrentSource(prev => {
      let targetType = forcedSource || prev?.type;
      if (type === "tv") {
        try {
          const saved = localStorage.getItem(sourcePrefKey) || localStorage.getItem(globalPrefKey);
          if (!forcedSource && saved) targetType = saved;
        } catch {}
      }
      return sources.find(s => s.type === targetType) ||
             sources.find(s => s.name === targetType) ||
             sources[0];
    });
    setError(null);
    setIsLoading(true);
  }, [sources, sourcePrefKey, globalPrefKey, forcedSource, type]);

  const prevForceReloadRef = useRef(forceReloadCount);
  useEffect(() => {
    if (forceReloadCount !== prevForceReloadRef.current) {
      prevForceReloadRef.current = forceReloadCount;
      setRetryCount(prev => prev + 1);
    }
  }, [forceReloadCount]);

  const handleSourceChange = (source: StreamingSource) => {
    setCurrentSource(source);
    setError(null);
    setIsLoading(true);
    setShowSources(false);
    setRetryCount(0);
    if (type === "tv") {
      try {
        localStorage.setItem(sourcePrefKey, source.type);
        localStorage.setItem(globalPrefKey, source.type);
      } catch {}
    }
  };

  const handleIframeError = useCallback(() => {
    setIsLoading(false);
    setError(`${currentSource.name} failed to load.`);
  }, [currentSource]);

  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return;
    frame.setAttribute(
      "allow",
      "accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen *; gyroscope; picture-in-picture; web-share"
    );
    frame.setAttribute("allowfullscreen", "true");
  }, [currentSource.url]);

  const requestFullscreen = async () => {
    const el = playerContainerRef.current;
    if (!el) return;
    try {
      if (el.requestFullscreen) await el.requestFullscreen();
      else if ((el as any).webkitRequestFullscreen) await (el as any).webkitRequestFullscreen();
    } catch {
      try { if (iframeRef.current?.requestFullscreen) await iframeRef.current.requestFullscreen(); }
      catch { setError("Fullscreen was blocked."); }
    }
  };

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
            <Cloud className={`w-3.5 h-3.5 shrink-0 ${showSources ? "text-black" : "text-emerald-400"}`} />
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
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${showSources ? "rotate-180 text-black/70" : "text-white/60"}`} />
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
                        {isActive && !isLoading && !error && (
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
            onClick={() => {
              if (currentSource?.url) invalidateOriginWarmup(currentSource.url);
              setError(null);
              setIsLoading(true);
              setIsOriginReady(false);
              setRetryCount(c => c + 1);
            }}
            className="flex items-center gap-1.5 h-9 px-3.5 bg-white/[0.08] hover:bg-white/15 border border-white/10 text-white/90 hover:text-white rounded-full text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95"
            title="Reload Video Source"
          >
            <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Reload</span>
          </button>
        </div>
      </div>

      <div
        ref={playerContainerRef}
        className="w-full aspect-video rounded-2xl overflow-hidden shadow-2xl bg-black ring-1 ring-white/10 relative"
      >
        {error ? (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-black via-zinc-900 to-black">
            <div className="text-center p-8 max-w-sm">
              <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-red-500/10 flex items-center justify-center">
                <AlertCircle className="w-10 h-10 text-red-400/60" />
              </div>
              <p className="text-white/60 text-sm mb-5 font-medium">{error}</p>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                {sources.length > 1 && (
                  <>
                    <button onClick={() => { setError(null); setCurrentSource(sources[0]); setIsLoading(true); }}
                      className="px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                    >
                      <RotateCcw className="w-4 h-4" /> Try Again
                    </button>
                    <button onClick={switchToNext}
                      className="px-5 py-2.5 bg-[#4B5694] hover:bg-[#7288AE] text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                    >
                      <SkipForward className="w-4 h-4" /> Next Source
                    </button>
                  </>
                )}
                <button onClick={() => setShowSources(true)}
                  className="px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                >
                  <Server className="w-4 h-4" /> Browse All
                </button>
              </div>
            </div>
          </div>
        ) : isOriginReady && currentSource?.url ? (
          <>
            <iframe
              key={`${currentSource.type}-${retryCount}-${autoRetryCount}`}
              ref={iframeRef}
              src={currentSource.url}
              width="100%"
              height="100%"
              frameBorder={0}
              className="w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen *; gyroscope; picture-in-picture; web-share; microphone"
              allowFullScreen={true}
              referrerPolicy="origin"
              title={title || "Watch"}
              onLoad={() => {
                const now = typeof performance !== "undefined" ? performance.now() : Date.now();
                const elapsed = now - (iframeMountedAtRef.current || now);
                if (autoRetryCount === 0 && elapsed >= 0 && elapsed < 75) {
                  invalidateOriginWarmup(currentSource.url);
                  setIsOriginReady(false);
                  setTimeout(() => setAutoRetryCount((c) => (c < 2 ? c + 1 : c)), 250);
                  return;
                }
                setIsLoading(false);
              }}
              onError={() => {
                if (autoRetryCount < 2) {
                  invalidateOriginWarmup(currentSource.url);
                  setIsOriginReady(false);
                  setTimeout(() => setAutoRetryCount((c) => (c < 2 ? c + 1 : c)), 250);
                  return;
                }
                handleIframeError();
              }}
            />
            {isLoading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 pointer-events-none z-10">
                <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                <span className="text-[11px] font-bold uppercase tracking-widest text-white/60">
                  {autoRetryCount > 0 ? "Reconnecting to stream..." : "Connecting to stream..."}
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
    </div>
  );
}
