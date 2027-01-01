import type { SeasonInfo } from "@/lib/anime-fetch";
import { buildPaletteFromColor, setCachedCoverPalette } from "@/lib/cover-palette";

// ─────────────────────────────────────────────────────────────────────────────
// SHARED TYPES FOR ANIME DETAIL PIPELINE
// ─────────────────────────────────────────────────────────────────────────────

export type PartialDate = {
  year?: number | null;
  month?: number | null;
  day?: number | null;
} | null | undefined;

export interface AniListStreamingEpisode {
  title?: string | null;
  thumbnail?: string | null;
  url?: string | null;
  site?: string | null;
}

export interface AnimeDetail {
  id: string;
  idMal?: string | null;
  name: string;
  hasEnglishTitle?: boolean;
  jname?: string | null;
  poster: string;
  description?: string;
  type?: string | null;
  rating?: string | null;
  score?: string | null;
  status?: string | null;
  genres?: string[];
  totalEpisodes?: number | null;
  seasons: SeasonInfo[];
  season?: string | null;
  seasonYear?: number | null;
  format?: string | null;
  openedSeasonId?: string | null;
  tmdbId?: number | null;
  duration?: number | null;
  trailerId?: string | null;
  nextAiringEpisode?: { episode: number; airingAt: number; timeUntilAiring: number } | null;
  backdrop?: string | null;
  bannerImage?: string | null;
  logoUrl?: string | null;
  popularity?: number | null;
  studios?: string[];
  countryOfOrigin?: string | null;
  startDate?: { year?: number | null; month?: number | null; day?: number | null } | null;
  endDate?: { year?: number | null; month?: number | null; day?: number | null } | null;
  coverColor?: string | null;
  streamingEpisodes?: AniListStreamingEpisode[] | null;
  isHidden?: boolean;
  isUpcoming?: boolean;
  isUnavailable?: boolean;
  customTags?: string[];
  _isPreviewSeed?: boolean;
  _source?: "preview" | "anilist-client" | "server-meta" | "fallback";
}

export interface Episode {
  episodeId: string;
  episodeNum: number;
  title?: string;
  thumbnail?: string | null;
  malUrl?: string | null;
  isFiller?: boolean;
  releasedDate?: string | null;
  isReleased?: boolean;
  description?: string | null;
  vote_average?: number | null;
  vote_count?: number | null;
  runtime?: number | null;
  seasonNum?: number;
  seasonId?: string;
  seasonName?: string;
  seasonMalId?: number | null;
  tmdbSeasonNumber?: number | null;
  tmdbEpisodeNumber?: number | null;
  isPlaceholder?: boolean;
}

export interface FranchiseNode {
  id: string;
  anilistId?: string | number | null;
  idMal?: number | null;
  title: string;
  episodes?: number | null;
  totalEpisodes?: number | null;
  format?: string | null;
  season?: string | null;
  seasonYear?: number | null;
  status?: string | null;
  duration?: number | null;
  coverImage?: string | null;
  bannerImage?: string | null;
  tmdbId?: number | null;
  tmdbSeasonNumber?: number | null;
  episodeOffset?: number;
  curated?: boolean;
}

export interface SeasonLoadHints {
  tmdbId?: number | null;
  tmdbSeason?: number | null;
  episodeOffset?: number | null;
  seasonName?: string | null;
  totalEpisodes?: number | null;
  malId?: string | number | null;
  startDate?: string | null;
  isUpcoming?: boolean;
  isUnavailable?: boolean;
}

export interface ClientAnimeMetaResult {
  anime: AnimeDetail;
  franchiseNodes: FranchiseNode[];
  openedSeasonId: string;
  tmdbSeasonMap?: Record<string, number>;
  source: "anilist-client" | "kitsu-client" | "anizip-client";
}

// ─────────────────────────────────────────────────────────────────────────────
// TEXT & DATE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

const JAPANESE_SCRIPT_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;

export function isLikelyJapaneseText(str?: string | null): boolean {
  return Boolean(str && typeof str === "string" && JAPANESE_SCRIPT_RE.test(str));
}

export function getSafeAnimeTitle(raw: any): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw;
  if (typeof raw === "object") {
    return raw.english || raw.romaji || raw.native || raw.name || raw.title || "";
  }
  return String(raw);
}

export function getSafeAnimeDescription(raw: any): string {
  if (!raw) return "";
  if (typeof raw === "string") {
    return raw
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  if (typeof raw === "object") {
    return getSafeAnimeTitle(raw);
  }
  return String(raw);
}

export function safeSessionSet(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(key, value);
  } catch {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (
          k &&
          (k.startsWith("cs_anime_") ||
            k.startsWith("cs_recs_") ||
            k.startsWith("logo_") ||
            k.startsWith("artwork_"))
        ) {
          sessionStorage.removeItem(k);
        }
      }
      sessionStorage.setItem(key, value);
    } catch {}
  }
}

export function formatStartDateIso(date: PartialDate): string | null {
  if (!date?.year) return null;
  const y = String(date.year).padStart(4, "0");
  const m = String(date.month || 1).padStart(2, "0");
  const d = String(date.day || 1).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatAnimeStatus(raw?: string | null): {
  label: string;
  style: "finished" | "airing" | "upcoming";
} {
  if (!raw) return { label: "FINISHED", style: "finished" };
  const s = raw.toUpperCase().replace(/_/g, " ").trim();
  if (s.includes("RELEASING") || s.includes("CURRENTLY AIRING") || s === "AIRING") {
    return { label: "CURRENTLY AIRING", style: "airing" };
  }
  if (s.includes("NOT YET") || s.includes("UPCOMING") || s.includes("CANCELLED")) {
    return { label: "NOT YET AIRED", style: "upcoming" };
  }
  return { label: "FINISHED", style: "finished" };
}

export function formatDatePart(date: PartialDate): string | null {
  if (!date?.year) return null;
  if (!date.month) return String(date.year);
  const parsed = new Date(date.year, date.month - 1, date.day || 1);
  if (Number.isNaN(parsed.getTime())) return String(date.year);
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: date.day ? "numeric" : undefined,
    year: "numeric",
  });
}

export function formatAiredRange(start?: PartialDate, end?: PartialDate): string | null {
  const from = formatDatePart(start);
  const to = formatDatePart(end);
  if (!from && !to) return null;
  if (from && to && from !== to) return `${from} – ${to}`;
  return from || to;
}

export function formatSeasonLabel(season?: string | null, year?: number | null): string | null {
  if (!season && !year) return null;
  const label = season ? season.charAt(0).toUpperCase() + season.slice(1).toLowerCase() : "";
  return [label, year].filter(Boolean).join(" ") || null;
}

// ─────────────────────────────────────────────────────────────────────────────
// BROWSER-FIRST ANILIST FAST-PATH (Residential IP, ~150-300ms, never CF-429'd)
// ─────────────────────────────────────────────────────────────────────────────

const ANILIST_DETAIL_QUERY = `query ($id: Int) {
  Media(id: $id, type: ANIME, isAdult: false) {
    id
    idMal
    title { romaji english native }
    coverImage { extraLarge large color }
    bannerImage
    description(asHtml: false)
    episodes
    duration
    status
    format
    season
    seasonYear
    startDate { year month day }
    endDate { year month day }
    averageScore
    genres
    countryOfOrigin
    popularity
    studios { nodes { name isAnimationStudio } }
    trailer { id site }
    nextAiringEpisode { episode airingAt timeUntilAiring }
    streamingEpisodes { title thumbnail url site }
    relations {
      edges {
        relationType
        node {
          id
          idMal
          type
          title { romaji english native }
          episodes
          status
          season
          seasonYear
          format
          duration
          bannerImage
          coverImage { extraLarge large }
          startDate { year month day }
          relations {
            edges {
              relationType
              node {
                id
                idMal
                type
                title { romaji english native }
                episodes
                status
                season
                seasonYear
                format
                duration
                bannerImage
                coverImage { extraLarge large }
                startDate { year month day }
              }
            }
          }
        }
      }
    }
  }
}`;

const CLIENT_ANILIST_CACHE = new Map<string, { data: ClientAnimeMetaResult; timestamp: number }>();
const CLIENT_ANILIST_INFLIGHT = new Map<string, Promise<ClientAnimeMetaResult | null>>();
const CLIENT_ANILIST_TTL = 5 * 60 * 1000;

export function isNumericAniListId(rawId: string): boolean {
  const s = String(rawId || "").trim();
  return /^\d+$/.test(s) && parseInt(s, 10) > 0;
}

function buildAniListResult(media: any): ClientAnimeMetaResult {
  const englishTitle =
    typeof media.title?.english === "string" &&
    media.title.english.trim() &&
    !isLikelyJapaneseText(media.title.english)
      ? media.title.english.trim()
      : null;
  const title = getSafeAnimeTitle(englishTitle || media.title?.romaji || media.title?.native || "Anime");
  const poster = media.coverImage?.extraLarge || media.coverImage?.large || "";
  const banner = media.bannerImage || null;
  const isMovie = media.format === "MOVIE";

  const knownEpisodes: number | null = isMovie
    ? 1
    : typeof media.episodes === "number" && media.episodes > 0
    ? media.episodes
    : media.nextAiringEpisode?.episode && media.nextAiringEpisode.episode > 1
    ? media.nextAiringEpisode.episode - 1
    : null;

  const score = media.averageScore ? (media.averageScore / 10).toFixed(1) : null;
  const desc = getSafeAnimeDescription(media.description);
  const coverColor = media.coverImage?.color || null;

  if (coverColor) {
    const palette = buildPaletteFromColor(coverColor);
    if (palette) {
      setCachedCoverPalette(String(media.id), palette);
    }
  }

  const seenNodeIds = new Set<string>([String(media.id)]);
  const nodes: FranchiseNode[] = [
    {
      id: String(media.id),
      anilistId: media.id,
      idMal: media.idMal ? Number(media.idMal) : null,
      title,
      episodes: knownEpisodes,
      totalEpisodes: knownEpisodes,
      format: media.format || "TV",
      season: media.season || null,
      seasonYear: media.seasonYear || media.startDate?.year || null,
      status: media.status || null,
      duration: media.duration || null,
      coverImage: poster || null,
      bannerImage: banner,
    },
  ];

  const allowedRelations = new Set(["SEQUEL", "PREQUEL", "ALTERNATIVE", "SIDE_STORY", "SPIN_OFF", "PARENT"]);
  const allowedHop2Relations = new Set(["SEQUEL", "PREQUEL", "PARENT"]);

  const pushRelationNode = (n: any) => {
    if (!n?.id) return;
    if (n.type && n.type !== "ANIME") return;
    const nId = String(n.id);
    if (seenNodeIds.has(nId)) return;
    seenNodeIds.add(nId);

    const nEnglish =
      typeof n.title?.english === "string" &&
      n.title.english.trim() &&
      !isLikelyJapaneseText(n.title.english)
        ? n.title.english.trim()
        : null;
    const nTitle = getSafeAnimeTitle(nEnglish || n.title?.romaji || n.title?.native || "Season");
    const nEps = n.format === "MOVIE" ? 1 : (typeof n.episodes === "number" && n.episodes > 0 ? n.episodes : null);

    nodes.push({
      id: nId,
      anilistId: n.id,
      idMal: n.idMal ? Number(n.idMal) : null,
      title: nTitle,
      episodes: nEps,
      totalEpisodes: nEps,
      format: n.format || "TV",
      season: n.season || null,
      seasonYear: n.seasonYear || n.startDate?.year || null,
      status: n.status || null,
      duration: n.duration || null,
      coverImage: n.coverImage?.extraLarge || n.coverImage?.large || null,
      bannerImage: n.bannerImage || null,
    });
  };

  if (Array.isArray(media.relations?.edges)) {
    for (const edge of media.relations.edges) {
      const rel = edge?.relationType;
      const n = edge?.node;
      if (!allowedRelations.has(rel) || !n?.id) continue;
      pushRelationNode(n);

      // 2-hop prequel/sequel/parent traversal in the same single browser request
      // so multi-season franchises (S1..S4, Movies) appear immediately even if CF Edge is 429'd!
      if (Array.isArray(n.relations?.edges)) {
        for (const hop2 of n.relations.edges) {
          if (!allowedHop2Relations.has(hop2?.relationType) || !hop2?.node?.id) continue;
          pushRelationNode(hop2.node);
        }
      }
    }
  }

  // Sort 1-hop nodes chronologically so immediate season pills appear in logical order
  nodes.sort((a, b) => (a.seasonYear || 9999) - (b.seasonYear || 9999));

  const seasons: SeasonInfo[] = nodes.map((node, idx) => ({
    id: String(node.id),
    name: node.title,
    seasonLabel:
      node.format === "MOVIE"
        ? `Movie ${idx + 1}`
        : node.format === "OVA" || node.format === "SPECIAL"
        ? `${node.format} ${idx + 1}`
        : nodes.length > 1
        ? `Season ${idx + 1}`
        : "Season 1",
    totalEpisodes: node.totalEpisodes || node.episodes || (node.format === "MOVIE" ? 1 : 0),
    isCurrent: String(node.id) === String(media.id),
    idMal: node.idMal ?? null,
    seasonYear: node.seasonYear ?? null,
    status: node.status || (String(node.id) === String(media.id) ? media.status : null),
    coverImage: node.coverImage || poster || null,
    bannerImage: node.bannerImage || banner || null,
    startDate: String(node.id) === String(media.id) ? (media.startDate || null) : null,
  }));

  const studios = Array.isArray(media.studios?.nodes)
    ? media.studios.nodes
        .filter((s: any) => s?.isAnimationStudio !== false)
        .map((s: any) => s?.name)
        .filter(Boolean)
    : [];

  const streamingEpisodes: AniListStreamingEpisode[] | null = Array.isArray(media.streamingEpisodes)
    ? media.streamingEpisodes.filter((ep: any) => ep && (ep.title || ep.thumbnail))
    : null;

  const anime: AnimeDetail = {
    id: String(media.id),
    idMal: media.idMal ? String(media.idMal) : null,
    name: title,
    hasEnglishTitle: Boolean(englishTitle),
    jname: media.title?.native || null,
    poster,
    bannerImage: banner,
    backdrop: banner,
    description: desc,
    type: media.format || "TV",
    format: media.format || "TV",
    rating: score,
    score,
    status: media.status || null,
    genres: Array.isArray(media.genres) ? media.genres : [],
    totalEpisodes: knownEpisodes,
    seasons,
    season: media.season || null,
    seasonYear: media.seasonYear || media.startDate?.year || null,
    openedSeasonId: String(media.id),
    trailerId: media.trailer?.site === "youtube" ? media.trailer.id : null,
    duration: media.duration || null,
    nextAiringEpisode: media.nextAiringEpisode || null,
    popularity: typeof media.popularity === "number" ? media.popularity : null,
    studios,
    countryOfOrigin: media.countryOfOrigin || null,
    startDate: media.startDate || null,
    endDate: media.endDate || null,
    coverColor,
    streamingEpisodes,
    _source: "anilist-client",
  };

  return {
    anime,
    franchiseNodes: nodes,
    openedSeasonId: String(media.id),
    source: "anilist-client",
  };
}

/**
 * Fetches core Media fields directly from AniList in the browser (~150-300ms residential IP).
 * Runs in parallel with `/api/anime/[id]/meta` so the hero renders almost instantly even
 * when Cloudflare Edge is throttled by AniList.
 */
export async function fetchClientAniListMeta(
  rawId: string,
  signal?: AbortSignal
): Promise<ClientAnimeMetaResult | null> {
  if (typeof window === "undefined" || !isNumericAniListId(rawId)) return null;
  const cleanId = String(rawId).trim();

  const cached = CLIENT_ANILIST_CACHE.get(cleanId);
  if (cached && Date.now() - cached.timestamp < CLIENT_ANILIST_TTL) {
    return cached.data;
  }

  const existing = CLIENT_ANILIST_INFLIGHT.get(cleanId);
  if (existing) return existing;

  const numId = parseInt(cleanId, 10);
  const promise = (async (): Promise<ClientAnimeMetaResult | null> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const onParentAbort = () => controller.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });

    try {
      const res = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          query: ANILIST_DETAIL_QUERY,
          variables: { id: numId },
        }),
        signal: controller.signal,
      });

      if (!res.ok) return null;
      const json = await res.json();
      const media = json?.data?.Media;
      if (!media?.id) return null;

      const result = buildAniListResult(media);
      CLIENT_ANILIST_CACHE.set(cleanId, { data: result, timestamp: Date.now() });
      return result;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", onParentAbort);
      CLIENT_ANILIST_INFLIGHT.delete(cleanId);
    }
  })();

  CLIENT_ANILIST_INFLIGHT.set(cleanId, promise);
  return promise;
}

/**
 * Secondary direct-from-browser fallback (Kitsu for kitsu-* IDs, AniZip as last resort)
 * used ONLY when both browser AniList and server `/api/anime/[id]/meta` fail.
 */
export async function fetchClientFallbackMeta(
  rawId: string,
  signal?: AbortSignal
): Promise<ClientAnimeMetaResult | null> {
  if (typeof window === "undefined") return null;
  const idStr = String(rawId || "").trim();
  if (!idStr) return null;

  const isKitsu = idStr.startsWith("kitsu-");
  const numOnly = parseInt(idStr.replace(/\D/g, ""), 10);

  if (isKitsu) {
    try {
      const cleanKitsuId = idStr.replace(/^kitsu-/, "").trim();
      const kRes = await fetch(
        `https://kitsu.io/api/edge/anime/${encodeURIComponent(cleanKitsuId)}?include=categories`,
        {
          headers: { Accept: "application/vnd.api+json" },
          signal: signal || AbortSignal.timeout(5000),
        }
      );
      if (kRes.ok) {
        const kJson = await kRes.json();
        const kData = kJson?.data;
        if (kData) {
          const attr = kData.attributes || {};
          const kitsuEnglish =
            [attr.titles?.en, attr.titles?.en_us, attr.titles?.en_gb]
              .find((t) => typeof t === "string" && t.trim() && !isLikelyJapaneseText(t))
              ?.trim() || null;
          const title = getSafeAnimeTitle(
            kitsuEnglish || attr.canonicalTitle || attr.titles?.en_jp || "Anime"
          );
          const poster = attr.posterImage?.large || attr.posterImage?.original || "";
          const banner = attr.coverImage?.large || attr.coverImage?.original || null;
          const eps = attr.episodeCount || null;
          const score = attr.averageRating ? (parseFloat(attr.averageRating) / 10).toFixed(1) : null;
          const desc = getSafeAnimeDescription(attr.synopsis || attr.description);
          const categories = Array.isArray(kJson?.included)
            ? kJson.included
                .filter((inc: any) => inc?.type === "categories" && inc?.attributes?.title)
                .map((inc: any) => String(inc.attributes.title))
                .slice(0, 6)
            : [];

          const seasonInfo: SeasonInfo = {
            id: `kitsu-${kData.id}`,
            name: title,
            seasonLabel: "Season 1",
            totalEpisodes: eps || 0,
            isCurrent: true,
            coverImage: poster || null,
            bannerImage: banner,
          };

          const anime: AnimeDetail = {
            id: `kitsu-${kData.id}`,
            name: title,
            hasEnglishTitle: Boolean(kitsuEnglish),
            jname: attr.titles?.ja_jp || null,
            poster,
            bannerImage: banner,
            backdrop: banner,
            description: desc,
            type: (attr.subtype || "TV").toUpperCase(),
            format: (attr.subtype || "TV").toUpperCase(),
            rating: score,
            score,
            status:
              attr.status === "current"
                ? "RELEASING"
                : attr.status === "finished"
                ? "FINISHED"
                : "NOT_YET_RELEASED",
            genres: categories,
            totalEpisodes: eps,
            seasons: [seasonInfo],
            openedSeasonId: `kitsu-${kData.id}`,
            _source: "fallback",
          };

          return {
            anime,
            franchiseNodes: [],
            openedSeasonId: `kitsu-${kData.id}`,
            source: "kitsu-client",
          };
        }
      }
    } catch {}
  }

  // Last-resort AniZip mappings
  try {
    const param = isKitsu
      ? `kitsu_id=${encodeURIComponent(idStr.replace("kitsu-", ""))}`
      : !Number.isNaN(numOnly) && numOnly > 0
      ? `anilist_id=${numOnly}`
      : null;

    if (param) {
      const azRes = await fetch(`https://api.ani.zip/mappings?${param}`, {
        signal: signal || AbortSignal.timeout(4000),
      });
      if (azRes.ok) {
        const az = await azRes.json();
        const titles = az?.titles || {};
        const azEnglish =
          [titles.en, titles["en-us"], titles.en_us]
            .find((t) => typeof t === "string" && t.trim() && !isLikelyJapaneseText(t))
            ?.trim() || null;
        const title = getSafeAnimeTitle(
          azEnglish || titles["x-jat"] || az?.mappings?.canonicalTitle || titles.ja || "Anime"
        );
        const poster = az?.images?.[0]?.url || "";
        const epKeys = az?.episodes ? Object.keys(az.episodes).filter((k) => /^\d+$/.test(k)) : [];
        const eps = epKeys.length > 0 ? epKeys.length : null;
        const tmdbId = az?.mappings?.themoviedb_id ? Number(az.mappings.themoviedb_id) : null;
        const malId = az?.mappings?.mal_id ? String(az.mappings.mal_id) : null;

        const seasonInfo: SeasonInfo = {
          id: idStr,
          name: title,
          seasonLabel: "Season 1",
          totalEpisodes: eps || 0,
          isCurrent: true,
          idMal: malId ? Number(malId) : null,
          tmdbId,
          coverImage: poster || null,
          bannerImage: null,
        };

        const anime: AnimeDetail = {
          id: idStr,
          idMal: malId,
          name: title,
          hasEnglishTitle: Boolean(azEnglish),
          jname: titles.ja || null,
          poster,
          bannerImage: null,
          description: "Anime details loaded from secondary metadata service.",
          type: (az?.mappings?.type || "TV").toUpperCase(),
          format: (az?.mappings?.type || "TV").toUpperCase(),
          rating: null,
          score: null,
          status: "FINISHED",
          genres: [],
          totalEpisodes: eps,
          tmdbId,
          seasons: [seasonInfo],
          openedSeasonId: idStr,
          _source: "fallback",
        };

        return {
          anime,
          franchiseNodes: [],
          openedSeasonId: idStr,
          source: "anizip-client",
        };
      }
    }
  } catch {}

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// AUTHORITATIVE MERGE: PREVIEW -> BROWSER ANILIST -> SERVER /META
// ─────────────────────────────────────────────────────────────────────────────

export interface ServerAnimeMetaPayload {
  anime: AnimeDetail;
  franchiseNodes?: FranchiseNode[];
  openedSeasonId?: string;
  tmdbSeasonMap?: Record<string, number>;
}

/**
 * Merges browser-direct AniList metadata and server `/api/anime/[id]/meta` cleanly:
 * - Server admin overrides (isHidden/isUpcoming/isUnavailable/customTags) always take precedence.
 * - Server curated franchiseNodes, seasons, tmdbId, tmdbSeasonMap, and logoUrl enrich browser data.
 * - Browser AniList confirmed English title, coverColor, idMal, startDate, studios, trailerId,
 *   nextAiringEpisode, and streamingEpisodes fill gaps when server edge hit Kitsu/Romaji fallbacks.
 */
export function mergeAnimeMetaSources(
  routeId: string,
  preview: AnimeDetail | null,
  browser: ClientAnimeMetaResult | null,
  server: ServerAnimeMetaPayload | null
): {
  anime: AnimeDetail;
  franchiseNodes: FranchiseNode[];
  openedSeasonId: string;
  tmdbSeasonMap?: Record<string, number>;
} | null {
  if (!server?.anime && !browser?.anime) {
    if (!preview) return null;
    return {
      anime: preview,
      franchiseNodes: [],
      openedSeasonId: routeId,
    };
  }

  const s = server?.anime || null;
  const b = browser?.anime || null;

  // Determine the best English-preferring title
  const pickTitle = (): { name: string; hasEnglishTitle: boolean } => {
    // Admin override or explicit curated English title from server
    if (s?.hasEnglishTitle && s.name && !isLikelyJapaneseText(s.name)) {
      return { name: s.name, hasEnglishTitle: true };
    }
    if (b?.hasEnglishTitle && b.name && !isLikelyJapaneseText(b.name)) {
      return { name: b.name, hasEnglishTitle: true };
    }
    const previewTitle = getSafeAnimeTitle(preview?.name || "");
    if (
      previewTitle &&
      !isLikelyJapaneseText(previewTitle) &&
      (preview?.hasEnglishTitle === true ||
        (s?.name && isLikelyJapaneseText(s.name)) ||
        (!s?.name && !b?.name))
    ) {
      return { name: previewTitle, hasEnglishTitle: true };
    }
    const fallbackName = getSafeAnimeTitle(s?.name || b?.name || previewTitle || "Anime");
    return {
      name: fallbackName,
      hasEnglishTitle: Boolean(s?.hasEnglishTitle || b?.hasEnglishTitle),
    };
  };

  const { name, hasEnglishTitle } = pickTitle();

  const cleanTotal = (val?: number | null): number | null =>
    typeof val === "number" && val > 0 && val !== 1500 ? val : null;

  const mergedTotalEpisodes =
    cleanTotal(s?.totalEpisodes) ??
    cleanTotal(b?.totalEpisodes) ??
    cleanTotal(preview?.totalEpisodes) ??
    null;

  // Prefer server curated seasons, or whichever of server vs browser has MORE seasons
  // (prevents a 1-item Kitsu fallback on CF Edge from wiping multi-season browser AniList relations!)
  const serverNodesForSeasons = Array.isArray(server?.franchiseNodes) ? server.franchiseNodes : [];
  const serverHasCurated = serverNodesForSeasons.some((n) => Boolean(n.curated));
  const serverSeasons = Array.isArray(s?.seasons) ? s.seasons : [];
  const browserSeasons = Array.isArray(b?.seasons) ? b.seasons : [];
  const rawSeasons =
    serverHasCurated && serverSeasons.length > 0
      ? serverSeasons
      : serverSeasons.length >= browserSeasons.length && serverSeasons.length > 0
      ? serverSeasons
      : browserSeasons.length > 0
      ? browserSeasons
      : serverSeasons;

  // Enrich chosen seasons with idMal/startDate/tmdbId from both server and browser
  const serverSeasonById = new Map<string, SeasonInfo>(
    serverSeasons.map((ss) => [String(ss.id), ss])
  );
  const browserSeasonById = new Map<string, SeasonInfo>(
    browserSeasons.map((bs) => [String(bs.id), bs])
  );
  const mergedSeasons: SeasonInfo[] = rawSeasons.map((season) => {
    const ss = serverSeasonById.get(String(season.id));
    const bs = browserSeasonById.get(String(season.id));
    const isMain = String(season.id) === String(s?.id || b?.id || routeId);
    const updatedName =
      isMain && hasEnglishTitle && (!season.name || isLikelyJapaneseText(season.name))
        ? name
        : season.name;
    return {
      ...season,
      name: updatedName,
      tmdbId: season.tmdbId ?? ss?.tmdbId ?? (isMain ? s?.tmdbId ?? null : null),
      tmdbSeasonNumber: season.tmdbSeasonNumber ?? ss?.tmdbSeasonNumber ?? null,
      episodeOffset: season.episodeOffset ?? ss?.episodeOffset ?? 0,
      idMal: season.idMal ?? ss?.idMal ?? bs?.idMal ?? (isMain && b?.idMal ? Number(b.idMal) : null),
      startDate: season.startDate ?? ss?.startDate ?? bs?.startDate ?? (isMain ? b?.startDate ?? null : null),
      totalEpisodes:
        cleanTotal(season.totalEpisodes) ??
        cleanTotal(ss?.totalEpisodes) ??
        cleanTotal(bs?.totalEpisodes) ??
        season.totalEpisodes ??
        0,
    };
  });

  const mergedAnime: AnimeDetail = {
    ...(preview || {}),
    ...(b || {}),
    ...(s || {}),
    id: String(s?.id || b?.id || preview?.id || routeId),
    idMal: s?.idMal || b?.idMal || preview?.idMal || null,
    name,
    hasEnglishTitle,
    jname: s?.jname || b?.jname || preview?.jname || null,
    poster: s?.poster || b?.poster || preview?.poster || "",
    bannerImage: s?.bannerImage || b?.bannerImage || preview?.bannerImage || null,
    backdrop: s?.backdrop || s?.bannerImage || b?.bannerImage || preview?.backdrop || null,
    logoUrl: s?.logoUrl || b?.logoUrl || null,
    description: s?.description || b?.description || preview?.description || "",
    type: s?.type || b?.type || preview?.type || "TV",
    format: s?.format || b?.format || preview?.format || "TV",
    rating: s?.rating || b?.rating || preview?.rating || null,
    score: s?.score || s?.rating || b?.score || b?.rating || null,
    status: s?.status || b?.status || preview?.status || null,
    genres:
      Array.isArray(s?.genres) && s.genres.length > 0
        ? s.genres
        : Array.isArray(b?.genres) && b.genres.length > 0
        ? b.genres
        : preview?.genres || [],
    totalEpisodes: mergedTotalEpisodes,
    seasons: mergedSeasons,
    season: s?.season || b?.season || preview?.season || null,
    seasonYear: s?.seasonYear || b?.seasonYear || preview?.seasonYear || null,
    openedSeasonId: s?.openedSeasonId || b?.openedSeasonId || routeId,
    tmdbId: s?.tmdbId ?? b?.tmdbId ?? null,
    duration: s?.duration || b?.duration || null,
    trailerId: s?.trailerId || b?.trailerId || null,
    nextAiringEpisode: s?.nextAiringEpisode || b?.nextAiringEpisode || null,
    popularity: s?.popularity ?? b?.popularity ?? null,
    studios:
      Array.isArray(s?.studios) && s.studios.length > 0
        ? s.studios
        : b?.studios || [],
    countryOfOrigin: s?.countryOfOrigin || b?.countryOfOrigin || null,
    startDate: s?.startDate || b?.startDate || null,
    endDate: s?.endDate || b?.endDate || null,
    coverColor: s?.coverColor || b?.coverColor || preview?.coverColor || null,
    streamingEpisodes: s?.streamingEpisodes || b?.streamingEpisodes || null,
    isHidden: Boolean(s?.isHidden),
    isUpcoming: Boolean(s?.isUpcoming || s?.status === "upcoming"),
    isUnavailable: Boolean(s?.isUnavailable || s?.status === "unavailable"),
    customTags: s?.customTags || preview?.customTags,
    _isPreviewSeed: false,
    _source: s ? "server-meta" : b?._source || "anilist-client",
  };

  // Pick richest franchiseNodes (server curated always wins over 1-hop browser relations)
  const serverNodes = Array.isArray(server?.franchiseNodes) ? server.franchiseNodes : [];
  const browserNodes = Array.isArray(browser?.franchiseNodes) ? browser.franchiseNodes : [];
  const hasCurated = serverNodes.some((n) => Boolean(n.curated));
  const rawNodes =
    hasCurated || serverNodes.length >= browserNodes.length ? serverNodes : browserNodes;

  const mergedNodes = rawNodes.map((n) => {
    const isMain = String(n.id) === String(mergedAnime.id) || String(n.id) === String(routeId);
    if (isMain && hasEnglishTitle && (!n.title || isLikelyJapaneseText(n.title))) {
      return { ...n, title: name };
    }
    return n;
  });

  return {
    anime: mergedAnime,
    franchiseNodes: mergedNodes,
    openedSeasonId: String(server?.openedSeasonId || mergedAnime.openedSeasonId || routeId),
    tmdbSeasonMap: server?.tmdbSeasonMap,
  };
}

/**
 * Strictly matches browser AniList `streamingEpisodes` by regex-parsed episode number
 * (NEVER positional `streaming[epNum - 1]`) to enrich episodes missing thumbnails/titles.
 */
export function enrichEpisodesWithStreamingBackup(
  episodes: Episode[],
  streamingEpisodes?: AniListStreamingEpisode[] | null
): Episode[] {
  if (!streamingEpisodes || streamingEpisodes.length === 0 || episodes.length === 0) {
    return episodes;
  }

  const byEpNum = new Map<number, { title: string | null; thumbnail: string | null }>();
  for (const stream of streamingEpisodes) {
    if (!stream?.title) continue;
    const match = stream.title.match(/\b(?:episode|ep\.?)\s*(\d+)\b/i);
    if (!match) continue;
    const num = parseInt(match[1], 10);
    if (Number.isNaN(num) || num <= 0 || byEpNum.has(num)) continue;
    const cleanedTitle = stream.title.replace(/^episode\s*\d+\s*[-:–—]\s*/i, "").trim() || null;
    byEpNum.set(num, {
      title: cleanedTitle,
      thumbnail: stream.thumbnail || null,
    });
  }

  if (byEpNum.size === 0) return episodes;

  let changed = false;
  const enriched = episodes.map((ep) => {
    const match = byEpNum.get(ep.episodeNum);
    if (!match) return ep;
    const needsTitle = !ep.title || ep.title === `Episode ${ep.episodeNum}`;
    const needsThumb = !ep.thumbnail;
    if (!needsTitle && !needsThumb) return ep;
    const nextTitle = needsTitle && match.title ? match.title : ep.title;
    const nextThumb = needsThumb && match.thumbnail ? match.thumbnail : ep.thumbnail;
    if (nextTitle === ep.title && nextThumb === ep.thumbnail) return ep;
    changed = true;
    return {
      ...ep,
      title: nextTitle,
      thumbnail: nextThumb,
      isPlaceholder: nextThumb || (nextTitle && nextTitle !== `Episode ${ep.episodeNum}`) ? false : ep.isPlaceholder,
    };
  });

  return changed ? enriched : episodes;
}
