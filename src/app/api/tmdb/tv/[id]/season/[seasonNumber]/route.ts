export const runtime = 'edge';
import { tmdbFetch, cacheHeaders } from "@/lib/tmdb";
import { compactSeasonData } from "@/lib/tmdb-details";
import { withEdgeCache } from "@/lib/edge-cache";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; seasonNumber: string }> }
) {
  return withEdgeCache(request, { edgeTtlSeconds: 3600, browserTtlSeconds: 900 }, async () => {
    const { id, seasonNumber } = await params;

    try {
      const data = await tmdbFetch(
        `/tv/${id}/season/${seasonNumber}`,
        { append_to_response: "videos" },
        { noCache: false }
      );
      return Response.json(compactSeasonData(data), {
        headers: cacheHeaders(3600),
      });
    } catch {
      return Response.json(
        { error: "Failed to fetch season details" },
        { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
  });
}
