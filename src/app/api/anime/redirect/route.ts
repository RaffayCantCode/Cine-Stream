export const dynamic = 'force-dynamic';
export const runtime = 'edge';
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const tmdbId = request.nextUrl.searchParams.get("tmdbId")?.trim();
  const rawType = request.nextUrl.searchParams.get("type");
  const type = rawType === "movie" ? "movie" : "tv";
  const title = request.nextUrl.searchParams.get("title")?.trim().slice(0, 200) || "";
  const autoplay = request.nextUrl.searchParams.get("autoplay");

  // Validate tmdbId is strictly numeric to prevent open redirects and query injection
  if (!tmdbId || !/^\d+$/.test(tmdbId)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  try {
    // Try to get AniList ID from AniZip
    const aniZipRes = await fetch(`https://api.ani.zip/mappings?themoviedb_id=${encodeURIComponent(tmdbId)}`);
    if (aniZipRes.ok) {
      const data = await aniZipRes.json();
      const anilistId = data?.mappings?.anilist_id;
      if (anilistId && /^\d+$/.test(String(anilistId))) {
        return NextResponse.redirect(new URL(`/anime/${anilistId}${autoplay ? '?autoplay=1' : ''}`, request.url));
      }
    }

    // Fallback: search by title via AniList GraphQL
    if (title) {
      const searchRes = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          query: `query ($search: String) { Media(search: $search, type: ANIME) { id } }`,
          variables: { search: title },
        }),
      });
      if (searchRes.ok) {
        const data = await searchRes.json();
        const firstId = data?.data?.Media?.id;
        if (firstId && /^\d+$/.test(String(firstId))) {
          return NextResponse.redirect(new URL(`/anime/${firstId}${autoplay ? '?autoplay=1' : ''}`, request.url));
        }
      }
    }
  } catch (e) {
    console.error("Redirect error", e);
  }

  // Ultimate fallback, just go to the TMDB page
  return NextResponse.redirect(new URL(`/${type}/${tmdbId}${autoplay ? '?autoplay=1' : ''}`, request.url));
}
