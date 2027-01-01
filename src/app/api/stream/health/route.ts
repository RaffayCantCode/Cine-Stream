export const dynamic = 'force-dynamic';
export const runtime = 'edge';
import { NextRequest } from "next/server";
import { checkSourceHealth } from "@/lib/streaming-fetch";
import { withEdgeCache } from "@/lib/edge-cache";

export async function GET(request: NextRequest) {
  return withEdgeCache(request, { edgeTtlSeconds: 180, browserTtlSeconds: 60 }, async () => {
    try {
      const health = await checkSourceHealth();
      const statuses = Object.values(health || {});
      const hasDegradedProvider =
        statuses.length === 0 ||
        statuses.some((entry: any) => entry?.status !== "online");

      const headers: Record<string, string> = hasDegradedProvider
        ? {
            "Cache-Control": "public, max-age=30, s-maxage=30",
            "CDN-Cache-Control": "public, max-age=30",
            "X-Cache-Bypass": "1",
          }
        : {
            "Cache-Control": "public, max-age=180, s-maxage=300, stale-while-revalidate=600",
            "CDN-Cache-Control": "public, max-age=300",
            "Surrogate-Control": "public, max-age=300",
          };

      return Response.json({ success: true, data: health }, { headers });
    } catch {
      return Response.json(
        { success: false, error: "Health check failed" },
        {
          status: 500,
          headers: {
            "Cache-Control": "private, no-store, max-age=0",
          },
        }
      );
    }
  });
}
