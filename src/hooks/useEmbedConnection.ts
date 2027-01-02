"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getEmbedOrigin,
  invalidateOriginWarmup,
  isOriginWarmed,
  preconnectEmbedOrigins,
  probeOriginReachability,
  verifyEmbedUrlHealth,
  type EmbedHealthVerifyResult,
  type OriginProbeResult,
} from "@/lib/embed-warmup";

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
  /** Optional fallback mirror URLs for this same source (cycled on retry, never switches provider). */
  alternateUrls?: readonly string[];
  /** Unique identifier for the current source/media combination. */
  sourceKey: string;
  /** Whether the iframe is allowed to load (e.g. false while waiting for Click-to-Play). */
  enabled?: boolean;
  /** Optional external reload counter; incrementing triggers a clean fresh reload of the active source. */
  reloadSignal?: number;
  /** Display name of the current source for user-facing messages. */
  sourceName?: string;
  /** Callback fired when an iframe finishes loading cleanly for the current session. */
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
  /** True while the opaque dark cinema curtain covers the uninitialized iframe canvas. */
  isOverlayVisible: boolean;
  /** Number of retries/reloads in the current session. */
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

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function isUnambiguousHardUpstreamCrash(health: EmbedHealthVerifyResult | null): boolean {
  if (!health || health.healthy || health.indeterminate) return false;
  if (health.reason === "soft_error_page") return true;
  const st = health.status ?? 0;
  // Only hard server crashes (500, 502, 504, Cloudflare 520-526 origin down).
  // Never trigger on 503 (Cloudflare JS challenge), 401/403/429, or edge timeouts.
  return st === 500 || st === 502 || st === 504 || (st >= 520 && st <= 526);
}

/**
 * Zero-false-alarm, zero-forced-switch connection lifecycle hook for streaming iframes.
 *
 * Strict invariants:
 * 1. NEVER force-changes the user's selected source — even if a source takes 5–20+ seconds to load.
 * 2. NEVER times out, unmounts, or restarts a mounted iframe during slow loading, pauses, buffering,
 *    tab switches, or brief Wi-Fi blips while watching.
 * 3. Eliminates white flashes and initial cold-handshake drops via fresh TCP/TLS preconnects,
 *    an opaque dark cinema curtain during initial frame commit, stabilized same-source URL hydration,
 *    and at most ONE fast silent same-source warm reconnect ONLY when an unambiguous initial socket
 *    reset (`<80ms` cold `chrome-error://` + unreachable probe) or hard `502`/`522` crash occurs
 *    within the first 2.5 seconds before any user interaction or playback.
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
  // Stabilize primary URL when `sourceKey` hasn't changed and an iframe on the same origin
  // is already active (e.g. async `malId` hydration proposing `/stream/mal/` 3s after `/stream/ani/`
  // already started loading/playing) so active playback is NEVER restarted mid-stream.
  const lockedSessionRef = useRef<{ sourceKey: string; lockedUrl: string }>({
    sourceKey,
    lockedUrl: url || "",
  });

  if (lockedSessionRef.current.sourceKey !== sourceKey) {
    lockedSessionRef.current = { sourceKey, lockedUrl: url || "" };
  } else if (!lockedSessionRef.current.lockedUrl && url) {
    lockedSessionRef.current.lockedUrl = url;
  } else if (
    url &&
    lockedSessionRef.current.lockedUrl &&
    url !== lockedSessionRef.current.lockedUrl &&
    getEmbedOrigin(url) !== getEmbedOrigin(lockedSessionRef.current.lockedUrl)
  ) {
    // Allow cross-origin upgrade ONLY when a placeholder fallback origin upgrades to the real origin
    // (e.g. anime EmbedMaster upgrading once tmdbId resolves before user started playing)
    lockedSessionRef.current.lockedUrl = url;
  }

  const stablePrimaryUrl = lockedSessionRef.current.lockedUrl || url || "";

  const mirrorUrls = useMemo(() => {
    const list: string[] = [];
    if (stablePrimaryUrl) list.push(stablePrimaryUrl);
    if (url && !list.includes(url)) list.push(url);
    if (alternateUrls) {
      for (const alt of alternateUrls) {
        if (alt && !list.includes(alt)) list.push(alt);
      }
    }
    return list;
  }, [stablePrimaryUrl, url, alternateUrls]);

  const currentKey = `${sourceKey}::${stablePrimaryUrl}::${enabled}`;
  const sessionIdRef = useRef(1);
  const [sessionId, setSessionId] = useState(1);
  const [syncedKey, setSyncedKey] = useState(currentKey);
  const [attempt, setAttempt] = useState(0);
  const [mirrorIndex, setMirrorIndex] = useState(0);
  const [status, setStatus] = useState<EmbedConnectionStatus>(() =>
    enabled && stablePrimaryUrl ? "connecting" : "idle"
  );
  const [isOverlayVisible, setIsOverlayVisible] = useState<boolean>(() =>
    Boolean(enabled && stablePrimaryUrl)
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

  // Per-session lifecycle tracking
  const mountedAtRef = useRef<number>(nowMs());
  const wasOriginWarmAtStartRef = useRef<boolean>(false);
  const iframeMountedInDomRef = useRef<boolean>(false);
  const iframeLoadedAtRef = useRef<number | null>(null);
  const loadedIframeElRef = useRef<HTMLIFrameElement | null>(null);
  const hasVerifiedLifeRef = useRef<boolean>(false);
  const autoRetriedOnceRef = useRef<boolean>(false);
  const clientProbeRef = useRef<OriginProbeResult | null>(null);
  const edgeHealthRef = useRef<EmbedHealthVerifyResult | null>(null);

  const probeAbortRef = useRef<AbortController | null>(null);
  const overlayRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fastLoadVerifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spinnerRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onlineRecoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastInitKeyRef = useRef<string>(currentKey);

  const activeUrl = mirrorUrls[mirrorIndex % Math.max(mirrorUrls.length, 1)] || "";

  const clearTimers = useCallback(() => {
    if (probeAbortRef.current) {
      probeAbortRef.current.abort();
      probeAbortRef.current = null;
    }
    if (overlayRevealTimerRef.current) {
      clearTimeout(overlayRevealTimerRef.current);
      overlayRevealTimerRef.current = null;
    }
    if (fastLoadVerifyTimerRef.current) {
      clearTimeout(fastLoadVerifyTimerRef.current);
      fastLoadVerifyTimerRef.current = null;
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

  const startSessionRef = useRef<(nextAttempt: number, nextMirrorIndex: number) => void>(() => {});

  /**
   * Performs at most ONE fast, silent warm reconnect of the SAME source during the initial
   * 0–2.5s connection handshake (before any user interaction or playback) if an unambiguous
   * cold socket reset or hard 502/522 crash occurred. Never switches providers and never
   * retries more than once automatically.
   */
  const trySingleInitialWarmReconnect = useCallback(
    (activeSid: number) => {
      if (activeSid !== sessionIdRef.current || !enabledRef.current) return false;
      if (hasVerifiedLifeRef.current || autoRetriedOnceRef.current || attemptRef.current > 0) {
        return false;
      }
      // Never auto-restart if more than 2.8s have passed since mount (user may already see/use player)
      if (nowMs() - mountedAtRef.current > 2800) {
        return false;
      }

      if (!isBrowserOnline()) return false;

      autoRetriedOnceRef.current = true;
      clearTimers();

      const mirrors = mirrorUrlsRef.current;
      const curMirror = mirrorIndexRef.current;
      const curUrl = mirrors[curMirror % Math.max(mirrors.length, 1)] || "";
      invalidateOriginWarmup(curUrl);

      const nextMirror = mirrors.length > 1 ? (curMirror + 1) % mirrors.length : curMirror;
      const nextUrl = mirrors[nextMirror] || curUrl;
      if (nextUrl) preconnectEmbedOrigins([nextUrl]);

      setStatus("connecting");
      setIsOverlayVisible(true);
      setErrorMessage(null);

      autoRetryTimerRef.current = setTimeout(() => {
        autoRetryTimerRef.current = null;
        if (activeSid !== sessionIdRef.current || !enabledRef.current || hasVerifiedLifeRef.current) {
          return;
        }
        startSessionRef.current(1, nextMirror);
      }, 300);

      return true;
    },
    [clearTimers]
  );

  const revealCleanIframe = useCallback((activeSid: number, iframeEl: HTMLIFrameElement | null) => {
    if (activeSid !== sessionIdRef.current || !enabledRef.current) return;

    if (overlayRevealTimerRef.current) {
      clearTimeout(overlayRevealTimerRef.current);
      overlayRevealTimerRef.current = null;
    }
    if (spinnerRevealTimerRef.current) {
      clearTimeout(spinnerRevealTimerRef.current);
      spinnerRevealTimerRef.current = null;
    }

    const reveal = () => {
      if (activeSid !== sessionIdRef.current) return;
      setIsOverlayVisible(false);
      setStatus("ready");
      setErrorMessage(null);
      if (iframeEl) {
        onCleanLoadRef.current?.(iframeEl);
      }
    };

    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(reveal);
    } else {
      reveal();
    }
  }, []);

  const armSession = useCallback(
    (activeSid: number, targetUrl: string, isRetryAttempt: boolean) => {
      clearTimers();

      if (!enabledRef.current || !targetUrl) {
        iframeMountedInDomRef.current = false;
        setStatus("idle");
        setIsOverlayVisible(false);
        setErrorMessage(null);
        return;
      }

      if (!isBrowserOnline()) {
        iframeMountedInDomRef.current = false;
        setStatus("offline");
        setIsOverlayVisible(false);
        setErrorMessage("Your internet connection appears to be offline.");
        return;
      }

      mountedAtRef.current = nowMs();
      wasOriginWarmAtStartRef.current = isOriginWarmed(targetUrl);
      iframeMountedInDomRef.current = true;
      iframeLoadedAtRef.current = null;
      loadedIframeElRef.current = null;
      hasVerifiedLifeRef.current = false;
      if (!isRetryAttempt) {
        autoRetriedOnceRef.current = false;
      }
      clientProbeRef.current = null;
      edgeHealthRef.current = null;

      setErrorMessage(null);
      setStatus("connecting");
      setIsOverlayVisible(true);

      // Fresh DNS + TCP/TLS preconnect (recycles idle >8s sockets + warms companion redirect origins)
      preconnectEmbedOrigins([targetUrl]);

      const slowNet = detectSlowNetwork();
      setIsSlowNetwork(slowNet);

      // Run lightweight warmup + initial-handshake diagnostic probes ONLY on attempt 0
      const abortController = new AbortController();
      probeAbortRef.current = abortController;

      void probeOriginReachability(targetUrl, {
        signal: abortController.signal,
        timeoutMs: 5000,
        force: isRetryAttempt,
      }).then((res) => {
        if (activeSid !== sessionIdRef.current || res === "aborted") return;
        clientProbeRef.current = res;

        // Only act if Chrome ALREADY fired an instant (<80ms) cold-reset `onLoad`
        if (
          res === "unreachable" &&
          !isRetryAttempt &&
          !hasVerifiedLifeRef.current &&
          iframeLoadedAtRef.current !== null &&
          iframeLoadedAtRef.current - mountedAtRef.current < 80
        ) {
          trySingleInitialWarmReconnect(activeSid);
        }
      });

      if (!isRetryAttempt) {
        void verifyEmbedUrlHealth(targetUrl, {
          signal: abortController.signal,
        }).then((health) => {
          if (activeSid !== sessionIdRef.current || !health) return;
          edgeHealthRef.current = health;

          // Only perform a single initial warm reconnect if the upstream returned an unambiguous
          // hard server crash (500/502/504/520-526) within the first 2.8s before user interaction.
          if (isUnambiguousHardUpstreamCrash(health) && !hasVerifiedLifeRef.current) {
            trySingleInitialWarmReconnect(activeSid);
          }
        });
      }

      // Reveal the dark-styled (`#000000`) iframe after ~3.0s (4.0s on slow networks) even if
      // `window.onload` is still waiting on slow subresources, so 5–10s sources remain interactive
      // and uninterrupted without flashing an uninitialized white subdocument at t=0.
      const curtainRevealMs = slowNet ? 4000 : 3000;
      overlayRevealTimerRef.current = setTimeout(() => {
        if (activeSid !== sessionIdRef.current) return;
        setIsOverlayVisible(false);
      }, curtainRevealMs);

      // Non-blocking, dismissible "slow" helper pill after 9s (13s on slow networks) if `onLoad`
      // still hasn't fired and the user hasn't clicked inside the player yet. NEVER interrupts loading.
      const slowPillMs = slowNet ? 13000 : 9000;
      spinnerRevealTimerRef.current = setTimeout(() => {
        if (activeSid !== sessionIdRef.current) return;
        if (statusRef.current === "connecting" && !hasVerifiedLifeRef.current) {
          setIsOverlayVisible(false);
          setStatus("slow");
        }
      }, slowPillMs);
    },
    [clearTimers, trySingleInitialWarmReconnect]
  );

  const startSession = useCallback(
    (nextAttempt: number, nextMirrorIndex: number) => {
      clearTimers();
      const nextSid = sessionIdRef.current + 1;
      sessionIdRef.current = nextSid;

      const targetUrl =
        mirrorUrlsRef.current[nextMirrorIndex % Math.max(mirrorUrlsRef.current.length, 1)] || "";

      attemptRef.current = nextAttempt;
      mirrorIndexRef.current = nextMirrorIndex;
      setSessionId(nextSid);
      setAttempt(nextAttempt);
      setMirrorIndex(nextMirrorIndex);
      setPlaybackWarning(null);
      setNetworkNotice(null);

      if (!enabledRef.current || !targetUrl) {
        iframeMountedInDomRef.current = false;
        setStatus("idle");
        setIsOverlayVisible(false);
        setErrorMessage(null);
        return;
      }

      if (!isBrowserOnline()) {
        iframeMountedInDomRef.current = false;
        setStatus("offline");
        setIsOverlayVisible(false);
        setErrorMessage("Your internet connection appears to be offline.");
        return;
      }

      armSession(nextSid, targetUrl, nextAttempt > 0);
    },
    [clearTimers, armSession]
  );

  startSessionRef.current = startSession;

  // Clean isolated reset whenever sourceKey, stabilized primary url, or enabled changes.
  useEffect(() => {
    if (lastInitKeyRef.current === currentKey) {
      setSyncedKey(currentKey);
      const targetUrl =
        mirrorUrlsRef.current[mirrorIndexRef.current % Math.max(mirrorUrlsRef.current.length, 1)] ||
        "";
      armSession(sessionIdRef.current, targetUrl, false);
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

  // Respond to explicit user Reload clicks cleanly
  const lastReloadSignalRef = useRef(reloadSignal);
  useEffect(() => {
    if (reloadSignal !== lastReloadSignalRef.current) {
      lastReloadSignalRef.current = reloadSignal;
      if (enabled && stablePrimaryUrl) {
        invalidateOriginWarmup(activeUrl || stablePrimaryUrl);
        const nextMirror =
          mirrorUrls.length > 1 ? (mirrorIndex + 1) % mirrorUrls.length : 0;
        autoRetriedOnceRef.current = false;
        startSession(0, nextMirror);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadSignal]);

  // Clicking/focusing anywhere inside the iframe (in ANY status: connecting, slow, or ready)
  // proves the user is interacting with the player — lock session active and clear loading hints!
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleWindowBlur = () => {
      const active = document.activeElement;
      if (active && (active === loadedIframeElRef.current || active.tagName === "IFRAME")) {
        hasVerifiedLifeRef.current = true;
        setIsOverlayVisible(false);
        if (spinnerRevealTimerRef.current) {
          clearTimeout(spinnerRevealTimerRef.current);
          spinnerRevealTimerRef.current = null;
        }
        if (statusRef.current === "connecting" || statusRef.current === "slow") {
          setStatus("ready");
        }
      }
    };
    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, []);

  // Browser offline/online handling: NEVER unmounts or restarts an already-mounted iframe!
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleOffline = () => {
      if (iframeMountedInDomRef.current) {
        // Keep the mounted iframe untouched so buffered video & playback state are preserved
        setNetworkNotice("offline");
      } else if (statusRef.current !== "idle") {
        clearTimers();
        setIsOverlayVisible(false);
        setStatus("offline");
        setErrorMessage("Your internet connection appears to be offline.");
      }
    };

    const handleOnline = () => {
      setIsSlowNetwork(detectSlowNetwork());
      const current = statusRef.current;
      // Only auto-mount if no iframe was mounted (page opened while offline or hard error state)
      if (!iframeMountedInDomRef.current && (current === "offline" || current === "error")) {
        const sid = sessionIdRef.current;
        if (onlineRecoverTimerRef.current) clearTimeout(onlineRecoverTimerRef.current);
        onlineRecoverTimerRef.current = setTimeout(() => {
          if (sid !== sessionIdRef.current || !enabledRef.current) return;
          autoRetriedOnceRef.current = false;
          startSession(0, 0);
        }, 350);
      } else if (iframeMountedInDomRef.current) {
        // Clear the offline banner seamlessly without restarting the live player
        setNetworkNotice(null);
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
      const activeSid = sessionIdRef.current;
      const iframeEl = e.currentTarget;
      const loadTime = nowMs();
      const elapsed = loadTime - mountedAtRef.current;
      iframeLoadedAtRef.current = loadTime;
      loadedIframeElRef.current = iframeEl;

      // 1. If edge already confirmed an unambiguous hard 502/522 crash on attempt 0 within 2.8s
      if (
        attemptRef.current === 0 &&
        !hasVerifiedLifeRef.current &&
        isUnambiguousHardUpstreamCrash(edgeHealthRef.current)
      ) {
        if (trySingleInitialWarmReconnect(activeSid)) return;
      }

      // 2. Instant (<80ms) cold-origin `onLoad`: hold curtain up for 250ms ONLY to check if
      // `clientProbe` also failed (`chrome-error://chromewebdata/` cold socket reset).
      // If `clientProbe` is reachable or slow, reveal normally without restarting!
      if (
        attemptRef.current === 0 &&
        !wasOriginWarmAtStartRef.current &&
        !hasVerifiedLifeRef.current &&
        elapsed >= 0 &&
        elapsed < 80
      ) {
        if (clientProbeRef.current === "unreachable") {
          if (trySingleInitialWarmReconnect(activeSid)) return;
        } else if (clientProbeRef.current === null) {
          if (fastLoadVerifyTimerRef.current) clearTimeout(fastLoadVerifyTimerRef.current);
          fastLoadVerifyTimerRef.current = setTimeout(() => {
            fastLoadVerifyTimerRef.current = null;
            if (activeSid !== sessionIdRef.current) return;
            if (
              !hasVerifiedLifeRef.current &&
              (clientProbeRef.current === "unreachable" ||
                isUnambiguousHardUpstreamCrash(edgeHealthRef.current))
            ) {
              if (trySingleInitialWarmReconnect(activeSid)) return;
            }
            revealCleanIframe(activeSid, iframeEl);
          }, 250);
          return;
        }
      }

      revealCleanIframe(activeSid, iframeEl);
    },
    [revealCleanIframe, trySingleInitialWarmReconnect]
  );

  const handleIframeError = useCallback(() => {
    if (!enabledRef.current) return;
    const activeSid = sessionIdRef.current;

    if (!isBrowserOnline() && !iframeMountedInDomRef.current) {
      clearTimers();
      setIsOverlayVisible(false);
      setStatus("offline");
      setErrorMessage("Your internet connection appears to be offline.");
      return;
    }

    if (trySingleInitialWarmReconnect(activeSid)) {
      return;
    }

    clearTimers();
    iframeMountedInDomRef.current = false;
    setIsOverlayVisible(false);
    setStatus("error");
    setErrorMessage(
      `${sourceNameRef.current} failed to load. Try retrying or switching to another source.`
    );
  }, [clearTimers, trySingleInitialWarmReconnect]);

  const retry = useCallback(
    (options?: { rotateMirror?: boolean }) => {
      if (!enabledRef.current || mirrorUrlsRef.current.length === 0) return;
      const curUrl =
        mirrorUrlsRef.current[mirrorIndex % Math.max(mirrorUrlsRef.current.length, 1)] || "";
      invalidateOriginWarmup(curUrl);
      const shouldRotate = options?.rotateMirror ?? mirrorUrlsRef.current.length > 1;
      const nextMirror =
        shouldRotate && mirrorUrlsRef.current.length > 1
          ? (mirrorIndex + 1) % mirrorUrlsRef.current.length
          : mirrorIndex;
      autoRetriedOnceRef.current = false;
      startSession(0, nextMirror);
    },
    [mirrorIndex, startSession]
  );

  const reportPlaybackActive = useCallback(() => {
    hasVerifiedLifeRef.current = true;
    setPlaybackWarning(null);
    setNetworkNotice(null);
    setIsOverlayVisible(false);
    if (fastLoadVerifyTimerRef.current) {
      clearTimeout(fastLoadVerifyTimerRef.current);
      fastLoadVerifyTimerRef.current = null;
    }
    if (overlayRevealTimerRef.current) {
      clearTimeout(overlayRevealTimerRef.current);
      overlayRevealTimerRef.current = null;
    }
    if (spinnerRevealTimerRef.current) {
      clearTimeout(spinnerRevealTimerRef.current);
      spinnerRevealTimerRef.current = null;
    }
    if (statusRef.current !== "ready") {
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

  iframeMountedInDomRef.current = shouldMountIframe;

  const iframeKey = `${sourceKey}::${sessionId}::${attempt}::${mirrorIndex}`;

  return {
    status: isSynced ? status : enabled && stablePrimaryUrl ? "connecting" : "idle",
    activeUrl,
    iframeKey,
    shouldMountIframe,
    isOverlayVisible: isSynced ? isOverlayVisible : Boolean(enabled && stablePrimaryUrl),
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
