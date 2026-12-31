export const dynamic = "force-dynamic";
export const runtime = "edge";

import { NextRequest } from "next/server";
import { fetchAnimeApi } from "@/lib/anime-fetch";
import { withEdgeCache } from "@/lib/edge-cache";
import { getMediaOverride, applyMediaOverride } from "@/lib/media-overrides";

const animeNoStoreHeaders = {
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
    { edgeTtlSeconds: 1800, browserTtlSeconds: 600, swrSeconds: 86400 },
    async () => {
      try {
        const [override, data] = await Promise.all([
          getMediaOverride("anime", id).catch(() => null),
          fetchAnimeApi(`/series/${id}`, true).catch(() => null),
        ]);

        if (override?.isHidden || override?.status === "hidden") {
          return Response.json(
            { error: "Anime is unavailable", success: false },
            { status: 404, headers: animeNoStoreHeaders }
          );
        }

        if (!data || !data.success || !data.data) {
          if (override) {
            const synthetic = applyMediaOverride(null, override);
            return Response.json(
              {
                success: true,
                data: {
                  anime: {
                    ...synthetic,
                    episodes: [],
                    totalEpisodes: 0,
                    seasons: [],
                  },
                },
              },
              { headers: animeNoStoreHeaders }
            );
          }

          return Response.json(
            { error: "Anime not found", success: false },
            { status: 404, headers: animeNoStoreHeaders }
          );
        }

        const rawAnime = data.data;
        const finalAnime = applyMediaOverride(rawAnime, override) || rawAnime;

        const isOverrideRestricted = Boolean(
          finalAnime.isHidden ||
            finalAnime.isUpcoming ||
            finalAnime.isUnavailable ||
            override?.isHidden ||
            override?.isUpcoming ||
            override?.isUnavailable ||
            override?.status === "hidden" ||
            override?.status === "upcoming" ||
            override?.status === "unavailable"
        );

        const episodes =
          finalAnime.isUpcoming || finalAnime.isUnavailable ? [] : finalAnime.episodes || [];
        const totalEps =
          finalAnime.isUpcoming || finalAnime.isUnavailable
            ? 0
            : finalAnime.totalEpisodes ?? (Array.isArray(episodes) ? episodes.length : 0);
        const seasons = finalAnime.seasons || [];

        const activeSeason =
          seasons.find((s: any) => String(s.id) === String(id)) ||
          seasons.find((s: any) => s.isCurrent) ||
          seasons[0];

        const payload = {
          success: true,
          data: {
            anime: {
              ...finalAnime,
              episodes,
              totalEpisodes: totalEps,
              tmdbId: finalAnime.tmdbId ?? activeSeason?.tmdbId ?? null,
              tmdbSeason: finalAnime.tmdbSeason ?? activeSeason?.tmdbSeasonNumber ?? 1,
              episodeOffset: finalAnime.episodeOffset ?? activeSeason?.episodeOffset ?? 0,
              countryOfOrigin: finalAnime.countryOfOrigin ?? null,
              seasons,
            },
          },
        };

        if (isOverrideRestricted) {
          return Response.json(payload, { headers: animeNoStoreHeaders });
        }

        return Response.json(payload);
      } catch (error) {
        console.error("[Anime Details Error]:", error);
        const fallbackOverride = await getMediaOverride("anime", id).catch(() => null);
        if (fallbackOverride) {
          const synthetic = applyMediaOverride(null, fallbackOverride);
          return Response.json(
            {
              success: true,
              data: {
                anime: {
                  ...synthetic,
                  episodes: [],
                  totalEpisodes: 0,
                  seasons: [],
                },
              },
            },
            { headers: animeNoStoreHeaders }
          );
        }

        return Response.json(
          { error: "Failed to fetch anime details", success: false },
          { status: 500, headers: animeNoStoreHeaders }
        );
      }
    }
  );
}
