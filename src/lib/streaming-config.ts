import { getDefaultMovieOrder, type StreamingSource } from "./streaming-fetch";

export const SOURCE_TAGS = [
  "best",
  "good",
  "ok",
  "recommended",
  "stable",
  "not_working",
  "backup",
] as const;

export type SourceTag = (typeof SOURCE_TAGS)[number];

export function isSourceTag(value: unknown): value is SourceTag {
  return typeof value === "string" && (SOURCE_TAGS as readonly string[]).includes(value);
}

export const SOURCE_TAG_LABELS: Record<SourceTag, string> = {
  best: "Best",
  good: "Good",
  ok: "Ok",
  recommended: "Recommended",
  stable: "Stable",
  not_working: "Not Working",
  backup: "Backup",
};

export const TAG_STYLES: Record<SourceTag, string> = {
  best: "bg-emerald-400/15 text-emerald-300 border-emerald-300/25",
  good: "bg-sky-400/15 text-sky-300 border-sky-300/25",
  ok: "bg-amber-400/15 text-amber-300 border-amber-300/25",
  recommended: "bg-violet-400/15 text-violet-300 border-violet-300/25",
  stable: "bg-violet-400/15 text-violet-300 border-violet-300/25",
  not_working: "bg-rose-400/15 text-rose-300 border-rose-300/25",
  backup: "bg-zinc-400/15 text-zinc-300 border-zinc-300/25",
};

export type SourceCategory = "movie" | "anime";

export interface SourceConfigEntry {
  key: string;
  tag: SourceTag;
}

// Default source order for anime (movies/TV order is derived from STREAMING_APIS
// in streaming-fetch.ts via getDefaultMovieOrder). Keep in sync with the
export const ANIME_SOURCE_KEYS: string[] = ["animeplay", "novuscloud", "yenime", "anisrc", "justplay", "embedmaster"];

export const MOVIE_SOURCE_KEYS: string[] = getDefaultMovieOrder();

// Default tag per source when the admin has not overridden it.
// Movie/TV: 1=best (vidy), 2=best (vidora), 3=good (cinezo), 4=good (vidarium), 5=good (vidbolt), 6=good (embedmaster).
export const DEFAULT_TAGS: Record<SourceCategory, Record<string, SourceTag>> = {
  movie: {
    vidy: "best",
    vidora: "best",
    cinezo: "good",
    vidarium: "good",
    vidbolt: "good",
    embedmaster: "good",
  },
  anime: {
    animeplay: "recommended",
    novuscloud: "best",
    yenime: "best",
    anisrc: "good",
    justplay: "good",
    embedmaster: "backup",
  },
};

export function defaultSourceOrder(category: SourceCategory): string[] {
  return category === "movie" ? MOVIE_SOURCE_KEYS : ANIME_SOURCE_KEYS;
}

// Merge stored overrides (category, sourceKey -> position, tag) with the
// hard-coded default order/tags. Returns the effective ordered list.
export function resolveSourceConfig(
  category: SourceCategory,
  rows: { sourceKey: string; position: number; tag: string }[]
): SourceConfigEntry[] {
  const baseKeys = defaultSourceOrder(category);
  const byKey = new Map(rows.map((r) => [r.sourceKey, r]));
  const defaults = DEFAULT_TAGS[category];

  const entries = baseKeys.map((key, index) => {
    // Legacy rows stored under vixsrc/vidlove/bingr carry over to the vidbolt slot.
    const row =
      byKey.get(key) ||
      (key === "vidbolt" ? byKey.get("vixsrc") || byKey.get("vidlove") || byKey.get("bingr") : undefined);
    return {
      key,
      tag: row && isSourceTag(row.tag) ? row.tag : (defaults[key] ?? "good"),
      position: row ? Number(row.position) || 0 : index,
    };
  });

  if (category === "movie") {
    const hasCurrentSet = byKey.has("cinezo") && byKey.has("vidarium") && byKey.has("vidbolt");
    if (!hasCurrentSet) {
      // Legacy DB rows predating VidBolt swap — adopt new default order & tags cleanly
      entries.forEach((entry, idx) => {
        entry.position = idx;
        entry.tag = defaults[entry.key] ?? entry.tag;
      });
    }
  } else if (category === "anime") {
    if (
      !byKey.has("novuscloud") ||
      !byKey.has("anisrc") ||
      !byKey.has("justplay") ||
      !byKey.has("yenime")
    ) {
      // Legacy DB rows predating dedicated anime sources — adopt new 6-source defaults cleanly
      entries.forEach((entry, idx) => {
        entry.position = idx;
        entry.tag = defaults[entry.key] ?? entry.tag;
      });
    }
  }

  entries.sort((a, b) => a.position - b.position);

  return entries.map(({ key, tag }) => ({ key, tag }));
}

/**
 * Single shared helper for ordering and tagging movie/TV streaming sources
 * according to the D1 admin source config (with legacy key normalization).
 */
export function orderMovieSources(
  baseSources: StreamingSource[],
  sourceConfig: SourceConfigEntry[] | null | undefined
): StreamingSource[] {
  if (!sourceConfig || sourceConfig.length === 0) {
    return baseSources.map((s, idx) => ({ ...s, name: `Source ${idx + 1}` }));
  }

  const byType = new Map(baseSources.map((s) => [s.type, s]));
  const ordered: StreamingSource[] = [];

  for (const entry of sourceConfig) {
    const key =
      entry.key === "vixsrc" || entry.key === "vidlove" || entry.key === "bingr"
        ? "vidbolt"
        : entry.key;
    const src = byType.get(key);
    if (src && !ordered.some((o) => o.type === src.type)) {
      ordered.push({
        ...src,
        tag: entry.tag,
        quality: (SOURCE_TAG_LABELS[entry.tag] as StreamingSource["quality"]) || src.quality,
      });
    }
  }

  for (const s of baseSources) {
    if (!ordered.some((o) => o.type === s.type)) {
      ordered.push(s);
    }
  }

  return ordered.map((s, index) => ({
    ...s,
    name: `Source ${index + 1}`,
  }));
}

// Client-side fetch with persistent localStorage cache + in-flight deduplication to save Worker quotas.
const SOURCE_CONFIG_STORAGE_KEY = "cs_stream_sources_v14";
const SOURCE_CONFIG_TTL_MS = 2 * 60_000; // 2 minutes fresh TTL so admin source changes propagate quickly
const SOURCE_CONFIG_STALE_MAX_MS = 24 * 60 * 60_000; // 24h stale-while-revalidate window for instant 0ms mount resolution
let fetchCache: { ts: number; data: Record<SourceCategory, SourceConfigEntry[]> } | null = null;
let inflightConfigPromise: Promise<Record<SourceCategory, SourceConfigEntry[]>> | null = null;

function readStoredSourceConfig(maxAgeMs = SOURCE_CONFIG_TTL_MS): { ts: number; data: Record<SourceCategory, SourceConfigEntry[]> } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SOURCE_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.ts === "number" && parsed.data && Date.now() - parsed.ts < maxAgeMs) {
      return parsed;
    }
  } catch {}
  return null;
}

/**
 * Synchronously peeks any in-memory or persisted source config on the client (stale-while-revalidate)
 * so watch pages resolve the right source in a single render pass without aborting an in-flight iframe.
 * Always call inside `useEffect` (never during SSR render) to keep hydration deterministic.
 */
export function peekCachedSourceConfig(): Record<SourceCategory, SourceConfigEntry[]> | null {
  if (fetchCache?.data) return fetchCache.data;
  const stored = readStoredSourceConfig(SOURCE_CONFIG_STALE_MAX_MS);
  return stored?.data || null;
}

function writeStoredSourceConfig(entry: { ts: number; data: Record<SourceCategory, SourceConfigEntry[]> }): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOURCE_CONFIG_STORAGE_KEY, JSON.stringify(entry));
  } catch {}
}

export function clearSourceConfigCache(): void {
  fetchCache = null;
  inflightConfigPromise = null;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(SOURCE_CONFIG_STORAGE_KEY);
    } catch {}
  }
}

export function setSourceConfigCache(data: Record<SourceCategory, SourceConfigEntry[]>): void {
  const entry = { ts: Date.now(), data };
  fetchCache = entry;
  writeStoredSourceConfig(entry);
}

export async function fetchSourceConfig(forceFresh = false): Promise<Record<SourceCategory, SourceConfigEntry[]>> {
  if (!forceFresh && fetchCache && Date.now() - fetchCache.ts < SOURCE_CONFIG_TTL_MS) {
    return fetchCache.data;
  }
  if (!forceFresh) {
    const stored = readStoredSourceConfig();
    if (stored) {
      fetchCache = stored;
      return stored.data;
    }
  }
  if (!forceFresh && inflightConfigPromise) {
    return inflightConfigPromise;
  }

  const task = (async (): Promise<Record<SourceCategory, SourceConfigEntry[]>> => {
    try {
      // Only bust CDN cache when explicitly forced (e.g., after Admin Panel edits)
      const url = forceFresh ? `/api/stream/sources?t=${Date.now()}` : `/api/stream/sources`;
      const res = await fetch(url, forceFresh ? { cache: "no-store" } : undefined);
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const data = json.data as Record<SourceCategory, SourceConfigEntry[]>;
          const entry = { ts: Date.now(), data };
          fetchCache = entry;
          writeStoredSourceConfig(entry);
          return data;
        }
      }
    } catch {}
    return {
      movie: resolveSourceConfig("movie", []),
      anime: resolveSourceConfig("anime", []),
    };
  })().finally(() => {
    if (inflightConfigPromise === task) {
      inflightConfigPromise = null;
    }
  });

  inflightConfigPromise = task;
  return task;
}