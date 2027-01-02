export const dynamic = 'force-dynamic';
export const runtime = 'edge';
import { NextRequest } from "next/server";
import { checkSourceHealth } from "@/lib/streaming-fetch";
import { withEdgeCache } from "@/lib/edge-cache";

const ALLOWED_EMBED_HOST_SUFFIXES: readonly string[] = [
  "vidy.st",
  "vidora.ac",
  "vidarium.st",
  "vidgold.net",
  "cinezo.live",
  "embedmaster.link",
  "embdmstrplayer.com",
  "megaplay.buzz",
  "novuscloud.buzz",
  "anixo.buzz",
  "megavid.buzz",
  "4animo.xyz",
  "anisrc.ru",
  "justplay.boo",
  "yenime.net",
  "vidnest.fun",
  "vidnest.org",
  "bingr.st",
  "bingr.one",
  "vidsrc.sh",
  "vidsrc.me",
  "vidlink.pro",
  "vidcore.org",
  "autoembed.me",
  "autoembed.co",
  "vidbolt.xyz",
  "vidfast.pro",
  "vidfast.vc",
];

function isAllowedEmbedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return ALLOWED_EMBED_HOST_SUFFIXES.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );
}

interface SingleEmbedProbeResult {
  healthy: boolean;
  retryable: boolean;
  indeterminate?: boolean;
  status?: number;
  reason?: string;
  latencyMs: number;
}

async function probeSingleEmbedUrl(
  targetUrl: string,
  refererOrigin: string
): Promise<SingleEmbedProbeResult> {
  const start = Date.now();
  try {
    const res = await fetch(targetUrl, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        Referer: `${refererOrigin}/`,
      },
      signal: AbortSignal.timeout(4500),
    });

    const latencyMs = Date.now() - start;
    const status = res.status;

    // Check framing restrictions on the final redirected response
    const xfo = (res.headers.get("x-frame-options") || "").toLowerCase();
    if (xfo.includes("deny") || xfo.includes("sameorigin")) {
      try {
        await res.body?.cancel();
      } catch {}
      return {
        healthy: false,
        retryable: false,
        status,
        reason: "frame_blocked",
        latencyMs,
      };
    }

    // 401/403/429/503 from Cloudflare/WAF (e.g. Managed Challenge / Under Attack Mode) against
    // datacenter IPs can still succeed in residential browsers — never treat them as unhealthy.
    if (status === 401 || status === 403 || status === 429 || status === 503) {
      try {
        await res.body?.cancel();
      } catch {}
      return {
        healthy: true,
        retryable: false,
        indeterminate: true,
        status,
        latencyMs,
      };
    }

    if (status === 404 || status === 410) {
      try {
        await res.body?.cancel();
      } catch {}
      return {
        healthy: false,
        retryable: false,
        status,
        reason: "not_found",
        latencyMs,
      };
    }

    if (status >= 500) {
      try {
        await res.body?.cancel();
      } catch {}
      return {
        healthy: false,
        retryable: true,
        status,
        reason: "upstream_5xx",
        latencyMs,
      };
    }

    // Read at most the first ~2 KB to detect soft 200 Cloudflare/origin fatal error shells, then cancel immediately
    let headSnippet = "";
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let bytesRead = 0;
      try {
        while (bytesRead < 2048) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          bytesRead += value.byteLength;
          headSnippet += decoder.decode(value, { stream: true });
        }
      } catch {
      } finally {
        try {
          await reader.cancel();
        } catch {}
      }
    }

    if (
      headSnippet &&
      (/<title>\s*(?:502 Bad Gateway|503 Service Temporarily Unavailable|504 Gateway Time-out|Error 52[0-6]|Origin DNS error)/i.test(
        headSnippet
      ) ||
        /cf-error-code">\s*(?:1016|1020|1033|52[0-6])\s*</i.test(headSnippet))
    ) {
      return {
        healthy: false,
        retryable: true,
        status,
        reason: "soft_error_page",
        latencyMs,
      };
    }

    return {
      healthy: status >= 200 && status < 400,
      retryable: status >= 400,
      status,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      healthy: false,
      retryable: true,
      reason: isTimeout ? "timeout" : "network_error",
      latencyMs,
    };
  }
}

export async function GET(request: NextRequest) {
  const targetUrlParam = request.nextUrl.searchParams.get("url");

  if (targetUrlParam) {
    let parsed: URL;
    try {
      parsed = new URL(targetUrlParam);
    } catch {
      return Response.json(
        { success: false, error: "Invalid URL" },
        { status: 400, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    if (parsed.protocol !== "https:" || !isAllowedEmbedHost(parsed.hostname)) {
      return Response.json(
        { success: false, error: "Disallowed embed host" },
        { status: 400, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    return withEdgeCache(request, { edgeTtlSeconds: 25, browserTtlSeconds: 15 }, async () => {
      const result = await probeSingleEmbedUrl(parsed.toString(), request.nextUrl.origin);
      const headers: Record<string, string> = result.healthy
        ? {
            "Cache-Control": "public, max-age=20, s-maxage=30, stale-while-revalidate=30",
            "CDN-Cache-Control": "public, max-age=30",
          }
        : {
            "Cache-Control": "public, max-age=5, s-maxage=8",
            "CDN-Cache-Control": "public, max-age=8",
            "X-Cache-Bypass": "1",
          };

      return Response.json({ success: true, data: result }, { headers });
    });
  }

  return withEdgeCache(request, { edgeTtlSeconds: 180, browserTtlSeconds: 60 }, async () => {
    try {
      const health = await checkSourceHealth();
      const statuses = Object.values(health || {});
      const hasDegradedProvider =
        statuses.length === 0 ||
        statuses.some((entry: any) => entry?.status !== "online");

      const headers: Record<string, string> = hasDegradedProvider
        ? {
            "Cache-Control": "public, max-age=30, s-maxage=30",
            "CDN-Cache-Control": "public, max-age=30",
            "X-Cache-Bypass": "1",
          }
        : {
            "Cache-Control": "public, max-age=180, s-maxage=300, stale-while-revalidate=600",
            "CDN-Cache-Control": "public, max-age=300",
            "Surrogate-Control": "public, max-age=300",
          };

      return Response.json({ success: true, data: health }, { headers });
    } catch {
      return Response.json(
        { success: false, error: "Health check failed" },
        {
          status: 500,
          headers: {
            "Cache-Control": "private, no-store, max-age=0",
          },
        }
      );
    }
  });
}
