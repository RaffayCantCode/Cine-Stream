const TMDB_BASE = "https://api.themoviedb.org/3";

export function cacheHeaders(ttlSeconds = 86400): HeadersInit {
  const browserMaxAge = Math.min(Math.max(Math.floor(ttlSeconds / 4), 1800), 86400);
  return {
    "Cache-Control": `public, max-age=${browserMaxAge}, s-maxage=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 2}`,
    "CDN-Cache-Control": `public, max-age=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 2}`,
    "Cloudflare-CDN-Cache-Control": `public, max-age=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 2}`,
    "Surrogate-Control": `public, max-age=${ttlSeconds}`,
  };
}

// Hardcoded blocklist for IDs that TMDB fails to flag as adult
const BLOCKED_TMDB_IDS = [
  95897, // Overflow (Hentai)
  112239, // Redo of Healer
  35688, // Yosuga no Sora
  39599, // High School DxD
  98116, // Interspecies Reviewers
];

const ADULT_KEYWORDS = [
  "porn", "adult", "erotic", "sex", "nude", "nudity", "explicit",
  "hardcore", "softcore", "xxx", "nsfw",
  "onlyfans", "camgirl", "webcam", "striptease", "burlesque", "erotica",
  "masturbation", "orgy", "bdsm", "fetish", "provocative", "seduction",
  "taboo", "playboy", "18+", "r18", "adults only", "mature audience",
  "sensual", "lust", "passion", "naked", "escort", "gigolo", "swinger",
  "swingers", "erotique", "erotico", "erotism", "strip", "pleasure",
  "affair", "mistress", "adultery", "intercourse", "fetishism", "hentai",
  "eroticism", "eroticas", "camshow", "sensuality", "erotisme", "orgasm",
  "kamasutra", "voyeur", "seduce", "seduced", "seduction",
  "sexual",
  "gay", "lesbian", "homosexual", "bisexual", "lgbt", "lgbtq",
  "transgender", "tranny",
  "shemale", "crossdress",
  "bondage", "dominatrix", "domination", "submission",
  "intimate", "forbidden", "temptation", "desire",
  "topless", "bottomless",
  "pornografia", "erotismo",
  "adulto", "adulta", "sexually",
];

// Single pre-compiled regex avoids allocating lowercased strings and scanning 55+
// keywords per item on every TMDB list response (~280 items per /home call).
const ADULT_KEYWORD_REGEX = new RegExp(
  ADULT_KEYWORDS.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
  "i"
);

function getTmdbToken(): string {
  const token = process.env.TMDB_API_KEY;
  if (!token || token === "") {
    return "";
  }
  return token.trim();
}

function isTmdbReadAccessToken(token: string): boolean {
  return token.startsWith("ey");
}

// NOTE: No module-level Map cache here — it is wiped on every Cloudflare Pages
// cold start. CDN caching is handled by `next: { revalidate }` on fetch calls.

const inFlightTmdb = new Map<string, Promise<unknown>>();
const tmdbMemoryCache = new Map<string, { data: unknown; timestamp: number }>();
const TMDB_MEM_CACHE_TTL = 15 * 60 * 1000; // 15 minutes

/**
 * Cheap path check for endpoints that return a paginated `results` array.
 * Only those need the admin hidden-overrides lookup, so we avoid an extra DB
 * query for plain detail requests.
 */
function likelyReturnsResults(path: string): boolean {
  return (
    path.includes("/discover/") ||
    path.includes("/search/") ||
    path.includes("/trending/") ||
    path.includes("/recommendations") ||
    path.includes("/similar") ||
    path.includes("/popular") ||
    path.includes("/top_rated") ||
    path.includes("/now_playing") ||
    path.includes("/upcoming") ||
    path.includes("/airing_today") ||
    path.includes("/on_the_air") ||
    path.startsWith("/collection/") ||
    path.startsWith("/person/") ||
    path.startsWith("/keyword/") ||
    path.startsWith("/company/") ||
    path.startsWith("/network/")
  );
}

export async function tmdbFetch(
  path: string,
  params?: Record<string, string>,
  options?: { noCache?: boolean; allowFuture?: boolean }
): Promise<unknown> {
  try {
    const isSearch = path.includes("/search/");
    const isVideos = path.endsWith("/videos");
    const allowFuture = Boolean(
      options?.allowFuture ||
        path.includes("/upcoming") ||
        path.includes("/on_the_air") ||
        path.includes("/airing_today") ||
        params?.["primary_release_date.gte"] ||
        params?.["release_date.gte"] ||
        params?.["air_date.gte"] ||
        params?.["first_air_date.gte"]
    );
    const token = getTmdbToken();
    if (!token) {
      console.warn(`[TMDB] TMDB_API_KEY is not set`);
      return null;
    }

    const url = new URL(`${TMDB_BASE}${path}`);
    url.searchParams.set("include_adult", "false");
    if (!isTmdbReadAccessToken(token)) {
      url.searchParams.set("api_key", token);
    }
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, value);
        }
      }
    }

    const fullUrl = url.toString();
    if (!options?.noCache) {
      const cached = tmdbMemoryCache.get(fullUrl);
      if (cached && Date.now() - cached.timestamp < TMDB_MEM_CACHE_TTL) {
        return cached.data;
      }
      if (inFlightTmdb.has(fullUrl)) {
        return await inFlightTmdb.get(fullUrl);
      }
    }

    // Dynamic cache times (in seconds) based on path type
    let revalidate = 3600; // default 1 hour (keeps trending/discover/lists fresh)
    if (path.includes("/genre/") || path.includes("/configuration")) {
      revalidate = 86400 * 14; // 14 days (static reference data)
    } else if (path.includes("/search/")) {
      revalidate = 1800; // 30 minutes (fast repeat searches, picks up new drops quickly)
    } else if (
      path === "/tv/popular" ||
      path === "/tv/on_the_air" ||
      path === "/tv/airing_today" ||
      path === "/tv/top_rated" ||
      path === "/movie/popular" ||
      path === "/movie/now_playing" ||
      path === "/movie/top_rated" ||
      path.includes("/season/") ||
      path.startsWith("/tv/")
    ) {
      revalidate = 3600; // 1 hour (new shows, new seasons, and airing lists)
    } else if (path.startsWith("/movie/")) {
      revalidate = 21600; // 6 hours
    }

    const fetchOptions: RequestInit = {
      headers: {
        ...(isTmdbReadAccessToken(token) ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 CineStream/1.0",
      },
      ...(options?.noCache
        ? { cache: "no-store" as RequestCache }
        : { next: { revalidate } }),
    };

    // The in-memory map above only lives for one isolate. Cloudflare's Cache
    // API is shared between isolates/requests, so a cold instance can reuse a
    // response another instance already fetched. Guarded so Node/local dev
    // (where `caches.default` does not exist) simply skips this layer.
    const edgeCaches = (globalThis as unknown as {
      caches?: { default?: Cache };
    }).caches;
    const edgeCache =
      !options?.noCache && edgeCaches?.default ? edgeCaches.default : null;
    const edgeCacheKey = edgeCache
      ? new Request(
          `${fullUrl}${fullUrl.includes("?") ? "&" : "?"}_csf=${isVideos ? "v" : isSearch ? "s" : allowFuture ? "f" : "d"}`,
          { method: "GET" }
        )
      : null;

    // Start the admin hidden-override lookup together with the TMDB request.
    // These used to run sequentially, so every cold list request paid the DB
    // round-trip *after* the network call had already finished.
    const overridesPromise =
      !options?.noCache && likelyReturnsResults(path)
        ? import("@/lib/media-overrides")
            .then(async (mod) => ({
              hiddenSet: await mod.getHiddenMediaSet(),
              isHidden: mod.isMediaItemHidden,
            }))
            .catch(() => null)
        : null;

    const fetchPromise = (async () => {
      let filtered: any = null;
      let hitEdgeCache = false;

      if (edgeCache && edgeCacheKey) {
        try {
          const hit = await edgeCache.match(edgeCacheKey);
          if (hit) {
            filtered = await hit.json();
            hitEdgeCache = true;
          }
        } catch {}
      }

      if (!hitEdgeCache) {
        const res = await fetch(fullUrl, {
          ...fetchOptions,
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) {
          console.warn(`[TMDB] fetch failed (${res.status}): ${fullUrl}`);
          return null;
        }

        const rawData = await res.json();
        filtered = isVideos ? rawData : filterTmdbResponse(rawData, isSearch, allowFuture);

        if (edgeCache && edgeCacheKey && filtered) {
          try {
            await edgeCache.put(
              edgeCacheKey,
              new Response(JSON.stringify(filtered), {
                headers: {
                  "Content-Type": "application/json",
                  "Cache-Control": `public, max-age=${revalidate}`,
                },
              })
            );
          } catch {}
        }
      }

      // Filter out any Movie or TV show marked as "hidden" in admin overrides
      if (
        filtered &&
        typeof filtered === "object" &&
        "results" in filtered &&
        Array.isArray(filtered.results) &&
        overridesPromise
      ) {
        const overrides = await overridesPromise;
        if (overrides && overrides.hiddenSet.size > 0) {
          filtered.results = filtered.results.filter(
            (item: any) => !overrides.isHidden(item, overrides.hiddenSet)
          );
        }
      }

      if (filtered && !options?.noCache) {
        if (tmdbMemoryCache.size > 500) {
          const firstKey = tmdbMemoryCache.keys().next().value;
          if (firstKey !== undefined) tmdbMemoryCache.delete(firstKey);
        }
        tmdbMemoryCache.set(fullUrl, { data: filtered, timestamp: Date.now() });
      }

      return filtered;
    })();

    if (!options?.noCache) {
      inFlightTmdb.set(fullUrl, fetchPromise);
      fetchPromise.finally(() => inFlightTmdb.delete(fullUrl));
    }

    return await fetchPromise;
  } catch (err) {
    console.warn(`[TMDB] tmdbFetch failed for path ${path}:`, err);
    return null;
  }
}



export interface TmdbEpisodeData {
  seasonNum: number;
  episodeNum: number;
  title: string;
  thumbnail: string | null;
  description: string | null;
  vote_average?: number;
  runtime?: number;
  air_date?: string | null;
}

export interface TmdbSeason {
  id: number;
  season_number: number;
  name: string;
  overview?: string;
  episodes: TmdbEpisodeData[];
}

// Titles whose colon / punctuation is an integral part of the base name and must NOT be truncated at ":"
const PROTECTED_COLON_PREFIX_RE =
  /^(?:re:\s*\S+|86:\s*eighty-?six|kaguya-sama:\s*love\s+is\s+war|steins;\s*gate|fate\/stay\s+night|fate\/zero|fate\/apocrypha|fate\/grand\s+order|fate\/strange\s+fake|dr\.\s*stone|d\.gray-man|psycho-pass)/i;

function stripSeasonSuffixes(title: string): string {
  return (title || "")
    .replace(/\s*\((?:tv|movie|ova|special|ona|\d{4})\)\s*$/i, "")
    .replace(/\s+(?:[0-9]+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b.*$/i, "")
    .replace(/\s+[0-9]+(?:st|nd|rd|th)\s*(?:[-–—&]\s*[0-9]+(?:st|nd|rd|th)\s+)?stage\b.*$/i, "")
    .replace(/\s+season\s+[0-9]+\b.*$/i, "")
    .replace(/\s+s[0-9]+\b.*$/i, "")
    .replace(/\s+part\s+[0-9]+\b.*$/i, "")
    .replace(/\s+cour\s+[0-9]+\b.*$/i, "")
    .replace(/\s+stage\s+[0-9]+\b.*$/i, "")
    .replace(/\s+(?:the\s+)?final\s+season\b.*$/i, "")
    .replace(/\s+第\s*[0-9]+\s*期.*$/g, "")
    .trim();
}

export function getCleanBaseTitle(title: string): string {
  let base = stripSeasonSuffixes(title);
  if (!base) return (title || "").trim();

  // Protect colon/punctuation-integral titles (Re:Zero, 86: Eighty-Six, Kaguya-sama: Love Is War, Steins;Gate, Fate/stay night)
  const protectedMatch = base.match(PROTECTED_COLON_PREFIX_RE);
  if (protectedMatch) {
    return protectedMatch[0].trim();
  }

  // Split on subtitle separators only when the leading segment is a substantial standalone title
  const dashParts = base.split(/\s+[-–—]\s+/);
  if (dashParts.length > 1 && dashParts[0].trim().length >= 4) {
    base = dashParts[0].trim();
  }

  const colonParts = base.split(/:\s+|：\s*/);
  if (colonParts.length > 1) {
    const firstPart = colonParts[0].trim();
    if (firstPart.length >= 4 && !/^\d+$/.test(firstPart) && !/^re$/i.test(firstPart)) {
      base = firstPart;
    }
  }

  return base;
}

function normalizeName(s: string): string[] {
  const stopWords = new Set(["the", "a", "an", "of", "and", "in", "to", "for", "with", "on", "at", "by", "is", "das", "der", "die", "el", "la", "le", "les"]);
  return s.toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .split(/\s+/)
    .filter(w => w.length > 0 && !stopWords.has(w));
}

function nameMatches(searchName: string, tmdbName: string): boolean {
  const words = normalizeName(searchName);
  if (words.length === 0) return true;
  const tmdbWords = normalizeName(tmdbName);
  if (tmdbWords.length === 0) return true;

  const tmdbWordsSet = new Set(tmdbWords);
  const matched = words.filter(w => tmdbWordsSet.has(w)).length;
  
  const minLength = Math.min(words.length, tmdbWords.length);
  const ratio = matched / minLength;
  return ratio >= 0.75;
}

function showNameMatches(query: string, show: any): boolean {
  if (!show) return false;
  if (show.name && nameMatches(query, show.name)) return true;
  if (show.original_name && nameMatches(query, show.original_name)) return true;
  return false;
}

export async function searchTmdbShow(name: string, year?: number): Promise<number | null> {
  try {
    const strippedFull = stripSeasonSuffixes(name);
    const baseTitle = getCleanBaseTitle(name);
    const queries: string[] = [strippedFull, baseTitle, name];
    const words = baseTitle.replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).filter(Boolean);
    if (words.length >= 5) {
      queries.push(words.slice(0, 3).join(" "));
      queries.push(words.slice(-3).join(" "));
    }
    const seenQ = new Set<string>();
    let results: any[] = [];
    let queryUsed = "";

    for (const query of queries) {
      if (!query) continue;
      const cleanQuery = query.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
      if (!cleanQuery || seenQ.has(cleanQuery.toLowerCase())) continue;
      seenQ.add(cleanQuery.toLowerCase());

      const params: Record<string, string> = { query: cleanQuery, language: "en-US" };
      const data = await tmdbFetch("/search/tv", params) as { results?: any[] };
      if (data?.results?.length) {
        // Keep searching if this query only returned live-action (non-animation) results
        const animHits = data.results.filter((r: any) => Array.isArray(r.genre_ids) && r.genre_ids.includes(16));
        if (animHits.length > 0) {
          results = animHits;
          queryUsed = query;
          break;
        }
      }
    }

    // Strictly require Animation (genre ID 16) so obscure anime NEVER match random live-action TV shows
    if (results.length === 0) return null;

    const japaneseResults = results.filter((r: any) => r.original_language === "ja");
    // Allow non-Japanese animation (e.g. Donghua zh/cn, Korean ko) ONLY when it still has genre 16
    const candidatePool = japaneseResults.length > 0 ? japaneseResults : results;

    // Pass 1: animation name match + year match (±1 year)
    for (const show of candidatePool) {
      if (!showNameMatches(queryUsed, show)) continue;
      if (year) {
        const showYear = show.first_air_date ? parseInt(show.first_air_date.slice(0, 4), 10) : 0;
        if (showYear && Math.abs(showYear - year) <= 1) {
          return show.id;
        }
      } else {
        return show.id;
      }
    }

    // Pass 2: animation name match only (relax year — e.g., sequel season starting years after S1)
    for (const show of candidatePool) {
      if (showNameMatches(queryUsed, show)) {
        return show.id;
      }
    }

    // Pass 3 intentionally removed: never fall back to non-animation / live-action TV shows.
    return null;
  } catch {
    return null;
  }
}

export async function searchTmdbMovie(name: string, year?: number): Promise<number | null> {
  try {
    const strippedFull = stripSeasonSuffixes(name);
    const baseTitle = getCleanBaseTitle(name);
    const queries = [strippedFull, baseTitle, name];
    const seenQ = new Set<string>();
    let results: any[] = [];
    let queryUsed = "";

    for (const query of queries) {
      if (!query) continue;
      const cleanQuery = query.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
      if (!cleanQuery || seenQ.has(cleanQuery.toLowerCase())) continue;
      seenQ.add(cleanQuery.toLowerCase());

      const params: Record<string, string> = { query: cleanQuery, language: "en-US" };
      const data = await tmdbFetch("/search/movie", params) as { results?: any[] };
      if (data?.results?.length) {
        const animHits = data.results.filter((r: any) => Array.isArray(r.genre_ids) && r.genre_ids.includes(16));
        if (animHits.length > 0) {
          results = animHits;
          queryUsed = query;
          break;
        }
      }
    }

    if (results.length === 0) return null;

    const japaneseResults = results.filter((r: any) => r.original_language === "ja");
    const candidatePool = japaneseResults.length > 0 ? japaneseResults : results;

    const movieNameMatches = (movie: any) =>
      (movie.title && nameMatches(queryUsed, movie.title)) ||
      (movie.original_title && nameMatches(queryUsed, movie.original_title));

    // Pass 1: title match + year match
    for (const movie of candidatePool) {
      if (!movieNameMatches(movie)) continue;
      if (year) {
        const movieYear = movie.release_date ? parseInt(movie.release_date.slice(0, 4), 10) : 0;
        if (movieYear && Math.abs(movieYear - year) <= 1) {
          return movie.id;
        }
      } else {
        return movie.id;
      }
    }

    // Pass 2: title match only
    for (const movie of candidatePool) {
      if (movieNameMatches(movie)) {
        return movie.id;
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Fetch TMDB episode data for a given show and list of season numbers.
 * Returns a map keyed by "seasonNum-episodeNum".
 */
export async function fetchTmdbEpisodeData(
  tmdbId: number,
  seasonNumbers: number[]
): Promise<Map<string, TmdbEpisodeData>> {
  const episodeMap = new Map<string, TmdbEpisodeData>();
  const sortedSeasons = [...seasonNumbers].sort((a, b) => a - b);

  const seasonResults = await Promise.allSettled(
    sortedSeasons.map(async (seasonNum) => {
      try {
        const data = await tmdbFetch(`/tv/${tmdbId}/season/${seasonNum}`) as {
          episodes?: {
            episode_number: number;
            name: string;
            overview: string | null;
            still_path: string | null;
            vote_average?: number;
            runtime?: number;
            air_date?: string | null;
          }[];
        };
        return { seasonNum, episodes: data?.episodes || [] };
      } catch {
        return { seasonNum, episodes: [] };
      }
    })
  );

  let absoluteEpCounter = 0;
  for (const res of seasonResults) {
    if (res.status === "fulfilled") {
      const { seasonNum, episodes } = res.value;
      episodes.forEach((ep, index) => {
        absoluteEpCounter += 1;
        const key = `${seasonNum}-${ep.episode_number}`;
        const val: TmdbEpisodeData = {
          seasonNum,
          episodeNum: ep.episode_number,
          title: ep.name || "",
          thumbnail: ep.still_path
            ? `https://image.tmdb.org/t/p/w500${ep.still_path}`
            : null,
          description: ep.overview || null,
          vote_average: ep.vote_average,
          runtime: ep.runtime,
          air_date: ep.air_date || null,
        };
        episodeMap.set(key, val);
        episodeMap.set(`${seasonNum}-rel-${index + 1}`, val);
        episodeMap.set(`abs-${absoluteEpCounter}`, val);
      });
    }
  }

  return episodeMap;
}

/**
 * Fetch a full TMDB season (with overview + episodes) for a TV show.
 * Returns null if the season doesn't exist.
 */
export async function fetchTmdbSeason(
  tmdbId: number,
  seasonNumber: number
): Promise<TmdbSeason | null> {
  try {
    const data = await tmdbFetch(`/tv/${tmdbId}/season/${seasonNumber}`) as {
      id: number;
      season_number: number;
      name: string;
      overview?: string;
      episodes?: {
        episode_number: number;
        name: string;
        overview: string | null;
        still_path: string | null;
        vote_average?: number;
        runtime?: number;
      }[];
    };

    return {
      id: data.id,
      season_number: data.season_number,
      name: data.name,
      overview: data.overview,
      episodes: (data.episodes || []).map((ep) => ({
        seasonNum: data.season_number,
        episodeNum: ep.episode_number,
        title: ep.name || "",
        thumbnail: ep.still_path
          ? `https://image.tmdb.org/t/p/w500${ep.still_path}`
          : null,
        description: ep.overview || null,
        vote_average: ep.vote_average,
        runtime: ep.runtime,
      })),
    };
  } catch {
    return null;
  }
}

export function filterTmdbResponse(
  data: unknown,
  isSearch: boolean = false,
  allowFuture: boolean = false
): unknown {
  if (!data || typeof data !== "object" || !("results" in data)) {
    return data;
  }

  const response = data as { results?: unknown[] };
  if (!Array.isArray(response.results)) {
    return data;
  }

  const todayStr = new Date().toISOString().slice(0, 10);

  return {
    ...response,
    results: response.results.filter((item) => {
      if (!item || typeof item !== "object") return false;
      const media = item as {
        id?: number;
        adult?: boolean;
        title?: string;
        name?: string;
        overview?: string;
        poster_path?: string | null;
        backdrop_path?: string | null;
        profile_path?: string | null;
        release_date?: string;
        first_air_date?: string;
      };

      if (!media.poster_path && !media.backdrop_path && !media.profile_path) return false;

      // Bypass content filters if this is a search request
      if (isSearch) return true;

      if (media.adult === true) return false;
      if (media.id && BLOCKED_TMDB_IDS.includes(media.id)) return false;

      // Whitelist "Obsession" (2026) to prevent false positives (its overview contains the word "desire")
      const isObsession2026 = media.title === "Obsession" && (media.release_date || "").startsWith("2026");

      if (!isObsession2026) {
        if (
          (media.title && ADULT_KEYWORD_REGEX.test(media.title)) ||
          (media.name && ADULT_KEYWORD_REGEX.test(media.name)) ||
          (media.overview && ADULT_KEYWORD_REGEX.test(media.overview))
        ) {
          return false;
        }
      }

      if (!allowFuture) {
        const releaseStr = media.release_date || media.first_air_date;
        if (releaseStr) {
          const datePart = releaseStr.slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(datePart) && datePart > todayStr) {
            return false;
          }
        }
      }

      return true;
    }),
  };
}
