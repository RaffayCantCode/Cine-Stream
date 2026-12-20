"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { preconnectEmbedOrigins } from "@/lib/embed-warmup";

export type EmbedConnectionStatus =
  | "idle"
  | "offline"
  | "connecting"
  | "slow"
  | "ready"
  | "error";

export interface UseEmbedConnectionOptions {
  /** Primary embed URL for the currently selected source. */
  url: string | null | undefined;
  /** Optional fallback mirror URLs for this same source (cycled on manual retry). */
  alternateUrls?: readonly string[];
  /** Unique identifier for the current source/media combination. */
  sourceKey: string;
  /** Whether the iframe is allowed to load (e.g. false while waiting for Click-to-Play). */
  enabled?: boolean;
  /** Optional external reload counter; incrementing triggers a clean fresh reload of the active source. */
  reloadSignal?: number;
  /** Display name of the current source for user-facing messages. */
  sourceName?: string;
  /** Callback fired when an iframe finishes loading for the current session. */
  onCleanLoad?: (iframe: HTMLIFrameElement) => void;
}

export interface UseEmbedConnectionResult {
  status: EmbedConnectionStatus;
  /** The active URL to pass to `<iframe src={activeUrl} />`. */
  activeUrl: string;
  /** Strictly unique React key per source + session + mirror so every switch/reload mounts a clean iframe. */
  iframeKey: string;
  /** True while the iframe should be mounted in the DOM. */
  shouldMountIframe: boolean;
  /** True during the brief initial loading state (~1.8s max or until onLoad) before revealing the iframe. */
  isOverlayVisible: boolean;
  /** Number of manual retries/reloads in the current session. */
  attempt: number;
  /** Human-readable error message when `status === "error"` or `status === "offline"`. */
  errorMessage: string | null;
  /** Non-blocking notice if the browser went offline/online during playback. */
  networkNotice: "offline" | "restored" | null;
  /** Non-blocking warning if an embed reported a stream error or stall. */
  playbackWarning: string | null;
  /** True if the browser currently reports a slow connection profile. */
  isSlowNetwork: boolean;
  /** Attach to `<iframe onLoad={handleIframeLoad} />`. */
  handleIframeLoad: (e: React.SyntheticEvent<HTMLIFrameElement>) => void;
  /** Attach to `<iframe onError={handleIframeError} />`. */
  handleIframeError: () => void;
  /** User-initiated clean retry/reload (cycles mirror if alternates exist, never reloads the page). */
  retry: (options?: { rotateMirror?: boolean }) => void;
  /** Report confirmed live playback activity from a verified postMessage bridge. */
  reportPlaybackActive: () => void;
  /** Show a non-blocking, dismissible recovery prompt without unmounting the player. */
  reportPlaybackWarning: (message: string) => void;
  /** Dismiss non-blocking network/playback notices. */
  dismissNotices: () => void;
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getNetworkConnection(): NetworkInformationLike | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

function detectSlowNetwork(): boolean {
  const conn = getNetworkConnection();
  if (!conn) return false;
  if (conn.saveData) return true;
  if (conn.effectiveType === "slow-2g" || conn.effectiveType === "2g" || conn.effectiveType === "3g") {
    return true;
  }
  if (typeof conn.downlink === "number" && conn.downlink > 0 && conn.downlink < 2) {
    return true;
  }
  if (typeof conn.rtt === "number" && conn.rtt > 400) {
    return true;
  }
  return false;
}

function isBrowserOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

/**
 * Race-free, zero-false-alarm connection lifecycle hook for third-party streaming iframes.
 *
 * Core guarantees:
 * 1. Every source switch, episode change, or manual reload increments a monotonic `sessionId`,
 *    synchronously clearing all timers and giving React a fresh `iframeKey` so stale state
 *    from one source can NEVER interfere with another source.
 * 2. Mounts the real `<iframe>` immediately (no blocking warmup gate, no hidden iframes,
 *    no cross-origin fetch probes that can falsely reject due to ad-blockers/Cloudflare/QUIC).
 * 3. NEVER unmounts, auto-reloads, or replaces a mounted iframe with "Source Unavailable"
 *    based on timeouts or background probes — even if a third-party tracker delays `onLoad`,
 *    the spinner clears automatically so the user can interact with the video immediately,
 *    with only a small non-blocking bottom pill offering Retry / Next Source if needed.
 * 4. Shows the full error view ONLY on genuine browser `offline` (before load) or explicit
 *    `<iframe onError>`.
 */
export function useEmbedConnection({
  url,
  alternateUrls,
  sourceKey,
  enabled = true,
  reloadSignal = 0,
  sourceName = "This source",
  onCleanLoad,
}: UseEmbedConnectionOptions): UseEmbedConnectionResult {
  const mirrorUrls = useMemo(() => {
    const list: string[] = [];
    if (url) list.push(url);
    if (alternateUrls) {
      for (const alt of alternateUrls) {
        if (alt && !list.includes(alt)) list.push(alt);
      }
    }
    return list;
  }, [url, alternateUrls]);

  const currentKey = `${sourceKey}::${url ?? ""}::${enabled}`;
  const sessionIdRef = useRef(1);
  const [sessionId, setSessionId] = useState(1);
  const [syncedKey, setSyncedKey] = useState(currentKey);
  const [attempt, setAttempt] = useState(0);
  const [mirrorIndex, setMirrorIndex] = useState(0);
  const [status, setStatus] = useState<EmbedConnectionStatus>(() =>
    enabled && url ? "connecting" : "idle"
  );
  const [isOverlayVisible, setIsOverlayVisible] = useState<boolean>(() =>
    Boolean(enabled && url)
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [networkNotice, setNetworkNotice] = useState<"offline" | "restored" | null>(null);
  const [playbackWarning, setPlaybackWarning] = useState<string | null>(null);
  const [isSlowNetwork, setIsSlowNetwork] = useState<boolean>(false);

  const statusRef = useRef<EmbedConnectionStatus>(status);
  statusRef.current = status;
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  const mirrorIndexRef = useRef(mirrorIndex);
  mirrorIndexRef.current = mirrorIndex;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onCleanLoadRef = useRef(onCleanLoad);
  onCleanLoadRef.current = onCleanLoad;
  const sourceNameRef = useRef(sourceName);
  sourceNameRef.current = sourceName;
  const mirrorUrlsRef = useRef(mirrorUrls);
  mirrorUrlsRef.current = mirrorUrls;

  const overlayRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spinnerRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onlineRecoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastInitKeyRef = useRef<string>(currentKey);

  const activeUrl = mirrorUrls[mirrorIndex % Math.max(mirrorUrls.length, 1)] || "";

  const clearTimers = useCallback(() => {
    if (overlayRevealTimerRef.current) {
      clearTimeout(overlayRevealTimerRef.current);
      overlayRevealTimerRef.current = null;
    }
    if (spinnerRevealTimerRef.current) {
      clearTimeout(spinnerRevealTimerRef.current);
      spinnerRevealTimerRef.current = null;
    }
    if (onlineRecoverTimerRef.current) {
      clearTimeout(onlineRecoverTimerRef.current);
      onlineRecoverTimerRef.current = null;
    }
    if (autoRetryTimerRef.current) {
      clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    }
  }, []);

  const armSession = useCallback(
    (activeSid: number, targetUrl: string) => {
      clearTimers();

      if (!enabledRef.current || !targetUrl) {
        setStatus("idle");
        setIsOverlayVisible(false);
        setErrorMessage(null);
        return;
      }

      if (!isBrowserOnline()) {
        setStatus("offline");
        setIsOverlayVisible(false);
        setErrorMessage("Your internet connection appears to be offline.");
        return;
      }

      setErrorMessage(null);
      if (statusRef.current !== "ready") {
        setStatus("connecting");
        setIsOverlayVisible(true);
      }

      // Lightweight DNS + preconnect hint only (zero hidden iframes, zero blocking)
      preconnectEmbedOrigins([targetUrl]);

      const slowNet = detectSlowNetwork();
      setIsSlowNetwork(slowNet);

      // Reveal the iframe after ~1.8s so the embed's own play UI is never hidden behind
      // a dark curtain while slow third-party analytics/trackers finish loading.
      overlayRevealTimerRef.current = setTimeout(() => {
        if (activeSid !== sessionIdRef.current) return;
        setIsOverlayVisible(false);
      }, 1800);

      // Surface a non-blocking "slow" recovery pill after 7s (10s on slow networks)
      // if onLoad still hasn't fired, while keeping the live iframe mounted.
      const slowPillMs = slowNet ? 10000 : 7000;
      spinnerRevealTimerRef.current = setTimeout(() => {
        if (activeSid !== sessionIdRef.current) return;
        if (statusRef.current === "connecting") {
          setIsOverlayVisible(false);
          setStatus("slow");
        }
      }, slowPillMs);
    },
    [clearTimers]
  );

  const startSession = useCallback(
    (nextAttempt: number, nextMirrorIndex: number) => {
      clearTimers();
      const nextSid = sessionIdRef.current + 1;
      sessionIdRef.current = nextSid;

      const targetUrl =
        mirrorUrlsRef.current[nextMirrorIndex % Math.max(mirrorUrlsRef.current.length, 1)] || "";

      setSessionId(nextSid);
      setAttempt(nextAttempt);
      setMirrorIndex(nextMirrorIndex);
      setPlaybackWarning(null);
      setNetworkNotice(null);

      if (!enabledRef.current || !targetUrl) {
        setStatus("idle");
        setIsOverlayVisible(false);
        setErrorMessage(null);
        return;
      }

      if (!isBrowserOnline()) {
        setStatus("offline");
        setIsOverlayVisible(false);
        setErrorMessage("Your internet connection appears to be offline.");
        return;
      }

      setErrorMessage(null);
      setStatus("connecting");
      setIsOverlayVisible(true);
      armSession(nextSid, targetUrl);
    },
    [clearTimers, armSession]
  );

  // Clean isolated reset whenever sourceKey, primary url, or enabled changes.
  // On initial mount, keep sessionId=1 intact so the first <iframe> is NEVER aborted
  // and remounted mid-handshake. On subsequent changes, `shouldMountIframe` is gated
  // on `syncedKey === currentKey` so Render N never mounts a doomed 1ms iframe before
  // `startSession` commits the fresh sessionId.
  useEffect(() => {
    if (lastInitKeyRef.current === currentKey) {
      setSyncedKey(currentKey);
      const targetUrl =
        mirrorUrlsRef.current[mirrorIndexRef.current % Math.max(mirrorUrlsRef.current.length, 1)] ||
        "";
      armSession(sessionIdRef.current, targetUrl);
    } else {
      lastInitKeyRef.current = currentKey;
      setSyncedKey(currentKey);
      startSession(0, 0);
    }
    return () => {
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey]);

  // Respond to external reloadSignal increments cleanly without affecting future switches
  const lastReloadSignalRef = useRef(reloadSignal);
  useEffect(() => {
    if (reloadSignal !== lastReloadSignalRef.current) {
      lastReloadSignalRef.current = reloadSignal;
      if (enabled && url) {
        const nextMirror =
          mirrorUrls.length > 1 ? (mirrorIndex + 1) % mirrorUrls.length : 0;
        startSession(attempt + 1, nextMirror);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadSignal]);

  // Genuine browser offline/online handling (never tears down an already-loaded iframe)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleOffline = () => {
      const current = statusRef.current;
      if (current === "ready" || current === "slow") {
        setNetworkNotice("offline");
      } else if (current === "connecting") {
        clearTimers();
        setStatus("offline");
        setErrorMessage("Your internet connection was interrupted. Waiting to reconnect...");
      }
    };

    const handleOnline = () => {
      setIsSlowNetwork(detectSlowNetwork());
      const current = statusRef.current;
      if (current === "offline" || current === "error") {
        const sid = sessionIdRef.current;
        if (onlineRecoverTimerRef.current) clearTimeout(onlineRecoverTimerRef.current);
        onlineRecoverTimerRef.current = setTimeout(() => {
          if (sid !== sessionIdRef.current || !enabledRef.current) return;
          startSession(0, 0);
        }, 400);
      } else if (current === "ready" || current === "slow") {
        setNetworkNotice("restored");
      }
    };

    const conn = getNetworkConnection();
    const handleConnChange = () => setIsSlowNetwork(detectSlowNetwork());

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    conn?.addEventListener?.("change", handleConnChange);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      conn?.removeEventListener?.("change", handleConnChange);
    };
  }, [clearTimers, startSession]);

  const handleIframeLoad = useCallback(
    (e: React.SyntheticEvent<HTMLIFrameElement>) => {
      if (!enabledRef.current) return;
      if (overlayRevealTimerRef.current) {
        clearTimeout(overlayRevealTimerRef.current);
        overlayRevealTimerRef.current = null;
      }
      if (spinnerRevealTimerRef.current) {
        clearTimeout(spinnerRevealTimerRef.current);
        spinnerRevealTimerRef.current = null;
      }

      if (!isBrowserOnline()) {
        setStatus("offline");
        setIsOverlayVisible(false);
        setErrorMessage("Your internet connection appears to be offline.");
        return;
      }

      setIsOverlayVisible(false);
      setStatus("ready");
      setErrorMessage(null);
      onCleanLoadRef.current?.(e.currentTarget);
    },
    []
  );

  const handleIframeError = useCallback(() => {
    if (!enabledRef.current) return;
    clearTimers();

    if (!isBrowserOnline()) {
      setStatus("offline");
      setErrorMessage("Your internet connection appears to be offline.");
      return;
    }

    // Automatically recover once from transient initial load/redirect failures
    if (attemptRef.current === 0) {
      const sid = sessionIdRef.current;
      setStatus("connecting");
      setErrorMessage(null);
      autoRetryTimerRef.current = setTimeout(() => {
        autoRetryTimerRef.current = null;
        if (sid !== sessionIdRef.current || !enabledRef.current) return;
        const nextMirror =
          mirrorUrlsRef.current.length > 1
            ? (mirrorIndexRef.current + 1) % mirrorUrlsRef.current.length
            : mirrorIndexRef.current;
        startSession(1, nextMirror);
      }, 600);
      return;
    }

    setStatus("error");
    setErrorMessage(
      `${sourceNameRef.current} failed to load. Try retrying or switching to another source.`
    );
  }, [clearTimers, startSession]);

  const retry = useCallback(
    (options?: { rotateMirror?: boolean }) => {
      if (!enabledRef.current || mirrorUrlsRef.current.length === 0) return;
      const shouldRotate = options?.rotateMirror ?? mirrorUrlsRef.current.length > 1;
      const nextMirror =
        shouldRotate && mirrorUrlsRef.current.length > 1
          ? (mirrorIndex + 1) % mirrorUrlsRef.current.length
          : mirrorIndex;
      startSession(attempt + 1, nextMirror);
    },
    [attempt, mirrorIndex, startSession]
  );

  const reportPlaybackActive = useCallback(() => {
    setPlaybackWarning(null);
    setNetworkNotice(null);
    setIsOverlayVisible(false);
    if (statusRef.current !== "ready") {
      if (overlayRevealTimerRef.current) {
        clearTimeout(overlayRevealTimerRef.current);
        overlayRevealTimerRef.current = null;
      }
      if (spinnerRevealTimerRef.current) {
        clearTimeout(spinnerRevealTimerRef.current);
        spinnerRevealTimerRef.current = null;
      }
      setStatus("ready");
      setErrorMessage(null);
    }
  }, []);

  const reportPlaybackWarning = useCallback((message: string) => {
    setPlaybackWarning(message);
  }, []);

  const dismissNotices = useCallback(() => {
    setNetworkNotice(null);
    setPlaybackWarning(null);
    if (statusRef.current === "slow") {
      setStatus("ready");
    }
  }, []);

  const isSynced = syncedKey === currentKey;

  const shouldMountIframe = Boolean(
    isSynced &&
      enabled &&
      activeUrl &&
      status !== "idle" &&
      status !== "offline" &&
      status !== "error"
  );

  const iframeKey = `${sourceKey}::${sessionId}::${attempt}::${mirrorIndex}`;

  return {
    status: isSynced ? status : enabled && url ? "connecting" : "idle",
    activeUrl,
    iframeKey,
    shouldMountIframe,
    isOverlayVisible: isSynced ? isOverlayVisible : Boolean(enabled && url),
    attempt,
    errorMessage,
    networkNotice,
    playbackWarning,
    isSlowNetwork,
    handleIframeLoad,
    handleIframeError,
    retry,
    reportPlaybackActive,
    reportPlaybackWarning,
    dismissNotices,
  };
}
