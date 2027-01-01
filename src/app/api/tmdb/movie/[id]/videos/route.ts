export const dynamic = 'force-dynamic';
export const runtime = 'edge';
import { tmdbFetch } from "@/lib/tmdb";

import { withEdgeCache } from "@/lib/edge-cache";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withEdgeCache(request, { edgeTtlSeconds: 43200, browserTtlSeconds: 1800 }, async () => {
  const { id } = await params;

  try {
    const data = await tmdbFetch(`/movie/${id}/videos`);
    return Response.json(data);
  } catch (error) {
    return Response.json({ error: "Failed to fetch movie videos" }, { status: 500 });
  }
  });
}
