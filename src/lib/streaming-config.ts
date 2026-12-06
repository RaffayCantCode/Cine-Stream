import { getDefaultMovieOrder } from "./streaming-fetch";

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
export const ANIME_SOURCE_KEYS: string[] = ["animeplay", "vidnest", "animepahe", "embedmaster", "vidsrc", "bingr"];

export const MOVIE_SOURCE_KEYS: string[] = getDefaultMovieOrder();

// Default tag per source when the admin has not overridden it.
// Movie/TV: 1=best (vidy), 2=best (embedmaster), 3=good (vidbolt), 4=good (vidrift), 5=ok (autoembed), 6=backup (vidsrc).
export const DEFAULT_TAGS: Record<SourceCategory, Record<string, SourceTag>> = {
  movie: {
    embedmaster: "best",
    vidy: "best",
    vidbolt: "good",
    vidrift: "good",
    autoembed: "ok",
    vidsrc: "backup",
  },
  anime: {
    animeplay: "recommended",
    vidnest: "best",
    animepahe: "good",
    embedmaster: "good",
    vidsrc: "stable",
    bingr: "backup",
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
    const hasExplicitVidy = byKey.has("vidy");
    if (!hasExplicitVidy) {
      // Legacy DB rows predating Vidy — enforce new default order & tags cleanly
      entries.forEach((entry, idx) => {
        entry.position = idx;
        entry.tag = defaults[entry.key] ?? entry.tag;
      });
    }
  }

  entries.sort((a, b) => a.position - b.position);

  if (category === "movie") {
    const vidyIdx = entries.findIndex((e) => e.key === "vidy");
    if (vidyIdx > 0) {
      const [vidy] = entries.splice(vidyIdx, 1);
      entries.unshift(vidy);
    }
    const emIdx = entries.findIndex((e) => e.key === "embedmaster");
    if (emIdx !== -1 && emIdx !== 1) {
      const [em] = entries.splice(emIdx, 1);
      entries.splice(1, 0, em);
    }
  }

  return entries.map(({ key, tag }) => ({ key, tag }));
}

// Client-side fetch with a short in-memory cache + in-flight deduplication to respect API request quotas.
let fetchCache: { ts: number; data: Record<SourceCategory, SourceConfigEntry[]> } | null = null;
let inflightConfigPromise: Promise<Record<SourceCategory, SourceConfigEntry[]>> | null = null;

export function clearSourceConfigCache(): void {
  fetchCache = null;
  inflightConfigPromise = null;
}

export function setSourceConfigCache(data: Record<SourceCategory, SourceConfigEntry[]>): void {
  fetchCache = { ts: Date.now(), data };
}

export async function fetchSourceConfig(forceFresh = false): Promise<Record<SourceCategory, SourceConfigEntry[]>> {
  if (!forceFresh && fetchCache && Date.now() - fetchCache.ts < 60_000) { // 1 minute client memory cache
    return fetchCache.data;
  }
  if (!forceFresh && inflightConfigPromise) {
    return inflightConfigPromise;
  }

  const task = (async (): Promise<Record<SourceCategory, SourceConfigEntry[]>> => {
    try {
      const url = `/api/stream/sources?t=${Date.now()}`;
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const data = json.data as Record<SourceCategory, SourceConfigEntry[]>;
          fetchCache = { ts: Date.now(), data };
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