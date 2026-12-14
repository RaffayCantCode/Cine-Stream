export const runtime = 'edge';
import { NextRequest } from "next/server";
import { tmdbFetch, cacheHeaders } from "@/lib/tmdb";
import { withEdgeCache } from "@/lib/edge-cache";

export const revalidate = 1800;

function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Deterministic hourly page selection so tmdbFetch's edge cache stays warm
 * across Worker isolates while still rotating discovery slices every hour.
 */
function pickHourlyPages(maxPage: number, offset = 0): string[] {
  const hourSlot = Math.floor(Date.now() / 3600000) + offset;
  const secondPage = (hourSlot % Math.max(maxPage - 1, 1)) + 2;
  return ["1", String(secondPage)];
}

function dedupeById<T extends { id?: number | string }>(items: T[]): T[] {
  const seen = new Map<number | string, T>();
  for (const item of items) {
    if (item?.id && !seen.has(item.id)) {
      seen.set(item.id, item);
    }
  }
  return Array.from(seen.values());
}

function compactHomeItem(item: any) {
  return {
    id: item?.id,
    title: item?.title,
    name: item?.name,
    overview: typeof item?.overview === "string" ? item.overview.slice(0, 260) : "",
    poster_path: item?.poster_path ?? null,
    backdrop_path: item?.backdrop_path ?? null,
    media_type: item?.media_type,
    release_date: item?.release_date,
    first_air_date: item?.first_air_date,
    vote_average: item?.vote_average,
    vote_count: item?.vote_count,
    original_language: item?.original_language,
    genre_ids: item?.genre_ids,
  };
}

export async function GET(request: NextRequest) {
  return withEdgeCache(request, { edgeTtlSeconds: 1800, browserTtlSeconds: 600 }, async () => {
  try {
    // Keep outbound TMDB fan-out compact (14 calls) and deterministic per hour
    // so Cloudflare Edge Cache stays warm across isolates.
    const movieDiscoverPages = pickHourlyPages(6, 0);
    const tvDiscoverPages = pickHourlyPages(6, 3);

    const [coreResults, movieDiscoverResults, tvDiscoverResults] = await Promise.all([
      Promise.allSettled([
        tmdbFetch("/trending/all/week", { page: "1", include_adult: "false" }),
        tmdbFetch("/movie/popular", { page: "1", include_adult: "false" }),
        tmdbFetch("/movie/now_playing", { page: "1", include_adult: "false" }),
        tmdbFetch("/tv/popular", { page: "1", include_adult: "false" }),
        tmdbFetch("/tv/on_the_air", { page: "1", include_adult: "false" }),
        tmdbFetch("/discover/movie", { page: "1", with_original_language: "ja", with_genres: "16", include_adult: "false" }),
        tmdbFetch("/discover/tv", { page: "1", with_original_language: "ja", with_genres: "16", include_adult: "false" }),
        tmdbFetch("/trending/movie/day", { page: "1", include_adult: "false" }),
        tmdbFetch("/trending/tv/day", { page: "1", include_adult: "false" }),
        tmdbFetch("/genre/movie/list"),
      ]),
      Promise.allSettled(
        movieDiscoverPages.map((page) =>
          tmdbFetch("/discover/movie", {
            sort_by: "vote_count.desc",
            "vote_count.gte": "1500",
            "vote_average.gte": "7.0",
            include_adult: "false",
            page,
          })
        )
      ),
      Promise.allSettled(
        tvDiscoverPages.map((page) =>
          tmdbFetch("/discover/tv", {
            sort_by: "vote_count.desc",
            "vote_count.gte": "800",
            "vote_average.gte": "7.4",
            include_adult: "false",
            page,
          })
        )
      ),
    ]);

    const extractResults = (res: PromiseSettledResult<unknown>): any[] => {
      if (res.status === "fulfilled" && res.value && typeof res.value === "object" && "results" in res.value) {
        return ((res.value as { results?: unknown[] }).results || []) as any[];
      }
      return [];
    };

    const excludeAnime = (items: any[]): any[] =>
      items.filter(
        (item) => !(item.original_language === "ja" && Array.isArray(item.genre_ids) && item.genre_ids.includes(16))
      );

    const excludeTvNonShows = (items: any[]): any[] =>
      items.filter(
        (item) =>
          !(item.original_language === "ja" && Array.isArray(item.genre_ids) && item.genre_ids.includes(16)) &&
          (!Array.isArray(item.genre_ids) || !item.genre_ids.includes(10763))
      );

    const popularMovies = dedupeById(excludeAnime(extractResults(coreResults[1]))).map(compactHomeItem);
    const popularTv = dedupeById(excludeTvNonShows(extractResults(coreResults[3]))).map(compactHomeItem);

    const allTimePopularMovies = shuffleArray(
      dedupeById(excludeAnime(movieDiscoverResults.flatMap(extractResults)))
    ).map(compactHomeItem);

    const allTimePopularTv = shuffleArray(
      dedupeById(excludeTvNonShows(tvDiscoverResults.flatMap(extractResults)))
    ).map(compactHomeItem);

    const genresRes = coreResults[9];
    const genres = (genresRes.status === "fulfilled" && genresRes.value && typeof genresRes.value === "object" && "genres" in genresRes.value)
      ? (genresRes.value as { genres?: unknown[] }).genres || []
      : [];

    return Response.json({
      trending: { results: extractResults(coreResults[0]).map(compactHomeItem) },
      popularMovies: { results: popularMovies },
      topRatedMovies: { results: allTimePopularMovies },
      nowPlaying: { results: excludeAnime(extractResults(coreResults[2])).map(compactHomeItem) },
      popularTv: { results: popularTv },
      topRatedTv: { results: allTimePopularTv },
      onTheAir: { results: excludeTvNonShows(extractResults(coreResults[4])).map(compactHomeItem) },
      animeMovies: { results: extractResults(coreResults[5]).map(compactHomeItem) },
      animeTv: { results: extractResults(coreResults[6]).map(compactHomeItem) },
      trendingMoviesToday: { results: excludeAnime(extractResults(coreResults[7])).map(compactHomeItem) },
      trendingTvToday: { results: excludeTvNonShows(extractResults(coreResults[8])).map(compactHomeItem) },
      genres: { genres },
    }, { headers: cacheHeaders(1800) });
  } catch (error) {
    console.error("[TMDB Home API Error]:", error);
    return Response.json({ error: "Failed to fetch home media" }, { status: 500 });
  }
  });
}

