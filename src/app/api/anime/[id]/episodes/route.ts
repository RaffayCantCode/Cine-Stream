export const dynamic = "force-dynamic";
export const runtime = "edge";

import { NextRequest } from "next/server";
import { withEdgeCache } from "@/lib/edge-cache";
import { getMediaOverride } from "@/lib/media-overrides";
import { resolveAnimeEpisodes } from "@/lib/anime-episodes-resolver";

const noStoreHeaders = {
  "Cache-Control": "private, no-store, no-cache, max-age=0, must-revalidate",
  "CDN-Cache-Control": "no-store",
  "Cloudflare-CDN-Cache-Control": "no-store",
  "X-Cache-Bypass": "1",
} as const;

function parseOptInt(raw: string | null): number | null {
  if (raw === null || raw === "") return null;
  const n = parseInt(raw, 10);
  return isNaN(n) ? null : n;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const statusHint = (searchParams.get("status") || "").toUpperCase();
  const isFinishedHint = statusHint === "FINISHED" || statusHint === "FINISHED_AIRING";

  // 24h edge TTL for finished anime; 30m edge TTL (with 24h SWR) for ongoing/unknown
  const edgeTtlSeconds = isFinishedHint ? 86400 : 1800;
  const browserTtlSeconds = isFinishedHint ? 1800 : 600;
  const swrSeconds = isFinishedHint ? 172800 : 86400;

  return withEdgeCache(
    request,
    { edgeTtlSeconds, browserTtlSeconds, swrSeconds },
    async () => {
      try {
        const page = parseOptInt(searchParams.get("page")) ?? 1;
        const seasonId = searchParams.get("seasonId") || null;

        const override =
          (await getMediaOverride("anime", seasonId || id).catch(() => null)) ||
          (seasonId && seasonId !== id
            ? await getMediaOverride("anime", id).catch(() => null)
            : null);

        if (override?.isHidden || override?.status === "hidden") {
          return Response.json(
            { success: true, data: { episodes: [], isHidden: true } },
            { headers: noStoreHeaders }
          );
        }
        if (override?.isUpcoming || override?.status === "upcoming") {
          return Response.json(
            { success: true, data: { episodes: [], isUpcoming: true, status: "upcoming" } },
            { headers: noStoreHeaders }
          );
        }
        if (override?.isUnavailable || override?.status === "unavailable") {
          return Response.json(
            { success: true, data: { episodes: [], isUnavailable: true, status: "unavailable" } },
            { headers: noStoreHeaders }
          );
        }

        // Episodes are loaded by range (`epStart`/`epEnd`) rather than legacy `page`
        if (page > 1) {
          return Response.json({
            success: true,
            data: { episodes: [], totalEpisodes: 0 },
          });
        }

        const result = await resolveAnimeEpisodes({
          animeId: id,
          seasonId,
          seasonNum: parseOptInt(searchParams.get("seasonNum")),
          tmdbId: parseOptInt(searchParams.get("tmdbId")),
          tmdbSeason: parseOptInt(searchParams.get("tmdbSeason")),
          episodeOffset: parseOptInt(searchParams.get("episodeOffset")),
          seasonName: searchParams.get("seasonName") || null,
          totalEpisodes: parseOptInt(searchParams.get("totalEpisodes")),
          malId: parseOptInt(searchParams.get("malId")),
          startDate: searchParams.get("startDate") || null,
          status: searchParams.get("status") || null,
          format: searchParams.get("format") || null,
          epStart: parseOptInt(searchParams.get("epStart")),
          epEnd: parseOptInt(searchParams.get("epEnd")),
          autoPaginate: searchParams.get("autoPaginate") === "1",
        });

        const payload = {
          success: true,
          data: {
            episodes: result.episodes,
            totalEpisodes: result.totalEpisodes,
            isPaginated: result.isPaginated,
            rangeStart: result.rangeStart,
            rangeEnd: result.rangeEnd,
            seasonOverview: result.seasonOverview,
            resolvedTmdbId: result.resolvedTmdbId,
            resolvedTmdbSeason: result.resolvedTmdbSeason,
            resolvedEpisodeOffset: result.resolvedEpisodeOffset,
          },
        };

        // Never edge-cache empty or degraded placeholder results
        if (!result.isCompleteMetadata || result.episodes.length === 0) {
          return Response.json(payload, { headers: noStoreHeaders });
        }

        return Response.json(payload);
      } catch (error) {
        console.error("[Anime Episodes Error]:", error);
        return Response.json(
          { error: "Failed to fetch episodes", success: false },
          { status: 500, headers: noStoreHeaders }
        );
      }
    }
  );
}
