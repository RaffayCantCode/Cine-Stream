export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { streamingSourceConfig } from "@/lib/db/schema";
import { resolveSourceConfig, type SourceCategory } from "@/lib/streaming-config";
import { getCachedStreamingSources, setCachedStreamingSources } from "@/lib/server-cache";
import { withEdgeCache } from "@/lib/edge-cache";

const cacheHeaders = {
  "Cache-Control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
  "CDN-Cache-Control": "public, max-age=120",
  "Cloudflare-CDN-Cache-Control": "public, max-age=120",
};

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Cache-Bypass": "1",
};

export async function GET(request: NextRequest) {
  return withEdgeCache(request, { edgeTtlSeconds: 300, browserTtlSeconds: 180 }, async () => {
    const cached = getCachedStreamingSources();
    if (cached) {
      return NextResponse.json(
        {
          success: true,
          data: cached,
        },
        {
          headers: cacheHeaders,
        }
      );
    }

    try {
      let rows: { category: string; sourceKey: string; position: number; tag: string }[] = [];
      let dbFailed = false;
      try {
        const db = getDb();
        rows = await db.select().from(streamingSourceConfig);
      } catch {
        dbFailed = true;
      }

      const forCategory = (category: SourceCategory) =>
        resolveSourceConfig(
          category,
          rows.filter((r) => r.category === category)
        );

      const payload = {
        movie: forCategory("movie"),
        anime: forCategory("anime"),
      };

      if (dbFailed) {
        return NextResponse.json(
          {
            success: true,
            data: payload,
            degraded: true,
          },
          { headers: noStoreHeaders }
        );
      }

      setCachedStreamingSources(payload, 5 * 60 * 1000);

      return NextResponse.json(
        {
          success: true,
          data: payload,
        },
        { headers: cacheHeaders }
      );
    } catch {
      const fallback = {
        movie: resolveSourceConfig("movie", []),
        anime: resolveSourceConfig("anime", []),
      };

      return NextResponse.json(
        {
          success: true,
          data: fallback,
          degraded: true,
        },
        {
          headers: noStoreHeaders,
        }
      );
    }
  });
}