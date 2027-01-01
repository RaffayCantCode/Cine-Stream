/**
 * Cloudflare Edge Cache (`caches.default`) wrapper for public GET API routes.
 *
 * Unlike module-level JS Maps (which are wiped on every Cloudflare isolate cold
 * start), `caches.default` persists at the Cloudflare PoP level across isolates
 * and returns cached responses in <1ms CPU without running D1 queries or
 * upstream TMDB/scraper fan-outs.
 *
 * Safely falls back to executing `producer()` directly in local Node dev where
 * `caches.default` is unavailable.
 */

interface EdgeCacheOptions {
  /** Edge cache TTL in seconds (s-maxage / Cloudflare-CDN-Cache-Control). */
  edgeTtlSeconds: number;
  /** Optional browser max-age in seconds (defaults to edgeTtlSeconds / 2, capped at 1800s). */
  browserTtlSeconds?: number;
  /** Optional stale-while-revalidate window in seconds (defaults to edgeTtlSeconds * 2). */
  swrSeconds?: number;
}

function getEdgeCache(): Cache | null {
  try {
    const cachesApi = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return cachesApi?.default ?? null;
  } catch {
    return null;
  }
}

export async function purgeEdgeCacheUrl(url: string): Promise<boolean> {
  const edgeCache = getEdgeCache();
  if (!edgeCache) return false;
  try {
    return await edgeCache.delete(new Request(url, { method: "GET" }));
  } catch {
    return false;
  }
}

export async function purgeEdgeCacheUrls(urls: string[]): Promise<{ attempted: number; deleted: number }> {
  const edgeCache = getEdgeCache();
  if (!edgeCache || urls.length === 0) {
    return { attempted: urls.length, deleted: 0 };
  }
  const results = await Promise.all(
    urls.map(async (url) => {
      try {
        return await edgeCache.delete(new Request(url, { method: "GET" }));
      } catch {
        return false;
      }
    })
  );
  return {
    attempted: urls.length,
    deleted: results.filter(Boolean).length,
  };
}

function getCfWaitUntil(): ((promise: Promise<unknown>) => void) | null {
  try {
    const cfContextSymbol = Symbol.for("__cloudflare-request-context__");
    const cfContext = (globalThis as unknown as Record<symbol, { ctx?: { waitUntil?: (p: Promise<unknown>) => void } }>)[cfContextSymbol];
    const waitUntil = cfContext?.ctx?.waitUntil;
    if (typeof waitUntil === "function") {
      return waitUntil.bind(cfContext.ctx);
    }
  } catch {}
  return null;
}

function buildCanonicalCacheUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  if (url.search && url.searchParams.size > 1) {
    const entries = Array.from(url.searchParams.entries()).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0
    );
    url.search = "";
    for (const [k, v] of entries) {
      url.searchParams.append(k, v);
    }
  }
  return url.toString();
}

export async function withEdgeCache(
  request: Request,
  options: EdgeCacheOptions,
  producer: () => Promise<Response>
): Promise<Response> {
  if (request.method !== "GET") {
    return producer();
  }

  const url = new URL(request.url);
  // Allow explicit cache-busting (e.g. Admin Panel ?t=...) to bypass edge cache
  if (url.searchParams.has("t")) {
    return producer();
  }

  const edgeCache = getEdgeCache();
  const cacheKey = edgeCache ? new Request(buildCanonicalCacheUrl(request.url), { method: "GET" }) : null;

  if (edgeCache && cacheKey) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit) {
        return hit;
      }
    } catch {}
  }

  const response = await producer();
  if (!response.ok) {
    return response;
  }

  // Never edge-cache responses explicitly marked non-cacheable, private, or bypassed
  const producerCacheControl = (response.headers.get("Cache-Control") || "").toLowerCase();
  const bypassHeader = response.headers.get("X-Cache-Bypass");
  if (
    bypassHeader === "1" ||
    producerCacheControl.includes("no-store") ||
    producerCacheControl.includes("private")
  ) {
    return response;
  }

  const edgeTtl = Math.max(30, options.edgeTtlSeconds);
  const browserTtl =
    options.browserTtlSeconds ?? Math.min(Math.max(Math.floor(edgeTtl / 2), 60), 1800);
  const swr = options.swrSeconds ?? edgeTtl * 2;

  const headers = new Headers(response.headers);
  headers.set(
    "Cache-Control",
    `public, max-age=${browserTtl}, s-maxage=${edgeTtl}, stale-while-revalidate=${swr}`
  );
  headers.set("CDN-Cache-Control", `public, max-age=${edgeTtl}, stale-while-revalidate=${swr}`);
  headers.set(
    "Cloudflare-CDN-Cache-Control",
    `public, max-age=${edgeTtl}, stale-while-revalidate=${swr}`
  );

  const cacheableResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  if (edgeCache && cacheKey) {
    try {
      const putPromise = edgeCache.put(cacheKey, cacheableResponse.clone()).catch(() => {});
      const waitUntil = getCfWaitUntil();
      if (waitUntil) {
        waitUntil(putPromise);
      } else {
        await putPromise;
      }
    } catch {}
  }

  return cacheableResponse;
}
