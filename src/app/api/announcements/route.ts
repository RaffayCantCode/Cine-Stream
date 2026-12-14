export const runtime = 'edge';
export const dynamic = "force-dynamic";

import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { siteAnnouncements } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { withEdgeCache } from "@/lib/edge-cache";

export async function GET(request: NextRequest) {
  return withEdgeCache(request, { edgeTtlSeconds: 900, browserTtlSeconds: 300 }, async () => {
  try {
    const db = getDb();
    const announcement = await db.query.siteAnnouncements.findFirst({
      where: eq(siteAnnouncements.id, "current"),
    });

    return Response.json(
      {
        success: true,
        data: {
          message: announcement?.message?.trim() ? announcement.message.trim() : null,
          updatedAt: announcement?.updatedAt ? announcement.updatedAt.toISOString() : null,
        },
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
    console.error("[API] Failed to fetch announcements:", error);
    return Response.json(
      {
        success: false,
        data: { message: null, updatedAt: null },
      },
      { status: 500 }
    );
  }
  });
}
