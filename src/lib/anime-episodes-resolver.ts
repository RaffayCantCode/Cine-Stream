/**
 * Canonical Deterministic Anime Episode Resolver.
 *
 * Single 3-step pipeline replacing the legacy 1,450-line 3-branch episodes route:
 *  - Step 1: TMDB Show + Exact Air-Date Alignment (zero TVDB-into-TMDB corruption, zero `* 12` guessing)
 *  - Step 2: Continuous Long-Running Show Total & Windowed Season Resolution (Naruto Shippuden, One Piece, Bleach)
 *  - Step 3: Multi-Source Per-Episode Metadata & Thumbnail Cascade (TMDB -> AniZip -> AniList -> Kitsu + Jikan v4)
 */

import {
  getAnimeDetails,
  getRawAniZipData,
  fetchEpisodesFromKitsu,
  fetchFillerLookupFromAnimeFillerList,
  isKnownAflSlug,
  formatStartDateIso,
  withDeadline,
  DEFAULT_FETCH_USER_AGENT,
  type AnimeDetailsResult,
  type FillerLookup,
} from "./anime-fetch";
import { tmdbFetch, fetchTmdbEpisodeData, searchTmdbShow, getCleanBaseTitle, type TmdbEpisodeData } from "./tmdb";
import { getCuratedAnimeFranchiseNodes } from "./franchises";
import { isEpisodeAvailable } from "./episode-availability";
import { classifyAnimeEntry, parseSeasonAndPartFromTitle } from "./anime-season-classifier";

export interface ResolveAnimeEpisodesInput {
  animeId: string;
  seasonId?: string | null;
  seasonNum?: number | null;
  tmdbId?: number | null;
  tmdbSeason?: number | null;
  episodeOffset?: number | null;
  seasonName?: string | null;
  totalEpisodes?: number | null;
  malId?: number | null;
  startDate?: string | null;
  status?: string | null;
  format?: string | null;
  epStart?: number | null;
  epEnd?: number | null;
  autoPaginate?: boolean;
}

export interface ResolvedEpisodeItem {
  episodeId: string;
  episodeNum: number;
  title: string;
  description: string | null;
  thumbnail: string | null;
  isFiller: boolean;
  isRecap?: boolean;
  malUrl?: string | null;
  runtime?: number | null;
  vote_average?: number | null;
  vote_count?: number | null;
  releasedDate: string | null;
  isReleased: boolean;
  isPlaceholder?: boolean;
  seasonNum: number;
  seasonId: string;
  seasonName: string;
  seasonMalId: number | null;
  tmdbSeasonNumber: number | null;
  tmdbEpisodeNumber: number | null;
}

export interface ResolvedAnimeEpisodesResult {
  episodes: ResolvedEpisodeItem[];
  totalEpisodes: number;
  isPaginated: boolean;
  rangeStart: number;
  rangeEnd: number;
  seasonOverview: string | null;
  resolvedTmdbId: number | null;
  resolvedTmdbSeason: number | null;
  resolvedEpisodeOffset: number;
  isOngoing: boolean;
  isCompleteMetadata: boolean;
}

interface TmdbSeasonSummary {
  season_number: number;
  episode_count: number;
  air_date?: string | null;
  overview?: string | null;
}

interface NormalizedEpSource {
  episodeNum: number;
  title: string | null;
  description: string | null;
  thumbnail: string | null;
  releasedDate: string | null;
  isFiller?: boolean;
  isRecap?: boolean;
  malUrl?: string | null;
  runtime?: number | null;
}

const DAY_MS = 86_400_000;

function isGenericEpisodeTitle(title: string | null | undefined, epNum: number): boolean {
  if (!title) return true;
  const trimmed = title.trim();
  if (!trimmed) return true;
  if (/^(?:episode|ep\.?)\s*\d+$/i.test(trimmed)) return true;
  if (trimmed === String(epNum)) return true;
  return false;
}

function isCoverOrBannerImage(url: string | null | undefined, poster?: string | null, banner?: string | null): boolean {
  if (!url) return true;
  if (poster && url === poster) return true;
  if (banner && url === banner) return true;
  return /\/(cover|banner)\/|\/bx\d+[-]/i.test(url);
}

export function episodeHasRealMetadata(ep: {
  episodeNum: number;
  title?: string | null;
  thumbnail?: string | null;
  description?: string | null;
  releasedDate?: string | null;
  malUrl?: string | null;
  isPlaceholder?: boolean;
}): boolean {
  if (!ep || ep.isPlaceholder) return false;
  if (ep.thumbnail || ep.description || ep.malUrl || ep.releasedDate) return true;
  if (!isGenericEpisodeTitle(ep.title, ep.episodeNum)) return true;
  return false;
}

function normalizeIsoDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const m = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

function parseDateMs(raw?: string | null): number {
  const iso = normalizeIsoDate(raw);
  if (!iso) return NaN;
  return Date.parse(`${iso}T00:00:00Z`);
}

function mapRelativeToTmdb(
  relativeEpNum: number,
  startSeasonNum: number,
  tmdbSeasonsList: TmdbSeasonSummary[]
): { seasonNumber: number; episodeNumber: number } {
  const hasStartSeason = tmdbSeasonsList.some((s) => s.season_number === startSeasonNum);
  if (!hasStartSeason) {
    return { seasonNumber: startSeasonNum, episodeNumber: relativeEpNum };
  }

  let remaining = relativeEpNum;
  let foundStart = false;
  for (const s of tmdbSeasonsList) {
    if (s.season_number === startSeasonNum) foundStart = true;
    if (!foundStart) continue;
    const count = s.episode_count || 0;
    if (count > 0 && remaining <= count) {
      return { seasonNumber: s.season_number, episodeNumber: remaining };
    }
    remaining -= count;
  }

  if (tmdbSeasonsList.length > 0) {
    const last = tmdbSeasonsList[tmdbSeasonsList.length - 1];
    return {
      seasonNumber: last.season_number,
      episodeNumber: Math.max(remaining + (last.episode_count || 0), 1),
    };
  }

  return { seasonNumber: startSeasonNum, episodeNumber: relativeEpNum };
}

function findAniZipStartOffset(az: any, startDateIso?: string | null): number {
  const targetMs = parseDateMs(startDateIso);
  if (isNaN(targetMs) || !az?.episodes) return 0;

  const ep1Date = az.episodes["1"]?.airDate || az.episodes["1"]?.airdate;
  const ep1Ms = parseDateMs(ep1Date);
  if (!isNaN(ep1Ms) && Math.abs(ep1Ms - targetMs) <= 10 * DAY_MS) {
    return 0;
  }

  const keys = Object.keys(az.episodes)
    .map(Number)
    .filter((k) => !isNaN(k) && k > 1)
    .sort((a, b) => a - b);

  for (const k of keys) {
    const epDate = az.episodes[String(k)]?.airDate || az.episodes[String(k)]?.airdate;
    const epMs = parseDateMs(epDate);
    if (!isNaN(epMs) && Math.abs(epMs - targetMs) <= 10 * DAY_MS) {
      return k - 1;
    }
  }
  return 0;
}

function extractAniZipEpisodeMap(
  az: any,
  startDateIso: string | null,
  poster?: string | null,
  banner?: string | null
): { map: Map<number, NormalizedEpSource>; maxEp: number; offset: number } {
  const map = new Map<number, NormalizedEpSource>();
  if (!az?.episodes) return { map, maxEp: 0, offset: 0 };

  const offset = findAniZipStartOffset(az, startDateIso);
  let maxEp = 0;

  for (const key of Object.keys(az.episodes)) {
    const rawNum = parseInt(key, 10);
    if (isNaN(rawNum)) continue;
    const num = rawNum - offset;
    if (num < 1) continue;
    const ep = az.episodes[key];
    const titleCandidate = ep?.title?.en || ep?.title?.["x-jat"] || ep?.title?.ja || null;
    const rawImage = typeof ep?.image === "string" ? ep.image : null;
    const safeThumb = rawImage && !isCoverOrBannerImage(rawImage, poster, banner) ? rawImage : null;

    map.set(num, {
      episodeNum: num,
      title: titleCandidate && !isGenericEpisodeTitle(titleCandidate, num) ? String(titleCandidate).trim() : null,
      description: ep?.overview || ep?.summary || null,
      thumbnail: safeThumb,
      releasedDate: ep?.airDate || ep?.airdate || null,
      malUrl: ep?.malId ? `https://myanimelist.net/anime/${ep.malId}/episode/${rawNum}` : null,
      runtime: typeof ep?.duration === "number" ? Math.round(ep.duration / 60) : null,
    });
    if (num > maxEp) maxEp = num;
  }

  return { map, maxEp, offset };
}

/**
 * Strictly parse episode numbers from AniList `streamingEpisodes` titles via regex.
 * NEVER falls back to positional `streaming[epNum - 1]` (Crunchyroll feeds often omit recaps or reverse order).
 */
function buildStrictAniListStreamingMap(
  streaming: Array<{ title?: string | null; thumbnail?: string | null; url?: string | null }> | null | undefined,
  poster?: string | null,
  banner?: string | null
): Map<number, { title: string | null; thumbnail: string | null }> {
  const map = new Map<number, { title: string | null; thumbnail: string | null }>();
  if (!Array.isArray(streaming) || streaming.length === 0) return map;

  for (const item of streaming) {
    if (!item?.title) continue;
    const rawTitle = String(item.title).trim();
    const epMatch =
      rawTitle.match(/\b(?:episode|ep\.?)\s*(\d+)\b/i) ||
      rawTitle.match(/^(\d+)\s*[-:–—]\s+/);
    if (!epMatch) continue;

    const epNum = parseInt(epMatch[1], 10);
    if (isNaN(epNum) || epNum < 1 || map.has(epNum)) continue;

    const cleanedTitle = rawTitle
      .replace(/^(?:episode|ep\.?)\s*\d+\s*[-:–—.]?\s*/i, "")
      .replace(/^\d+\s*[-:–—]\s*/, "")
      .trim();
    const safeThumb =
      item.thumbnail && !isCoverOrBannerImage(item.thumbnail, poster, banner)
        ? item.thumbnail
        : null;

    map.set(epNum, {
      title: cleanedTitle && !isGenericEpisodeTitle(cleanedTitle, epNum) ? cleanedTitle : null,
      thumbnail: safeThumb,
    });
  }

  return map;
}

/**
 * Fetch TMDB seasons in batched parallel chunks (up to 25 seasons for WatchAnimeClient).
 * `tmdbFetch` is backed by Cloudflare `caches.default`, so warm chunks return in <1ms.
 */
async function fetchTmdbSeasonsBatched(
  tmdbId: number,
  seasonNumbers: number[],
  maxSeasons: number,
  chunkSize = 6
): Promise<Map<string, TmdbEpisodeData>> {
  const unique = Array.from(new Set(seasonNumbers.filter((n) => n > 0)))
    .sort((a, b) => a - b)
    .slice(0, maxSeasons);
  const combined = new Map<string, TmdbEpisodeData>();
  if (unique.length === 0) return combined;

  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const chunkMap = await withDeadline(
      fetchTmdbEpisodeData(tmdbId, chunk),
      2500,
      new Map<string, TmdbEpisodeData>()
    );
    for (const [k, v] of chunkMap.entries()) {
      combined.set(k, v);
    }
  }
  return combined;
}

/**
 * Targeted Jikan v4 episode enrichment (`https://api.jikan.moe/v4/anime/{malId}/episodes?page=N`),
 * cached in Cloudflare `caches.default` and strictly capped at 1.8s.
 */
async function fetchJikanEpisodesPage(
  malId: number,
  page: number,
  budgetMs = 1800
): Promise<Map<number, NormalizedEpSource>> {
  const result = new Map<number, NormalizedEpSource>();
  if (!malId || malId <= 0 || page < 1) return result;

  const url = `https://api.jikan.moe/v4/anime/${malId}/episodes?page=${page}`;
  try {
    const edgeCaches = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    const edgeCache = edgeCaches?.default ?? null;
    const cacheKey = edgeCache ? new Request(url, { method: "GET" }) : null;

    let json: any = null;
    if (edgeCache && cacheKey) {
      try {
        const hit = await edgeCache.match(cacheKey);
        if (hit) json = await hit.json();
      } catch {}
    }

    if (!json) {
      const res = await fetch(url, {
        headers: { "User-Agent": DEFAULT_FETCH_USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(budgetMs),
        next: { revalidate: 86400 } as any,
      });
      if (!res.ok) return result;
      json = await res.json();
      if (json?.data && edgeCache && cacheKey) {
        try {
          await edgeCache.put(
            cacheKey,
            new Response(JSON.stringify(json), {
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "public, max-age=43200",
              },
            })
          );
        } catch {}
      }
    }

    for (const ep of json?.data || []) {
      const epNum = Number(ep?.mal_id);
      if (!epNum || isNaN(epNum)) continue;
      const title = ep?.title || ep?.title_romanji || null;
      result.set(epNum, {
        episodeNum: epNum,
        title: title && !isGenericEpisodeTitle(title, epNum) ? String(title).trim() : null,
        description: null,
        thumbnail: null,
        releasedDate: ep?.aired ? String(ep.aired).slice(0, 10) : null,
        isFiller: Boolean(ep?.filler),
        isRecap: Boolean(ep?.recap),
        malUrl: ep?.url || `https://myanimelist.net/anime/${malId}/episode/${epNum}`,
      });
    }
  } catch {}
  return result;
}

function enrichReleaseStatus(
  episodes: ResolvedEpisodeItem[],
  opts: {
    status: string | null;
    seasonYear: number | null;
    nextAiringEpisode: { episode: number; airingAt: number } | null;
  }
): ResolvedEpisodeItem[] {
  const nowMs = Date.now();
  const currentYear = new Date().getFullYear();
  const upperStatus = String(opts.status || "").toUpperCase();
  const isFinished = upperStatus === "FINISHED" || upperStatus === "FINISHED_AIRING";
  const isNotYetReleased = !isFinished && (upperStatus === "NOT_YET_RELEASED" || upperStatus === "NOT_YET_AIRED");
  const seasonIsUpcoming =
    isNotYetReleased || Boolean(!isFinished && opts.seasonYear && opts.seasonYear > currentYear);
  const nextEpNum = !isFinished ? opts.nextAiringEpisode?.episode ?? null : null;
  const nextAiringAt = !isFinished ? opts.nextAiringEpisode?.airingAt ?? null : null;

  let encounteredUnreleased = false;
  return episodes.map((ep) => {
    let isReleased = ep.isReleased !== false;

    if (isFinished) {
      isReleased = true;
    } else if (seasonIsUpcoming) {
      isReleased = false;
    } else if (nextEpNum && ep.episodeNum > nextEpNum) {
      isReleased = false;
    } else if (nextEpNum && ep.episodeNum === nextEpNum) {
      isReleased = nextAiringAt ? isEpisodeAvailable(nextAiringAt, nowMs) : false;
    } else if (ep.releasedDate) {
      isReleased = isEpisodeAvailable(ep.releasedDate, nowMs);
    }

    if (encounteredUnreleased) isReleased = false;
    if (!isReleased) encounteredUnreleased = true;

    return { ...ep, isReleased };
  });
}

export async function resolveAnimeEpisodes(
  input: ResolveAnimeEpisodesInput
): Promise<ResolvedAnimeEpisodesResult> {
  const animeId = String(input.animeId || "").trim();
  const targetSeasonId = String(input.seasonId || animeId).trim();

  const isExplicitRange =
    typeof input.epStart === "number" &&
    typeof input.epEnd === "number" &&
    !isNaN(input.epStart) &&
    !isNaN(input.epEnd) &&
    input.epStart >= 1 &&
    input.epEnd >= input.epStart;

  // Parse tmdb-12345-s2 pattern if present
  let hintTmdbId = input.tmdbId && !isNaN(input.tmdbId) ? input.tmdbId : null;
  let hintTmdbSeason = input.tmdbSeason && !isNaN(input.tmdbSeason) ? input.tmdbSeason : null;
  const hintOffset = input.episodeOffset && !isNaN(input.episodeOffset) && input.episodeOffset > 0 ? input.episodeOffset : 0;

  const tmdbPattern = targetSeasonId.match(/^tmdb-(\d+)(?:-s(\d+))?$/i);
  if (tmdbPattern) {
    if (!hintTmdbId) hintTmdbId = parseInt(tmdbPattern[1], 10);
    if (!hintTmdbSeason && tmdbPattern[2]) hintTmdbSeason = parseInt(tmdbPattern[2], 10);
  }

  // Step 0: Instant synchronous curated lookup FIRST (0ms in-memory)
  const numericTargetId = /^\d+$/.test(targetSeasonId) ? parseInt(targetSeasonId, 10) : 0;
  const numericAnimeId = /^\d+$/.test(animeId) ? parseInt(animeId, 10) : 0;

  const earlyCuratedNodes = getCuratedAnimeFranchiseNodes(
    numericTargetId || numericAnimeId,
    input.seasonName || ""
  );
  const earlyCuratedItem =
    earlyCuratedNodes?.find(
      (n: any) =>
        String(n.id) === targetSeasonId ||
        String(n.anilistId) === targetSeasonId
    ) || null;

  const earlyKnownTmdbId: number | null =
    (earlyCuratedItem?.tmdbId ? Number(earlyCuratedItem.tmdbId) : null) ?? hintTmdbId;

  // Whenever the caller already supplied `seasonName` (browser-first AniList or /meta) OR we have
  // a curated match, SKIP the slow `getAnimeDetails()` call completely! It would otherwise hit
  // Cloudflare-throttled AniList -> Kitsu and burn 1.8–3.2s doing work we already have.
  const canSkipServerDetails = Boolean(
    (input.seasonName && input.seasonName.trim().length > 0) ||
      earlyCuratedItem ||
      (isExplicitRange && (input.epStart || 1) > 1 && earlyKnownTmdbId)
  );

  // Start AniZip + (known TMDB /tv/{id}) + (only if needed: getAnimeDetails) ALL IN PARALLEL!
  const azParam = targetSeasonId.startsWith("kitsu-")
    ? `kitsu_id=${targetSeasonId.replace("kitsu-", "")}`
    : targetSeasonId.startsWith("mal-")
    ? `mal_id=${targetSeasonId.replace("mal-", "")}`
    : targetSeasonId.startsWith("tmdb-") && earlyKnownTmdbId
    ? `themoviedb_id=${earlyKnownTmdbId}`
    : numericTargetId > 0
    ? `anilist_id=${numericTargetId}`
    : input.malId
    ? `mal_id=${input.malId}`
    : null;

  const [rawMetaPrimary, azPrimary, earlyTmdbShowData] = await Promise.all([
    canSkipServerDetails
      ? Promise.resolve<AnimeDetailsResult | null>(null)
      : withDeadline(getAnimeDetails(targetSeasonId, 100, true), 1200, null),
    azParam ? withDeadline(getRawAniZipData(azParam), 1200, null) : Promise.resolve(null),
    earlyKnownTmdbId
      ? (withDeadline(tmdbFetch(`/tv/${earlyKnownTmdbId}`), 1500, null) as Promise<{
          seasons?: TmdbSeasonSummary[];
        } | null>)
      : Promise.resolve<{ seasons?: TmdbSeasonSummary[] } | null>(null),
  ]);

  const meta: AnimeDetailsResult | null = rawMetaPrimary;

  const seasonFromMeta =
    meta?.seasons?.find((s) => String(s.id) === targetSeasonId) ||
    meta?.seasons?.find((s) => String(s.id).replace(/^(kitsu-|mal-|tmdb-)/, "") === targetSeasonId.replace(/^(kitsu-|mal-|tmdb-)/, "")) ||
    (targetSeasonId === animeId ? meta?.seasons?.find((s) => s.isCurrent) || meta?.seasons?.[0] : null) ||
    (input.seasonNum && input.seasonNum > 0 ? meta?.seasons?.[input.seasonNum - 1] : null) ||
    null;

  const seasonNumFromList =
    input.seasonNum && input.seasonNum > 0
      ? input.seasonNum
      : seasonFromMeta && meta?.seasons
      ? Math.max(meta.seasons.findIndex((s) => String(s.id) === String(seasonFromMeta.id)) + 1, 1)
      : 1;

  const azFallbackTitle =
    azPrimary?.titles?.en ||
    azPrimary?.titles?.["en-us"] ||
    azPrimary?.titles?.en_us ||
    azPrimary?.titles?.["x-jat"] ||
    azPrimary?.titles?.rj ||
    null;

  const effectiveName =
    input.seasonName ||
    earlyCuratedItem?.title ||
    seasonFromMeta?.name ||
    meta?.anime?.name ||
    azFallbackTitle ||
    `Anime ${targetSeasonId}`;
  const effectiveStatus = input.status || seasonFromMeta?.status || meta?.anime?.status || null;
  const effectiveFormat = input.format || earlyCuratedItem?.format || seasonFromMeta?.format || meta?.anime?.format || null;
  const effectiveYear =
    seasonFromMeta?.seasonYear ??
    meta?.anime?.seasonYear ??
    (input.startDate ? parseInt(input.startDate.slice(0, 4), 10) || null : null);
  const effectivePoster = seasonFromMeta?.coverImage || meta?.anime?.poster || null;
  const effectiveBanner = seasonFromMeta?.bannerImage || meta?.anime?.bannerImage || null;

  let effectiveMalId: number | null =
    input.malId ||
    seasonFromMeta?.idMal ||
    (meta?.anime?.idMal ? parseInt(String(meta.anime.idMal), 10) || null : null) ||
    (azPrimary?.mappings?.mal_id ? parseInt(String(azPrimary.mappings.mal_id), 10) || null : null);

  let aniZip = azPrimary;
  if (
    !earlyKnownTmdbId &&
    (!aniZip?.mappings?.themoviedb_id && (!aniZip?.episodes || Object.keys(aniZip.episodes).length === 0)) &&
    effectiveMalId &&
    azParam !== `mal_id=${effectiveMalId}`
  ) {
    const malAz = await withDeadline(getRawAniZipData(`mal_id=${effectiveMalId}`), 900, null);
    if (malAz && (malAz.mappings?.themoviedb_id || (malAz.episodes && Object.keys(malAz.episodes).length > 0))) {
      aniZip = malAz;
    }
  }
  if (!effectiveMalId && aniZip?.mappings?.mal_id) {
    const parsedMal = parseInt(String(aniZip.mappings.mal_id), 10);
    if (!isNaN(parsedMal)) effectiveMalId = parsedMal;
  }

  const effectiveStartDateIso =
    normalizeIsoDate(input.startDate) ||
    formatStartDateIso(seasonFromMeta?.startDate || meta?.anime?.startDate) ||
    (meta?.anime?.airingSchedule?.[1]
      ? new Date(meta.anime.airingSchedule[1] * 1000).toISOString().slice(0, 10)
      : null);

  // Curated franchise lookup (reuse early match or re-check with resolved effectiveName)
  const curatedNodes =
    earlyCuratedNodes ||
    getCuratedAnimeFranchiseNodes(numericTargetId || numericAnimeId, effectiveName);
  const curatedItem =
    earlyCuratedItem ||
    curatedNodes?.find(
      (n: any) =>
        String(n.id) === targetSeasonId ||
        String(n.anilistId) === targetSeasonId
    ) ||
    null;

  const cleanInputTotal =
    input.totalEpisodes && input.totalEpisodes > 0 && input.totalEpisodes !== 1500
      ? input.totalEpisodes
      : null;
  const cleanMetaSeasonTotal =
    seasonFromMeta?.totalEpisodes && seasonFromMeta.totalEpisodes > 0 && seasonFromMeta.totalEpisodes !== 1500
      ? seasonFromMeta.totalEpisodes
      : null;
  const cleanMetaAnimeTotal =
    meta?.anime?.episodes?.sub && meta.anime.episodes.sub > 0 && meta.anime.episodes.sub !== 1500
      ? meta.anime.episodes.sub
      : null;
  const cleanCuratedTotal =
    curatedItem?.episodes && curatedItem.episodes > 0 ? curatedItem.episodes : null;

  const knownEpisodes =
    cleanInputTotal ?? cleanCuratedTotal ?? cleanMetaSeasonTotal ?? cleanMetaAnimeTotal ?? null;

  const entryKind = classifyAnimeEntry({
    title: effectiveName,
    format: effectiveFormat,
    seasonLabel: seasonFromMeta?.seasonLabel ?? curatedItem?.seasonLabel ?? null,
    episodes: knownEpisodes,
    curated: Boolean(curatedItem),
    tmdbSeasonNumber: curatedItem?.tmdbSeasonNumber ?? seasonFromMeta?.tmdbSeasonNumber ?? null,
  });
  const isMovie = entryKind === "movie";
  const isSpecialOrOva = entryKind === "ova" || entryKind === "special";
  const isOngoing = ["RELEASING", "AIRING"].includes(String(effectiveStatus || "").toUpperCase());
  const isUnreleased = ["NOT_YET_RELEASED", "NOT_YET_AIRED"].includes(
    String(effectiveStatus || "").toUpperCase()
  );

  // ── STEP 1: TMDB Show + Exact Air-Date Alignment ───────────────────────────
  let resolvedTmdbId: number | null = null;
  let resolvedTmdbSeason: number | null = null;
  let resolvedEpisodeOffset = 0;
  let tmdbSeasonsList: TmdbSeasonSummary[] = [];
  let tmdbAligned = false;
  let seasonOverview: string | null = null;
  const preloadedTmdbEpisodes = new Map<string, TmdbEpisodeData>();

  if (!isMovie && !isSpecialOrOva) {
    // Priority: (a) curated -> (b) hint/meta -> (c) AniZip themoviedb_id -> (d) TMDB search
    if (curatedItem?.tmdbId) {
      resolvedTmdbId = Number(curatedItem.tmdbId);
      resolvedTmdbSeason = curatedItem.tmdbSeasonNumber ?? 1;
      resolvedEpisodeOffset = curatedItem.episodeOffset ?? 0;
    } else {
      resolvedTmdbId =
        hintTmdbId ??
        seasonFromMeta?.tmdbId ??
        meta?.tmdbId ??
        (aniZip?.mappings?.themoviedb_id
          ? parseInt(String(aniZip.mappings.themoviedb_id), 10) || null
          : null);

      if (!resolvedTmdbId && effectiveName) {
        const cleanSearch = getCleanBaseTitle(effectiveName);
        resolvedTmdbId = await withDeadline(
          (async () => {
            let found = await searchTmdbShow(cleanSearch, effectiveYear || undefined);
            if (!found && cleanSearch !== effectiveName) {
              found = await searchTmdbShow(effectiveName, effectiveYear || undefined);
            }
            return found;
          })(),
          900,
          null
        );
      }
    }

    if (resolvedTmdbId) {
      const showData =
        resolvedTmdbId === earlyKnownTmdbId && earlyTmdbShowData
          ? earlyTmdbShowData
          : ((await withDeadline(
              tmdbFetch(`/tv/${resolvedTmdbId}`),
              1500,
              null
            )) as { seasons?: TmdbSeasonSummary[] } | null);

      if (showData?.seasons && Array.isArray(showData.seasons)) {
        tmdbSeasonsList = showData.seasons
          .filter((s) => s && typeof s.season_number === "number" && s.season_number > 0)
          .sort((a, b) => a.season_number - b.season_number);
      }

      if (curatedItem?.tmdbId) {
        // Authoritative curated mapping
        resolvedTmdbSeason = curatedItem.tmdbSeasonNumber ?? 1;
        resolvedEpisodeOffset = curatedItem.episodeOffset ?? 0;
        tmdbAligned = tmdbSeasonsList.length > 0;
      } else if (tmdbSeasonsList.length > 0) {
        const targetStartMs = parseDateMs(effectiveStartDateIso);

        if (!isNaN(targetStartMs)) {
          // 1a. Exact TMDB season air_date match (±21 days)
          let exactSeasonMatch: TmdbSeasonSummary | null = null;
          let bestSeasonDiff = Infinity;
          for (const s of tmdbSeasonsList) {
            const sMs = parseDateMs(s.air_date);
            if (isNaN(sMs)) continue;
            const diff = Math.abs(sMs - targetStartMs);
            if (diff <= 21 * DAY_MS && diff < bestSeasonDiff) {
              bestSeasonDiff = diff;
              exactSeasonMatch = s;
            }
          }

          if (exactSeasonMatch) {
            resolvedTmdbSeason = exactSeasonMatch.season_number;
            resolvedEpisodeOffset = 0;
            tmdbAligned = true;
          } else {
            // 1b. Split-cour / mid-season alignment: fetch the latest TMDB season with air_date <= startDate + 10d
            // and match startDate against episodes[].air_date (±10 days) for EXACT episodeOffset (ZERO `* 12` guessing!)
            const candidateSeasons = new Set<number>();

            const seasonsBefore = tmdbSeasonsList.filter((s) => {
              const sMs = parseDateMs(s.air_date);
              return !isNaN(sMs) && sMs <= targetStartMs + 10 * DAY_MS;
            });
            if (seasonsBefore.length > 0) {
              candidateSeasons.add(seasonsBefore[seasonsBefore.length - 1].season_number);
            }

            const parsedTitle = parseSeasonAndPartFromTitle(effectiveName);
            if (
              parsedTitle.seasonNumber &&
              tmdbSeasonsList.some((s) => s.season_number === parsedTitle.seasonNumber)
            ) {
              candidateSeasons.add(parsedTitle.seasonNumber);
            }
            if (
              hintTmdbSeason &&
              tmdbSeasonsList.some((s) => s.season_number === hintTmdbSeason)
            ) {
              candidateSeasons.add(hintTmdbSeason);
            }
            if (candidateSeasons.size === 0 && tmdbSeasonsList.some((s) => s.season_number === 1)) {
              candidateSeasons.add(1);
            }

            const toProbe = Array.from(candidateSeasons).slice(0, 2);
            const probed = await fetchTmdbSeasonsBatched(resolvedTmdbId, toProbe, 2, 2);
            for (const [k, v] of probed.entries()) {
              preloadedTmdbEpisodes.set(k, v);
            }

            let bestEpMatch: { seasonNum: number; episodeNum: number; diff: number } | null = null;
            for (const epVal of probed.values()) {
              const epMs = parseDateMs(epVal.air_date);
              if (isNaN(epMs)) continue;
              const diff = Math.abs(epMs - targetStartMs);
              if (diff <= 10 * DAY_MS && (!bestEpMatch || diff < bestEpMatch.diff)) {
                bestEpMatch = {
                  seasonNum: epVal.seasonNum,
                  episodeNum: epVal.episodeNum,
                  diff,
                };
              }
            }

            if (bestEpMatch) {
              resolvedTmdbSeason = bestEpMatch.seasonNum;
              resolvedEpisodeOffset = Math.max(bestEpMatch.episodeNum - 1, 0);
              tmdbAligned = true;
            } else {
              // Secondary check: if a candidate season's first episode is within 120 days (delayed/shifted broadcast)
              const fallbackSeason =
                hintTmdbSeason && tmdbSeasonsList.some((s) => s.season_number === hintTmdbSeason)
                  ? hintTmdbSeason
                  : parsedTitle.seasonNumber &&
                    tmdbSeasonsList.some((s) => s.season_number === parsedTitle.seasonNumber)
                  ? parsedTitle.seasonNumber
                  : seasonsBefore.length > 0
                  ? seasonsBefore[seasonsBefore.length - 1].season_number
                  : tmdbSeasonsList[0].season_number;

              const ep1 =
                probed.get(`${fallbackSeason}-${hintOffset + 1}`) ||
                probed.get(`${fallbackSeason}-rel-${hintOffset + 1}`);
              const ep1Ms = parseDateMs(ep1?.air_date);
              if (isNaN(ep1Ms) || Math.abs(ep1Ms - targetStartMs) <= 120 * DAY_MS) {
                resolvedTmdbSeason = fallbackSeason;
                resolvedEpisodeOffset = hintOffset;
                tmdbAligned = true;
              } else {
                // TMDB does not yet have this season's episodes (or wrong TMDB match) — do not pollute!
                resolvedTmdbSeason = fallbackSeason;
                resolvedEpisodeOffset = hintOffset;
                tmdbAligned = false;
              }
            }
          }
        } else {
          // No startDate available: validate hint / title season against `tmdbSeasonsList` (NEVER blindly trust TVDB seasonNumber!)
          const parsedTitle = parseSeasonAndPartFromTitle(effectiveName);
          const validSeasonNums = new Set(tmdbSeasonsList.map((s) => s.season_number));
          if (hintTmdbSeason && validSeasonNums.has(hintTmdbSeason)) {
            resolvedTmdbSeason = hintTmdbSeason;
            resolvedEpisodeOffset = hintOffset;
          } else if (parsedTitle.seasonNumber && validSeasonNums.has(parsedTitle.seasonNumber)) {
            resolvedTmdbSeason = parsedTitle.seasonNumber;
            resolvedEpisodeOffset = hintOffset;
          } else if (
            seasonFromMeta?.tmdbSeasonNumber &&
            validSeasonNums.has(seasonFromMeta.tmdbSeasonNumber)
          ) {
            resolvedTmdbSeason = seasonFromMeta.tmdbSeasonNumber;
            resolvedEpisodeOffset = seasonFromMeta.episodeOffset || hintOffset;
          } else {
            resolvedTmdbSeason = tmdbSeasonsList[0].season_number;
            resolvedEpisodeOffset = hintOffset;
          }
          tmdbAligned = true;
        }
      } else {
        // TMDB `/tv/{id}` failed or returned no seasons
        resolvedTmdbSeason = hintTmdbSeason ?? seasonFromMeta?.tmdbSeasonNumber ?? 1;
        resolvedEpisodeOffset = hintOffset || seasonFromMeta?.episodeOffset || 0;
        tmdbAligned = false;
      }
    }
  }

  // ── STEP 2: Total Episodes & Windowing for Continuous Long-Running Shows ───
  const { map: aniZipMap, maxEp: aniZipCount } = extractAniZipEpisodeMap(
    aniZip,
    effectiveStartDateIso,
    effectivePoster,
    effectiveBanner
  );

  const nextAiringReleased =
    meta?.anime?.nextAiringEpisode?.episode && meta.anime.nextAiringEpisode.episode > 1
      ? meta.anime.nextAiringEpisode.episode - 1
      : 0;

  const primarySeasonNum = resolvedTmdbSeason || 1;
  const currentTmdbSeason = tmdbSeasonsList.find((s) => s.season_number === primarySeasonNum);
  const currentTmdbSeasonCount = currentTmdbSeason?.episode_count || 0;
  if (currentTmdbSeason?.overview) {
    seasonOverview = currentTmdbSeason.overview;
  }

  const metaSeasonsCount = meta?.seasons?.length || 1;
  const isMultiSeasonContinuous =
    !isMovie &&
    !isSpecialOrOva &&
    primarySeasonNum === 1 &&
    resolvedEpisodeOffset === 0 &&
    (Boolean(knownEpisodes && currentTmdbSeasonCount > 0 && knownEpisodes > currentTmdbSeasonCount) ||
      (isOngoing && (metaSeasonsCount <= 1 || !knownEpisodes)) ||
      (aniZipCount > currentTmdbSeasonCount && metaSeasonsCount <= 1));

  const tmdbTotalForContinuous = isMultiSeasonContinuous
    ? tmdbSeasonsList
        .filter((s) => s.season_number >= primarySeasonNum)
        .reduce((sum, s) => sum + (s.episode_count || 0), 0)
    : 0;

  let dynamicTotalEpisodes: number;
  if (isMovie) {
    dynamicTotalEpisodes = 1;
  } else if (isOngoing && isMultiSeasonContinuous) {
    dynamicTotalEpisodes = Math.max(
      knownEpisodes || 0,
      nextAiringReleased,
      tmdbTotalForContinuous,
      aniZipCount,
      currentTmdbSeasonCount,
      12
    );
  } else if (knownEpisodes && knownEpisodes > 0) {
    // Preserve exact seasonal boundaries (e.g. AOT S1=25, Bleach S1=366, Shippuden=500, TYBW P1=13)
    const ongoingBump = isOngoing ? Math.max(nextAiringReleased, aniZipCount) : 0;
    dynamicTotalEpisodes = Math.max(knownEpisodes, ongoingBump);
  } else {
    dynamicTotalEpisodes = Math.max(
      nextAiringReleased,
      aniZipCount,
      isMultiSeasonContinuous ? tmdbTotalForContinuous : currentTmdbSeasonCount,
      isSpecialOrOva ? 1 : 12
    );
  }

  let isPaginated = isExplicitRange;
  let rangeStart = isExplicitRange ? Math.max(1, Math.min(input.epStart!, dynamicTotalEpisodes)) : 1;
  let rangeEnd = isExplicitRange
    ? Math.max(rangeStart, Math.min(input.epEnd!, dynamicTotalEpisodes))
    : dynamicTotalEpisodes;

  if (!isPaginated && !isMovie && input.autoPaginate && dynamicTotalEpisodes > 60) {
    isPaginated = true;
    rangeStart = 1;
    rangeEnd = Math.min(50, dynamicTotalEpisodes);
  }

  // ── STEP 3: Multi-Source Per-Episode Metadata & Thumbnail Cascade ──────────
  const neededTmdbSeasons = new Set<number>();
  if (resolvedTmdbId && tmdbAligned && !isMovie && !isSpecialOrOva) {
    for (let epNum = rangeStart; epNum <= rangeEnd; epNum++) {
      const mapped = mapRelativeToTmdb(
        resolvedEpisodeOffset + epNum,
        primarySeasonNum,
        tmdbSeasonsList
      );
      const alreadyPreloaded = preloadedTmdbEpisodes.has(
        `${mapped.seasonNumber}-${mapped.episodeNumber}`
      );
      if (!alreadyPreloaded) {
        neededTmdbSeasons.add(mapped.seasonNumber);
      }
    }
  }

  // Windowed requests only touch 1–3 seasons; non-paginated WatchAnimeClient can fetch up to 25 seasons!
  const maxTmdbSeasonsToFetch = isPaginated ? 6 : 25;
  const shouldFetchAfl = !isMovie && !isSpecialOrOva && isKnownAflSlug(effectiveName);

  const [fetchedTmdbEps, fillerLookup] = await Promise.all([
    resolvedTmdbId && neededTmdbSeasons.size > 0
      ? fetchTmdbSeasonsBatched(
          resolvedTmdbId,
          Array.from(neededTmdbSeasons),
          maxTmdbSeasonsToFetch,
          6
        )
      : Promise.resolve(new Map<string, TmdbEpisodeData>()),
    shouldFetchAfl
      ? withDeadline<FillerLookup | null>(
          fetchFillerLookupFromAnimeFillerList(
            effectiveName.replace(/\s*\([^)]*\)\s*/g, "").trim() || effectiveName,
            dynamicTotalEpisodes
          ),
          700,
          null
        )
      : Promise.resolve<FillerLookup | null>(null),
  ]);

  const tmdbEpisodes = new Map<string, TmdbEpisodeData>(preloadedTmdbEpisodes);
  for (const [k, v] of fetchedTmdbEps.entries()) {
    tmdbEpisodes.set(k, v);
  }

  const streamingMap = buildStrictAniListStreamingMap(
    meta?.anime?.streamingEpisodes,
    effectivePoster,
    effectiveBanner
  );
  const airingSchedule = meta?.anime?.airingSchedule || null;

  // Assemble base episode objects for [rangeStart..rangeEnd]
  let episodes: ResolvedEpisodeItem[] = [];
  for (let epNum = rangeStart; epNum <= rangeEnd; epNum++) {
    const mapped =
      resolvedTmdbId && tmdbAligned && !isMovie && !isSpecialOrOva
        ? mapRelativeToTmdb(resolvedEpisodeOffset + epNum, primarySeasonNum, tmdbSeasonsList)
        : null;

    const tmdbEp = mapped
      ? tmdbEpisodes.get(`${mapped.seasonNumber}-${mapped.episodeNumber}`) ||
        tmdbEpisodes.get(`${mapped.seasonNumber}-rel-${mapped.episodeNumber}`) ||
        null
      : null;

    const azEp = aniZipMap.get(epNum) || null;
    const streamEp = streamingMap.get(epNum) || null;

    const tmdbTitle =
      tmdbEp?.title && !isGenericEpisodeTitle(tmdbEp.title, epNum) ? tmdbEp.title.trim() : null;
    const azTitle = azEp?.title || null;
    const streamTitle = streamEp?.title || null;

    const title = isMovie
      ? tmdbTitle || azTitle || effectiveName
      : tmdbTitle || azTitle || streamTitle || `Episode ${epNum}`;

    // Thumbnail priority: TMDB still -> AniZip image -> AniList streaming (exact ep) -> (Kitsu below) -> null (poster ONLY for Movie)
    const thumbnail =
      tmdbEp?.thumbnail ||
      azEp?.thumbnail ||
      streamEp?.thumbnail ||
      (isMovie ? effectivePoster : null);

    const description =
      tmdbEp?.description ||
      azEp?.description ||
      (isMovie ? meta?.anime?.description || null : null);

    const releasedDate =
      tmdbEp?.air_date ||
      azEp?.releasedDate ||
      (airingSchedule?.[epNum] ? new Date(airingSchedule[epNum] * 1000).toISOString() : null);

    const isFiller = Boolean(fillerLookup?.filler.has(epNum));

    episodes.push({
      episodeId: `${targetSeasonId}-${epNum}`,
      episodeNum: epNum,
      title,
      description,
      thumbnail,
      isFiller,
      isRecap: false,
      malUrl:
        azEp?.malUrl ||
        (effectiveMalId ? `https://myanimelist.net/anime/${effectiveMalId}/episode/${epNum}` : null),
      runtime: tmdbEp?.runtime ?? azEp?.runtime ?? meta?.anime?.duration ?? null,
      vote_average: tmdbEp?.vote_average ?? null,
      vote_count: null,
      releasedDate,
      isReleased: true,
      isPlaceholder: !Boolean(thumbnail || description || releasedDate || !isGenericEpisodeTitle(title, epNum)),
      seasonNum: seasonNumFromList,
      seasonId: targetSeasonId,
      seasonName: effectiveName,
      seasonMalId: effectiveMalId,
      tmdbSeasonNumber: mapped ? mapped.seasonNumber : null,
      tmdbEpisodeNumber: mapped ? mapped.episodeNumber : null,
    });
  }

  // Targeted Kitsu + Jikan v4 enrichment when >30% of window lacks thumbnails OR non-generic titles
  if (!isMovie && !isUnreleased && episodes.length > 0) {
    const missingThumbCount = episodes.filter((e) => !e.thumbnail).length;
    const genericTitleCount = episodes.filter((e) => isGenericEpisodeTitle(e.title, e.episodeNum)).length;
    const needsThumbs = missingThumbCount / episodes.length > 0.3;
    const needsTitles = genericTitleCount / episodes.length > 0.3;

    if (needsThumbs || needsTitles) {
      const kitsuTarget =
        aniZip?.mappings?.kitsu_id
          ? `kitsu-${aniZip.mappings.kitsu_id}`
          : targetSeasonId.startsWith("kitsu-")
          ? targetSeasonId
          : !effectiveMalId
          ? effectiveName
          : targetSeasonId;

      const jikanPage = Math.floor((rangeStart - 1) / 100) + 1;

      const [kitsuEps, jikanMap] = await Promise.all([
        needsThumbs || needsTitles
          ? withDeadline(
              fetchEpisodesFromKitsu(kitsuTarget, dynamicTotalEpisodes, {
                epStart: rangeStart,
                epEnd: rangeEnd,
                deadlineMs: 1100,
              }),
              1200,
              null
            )
          : Promise.resolve(null),
        needsTitles && effectiveMalId
          ? withDeadline(fetchJikanEpisodesPage(effectiveMalId, jikanPage, 1100), 1200, new Map<number, NormalizedEpSource>())
          : Promise.resolve(new Map<number, NormalizedEpSource>()),
      ]);

      const kitsuByNum = new Map<number, (typeof kitsuEps extends Array<infer U> | null ? U : never)>();
      for (const kEp of kitsuEps || []) {
        if (kEp && typeof kEp.episodeNum === "number" && !kitsuByNum.has(kEp.episodeNum)) {
          kitsuByNum.set(kEp.episodeNum, kEp);
        }
      }

      if (kitsuByNum.size > 0 || jikanMap.size > 0) {
        episodes = episodes.map((ep) => {
          const kEp = kitsuByNum.get(ep.episodeNum);
          const jEp = jikanMap.get(ep.episodeNum);

          let title = ep.title;
          if (isGenericEpisodeTitle(title, ep.episodeNum)) {
            if (kEp?.title && !isGenericEpisodeTitle(kEp.title, ep.episodeNum)) {
              title = kEp.title.trim();
            } else if (jEp?.title && !isGenericEpisodeTitle(jEp.title, ep.episodeNum)) {
              title = jEp.title;
            }
          }

          let thumbnail = ep.thumbnail;
          if (!thumbnail && kEp?.thumbnail && !isCoverOrBannerImage(kEp.thumbnail, effectivePoster, effectiveBanner)) {
            thumbnail = kEp.thumbnail;
          }

          const description = ep.description || kEp?.description || null;
          const releasedDate = ep.releasedDate || kEp?.releasedDate || jEp?.releasedDate || null;
          const runtime = ep.runtime ?? kEp?.runtime ?? null;
          const isFiller = Boolean(ep.isFiller || jEp?.isFiller);
          const isRecap = Boolean(ep.isRecap || jEp?.isRecap);
          const malUrl = ep.malUrl || jEp?.malUrl || null;
          const hasReal = Boolean(
            thumbnail || description || releasedDate || !isGenericEpisodeTitle(title, ep.episodeNum)
          );

          return {
            ...ep,
            title,
            thumbnail,
            description,
            releasedDate,
            runtime,
            isFiller,
            isRecap,
            malUrl,
            isPlaceholder: hasReal ? false : ep.isPlaceholder,
          };
        });
      }
    }
  }

  // Enrich release status (using `isEpisodeAvailable`)
  episodes = enrichReleaseStatus(episodes, {
    status: effectiveStatus,
    seasonYear: effectiveYear,
    nextAiringEpisode: meta?.anime?.nextAiringEpisode || null,
  });

  const realCount = episodes.filter((e) => episodeHasRealMetadata(e)).length;
  const isCompleteMetadata =
    episodes.length > 0 &&
    realCount > 0 &&
    (episodes.length <= 5 || realCount / episodes.length >= 0.5);

  return {
    episodes,
    totalEpisodes: Math.max(dynamicTotalEpisodes, episodes.length),
    isPaginated,
    rangeStart,
    rangeEnd: Math.min(rangeEnd, Math.max(dynamicTotalEpisodes, episodes.length)),
    seasonOverview,
    resolvedTmdbId,
    resolvedTmdbSeason: resolvedTmdbId && tmdbAligned ? resolvedTmdbSeason : null,
    resolvedEpisodeOffset: tmdbAligned ? resolvedEpisodeOffset : 0,
    isOngoing,
    isCompleteMetadata,
  };
}
