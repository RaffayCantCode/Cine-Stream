/**
 * Shared embed-origin preconnect & cross-site iframe partition warmup utility.
 *
 * Why this exists:
 * Third-party streaming embed hosts (behind Cloudflare / DDoS-Guard with HTTP/3)
 * frequently fail on the very first cold browser navigation with
 * ERR_CONNECTION_RESET, ERR_QUIC_PROTOCOL_ERROR, or first-visit cookie/TLS resets.
 * Reloading succeeds because Chromium caches DNS, receives partitioned cookies,
 * and falls back from broken QUIC/HTTP3 to TCP/HTTP2 after the first attempt.
 *
 * Critical Chromium detail (Network State Partitioning):
 * A parent-page `fetch()` runs in the same-site network partition, whereas a
 * cross-site `<iframe src="https://...">` runs in the CROSS-SITE network partition
 * `(top_frame_site, frame_site, cross-site)` with its own socket pool, QUIC state,
 * and partitioned cookie jar (e.g. DDoS-Guard on vidy.st).
 *
 * Therefore we warm BOTH:
 * 1. Credentialed `fetch()` (warms DNS + verifies reachability with generous timeouts)
 * 2. A tiny, invisible, scriptless `<iframe src="${origin}/favicon.ico" sandbox="allow-same-origin">`
 *    (warms Chromium's EXACT cross-site iframe socket pool, QUIC fallback state,
 *    and partitioned cookie jar with ZERO scripts/audio/popups).
 */

export const PRIMARY_EMBED_ORIGINS: readonly string[] = [
  "https://www.vidy.st",
  "https://embedmaster.link",
  "https://embdmstrplayer.com",
  "https://megaplay.buzz",
  "https://vidnest.fun",
];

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

// Real static lightweight paths per origin (avoids HTML 404 pages with scripts or XFO)
const WARMUP_PATH_BY_ORIGIN: Record<string, string> = {
  "https://megaplay.buzz": "/images/favicon.png",
  "https://www.vidy.st": "/favicon.ico",
  "https://vidnest.fun": "/favicon.ico",
  "https://embedmaster.link": "/favicon.ico",
  "https://embdmstrplayer.com": "/favicon.ico",
  "https://vidfast.vc": "/favicon.ico",
  "https://bingr.st": "/favicon.ico",
  "https://vidbolt.xyz": "/favicon.ico",
  "https://vidsrc.sh": "/favicon.ico",
  "https://autoembed.me": "/",
};

// Origins whose warmup path sends X-Frame-Options: SAMEORIGIN (avoid console noise)
const SKIP_IFRAME_WARMUP_ORIGINS = new Set<string>([
  "https://autoembed.me",
  "https://autoembed.co",
]);

const WARM_TTL_MS = 10 * 60 * 1000; // 10 minutes
const STORAGE_PREFIX = "cs_warm_v4_";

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

function getWarmupUrl(origin: string): string {
  const path = WARMUP_PATH_BY_ORIGIN[origin] || "/favicon.ico";
  return `${origin}${path}`;
}

async function probeOriginOnce(
  origin: string,
  timeoutMs: number
): Promise<boolean> {
  if (typeof fetch === "undefined") return true;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Use GET on a lightweight static path with `credentials: "include"` and a generous
    // timeout (5500ms) so Chromium finishes any QUIC timeout naturally and automatically
    // marks QUIC broken (TCP/HTTP2 fallback) instead of getting prematurely aborted.
    await fetch(getWarmupUrl(origin), {
      method: "GET",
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

async function probeOriginIframeOnce(
  origin: string,
  timeoutMs: number
): Promise<{ loaded: boolean; elapsedMs: number }> {
  if (typeof document === "undefined" || !document.body) {
    return { loaded: true, elapsedMs: 0 };
  }
  if (SKIP_IFRAME_WARMUP_ORIGINS.has(origin)) {
    return { loaded: true, elapsedMs: 100 };
  }

  return new Promise((resolve) => {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    const iframe = document.createElement("iframe");
    let settled = false;

    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        iframe.onload = null;
        iframe.onerror = null;
        iframe.remove();
      } catch {}
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      resolve({ loaded, elapsedMs: Math.max(0, now - start) });
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute("tabindex", "-1");
    // allow-same-origin keeps the real origin in Chromium's cross-site iframe
    // NetworkAnonymizationKey without granting allow-scripts, popups, or autoplay.
    iframe.setAttribute("sandbox", "allow-same-origin");
    iframe.referrerPolicy = "origin";
    iframe.style.cssText =
      "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;border:0;left:-9999px;top:-9999px;";
    iframe.onload = () => finish(true);
    iframe.onerror = () => finish(false);
    iframe.src = getWarmupUrl(origin);

    try {
      document.body.appendChild(iframe);
    } catch {
      finish(false);
    }
  });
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
    // Run credentialed fetch probe AND real cross-site iframe partition probe in parallel.
    // Generous timeouts (5500ms) let Chromium's QUIC stack detect and blacklist broken HTTP/3
    // instead of aborting early, so attempt 2 immediately succeeds over TCP/HTTP2.
    const fetchWarm = (async (): Promise<boolean> => {
      let ok = await probeOriginOnce(origin, 5500);
      if (!ok) {
        await sleep(200);
        ok = await probeOriginOnce(origin, 5500);
      }
      return ok;
    })();

    const iframeWarm = (async (): Promise<boolean> => {
      const first = await probeOriginIframeOnce(origin, 5000);
      // If the hidden iframe failed OR loaded suspiciously fast (<70ms, classic
      // signature of instant chrome-error:// on cold QUIC/connection reset),
      // run a second cross-site iframe probe after a brief pause so Chromium's
      // cross-site partition completes QUIC -> HTTP/2 fallback cleanly.
      if (!first.loaded || first.elapsedMs < 70) {
        await sleep(220);
        const second = await probeOriginIframeOnce(origin, 5000);
        return second.loaded;
      }
      return true;
    })();

    const [fetchOk, iframeOk] = await Promise.all([fetchWarm, iframeWarm]);
    const ok = fetchOk && iframeOk;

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
export function prewarmEmbedOrigins(
  origins: readonly string[],
  options?: { delayMs?: number }
): void {
  if (typeof window === "undefined") return;
  preconnectEmbedOrigins(origins);

  const startWarm = () => {
    // Warm top origins first; stagger slightly so we don't congest initial page assets
    origins.forEach((origin, idx) => {
      if (isOriginWarmed(origin)) return;
      setTimeout(() => {
        void warmSingleOrigin(getEmbedOrigin(origin), false);
      }, idx * 180);
    });
  };

  const scheduleIdle = () => {
    if ("requestIdleCallback" in window) {
      (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(
        startWarm,
        { timeout: 1500 }
      );
    } else {
      setTimeout(startWarm, 350);
    }
  };

  const delayMs = options?.delayMs ?? 0;
  if (delayMs > 0) {
    setTimeout(scheduleIdle, delayMs);
  } else {
    scheduleIdle();
  }
}
