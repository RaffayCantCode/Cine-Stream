/**
 * Lightweight embed-origin preconnect & abortable reachability probe utility.
 *
 * Design principles:
 * - NEVER block mounting the real embed <iframe> on a hidden warmup iframe or fetch.
 *   Hidden sandboxed iframes caused X-Frame-Options errors (e.g. vidfast.vc/favicon.ico),
 *   loaded 404 HTML pages (vidbolt.xyz, vidsrc.sh, megaplay.buzz), and flooded slow
 *   connections with 10+ concurrent background requests that starved the active player.
 * - Use zero-cost <link rel="dns-prefetch"> and <link rel="preconnect"> hints so DNS/TCP/TLS
 *   starts early without consuming bandwidth or triggering cross-origin frame errors.
 * - Provide a single, strictly abortable HEAD no-cors reachability probe for ONLY the
 *   currently active source origin, used concurrently (non-blocking) to distinguish genuine
 *   network/DNS/TLS connection failures from slow connections.
 */

export const PRIMARY_EMBED_ORIGINS: readonly string[] = [
  "https://www.vidy.st",
  "https://vidora.ac",
  "https://vidarium.st",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
  "https://player.cinezo.live",
  "https://megaplay.buzz",
  "https://vidnest.fun",
];

export const ANIME_EMBED_ORIGINS: readonly string[] = [
  "https://megaplay.buzz",
  "https://vidora.ac",
  "https://bingr.st",
  "https://vidnest.fun",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
];

export const MOVIE_TV_EMBED_ORIGINS: readonly string[] = [
  "https://www.vidy.st",
  "https://vidora.ac",
  "https://vidarium.st",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
  "https://player.cinezo.live",
  "https://vidsrc.sh",
];

// Companion origins that an embed host redirects to or loads player assets from.
const COMPANION_ORIGINS: Record<string, readonly string[]> = {
  "https://embedmaster.link": ["https://embdmstrplayer.com"],
  "https://vidfast.pro": ["https://vidfast.vc"],
  "https://autoembed.co": ["https://autoembed.me"],
  "https://bingr.one": ["https://bingr.st"],
  "https://vidsrc.me": ["https://vidsrc.sh"],
};

export type OriginProbeResult = "reachable" | "unreachable" | "timeout" | "aborted";

const PROBE_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes (in-memory only, never stale across reloads)
const reachableCache = new Map<string, number>();

let onlineListenerRegistered = false;
function ensureOnlineCacheReset(): void {
  if (onlineListenerRegistered || typeof window === "undefined") return;
  onlineListenerRegistered = true;
  window.addEventListener("online", () => {
    reachableCache.clear();
  });
  window.addEventListener("offline", () => {
    reachableCache.clear();
  });
}

export function getEmbedOrigin(url?: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

export function getCompanionOrigins(url?: string | null): readonly string[] {
  const origin = getEmbedOrigin(url);
  if (!origin) return [];
  return COMPANION_ORIGINS[origin] || [];
}

/**
 * Returns whether an origin was recently confirmed reachable in this tab session.
 * Note: Never used to block mounting an iframe — callers should always mount immediately.
 */
export function isOriginWarmed(url?: string | null): boolean {
  const origin = getEmbedOrigin(url);
  if (!origin) return true;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  const ts = reachableCache.get(origin);
  return Boolean(ts && Date.now() - ts < PROBE_CACHE_TTL_MS);
}

export function invalidateOriginWarmup(url?: string | null): void {
  const origin = getEmbedOrigin(url);
  if (!origin) return;
  const targets = [origin, ...(COMPANION_ORIGINS[origin] || [])];
  for (const target of targets) {
    reachableCache.delete(target);
  }
}

/**
 * Idempotently add <link rel="dns-prefetch"> and <link rel="preconnect">
 * for the given origins (plus any known redirect companion origins).
 */
export function preconnectEmbedOrigins(origins: readonly string[]): void {
  if (typeof document === "undefined" || !document.head) return;
  ensureOnlineCacheReset();

  const expanded = new Set<string>();
  for (const raw of origins) {
    const origin = getEmbedOrigin(raw);
    if (!origin) continue;
    expanded.add(origin);
    for (const companion of COMPANION_ORIGINS[origin] || []) {
      expanded.add(companion);
    }
  }

  for (const origin of expanded) {
    if (!document.head.querySelector(`link[rel="dns-prefetch"][href="${origin}"]`)) {
      const dns = document.createElement("link");
      dns.rel = "dns-prefetch";
      dns.href = origin;
      document.head.appendChild(dns);
    }

    if (!document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
      const pre = document.createElement("link");
      pre.rel = "preconnect";
      pre.href = origin;
      document.head.appendChild(pre);
    }
  }
}

/**
 * Single, strictly abortable reachability probe for an embed origin.
 *
 * Uses HEAD /favicon.ico in `no-cors` mode:
 * - Transfers near-zero bytes and triggers zero X-Frame-Options errors.
 * - Resolves ("reachable") for ANY HTTP response (200, 301, 302, 403, 404, 500).
 * - Rejects with TypeError ("unreachable") ONLY on real DNS / TCP / TLS / offline / blocked failures.
 * - Distinguishes "timeout" (slow connection) and "aborted" (caller switched sources)
 *   from genuine "unreachable" failures so slow networks are never falsely marked broken.
 */
export async function probeOriginReachability(
  url: string,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<OriginProbeResult> {
  if (typeof fetch === "undefined") return "reachable";
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "unreachable";
  }

  const origin = getEmbedOrigin(url);
  if (!origin) return "reachable";

  ensureOnlineCacheReset();

  const externalSignal = options?.signal;
  if (externalSignal?.aborted) return "aborted";

  const timeoutMs = options?.timeoutMs ?? 8000;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    await fetch(`${origin}/favicon.ico`, {
      method: "HEAD",
      mode: "no-cors",
      cache: "no-store",
      referrerPolicy: "origin",
      signal: controller.signal,
    });
    reachableCache.set(origin, Date.now());
    return "reachable";
  } catch {
    if (externalSignal?.aborted) return "aborted";
    if (timedOut) return "timeout";
    reachableCache.delete(origin);
    return "unreachable";
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/**
 * Backwards-compatible non-blocking warmup helper.
 * Adds preconnect hints and optionally runs a single abortable probe without hidden iframes.
 */
export async function warmEmbedOrigin(
  url: string,
  options?: { force?: boolean; signal?: AbortSignal; timeoutMs?: number }
): Promise<boolean> {
  const origin = getEmbedOrigin(url);
  if (!origin) return true;

  preconnectEmbedOrigins([origin]);
  if (!options?.force && isOriginWarmed(origin)) return true;

  const result = await probeOriginReachability(origin, {
    signal: options?.signal,
    timeoutMs: options?.timeoutMs ?? 6000,
  });
  return result === "reachable" || result === "timeout";
}

/**
 * Lightweight background connection preparation for a list of origins.
 * Only injects <link rel="dns-prefetch"> and <link rel="preconnect"> hints —
 * never spawns hidden iframes or floods the network with background fetches.
 */
export function prewarmEmbedOrigins(
  origins: readonly string[],
  options?: { delayMs?: number }
): void {
  if (typeof window === "undefined") return;

  const run = () => {
    preconnectEmbedOrigins(origins);
  };

  const delayMs = options?.delayMs ?? 0;
  if (delayMs > 0) {
    setTimeout(run, delayMs);
  } else {
    run();
  }
}
