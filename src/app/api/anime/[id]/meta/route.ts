export const dynamic = "force-dynamic";
export const runtime = "edge";

import { NextRequest } from "next/server";
import { getAnimeDetails } from "@/lib/anime-fetch";
import { withEdgeCache } from "@/lib/edge-cache";
import { getMediaOverride, applyMediaOverride } from "@/lib/media-overrides";

const noStoreHeaders = {
  "Cache-Control": "private, no-store, no-cache, max-age=0, must-revalidate",
  "CDN-Cache-Control": "no-store",
  "Cloudflare-CDN-Cache-Control": "no-store",
  "X-Cache-Bypass": "1",
} as const;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  return withEdgeCache(
    request,
    { edgeTtlSeconds: 1800, browserTtlSeconds: 300, swrSeconds: 86400 },
    async () => {
      try {
        const [override, data] = await Promise.all([
          getMediaOverride("anime", id).catch(() => null),
          getAnimeDetails(id, 100, true),
        ]);

        if (override?.isHidden || override?.status === "hidden") {
          return Response.json(
            { error: "Anime is unavailable", success: false },
            { status: 404, headers: noStoreHeaders }
          );
        }

        if (!data || !data.anime) {
          if (override) {
            const synthetic = applyMediaOverride(null, override);
            return Response.json(
              {
                success: true,
                data: {
                  anime: synthetic,
                  franchiseNodes: [],
                  tmdbSeasonMap: {},
                },
              },
              { headers: noStoreHeaders }
            );
          }

          return Response.json(
            { error: "Anime details unavailable", success: false },
            { status: 404, headers: noStoreHeaders }
          );
        }

        if (!data.seasons || data.seasons.length === 0) {
          data.seasons = [
            {
              id: String(id),
              name: data.anime.name || "Season 1",
              seasonLabel:
                data.anime.format === "MOVIE" || data.anime.type === "MOVIE"
                  ? "Movie 1"
                  : "Season 1",
              totalEpisodes: data.anime.episodes?.sub ?? data.totalEpisodes ?? null,
              isCurrent: true,
              isOngoing: data.anime.isOngoing,
              idMal: data.anime.idMal ? Number(data.anime.idMal) : null,
            },
          ];
        }

        const {
          anime,
          totalEpisodes,
          seasons,
          openedSeasonId,
          franchiseNodes,
          tmdbId,
          tmdbSeason,
          episodeOffset,
          tmdbSeasonMap,
        } = data;

        const allOverrides = override ? [override] : [];
        const overrideMap = new Map<string, any>();
        for (const o of allOverrides) {
          const cleanType = (o.mediaType || "").toLowerCase().trim();
          const oId = (o.id || "").toLowerCase().trim();
          if (cleanType !== "anime" && !oId.startsWith("anime-")) continue;

          if (o.id) overrideMap.set(oId, o);
          if (o.mediaId) {
            const cleanId = String(o.mediaId).toLowerCase().trim();
            overrideMap.set(`anime-${cleanId}`, o);
            overrideMap.set(cleanId, o);
            if (cleanId.startsWith("kitsu-")) overrideMap.set(cleanId.replace("kitsu-", ""), o);
            if (cleanId.startsWith("mal-")) overrideMap.set(cleanId.replace("mal-", ""), o);
            if (/^\d+$/.test(cleanId)) {
              overrideMap.set(`kitsu-${cleanId}`, o);
              overrideMap.set(`mal-${cleanId}`, o);
              overrideMap.set(`anime-kitsu-${cleanId}`, o);
              overrideMap.set(`anime-mal-${cleanId}`, o);
            }
          }
        }

        let effectiveOverride = override;
        if (!effectiveOverride) {
          const idLower = id.toLowerCase();
          const idNum = idLower.replace(/^(kitsu-|mal-|anime-|tv-)/, "");
          effectiveOverride =
            overrideMap.get(`anime-${idLower}`) ||
            overrideMap.get(idLower) ||
            overrideMap.get(`anime-${idNum}`) ||
            overrideMap.get(idNum);
        }
        if (!effectiveOverride && anime) {
          const aId = String(anime.id || "").toLowerCase();
          const aIdNum = aId.replace(/^(kitsu-|mal-|anime-|tv-)/, "");
          effectiveOverride =
            overrideMap.get(`anime-${aId}`) ||
            overrideMap.get(aId) ||
            overrideMap.get(`anime-${aIdNum}`) ||
            overrideMap.get(aIdNum) ||
            (openedSeasonId
              ? overrideMap.get(`anime-${String(openedSeasonId).toLowerCase()}`) ||
                overrideMap.get(String(openedSeasonId).toLowerCase())
              : null);
        }

        const isParentUpcoming = Boolean(
          effectiveOverride?.isUpcoming || effectiveOverride?.status === "upcoming"
        );
        const isParentUnavailable = Boolean(
          effectiveOverride?.isUnavailable || effectiveOverride?.status === "unavailable"
        );

        const enrichedSeasons = seasons.map((s) => {
          const sId = String(s.id).toLowerCase();
          const sIdNum = sId.replace(/^(kitsu-|mal-|anime-|tv-)/, "");
          const sOv =
            overrideMap.get(`anime-${sId}`) ||
            overrideMap.get(sId) ||
            overrideMap.get(`anime-${sIdNum}`) ||
            overrideMap.get(sIdNum);
          if (sOv) {
            return {
              ...s,
              name: sOv.customTitle || s.name,
              seasonLabel: sOv.customTitle ? sOv.customTitle : s.seasonLabel,
              status: sOv.status || (sOv.isUpcoming ? "upcoming" : s.status),
              isUpcoming: Boolean(
                sOv.isUpcoming || sOv.status === "upcoming" || isParentUpcoming
              ),
              isUnavailable: Boolean(
                sOv.isUnavailable || sOv.status === "unavailable" || isParentUnavailable
              ),
              customTags: sOv.customTags || [],
            };
          }
          if (isParentUpcoming || isParentUnavailable) {
            return {
              ...s,
              status: isParentUpcoming
                ? "upcoming"
                : isParentUnavailable
                ? "unavailable"
                : s.status,
              isUpcoming: isParentUpcoming,
              isUnavailable: isParentUnavailable,
            };
          }
          return s;
        });

        const finalAnime = applyMediaOverride(
          {
            ...anime,
            totalEpisodes,
            seasons: enrichedSeasons,
            openedSeasonId,
            tmdbId,
            tmdbSeason: tmdbSeason ?? null,
            episodeOffset: episodeOffset ?? 0,
          },
          effectiveOverride
        );

        const payload = {
          success: true,
          data: {
            anime: finalAnime,
            franchiseNodes,
            tmdbSeasonMap,
          },
        };

        if (isParentUpcoming || isParentUnavailable) {
          return Response.json(payload, { headers: noStoreHeaders });
        }

        return Response.json(payload);
      } catch (error) {
        console.error("[Anime Meta Error]:", error);
        const fallbackOverride = await getMediaOverride("anime", id).catch(() => null);
        if (fallbackOverride) {
          const synthetic = applyMediaOverride(null, fallbackOverride);
          return Response.json(
            {
              success: true,
              data: {
                anime: synthetic,
                franchiseNodes: [],
                tmdbSeasonMap: {},
              },
            },
            { headers: noStoreHeaders }
          );
        }

        return Response.json(
          { error: "Failed to fetch anime details", success: false },
          { status: 500, headers: noStoreHeaders }
        );
      }
    }
  );
}
