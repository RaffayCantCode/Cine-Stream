export const runtime = 'edge';
import { cacheHeaders } from "@/lib/tmdb";
import { fetchTvDetails } from "@/lib/tmdb-details";
import { withEdgeCache } from "@/lib/edge-cache";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withEdgeCache(request, { edgeTtlSeconds: 3600, browserTtlSeconds: 900 }, async () => {
    const { id } = await params;

    try {
      const result = await fetchTvDetails(id);

      if (result.hidden) {
        return Response.json(
          { error: "TV show is unavailable" },
          { status: 404, headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }

      if (!result.data) {
        return Response.json(
          { error: result.error || "Failed to fetch TV show details" },
          { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }

      return Response.json(result.data, {
        headers: cacheHeaders(3600),
      });
    } catch {
      return Response.json(
        { error: "Failed to fetch TV show details" },
        { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
  });
}
