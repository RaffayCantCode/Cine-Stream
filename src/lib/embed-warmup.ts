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
  "https://player.cinezo.live",
  "https://vidarium.st",
  "https://vidbolt.xyz",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
  "https://megaplay.buzz",
  "https://novuscloud.buzz",
  "https://player.yenime.net",
  "https://anisrc.ru",
  "https://justplay.boo",
];

export const ANIME_EMBED_ORIGINS: readonly string[] = [
  "https://megaplay.buzz",
  "https://novuscloud.buzz",
  "https://player.yenime.net",
  "https://anisrc.ru",
  "https://justplay.boo",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
];

export const MOVIE_TV_EMBED_ORIGINS: readonly string[] = [
  "https://www.vidy.st",
  "https://vidora.ac",
  "https://player.cinezo.live",
  "https://vidarium.st",
  "https://vidbolt.xyz",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
];

// Companion origins that an embed host redirects to or loads player assets from.
const COMPANION_ORIGINS: Record<string, readonly string[]> = {
  "https://embedmaster.link": ["https://embdmstrplayer.com"],
  "https://vidarium.st": ["https://challenges.cloudflare.com"],
  "https://vidnest.fun": ["https://vidnest.org"],
  "https://www.vidy.st": ["https://vidy.st"],
  "https://vidfast.pro": ["https://vidfast.vc"],
  "https://autoembed.co": ["https://autoembed.me"],
  "https://bingr.one": ["https://bingr.st"],
  "https://vidsrc.me": ["https://vidsrc.sh"],
};

export type OriginProbeResult = "reachable" | "unreachable" | "timeout" | "aborted";

export interface EmbedHealthVerifyResult {
  healthy: boolean;
  retryable: boolean;
  indeterminate?: boolean;
  status?: number;
  reason?: string;
}

const PROBE_CACHE_TTL_MS = 90 * 1000; // 90 seconds (in-memory only, never stale across reloads)
const PRECONNECT_STALE_MS = 8 * 1000; // Browsers close idle preconnected sockets after ~10s
const EDGE_HEALTH_TTL_MS = 20 * 1000;

const reachableCache = new Map<string, number>();
const preconnectTimestamps = new Map<string, number>();
const edgeHealthCache = new Map<string, { ts: number; data: EmbedHealthVerifyResult }>();
const inflightEdgeProbes = new Map<string, Promise<EmbedHealthVerifyResult | null>>();

let onlineListenerRegistered = false;
function ensureOnlineCacheReset(): void {
  if (onlineListenerRegistered || typeof window === "undefined") return;
  onlineListenerRegistered = true;
  window.addEventListener("online", () => {
    reachableCache.clear();
    preconnectTimestamps.clear();
    edgeHealthCache.clear();
  });
  window.addEventListener("offline", () => {
    reachableCache.clear();
    preconnectTimestamps.clear();
    edgeHealthCache.clear();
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
    preconnectTimestamps.delete(target);
  }
  if (url) {
    edgeHealthCache.delete(url);
  }
}

/**
 * Add or refresh <link rel="dns-prefetch"> and <link rel="preconnect">
 * for the given origins (plus any known redirect companion origins).
 *
 * Browsers close unused preconnected TCP/TLS sockets after ~10s, so when an origin's
 * preconnect hint is older than PRECONNECT_STALE_MS (8s), we recycle the <link> node
 * to trigger a fresh TCP/TLS handshake right before navigation or source switching.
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

  const now = Date.now();

  for (const origin of expanded) {
    if (!document.head.querySelector(`link[rel="dns-prefetch"][href="${origin}"]`)) {
      const dns = document.createElement("link");
      dns.rel = "dns-prefetch";
      dns.href = origin;
      document.head.appendChild(dns);
    }

    const lastPre = preconnectTimestamps.get(origin) || 0;
    const existingPre = document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`);
    if (existingPre && now - lastPre >= PRECONNECT_STALE_MS) {
      try {
        existingPre.remove();
      } catch {}
    }

    if (!document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
      const pre = document.createElement("link");
      pre.rel = "preconnect";
      pre.href = origin;
      document.head.appendChild(pre);
      preconnectTimestamps.set(origin, now);
    }
  }
}

/**
 * Single, strictly abortable client-side reachability & socket warmup probe for an embed origin.
 *
 * Uses GET / in `no-cors` mode (instead of HEAD /favicon.ico, avoiding 404 console noise and WAF HEAD blocks):
 * - Opens/reuses a real HTTP/2 or HTTP/3 TLS session to the embed origin (and any redirect companion).
 * - Resolves ("reachable") as soon as response headers arrive for ANY HTTP response.
 * - Rejects with TypeError ("unreachable") ONLY on real DNS / TCP / TLS / offline / blocked failures.
 * - Distinguishes "timeout" (slow connection) and "aborted" (caller switched sources)
 *   from genuine "unreachable" failures so slow networks are never falsely marked broken.
 */
export async function probeOriginReachability(
  url: string,
  options?: { signal?: AbortSignal; timeoutMs?: number; force?: boolean }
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

  if (!options?.force && isOriginWarmed(origin)) {
    return "reachable";
  }

  const timeoutMs = options?.timeoutMs ?? 6500;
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
    const companions = COMPANION_ORIGINS[origin] || [];
    await Promise.all([
      fetch(`${origin}/`, {
        method: "GET",
        mode: "no-cors",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      }),
      ...companions.map((comp) =>
        fetch(`${comp}/`, {
          method: "GET",
          mode: "no-cors",
          credentials: "omit",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
        }).catch(() => undefined)
      ),
    ]);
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
 * Verifies actual HTTP health of an embed URL via our same-origin allowlisted edge endpoint
 * (`/api/stream/health?url=...`) so cross-origin 502/503/522/404 white error pages and
 * X-Frame-Options blocks are detected accurately without CORS limitations.
 * Returns `null` if aborted or if our own health endpoint couldn't be reached.
 */
export async function verifyEmbedUrlHealth(
  url: string,
  options?: { signal?: AbortSignal; force?: boolean }
): Promise<EmbedHealthVerifyResult | null> {
  if (!url || typeof fetch === "undefined") return null;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  if (options?.signal?.aborted) return null;

  if (!options?.force) {
    const cached = edgeHealthCache.get(url);
    if (cached && Date.now() - cached.ts < EDGE_HEALTH_TTL_MS) {
      return cached.data;
    }
  }

  let shared = !options?.force ? inflightEdgeProbes.get(url) : undefined;
  if (!shared) {
    shared = (async (): Promise<EmbedHealthVerifyResult | null> => {
      try {
        const endpoint = `/api/stream/health?url=${encodeURIComponent(url)}${
          options?.force ? `&t=${Date.now()}` : ""
        }`;
        const res = await fetch(endpoint, {
          method: "GET",
          cache: options?.force ? "no-store" : "default",
          signal: AbortSignal.timeout(5500),
        });
        if (!res.ok) return null;
        const json = await res.json();
        if (json?.success && json?.data && typeof json.data.healthy === "boolean") {
          const result = json.data as EmbedHealthVerifyResult;
          if (result.healthy) {
            edgeHealthCache.set(url, { ts: Date.now(), data: result });
          }
          return result;
        }
        return null;
      } catch {
        return null;
      } finally {
        inflightEdgeProbes.delete(url);
      }
    })();
    inflightEdgeProbes.set(url, shared);
  }

  if (!options?.signal) {
    return shared;
  }

  return new Promise<EmbedHealthVerifyResult | null>((resolve) => {
    const sig = options.signal!;
    if (sig.aborted) {
      resolve(null);
      return;
    }
    const onAbort = () => resolve(null);
    sig.addEventListener("abort", onAbort, { once: true });
    shared!.then((val) => {
      sig.removeEventListener("abort", onAbort);
      resolve(sig.aborted ? null : val);
    });
  });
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
