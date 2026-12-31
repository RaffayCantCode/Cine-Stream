export const dynamic = "force-dynamic";
export const runtime = "edge";

import { NextRequest } from "next/server";
import {
  buildFranchiseGraph,
  FRANCHISE_GRAPH_CACHE,
  FRANCHISE_GRAPH_TTL,
  getRawAniZipData,
  withDeadline,
  type FranchiseNode,
} from "@/lib/anime-fetch";
import { discoverFranchiseNodesViaKitsu } from "@/lib/kitsu";
import { sortFranchiseEntries } from "@/lib/anime-season-classifier";
import { withEdgeCache } from "@/lib/edge-cache";
import { getMediaOverride } from "@/lib/media-overrides";

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Cloudflare-CDN-Cache-Control": "no-store",
  "X-Cache-Bypass": "1",
} as const;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) {
    return Response.json(
      { success: true, data: { franchiseNodes: [] } },
      { headers: noStoreHeaders }
    );
  }

  return withEdgeCache(
    request,
    { edgeTtlSeconds: 86400, browserTtlSeconds: 1800, swrSeconds: 172800 },
    async () => {
      const { searchParams } = new URL(request.url);
      let title = searchParams.get("title") || "";

      try {
        const override = await getMediaOverride("anime", id).catch(() => null);
        if (
          override?.isHidden ||
          override?.isUpcoming ||
          override?.isUnavailable ||
          override?.status === "hidden" ||
          override?.status === "upcoming" ||
          override?.status === "unavailable"
        ) {
          return Response.json(
            { success: true, data: { franchiseNodes: [] } },
            { headers: noStoreHeaders }
          );
        }

        let targetNumId = parseInt(id.replace(/\D/g, ""), 10);
        const kitsuId = id.startsWith("kitsu-") ? id.replace("kitsu-", "") : null;
        const malId = id.startsWith("mal-") ? id.replace("mal-", "") : null;
        let tmdbId: number | null = id.startsWith("tmdb-")
          ? parseInt(id.replace("tmdb-", ""), 10)
          : null;
        if (isNaN(tmdbId as number)) tmdbId = null;

        // 1. Cross-platform resolution via cached AniZip
        let queryParam = "";
        if (kitsuId) queryParam = `kitsu_id=${kitsuId}`;
        else if (malId) queryParam = `mal_id=${malId}`;
        else if (tmdbId) queryParam = `themoviedb_id=${tmdbId}`;
        else if (!isNaN(targetNumId) && targetNumId > 0) queryParam = `anilist_id=${targetNumId}`;

        if (queryParam) {
          const az = await withDeadline(getRawAniZipData(queryParam), 2200, null);
          if (az) {
            if (az?.mappings?.themoviedb_id && !tmdbId) {
              const parsed = parseInt(String(az.mappings.themoviedb_id), 10);
              if (!isNaN(parsed) && parsed > 0) tmdbId = parsed;
            }
            if (az?.mappings?.anilist_id && (!targetNumId || isNaN(targetNumId))) {
              targetNumId = parseInt(String(az.mappings.anilist_id), 10);
            }
            if (!title) {
              title = az?.titles?.en || az?.titles?.rj || az?.titles?.en_us || "";
            }
          }
        }

        // 2. Check server in-memory cache
        const cleanId = String(id || "").trim();
        if (cleanId && cleanId !== "NaN" && cleanId !== "null") {
          const cached =
            FRANCHISE_GRAPH_CACHE.get(cleanId) ||
            (!isNaN(targetNumId) && targetNumId > 0
              ? FRANCHISE_GRAPH_CACHE.get(targetNumId)
              : null);
          if (
            cached &&
            Date.now() - cached.timestamp < FRANCHISE_GRAPH_TTL &&
            cached.nodes?.length > 1
          ) {
            return Response.json({
              success: true,
              data: { franchiseNodes: cached.nodes },
            });
          }
        }

        // 3. Deep franchise BFS crawl via AniList (or instant curated lookup)
        let nodes: FranchiseNode[] = [];
        if (!isNaN(targetNumId) && targetNumId > 0 && !id.startsWith("kitsu-")) {
          nodes = await withDeadline(buildFranchiseGraph(targetNumId), 3500, []);
        }

        // 4. Bounded Kitsu franchise discovery (concurrency <= 6, strict 3s deadline)
        const currentTvCount = (nodes || []).filter(
          (n) => (n.format || "TV").toUpperCase() === "TV"
        ).length;
        if ((!nodes || nodes.length <= 1 || currentTvCount < 3) && title) {
          const kitsuNodes = await discoverFranchiseNodesViaKitsu(
            title,
            kitsuId || undefined
          ).catch(() => []);
          if (kitsuNodes.length > 0) {
            if (!nodes || nodes.length <= 1) {
              nodes = kitsuNodes;
            } else {
              const seen = new Set<string>();
              const merged: FranchiseNode[] = [];

              const addNode = (n: FranchiseNode) => {
                const idStr = String(n.id).trim().toLowerCase();
                const malStr = n.idMal ? `mal-${n.idMal}` : "";
                const titleKey = (n.title || "")
                  .toLowerCase()
                  .replace(/[^a-z0-9]/g, "")
                  .trim();

                if (
                  seen.has(idStr) ||
                  (malStr && seen.has(malStr)) ||
                  (titleKey && seen.has(titleKey))
                ) {
                  return;
                }
                seen.add(idStr);
                if (malStr) seen.add(malStr);
                if (titleKey) seen.add(titleKey);
                merged.push(n);
              };

              for (const n of nodes) addNode(n);
              for (const n of kitsuNodes) addNode(n);
              nodes = merged;
            }
          }
        }

        nodes = sortFranchiseEntries(nodes || []);

        // 5. Broadcast in-memory caching across all franchise members
        if (nodes.length > 1) {
          const entry = { nodes, timestamp: Date.now() };
          for (const n of nodes) {
            if (n.id) {
              FRANCHISE_GRAPH_CACHE.set(String(n.id), entry);
              const num = parseInt(String(n.id).replace(/\D/g, ""), 10);
              if (!isNaN(num) && num > 0) FRANCHISE_GRAPH_CACHE.set(num, entry);
            }
            if (n.idMal) FRANCHISE_GRAPH_CACHE.set(`mal-${n.idMal}`, entry);
          }
          if (cleanId) FRANCHISE_GRAPH_CACHE.set(cleanId, entry);
          if (!isNaN(targetNumId) && targetNumId > 0) {
            FRANCHISE_GRAPH_CACHE.set(targetNumId, entry);
          }
          if (tmdbId) FRANCHISE_GRAPH_CACHE.set(`tmdb-${tmdbId}`, entry);
        }

        const hasNodes = nodes.length > 0;
        return Response.json(
          {
            success: true,
            data: { franchiseNodes: nodes },
          },
          hasNodes ? undefined : { headers: noStoreHeaders }
        );
      } catch (error) {
        console.error("[Watch Order API Route Error]:", error);
        return Response.json(
          {
            success: true,
            data: { franchiseNodes: [] },
          },
          { headers: noStoreHeaders }
        );
      }
    }
  );
}
