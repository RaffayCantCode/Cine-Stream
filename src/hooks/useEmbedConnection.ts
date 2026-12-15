"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  invalidateOriginWarmup,
  preconnectEmbedOrigins,
  probeOriginReachability,
  type OriginProbeResult,
} from "@/lib/embed-warmup";

export type EmbedConnectionStatus =
  | "idle"
  | "offline"
  | "connecting"
  | "slow"
  | "retrying"
  | "ready"
  | "error";

export interface UseEmbedConnectionOptions {
  /** Primary embed URL for the currently selected source. */
  url: string | null | undefined;
  /** Optional fallback mirror URLs for this same source (cycled on retry). */
  alternateUrls?: readonly string[];
  /** Unique identifier for the current source/media combination (e.g. `${mediaId}-${server}`). */
  sourceKey: string;
  /** Whether the iframe is allowed to load (e.g. false while waiting for Click-to-Play). */
  enabled?: boolean;
  /** Optional external reload counter; incrementing triggers a clean fresh retry of the active source. */
  reloadSignal?: number;
  /** Display name of the current source for user-facing error messages. */
  sourceName?: string;
  /** Max automatic retries for genuine fast-fail / network errors (default: 1, never infinite). */
  maxAutoRetries?: number;
  /** Callback fired when an iframe cleanly finishes loading for the current session. */
  onCleanLoad?: (iframe: HTMLIFrameElement) => void;
}

export interface UseEmbedConnectionResult {
  status: EmbedConnectionStatus;
  /** The active URL to pass to `<iframe src={activeUrl} />` (may rotate to an alternate mirror on retry). */
  activeUrl: string;
  /** Strictly unique React key per source + session + attempt so every switch/retry mounts a clean iframe. */
  iframeKey: string;
  /** True while the iframe should be mounted in the DOM. */
  shouldMountIframe: boolean;
  /** Number of retries attempted for the current source session. */
  attempt: number;
  /** Human-readable error message when `status === "error"` or `status === "offline"`. */
  errorMessage: string | null;
  /** True if the network dropped while playback was already active, or recovered after a drop. */
  networkNotice: "offline" | "restored" | null;
  /** True if a playback-level interruption/stall was detected after the iframe loaded. */
  playbackWarning: string | null;
  /** True if the browser currently reports a slow connection profile. */
  isSlowNetwork: boolean;
  /** Attach to `<iframe onLoad={handleIframeLoad} />`. */
  handleIframeLoad: (e: React.SyntheticEvent<HTMLIFrameElement>) => void;
  /** Attach to `<iframe onError={handleIframeError} />`. */
  handleIframeError: () => void;
  /** User-initiated clean retry (cycles mirror if alternates exist, resets error state, never reloads page). */
  retry: (options?: { rotateMirror?: boolean }) => void;
  /** Report confirmed live playback activity from a verified postMessage bridge. */
  reportPlaybackActive: () => void;
  /** Report a confirmed playback failure/stall from a verified postMessage bridge. */
  reportPlaybackWarning: (message: string) => void;
  /** Report a fatal player error from a verified postMessage bridge (transitions to error UI). */
  reportFatalError: (message: string) => void;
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

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Bulletproof, race-free connection lifecycle manager for third-party streaming iframes.
 *
 * Guarantees:
 * 1. Every source switch, episode change, or retry increments a monotonic `sessionId`,
 *    synchronously invalidating all previous timers, AbortControllers, probes, and iframe events.
 * 2. Mounts the real `<iframe>` immediately (no blocking warmup gate) while running a single
 *    abortable reachability check concurrently to detect Chrome's `chrome-error://` error pages.
 * 3. Never prematurely kills a genuinely slow connection — transitions to a non-blocking `"slow"`
 *    state with quick Retry / Next Source controls while keeping the iframe alive.
 * 4. Handles browser offline/online transitions cleanly without corrupting player state or
 *    requiring a page reload.
 * 5. Guarantees complete isolation between sources: a failure on Source A can never poison Source B,
 *    and re-selecting Source A starts completely fresh.
 */
export function useEmbedConnection({
  url,
  alternateUrls,
  sourceKey,
  enabled = true,
  reloadSignal = 0,
  sourceName = "This source",
  maxAutoRetries = 1,
  onCleanLoad,
}: UseEmbedConnectionOptions): UseEmbedConnectionResult {
  // Build deduplicated ordered mirror list for this source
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

  // Monotonic session ID: incremented on EVERY source switch, URL change, or retry.
  // Any async callback or event whose captured `sid !== sessionIdRef.current` is ignored.
  const sessionIdRef = useRef(0);
  const [sessionId, setSessionId] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [mirrorIndex, setMirrorIndex] = useState(0);
  const [isRetryDelay, setIsRetryDelay] = useState(false);
  const [status, setStatus] = useState<EmbedConnectionStatus>(() =>
    enabled && url ? "connecting" : "idle"
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [networkNotice, setNetworkNotice] = useState<"offline" | "restored" | null>(null);
  const [playbackWarning, setPlaybackWarning] = useState<string | null>(null);
  const [isSlowNetwork, setIsSlowNetwork] = useState<boolean>(false);

  // Refs for clean async cancellation and accurate timing
  const statusRef = useRef<EmbedConnectionStatus>(status);
  statusRef.current = status;
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onCleanLoadRef = useRef(onCleanLoad);
  onCleanLoadRef.current = onCleanLoad;
  const sourceNameRef = useRef(sourceName);
  sourceNameRef.current = sourceName;
  const mirrorUrlsRef = useRef(mirrorUrls);
  mirrorUrlsRef.current = mirrorUrls;

  const probeAbortRef = useRef<AbortController | null>(null);
  const probeResultRef = useRef<OriginProbeResult | null>(null);
  const mountedAtRef = useRef<number>(nowMs());
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeUrl = mirrorUrls[mirrorIndex % Math.max(mirrorUrls.length, 1)] || "";

  const clearAllTimersAndProbes = useCallback(() => {
    if (slowTimerRef.current) {
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (retryDelayTimerRef.current) {
      clearTimeout(retryDelayTimerRef.current);
      retryDelayTimerRef.current = null;
    }
    if (probeAbortRef.current) {
      probeAbortRef.current.abort();
      probeAbortRef.current = null;
    }
    probeResultRef.current = null;
  }, []);

  // Begin a brand-new isolated load session
  const startSession = useCallback(
    (nextAttempt: number, nextMirrorIndex: number, mode: "connecting" | "retrying" = "connecting") => {
      clearAllTimersAndProbes();
      const nextSid = sessionIdRef.current + 1;
      sessionIdRef.current = nextSid;

      const targetUrl =
        mirrorUrlsRef.current[nextMirrorIndex % Math.max(mirrorUrlsRef.current.length, 1)] || "";

      setSessionId(nextSid);
      setAttempt(nextAttempt);
      setMirrorIndex(nextMirrorIndex);
      setIsRetryDelay(false);
      setPlaybackWarning(null);
      setNetworkNotice(null);

      if (!enabledRef.current || !targetUrl) {
        setStatus("idle");
        setErrorMessage(null);
        return;
      }

      if (!isBrowserOnline()) {
        setStatus("offline");
        setErrorMessage("Your internet connection appears to be offline.");
        return;
      }

      setErrorMessage(null);
      setStatus(mode);
      mountedAtRef.current = nowMs();

      // Lightweight DNS/TCP/TLS hint (non-blocking, zero hidden iframes)
      preconnectEmbedOrigins([targetUrl]);

      // Adaptive thresholds based on network profile
      const slowNet = detectSlowNetwork();
      setIsSlowNetwork(slowNet);
      const slowThresholdMs = slowNet ? 12000 : 7500;
      const hardTimeoutMs = slowNet ? 38000 : 24000;

      // Concurrent non-blocking reachability probe for ONLY this active source's origin.
      // Never blocks mounting the iframe; lets us detect Chrome's chrome-error:// pages accurately.
      const abortController = new AbortController();
      probeAbortRef.current = abortController;
      probeResultRef.current = null;

      void probeOriginReachability(targetUrl, {
        signal: abortController.signal,
        timeoutMs: Math.min(slowThresholdMs + 2500, 12000),
      }).then((res) => {
        if (nextSid !== sessionIdRef.current) return;
        probeResultRef.current = res;

        // If the probe confirmed a hard network/DNS/TLS failure AND the iframe already
        // finished loading (meaning Chrome rendered its "Site failed to connect" error page),
        // rescue the user instead of leaving Chrome's broken error frame visible.
        if (res === "unreachable" && statusRef.current === "ready") {
          if (!isBrowserOnline()) {
            setStatus("offline");
            setErrorMessage("Your internet connection appears to be offline.");
          } else if (nextAttempt < maxAutoRetries) {
            setStatus("retrying");
            setIsRetryDelay(true);
            retryDelayTimerRef.current = setTimeout(() => {
              if (nextSid !== sessionIdRef.current) return;
              const nextMirror =
                mirrorUrlsRef.current.length > 1
                  ? (nextMirrorIndex + 1) % mirrorUrlsRef.current.length
                  : nextMirrorIndex;
              startSession(nextAttempt + 1, nextMirror, "retrying");
            }, 500);
          } else {
            setStatus("error");
            setErrorMessage(
              `${sourceNameRef.current} couldn't be reached. The provider may be temporarily unavailable or blocked on your network.`
            );
          }
        }
      });

      // Slow-connection hint: NEVER kills the iframe! Keeps it loading while offering Retry / Switch controls.
      slowTimerRef.current = setTimeout(() => {
        if (nextSid !== sessionIdRef.current) return;
        if (statusRef.current === "connecting" || statusRef.current === "retrying") {
          setStatus("slow");
        }
      }, slowThresholdMs);

      // Hard timeout: prevents infinite loading spinners if a request truly never resolves.
      timeoutTimerRef.current = setTimeout(() => {
        if (nextSid !== sessionIdRef.current) return;
        if (
          statusRef.current !== "connecting" &&
          statusRef.current !== "retrying" &&
          statusRef.current !== "slow"
        ) {
          return;
        }

        if (!isBrowserOnline()) {
          setStatus("offline");
          setErrorMessage("Your internet connection appears to be offline.");
          return;
        }

        invalidateOriginWarmup(targetUrl);

        if (nextAttempt < maxAutoRetries) {
          setStatus("retrying");
          setIsRetryDelay(true);
          const nextMirror =
            mirrorUrlsRef.current.length > 1
              ? (nextMirrorIndex + 1) % mirrorUrlsRef.current.length
              : nextMirrorIndex;
          retryDelayTimerRef.current = setTimeout(() => {
            if (nextSid !== sessionIdRef.current) return;
            startSession(nextAttempt + 1, nextMirror, "retrying");
          }, 400);
          return;
        }

        setStatus("error");
        setErrorMessage(
          probeResultRef.current === "unreachable"
            ? `${sourceNameRef.current} failed to connect. The server may be down or blocked.`
            : `${sourceNameRef.current} took too long to respond. Try retrying or switching to another source.`
        );
      }, hardTimeoutMs);
    },
    [clearAllTimersAndProbes, maxAutoRetries]
  );

  // Reset completely whenever sourceKey, primary url, or enabled changes.
  // Note: `sourceKey` + `url` guarantees every source switch starts from a 100% clean slate.
  useEffect(() => {
    startSession(0, 0, "connecting");
    return () => {
      // Invalidate session & cancel all pending work on unmount or switch
      sessionIdRef.current += 1;
      clearAllTimersAndProbes();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, url, enabled]);

  // Respond to external reloadSignal increments WITHOUT poisoning future source switches.
  const lastReloadSignalRef = useRef(reloadSignal);
  useEffect(() => {
    if (reloadSignal !== lastReloadSignalRef.current) {
      lastReloadSignalRef.current = reloadSignal;
      if (enabled && url) {
        invalidateOriginWarmup(activeUrl || url);
        const nextMirror =
          mirrorUrls.length > 1 ? (mirrorIndex + 1) % mirrorUrls.length : 0;
        startSession(0, nextMirror, "connecting");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadSignal]);

  // Monitor browser online/offline & network quality changes cleanly
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleOffline = () => {
      const current = statusRef.current;
      if (current === "ready") {
        // Don't destroy active buffered playback; show a non-blocking banner instead
        setNetworkNotice("offline");
      } else if (current !== "idle") {
        clearAllTimersAndProbes();
        setStatus("offline");
        setErrorMessage("Your internet connection was interrupted. Waiting to reconnect...");
      }
    };

    const handleOnline = () => {
      setIsSlowNetwork(detectSlowNetwork());
      const current = statusRef.current;
      if (current === "offline" || current === "error") {
        // Auto-recover cleanly once the network returns (with brief settle delay)
        const sid = sessionIdRef.current;
        if (retryDelayTimerRef.current) clearTimeout(retryDelayTimerRef.current);
        retryDelayTimerRef.current = setTimeout(() => {
          if (sid !== sessionIdRef.current || !enabledRef.current) return;
          startSession(0, 0, "connecting");
        }, 450);
      } else if (current === "ready") {
        setNetworkNotice("restored");
      }
    };

    const conn = getNetworkConnection();
    const handleConnChange = () => {
      setIsSlowNetwork(detectSlowNetwork());
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    conn?.addEventListener?.("change", handleConnChange);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      conn?.removeEventListener?.("change", handleConnChange);
    };
  }, [clearAllTimersAndProbes, startSession]);

  // Handle iframe onLoad with stale-session protection and Chrome error-page detection
  const handleIframeLoad = useCallback(
    (e: React.SyntheticEvent<HTMLIFrameElement>) => {
      const sid = sessionIdRef.current;
      const iframe = e.currentTarget;

      if (!enabledRef.current) return;

      // Clear load-timeout watchdogs since the navigation completed
      if (slowTimerRef.current) {
        clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
      if (timeoutTimerRef.current) {
        clearTimeout(timeoutTimerRef.current);
        timeoutTimerRef.current = null;
      }

      // If browser is offline right now, onLoad fired on Chrome's offline error page
      if (!isBrowserOnline()) {
        setStatus("offline");
        setErrorMessage("Your internet connection appears to be offline.");
        return;
      }

      const elapsed = nowMs() - mountedAtRef.current;
      const probe = probeResultRef.current;

      // Case 1: Concurrent reachability probe already confirmed the origin is unreachable
      if (probe === "unreachable") {
        if (attemptRef.current < maxAutoRetries) {
          setStatus("retrying");
          setIsRetryDelay(true);
          const nextAttempt = attemptRef.current + 1;
          const nextMirror =
            mirrorUrlsRef.current.length > 1
              ? (mirrorIndex + 1) % mirrorUrlsRef.current.length
              : mirrorIndex;
          retryDelayTimerRef.current = setTimeout(() => {
            if (sid !== sessionIdRef.current) return;
            startSession(nextAttempt, nextMirror, "retrying");
          }, 450);
          return;
        }
        setStatus("error");
        setErrorMessage(
          `${sourceNameRef.current} failed to connect. The provider may be temporarily unavailable or blocked.`
        );
        return;
      }

      // Case 2: Suspiciously fast onLoad (<75ms) on first attempt — classic signature of
      // instant chrome-error://chromewebdata/ on a cold QUIC/TLS reset.
      // Verify with an abortable probe before deciding whether to retry once.
      if (attemptRef.current === 0 && elapsed >= 0 && elapsed < 75) {
        const targetUrl = activeUrl;
        const verifyController = new AbortController();
        probeAbortRef.current?.abort();
        probeAbortRef.current = verifyController;

        void probeOriginReachability(targetUrl, {
          signal: verifyController.signal,
          timeoutMs: 3500,
        }).then((verifyResult) => {
          if (sid !== sessionIdRef.current) return;
          probeResultRef.current = verifyResult;

          if (verifyResult === "aborted") return;

          if (verifyResult === "unreachable") {
            if (attemptRef.current < maxAutoRetries) {
              setStatus("retrying");
              setIsRetryDelay(true);
              retryDelayTimerRef.current = setTimeout(() => {
                if (sid !== sessionIdRef.current) return;
                const nextMirror =
                  mirrorUrlsRef.current.length > 1
                    ? (mirrorIndex + 1) % mirrorUrlsRef.current.length
                    : mirrorIndex;
                startSession(attemptRef.current + 1, nextMirror, "retrying");
              }, 450);
            } else {
              setStatus("error");
              setErrorMessage(
                `${sourceNameRef.current} failed to connect. Try retrying or switching to another source.`
              );
            }
            return;
          }

          // Origin is reachable but the first frame loaded in <75ms (cold QUIC/connection reset):
          // perform one clean remount after a brief pause. On attempt >= 1 we always accept onLoad.
          if (attemptRef.current < maxAutoRetries) {
            setStatus("retrying");
            setIsRetryDelay(true);
            retryDelayTimerRef.current = setTimeout(() => {
              if (sid !== sessionIdRef.current) return;
              startSession(attemptRef.current + 1, mirrorIndex, "retrying");
            }, 250);
            return;
          }

          setStatus("ready");
          setErrorMessage(null);
          onCleanLoadRef.current?.(iframe);
        });
        return;
      }

      // Normal successful iframe load
      setStatus("ready");
      setErrorMessage(null);
      onCleanLoadRef.current?.(iframe);
    },
    [activeUrl, maxAutoRetries, mirrorIndex, startSession]
  );

  // Handle explicit iframe onError event
  const handleIframeError = useCallback(() => {
    const sid = sessionIdRef.current;
    if (!enabledRef.current) return;

    if (slowTimerRef.current) {
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }

    if (!isBrowserOnline()) {
      setStatus("offline");
      setErrorMessage("Your internet connection appears to be offline.");
      return;
    }

    invalidateOriginWarmup(activeUrl);

    if (attemptRef.current < maxAutoRetries) {
      setStatus("retrying");
      setIsRetryDelay(true);
      const nextAttempt = attemptRef.current + 1;
      const nextMirror =
        mirrorUrlsRef.current.length > 1
          ? (mirrorIndex + 1) % mirrorUrlsRef.current.length
          : mirrorIndex;
      retryDelayTimerRef.current = setTimeout(() => {
        if (sid !== sessionIdRef.current) return;
        startSession(nextAttempt, nextMirror, "retrying");
      }, 450);
      return;
    }

    setStatus("error");
    setErrorMessage(
      `${sourceNameRef.current} failed to load. Try retrying or switch to another source.`
    );
  }, [activeUrl, maxAutoRetries, mirrorIndex, startSession]);

  // Manual retry (resets error & starts fresh; optionally cycles to next mirror URL)
  const retry = useCallback(
    (options?: { rotateMirror?: boolean }) => {
      if (!enabledRef.current || mirrorUrlsRef.current.length === 0) return;
      invalidateOriginWarmup(activeUrl);
      const shouldRotate = options?.rotateMirror ?? mirrorUrlsRef.current.length > 1;
      const nextMirror =
        shouldRotate && mirrorUrlsRef.current.length > 1
          ? (mirrorIndex + 1) % mirrorUrlsRef.current.length
          : mirrorIndex;
      startSession(0, nextMirror, "connecting");
    },
    [activeUrl, mirrorIndex, startSession]
  );

  const reportPlaybackActive = useCallback(() => {
    setPlaybackWarning(null);
    setNetworkNotice(null);
    if (statusRef.current !== "ready") {
      if (slowTimerRef.current) {
        clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
      if (timeoutTimerRef.current) {
        clearTimeout(timeoutTimerRef.current);
        timeoutTimerRef.current = null;
      }
      setStatus("ready");
      setErrorMessage(null);
    }
  }, []);

  const reportPlaybackWarning = useCallback((message: string) => {
    setPlaybackWarning(message);
  }, []);

  const reportFatalError = useCallback(
    (message: string) => {
      clearAllTimersAndProbes();
      setStatus("error");
      setErrorMessage(message);
    },
    [clearAllTimersAndProbes]
  );

  const dismissNotices = useCallback(() => {
    setNetworkNotice(null);
    setPlaybackWarning(null);
  }, []);

  const shouldMountIframe = Boolean(
    enabled &&
      activeUrl &&
      !isRetryDelay &&
      status !== "idle" &&
      status !== "offline" &&
      status !== "error"
  );

  const iframeKey = `${sourceKey}::${sessionId}::${attempt}::${mirrorIndex}`;

  return {
    status,
    activeUrl,
    iframeKey,
    shouldMountIframe,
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
    reportFatalError,
    dismissNotices,
  };
}
