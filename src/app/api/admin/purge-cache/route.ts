export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from "next/server";
import { verifyAdminSession } from "@/lib/auth/admin";
import { invalidateMediaOverridesCache } from "@/lib/media-overrides";
import { invalidateAnimeDetailsCache, invalidateAnilistServerCache } from "@/lib/anime-fetch";
import { purgeEdgeCacheUrls } from "@/lib/edge-cache";
import {
  invalidateStreamingSourcesCache,
  invalidateHomeSectionsCache,
  invalidateSpotlightCache,
  invalidateThemesCache,
  invalidateCollectionCache,
  invalidateSimilarPeopleCache,
  invalidateCollectionsListCache,
  invalidateAnimeSectionsCache,
} from "@/lib/server-cache";

const EDGE_CACHED_PATHS = [
  "/api/stream/sources",
  "/api/home-sections",
  "/api/spotlight",
  "/api/announcements",
  "/api/themes",
  "/api/tmdb/home",
];

export async function POST(request: NextRequest) {
  const auth = await verifyAdminSession();
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    invalidateAnimeDetailsCache();
    invalidateAnilistServerCache();
    invalidateAnimeSectionsCache();
    invalidateMediaOverridesCache();
    invalidateStreamingSourcesCache();
    invalidateHomeSectionsCache();
    invalidateSpotlightCache();
    invalidateThemesCache();
    invalidateCollectionCache();
    invalidateSimilarPeopleCache();
    invalidateCollectionsListCache();

    const origin = new URL(request.url).origin;
    const edgeUrls = EDGE_CACHED_PATHS.map((p) => `${origin}${p}`);
    const edgeResult = await purgeEdgeCacheUrls(edgeUrls);

    let cdnZonePurged = false;
    const cfZoneId = process.env.CLOUDFLARE_ZONE_ID;
    const cfApiToken = process.env.CLOUDFLARE_API_TOKEN;
    if (cfZoneId && cfApiToken) {
      try {
        const cfRes = await fetch(
          `https://api.cloudflare.com/client/v4/zones/${cfZoneId}/purge_cache`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${cfApiToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ purge_everything: true }),
          }
        );
        cdnZonePurged = cfRes.ok;
      } catch {
        cdnZonePurged = false;
      }
    }

    const parts = ["In-memory server cache cleared"];
    parts.push(
      edgeResult.deleted > 0
        ? `${edgeResult.deleted}/${edgeResult.attempted} edge cache entries purged`
        : "edge cache checked"
    );
    if (cdnZonePurged) parts.push("Cloudflare CDN zone purged");

    return NextResponse.json(
      {
        success: true,
        message: `${parts.join(", ")}.`,
        details: {
          inMemoryCleared: true,
          edgeKeysAttempted: edgeResult.attempted,
          edgeKeysDeleted: edgeResult.deleted,
          cdnZonePurged,
        },
        timestamp: Date.now(),
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
          "CDN-Cache-Control": "no-store",
          "Cloudflare-CDN-Cache-Control": "no-store",
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to purge caches" },
      { status: 500 }
    );
  }
}
