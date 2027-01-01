export const runtime = 'edge';
export const dynamic = "force-dynamic";
import { NextRequest } from "next/server";
import { tmdbFetch, cacheHeaders } from "@/lib/tmdb";

import { withEdgeCache } from "@/lib/edge-cache";
// TMDB list endpoints don't support without_keywords/without_original_language.
// We post-filter server-side to strip Japanese animated content (anime) and news broadcasts (genre 10763).
function cleanTvResults(results: any[]): any[] {
  return results.filter(
    (item) =>
      !(item.original_language === "ja" && Array.isArray(item.genre_ids) && item.genre_ids.includes(16)) &&
      (!Array.isArray(item.genre_ids) || !item.genre_ids.includes(10763))
  );
}

export async function GET(request: NextRequest) {
  return withEdgeCache(request, { edgeTtlSeconds: 3600, browserTtlSeconds: 900 }, async () => {
  const searchParams = request.nextUrl.searchParams;
  const page = searchParams.get("page") || "1";

  try {
    const data = await tmdbFetch("/tv/top_rated", { page }) as any;
    if (data?.results) data.results = cleanTvResults(data.results);
    return Response.json(data, { headers: cacheHeaders(3600) });
  } catch (error) {
    return Response.json({ error: "Failed to fetch top-rated TV shows" }, { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
  });
}
