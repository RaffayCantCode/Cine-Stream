export const dynamic = 'force-dynamic';
export const runtime = 'edge';
import { NextRequest } from "next/server";
import {
  getAnimeDetails,
  fetchEpisodesFromAniZip,
  fetchEpisodesFromKitsu,
  fetchFillerLookupFromAnimeFillerList,
  resolveTmdbMappingFromAniZip,
  formatStartDateIso,
  DEFAULT_FETCH_USER_AGENT,
} from "@/lib/anime-fetch";
import { tmdbFetch, fetchTmdbEpisodeData, searchTmdbShow } from "@/lib/tmdb";
import { isEpisodeAvailable } from "@/lib/episode-availability";
import { getCuratedAnimeFranchiseNodes } from "@/lib/franchises";
import { getMediaOverride } from "@/lib/media-overrides";

// An episode only counts as "real" if it carries actual metadata — a specific
// title (not generic "Episode N"), thumbnail, description, or air date.
function episodeHasRealMetadata(ep: any): boolean {
  if (!ep) return false;
  if (ep.isPlaceholder) return false;
  if (ep.malUrl || ep.thumbnail || ep.description) return true;
  if (ep.title && ep.title !== `Episode ${ep.episodeNum}`) return true;
  return false;
}

interface TmdbSeasonMin {
  season_number: number;
  episode_count: number;
  air_date?: string | null;
}

function mapRelativeToTmdb(
  relativeEpNum: number,
  startSeasonNum: number,
  tmdbSeasonsList: TmdbSeasonMin[]
): { seasonNumber: number; episodeNumber: number } {
  const hasStartSeason = tmdbSeasonsList.some(s => s.season_number === startSeasonNum);
  if (!hasStartSeason) {
    return { seasonNumber: startSeasonNum, episodeNumber: relativeEpNum };
  }

  let remaining = relativeEpNum;
  let foundStart = false;

  for (const s of tmdbSeasonsList) {
    if (s.season_number === startSeasonNum) {
      foundStart = true;
    }
    if (!foundStart) continue;

    const count = s.episode_count || 0;
    if (remaining <= count) {
      return { seasonNumber: s.season_number, episodeNumber: remaining };
    }
    remaining -= count;
  }

  if (tmdbSeasonsList.length > 0) {
    const last = tmdbSeasonsList[tmdbSeasonsList.length - 1];
    return { seasonNumber: last.season_number, episodeNumber: remaining + (last.episode_count || 0) };
  }

  return { seasonNumber: startSeasonNum, episodeNumber: relativeEpNum };
}

function cleanTitleForTmdbSearch(title: string): string {
  if (!title) return "";
  let clean = title
    .replace(/\s*[:\-\–\—]?\s*((\d+(?:st|nd|rd|th)?\s+)?(season|part|cour|arc|chapter|series)|\d+(?:st|nd|rd|th)\s+season|\bthe\s+final\s+season\b|\bfinal\s+season\b|\bthe\s+movie\b|movie\s+\d+|\(movie\)|\(tv\)|\(ova\)|\(special\)).*/i, "")
    .replace(/(?:\s+|:)([2-9])$/, "")
    .trim();
  if (clean.length < 2) return title.trim();
  return clean;
}

function parseSeasonAndOffsetFromTitle(title: string): { tmdbSeason: number | null; episodeOffset: number } {
  if (!title) return { tmdbSeason: null, episodeOffset: 0 };
  const lower = title.toLowerCase();
  const isAttackOnTitan = /attack on titan|shingeki no kyojin/i.test(lower);

  let seasonNum: number | null = null;
  const seasonMatch =
    lower.match(/(?:season|s)\s*(\d+)/i) ||
    lower.match(/(\d+)(?:st|nd|rd|th)\s*season/i);

  if (seasonMatch && seasonMatch[1]) {
    seasonNum = parseInt(seasonMatch[1], 10) || null;
  } else if (isAttackOnTitan && lower.includes("final season")) {
    seasonNum = 4;
  } else {
    const ordinals: Record<string, number> = {
      "first season": 1, "1st season": 1,
      "second season": 2, "2nd season": 2,
      "third season": 3, "3rd season": 3,
      "fourth season": 4, "4th season": 4,
      "fifth season": 5, "5th season": 5,
      "sixth season": 6, "6th season": 6,
      "seventh season": 7, "7th season": 7,
      "eighth season": 8, "8th season": 8,
    };
    for (const [k, v] of Object.entries(ordinals)) {
      if (new RegExp(`\\b${k}\\b`, "i").test(lower)) {
        seasonNum = v;
        break;
      }
    }
    if (seasonNum === null && !/\b(stage|part|cour|vol|volume|ep|episode|chapter|act)\b/i.test(lower)) {
      const endNum = lower.match(/(?:\s+|:)([2-9])$/);
      if (endNum) seasonNum = parseInt(endNum[1], 10);
    }
  }

  const partMatch = lower.match(/(?:part|cour)\s*(\d+)/i);
  let partNum = partMatch && partMatch[1] ? parseInt(partMatch[1], 10) : 1;

  if (!seasonMatch && !(isAttackOnTitan && lower.includes("final season")) && partMatch && partNum > 1) {
    if (seasonNum === null) seasonNum = partNum;
    partNum = 1;
  }

  let episodeOffset = 0;
  if (partNum > 1 && seasonNum != null) {
    if (isAttackOnTitan && seasonNum === 4 && partNum === 2) {
      episodeOffset = 16;
    } else if (isAttackOnTitan && seasonNum === 4 && partNum >= 3) {
      episodeOffset = partNum === 3 ? 28 : 29;
    } else {
      episodeOffset = (partNum - 1) * 12;
    }
  }

  return { tmdbSeason: seasonNum, episodeOffset };
}

function applyAniListScheduleAndStreamingBackup(episodes: any[], meta: any): any[] {
  const schedule: Record<number, number> | null = meta?.anime?.airingSchedule || null;
  const streaming: Array<{ title?: string | null; thumbnail?: string | null; url?: string | null }> | null = meta?.anime?.streamingEpisodes || null;
  if (!schedule && (!streaming || streaming.length === 0)) return episodes;

  return episodes.map((ep: any) => {
    const epNum = ep.episodeNum;
    let releasedDate = ep.releasedDate || null;
    if (!releasedDate && schedule && typeof epNum === "number" && schedule[epNum]) {
      releasedDate = new Date(schedule[epNum] * 1000).toISOString();
    }

    let title = ep.title;
    let thumbnail = ep.thumbnail;
    if (streaming && streaming.length > 0 && typeof epNum === "number") {
      const matchedStream = streaming.find((s) => {
        const m = (s?.title || "").match(/\b(?:episode|ep\.?)\s*(\d+)\b/i);
        return m && parseInt(m[1], 10) === epNum;
      }) || (streaming.length >= epNum ? streaming[epNum - 1] : null);

      if (matchedStream) {
        if ((!title || title === `Episode ${epNum}`) && matchedStream.title) {
          const cleaned = matchedStream.title.replace(/^episode\s*\d+\s*[-:–—]\s*/i, "").trim();
          if (cleaned) title = cleaned;
        }
        if (!thumbnail && matchedStream.thumbnail) {
          thumbnail = matchedStream.thumbnail;
        }
      }
    }

    const hasRealNow = Boolean(
      releasedDate ||
      thumbnail ||
      ep.description ||
      (title && title !== `Episode ${epNum}`)
    );

    return {
      ...ep,
      title,
      thumbnail,
      releasedDate,
      isPlaceholder: hasRealNow ? false : ep.isPlaceholder,
    };
  });
}

function enrichEpisodeReleaseStatus(episodes: any[], meta: any, season?: any): any[] {
  const nowMs = Date.now();
  const currentYear = new Date().getFullYear();

  const isSeasonFinished = season?.status === "FINISHED" || season?.status === "FINISHED_AIRING" || meta?.anime?.status === "FINISHED";
  const nextAiringEpNum = !isSeasonFinished ? (meta?.anime?.nextAiringEpisode?.episode || null) : null;
  const nextAiringAt = !isSeasonFinished ? (meta?.anime?.nextAiringEpisode?.airingAt || null) : null;
  const isNotYetReleased = !isSeasonFinished && (meta?.anime?.status === "NOT_YET_RELEASED" || season?.status === "NOT_YET_RELEASED");

  let seasonIsUpcoming = isNotYetReleased || Boolean(!isSeasonFinished && season?.seasonYear && season.seasonYear > currentYear);

  let encounteredUnreleased = false;
  return episodes.map((ep: any) => {
    let isReleased = ep.isReleased !== false;

    if (isSeasonFinished) {
      isReleased = true;
    } else if (seasonIsUpcoming) {
      isReleased = false;
    } else if (nextAiringEpNum && typeof ep.episodeNum === "number" && ep.episodeNum > nextAiringEpNum) {
      isReleased = false;
    } else if (nextAiringEpNum && typeof ep.episodeNum === "number" && ep.episodeNum === nextAiringEpNum) {
      if (nextAiringAt) {
        if (!isEpisodeAvailable(nextAiringAt, nowMs)) {
          isReleased = false;
        }
      } else {
        isReleased = false;
      }
    } else if (ep.releasedDate) {
      if (!isEpisodeAvailable(ep.releasedDate, nowMs)) {
        isReleased = false;
      }
    }

    if (encounteredUnreleased) {
      isReleased = false;
    }

    if (!isReleased) {
      encounteredUnreleased = true;
    }

    return {
      ...ep,
      isReleased,
    };
  });
}

function isAnimeSeasonFinished(season: any, meta?: any): boolean {
  if (meta?.anime?.status === "FINISHED" || meta?.anime?.status === "FINISHED_AIRING") return true;
  if (season?.status === "FINISHED" || season?.status === "FINISHED_AIRING") return true;
  const status = (meta?.anime?.status || "").toUpperCase();
  const isAiringNow = status === "RELEASING" || status === "AIRING" || status === "NOT_YET_RELEASED";
  if (!isAiringNow && season?.totalEpisodes && season.totalEpisodes > 0 && season.totalEpisodes < 1499) {
    return true;
  }
  return false;
}

function cleanAndCapSeasonEpisodes(episodes: any[], season: any, meta?: any): any[] {
  if (!episodes || episodes.length === 0) return [];

  const isExplicitMovie =
    (season?.seasonLabel || "").toLowerCase().startsWith("movie") ||
    season?.format === "MOVIE" ||
    (meta?.anime?.format === "MOVIE" && (!season?.format || season?.format === "MOVIE") && (season?.totalEpisodes === 1 || !season?.totalEpisodes));

  if (isExplicitMovie && episodes.length > 1) {
    const firstEp = episodes[0];
    return [{
      ...firstEp,
      episodeNum: 1,
      title: (firstEp.title && firstEp.title !== "Episode 1" && !firstEp.title.toLowerCase().startsWith("part ")) ? firstEp.title : (season?.name || meta?.anime?.name || "Complete Movie"),
      description: firstEp.description || meta?.anime?.description || null,
      thumbnail: firstEp.thumbnail || meta?.anime?.poster || null,
    }];
  }

  const isOngoing = ["RELEASING", "AIRING"].includes(
    String(season?.status || meta?.anime?.status || "").toUpperCase()
  );
  const knownEpisodeCount =
    !isOngoing && season?.totalEpisodes && season.totalEpisodes > 1 && season.totalEpisodes !== 1500
      ? season.totalEpisodes
      : null;
  const isSpecial = ["OVA", "Special"].some(t =>
    (season?.seasonLabel || "").startsWith(t) || (season?.name || "").includes(t)
  );
  const isFinished = isAnimeSeasonFinished(season, meta);

  let result = [...episodes];

  if (knownEpisodeCount && knownEpisodeCount > 1) {
    result = result.filter((ep: any) => ep.episodeNum <= knownEpisodeCount);
  } else if (isSpecial && season?.totalEpisodes === 1) {
    result = result.filter((ep: any) => ep.episodeNum <= 1);
  }

  if (isFinished) {
    const realEps = result.filter((ep: any) =>
      !ep.isPlaceholder &&
      (ep.releasedDate ||
        (ep.title && ep.title !== `Episode ${ep.episodeNum}`) ||
        ep.thumbnail ||
        ep.description ||
        ep.malUrl)
    );
    if (realEps.length > 0) {
      const maxRealEpNum = Math.max(...realEps.map((e: any) => e.episodeNum));
      const maxAllowed = (knownEpisodeCount && knownEpisodeCount > 1)
        ? knownEpisodeCount
        : maxRealEpNum;
      result = result.filter((ep: any) => ep.episodeNum <= maxAllowed);
    } else if (knownEpisodeCount && knownEpisodeCount > 1) {
      result = result.filter((ep: any) => ep.episodeNum <= knownEpisodeCount);
    }
  }

  const seenEpNums = new Set<number>();
  const dedupedResult: any[] = [];
  for (const ep of result) {
    if (!seenEpNums.has(ep.episodeNum)) {
      seenEpNums.add(ep.episodeNum);
      dedupedResult.push(ep);
    }
  }

  return dedupedResult;
}

// Clean helper to fetch and enrich episode lists from AniZip (primary) and Kitsu (fallback)
async function getEnrichedEpisodesList(
  seasonId: string,
  seasonName: string,
  totalEpisodes: number,
  idMal?: number | string | null,
  startDateIso?: string | null,
  skipKitsu = false
): Promise<any[]> {
  let seasonEps: any[] = [];
  const cleanSeasonName = seasonName.replace(/\s*\([^)]*\)\s*/g, "").trim() || seasonName;

  // 1. AniZip + AFL in parallel (time-box AFL so a slow scrape never stalls long-anime page loads)
  const [az, fillerLookup] = await Promise.all([
    fetchEpisodesFromAniZip(seasonId, totalEpisodes, idMal, startDateIso).catch(() => null),
    Promise.race([
      fetchFillerLookupFromAnimeFillerList(cleanSeasonName, totalEpisodes).catch(() => null),
      new Promise<null>((r) => setTimeout(() => r(null), 1800)),
    ]),
  ]);

  if (az && az.length > 0) {
    seasonEps = az;
  }

  // 2. Kitsu fallback if AniZip failed (skipped when TMDB is already primary unless TMDB also misses)
  if (seasonEps.length === 0 && !skipKitsu) {
    try {
      let kitsuEps = await fetchEpisodesFromKitsu(seasonId, totalEpisodes).catch(() => null);
      if (!kitsuEps || kitsuEps.length === 0) {
        kitsuEps = await fetchEpisodesFromKitsu(seasonName, totalEpisodes).catch(() => null);
      }
      if (kitsuEps && kitsuEps.length > 0) {
        seasonEps = kitsuEps;
      }
    } catch {}
  }

  // 3. Apply filler data (pure fillers only — mixed intentionally excluded)
  if (fillerLookup && fillerLookup.filler.size > 0 && seasonEps.length > 0) {
    seasonEps = seasonEps.map((ep) => ({
      ...ep,
      isFiller: Boolean(ep.isFiller || fillerLookup.filler.has(ep.episodeNum)),
    }));
  }

  // 4. Placeholders only if both AniZip and Kitsu failed
  if (!seasonEps || seasonEps.length === 0) {
    const isSpecialFormat = ["Movie", "OVA", "Special"].some(t => seasonName?.includes(t));
    const count = isSpecialFormat ? 1 : (totalEpisodes && totalEpisodes > 0 ? totalEpisodes : 12);
    for (let i = 1; i <= count; i++) {
      seasonEps.push({
        episodeId: `${seasonId}-${i}`,
        episodeNum: i,
        title: i === 1 && isSpecialFormat ? seasonName : `Episode ${i}`,
        description: null,
        thumbnail: null,
        malUrl: null,
        isFiller: false,
        releasedDate: null,
        isPlaceholder: true,
        seasonId: seasonId,
        seasonName: seasonName,
      });
    }
  }

  return seasonEps;
}


interface EpisodesCacheEntry {
  data: { episodes: any[]; totalEpisodes: number };
  timestamp: number;
}
const EPISODES_CACHE = new Map<string, EpisodesCacheEntry>();
const EPISODES_CACHE_TTL = 30 * 60 * 1000; // 30 minutes

const animeCacheHeaders = {
  "Cache-Control": "public, max-age=1800, s-maxage=7200, stale-while-revalidate=86400",
  "CDN-Cache-Control": "public, max-age=7200, stale-while-revalidate=86400",
  "Cloudflare-CDN-Cache-Control": "public, max-age=7200, stale-while-revalidate=86400",
} as const;

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
} as const;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get("page") || "1", 10);
  const seasonId = searchParams.get("seasonId") || null;
  const seasonNumParam = parseInt(searchParams.get("seasonNum") || "", 10);
  const epStartParam = parseInt(searchParams.get("epStart") || "", 10);
  const epEndParam = parseInt(searchParams.get("epEnd") || "", 10);
  const autoPaginate = searchParams.get("autoPaginate") === "1";
  const isRangeRequest = !isNaN(epStartParam) && !isNaN(epEndParam) && epStartParam >= 1 && epEndParam >= epStartParam;

  try {
    const override = (await getMediaOverride("anime", seasonId || id).catch(() => null)) ||
      (seasonId ? await getMediaOverride("anime", id).catch(() => null) : null);

    if (override?.isHidden || override?.status === "hidden") {
      return Response.json({ success: true, data: { episodes: [], isHidden: true } }, { headers: { "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate" } });
    }
    if (override?.isUpcoming || override?.status === "upcoming") {
      return Response.json({ success: true, data: { episodes: [], isUpcoming: true, status: "upcoming" } }, { headers: { "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate" } });
    }
    if (override?.isUnavailable || override?.status === "unavailable") {
      return Response.json({ success: true, data: { episodes: [], isUnavailable: true, status: "unavailable" } }, { headers: { "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate" } });
    }

    // Pagination check — episodes are loaded in bulk via AniZip/TMDB
    if (page > 1) {
      return Response.json({ success: true, data: { episodes: [], totalEpisodes: 0 } }, { headers: animeCacheHeaders });
    }

    const targetSeasonId = seasonId || id;
    const cacheKey = `${id}-${targetSeasonId}-${page}-${searchParams.toString()}`;
    const cached = EPISODES_CACHE.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < EPISODES_CACHE_TTL) {
      return Response.json({ success: true, data: cached.data }, { headers: animeCacheHeaders });
    }

    let season: any = null;
    let meta: any = null;
    let seasonNumFromList = 1;

    // ── Fetch a specific season's episodes by its AniList ID ───────────────
    if (targetSeasonId) {
      const tmdbIdParam = searchParams.get("tmdbId");
      const tmdbSeasonParam = searchParams.get("tmdbSeason");
      const episodeOffsetParam = searchParams.get("episodeOffset");
      const seasonNameParam = searchParams.get("seasonName");
      const totalEpisodesParam = searchParams.get("totalEpisodes");
      const clientTotalEpisodes = totalEpisodesParam ? parseInt(totalEpisodesParam, 10) : null;

      let clientTmdbId = tmdbIdParam != null ? parseInt(tmdbIdParam, 10) : null;
      let clientTmdbSeasonNum = tmdbSeasonParam != null ? parseInt(tmdbSeasonParam, 10) : null;
      let clientEpisodeOffset = episodeOffsetParam != null ? parseInt(episodeOffsetParam, 10) : 0;

      const tmdbPattern = String(targetSeasonId).match(/^tmdb-(\d+)(?:-s(\d+))?$/i);
      if (tmdbPattern) {
        if (!clientTmdbId) clientTmdbId = parseInt(tmdbPattern[1], 10);
        if (!clientTmdbSeasonNum && tmdbPattern[2]) clientTmdbSeasonNum = parseInt(tmdbPattern[2], 10);
      }
      if (!clientTmdbSeasonNum && !isNaN(seasonNumParam) && seasonNumParam > 0) {
        clientTmdbSeasonNum = seasonNumParam;
      }

      const allParamsProvided = clientTmdbId != null && !isNaN(clientTmdbId) &&
                                clientTmdbSeasonNum != null && !isNaN(clientTmdbSeasonNum);

      if (allParamsProvided) {
        // Warm TMDB show & season episodes in parallel while getAnimeDetails resolves
        void tmdbFetch(`/tv/${clientTmdbId}`).catch(() => null);
        if (!(isRangeRequest && epStartParam > 1 && clientTmdbSeasonNum === 1 && clientEpisodeOffset === 0)) {
          void fetchTmdbEpisodeData(clientTmdbId!, [clientTmdbSeasonNum!]).catch(() => null);
        }

        const detailsBudgetMs = isRangeRequest && epStartParam > 1 ? 900 : 1500;
        meta = await Promise.race([
          getAnimeDetails(targetSeasonId, 1500, true).catch(() => null),
          new Promise<null>((r) => setTimeout(() => r(null), detailsBudgetMs)),
        ]);
        if (!meta && targetSeasonId !== id && !(isRangeRequest && epStartParam > 1)) {
          meta = await getAnimeDetails(id, 1500, true).catch(() => null);
        }

        const foundInMeta = meta?.seasons?.find((s: any) => String(s.id) === String(targetSeasonId));
        const resolvedTmdbSeason =
          (clientTmdbSeasonNum === 1 && clientEpisodeOffset === 0 && foundInMeta?.tmdbSeasonNumber && foundInMeta.tmdbSeasonNumber > 1)
            ? foundInMeta.tmdbSeasonNumber
            : clientTmdbSeasonNum;
        const resolvedOffset =
          (clientEpisodeOffset === 0 && foundInMeta?.episodeOffset && foundInMeta.episodeOffset > 0)
            ? foundInMeta.episodeOffset
            : clientEpisodeOffset;

        season = {
          id: targetSeasonId,
          name: seasonNameParam || foundInMeta?.name || meta?.anime?.name || "Unknown",
          seasonLabel: foundInMeta?.seasonLabel || "Episodes",
          totalEpisodes: (clientTotalEpisodes && clientTotalEpisodes > 0 && clientTotalEpisodes !== 1500)
            ? clientTotalEpisodes
            : (foundInMeta?.totalEpisodes || meta?.totalEpisodes || 12),
          isCurrent: true,
          status: foundInMeta?.status || meta?.anime?.status || null,
          seasonYear: foundInMeta?.seasonYear || meta?.anime?.seasonYear || null,
          startDate: foundInMeta?.startDate || meta?.anime?.startDate || null,
          idMal: foundInMeta?.idMal ?? (meta?.anime?.idMal ? parseInt(meta.anime.idMal, 10) : null),
          tmdbId: clientTmdbId,
          tmdbSeasonNumber: resolvedTmdbSeason,
          episodeOffset: resolvedOffset,
        };

        if (!isNaN(seasonNumParam) && seasonNumParam > 0) {
          seasonNumFromList = seasonNumParam;
        } else if (meta?.seasons) {
          const idx = meta.seasons.findIndex((s: any) => String(s.id) === String(targetSeasonId));
          seasonNumFromList = idx >= 0 ? idx + 1 : 1;
        }
      } else {
        let directSeasonMeta: any = null;
        if (targetSeasonId && targetSeasonId !== id) {
          directSeasonMeta = await getAnimeDetails(targetSeasonId, 1500, true).catch(() => null);
        }

        meta = directSeasonMeta || await getAnimeDetails(id, 1500, true);
        if (!meta) {
          throw new Error("Anime not found");
        }

        season = meta.seasons?.find((s: any) => String(s.id) === String(targetSeasonId));
        if (!season && directSeasonMeta) {
          const directSeason = directSeasonMeta.seasons?.find((s: any) => String(s.id) === String(targetSeasonId))
            || directSeasonMeta.seasons?.[0];
          if (directSeason) season = directSeason;
        }

        if (!season && meta.seasons && meta.seasons.length > 0) {
          const cleanTarget = String(targetSeasonId).replace(/^(kitsu-|mal-|tmdb-)/, "");
          season = meta.seasons.find((s: any) => String(s.id).replace(/^(kitsu-|mal-|tmdb-)/, "") === cleanTarget)
            || (String(targetSeasonId) === String(id) ? meta.seasons.find((s: any) => s.isCurrent) : null);
        }

        if (!season && directSeasonMeta?.anime) {
          const directAnime = directSeasonMeta.anime;
          season = {
            id: targetSeasonId,
            name: directAnime.name || "Season",
            seasonLabel: (directAnime.format === "MOVIE" || directAnime.type === "MOVIE") ? "Movie 1" : "Episodes",
            totalEpisodes: directAnime.episodes?.sub || directSeasonMeta.totalEpisodes || 12,
            isCurrent: true,
            idMal: directAnime.idMal ? Number(directAnime.idMal) : null,
            tmdbId: directSeasonMeta.tmdbId || null,
            tmdbSeasonNumber: directSeasonMeta.tmdbSeasonMap?.[targetSeasonId] ?? null,
            episodeOffset: 0,
          };
        }

        if (!season) {
          return Response.json({ success: true, data: { episodes: [], totalEpisodes: 0 } }, { headers: noStoreHeaders });
        }

        const idx = meta.seasons ? meta.seasons.findIndex((s: any) => String(s.id) === String(season.id)) : -1;
        seasonNumFromList = idx >= 0 ? idx + 1 : 1;
      }

      let tmdbId = (season as any).tmdbId ?? clientTmdbId;
      let tmdbSeasonNum = season.tmdbSeasonNumber ?? clientTmdbSeasonNum;
      let episodeOffset = (season as any).episodeOffset ?? clientEpisodeOffset ?? 0;
      const effectiveMalId = season.idMal ?? (meta?.anime?.idMal ? Number(meta.anime.idMal) : null);
      const startDateIso =
        formatStartDateIso(season.startDate || meta?.anime?.startDate) ||
        (meta?.anime?.airingSchedule?.[1] ? new Date(meta.anime.airingSchedule[1] * 1000).toISOString().slice(0, 10) : null);

      // 1. Recover from meta.tmdbSeasonMap if missing
      if (tmdbSeasonNum == null || isNaN(tmdbSeasonNum)) {
        if (meta?.tmdbSeasonMap?.[season.id] != null) {
          tmdbSeasonNum = meta.tmdbSeasonMap[season.id];
        } else if (meta?.tmdbSeasonMap?.[targetSeasonId] != null) {
          tmdbSeasonNum = meta.tmdbSeasonMap[targetSeasonId];
        }
      }

      // 2. Curated franchise mapping check FIRST — curated mappings (e.g. Naruto Shippuden = tmdb 31910 S1)
      // are authoritative and must never be overwritten by AniZip defaults or franchise list index!
      // Always check exact AniList/season ID match across ALL curated nodes first so a shared tmdbId
      // on Season 1 (e.g. Demon Slayer 85937, AOT 1429, MHA 65930, JJK 95479) never hijacks Season 2+!
      const curatedNodes = getCuratedAnimeFranchiseNodes(
        Number(season.id) || Number(targetSeasonId) || Number(id),
        season.name || meta?.anime?.name
      );
      const curatedItem =
        curatedNodes?.find((n: any) =>
          String(n.id) === String(season.id) ||
          String(n.anilistId) === String(season.id) ||
          String(n.id) === String(targetSeasonId) ||
          String(n.anilistId) === String(targetSeasonId)
        ) ||
        curatedNodes?.find((n: any) => {
          if (tmdbId == null || n.tmdbId == null || String(n.tmdbId) !== String(tmdbId)) return false;
          if (tmdbSeasonNum != null && !isNaN(tmdbSeasonNum) && n.tmdbSeasonNumber != null) {
            return (
              Number(n.tmdbSeasonNumber) === Number(tmdbSeasonNum) &&
              Number(n.episodeOffset || 0) === Number(episodeOffset || 0)
            );
          }
          const sameTmdbCount = curatedNodes.filter((x: any) => String(x.tmdbId) === String(tmdbId)).length;
          return sameTmdbCount === 1 && (n.tmdbSeasonNumber == null || n.tmdbSeasonNumber === 1);
        });
      if (curatedItem) {
        if (curatedItem.tmdbId) tmdbId = curatedItem.tmdbId;
        if (curatedItem.tmdbSeasonNumber != null) {
          tmdbSeasonNum = curatedItem.tmdbSeasonNumber;
        }
        if (curatedItem.episodeOffset != null) {
          episodeOffset = curatedItem.episodeOffset;
        }
      }

      // 3. Recover TMDB mapping from AniZip (including mal_id fallback) only if not authoritatively set by curated franchise
      if (!curatedItem && (tmdbId == null || tmdbSeasonNum == null || isNaN(tmdbSeasonNum) || (tmdbSeasonNum === 1 && episodeOffset === 0))) {
        try {
          const resolved = await resolveTmdbMappingFromAniZip(season.id || targetSeasonId, effectiveMalId, startDateIso);
          if (resolved) {
            if (tmdbId == null) tmdbId = resolved.tmdbId;
            if (tmdbSeasonNum == null || isNaN(tmdbSeasonNum) || (tmdbSeasonNum === 1 && resolved.tmdbSeason > 1)) {
              tmdbSeasonNum = resolved.tmdbSeason;
            }
            if (episodeOffset === 0 && resolved.episodeOffset > 0) {
              episodeOffset = resolved.episodeOffset;
            }
          }
        } catch {}
      }

      // 4. Title search fallback for TMDB ID using cleanTitleForTmdbSearch
      if (!tmdbId && (season.name || meta?.anime?.name)) {
        try {
          const rawSearch = season.name || meta?.anime?.name || "";
          const cleanSearch = cleanTitleForTmdbSearch(rawSearch);
          let searchedId = await searchTmdbShow(cleanSearch, meta?.anime?.seasonYear || undefined);
          if (!searchedId && cleanSearch !== rawSearch) {
            searchedId = await searchTmdbShow(rawSearch, meta?.anime?.seasonYear || undefined);
          }
          if (searchedId) {
            tmdbId = searchedId;
          }
        } catch {}
      }

      const firstSeasonTmdbId = meta?.seasons?.[0]?.tmdbId ?? null;
      const sharesSameTmdbShow = Boolean(tmdbId && firstSeasonTmdbId && String(tmdbId) === String(firstSeasonTmdbId));
      const isDistinctTmdbShow = Boolean(tmdbId && firstSeasonTmdbId && String(tmdbId) !== String(firstSeasonTmdbId));

      // 5. Season & offset parsing override (from anime title or seasonLabel)
      // NEVER run when curatedItem already authoritatively set the mapping, and NEVER parse
      // a franchise slot label ("Season 2") as a TMDB season number when this entry has its
      // own separate TMDB show (e.g. Naruto Shippuden, Boruto, Dragon Ball Z, Dragon Ball Super)!
      if (!curatedItem && (tmdbSeasonNum == null || isNaN(tmdbSeasonNum) || tmdbSeasonNum === 1)) {
        const parsedName = parseSeasonAndOffsetFromTitle(season.name || meta?.anime?.name || "");
        if (parsedName.tmdbSeason != null && parsedName.tmdbSeason > 1) {
          tmdbSeasonNum = parsedName.tmdbSeason;
          if (episodeOffset === 0) episodeOffset = parsedName.episodeOffset;
        } else if (!isDistinctTmdbShow && season.seasonLabel && !season.seasonLabel.toLowerCase().startsWith("episodes")) {
          const parsedLabel = parseSeasonAndOffsetFromTitle(season.seasonLabel);
          if (parsedLabel.tmdbSeason != null && parsedLabel.tmdbSeason > 1) {
            tmdbSeasonNum = parsedLabel.tmdbSeason;
            if (episodeOffset === 0) episodeOffset = parsedLabel.episodeOffset;
          }
        } else if (parsedName.tmdbSeason != null && tmdbSeasonNum == null) {
          tmdbSeasonNum = parsedName.tmdbSeason;
          if (episodeOffset === 0) episodeOffset = parsedName.episodeOffset;
        }
      }

      // 6. Only infer tmdbSeasonNum from seasonNumFromList if this season shares the SAME tmdbId
      // as the first season (never apply list index 2 to a separate TMDB show like Naruto Shippuden!).
      if ((tmdbSeasonNum == null || isNaN(tmdbSeasonNum)) && seasonNumFromList > 1 && sharesSameTmdbShow) {
        tmdbSeasonNum = seasonNumFromList;
      }

      if (tmdbSeasonNum == null || isNaN(tmdbSeasonNum)) {
        tmdbSeasonNum = 1;
      }

      let resolvedTotalEpisodes: number | null = null;
      let effectiveIsRangeRequest = isRangeRequest;
      let effectiveEpStart = isRangeRequest ? epStartParam : 1;
      let effectiveEpEnd = isRangeRequest ? epEndParam : 0;
      const isTMDBReady = tmdbId != null && !isNaN(tmdbId) && tmdbSeasonNum != null && !isNaN(tmdbSeasonNum);
      let seasonEps: any[] = [];
      let seasonOverview: string | null = null;

      const isMovieOrSpecial = ["Movie", "OVA", "Special"].some(t => season.seasonLabel?.startsWith(t)) ||
        (season.format === "MOVIE") ||
        (meta?.anime?.format === "MOVIE" && (season?.totalEpisodes === 1 || !season?.totalEpisodes) && season.format !== "TV");
      const safeTotalEpisodes = isMovieOrSpecial
        ? 1
        : (season.totalEpisodes && season.totalEpisodes !== 1500 && season.totalEpisodes > 1 ? season.totalEpisodes : 5000);

      if (isTMDBReady && !isMovieOrSpecial) {
        let primarySeasonNum = tmdbSeasonNum || 1;
        const isSingleEntryFromStart = primarySeasonNum === 1 && episodeOffset === 0;
        const skipPrimaryPrefetch = Boolean(
          isRangeRequest && epStartParam > 1 && (curatedItem || !startDateIso || isSingleEntryFromStart)
        );
        const tmdbShowPromise = tmdbFetch(`/tv/${tmdbId}`)
          .catch(() => tmdbFetch(`/tv/${tmdbId}`).catch(() => null));
        const primaryEpisodesPromise = skipPrimaryPrefetch
          ? Promise.resolve(new Map<string, any>())
          : fetchTmdbEpisodeData(tmdbId, [primarySeasonNum]).catch(() => new Map<string, any>());
        const overlayTimeoutMs = isRangeRequest && epStartParam > 1 ? 2600 : 4200;
        const overlayEpsPromise = Promise.race([
          getEnrichedEpisodesList(season.id, season.name, safeTotalEpisodes, effectiveMalId, startDateIso, true),
          new Promise<any[]>((r) => setTimeout(() => r([]), overlayTimeoutMs)),
        ]);

        let [showData, primaryEpisodes, overlayEps] = await Promise.all([
          tmdbShowPromise,
          primaryEpisodesPromise,
          overlayEpsPromise,
        ]);

        let tmdbSeasonsList: TmdbSeasonMin[] = [];
        if ((showData as any)?.seasons) {
          tmdbSeasonsList = (showData as any).seasons
            .filter((s: any) => s.season_number > 0)
            .sort((a: any, b: any) => a.season_number - b.season_number);
        }

        // Smart start-date alignment for multi-season / split-cour / continuous-season anime on TMDB
        // Skip on paginated batch fetches (epStart > 1) when already starting at S1 offset 0.
        const targetStartMs = startDateIso ? Date.parse(startDateIso) : NaN;
        if (!isNaN(targetStartMs) && tmdbSeasonsList.length > 0 && !curatedItem && !skipPrimaryPrefetch) {
          const checkEp1 = primaryEpisodes.get(`${primarySeasonNum}-${episodeOffset + 1}`)
            || primaryEpisodes.get(`${primarySeasonNum}-rel-${episodeOffset + 1}`);
          const checkEp1Ms = checkEp1?.air_date ? Date.parse(checkEp1.air_date) : NaN;
          const isCurrentlyAligned = !isNaN(checkEp1Ms) && Math.abs(checkEp1Ms - targetStartMs) <= 21 * 86400_000;

          if (!isCurrentlyAligned) {
            // 1. Check already-fetched primaryEpisodes for an episode matching startDateIso
            let matchedInFetched: { seasonNum: number; episodeNum: number } | null = null;
            for (const epVal of primaryEpisodes.values()) {
              if (!epVal?.air_date) continue;
              const ms = Date.parse(epVal.air_date);
              if (!isNaN(ms) && Math.abs(ms - targetStartMs) <= 10 * 86400_000) {
                matchedInFetched = { seasonNum: epVal.seasonNum, episodeNum: epVal.episodeNum };
                break;
              }
            }

            if (matchedInFetched) {
              primarySeasonNum = matchedInFetched.seasonNum;
              tmdbSeasonNum = matchedInFetched.seasonNum;
              episodeOffset = Math.max(matchedInFetched.episodeNum - 1, 0);
            } else {
              // 2. Check other candidate seasons on TMDB (exact season air_date match, latest season <= startDate, or continuous Season 1)
              const candidateSeasonNums = new Set<number>();
              for (const s of tmdbSeasonsList) {
                if (!s.air_date) continue;
                const sMs = Date.parse(s.air_date);
                if (!isNaN(sMs) && Math.abs(sMs - targetStartMs) <= 18 * 86400_000 && s.season_number !== primarySeasonNum) {
                  candidateSeasonNums.add(s.season_number);
                }
              }
              const seasonsBefore = tmdbSeasonsList.filter(s => {
                if (!s.air_date) return false;
                const sMs = Date.parse(s.air_date);
                return !isNaN(sMs) && sMs <= targetStartMs + 10 * 86400_000;
              });
              if (seasonsBefore.length > 0) {
                const latestBefore = seasonsBefore[seasonsBefore.length - 1];
                if (latestBefore.season_number !== primarySeasonNum) {
                  candidateSeasonNums.add(latestBefore.season_number);
                }
              }
              if (primarySeasonNum !== 1 && tmdbSeasonsList.some(s => s.season_number === 1)) {
                candidateSeasonNums.add(1);
              }

              const toProbe = Array.from(candidateSeasonNums).slice(0, 3);
              if (toProbe.length > 0) {
                try {
                  const probedEps = await fetchTmdbEpisodeData(tmdbId, toProbe);
                  for (const [k, v] of probedEps.entries()) {
                    primaryEpisodes.set(k, v);
                  }
                  for (const epVal of probedEps.values()) {
                    if (!epVal?.air_date) continue;
                    const ms = Date.parse(epVal.air_date);
                    if (!isNaN(ms) && Math.abs(ms - targetStartMs) <= 10 * 86400_000) {
                      primarySeasonNum = epVal.seasonNum;
                      tmdbSeasonNum = epVal.seasonNum;
                      episodeOffset = Math.max(epVal.episodeNum - 1, 0);
                      break;
                    }
                  }
                } catch {}
              }
            }

            // If after probing, the TMDB season/offset still points to an episode more than 120 days away
            // from this season's start date, TMDB does not have this season's episodes yet — do not pollute
            // with old-season episodes!
            const finalEp1 = primaryEpisodes.get(`${primarySeasonNum}-${episodeOffset + 1}`)
              || primaryEpisodes.get(`${primarySeasonNum}-rel-${episodeOffset + 1}`);
            const finalEp1Ms = finalEp1?.air_date ? Date.parse(finalEp1.air_date) : NaN;
            if (!isNaN(finalEp1Ms) && Math.abs(finalEp1Ms - targetStartMs) > 120 * 86400_000) {
              primaryEpisodes.clear();
            }
          }
        }

        const currentTmdbSeason = tmdbSeasonsList.find((s: any) => s.season_number === primarySeasonNum);
        const seasonEpisodeCount = currentTmdbSeason?.episode_count || 0;
        const isOngoingSeries = ["RELEASING", "AIRING"].includes(
          String(season?.status || meta?.anime?.status || "").toUpperCase()
        );
        const nextAiringReleased =
          meta?.anime?.nextAiringEpisode?.episode && meta.anime.nextAiringEpisode.episode > 1
            ? meta.anime.nextAiringEpisode.episode - 1
            : 0;
        const knownEpisodeCount =
          season.totalEpisodes && season.totalEpisodes !== 1500 && season.totalEpisodes > 1
            ? season.totalEpisodes
            : null;
        const totalTmdbShowEpisodes = tmdbSeasonsList.reduce((sum, s) => sum + (s.episode_count || 0), 0);
        const overlayCount = overlayEps && overlayEps.length > 0 ? Math.max(...overlayEps.map((e: any) => e.episodeNum || 0)) : 0;
        const isMultiSeasonContinuous = primarySeasonNum === 1 && episodeOffset === 0 && (
          isOngoingSeries ||
          (meta?.seasons?.length || 1) <= 1 ||
          Boolean(curatedItem)
        );

        let dynamicTotalEpisodes: number;
        if (isOngoingSeries && isMultiSeasonContinuous) {
          // Ongoing continuous series like One Piece or Detective Conan: never cap at TMDB Season 1
          // or a stale count — always expose the full series episode range across all TMDB seasons / AniZip.
          dynamicTotalEpisodes = Math.max(
            knownEpisodeCount || 0,
            overlayCount,
            totalTmdbShowEpisodes,
            nextAiringReleased,
            seasonEpisodeCount,
            24
          );
        } else if (knownEpisodeCount) {
          // A specific season installment with a known count (e.g. Bleach S1=366, Bleach TYBW Part 1=13, AOT S1=25, Naruto=220, Shippuden=500).
          // Strictly preserve the season boundaries — do not inflate from TMDB multi-cour or sequel seasons!
          const maxOverlayAllowed = (overlayCount > knownEpisodeCount && overlayCount <= knownEpisodeCount + 2) ? overlayCount : knownEpisodeCount;
          dynamicTotalEpisodes = Math.max(knownEpisodeCount, maxOverlayAllowed);
        } else if (overlayCount > 0 || (isMultiSeasonContinuous && totalTmdbShowEpisodes > 0)) {
          dynamicTotalEpisodes = Math.max(
            overlayCount,
            isMultiSeasonContinuous ? totalTmdbShowEpisodes : 0,
            nextAiringReleased
          );
        } else if (seasonEpisodeCount > 0) {
          dynamicTotalEpisodes = seasonEpisodeCount;
        } else {
          dynamicTotalEpisodes = Math.max(totalTmdbShowEpisodes > 0 ? totalTmdbShowEpisodes : 0, 24);
        }

        resolvedTotalEpisodes = dynamicTotalEpisodes;

        // Auto-paginate long anime (>60 eps) when client requested autoPaginate=1 so even direct
        // cold visits to Naruto Shippuden (500 eps) or One Piece (1180+ eps) return the first 50
        // episodes immediately with full TMDB metadata instead of timing out across 20+ seasons.
        if (!effectiveIsRangeRequest && autoPaginate && dynamicTotalEpisodes > 60) {
          effectiveIsRangeRequest = true;
          effectiveEpStart = 1;
          effectiveEpEnd = Math.min(50, dynamicTotalEpisodes);
        }

        const loopStart = effectiveIsRangeRequest ? Math.max(1, effectiveEpStart) : 1;
        const loopEnd = effectiveIsRangeRequest ? Math.min(dynamicTotalEpisodes, effectiveEpEnd) : dynamicTotalEpisodes;

        const tmdbEpisodes = primaryEpisodes;

        // Build O(1) lookup map for overlayEps (avoids O(N^2) .find() on 500-1100 episode shows!)
        const overlayByNum = new Map<number, any>();
        for (const ep of overlayEps || []) {
          if (ep && typeof ep.episodeNum === "number" && !overlayByNum.has(ep.episodeNum)) {
            overlayByNum.set(ep.episodeNum, ep);
          }
        }

        const overlayHasRichCoverage =
          dynamicTotalEpisodes > 60 &&
          overlayByNum.size >= Math.min(Math.floor(dynamicTotalEpisodes * 0.55), 50) &&
          Boolean(overlayByNum.get(1)?.thumbnail || overlayByNum.get(2)?.thumbnail);

        // Fetch ALL TMDB seasons required for [loopStart..loopEnd].
        // For modular paginated range requests (e.g. epStart=1&epEnd=50 or epStart=251&epEnd=300),
        // this fetches every TMDB season overlapping the batch in parallel with a generous timeout
        // so episodes never fall back to generic "Episode N" titles or banner placeholders!
        const neededSeasons = new Set<number>();
        const maxSecondarySeasons = effectiveIsRangeRequest ? 8 : (overlayHasRichCoverage ? 4 : 10);
        for (let i = loopStart; i <= Math.min(loopEnd, 5000); i++) {
          const mapped = mapRelativeToTmdb(episodeOffset + i, primarySeasonNum, tmdbSeasonsList);
          const alreadyLoadedPrimary = !skipPrimaryPrefetch && mapped.seasonNumber === primarySeasonNum && primaryEpisodes.size > 0;
          if (!alreadyLoadedPrimary) {
            neededSeasons.add(mapped.seasonNumber);
            if (neededSeasons.size >= maxSecondarySeasons) break;
          }
        }
        if (neededSeasons.size > 0) {
          try {
            const seasonsToFetch = Array.from(neededSeasons).slice(0, maxSecondarySeasons);
            let extraEpisodes = await Promise.race([
              fetchTmdbEpisodeData(tmdbId, seasonsToFetch),
              new Promise<Map<string, any>>((r) => setTimeout(() => r(new Map()), 6500)),
            ]);
            // One targeted retry if the batch fetch returned empty (e.g. transient edge hiccup)
            if (extraEpisodes.size === 0) {
              extraEpisodes = await Promise.race([
                fetchTmdbEpisodeData(tmdbId, seasonsToFetch),
                new Promise<Map<string, any>>((r) => setTimeout(() => r(new Map()), 4500)),
              ]);
            }
            for (const [k, v] of extraEpisodes.entries()) {
              tmdbEpisodes.set(k, v);
            }
          } catch {}
        }

        if (tmdbEpisodes.size === 0 && (!overlayEps || overlayEps.every((e: any) => !episodeHasRealMetadata(e)))) {
          try {
            let kitsuEps = await fetchEpisodesFromKitsu(season.id, safeTotalEpisodes).catch(() => null);
            if (!kitsuEps || kitsuEps.length === 0) {
              kitsuEps = await fetchEpisodesFromKitsu(season.name, safeTotalEpisodes).catch(() => null);
            }
            if (kitsuEps && kitsuEps.length > 0) {
              overlayEps = kitsuEps;
              overlayByNum.clear();
              for (const ep of overlayEps) {
                if (ep && typeof ep.episodeNum === "number" && !overlayByNum.has(ep.episodeNum)) {
                  overlayByNum.set(ep.episodeNum, ep);
                }
              }
            }
          } catch {}
        }

        if (tmdbEpisodes.size === 0 && overlayEps.length > 0) {
          const filteredOverlay = effectiveIsRangeRequest
            ? overlayEps.filter((ep) => ep.episodeNum >= loopStart && ep.episodeNum <= loopEnd)
            : overlayEps;
          seasonEps = filteredOverlay.map((ep) => {
            const mapped = mapRelativeToTmdb(episodeOffset + ep.episodeNum, primarySeasonNum, tmdbSeasonsList);
            return {
              episodeId: ep.episodeId || `${season.id}-${ep.episodeNum}`,
              episodeNum: ep.episodeNum,
              title: ep.title || `Episode ${ep.episodeNum}`,
              thumbnail: ep.thumbnail || null,
              malUrl: ep.malUrl || null,
              isFiller: ep.isFiller || false,
              releasedDate: ep.releasedDate || null,
              description: ep.description || null,
              seasonNum: seasonNumFromList,
              seasonId: season.id,
              seasonMalId: season.idMal || null,
              tmdbSeasonNumber: mapped.seasonNumber,
              tmdbEpisodeNumber: mapped.episodeNumber,
            };
          });
        } else if (tmdbEpisodes.size > 0) {
          for (let i = loopStart; i <= loopEnd; i++) {
            const matchEp = overlayByNum.get(i);
            const mapped = mapRelativeToTmdb(episodeOffset + i, primarySeasonNum, tmdbSeasonsList);
            const tmdbSeason = mapped.seasonNumber;
            const tmdbEpisode = mapped.episodeNumber;

            const tmdbEp = tmdbEpisodes.get(`${tmdbSeason}-${tmdbEpisode}`)
              || tmdbEpisodes.get(`${tmdbSeason}-rel-${tmdbEpisode}`);

            const isMatchThumbCover = matchEp?.thumbnail && (matchEp.thumbnail.includes("/cover/") || matchEp.thumbnail.includes("/banner/") || /\/bx\d+[-]/.test(matchEp.thumbnail));
            const validMatchThumb = !isMatchThumbCover ? matchEp?.thumbnail : null;
            const nonGenericTmdbTitle = tmdbEp?.title && !/^episode\s+\d+$/i.test(String(tmdbEp.title).trim()) ? tmdbEp.title : null;
            const nonGenericMatchTitle = matchEp?.title && !/^episode\s+\d+$/i.test(String(matchEp.title).trim()) ? matchEp.title : null;

            seasonEps.push({
              episodeId: matchEp?.episodeId || `${season.id}-${i}`,
              episodeNum: i,
              title: nonGenericTmdbTitle || nonGenericMatchTitle || tmdbEp?.title || matchEp?.title || `Episode ${i}`,
              thumbnail: tmdbEp?.thumbnail || validMatchThumb || null,
              malUrl: matchEp?.malUrl || null,
              isFiller: matchEp?.isFiller || false,
              releasedDate: tmdbEp?.air_date || matchEp?.releasedDate || null,
              description: tmdbEp?.description || matchEp?.description || null,
              vote_average: tmdbEp?.vote_average,
              vote_count: tmdbEp?.vote_count,
              runtime: tmdbEp?.runtime,
              seasonNum: seasonNumFromList,
              seasonId: season.id,
              seasonName: season.name,
              seasonMalId: season.idMal || null,
              tmdbSeasonNumber: tmdbSeason,
              tmdbEpisodeNumber: tmdbEpisode,
            });
          }

          if (!effectiveIsRangeRequest && overlayEps && overlayEps.length > 0) {
            const capLimit = knownEpisodeCount && knownEpisodeCount > 1 && !isOngoingSeries ? knownEpisodeCount : (isMovieOrSpecial ? 1 : 5000);
            const maxOverlayNum = Math.min(Math.max(...overlayEps.map(e => e.episodeNum || 0)), capLimit);
            const currentMaxNum = seasonEps.length;
            if (maxOverlayNum > currentMaxNum) {
              for (let i = currentMaxNum + 1; i <= maxOverlayNum; i++) {
                const matchEp = overlayByNum.get(i);
                if (matchEp) {
                  const mapped = mapRelativeToTmdb(episodeOffset + i, primarySeasonNum, tmdbSeasonsList);
                  seasonEps.push({
                    episodeId: matchEp.episodeId || `${season.id}-${i}`,
                    episodeNum: i,
                    title: matchEp.title || `Episode ${i}`,
                    thumbnail: matchEp.thumbnail || null,
                    malUrl: matchEp.malUrl || null,
                    isFiller: matchEp.isFiller || false,
                    releasedDate: matchEp.releasedDate || null,
                    description: matchEp.description || null,
                    seasonNum: seasonNumFromList,
                    seasonId: season.id,
                    seasonName: season.name,
                    seasonMalId: season.idMal || null,
                    tmdbSeasonNumber: mapped.seasonNumber,
                    tmdbEpisodeNumber: mapped.episodeNumber,
                  });
                }
              }
            }
          }
        }

        // Reuse season overview from already-fetched showData when available instead of doing another sequential TMDB call
        const matchedShowSeason = (showData as any)?.seasons?.find((s: any) => s.season_number === primarySeasonNum);
        if (matchedShowSeason?.overview) {
          seasonOverview = matchedShowSeason.overview;
        } else if (tmdbEpisodes.size > 0 && dynamicTotalEpisodes <= 60) {
          try {
            const tmdbSeasonData = await Promise.race([
              tmdbFetch(`/tv/${tmdbId}/season/${primarySeasonNum}`) as Promise<{ overview?: string }>,
              new Promise<null>((r) => setTimeout(() => r(null), 1000)),
            ]);
            if (tmdbSeasonData?.overview) seasonOverview = tmdbSeasonData.overview;
          } catch {}
        }
      } else {
        // No TMDB mapping: use AniZip / Kitsu directly
        let enrichedEps = await getEnrichedEpisodesList(season.id, season.name, safeTotalEpisodes, effectiveMalId, startDateIso);
        const lacksRealEpisodes = !enrichedEps || enrichedEps.length === 0 || enrichedEps.every((e: any) => !episodeHasRealMetadata(e));

        const needsTmdbEnrichment = lacksRealEpisodes || (enrichedEps.length < (safeTotalEpisodes > 2 ? safeTotalEpisodes : 12) && !isMovieOrSpecial);
        if (needsTmdbEnrichment && (season.name || meta?.anime?.name)) {
          try {
            const rawSearch = season.name || meta?.anime?.name || "";
            const cleanSearch = cleanTitleForTmdbSearch(rawSearch);
            let searchedTmdbId = await searchTmdbShow(cleanSearch, meta?.anime?.seasonYear || undefined);
            if (!searchedTmdbId && cleanSearch !== rawSearch) {
              searchedTmdbId = await searchTmdbShow(rawSearch, meta?.anime?.seasonYear || undefined);
            }

            const parsed = parseSeasonAndOffsetFromTitle(season.name || "");
            let targetTmdbSeason = parsed.tmdbSeason || tmdbSeasonNum || null;
            if (!targetTmdbSeason && season.seasonLabel) {
              const parsedLabel = parseSeasonAndOffsetFromTitle(season.seasonLabel);
              targetTmdbSeason = parsedLabel.tmdbSeason || null;
            }
            if (!targetTmdbSeason && seasonNumFromList > 1) {
              targetTmdbSeason = seasonNumFromList;
            }
            targetTmdbSeason = targetTmdbSeason || 1;
            const targetOffset = parsed.episodeOffset || episodeOffset || 0;
            if (searchedTmdbId) {
              const tmdbSeasonData = await tmdbFetch(`/tv/${searchedTmdbId}/season/${targetTmdbSeason}`).catch(() => null) as any;
              if (tmdbSeasonData?.episodes && tmdbSeasonData.episodes.length > 0) {
                const rawEps = tmdbSeasonData.episodes.slice(targetOffset, safeTotalEpisodes < 1499 ? targetOffset + safeTotalEpisodes : undefined);
                if (rawEps.length > 0) {
                  enrichedEps = rawEps.map((ep: any, idx: number) => {
                    const epNum = idx + 1;
                    const existing = enrichedEps.find(e => e.episodeNum === epNum);
                    return {
                      episodeId: existing?.episodeId || `${season.id}-${epNum}`,
                      episodeNum: epNum,
                      title: ep.name || existing?.title || `Episode ${epNum}`,
                      thumbnail: ep.still_path ? `https://image.tmdb.org/t/p/w780${ep.still_path}` : (existing?.thumbnail || null),
                      description: ep.overview || existing?.description || null,
                      releasedDate: ep.air_date || existing?.releasedDate || null,
                      isFiller: existing?.isFiller || false,
                      isReleased: true,
                      seasonNum: seasonNumFromList,
                      seasonId: season.id,
                      seasonName: season.name,
                      seasonMalId: season.idMal || null,
                    };
                  });
                  seasonOverview = tmdbSeasonData.overview || null;
                }
              }
            }
          } catch {}
        }

        seasonEps = enrichedEps.map((ep) => ({
          ...ep,
          episodeId: ep.episodeId || `${season.id}-${ep.episodeNum}`,
          seasonNum: seasonNumFromList,
          seasonId: season.id,
          seasonName: season.name,
          seasonMalId: season.idMal || null,
        }));
      }

      if (seasonEps.length === 0) {
        const isSpecialFormat = ["Movie", "OVA", "Special"].some(t => season.seasonLabel?.startsWith(t));
        const knownCount = season.totalEpisodes && season.totalEpisodes < 1499 ? season.totalEpisodes : 12;
        const count = isSpecialFormat ? 1 : knownCount;
        for (let i = 1; i <= count; i++) {
          seasonEps.push({
            episodeId: `${season.id}-${i}`,
            episodeNum: i,
            title: isSpecialFormat ? season.name : `Episode ${i}`,
            thumbnail: isSpecialFormat ? meta?.anime?.poster || null : null,
            malUrl: null,
            isFiller: false,
            releasedDate: null,
            isPlaceholder: true,
            seasonNum: seasonNumFromList,
            seasonId: season.id,
            seasonName: season.name,
            seasonMalId: season.idMal || null,
          });
        }
      }

      seasonEps.sort((a: any, b: any) => a.episodeNum - b.episodeNum);
      seasonEps = applyAniListScheduleAndStreamingBackup(seasonEps, meta);
      seasonEps = enrichEpisodeReleaseStatus(seasonEps, meta, season);
      seasonEps = cleanAndCapSeasonEpisodes(seasonEps, season, meta);

      const isExplicitMovieFinal =
        (season?.seasonLabel || "").toLowerCase().startsWith("movie") ||
        season?.format === "MOVIE" ||
        (meta?.anime?.format === "MOVIE" && (!season?.format || season?.format === "MOVIE") && (season?.totalEpisodes === 1 || !season?.totalEpisodes));

      const isOngoingFinal = ["RELEASING", "AIRING"].includes(
        String(season?.status || meta?.anime?.status || "").toUpperCase()
      );
      const finalKnownCount = isExplicitMovieFinal
        ? 1
        : (!isOngoingFinal && season?.totalEpisodes && season.totalEpisodes > 1 && season.totalEpisodes !== 1500
            ? season.totalEpisodes
            : null);
      if (isExplicitMovieFinal) {
        seasonEps = seasonEps.slice(0, 1);
      } else if (finalKnownCount && finalKnownCount > 0) {
        seasonEps = seasonEps.filter((ep: any) => ep.episodeNum <= finalKnownCount);
      }

      const fullTotalEpisodes =
        resolvedTotalEpisodes ??
        finalKnownCount ??
        (season?.totalEpisodes && season.totalEpisodes !== 1500 ? season.totalEpisodes : null) ??
        (meta?.totalEpisodes && meta.totalEpisodes !== 1500 ? meta.totalEpisodes : null) ??
        seasonEps.length;

      if (!effectiveIsRangeRequest && !isExplicitMovieFinal && autoPaginate && fullTotalEpisodes > 60 && seasonEps.length > 50) {
        effectiveIsRangeRequest = true;
        effectiveEpStart = 1;
        effectiveEpEnd = Math.min(50, fullTotalEpisodes);
      }

      if (effectiveIsRangeRequest && !isExplicitMovieFinal) {
        seasonEps = seasonEps.filter((ep: any) => ep.episodeNum >= effectiveEpStart && ep.episodeNum <= effectiveEpEnd);
      }

      const resPayload = {
        success: true,
        data: {
          episodes: seasonEps,
          totalEpisodes: Math.max(fullTotalEpisodes, seasonEps.length),
          isPaginated: effectiveIsRangeRequest,
          rangeStart: effectiveIsRangeRequest ? effectiveEpStart : 1,
          rangeEnd: effectiveIsRangeRequest ? Math.min(effectiveEpEnd, Math.max(fullTotalEpisodes, seasonEps.length)) : Math.max(fullTotalEpisodes, seasonEps.length),
          seasonOverview,
        },
      };

      const realMetadataCount = seasonEps.filter(e => episodeHasRealMetadata(e)).length;
      const hasRealMetadata = realMetadataCount > 0;
      const isCompleteMetadata = hasRealMetadata && (seasonEps.length <= 5 || realMetadataCount / seasonEps.length >= 0.8);
      if (isCompleteMetadata) {
        if (EPISODES_CACHE.size > 300) {
          const first = EPISODES_CACHE.keys().next().value;
          if (first !== undefined) EPISODES_CACHE.delete(first);
        }
        EPISODES_CACHE.set(cacheKey, { data: resPayload.data, timestamp: Date.now() });
      }

      return Response.json(resPayload, {
        headers: isCompleteMetadata
          ? animeCacheHeaders
          : { "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate" },
      });
    }

    // ── Fallback: fetch by season index ──────────────────
    if (!isNaN(seasonNumParam) && seasonNumParam > 0) {
      const meta = await getAnimeDetails(id, 100, true);
      if (!meta) throw new Error("Anime not found");
      const seasons = meta.seasons;
      const seasonIdx = seasonNumParam - 1;
      const season = seasons[seasonIdx];
      let seasonEps: any[] = [];

      if (season) {
        const safeTotalEpisodes = Math.max(season.totalEpisodes || 12, 1);
        const tmdbId = (season as any).tmdbId;
        const tmdbSeasonNum = season.tmdbSeasonNumber;
        const episodeOffset = (season as any).episodeOffset || 0;
        const isTMDBReady = tmdbId && tmdbSeasonNum !== undefined && tmdbSeasonNum !== null;

        if (isTMDBReady) {
          let tmdbSeasonsList: TmdbSeasonMin[] = [];
          try {
            const showData = await tmdbFetch(`/tv/${tmdbId}`) as { seasons?: TmdbSeasonMin[] };
            if (showData?.seasons) {
              tmdbSeasonsList = showData.seasons
                .filter(s => s.season_number > 0)
                .sort((a, b) => a.season_number - b.season_number);
            }
          } catch {}

          const overlayEps = await getEnrichedEpisodesList(String(season.id), season.name, safeTotalEpisodes);
          const startSeason = tmdbSeasonNum || 1;
          const neededSeasons = new Set<number>();
          for (let i = 1; i <= safeTotalEpisodes; i++) {
            const mapped = mapRelativeToTmdb(episodeOffset + i, startSeason, tmdbSeasonsList);
            neededSeasons.add(mapped.seasonNumber);
          }

          const seasonNumbers = Array.from(neededSeasons);
          const tmdbEpisodes = seasonNumbers.length > 0
            ? await fetchTmdbEpisodeData(tmdbId, seasonNumbers)
            : new Map<string, any>();

          for (let i = 1; i <= safeTotalEpisodes; i++) {
            const matchEp = overlayEps.find(j => j.episodeNum === i);
            const mapped = mapRelativeToTmdb(episodeOffset + i, startSeason, tmdbSeasonsList);
            const tmdbSeason = mapped.seasonNumber;
            const tmdbEpisode = mapped.episodeNumber;

            const tmdbEp = tmdbEpisodes.get(`${tmdbSeason}-${tmdbEpisode}`)
              || tmdbEpisodes.get(`${tmdbSeason}-rel-${tmdbEpisode}`);

            seasonEps.push({
              episodeId: matchEp?.episodeId || `${season.id}-${i}`,
              episodeNum: i,
              title: tmdbEp?.title || matchEp?.title || `Episode ${i}`,
              thumbnail: tmdbEp?.thumbnail || matchEp?.thumbnail || null,
              malUrl: matchEp?.malUrl || null,
              isFiller: matchEp?.isFiller || false,
              releasedDate: tmdbEp?.air_date || matchEp?.releasedDate || null,
              description: tmdbEp?.description || matchEp?.description || null,
              vote_average: tmdbEp?.vote_average,
              vote_count: tmdbEp?.vote_count,
              runtime: tmdbEp?.runtime,
              seasonNum: seasonNumParam,
              seasonId: String(season.id),
              seasonName: season.name,
              seasonMalId: season.idMal || null,
              tmdbSeasonNumber: tmdbSeason,
              tmdbEpisodeNumber: tmdbEpisode,
            });
          }
        } else {
          const enrichedEps = await getEnrichedEpisodesList(String(season.id), season.name, safeTotalEpisodes);
          seasonEps = enrichedEps.map((ep) => ({
            ...ep,
            episodeId: ep.episodeId || `${season.id}-${ep.episodeNum}`,
            seasonNum: seasonNumParam,
            seasonId: String(season.id),
            seasonName: season.name,
            seasonMalId: season.idMal || null,
          }));
        }
        seasonEps.sort((a: any, b: any) => a.episodeNum - b.episodeNum);
        seasonEps = applyAniListScheduleAndStreamingBackup(seasonEps, meta);
        seasonEps = enrichEpisodeReleaseStatus(seasonEps, meta, season);
        seasonEps = cleanAndCapSeasonEpisodes(seasonEps, season, meta);
      }

      const hasRealSeasonEps = seasonEps.length > 0 && seasonEps.some(episodeHasRealMetadata);
      return Response.json({
        success: true,
        data: { episodes: seasonEps, totalEpisodes: meta.totalEpisodes },
      }, { headers: hasRealSeasonEps ? animeCacheHeaders : noStoreHeaders });
    }

    // ── Default: fetch primary season's episodes (capped subrequests) ──────
    if (!meta) meta = await getAnimeDetails(id, 100, true).catch(() => null);
    if (!meta || !meta.seasons?.length) {
      const epCount = 12;
      const fallbackEps = Array.from({ length: epCount }, (_, i) => ({
        episodeId: `${id}-${i + 1}`,
        episodeNum: i + 1,
        title: `Episode ${i + 1}`,
        description: null,
        thumbnail: null,
        malUrl: null,
        isFiller: false,
        releasedDate: null,
        isPlaceholder: true,
        seasonNum: 1,
        seasonId: String(id),
        seasonName: "Season 1",
        seasonMalId: null,
      }));
      return Response.json({
        success: true,
        data: { episodes: fallbackEps, totalEpisodes: epCount },
      }, { headers: noStoreHeaders });
    }

    let episodes: any[] = [];
    const targetSeason = meta.seasons.find((s: any) => s.isCurrent) || meta.seasons[0];
    const seasonsToProcess = targetSeason ? [targetSeason] : [];

    for (const season of seasonsToProcess) {
      const tmdbId = (season as any).tmdbId;
      const tmdbSeasonNum = season.tmdbSeasonNumber;
      const episodeOffset = (season as any).episodeOffset || 0;
      const isTMDBReady = tmdbId && tmdbSeasonNum !== undefined && tmdbSeasonNum !== null;
      const seasonIdx = meta.seasons.indexOf(season) + 1;
      const safeTotalEpisodes = Math.max(season.totalEpisodes || 12, 1);

      if (isTMDBReady) {
        let tmdbSeasonsList: TmdbSeasonMin[] = [];
        try {
          const showData = await tmdbFetch(`/tv/${tmdbId}`) as { seasons?: TmdbSeasonMin[] };
          if (showData?.seasons) {
            tmdbSeasonsList = showData.seasons
              .filter(s => s.season_number > 0)
              .sort((a, b) => a.season_number - b.season_number);
          }
        } catch {}

        const overlayEps = await getEnrichedEpisodesList(season.id, season.name, safeTotalEpisodes);
        const startSeason = tmdbSeasonNum || 1;
        const neededSeasons = new Set<number>();
        for (let i = 1; i <= safeTotalEpisodes; i++) {
          const mapped = mapRelativeToTmdb(episodeOffset + i, startSeason, tmdbSeasonsList);
          neededSeasons.add(mapped.seasonNumber);
        }

        const seasonNumbers = Array.from(neededSeasons);
        const tmdbEpisodes = seasonNumbers.length > 0
          ? await fetchTmdbEpisodeData(tmdbId, seasonNumbers)
          : new Map<string, any>();

        for (let i = 1; i <= safeTotalEpisodes; i++) {
          const matchEp = overlayEps.find(j => j.episodeNum === i);
          const mapped = mapRelativeToTmdb(episodeOffset + i, startSeason, tmdbSeasonsList);
          const tmdbSeason = mapped.seasonNumber;
          const tmdbEpisode = mapped.episodeNumber;

          const tmdbEp = tmdbEpisodes.get(`${tmdbSeason}-${tmdbEpisode}`)
            || tmdbEpisodes.get(`${tmdbSeason}-rel-${tmdbEpisode}`);
          episodes.push({
            episodeId: matchEp?.episodeId || `${season.id}-${i}`,
            episodeNum: i,
            title: tmdbEp?.title || matchEp?.title || `Episode ${i}`,
            thumbnail: tmdbEp?.thumbnail || matchEp?.thumbnail || null,
            malUrl: matchEp?.malUrl || null,
            isFiller: matchEp?.isFiller || false,
            releasedDate: tmdbEp?.air_date || matchEp?.releasedDate || null,
            description: tmdbEp?.description || matchEp?.description || null,
            vote_average: tmdbEp?.vote_average,
            vote_count: tmdbEp?.vote_count,
            runtime: tmdbEp?.runtime,
            seasonNum: seasonIdx,
            seasonId: season.id,
            seasonName: season.name,
            seasonMalId: season.idMal || null,
            tmdbSeasonNumber: tmdbSeason,
            tmdbEpisodeNumber: tmdbEpisode,
          });
        }
      } else {
        const enrichedEps = await getEnrichedEpisodesList(season.id, season.name, safeTotalEpisodes);
        let seasonEps: any[] = enrichedEps.map((ep) => ({
          ...ep,
          episodeId: ep.episodeId || `${season.id}-${ep.episodeNum}`,
          seasonNum: seasonIdx,
          seasonId: season.id,
          seasonName: season.name,
          seasonMalId: season.idMal || null,
        }));
        episodes.push(...cleanAndCapSeasonEpisodes(seasonEps, season, meta));
      }
    }

    if (episodes.length === 0 && meta?.anime) {
      const isSpecialFormat = ["Movie", "OVA", "Special"].some(t => meta.anime.format?.includes(t));
      const epCount = isSpecialFormat ? 1 : Math.max(meta.anime.totalEpisodes || 12, 1);
      for (let i = 1; i <= epCount; i++) {
        episodes.push({
          episodeId: `${id}-${i}`,
          episodeNum: i,
          title: i === 1 && isSpecialFormat ? meta.anime.name : `Episode ${i}`,
          description: null,
          thumbnail: null,
          malUrl: null,
          isFiller: false,
          releasedDate: null,
          seasonNum: 1,
          seasonId: id,
          seasonName: meta.anime.name,
          seasonMalId: meta.anime.idMal || null,
        });
      }
    }

    episodes = applyAniListScheduleAndStreamingBackup(episodes, meta);
    episodes = enrichEpisodeReleaseStatus(episodes, meta);

    const payloadData = { episodes, totalEpisodes: episodes.length };
    const hasRealEpisodes = episodes.length > 0 && episodes.some(episodeHasRealMetadata);
    if (hasRealEpisodes) {
      if (EPISODES_CACHE.size > 300) {
        const first = EPISODES_CACHE.keys().next().value;
        if (first !== undefined) EPISODES_CACHE.delete(first);
      }
      EPISODES_CACHE.set(cacheKey, { data: payloadData, timestamp: Date.now() });
    }

    return Response.json({
      success: true,
      data: payloadData,
    }, { headers: hasRealEpisodes ? animeCacheHeaders : noStoreHeaders });
  } catch (error) {
    console.error("[Anime Episodes Error]:", error);
    return Response.json(
      { error: "Failed to fetch episodes", success: false },
      { status: 500, headers: noStoreHeaders }
    );
  }
}
