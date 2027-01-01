export const runtime = 'edge';
import { NextRequest, NextResponse } from "next/server";
import { withEdgeCache } from "@/lib/edge-cache";
import {
  getMangaTrending,
  getPopularManhwa,
  getPopularManga,
  getLatestMangaUpdates,
  searchManga,
  getMangaDetails,
  getMangaChapters,
  getChapterPages,
  findAlternativeMangaCover,
} from "@/lib/manga-fetch";

function jsonWithCache(data: any, sMaxAge = 1800, staleWhileRevalidate = 86400, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": `public, s-maxage=${sMaxAge}, stale-while-revalidate=${staleWhileRevalidate}`,
    },
  });
}

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ route: string[] }> }
) {
  return withEdgeCache(request, { edgeTtlSeconds: 1800, browserTtlSeconds: 300 }, async () => {
  try {
    const params = await props.params;
    const route = params?.route || [];
    const action = route[0];
    const searchParams = request.nextUrl.searchParams;

    if (!action) {
      return jsonWithCache({ success: true, items: [] }, 60);
    }

  if (action === "trending") {
    try {
      const limit = parseInt(searchParams.get("limit") || "24", 10);
      const items = await getMangaTrending(limit);
      return jsonWithCache({ success: true, items }, 1800);
    } catch (err: any) {
      console.error("[API/Manga] trending error:", err);
      return jsonWithCache({ success: true, items: [] }, 60);
    }
  }

  if (action === "manhwa") {
    try {
      const limit = parseInt(searchParams.get("limit") || "24", 10);
      const items = await getPopularManhwa(limit);
      return jsonWithCache({ success: true, items }, 1800);
    } catch (err: any) {
      console.error("[API/Manga] manhwa error:", err);
      return jsonWithCache({ success: true, items: [] }, 60);
    }
  }

  if (action === "manga" || action === "popular-manga") {
    try {
      const limit = parseInt(searchParams.get("limit") || "24", 10);
      const items = await getPopularManga(limit);
      return jsonWithCache({ success: true, items }, 1800);
    } catch (err: any) {
      console.error("[API/Manga] popular manga error:", err);
      return jsonWithCache({ success: true, items: [] }, 60);
    }
  }

  if (action === "latest") {
    try {
      const limit = parseInt(searchParams.get("limit") || "24", 10);
      const items = await getLatestMangaUpdates(limit);
      return jsonWithCache({ success: true, items }, 1800);
    } catch (err: any) {
      console.error("[API/Manga] latest error:", err);
      return jsonWithCache({ success: true, items: [] }, 60);
    }
  }

  if (action === "search") {
    try {
      const query = searchParams.get("q") || "";
      const type = (searchParams.get("type") || "all") as any;
      const limit = parseInt(searchParams.get("limit") || "24", 10);
      const offset = parseInt(searchParams.get("offset") || "0", 10);
      const sortBy = (searchParams.get("sortBy") || "followedCount") as any;
      const genreId = searchParams.get("genreId") || undefined;
      const genreName = searchParams.get("genreName") || undefined;

      const data = await searchManga(query, { type, limit, offset, sortBy, genreId, genreName });
      return jsonWithCache({ success: true, ...data }, 1200);
    } catch (err: any) {
      console.error("[API/Manga] search error:", err);
      return jsonWithCache({ success: true, items: [], total: 0 }, 60);
    }
  }

  if (action === "cover-fallback") {
    try {
      const title = searchParams.get("title") || "";
      const excludeSource = searchParams.get("excludeSource") || undefined;
      if (!title.trim()) {
        return jsonWithCache({ success: false, coverUrl: null }, 300);
      }
      const coverUrl = await findAlternativeMangaCover(title, excludeSource);
      return jsonWithCache({ success: Boolean(coverUrl), coverUrl }, coverUrl ? 3600 : 120);
    } catch (err: any) {
      console.error("[API/Manga] cover-fallback error:", err);
      return jsonWithCache({ success: false, coverUrl: null }, 60);
    }
  }

  if (action === "details" && route[1]) {
    try {
      const id = route[1];
      const titleHint = searchParams.get("title") || undefined;
      const item = await getMangaDetails(id, titleHint);
      if (!item) {
        return NextResponse.json({ success: false, error: "Manga not found" }, { status: 404 });
      }
      const lowerTags = (item.tags || []).map((t) => t.toLowerCase());
      if (
        lowerTags.some((t) => t.includes("manhwa") || t.includes("webtoon") || t.includes("korean")) ||
        /infinite mage|solo leveling|raeliana|duke's mansion|tower of god|god of high school|lookism/i.test(item.title) ||
        item.id.startsWith("asura-")
      ) {
        item.type = "manhwa";
      } else if (lowerTags.some((t) => t.includes("manhua") || t.includes("chinese"))) {
        item.type = "manhua";
      }
      return jsonWithCache({ success: true, item }, 1800);
    } catch (err: any) {
      console.error("[API/Manga] details error:", err);
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }
  }

  if (action === "chapters" && route[1]) {
    try {
      const id = route[1];
      const order = (searchParams.get("order") || "asc") as "asc" | "desc";
      const limit = parseInt(searchParams.get("limit") || "500", 10);
      const offset = parseInt(searchParams.get("offset") || "0", 10);
      const titleHint = searchParams.get("title") || undefined;

      const data = await getMangaChapters(id, { order, limit, offset, title: titleHint });
      return jsonWithCache({ success: true, ...data }, 900);
    } catch (err: any) {
      console.error("[API/Manga] chapters error:", err);
      return jsonWithCache({ success: true, chapters: [], total: 0 }, 60);
    }
  }

  if (action === "chapter" && route[1]) {
    try {
      const chapterId = route[1];
      const mangaTitle = searchParams.get("title") || undefined;
      const chapterNumber = searchParams.get("ch") || undefined;
      const data = await getChapterPages(chapterId, mangaTitle, chapterNumber);
      if (!data) {
        return NextResponse.json({ success: false, error: "Chapter pages not found" }, { status: 404 });
      }
      return jsonWithCache({ success: true, ...data }, 1800);
    } catch (err: any) {
      console.error("[API/Manga] chapter error:", err);
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }
  }

  return NextResponse.json({ success: false, error: "Invalid action" }, { status: 400 });
  } catch (outerErr: any) {
    console.error("[API/Manga] Outer GET error:", outerErr);
    return NextResponse.json(
      { success: true, items: [] },
      { headers: { "Cache-Control": "no-store", "X-Cache-Bypass": "1" } }
    );
  }
  });
}
