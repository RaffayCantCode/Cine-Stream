export const runtime = 'edge';
import { cacheHeaders } from "@/lib/tmdb";
import { fetchMovieDetails } from "@/lib/tmdb-details";
import { withEdgeCache } from "@/lib/edge-cache";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withEdgeCache(request, { edgeTtlSeconds: 21600, browserTtlSeconds: 1800 }, async () => {
    const { id } = await params;

    try {
      const result = await fetchMovieDetails(id);

      if (result.hidden) {
        return Response.json(
          { error: "Movie is unavailable" },
          { status: 404, headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }

      if (!result.data) {
        return Response.json(
          { error: result.error || "Failed to fetch movie details" },
          { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }

      return Response.json(result.data, {
        headers: cacheHeaders(21600),
      });
    } catch {
      return Response.json(
        { error: "Failed to fetch movie details" },
        { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
  });
}
