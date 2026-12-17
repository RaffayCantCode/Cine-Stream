import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const REMOVED_PATHS = new Set([
  "/movie/940009",
  "/movie/1457866",
  "/watch/movie/940009",
  "/watch/movie/1457866",
]);

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname.replace(/\/+$/, "");

  if (REMOVED_PATHS.has(pathname)) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "CDN-Cache-Control": "no-store",
        "Cloudflare-CDN-Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/movie/940009",
    "/movie/1457866",
    "/watch/movie/940009",
    "/watch/movie/1457866",
  ],
};
