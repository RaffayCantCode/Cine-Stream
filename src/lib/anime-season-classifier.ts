/**
 * Canonical Anime Season, Part/Cour, Movie, OVA & Special Classifier.
 *
 * Pure module (zero I/O, zero Node APIs) shared by:
 * - `src/lib/anime-fetch.ts`
 * - `src/lib/kitsu.ts`
 * - `src/lib/anime-episodes-resolver.ts`
 * - `src/components/AnimeSeasonSelector.tsx`
 */

export const SPECIAL_ANIME_REGEX =
  /\b(ova|oav|special|specials|chibi|petit|spin-?off|picture\s+drama|audio\s+drama|recap|summary|digest|omake|bonus|blooper|interlude|side\s+story|lost\s+girls|no\s+regrets|ilse|slime\s+diaries|tensura\s+nikki|coleus\s+no\s+yume|marumaru\s+no\s+mahou|titan\s+junior\s+high|junior\s+high|chuugakkou|chūgakkou|preview|pv|tokubetsu|collab|crossover)\b/i;

export const MOVIE_ANIME_REGEX =
  /\b(movie|the\s+movie|film|theatrical|gekijouban|scarlet\s+bond|mugen\s+train|jujutsu\s+kaisen\s+0|two\s+heroes|heroes\s+rising|world\s+heroes|you'?re\s+next)\b/i;

export const EXPLICIT_MOVIE_TITLE_REGEX =
  /\b(the\s+movie|movie\s+\d+|gekijouban)\b/i;

export const EXPLICIT_SEASON_REGEX =
  /\b(season\s*\d+|\d+(?:st|nd|rd|th)\s+season|final\s+season|\d+(?:st|nd|rd|th)\s+stage|part\s*\d+|cour\s*\d+)\b/i;

export const COLLAB_TITLE_REGEX = /\b(collab|crossover|\bx\b)\b/i;

export const COLLAB_WHITELIST_REGEX =
  /hunter\s*x\s*hunter|spy\s*x\s*family|high\s*school\s*dxd|kiss\s*x\s*sis/i;

export type AnimeEntryKind = "season" | "movie" | "ova" | "special";

export interface AnimeEntryClassifiable {
  title?: unknown;
  name?: unknown;
  format?: string | null;
  seasonLabel?: string | null;
  episodes?: number | null;
  totalEpisodes?: number | null;
  duration?: number | null;
  curated?: boolean;
  tmdbSeasonNumber?: number | null;
  matchingSeason?: {
    tmdbId?: number | null;
    tmdbSeasonNumber?: number | null;
    episodeOffset?: number | null;
  } | null;
}

export interface AnimeEntrySortable extends AnimeEntryClassifiable {
  id: string | number;
  season?: string | null;
  seasonYear?: number | null;
  tmdbId?: number | null;
  episodeOffset?: number | null;
}

const FATE_WATCH_ORDER = [10087, 11741, 356, 19603, 20792, 20791, 21718, 21719];
const AIRING_SEASON_ORDER = ["WINTER", "SPRING", "SUMMER", "FALL"];
const FORMAT_SORT_ORDER: Record<string, number> = {
  TV: 0,
  TV_SHORT: 1,
  ONA: 2,
  OVA: 3,
  SPECIAL: 4,
  MOVIE: 5,
};

const ORDINAL_SEASON_MAP: Record<string, number> = {
  "first season": 1,
  "1st season": 1,
  "second season": 2,
  "2nd season": 2,
  "third season": 3,
  "3rd season": 3,
  "fourth season": 4,
  "4th season": 4,
  "fifth season": 5,
  "5th season": 5,
  "sixth season": 6,
  "6th season": 6,
  "seventh season": 7,
  "7th season": 7,
  "eighth season": 8,
  "8th season": 8,
  "ninth season": 9,
  "9th season": 9,
  "tenth season": 10,
  "10th season": 10,
};

const ORDINAL_PART_MAP: Record<string, number> = {
  first: 1,
  "1st": 1,
  second: 2,
  "2nd": 2,
  third: 3,
  "3rd": 3,
  fourth: 4,
  "4th": 4,
};

/**
 * Safely extract a plain title string from either a string or AniList-style title object.
 */
export function getSafeAnimeTitle(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    const candidate = obj.english || obj.romaji || obj.native || obj.name || obj.title;
    if (typeof candidate === "string") return candidate;
  }
  return String(val);
}

/**
 * Returns true if the title explicitly denotes a "Final Season" installment.
 */
export function isFinalSeasonTitle(title: string): boolean {
  return /\b(final\s+season|the\s+final)\b/i.test(title || "");
}

/**
 * Parse an explicit season number from an anime title (returns null for specials/OVAs/movies
 * or when no explicit season indicator is present).
 */
export function parseSeasonNumberFromTitle(title: string): number | null {
  if (!title) return null;
  const lower = title.toLowerCase().trim();

  if (
    /\b(special|specials|ova|oav|movie|the\s+movie|film|gekijouban|recap|summary|omake|bonus|blooper)\b/i.test(
      lower
    )
  ) {
    return null;
  }

  const seasonMatch = lower.match(/\bseason\s*(\d+)\b/);
  if (seasonMatch) {
    const n = parseInt(seasonMatch[1], 10);
    if (n > 0) return n;
  }

  const ordMatch = lower.match(/\b(\d+)(?:st|nd|rd|th)\s+season\b/);
  if (ordMatch) {
    const n = parseInt(ordMatch[1], 10);
    if (n > 0) return n;
  }

  for (const [phrase, num] of Object.entries(ORDINAL_SEASON_MAP)) {
    if (new RegExp(`\\b${phrase}\\b`, "i").test(lower)) {
      return num;
    }
  }

  if (/attack on titan|shingeki no kyojin/i.test(lower) && /\bfinal\s+season\b/i.test(lower)) {
    return 4;
  }

  const shortMatch = lower.match(/\bs([1-9]\d?)\b/);
  if (shortMatch) {
    return parseInt(shortMatch[1], 10);
  }

  if (!/\b(stage|part|cour|vol|volume|ep|episode|chapter|act)\b/i.test(lower)) {
    const endNum = lower.match(/(?:\s+|:)([2-9])$/);
    if (endNum) return parseInt(endNum[1], 10);
  }

  return null;
}

/**
 * Parse an explicit split-cour / part number (e.g., "Part 2", "Cour 2", "2nd Cour") from a title.
 */
export function parsePartOrCourNumberFromTitle(title: string): number | null {
  if (!title) return null;
  const lower = title.toLowerCase().trim();

  const direct = lower.match(/\b(?:part|cour)\s*(\d+)\b/i);
  if (direct) {
    const n = parseInt(direct[1], 10);
    if (n > 0) return n;
  }

  const ordinal = lower.match(/\b(first|1st|second|2nd|third|3rd|fourth|4th)\s+(?:part|cour)\b/i);
  if (ordinal) {
    return ORDINAL_PART_MAP[ordinal[1].toLowerCase()] ?? null;
  }

  return null;
}

/**
 * Pure structural season + part parser. NEVER guesses episode offsets (like `* 12`).
 */
export function parseSeasonAndPartFromTitle(title: string): {
  seasonNumber: number | null;
  partNumber: number | null;
  isFinalSeason: boolean;
} {
  return {
    seasonNumber: parseSeasonNumberFromTitle(title),
    partNumber: parsePartOrCourNumberFromTitle(title),
    isFinalSeason: isFinalSeasonTitle(title),
  };
}

/**
 * Classify an anime franchise entry into one of: `"season" | "movie" | "ova" | "special"`.
 */
export function classifyAnimeEntry(item: AnimeEntryClassifiable): AnimeEntryKind {
  const title = getSafeAnimeTitle(item.title ?? item.name).trim();
  const fmt = (item.format || "").toUpperCase();
  const label = (item.seasonLabel || "").toLowerCase().trim();
  const eps = item.totalEpisodes || item.episodes || 0;
  const duration = item.duration || 0;

  const hasExplicitSeason = EXPLICIT_SEASON_REGEX.test(title);
  const tmdbSeasonNum = item.tmdbSeasonNumber ?? item.matchingSeason?.tmdbSeasonNumber ?? null;
  const isCuratedMain = Boolean(item.curated && tmdbSeasonNum);

  // Short promo/mini movies (< 40 min, 1 ep, not curated theatrical) count as specials
  const isShortMovie =
    fmt === "MOVIE" && !item.curated && eps <= 1 && duration > 0 && duration < 40;

  // Explicit theatrical movies
  if (fmt === "MOVIE" && !isShortMovie) {
    return "movie";
  }
  if (label.startsWith("movie")) {
    return "movie";
  }

  // Explicit OVAs
  if ((fmt === "OVA" || label.startsWith("ova")) && !hasExplicitSeason && !isCuratedMain) {
    return "ova";
  }

  // Specials: TV_SHORT, SPECIAL, short ONAs, chibi/mini-series, spin-offs, collabs
  const isChibiOrMini = duration > 0 && duration <= 15;
  const isSpecialFmt = fmt === "SPECIAL" || fmt === "TV_SHORT" || isShortMovie;
  const isSpecialLabel = label.startsWith("special");
  const isSpecialTitle = SPECIAL_ANIME_REGEX.test(title);
  const isShortOna =
    fmt === "ONA" &&
    (isChibiOrMini ||
      (!hasExplicitSeason && !isCuratedMain && eps > 0 && eps <= 2 && (duration === 0 || duration <= 25)));
  const isShortSpecial =
    eps > 0 &&
    eps <= 2 &&
    duration > 0 &&
    duration <= 25 &&
    fmt !== "MOVIE" &&
    !hasExplicitSeason &&
    !isCuratedMain;
  const isCollabTitle = COLLAB_TITLE_REGEX.test(title) && !COLLAB_WHITELIST_REGEX.test(title);

  if (
    !hasExplicitSeason &&
    !isCuratedMain &&
    (isSpecialFmt ||
      isSpecialLabel ||
      isSpecialTitle ||
      isShortOna ||
      isShortSpecial ||
      isCollabTitle ||
      isChibiOrMini)
  ) {
    return fmt === "OVA" || label.startsWith("ova") ? "ova" : "special";
  }

  // Movie-titled non-TV entries or 1-2 ep explicitly titled movies
  const isExplicitMovieTitle = EXPLICIT_MOVIE_TITLE_REGEX.test(title);
  if (
    (fmt !== "TV" && (MOVIE_ANIME_REGEX.test(title) || isExplicitMovieTitle)) ||
    (isExplicitMovieTitle && (!eps || eps <= 2))
  ) {
    return "movie";
  }

  return "season";
}

/**
 * Canonical chronological + franchise-aware sorter for anime franchise nodes/seasons.
 */
export function sortFranchiseEntries<T extends AnimeEntrySortable>(
  items: T[],
  sourceIndexMap?: Map<string, number>
): T[] {
  return [...items].sort((a, b) => {
    const idNumA = Number(a.id);
    const idNumB = Number(b.id);
    const fateA = FATE_WATCH_ORDER.indexOf(idNumA);
    const fateB = FATE_WATCH_ORDER.indexOf(idNumB);
    if (fateA !== -1 && fateB !== -1) return fateA - fateB;
    if (fateA !== -1) return -1;
    if (fateB !== -1) return 1;

    // Explicit TMDB season ordering when two entries share the exact same TMDB TV show
    const tmdbIdA = a.matchingSeason?.tmdbId ?? a.tmdbId ?? null;
    const tmdbIdB = b.matchingSeason?.tmdbId ?? b.tmdbId ?? null;
    const tmdbSeasonA = a.matchingSeason?.tmdbSeasonNumber ?? a.tmdbSeasonNumber ?? null;
    const tmdbSeasonB = b.matchingSeason?.tmdbSeasonNumber ?? b.tmdbSeasonNumber ?? null;
    if (
      tmdbIdA &&
      tmdbIdB &&
      String(tmdbIdA) === String(tmdbIdB) &&
      tmdbSeasonA != null &&
      tmdbSeasonB != null
    ) {
      if (tmdbSeasonA !== tmdbSeasonB) return tmdbSeasonA - tmdbSeasonB;
      const offA = a.episodeOffset ?? a.matchingSeason?.episodeOffset ?? 0;
      const offB = b.episodeOffset ?? b.matchingSeason?.episodeOffset ?? 0;
      if (offA !== offB) return offA - offB;
    }

    // Release year
    const yA = a.seasonYear || 9999;
    const yB = b.seasonYear || 9999;
    if (yA !== yB) return yA - yB;

    // Airing season within the same year
    const sA = a.season ? AIRING_SEASON_ORDER.indexOf(a.season.toUpperCase()) : -1;
    const sB = b.season ? AIRING_SEASON_ORDER.indexOf(b.season.toUpperCase()) : -1;
    if (sA !== -1 && sB !== -1 && sA !== sB) return sA - sB;

    // Explicit season number in title
    const titleA = getSafeAnimeTitle(a.title ?? a.name);
    const titleB = getSafeAnimeTitle(b.title ?? b.name);
    const parsedA = parseSeasonAndPartFromTitle(titleA);
    const parsedB = parseSeasonAndPartFromTitle(titleB);
    if (parsedA.seasonNumber != null && parsedB.seasonNumber != null && parsedA.seasonNumber !== parsedB.seasonNumber) {
      return parsedA.seasonNumber - parsedB.seasonNumber;
    }

    // Explicit part/cour number in title
    if (parsedA.partNumber != null && parsedB.partNumber != null && parsedA.partNumber !== parsedB.partNumber) {
      return parsedA.partNumber - parsedB.partNumber;
    }

    // Format ordering (TV before ONA/OVA/Special/Movie)
    const fA = FORMAT_SORT_ORDER[(a.format || "TV").toUpperCase()] ?? 6;
    const fB = FORMAT_SORT_ORDER[(b.format || "TV").toUpperCase()] ?? 6;
    if (fA !== fB) return fA - fB;

    // Preserve original order as final tie-breaker
    if (sourceIndexMap) {
      const idxA = sourceIndexMap.get(String(a.id)) ?? 0;
      const idxB = sourceIndexMap.get(String(b.id)) ?? 0;
      return idxA - idxB;
    }
    return 0;
  });
}

export interface SeasonBadgeAssignment {
  shortLabel: string;
  longLabel: string;
  resolvedSeasonNumber: number;
  resolvedPartNumber: number | null;
}

/**
 * Assign collision-free TV-style badges (`S1`, `S2`, `S3 P2`, `Season 1`, `Season 3 Part 2`)
 * to an already-sorted list of main TV season entries.
 */
export function assignSeasonBadges<T extends AnimeEntrySortable>(
  sortedMainSeasons: T[]
): Array<T & SeasonBadgeAssignment> {
  let seasonCounter = 0;
  let lastMainSeasonNum = 0;
  let lastSeasonYear: number | null = null;
  const usedShortLabels = new Set<string>();

  return sortedMainSeasons.map((item) => {
    const title = getSafeAnimeTitle(item.title ?? item.name);
    const titleLower = title.toLowerCase();
    const { seasonNumber: explicitSeasonNum, partNumber: partNum, isFinalSeason } =
      parseSeasonAndPartFromTitle(title);
    const itemOffset = item.episodeOffset ?? item.matchingSeason?.episodeOffset ?? 0;
    const rawTmdbSeasonNum = item.matchingSeason?.tmdbSeasonNumber ?? item.tmdbSeasonNumber ?? null;

    let sNum: number | null = rawTmdbSeasonNum;
    let forcePart: number | null = null;

    // Never let TMDB season=1 overwrite an explicit "Season 2+" in the title
    if (explicitSeasonNum && (!sNum || (sNum === 1 && explicitSeasonNum > 1))) {
      sNum = explicitSeasonNum;
    }

    // If TMDB merged a subsequent season into Season 1 without an offset or Part/Cour marker,
    // treat it as the next sequential season rather than colliding with S1.
    if (
      sNum !== null &&
      sNum === lastMainSeasonNum &&
      !partNum &&
      itemOffset <= 0 &&
      !isFinalSeason &&
      usedShortLabels.has(`S${sNum}`)
    ) {
      sNum = null;
    }

    if (!sNum) {
      if (explicitSeasonNum) {
        sNum = explicitSeasonNum;
        if (partNum && partNum > 1) forcePart = partNum;
      } else if (isFinalSeason) {
        if (partNum && partNum > 1 && lastMainSeasonNum > 0) {
          sNum = lastMainSeasonNum;
          forcePart = partNum;
        } else {
          sNum = Math.max(lastMainSeasonNum + 1, 4);
        }
      } else if (
        partNum &&
        (partNum === 2 || partNum === 3) &&
        lastMainSeasonNum > 0 &&
        !titleLower.includes("jojo")
      ) {
        sNum = lastMainSeasonNum;
        forcePart = partNum;
      } else {
        seasonCounter++;
        sNum = seasonCounter;
      }
    } else {
      if ((explicitSeasonNum || isFinalSeason) && partNum && partNum > 1) {
        forcePart = partNum;
      }
    }

    if (!forcePart && itemOffset > 0) {
      forcePart = 2;
    }

    let shortLabel = forcePart && forcePart > 1 ? `S${sNum} P${forcePart}` : `S${sNum}`;

    if (usedShortLabels.has(shortLabel)) {
      const isLikelyCour =
        Boolean(partNum && partNum > 1) ||
        itemOffset > 0 ||
        (item.seasonYear != null &&
          lastSeasonYear != null &&
          Math.abs(item.seasonYear - lastSeasonYear) <= 1 &&
          isFinalSeason);

      if (isLikelyCour) {
        let nextPart = Math.max((forcePart || 1) + 1, 2);
        while (usedShortLabels.has(`S${sNum} P${nextPart}`)) {
          nextPart++;
        }
        forcePart = nextPart;
        shortLabel = `S${sNum} P${nextPart}`;
      } else {
        seasonCounter = Math.max(seasonCounter, sNum) + 1;
        sNum = seasonCounter;
        forcePart = null;
        shortLabel = `S${sNum}`;
      }
    }

    usedShortLabels.add(shortLabel);
    lastMainSeasonNum = sNum;
    if (item.seasonYear) lastSeasonYear = item.seasonYear;
    seasonCounter = Math.max(seasonCounter, sNum);

    const longLabel =
      forcePart && forcePart > 1 ? `Season ${sNum} Part ${forcePart}` : `Season ${sNum}`;

    return {
      ...item,
      shortLabel,
      longLabel,
      resolvedSeasonNumber: sNum,
      resolvedPartNumber: forcePart,
    };
  });
}
