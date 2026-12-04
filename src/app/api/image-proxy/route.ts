import { NextRequest } from "next/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/**
 * Same-origin image proxy.
 *
 * Palette extraction samples cover art on a canvas. Cross-origin CDNs without
 * permissive CORS headers taint that canvas, which silently left every anime
 * page on the default theme. Serving the (trusted) poster through our own
 * origin makes sampling always work, and lets us ask the CDNs for a small
 * variant so the extra request stays cheap.
 */

const ALLOWED_HOSTS = [
  "anilist.co",
  "image.tmdb.org",
  "kitsu.app",
  "kitsu.io",
  "myanimelist.net",
  "gogoanime.org",
  "asurascans.com",
  "asuracomic.net",
  "compsci88.com",
  "weebcentral.com",
  "mangakatana.com",
];

function isAllowedHost(hostname: string): boolean {
  return ALLOWED_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

/** Request the smallest variant the CDN supports; sampling only needs ~60×90. */
function smallVariant(url: URL): URL {
  const next = new URL(url.href);
  const host = next.hostname;
  if (host.endsWith("anilist.co")) {
    next.pathname = next.pathname
      .replace("/cover/extraLarge/", "/cover/medium/")
      .replace("/cover/large/", "/cover/medium/")
      .replace("/cover/medium/", "/cover/medium/");
  } else if (host === "image.tmdb.org") {
    next.pathname = next.pathname.replace(/^\/t\/p\/[^/]+\//, "/t/p/w185/");
  }
  return next;
}

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=31536000, immutable",
  "CDN-Cache-Control": "public, max-age=31536000, immutable",
  "Cloudflare-CDN-Cache-Control": "public, max-age=31536000, immutable",
  "Access-Control-Allow-Origin": "*",
  "X-Content-Type-Options": "nosniff",
} as const;

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("url");
  if (!raw) return new Response("Missing url", { status: 400 });

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return new Response("Invalid url", { status: 400 });
  }

  if (parsed.protocol !== "https:" || !isAllowedHost(parsed.hostname)) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const targetHref = smallVariant(parsed).href;
    const edgeCaches = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    const edgeCache = edgeCaches?.default ?? null;
    const cacheKey = edgeCache ? new Request(targetHref, { method: "GET" }) : null;

    if (edgeCache && cacheKey) {
      try {
        const hit = await edgeCache.match(cacheKey);
        if (hit) return hit;
      } catch {}
    }

    const fetchHeaders: Record<string, string> = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "image/avif,image/webp,image/png,image/jpeg,image/*",
    };
    if (parsed.hostname.endsWith("asurascans.com") || parsed.hostname.endsWith("asuracomic.net")) {
      fetchHeaders["Referer"] = "https://asuracomic.net/";
    } else if (parsed.hostname.endsWith("mangakatana.com")) {
      fetchHeaders["Referer"] = "https://mangakatana.com/";
    } else if (parsed.hostname.endsWith("weebcentral.com") || parsed.hostname.endsWith("compsci88.com")) {
      fetchHeaders["Referer"] = "https://weebcentral.com/";
    }

    const upstream = await fetch(targetHref, {
      headers: fetchHeaders,
      redirect: "follow",
    });

    if (!upstream.ok || !upstream.body) {
      return new Response("Upstream error", { status: 404, headers: { "Cache-Control": "no-store" } });
    }

    const contentType = upstream.headers.get("content-type") || "image/jpeg";
    if (!contentType.startsWith("image/")) {
      return new Response("Not an image", { status: 415, headers: { "Cache-Control": "no-store" } });
    }

    const response = new Response(upstream.body, {
      status: 200,
      headers: { ...CACHE_HEADERS, "Content-Type": contentType },
    });

    if (edgeCache && cacheKey) {
      try {
        await edgeCache.put(cacheKey, response.clone());
      } catch {}
    }

    return response;
  } catch {
    return new Response("Fetch failed", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
