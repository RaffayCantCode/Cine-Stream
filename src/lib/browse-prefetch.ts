import { fetchJson } from "@/lib/utils";

export type BrowseKind = "movies" | "tv";

/**
 * Movie/TV browse pages randomise their starting TMDB page so visitors see a
 * different slice of the catalogue. Picking a *new* page on every mount made
 * every visit a guaranteed cold TMDB request (and a cache miss), which is what
 * made repeated navigation feel slow.
 *
 * Keeping the chosen page for the lifetime of the tab keeps the product
 * behaviour (a fresh random slice per session) while letting the normal
 * fetchJson session cache serve the page instantly on every later visit.
 */
const START_PAGE_KEY_PREFIX = "cinestream_browse_start_page_";
// Keep random start pages bounded so Cloudflare CDN cache stays hot (>90% hit rate)
const MAX_START_PAGE = 12;

export function getBrowseStartPage(kind: BrowseKind): number {
  if (typeof window === "undefined") return 1;

  const key = `${START_PAGE_KEY_PREFIX}${kind}`;
  try {
    const saved = Number(window.sessionStorage.getItem(key));
    if (Number.isInteger(saved) && saved >= 1 && saved <= MAX_START_PAGE) {
      return saved;
    }
    const next = Math.floor(Math.random() * MAX_START_PAGE) + 1;
    window.sessionStorage.setItem(key, String(next));
    return next;
  } catch {
    return Math.floor(Math.random() * MAX_START_PAGE) + 1;
  }
}

/**
 * URL used for the default first request of each browse page.
 * IMPORTANT: Parameter order (`page` then `sortBy`) MUST match
 * `buildMovieDiscoverParams` / `buildTvDiscoverParams` so `fetchJson`'s
 * URL-based cache key hits 100% of the time.
 */
export function getBrowsePageUrl(kind: BrowseKind, page: number): string {
  const endpoint =
    kind === "movies"
      ? "/api/tmdb/discover/movies"
      : "/api/tmdb/discover/tv";
  return `${endpoint}?page=${page}&sortBy=popularity.desc`;
}

export function getAnimeBrowseStartPage(): number {
  if (typeof window === "undefined") return 1;
  try {
    let s = window.sessionStorage.getItem("sv_anime_browse_page");
    if (!s) {
      s = String(Math.floor(Math.random() * 10) + 1);
      window.sessionStorage.setItem("sv_anime_browse_page", s);
    }
    return parseInt(s, 10) || 1;
  } catch {
    return 1;
  }
}

export function prefetchAnimeBrowse(): void {
  if (typeof window === "undefined") return;
  const page = getAnimeBrowseStartPage();
  void import("@/lib/anilist-client")
    .then(({ fetchClientAnime }) => fetchClientAnime("popular", page, "", ""))
    .catch(() => {});
}

/**
 * Warm the exact request the browse page is about to make. Called on
 * hover/focus/touch of the Movies, TV, and Anime nav links so the response
 * is usually already cached by the time the route mounts.
 */
export function prefetchBrowse(kind: BrowseKind): void {
  if (typeof window === "undefined") return;
  const page = getBrowseStartPage(kind);
  // fetchJson dedupes in-flight requests and stores the result in its
  // session cache, so repeated hovers cost nothing.
  void fetchJson(getBrowsePageUrl(kind, page)).catch(() => {});
  // Warm the genre chips as well; this endpoint is cached for 24h.
  void fetchJson(
    kind === "movies" ? "/api/tmdb/genres/movies" : "/api/tmdb/genres/tv"
  ).catch(() => {});
}

export function prefetchBrowseRoute(href: string): void {
  if (href === "/browse/movies") {
    prefetchBrowse("movies");
  } else if (href === "/browse/tv") {
    prefetchBrowse("tv");
  } else if (href === "/anime") {
    prefetchAnimeBrowse();
  }
}

type RoutePrefetch = (href: string) => void;

let primaryRoutePrefetchScheduled = false;

/**
 * Warm the actual routes (RSC payload + page JS) for Movies and TV once per
 * session.
 *
 * The desktop nav links only mount while the menu capsule is open, so Next's
 * automatic <Link> prefetch never sees them — every first click used to wait
 * for the route payload before the page could open. Prefetching on mount
 * removes that wait and lets the browse pages paint immediately.
 *
 * Skipped on save-data / 2G connections, where the extra downloads would cost
 * more than they save.
 */
export function prefetchPrimaryBrowseRoutes(_prefetch: RoutePrefetch): void {
  // Intentionally disabled automatic mount-time prefetching of 6 routes to save
  // Cloudflare Worker request quotas; routes warm on hover/click intent instead.
  primaryRoutePrefetchScheduled = true;
}

let primaryPrefetchScheduled = false;

export function prefetchPrimaryBrowse(_pathname?: string | null): void {
  // Intentionally disabled automatic mount-time TMDB/AniList fan-out so landing
  // on the site doesn't burn 4+ Worker requests before the user navigates.
  primaryPrefetchScheduled = true;
}
