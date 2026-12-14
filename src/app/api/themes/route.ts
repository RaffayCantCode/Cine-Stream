export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { customThemes } from "@/lib/db/schema";
import { desc, eq } from "drizzle-orm";
import { getCachedThemes, setCachedThemes } from "@/lib/server-cache";
import { withEdgeCache } from "@/lib/edge-cache";

export async function GET(request: NextRequest) {
  return withEdgeCache(request, { edgeTtlSeconds: 1800, browserTtlSeconds: 600 }, async () => {
  const cached = getCachedThemes();
  if (cached) {
    return NextResponse.json(
      {
        success: true,
        themes: cached,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=60, s-maxage=600, stale-while-revalidate=1200",
        },
      }
    );
  }

  try {
    const db = getDb();
    const themes = await db.query.customThemes.findMany({
      where: eq(customThemes.enabled, true),
      orderBy: [desc(customThemes.createdAt)],
    });

    setCachedThemes(themes);

    return NextResponse.json(
      {
        success: true,
        themes,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=60, s-maxage=600, stale-while-revalidate=1200",
        },
      }
    );
  } catch (error) {
    console.error("[Themes API] GET Error:", error);
    return NextResponse.json({ success: false, themes: [] }, { status: 500 });
  }
  });
}
