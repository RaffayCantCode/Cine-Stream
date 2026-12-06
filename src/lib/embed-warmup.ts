/**
 * Shared embed-origin preconnect & credentialed connection warmup utility.
 *
 * Why this exists:
 * Third-party streaming embed hosts (behind Cloudflare / DDoS-Guard with HTTP/3)
 * frequently fail on the very first cold browser navigation with
 * ERR_CONNECTION_RESET, ERR_QUIC_PROTOCOL_ERROR, or DNS/TLS handshake resets.
 * Reloading succeeds because Chromium caches DNS and falls back from broken
 * QUIC/HTTP3 to TCP/HTTP2 after the first failed attempt.
 *
 * Key requirements so warmup actually warms the <iframe>'s network stack:
 * 1. Use `credentials: "include"` (not `"omit"`!) with `mode: "no-cors"` so
 *    the fetch shares Chromium's credentialed socket pool and HttpServerProperties
 *    (QUIC fallback state) with cross-site <iframe> navigations.
 * 2. Use generous per-attempt timeouts (3200ms / 3500ms) so cold handshakes
 *    are never aborted mid-flight (net::ERR_ABORTED).
 * 3. Retry on network failure (up to 3 attempts) so any cold QUIC/TLS reset
 *    heals BEFORE the <iframe> ever mounts.
 * 4. Only mark an origin as warmed when a probe actually succeeded, with a TTL
 *    so idle connections get re-verified later.
 */

export const ANIME_EMBED_ORIGINS: readonly string[] = [
  "https://megaplay.buzz",
  "https://vidnest.fun",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
  "https://vidsrc.sh",
  "https://bingr.st",
];

export const MOVIE_TV_EMBED_ORIGINS: readonly string[] = [
  "https://www.vidy.st",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
  "https://vidbolt.xyz",
  "https://vidfast.vc",
  "https://autoembed.me",
  "https://vidsrc.sh",
];

// Companion origins that an embed host redirects to or loads player scripts from.
const COMPANION_ORIGINS: Record<string, readonly string[]> = {
  "https://embedmaster.link": ["https://embdmstrplayer.com"],
  "https://vidfast.pro": ["https://vidfast.vc"],
  "https://autoembed.co": ["https://autoembed.me"],
  "https://bingr.one": ["https://bingr.st"],
  "https://vidsrc.me": ["https://vidsrc.sh"],
};

const WARM_TTL_MS = 10 * 60 * 1000; // 10 minutes
const STORAGE_PREFIX = "cs_warm_v2_";

const warmedOrigins = new Map<string, number>();
const inflightWarmups = new Map<string, Promise<boolean>>();

export function getEmbedOrigin(url?: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

export function isOriginWarmed(url?: string | null): boolean {
  const origin = getEmbedOrigin(url);
  if (!origin) return true;

  const now = Date.now();
  const memTs = warmedOrigins.get(origin);
  if (memTs && now - memTs < WARM_TTL_MS) {
    return true;
  }

  if (typeof window !== "undefined") {
    try {
      const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${origin}`);
      if (raw) {
        const ts = Number(raw);
        if (Number.isFinite(ts) && now - ts < WARM_TTL_MS) {
          warmedOrigins.set(origin, ts);
          return true;
        }
        sessionStorage.removeItem(`${STORAGE_PREFIX}${origin}`);
      }
    } catch {}
  }

  return false;
}

function markOriginWarmed(origin: string): void {
  if (!origin) return;
  const now = Date.now();
  warmedOrigins.set(origin, now);
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(`${STORAGE_PREFIX}${origin}`, String(now));
    } catch {}
  }
}

export function invalidateOriginWarmup(url?: string | null): void {
  const origin = getEmbedOrigin(url);
  if (!origin) return;
  const targets = [origin, ...(COMPANION_ORIGINS[origin] || [])];
  for (const target of targets) {
    warmedOrigins.delete(target);
    if (typeof window !== "undefined") {
      try {
        sessionStorage.removeItem(`${STORAGE_PREFIX}${target}`);
      } catch {}
    }
  }
}

/**
 * Idempotently add <link rel="dns-prefetch"> and <link rel="preconnect">
 * for the given origins without removing them on unmount so connections
 * stay hot across client-side navigations (e.g. /anime/[id] -> /watch/anime/...).
 */
export function preconnectEmbedOrigins(origins: readonly string[]): void {
  if (typeof document === "undefined" || !document.head) return;

  for (const raw of origins) {
    const origin = getEmbedOrigin(raw);
    if (!origin) continue;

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function probeOriginOnce(
  origin: string,
  method: "HEAD" | "GET",
  timeoutMs: number
): Promise<boolean> {
  if (typeof fetch === "undefined") return true;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Use `credentials: "include"` with `mode: "no-cors"` so Chromium opens
    // the connection in the SAME credentialed socket pool that <iframe> uses.
    await fetch(`${origin}/`, {
      method,
      mode: "no-cors",
      credentials: "include",
      cache: "no-store",
      referrerPolicy: "origin",
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function warmSingleOrigin(origin: string, force = false): Promise<boolean> {
  if (!origin) return Promise.resolve(true);
  if (!force && isOriginWarmed(origin)) return Promise.resolve(true);

  if (force) {
    warmedOrigins.delete(origin);
    if (typeof window !== "undefined") {
      try {
        sessionStorage.removeItem(`${STORAGE_PREFIX}${origin}`);
      } catch {}
    }
  }

  const existing = inflightWarmups.get(origin);
  if (existing) return existing;

  preconnectEmbedOrigins([origin]);

  const task = (async (): Promise<boolean> => {
    // Attempt 1: lightweight HEAD request (0-byte body) with generous timeout
    let ok = await probeOriginOnce(origin, "HEAD", 3200);
    if (!ok) {
      // Short pause lets Chromium record QUIC/socket failure before retrying
      await sleep(180);
      // Attempt 2: GET request (handles proxies/WAFs that drop HEAD and triggers H2 fallback)
      ok = await probeOriginOnce(origin, "GET", 3500);
    }
    if (!ok) {
      await sleep(320);
      // Attempt 3: final recovery attempt
      ok = await probeOriginOnce(origin, "GET", 3500);
    }

    if (ok) {
      markOriginWarmed(origin);
    }
    return ok;
  })().finally(() => {
    inflightWarmups.delete(origin);
  });

  inflightWarmups.set(origin, task);
  return task;
}

/**
 * Warm an embed URL's origin (and any known redirect/player companion origin)
 * before mounting the iframe. Returns true if the primary origin responded.
 */
export async function warmEmbedOrigin(
  url: string,
  options?: { force?: boolean }
): Promise<boolean> {
  const origin = getEmbedOrigin(url);
  if (!origin) return true;

  const force = Boolean(options?.force);
  const companions = COMPANION_ORIGINS[origin] || [];

  if (companions.length === 0) {
    return warmSingleOrigin(origin, force);
  }

  const [primaryOk] = await Promise.all([
    warmSingleOrigin(origin, force),
    ...companions.map((c) => warmSingleOrigin(c, force)),
  ]);
  return primaryOk;
}

/**
 * Fire-and-forget background pre-warming for a list of origins.
 * Call from detail pages (/anime/[id], /movie/[id], /tv/[id]) so the user's
 * top embed domains are already DNS + TLS + HTTP/2 warmed before clicking Play.
 */
export function prewarmEmbedOrigins(origins: readonly string[]): void {
  if (typeof window === "undefined") return;
  preconnectEmbedOrigins(origins);

  const run = () => {
    // Warm top origins first; stagger slightly so we don't congest initial page assets
    origins.forEach((origin, idx) => {
      if (isOriginWarmed(origin)) return;
      setTimeout(() => {
        void warmSingleOrigin(getEmbedOrigin(origin), false);
      }, idx * 140);
    });
  };

  if ("requestIdleCallback" in window) {
    (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(
      run,
      { timeout: 1200 }
    );
  } else {
    setTimeout(run, 300);
  }
}
