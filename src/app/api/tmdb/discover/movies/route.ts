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
  const releaseDateGte = searchParams.get("releaseDateGte");
  const releaseDateLte = searchParams.get("releaseDateLte");
  const maxRuntime = searchParams.get("maxRuntime");
  const minRuntime = searchParams.get("minRuntime");
  const withCompanies = searchParams.get("withCompanies");
  // Per-provider monetization override (defaults to "flatrate")
  const monetizationTypes = searchParams.get("monetizationTypes") || "flatrate";

  // Map generic "release_date" sort to TMDB's movie-specific "primary_release_date"
  if (sortBy === "release_date.desc") sortBy = "primary_release_date.desc";
  if (sortBy === "release_date.asc") sortBy = "primary_release_date.asc";

  const params: Record<string, string> = { sort_by: sortBy, page };
  if (genreId) params.with_genres = genreId;
  if (withCompanies) params.with_companies = withCompanies;
  if (minVote) params["vote_average.gte"] = minVote;
  if (year) params.primary_release_year = year;
  if (country) params.with_origin_country = country;
  if (releaseDateGte) params["primary_release_date.gte"] = releaseDateGte;
  if (releaseDateLte) params["primary_release_date.lte"] = releaseDateLte;
  if (maxRuntime) params["with_runtime.lte"] = maxRuntime;
  if (minRuntime) params["with_runtime.gte"] = minRuntime;

  // Ensure Top Rated shows genuinely acclaimed movies instead of 1-vote obscure entries
  if (sortBy === "vote_average.desc") {
    params["vote_count.gte"] = "250";
  } else if (sortBy === "primary_release_date.desc" && !releaseDateLte && !releaseDateGte) {
    params["primary_release_date.lte"] = new Date().toISOString().split("T")[0];
    params["vote_count.gte"] = "20";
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

  try {
    const data = await tmdbFetch("/discover/movie", {
      ...params,
      include_adult: "false",
    }, { noCache: false });
    return Response.json(data, { headers: cacheHeaders(3600) });
  } catch (error) {
    return Response.json({ error: "Failed to discover movies" }, { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
  });
}
