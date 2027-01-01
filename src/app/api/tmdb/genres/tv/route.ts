export const dynamic = 'force-dynamic';
export const runtime = 'edge';
import { tmdbFetch, cacheHeaders } from "@/lib/tmdb";

import { withEdgeCache } from "@/lib/edge-cache";
export async function GET(request: Request) {
  return withEdgeCache(request, { edgeTtlSeconds: 86400, browserTtlSeconds: 3600 }, async () => {
  try {
    const data = await tmdbFetch("/genre/tv/list") as any;
    if (data?.genres && Array.isArray(data.genres)) {
      data.genres = data.genres.filter((g: any) => g.id !== 10763);
    }
    return Response.json(data, { headers: cacheHeaders(86400) });
  } catch (error) {
    return Response.json({ error: "Failed to fetch genres" }, { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
  });
}
