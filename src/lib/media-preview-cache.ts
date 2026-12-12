import { fetchJson, peekCachedJson } from "@/lib/utils";

/**
 * Tiny store + prefetch helper for the card data the user just hovered/clicked.
 *
 * Caches card preview data synchronously so `loading.tsx` can paint real
 * artwork immediately, AND starts fetching the real Movie/TV API details (and
 * initial TV season) in the background so `MovieClient` / `TvClient` opens
 * straight into full content with zero waterfall wait.
 */

export type PreviewMediaType = "movie" | "tv";

export interface MediaPreview {
  id: string;
  mediaType: PreviewMediaType;
  title: string;
  overview: string;
  backdropPath: string | null;
  posterPath: string | null;
  voteAverage: number | null;
  releaseDate: string | null;
}

const KEY_PREFIX = "cinestream_media_preview_";
const MAX_AGE_MS = 30 * 60 * 1000;
const PREFETCH_COOLDOWN_MS = 2 * 60 * 1000;
const prefetchedAt = new Map<string, number>();

function previewKey(mediaType: PreviewMediaType, id: string): string {
  return `${KEY_PREFIX}${mediaType}_${id}`;
}

export function cacheMediaPreview(
  item: {
    id?: number | string;
    title?: string;
    name?: string;
    overview?: string;
    backdrop_path?: string | null;
    poster_path?: string | null;
    vote_average?: number;
    release_date?: string;
    first_air_date?: string;
  },
  mediaType: PreviewMediaType
): void {
  if (typeof window === "undefined" || item?.id === undefined || item?.id === null) {
    return;
  }

  try {
    const preview: MediaPreview = {
      id: String(item.id),
      mediaType,
      title: item.title || item.name || "",
      overview: item.overview || "",
      backdropPath: item.backdrop_path || null,
      posterPath: item.poster_path || null,
      voteAverage:
        typeof item.vote_average === "number" ? item.vote_average : null,
      releaseDate: item.release_date || item.first_air_date || null,
    };
    window.sessionStorage.setItem(
      previewKey(mediaType, preview.id),
      JSON.stringify({ preview, at: Date.now() })
    );
  } catch {}
}

export function getMediaPreview(
  mediaType: PreviewMediaType,
  id: string | number
): MediaPreview | null {
  if (typeof window === "undefined" || !id) return null;

  try {
    const raw = window.sessionStorage.getItem(previewKey(mediaType, String(id)));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { preview?: MediaPreview; at?: number };
    if (
      !parsed?.preview ||
      typeof parsed.at !== "number" ||
      Date.now() - parsed.at > MAX_AGE_MS
    ) {
      return null;
    }
    return parsed.preview;
  } catch {
    return null;
  }
}

function resolveSavedTvSeason(id: string): number {
  if (typeof window === "undefined" || !id) return 1;
  try {
    const activeRaw = localStorage.getItem("cinestream_active_tv_show");
    if (activeRaw) {
      const parsed = JSON.parse(activeRaw);
      if (String(parsed?.id) === id && Number(parsed?.season) > 0) {
        return Number(parsed.season);
      }
    }
    const cwRaw = localStorage.getItem("cinestream_cw_cache");
    if (cwRaw) {
      const cw = JSON.parse(cwRaw);
      const found = (cw?.items || []).find(
        (it: any) => String(it.mediaId) === id && it.mediaType === "tv"
      );
      if (found?.season && Number(found.season) > 0) {
        return Number(found.season);
      }
    }
  } catch {}
  return 1;
}

function warmImageUrl(url: string | null): void {
  if (!url || typeof window === "undefined") return;
  const img = new window.Image();
  img.decoding = "async";
  img.src = url;
}

/**
 * Prefetch full Movie or TV detail API payloads (plus active TV season) and
 * full-quality hero artwork on card hover/pointerDown/focus so detail pages
 * open instantaneously without waiting on a post-mount network waterfall.
 */
export function prefetchMediaDetails(
  mediaType: PreviewMediaType,
  id: string | number,
  item?: {
    id?: number | string;
    title?: string;
    name?: string;
    overview?: string;
    backdrop_path?: string | null;
    poster_path?: string | null;
    vote_average?: number;
    release_date?: string;
    first_air_date?: string;
  }
): void {
  if (typeof window === "undefined" || !id) return;
  const cleanId = String(id).trim();
  if (!cleanId) return;

  if (item) {
    cacheMediaPreview(item, mediaType);
    if (item.backdrop_path) {
      warmImageUrl(
        item.backdrop_path.startsWith("http")
          ? item.backdrop_path
          : `https://image.tmdb.org/t/p/w1280${item.backdrop_path.startsWith("/") ? item.backdrop_path : `/${item.backdrop_path}`}`
      );
    }
    if (item.poster_path) {
      warmImageUrl(
        item.poster_path.startsWith("http")
          ? item.poster_path
          : `https://image.tmdb.org/t/p/w500${item.poster_path.startsWith("/") ? item.poster_path : `/${item.poster_path}`}`
      );
    }
  }

  const key = `${mediaType}:${cleanId}`;
  const now = Date.now();
  const last = prefetchedAt.get(key) || 0;
  if (now - last < PREFETCH_COOLDOWN_MS) return;
  prefetchedAt.set(key, now);

  if (mediaType === "movie") {
    const url = `/api/tmdb/movie/${encodeURIComponent(cleanId)}`;
    if (!peekCachedJson(url)) {
      void fetchJson(url).catch(() => {
        prefetchedAt.delete(key);
      });
    }
    return;
  }

  const showUrl = `/api/tmdb/tv/${encodeURIComponent(cleanId)}`;
  const seasonNum = resolveSavedTvSeason(cleanId);
  const seasonUrl = `/api/tmdb/tv/${encodeURIComponent(cleanId)}/season/${seasonNum}`;

  if (!peekCachedJson(showUrl)) {
    void fetchJson(showUrl).catch(() => {
      prefetchedAt.delete(key);
    });
  }
  if (!peekCachedJson(seasonUrl)) {
    void fetchJson(seasonUrl).catch(() => {});
  }
}
