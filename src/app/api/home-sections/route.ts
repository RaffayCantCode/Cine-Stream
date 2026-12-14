export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { customHomeSections } from "@/lib/db/schema";
import { asc, eq } from "drizzle-orm";
import { getCachedHomeSections, setCachedHomeSections } from "@/lib/server-cache";
import { isTmdbAnime } from "@/lib/utils";
import { withEdgeCache } from "@/lib/edge-cache";

export async function GET(request: NextRequest) {
  return withEdgeCache(request, { edgeTtlSeconds: 1800, browserTtlSeconds: 600 }, async () => {
  const cached = getCachedHomeSections();
  if (cached) {
    return NextResponse.json(
      {
        success: true,
        sections: cached,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400",
          "CDN-Cache-Control": "public, max-age=3600",
          "Cloudflare-CDN-Cache-Control": "public, max-age=3600",
        },
      }
    );
  }

  try {
    const db = getDb();
    const sections = await db.query.customHomeSections.findMany({
      where: eq(customHomeSections.enabled, true),
      orderBy: [asc(customHomeSections.orderIndex), asc(customHomeSections.createdAt)],
    });

    const mapped = sections.map((s) => ({
      id: s.id,
      title: s.title,
      subtitle: s.subtitle,
      icon: s.icon,
      items: (Array.isArray(s.items) ? s.items : []).map((it: any) => {
        const isAnime =
          it.media_type === "anime" ||
          it.isTmdbAnime ||
          Boolean(it.anilistId) ||
          String(it.targetUrl || it.target_url || "").includes("/anime/") ||
          isTmdbAnime(it);
        if (isAnime) {
          const animeId = it.anilistId || (String(it.id).startsWith("kitsu-") || String(it.id).startsWith("tmdb-") ? it.id : (String(it.targetUrl || it.target_url || "").startsWith("/tv/") ? `tmdb-${it.id}` : it.id));
          return {
            ...it,
            id: String(animeId),
            anilistId: String(animeId),
            media_type: "anime",
            isTmdbAnime: true,
            targetUrl: `/anime/${animeId}`,
            target_url: `/anime/${animeId}`,
          };
        }
        return it;
      }),
    }));

    setCachedHomeSections(mapped);

    return NextResponse.json(
      {
        success: true,
        sections: mapped,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400",
          "CDN-Cache-Control": "public, max-age=3600",
          "Cloudflare-CDN-Cache-Control": "public, max-age=3600",
        },
      }
    );
  } catch (error) {
    console.error("[Home Sections API] GET Error:", error);
    return NextResponse.json({ success: false, sections: [] }, { status: 500 });
  }
  });
}
