"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import {
  Cloud,
  Server,
  RotateCcw,
  SkipForward,
  ChevronDown,
  Check,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  AlertTriangle,
  WifiOff,
  Wifi,
  X,
} from "lucide-react";
import {
  fetchSourceConfig,
  peekCachedSourceConfig,
  SOURCE_TAG_LABELS,
  TAG_STYLES,
  type SourceTag,
} from "@/lib/streaming-config";
import {
  ANIME_EMBED_ORIGINS,
  preconnectEmbedOrigins,
} from "@/lib/embed-warmup";
import { buildAnimeEmbedUrls } from "@/lib/anime-embed-urls";
import { useEmbedConnection } from "@/hooks/useEmbedConnection";

interface ProviderSource {
  name: string;
  provider:
    | "animeplay"
    | "novuscloud"
    | "anisrc"
    | "justplay"
    | "yenime"
    | "vidora"
    | "vidnest"
    | "embedmaster"
    | "vixsrc"
    | "bingr"
    | "smashystream"
    | "vidlink"
    | "123embed"
    | "vidsrc"
    | "2embed"
    | "animepahe"
    | "megaplay"
    | "autoembed"
    | "animesub"
    | "videasy"
    | "vidcore";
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
  { name: "Source 1", provider: "animeplay", color: "from-[#4B5694]/30 to-[#7288AE]/20", quality: "recommended" },
  { name: "Source 2", provider: "novuscloud", color: "from-[#8b5cf6]/30 to-[#a78bfa]/20", quality: "best" },
  { name: "Source 3", provider: "yenime", color: "from-[#6366f1]/30 to-[#818cf8]/20", quality: "best" },
  { name: "Source 4", provider: "anisrc", color: "from-[#f59e0b]/30 to-[#fbbf24]/20", quality: "good" },
  { name: "Source 5", provider: "justplay", color: "from-[#e63946]/30 to-[#ff6b6b]/20", quality: "good" },
  { name: "Source 6", provider: "embedmaster", color: "from-[#10b981]/30 to-[#34d399]/20", quality: "backup" },
];

const QUALITY_STYLES: Record<string, string> = {
  recommended: "bg-violet-400/15 text-violet-300 border-violet-300/25",
  best: "bg-emerald-400/15 text-emerald-300 border-emerald-300/25",
  good: "bg-cyan-400/15 text-cyan-300 border-cyan-300/25",
  stable: "bg-violet-400/15 text-violet-300 border-violet-300/25",
  backup: "bg-amber-400/15 text-amber-300 border-amber-300/25",
};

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
  forceReloadCount = 0,
  isTheaterMode,
  onToggleTheater,
}: AnimePlayerProps) {
  const { data: session, status: sessionStatus } = useSession();
  const userId = session?.user?.id || "guest";
  const effectiveAnimeId = rootAnimeId || animeId;
  const sourcePrefKey = `sv_src_anime_${userId}_${effectiveAnimeId}`;
  const globalPrefKey = `sv_src_global_${userId}_anime`;

  const [providerConfig, setProviderConfig] = useState<{ key: string; tag: SourceTag }[] | null>(
    null
  );

  useEffect(() => {
    let active = true;
    const cached = peekCachedSourceConfig();
    if (cached?.anime) {
      setProviderConfig(cached.anime);
    }
    fetchSourceConfig().then((cfg) => {
      if (active) setProviderConfig(cfg.anime);
    });
    return () => {
      active = false;
    };
  }, []);

  // Effective provider list: admin order/tags when configured, else defaults.
  const providers = useMemo<ProviderSource[]>(() => {
    if (!providerConfig) {
      return PROVIDERS.map((p, i) => ({ ...p, name: `Source ${i + 1}` }));
    }
    const byKey = new Map<string, ProviderSource>(PROVIDERS.map((p) => [p.provider, p]));
    const ordered: ProviderSource[] = [];
    providerConfig.forEach((entry) => {
      const base = byKey.get(entry.key);
      if (base && !ordered.some((o) => o.provider === base.provider)) {
        ordered.push({ ...base, tag: entry.tag });
      }
    });
    PROVIDERS.forEach((p) => {
      if (!ordered.some((o) => o.provider === p.provider)) ordered.push(p);
    });
    return ordered.map((p, index) => ({
      ...p,
      name: `Source ${index + 1}`,
    }));
  }, [providerConfig]);

  // Track active source by provider string key (NEVER fragile numeric index),
  // so async providerConfig loading never switches or resets active playback.
  const [selectedProvider, setSelectedProvider] = useState<string>(() => {
    if (forcedSource) {
      const match = PROVIDERS.find((p) => p.provider === forcedSource || p.name === forcedSource);
      if (match) return match.provider;
    }
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem(sourcePrefKey) || localStorage.getItem(globalPrefKey);
        if (saved !== null && !forcedSource) {
          const byProvider = PROVIDERS.find((p) => p.provider === saved);
          if (byProvider) return byProvider.provider;
          const idx = parseInt(saved, 10);
          if (!isNaN(idx) && idx >= 0 && idx < PROVIDERS.length) {
            return PROVIDERS[idx].provider;
          }
        }
      } catch {}
    }
    return PROVIDERS[0].provider;
  });

  const [switchNonce, setSwitchNonce] = useState(0);
  const [showSources, setShowSources] = useState(false);
  const userPickedRef = useRef(false);
  const loadedPrefKeyRef = useRef<string | null>(null);

  useEffect(() => {
    userPickedRef.current = false;
    loadedPrefKeyRef.current = null;
  }, [effectiveAnimeId]);

  useEffect(() => {
    if (sessionStatus === "loading" || userPickedRef.current || forcedSource) return;
    if (loadedPrefKeyRef.current === sourcePrefKey) return;
    loadedPrefKeyRef.current = sourcePrefKey;
    try {
      const saved = localStorage.getItem(sourcePrefKey) || localStorage.getItem(globalPrefKey);
      if (saved !== null) {
        const byProvider = providers.find((p) => p.provider === saved);
        if (byProvider) {
          setSelectedProvider(byProvider.provider);
        } else {
          const idx = parseInt(saved, 10);
          if (!isNaN(idx) && idx >= 0 && idx < providers.length) {
            setSelectedProvider(providers[idx].provider);
          }
        }
      }
    } catch {}
  }, [sessionStatus, sourcePrefKey, globalPrefKey, providers, forcedSource]);

  useEffect(() => {
    if (!forcedSource) return;
    const match = providers.find((p) => p.provider === forcedSource || p.name === forcedSource);
    if (match) {
      setSelectedProvider(match.provider);
    }
  }, [forcedSource, providers]);

  const currentSource = useMemo(() => {
    return providers.find((p) => p.provider === selectedProvider) || providers[0];
  }, [providers, selectedProvider]);

  const isAnimePlaySource = currentSource.provider === "animeplay";
  const [isClickUnlocked, setIsClickUnlocked] = useState(!isAnimePlaySource);

  // Reset Click-to-Play lock ONLY when switching to/from animeplay or changing anime/episode
  const unlockIdentity = `${animeId}:${episode}:${currentSource.provider}`;
  const lastUnlockIdentityRef = useRef(unlockIdentity);
  useEffect(() => {
    if (lastUnlockIdentityRef.current !== unlockIdentity) {
      lastUnlockIdentityRef.current = unlockIdentity;
      setIsClickUnlocked(!isAnimePlaySource);
    }
  }, [unlockIdentity, isAnimePlaySource]);

  // Build primary URL + mirror fallback list for the active provider
  const { primaryUrl, alternateUrls } = useMemo(
    () =>
      buildAnimeEmbedUrls({
        provider: currentSource.provider,
        animeId,
        malId,
        rootAnimeId,
        rootMalId,
        episode,
        episodeOffset: episodeOffset || 0,
        tmdbId,
        tmdbSeason,
        isMovie,
      }),
    [
      currentSource.provider,
      animeId,
      malId,
      rootAnimeId,
      rootMalId,
      episode,
      episodeOffset,
      tmdbId,
      tmdbSeason,
      isMovie,
    ]
  );

  // Lightweight DNS + preconnect hints (refreshes sockets on mount & when Sources menu opens)
  useEffect(() => {
    preconnectEmbedOrigins(ANIME_EMBED_ORIGINS);
  }, []);

  useEffect(() => {
    if (showSources) {
      preconnectEmbedOrigins(ANIME_EMBED_ORIGINS);
    }
  }, [showSources]);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const sourcesMenuRef = useRef<HTMLDivElement>(null);
  const autoPlayTriggeredRef = useRef(false);
  const streamProbeRef = useRef({ hasDuration: false, hasProgress: false });

  const sourceKey = `anime:${animeId}:${episode}:${currentSource.provider}:${switchNonce}`;
  const connection = useEmbedConnection({
    url: primaryUrl,
    alternateUrls,
    sourceKey,
    enabled: Boolean(primaryUrl) && (!isAnimePlaySource || isClickUnlocked),
    reloadSignal: forceReloadCount,
    sourceName: currentSource.name,
  });

  // Reset per-source playback tracking when source or episode changes
  useEffect(() => {
    autoPlayTriggeredRef.current = false;
    streamProbeRef.current = { hasDuration: false, hasProgress: false };
  }, [sourceKey, primaryUrl]);

  // Scroll player into view on episode change
  useEffect(() => {
    if (playerRef.current) {
      playerRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [episode]);

  // Passive MegaPlay bridge poll (never auto-reloads or kills a running/loading stream)
  useEffect(() => {
    if (
      !isAnimePlaySource ||
      !isClickUnlocked ||
      connection.status !== "ready"
    ) {
      return;
    }

    streamProbeRef.current = { hasDuration: false, hasProgress: false };

    const ping = () => {
      if (streamProbeRef.current.hasDuration) return;
      try {
        iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ cmd: "GET_TIME" }), "*");
      } catch {}
    };
    ping();
    const pingTimer = setInterval(ping, 1500);
    const stopTimer = setTimeout(() => clearInterval(pingTimer), 20000);

    return () => {
      clearInterval(pingTimer);
      clearTimeout(stopTimer);
    };
  }, [isAnimePlaySource, isClickUnlocked, connection.status, connection.iframeKey]);

  // Verified postMessage listener — strictly validates event.source === active iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!event.data) return;
      const currentWin = iframeRef.current?.contentWindow;
      if (!currentWin || event.source !== currentWin) return;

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

      // MegaPlay health probe reply
      if (data.event === "CURRENT_TIME") {
        const dur = Number(data.duration) || 0;
        const t = Number(data.time) || 0;
        if (dur > 0) {
          streamProbeRef.current.hasDuration = true;
          connection.reportPlaybackActive();
        }
        if (dur > 0 && t >= 1.5) {
          streamProbeRef.current.hasProgress = true;
          if (onProgress) onProgress(t);
        }
        return;
      }

      if (typeof event.data === "string") return;

      // VidNest / AnimePahe playback signals
      const vidTime =
        data.event === "time" && typeof data.time === "number"
          ? (data.time as number)
          : data.type === "watching-log" && typeof data.currentTime === "number"
          ? (data.currentTime as number)
          : null;
      const vidDuration = typeof data.duration === "number" ? (data.duration as number) : null;

      if (vidTime !== null) {
        connection.reportPlaybackActive();
        if (onProgress) onProgress(vidTime);

        if (vidDuration && vidDuration > 0 && vidTime >= vidDuration - 2) {
          if (onAutoNext && !autoPlayTriggeredRef.current) {
            autoPlayTriggeredRef.current = true;
            onAutoNext();
          }
        }
      }

      if (data.event === "complete") {
        connection.reportPlaybackActive();
        if (onProgress) onProgress(999999);
        if (onAutoNext && !autoPlayTriggeredRef.current) {
          autoPlayTriggeredRef.current = true;
          onAutoNext();
        }
      }

      if (data.event === "error") {
        connection.reportPlaybackWarning(
          `${currentSource.name} reported a playback error. Try reloading or switching sources.`
        );
      }

      // EmbedMaster events
      if (data.source === "embedmaster_player") {
        if (data.event === "play" || data.event === "time") {
          connection.reportPlaybackActive();
        }
        if (data.event === "ended") {
          if (onAutoNext && !autoPlayTriggeredRef.current) {
            autoPlayTriggeredRef.current = true;
            onAutoNext();
          }
        }
        if (data.event === "error") {
          connection.reportPlaybackWarning(
            `${currentSource.name} encountered a playback interruption.`
          );
        }
      }

      // VidLink events
      if (data.type === "video.ended" || data.type === "video.next") {
        if (onProgress && data.type === "video.ended") onProgress(999999);
        if (onAutoNext && !autoPlayTriggeredRef.current) {
          autoPlayTriggeredRef.current = true;
          onAutoNext();
        }
      }

      if (data.type === "video.progress" && data.data) {
        const { time, duration } = data.data;
        if (typeof time === "number") {
          connection.reportPlaybackActive();
          if (onProgress) onProgress(time);
          if (typeof duration === "number" && duration > 0 && time >= duration - 2) {
            if (onAutoNext && !autoPlayTriggeredRef.current) {
              autoPlayTriggeredRef.current = true;
              onAutoNext();
            }
          }
        }
      }

      // NovusCloud episode end event
      if (data.type === "NEXT_EPISODE") {
        if (onAutoNext && !autoPlayTriggeredRef.current) {
          autoPlayTriggeredRef.current = true;
          onAutoNext();
        }
        return;
      }

      // Yenime / AniSrc standard PLAYER_EVENT bridge
      if (data.type === "PLAYER_EVENT" && data.data && typeof data.data === "object") {
        const pEvt = String(data.data.event || data.data.player_status || "");
        const curT =
          typeof data.data.currentTime === "number"
            ? data.data.currentTime
            : typeof data.data.player_progress === "number"
            ? data.data.player_progress
            : null;
        if (pEvt === "play" || pEvt === "playing" || pEvt === "seeked" || pEvt === "loadedmetadata") {
          connection.reportPlaybackActive();
        }
        if ((pEvt === "timeupdate" || pEvt === "playing") && curT !== null) {
          if (curT > 0.5) connection.reportPlaybackActive();
          if (onProgress) onProgress(curT);
        }
        if (pEvt === "ended" || pEvt === "completed") {
          if (onAutoNext && !autoPlayTriggeredRef.current) {
            autoPlayTriggeredRef.current = true;
            onAutoNext();
          }
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [
    animeId,
    episode,
    tmdbSeason,
    onProgress,
    onAutoNext,
    currentSource.name,
    connection.reportPlaybackActive,
    connection.reportPlaybackWarning,
  ]);

  // Only send seek/play postMessages for VidLink — others don't support it
  useEffect(() => {
    if (
      connection.status === "ready" &&
      iframeRef.current?.contentWindow &&
      startProgress !== undefined &&
      currentSource.provider === "vidlink"
    ) {
      iframeRef.current.contentWindow.postMessage(
        { type: "player.seek", data: startProgress },
        "*"
      );
      iframeRef.current.contentWindow.postMessage({ type: "player.play" }, "*");
    }
  }, [startProgress, connection.status, connection.iframeKey, currentSource.provider]);

  const handleSourceChange = useCallback(
    (provider: string) => {
      userPickedRef.current = true;
      setSelectedProvider(provider);
      setSwitchNonce((n) => n + 1);
      setShowSources(false);
      // Clicking a source button IS a direct user gesture; unlock Source 1 cleanly
      if (provider === "animeplay") {
        setIsClickUnlocked(true);
      }
      try {
        localStorage.setItem(sourcePrefKey, provider);
        localStorage.setItem(globalPrefKey, provider);
      } catch {}
    },
    [sourcePrefKey, globalPrefKey]
  );

  const switchSource = useCallback(() => {
    if (providers.length <= 1) return;
    const currentIdx = providers.findIndex((p) => p.provider === currentSource.provider);
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % providers.length : 0;
    const nextProvider = providers[nextIdx];
    if (nextProvider) {
      handleSourceChange(nextProvider.provider);
    }
  }, [providers, currentSource.provider, handleSourceChange]);

  const retrySource = useCallback(() => {
    if (isAnimePlaySource && !isClickUnlocked) {
      setIsClickUnlocked(true);
      return;
    }
    connection.retry({ rotateMirror: true });
  }, [isAnimePlaySource, isClickUnlocked, connection]);

  const handleClickUnlock = useCallback(() => {
    setIsClickUnlocked(true);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      if (e.key === "t" || e.key === "T") {
        onToggleTheater?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onToggleTheater]);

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

  const isLoading = connection.status === "connecting" || connection.status === "slow";
  const isError = connection.status === "error" || connection.status === "offline";
  const needsClickUnlock = isAnimePlaySource && !isClickUnlocked;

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
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                showSources ? "rotate-180 text-black/70" : "text-white/60"
              }`}
            />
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
                {providers.map((source) => {
                  const isActive = currentSource.provider === source.provider;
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
                      onClick={() => handleSourceChange(source.provider)}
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
            onClick={retrySource}
            className="flex items-center gap-1.5 h-9 px-3.5 bg-white/[0.08] hover:bg-white/15 border border-white/10 text-white/90 hover:text-white rounded-full text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95"
            title="Reload video player"
          >
            <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Reload</span>
          </button>
        </div>
      </div>

      {/* Non-blocking mid-playback network / stream recovery bar */}
      {(connection.networkNotice || connection.playbackWarning) &&
        connection.status === "ready" && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold shadow-lg animate-fade-in">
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
                onClick={retrySource}
                className="px-3 py-1.5 bg-amber-500/25 hover:bg-amber-500/40 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Source
              </button>
              {providers.length > 1 && (
                <button
                  type="button"
                  onClick={switchSource}
                  className="px-3 py-1.5 bg-[#4B5694] hover:bg-[#7288AE] text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" /> Switch Source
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
        ref={playerRef}
        className="w-full aspect-video rounded-2xl overflow-hidden shadow-2xl bg-black ring-1 ring-white/10 relative"
      >
        {isError ? (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-black via-zinc-900 to-black">
            <div className="text-center p-8 max-w-sm">
              <div
                className={`w-16 h-16 mx-auto mb-4 rounded-2xl flex items-center justify-center ${
                  connection.status === "offline"
                    ? "bg-amber-500/10 text-amber-400"
                    : "bg-red-500/10 text-red-400/70"
                }`}
              >
                {connection.status === "offline" ? (
                  <WifiOff className="w-9 h-9" />
                ) : (
                  <RotateCcw className="w-10 h-10" />
                )}
              </div>
              <p className="text-white/75 text-sm mb-5 font-medium">
                {connection.errorMessage || `${currentSource.name} failed to load`}
              </p>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={retrySource}
                  className="px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" /> Try Again
                </button>
                {providers.length > 1 && (
                  <button
                    type="button"
                    onClick={switchSource}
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
        ) : needsClickUnlock ? (
          <button
            type="button"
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
          <>
            {connection.shouldMountIframe && connection.activeUrl ? (
              <iframe
                key={connection.iframeKey}
                ref={iframeRef}
                src={connection.activeUrl}
                className="w-full h-full border-0 bg-black"
                style={{
                  backgroundColor: "#000000",
                }}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
                allowFullScreen={true}
                referrerPolicy="origin"
                title={`${animeTitle} - Episode ${episode}`}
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
                  Still loading...
                </span>
                <button
                  type="button"
                  onClick={retrySource}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold cursor-pointer flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Retry
                </button>
                {providers.length > 1 && (
                  <button
                    type="button"
                    onClick={switchSource}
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
