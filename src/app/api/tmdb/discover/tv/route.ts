export const runtime = 'edge';
export const dynamic = "force-dynamic";
import { NextRequest } from "next/server";
import { tmdbFetch, cacheHeaders } from "@/lib/tmdb";

import { withEdgeCache } from "@/lib/edge-cache";
export async function GET(request: NextRequest) {
  return withEdgeCache(request, { edgeTtlSeconds: 3600, browserTtlSeconds: 900 }, async () => {
  const searchParams = request.nextUrl.searchParams;
  const genreId = searchParams.get("genreId");
  let sortBy = searchParams.get("sortBy") || "popularity.desc";
  const page = searchParams.get("page") || "1";
  const withProviders = searchParams.get("withProviders");
  const watchRegion = searchParams.get("watchRegion");
  const minVote = searchParams.get("minVote");
  const year = searchParams.get("year");
  const country = searchParams.get("country");
  const airDateGte = searchParams.get("airDateGte");
  const airDateLte = searchParams.get("airDateLte");
  const maxRuntime = searchParams.get("maxRuntime");
  const minRuntime = searchParams.get("minRuntime");
  const withCompanies = searchParams.get("withCompanies");
  const withNetworks = searchParams.get("withNetworks");
  // Per-provider monetization override (defaults to "flatrate")
  const monetizationTypes = searchParams.get("monetizationTypes") || "flatrate";

  // Map generic "release_date" sort to TMDB's tv-specific "first_air_date"
  if (sortBy === "release_date.desc") sortBy = "first_air_date.desc";
  if (sortBy === "release_date.asc") sortBy = "first_air_date.asc";

  const params: Record<string, string> = { sort_by: sortBy, page };
  if (genreId) params.with_genres = genreId;
  if (withCompanies) params.with_companies = withCompanies;
  if (withNetworks) params.with_networks = withNetworks;
  if (minVote) params["vote_average.gte"] = minVote;
  if (year) params.first_air_date_year = year;
  if (country) params.with_origin_country = country;
  if (airDateGte) params["first_air_date.gte"] = airDateGte;
  if (airDateLte) params["first_air_date.lte"] = airDateLte;
  if (maxRuntime) params["with_runtime.lte"] = maxRuntime;
  if (minRuntime) params["with_runtime.gte"] = minRuntime;

  // Ensure Top Rated shows genuinely acclaimed TV series instead of 1-vote obscure entries
  if (sortBy === "vote_average.desc") {
    params["vote_count.gte"] = "150";
  } else if (sortBy === "first_air_date.desc" && !airDateLte && !airDateGte) {
    params["first_air_date.lte"] = new Date().toISOString().split("T")[0];
    params["vote_count.gte"] = "15";
  }

  if (withProviders) {
    params.with_watch_providers = withProviders;
    params.watch_region = watchRegion || "US";
    params.with_watch_monetization_types = monetizationTypes;
  }

  // Exclude anime: TMDB keyword 210024 = "anime" (authoritative classification)
  // Also exclude Japanese-language Animation (genre 16) as a secondary signal
  // for titles not yet tagged with the keyword. Western animation is unaffected
  // because it is typically English-language.
  params.without_keywords = "210024";
  params.without_original_language = "ja";

  // Exclude news channels / broadcasts (TMDB genre 10763)
  params.without_genres = "10763";

  try {
    const data = await tmdbFetch("/discover/tv", params, { noCache: false }) as any;
    if (data?.results && Array.isArray(data.results)) {
      data.results = data.results.filter(
        (item: any) => !Array.isArray(item.genre_ids) || !item.genre_ids.includes(10763)
      );
    }
    return Response.json(data, { headers: cacheHeaders(3600) });
  } catch (error) {
    return Response.json({ error: "Failed to discover TV shows" }, { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
  });
}
