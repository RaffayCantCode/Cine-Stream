"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import type { SeasonInfo } from "@/lib/anime-fetch";
import { fetchJson, getRecommendationReason } from "@/lib/utils";
import {
  buildPaletteFromColor,
  buildPaletteFromSeed,
  getCachedCoverPalette,
  setCachedCoverPalette,
  resolveAnimeCoverPalette,
  type CoverPalette,
} from "@/lib/cover-palette";
import {
  ANIME_API_VERSION,
  animeEpisodesCacheKey,
  animeMetaCacheKey,
  animeMetaUrl,
  getAnimePreview,
} from "@/lib/anime-cache";
import {
  fetchClientAniListMeta,
  fetchClientFallbackMeta,
  mergeAnimeMetaSources,
  enrichEpisodesWithStreamingBackup,
  formatStartDateIso,
  getSafeAnimeTitle,
  getSafeAnimeDescription,
  isLikelyJapaneseText,
  isNumericAniListId,
  safeSessionSet,
  type AnimeDetail,
  type ClientAnimeMetaResult,
  type Episode,
  type FranchiseNode,
  type SeasonLoadHints,
  type ServerAnimeMetaPayload,
} from "@/lib/anime-client-meta";
import { resolveTargetSeasonIdForAnime } from "./useAnimeProgress";

// ─────────────────────────────────────────────────────────────────────────────
// SESSION CACHE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

interface CachedAnimeMetaResult {
  anime: AnimeDetail;
  franchiseNodes: FranchiseNode[];
  openedSeasonId: string;
  tmdbSeasonMap?: Record<string, number>;
  fromInitialData?: boolean;
}

interface CachedSeasonEpisodes {
  episodes: Episode[];
  seasonOverview: string | null;
  totalEpisodes?: number | null;
  isPaginated?: boolean;
  rangeStart?: number;
  rangeEnd?: number;
}

const FRANCHISE_CACHE = new Map<string, FranchiseNode[]>();

function readCachedAnimeMeta(id: string, initialData?: any): CachedAnimeMetaResult | null {
  if (!id) return null;
  if (initialData?.id && !initialData?._isPreviewSeed) {
    const nodes = Array.isArray(initialData.franchiseNodes) ? initialData.franchiseNodes : [];
    const anime = initialData as AnimeDetail;
    const openedSeasonId = resolveTargetSeasonIdForAnime(
      id,
      anime,
      initialData.openedSeasonId,
      initialData.tmdbSeasonMap,
      nodes
    );
    return {
      anime,
      franchiseNodes: nodes,
      openedSeasonId,
      tmdbSeasonMap: initialData.tmdbSeasonMap,
      fromInitialData: true,
    };
  }

  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(animeMetaCacheKey(id));
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p?.success || !p?.data?.anime || p.data.anime?._isPreviewSeed) return null;
    if (p._cachedAt) {
      const age = Date.now() - p._cachedAt;
      const maxAge = (p.data.anime?.status || "").toUpperCase().includes("RELEASING")
        ? 30 * 60 * 1000
        : 2 * 60 * 60 * 1000;
      if (age >= maxAge) {
        sessionStorage.removeItem(animeMetaCacheKey(id));
        return null;
      }
    }
    const anime = p.data.anime as AnimeDetail;
    const nodes = Array.isArray(p.data.franchiseNodes) ? p.data.franchiseNodes : [];
    const openedSeasonId = resolveTargetSeasonIdForAnime(
      id,
      anime,
      p.data.openedSeasonId,
      p.data.tmdbSeasonMap,
      nodes
    );
    return {
      anime,
      franchiseNodes: nodes,
      openedSeasonId,
      tmdbSeasonMap: p.data.tmdbSeasonMap,
    };
  } catch {
    return null;
  }
}

function readCachedSeasonEpisodes(id: string, seasonId: string): CachedSeasonEpisodes | null {
  if (typeof window === "undefined" || !id || !seasonId) return null;
  try {
    const key = animeEpisodesCacheKey(id, seasonId);
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p?.episodes?.length && p._cachedAt) {
      const age = Date.now() - p._cachedAt;
      const maxAge = (p.status || "").toUpperCase().includes("RELEASING")
        ? 2 * 60 * 1000
        : 5 * 60 * 1000;
      if (age < maxAge) {
        return {
          episodes: p.episodes as Episode[],
          seasonOverview: p.seasonOverview || null,
          totalEpisodes:
            typeof p.totalEpisodes === "number" && p.totalEpisodes > 0 && p.totalEpisodes !== 1500
              ? p.totalEpisodes
              : null,
          isPaginated: Boolean(p.isPaginated),
          rangeStart: typeof p.rangeStart === "number" ? p.rangeStart : 1,
          rangeEnd: typeof p.rangeEnd === "number" ? p.rangeEnd : p.episodes.length,
        };
      }
      sessionStorage.removeItem(key);
    }
  } catch {}
  return null;
}

async function fetchServerMeta(
  id: string,
  signal?: AbortSignal
): Promise<{ payload: ServerAnimeMetaPayload | null; isHidden: boolean }> {
  const timeoutCtrl = new AbortController();
  const onOuterAbort = () => timeoutCtrl.abort();
  if (signal) {
    if (signal.aborted) return { payload: null, isHidden: false };
    signal.addEventListener("abort", onOuterAbort, { once: true });
  }
  const timer =
    typeof window !== "undefined"
      ? window.setTimeout(() => timeoutCtrl.abort(), 6500)
      : null;
  try {
    const res = await fetch(animeMetaUrl(id), {
      signal: timeoutCtrl.signal,
      headers: { Accept: "application/json" },
    });
    const json = await res.json().catch(() => null);
    if (res.status === 404 && json?.error === "Anime is unavailable") {
      return { payload: null, isHidden: true };
    }
    if (res.ok && json?.success && json?.data?.anime) {
      return {
        payload: {
          anime: json.data.anime as AnimeDetail,
          franchiseNodes: Array.isArray(json.data.franchiseNodes) ? json.data.franchiseNodes : [],
          openedSeasonId: json.data.openedSeasonId,
          tmdbSeasonMap: json.data.tmdbSeasonMap,
        },
        isHidden: Boolean(json.data.anime?.isHidden),
      };
    }
    return { payload: null, isHidden: false };
  } catch {
    return { payload: null, isHidden: false };
  } finally {
    if (timer !== null) window.clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onOuterAbort);
  }
}

function scheduleIdle(fn: () => void, delayMs = 180): () => void {
  if (typeof window === "undefined") return () => {};
  const ric = (window as any).requestIdleCallback as
    | ((cb: () => void, opts?: { timeout: number }) => number)
    | undefined;
  const cic = (window as any).cancelIdleCallback as ((handle: number) => void) | undefined;
  if (typeof ric === "function") {
    const handle = ric(fn, { timeout: Math.max(delayMs, 350) });
    return () => {
      if (typeof cic === "function") cic(handle);
    };
  }
  const timer = window.setTimeout(fn, delayMs);
  return () => window.clearTimeout(timer);
}

// ─────────────────────────────────────────────────────────────────────────────
// HOOK: useAnimeData
// ─────────────────────────────────────────────────────────────────────────────

export function useAnimeData(id: string, initialData?: any | null) {
  // Synchronous Frame-1 snapshot: cached full meta -> preview seed -> null
  const initSnapshotRef = useRef<{
    id: string;
    meta: CachedAnimeMetaResult | null;
    preview: AnimeDetail | null;
    targetSeasonId: string;
    episodesData: CachedSeasonEpisodes | null;
    palette: CoverPalette;
  } | null>(null);

  if (!initSnapshotRef.current || initSnapshotRef.current.id !== id) {
    const meta = readCachedAnimeMeta(id, initialData);
    const preview = (!meta?.anime && typeof window !== "undefined" ? getAnimePreview(id) : null) as AnimeDetail | null;
    const seedAnime = meta?.anime || preview || null;
    const metaNodes = meta?.franchiseNodes?.length
      ? meta.franchiseNodes
      : initialData?.franchiseNodes || [];
    const targetSeasonId = resolveTargetSeasonIdForAnime(
      id,
      seedAnime,
      meta?.openedSeasonId ?? initialData?.openedSeasonId,
      meta?.tmdbSeasonMap ?? initialData?.tmdbSeasonMap,
      metaNodes
    );
    const episodesData =
      typeof window !== "undefined" && id
        ? readCachedSeasonEpisodes(id, targetSeasonId)
        : null;
    const palette =
      (typeof window !== "undefined" && id ? getCachedCoverPalette(id) : null) ||
      buildPaletteFromColor(seedAnime?.coverColor) ||
      buildPaletteFromSeed(`${id}|${seedAnime?.name || ""}`);

    initSnapshotRef.current = {
      id,
      meta,
      preview,
      targetSeasonId,
      episodesData,
      palette,
    };
  }

  const mountSnap = initSnapshotRef.current;

  const [anime, setAnime] = useState<AnimeDetail | null>(
    () => mountSnap.meta?.anime || mountSnap.preview || null
  );
  const [error, setError] = useState<string | null>(null);
  const [isHiddenOverride, setIsHiddenOverride] = useState(false);

  const [franchiseNodes, setFranchiseNodes] = useState<FranchiseNode[]>(() => {
    const nodes = mountSnap.meta?.franchiseNodes;
    if (nodes && nodes.length > 1) return nodes;
    if (initialData?.franchiseNodes?.length > 1) return initialData.franchiseNodes;
    return [];
  });
  const [currentSeasonId, setCurrentSeasonId] = useState<string>(
    () => mountSnap.targetSeasonId || id
  );
  const [episodes, setEpisodes] = useState<Episode[]>(
    () => mountSnap.episodesData?.episodes || []
  );
  const [episodesLoading, setEpisodesLoading] = useState<boolean>(
    () => !mountSnap.episodesData?.episodes?.length
  );
  const [seasonOverview, setSeasonOverview] = useState<string | null>(
    () => mountSnap.episodesData?.seasonOverview || null
  );
  const [seasonTotalEpisodes, setSeasonTotalEpisodes] = useState<number | null>(() => {
    const fromEps = mountSnap.episodesData?.totalEpisodes;
    if (fromEps && fromEps > 0 && fromEps !== 1500) return fromEps;
    const metaTot = (mountSnap.meta?.anime || mountSnap.preview)?.totalEpisodes;
    if (metaTot && metaTot > 0 && metaTot !== 1500) return metaTot;
    return null;
  });
  const [rangeLoading, setRangeLoading] = useState(false);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const [coverPalette, setCoverPalette] = useState<CoverPalette>(() => mountSnap.palette);

  // Refs for race-free async coordination
  const animeRef = useRef<AnimeDetail | null>(anime);
  const franchiseNodesRef = useRef<FranchiseNode[]>(franchiseNodes);
  const animeStatusRef = useRef<string | null>(anime?.status || null);
  const episodeRequestRef = useRef(0);
  const episodeAbortRef = useRef<AbortController | null>(null);
  const loadedSeasonIdsRef = useRef<Set<string>>(
    new Set(
      mountSnap.episodesData?.episodes?.length
        ? [String(mountSnap.targetSeasonId || id)]
        : []
    )
  );
  const loadedRangesRef = useRef<Set<string>>(
    new Set(
      mountSnap.episodesData?.isPaginated && mountSnap.episodesData?.episodes?.length
        ? [
            `${String(mountSnap.targetSeasonId || id)}:${mountSnap.episodesData.rangeStart || 1}-${
              mountSnap.episodesData.rangeEnd || mountSnap.episodesData.episodes.length
            }`,
          ]
        : []
    )
  );
  const inFlightRangesRef = useRef<Set<string>>(new Set());
  const lastEpisodeHintsSigRef = useRef<string>("");
  const prevRouteIdRef = useRef<string | null>(null);
  const watchOrderFetchedForRef = useRef<string | null>(null);
  const recsFetchedForRef = useRef<string | null>(null);

  useEffect(() => {
    animeRef.current = anime;
    animeStatusRef.current = anime?.status || null;
  }, [anime]);

  useEffect(() => {
    franchiseNodesRef.current = franchiseNodes;
  }, [franchiseNodes]);

  useEffect(() => () => {
    episodeAbortRef.current?.abort();
  }, []);

  // Derived season/title info
  const seasons = useMemo(() => anime?.seasons || [], [anime]);

  const currentSeason = useMemo(
    () => seasons.find((s) => String(s.id) === String(currentSeasonId)) || null,
    [seasons, currentSeasonId]
  );

  const currentSeasonInfo = useMemo(() => {
    const target = String(currentSeasonId || "").trim();
    if (!target) return null;
    const fromSeasonDirect = seasons.find((s) => String(s.id) === target);
    if (fromSeasonDirect) return fromSeasonDirect;
    const fromNodesDirect = franchiseNodes.find((n) => String(n.id) === target);
    if (fromNodesDirect) return fromNodesDirect;
    const fromSeasonMal = seasons.find((s) => s.idMal && String(s.idMal) === target);
    if (fromSeasonMal) return fromSeasonMal;
    const fromNodesMal = franchiseNodes.find((n) => n.idMal && String(n.idMal) === target);
    if (fromNodesMal) return fromNodesMal;
    return null;
  }, [seasons, franchiseNodes, currentSeasonId]);

  const currentSeasonNumber = useMemo(() => {
    const s = currentSeasonInfo || currentSeason;
    if (!s) return 1;
    if ((s as any).tmdbSeasonNumber && (s as any).tmdbSeasonNumber > 0) {
      return (s as any).tmdbSeasonNumber;
    }
    const sLabel = getSafeAnimeTitle((s as any).seasonLabel);
    const labelMatch = sLabel.match(/season\s*(\d+)/i);
    if (labelMatch) return parseInt(labelMatch[1], 10);
    const sName = getSafeAnimeTitle((s as any).name || (s as any).title);
    const nameMatch = sName.match(/season\s*(\d+)/i);
    if (nameMatch) return parseInt(nameMatch[1], 10);
    const idx = seasons.findIndex((item) => String(item.id) === String(currentSeasonId));
    if (idx >= 0) return idx + 1;
    return 1;
  }, [currentSeasonInfo, currentSeason, seasons, currentSeasonId]);

  // ── LOAD SEASON EPISODES (race-free via requestId + AbortController) ──────
  const loadSeasonEpisodes = useCallback(
    async (seasonId: string, force = false, hints: SeasonLoadHints = {}) => {
      if (!id || !seasonId) return;

      const meta = animeRef.current;
      const nodes = franchiseNodesRef.current;
      const matchingSeason =
        meta?.seasons?.find((s) => String(s.id) === String(seasonId)) ||
        (initialData?.seasons || []).find((s: any) => String(s.id) === String(seasonId)) ||
        nodes.find((n) => String(n.id) === String(seasonId));

      const effectiveTmdbId = hints.tmdbId ?? (matchingSeason as any)?.tmdbId ?? meta?.tmdbId ?? null;
      const effectiveTmdbSeason =
        hints.tmdbSeason ?? (matchingSeason as any)?.tmdbSeasonNumber ?? null;
      const effectiveOffset = hints.episodeOffset ?? (matchingSeason as any)?.episodeOffset ?? 0;
      const hintsSig = `${seasonId}|${effectiveTmdbId ?? ""}|${effectiveTmdbSeason ?? ""}|${effectiveOffset ?? 0}`;

      if (!force && loadedSeasonIdsRef.current.has(seasonId) && lastEpisodeHintsSigRef.current === hintsSig) {
        setEpisodesLoading(false);
        return;
      }

      const preUpcoming = Boolean(
        hints.isUpcoming || (matchingSeason as any)?.isUpcoming || meta?.isUpcoming
      );
      const preUnavailable = Boolean(
        hints.isUnavailable || (matchingSeason as any)?.isUnavailable || meta?.isUnavailable
      );
      if (preUpcoming || preUnavailable) {
        setEpisodes((prev) => prev.filter((e) => String(e.seasonId) !== String(seasonId)));
        loadedSeasonIdsRef.current.add(seasonId);
        lastEpisodeHintsSigRef.current = hintsSig;
        setEpisodesLoading(false);
        return;
      }

      const EP_KEY = animeEpisodesCacheKey(id, seasonId);
      if (!force) {
        const cachedEpData = readCachedSeasonEpisodes(id, seasonId);
        if (cachedEpData?.episodes?.length) {
          ++episodeRequestRef.current;
          episodeAbortRef.current?.abort();
          const cachedTotal =
            cachedEpData.totalEpisodes && cachedEpData.totalEpisodes > cachedEpData.episodes.length
              ? cachedEpData.totalEpisodes
              : cachedEpData.episodes.length;
          setSeasonTotalEpisodes(cachedTotal);
          if (cachedEpData.isPaginated || cachedTotal > cachedEpData.episodes.length) {
            loadedRangesRef.current.add(
              `${seasonId}:${cachedEpData.rangeStart || 1}-${
                cachedEpData.rangeEnd || cachedEpData.episodes.length
              }`
            );
          }
          const enriched = enrichEpisodesWithStreamingBackup(
            cachedEpData.episodes,
            meta?.streamingEpisodes
          );
          setEpisodes((prev) => {
            const other = prev.filter((e) => String(e.seasonId) !== String(seasonId));
            return [...other, ...enriched].sort((a, b) => a.episodeNum - b.episodeNum);
          });
          setSeasonOverview(cachedEpData.seasonOverview || null);
          loadedSeasonIdsRef.current.add(seasonId);
          lastEpisodeHintsSigRef.current = hintsSig;
          setEpisodesLoading(false);
          return;
        }
      }

      const requestId = ++episodeRequestRef.current;
      episodeAbortRef.current?.abort();
      const controller = new AbortController();
      episodeAbortRef.current = controller;
      const isLatest = () => requestId === episodeRequestRef.current;

      lastEpisodeHintsSigRef.current = hintsSig;
      setEpisodesLoading(true);
      setSeasonOverview(null);

      let timedOut = false;
      const timeout = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 9000);

      try {
        const sName = getSafeAnimeTitle(
          hints.seasonName ||
            (matchingSeason as any)?.name ||
            (matchingSeason as any)?.title ||
            meta?.name ||
            ""
        );
        const rawTot =
          hints.totalEpisodes ||
          (matchingSeason as any)?.totalEpisodes ||
          (matchingSeason as any)?.episodes ||
          meta?.totalEpisodes ||
          0;
        const sTot = rawTot && rawTot !== 1500 ? rawTot : 0;
        const isOngoingUnknown =
          String((matchingSeason as any)?.status || meta?.status || "")
            .toUpperCase()
            .includes("RELEASING") && !sTot;
        const isLongAnime = sTot > 60 || isOngoingUnknown;

        const effectiveMalId =
          hints.malId ??
          (matchingSeason as any)?.idMal ??
          (String(seasonId) === String(meta?.id) ? meta?.idMal : null) ??
          null;
        const effectiveStartDate =
          hints.startDate ||
          formatStartDateIso((matchingSeason as any)?.startDate) ||
          (String(seasonId) === String(meta?.id) ? formatStartDateIso(meta?.startDate) : null);

        const effectiveStatus = String(
          (matchingSeason as any)?.status || meta?.status || ""
        ).trim();
        const effectiveFormat = String(
          (matchingSeason as any)?.format || meta?.format || ""
        ).trim();

        const qs = new URLSearchParams();
        qs.set("seasonId", String(seasonId));
        if (effectiveTmdbId != null) qs.set("tmdbId", String(effectiveTmdbId));
        if (effectiveTmdbSeason != null) qs.set("tmdbSeason", String(effectiveTmdbSeason));
        if (effectiveOffset != null) qs.set("episodeOffset", String(effectiveOffset));
        if (sName) qs.set("seasonName", sName);
        if (sTot > 0) qs.set("totalEpisodes", String(sTot));
        if (effectiveMalId) qs.set("malId", String(effectiveMalId));
        if (effectiveStartDate) qs.set("startDate", effectiveStartDate);
        if (effectiveStatus) qs.set("status", effectiveStatus);
        if (effectiveFormat) qs.set("format", effectiveFormat);
        if (isLongAnime) {
          qs.set("epStart", "1");
          qs.set("epEnd", "50");
        } else {
          qs.set("autoPaginate", "1");
        }
        qs.set("v", ANIME_API_VERSION);

        const data = await fetchJson<{
          success: boolean;
          data: {
            episodes: Episode[];
            totalEpisodes?: number;
            isPaginated?: boolean;
            rangeStart?: number;
            rangeEnd?: number;
            seasonOverview?: string | null;
            resolvedTmdbId?: number | null;
            resolvedTmdbSeason?: number | null;
            resolvedEpisodeOffset?: number;
            isUpcoming?: boolean;
            isUnavailable?: boolean;
          };
        }>(`/api/anime/${encodeURIComponent(id)}/episodes?${qs.toString()}`, {
          signal: controller.signal,
          skipCache: force,
        });

        window.clearTimeout(timeout);
        if (!isLatest()) return;

        const isUpcoming = Boolean(
          hints.isUpcoming ||
            (matchingSeason as any)?.isUpcoming ||
            meta?.isUpcoming ||
            data.data?.isUpcoming
        );
        const isUnavailable = Boolean(
          hints.isUnavailable ||
            (matchingSeason as any)?.isUnavailable ||
            meta?.isUnavailable ||
            data.data?.isUnavailable
        );

        if (isUpcoming || isUnavailable) {
          setEpisodes((prev) => prev.filter((e) => String(e.seasonId) !== String(seasonId)));
          setSeasonOverview(data.data?.seasonOverview || null);
          loadedSeasonIdsRef.current.add(seasonId);
          setEpisodesLoading(false);
          return;
        }

        if (data.success && data.data?.episodes?.length) {
          // Propagate server-resolved TMDB alignment back into anime/season state
          // so subsequent paginated batches and inline player have exact TMDB mapping.
          const rTmdbId = data.data.resolvedTmdbId ?? null;
          const rTmdbSeason = data.data.resolvedTmdbSeason ?? null;
          const rEpOffset =
            typeof data.data.resolvedEpisodeOffset === "number"
              ? data.data.resolvedEpisodeOffset
              : null;
          if (rTmdbId != null || rTmdbSeason != null || rEpOffset != null) {
            setAnime((prev) => {
              if (!prev) return prev;
              const updatedSeasons = prev.seasons?.map((s) =>
                String(s.id) === String(seasonId)
                  ? {
                      ...s,
                      tmdbId: rTmdbId ?? s.tmdbId ?? null,
                      tmdbSeasonNumber: rTmdbSeason ?? s.tmdbSeasonNumber ?? null,
                      episodeOffset: rEpOffset ?? s.episodeOffset ?? 0,
                    }
                  : s
              );
              const isSelfSeason = String(prev.id) === String(seasonId);
              return {
                ...prev,
                tmdbId: prev.tmdbId ?? rTmdbId,
                ...(isSelfSeason && rTmdbSeason != null ? { tmdbSeason: rTmdbSeason } : {}),
                ...(isSelfSeason && rEpOffset != null ? { episodeOffset: rEpOffset } : {}),
                ...(updatedSeasons ? { seasons: updatedSeasons } : {}),
              };
            });
          }
          const sorted = [...data.data.episodes].sort((a, b) => a.episodeNum - b.episodeNum);
          const apiTotal =
            data.data.totalEpisodes && data.data.totalEpisodes !== 1500
              ? Number(data.data.totalEpisodes)
              : 0;
          const totalFromApi = Math.max(apiTotal, sTot > 0 ? sTot : 0, sorted.length);
          const serverPaginated = Boolean(data.data.isPaginated || totalFromApi > sorted.length);

          setSeasonTotalEpisodes(totalFromApi);
          if (serverPaginated) {
            const rStart = Number(data.data.rangeStart || sorted[0]?.episodeNum || 1);
            const rEnd = Number(
              data.data.rangeEnd || sorted[sorted.length - 1]?.episodeNum || sorted.length
            );
            loadedRangesRef.current.add(`${seasonId}:${rStart}-${rEnd}`);
          }

          const latestStreaming = animeRef.current?.streamingEpisodes;
          const enrichedSorted = enrichEpisodesWithStreamingBackup(sorted, latestStreaming);

          setEpisodes((prev) => {
            const other = prev.filter((e) => String(e.seasonId) !== String(seasonId));
            const seen = new Set<number>();
            const deduped: Episode[] = [];
            for (const ep of enrichedSorted) {
              if (!seen.has(ep.episodeNum)) {
                seen.add(ep.episodeNum);
                deduped.push({ ...ep, seasonId: String(seasonId) });
              }
            }
            return [...other, ...deduped].sort((a, b) => {
              if ((a.seasonNum || 1) !== (b.seasonNum || 1)) {
                return (a.seasonNum || 1) - (b.seasonNum || 1);
              }
              return a.episodeNum - b.episodeNum;
            });
          });

          setSeasonOverview(data.data.seasonOverview || null);
          loadedSeasonIdsRef.current.add(seasonId);
          setEpisodesLoading(false);

          if (enrichedSorted.length > 0 && enrichedSorted.length <= 100) {
            safeSessionSet(
              EP_KEY,
              JSON.stringify({
                episodes: enrichedSorted.map((ep) => ({ ...ep, seasonId: String(seasonId) })),
                totalEpisodes: totalFromApi,
                isPaginated: serverPaginated,
                rangeStart: Number(data.data.rangeStart || 1),
                rangeEnd: Number(data.data.rangeEnd || enrichedSorted.length),
                seasonOverview: data.data.seasonOverview || null,
                status: animeStatusRef.current || "",
                _cachedAt: Date.now(),
              })
            );
          }
          return;
        }
      } catch (err) {
        window.clearTimeout(timeout);
        if (!isLatest()) return;
        if (controller.signal.aborted && !timedOut) return;
        console.warn(`[useAnimeData] Episode API failed for ${seasonId}:`, err);
      }

      // Direct browser AniZip fallback when `/api/anime/[id]/episodes` fails
      try {
        const cleanSeasonNum = String(seasonId).replace(/\D/g, "");
        if (cleanSeasonNum && isLatest()) {
          const isKitsuSeason = String(seasonId).startsWith("kitsu");
          const azUrl = `https://api.ani.zip/mappings?${
            isKitsuSeason ? "kitsu_id=" : "anilist_id="
          }${cleanSeasonNum}`;
          const azRes = await fetch(azUrl, { signal: AbortSignal.timeout(4000) });
          if (!isLatest()) return;
          if (azRes.ok) {
            const azJson = await azRes.json();
            if (!isLatest()) return;
            if (azJson?.episodes && Object.keys(azJson.episodes).length > 0) {
              const azEpisodes: Episode[] = Object.entries(azJson.episodes)
                .map(([numStr, ep]: [string, any]) => {
                  const n = parseInt(numStr, 10);
                  return {
                    episodeId: `${seasonId}-${n}`,
                    episodeNum: n,
                    title:
                      ep.title?.en || ep.title?.["x-jat"] || ep.title?.ja || `Episode ${n}`,
                    thumbnail: ep.image || null,
                    description: ep.overview || ep.summary || null,
                    releasedDate: ep.airdate || null,
                    isFiller: Boolean(ep.is_filler),
                    isReleased: true,
                    seasonId: String(seasonId),
                    seasonNum: 1,
                  };
                })
                .filter((e) => !Number.isNaN(e.episodeNum) && e.episodeNum > 0)
                .sort((a, b) => a.episodeNum - b.episodeNum);

              if (azEpisodes.length > 0 && isLatest()) {
                const enriched = enrichEpisodesWithStreamingBackup(
                  azEpisodes,
                  animeRef.current?.streamingEpisodes
                );
                setSeasonTotalEpisodes(enriched.length);
                setEpisodes((prev) => {
                  const other = prev.filter((e) => String(e.seasonId) !== String(seasonId));
                  return [...other, ...enriched];
                });
                loadedSeasonIdsRef.current.add(seasonId);
                setEpisodesLoading(false);
                return;
              }
            }
          }
        }
      } catch {}

      if (!isLatest()) return;

      // Clean placeholder episodes fallback (thumbnails stay null for non-movies!)
      const matchSeason =
        meta?.seasons?.find((s) => String(s.id) === String(seasonId)) ||
        nodes.find((n) => String(n.id) === String(seasonId)) ||
        matchingSeason;
      const isMov =
        ((matchSeason as any)?.seasonLabel || "").startsWith("Movie") ||
        (matchSeason as any)?.format === "MOVIE" ||
        meta?.format === "MOVIE";
      const rawFallbackCount =
        (matchSeason as any)?.totalEpisodes ||
        (matchSeason as any)?.episodes ||
        hints.totalEpisodes ||
        meta?.totalEpisodes ||
        1;
      const count = isMov
        ? 1
        : Math.max(rawFallbackCount === 1500 ? 12 : rawFallbackCount, 1);

      const fallback: Episode[] = Array.from({ length: count }, (_, i) => ({
        episodeId: `${seasonId}-${i + 1}`,
        episodeNum: i + 1,
        title: isMov
          ? getSafeAnimeTitle(
              (matchSeason as any)?.name ||
                (matchSeason as any)?.title ||
                meta?.name ||
                "Complete Movie"
            )
          : `Episode ${i + 1}`,
        description: isMov ? getSafeAnimeDescription(meta?.description) : null,
        thumbnail: isMov ? (matchSeason as any)?.coverImage || meta?.poster || null : null,
        isReleased: true,
        isPlaceholder: !isMov,
        seasonId: String(seasonId),
        seasonNum: 1,
      }));

      const enrichedFallback = enrichEpisodesWithStreamingBackup(
        fallback,
        animeRef.current?.streamingEpisodes
      );
      setSeasonTotalEpisodes(enrichedFallback.length);
      setEpisodes((prev) => {
        const other = prev.filter((e) => String(e.seasonId) !== String(seasonId));
        return [...other, ...enrichedFallback].sort((a, b) => a.episodeNum - b.episodeNum);
      });
      loadedSeasonIdsRef.current.add(seasonId);
      setEpisodesLoading(false);
    },
    [id, initialData]
  );

  // ── MODULAR 50-EP BATCH LOADER FOR LONG ANIME ────────────────────────────
  const loadEpisodeBatch = useCallback(
    async (seasonId: string, epStart: number, epEnd: number, background = false) => {
      const rangeKey = `${seasonId}:${epStart}-${epEnd}`;
      if (loadedRangesRef.current.has(rangeKey) || inFlightRangesRef.current.has(rangeKey)) return;
      inFlightRangesRef.current.add(rangeKey);
      if (!background) setRangeLoading(true);

      const meta = animeRef.current;
      const nodes = franchiseNodesRef.current;
      const matchingSeason =
        meta?.seasons?.find((s) => String(s.id) === String(seasonId)) ||
        (initialData?.seasons || []).find((s: any) => String(s.id) === String(seasonId)) ||
        nodes.find((n) => String(n.id) === String(seasonId));

      try {
        const sName = getSafeAnimeTitle(
          (matchingSeason as any)?.name || (matchingSeason as any)?.title || meta?.name || ""
        );
        const rawTot =
          seasonTotalEpisodes ||
          (matchingSeason as any)?.totalEpisodes ||
          (matchingSeason as any)?.episodes ||
          meta?.totalEpisodes ||
          0;
        const sTot = rawTot && rawTot !== 1500 ? rawTot : 0;
        const effectiveTmdbId = (matchingSeason as any)?.tmdbId ?? meta?.tmdbId ?? null;
        const effectiveTmdbSeason = (matchingSeason as any)?.tmdbSeasonNumber ?? null;
        const effectiveOffset = (matchingSeason as any)?.episodeOffset ?? 0;
        const effectiveMalId =
          (matchingSeason as any)?.idMal ??
          (String(seasonId) === String(meta?.id) ? meta?.idMal : null) ??
          null;
        const effectiveStartDate =
          formatStartDateIso((matchingSeason as any)?.startDate) ||
          (String(seasonId) === String(meta?.id) ? formatStartDateIso(meta?.startDate) : null);

        const effectiveStatus = String(
          (matchingSeason as any)?.status || meta?.status || ""
        ).trim();
        const effectiveFormat = String(
          (matchingSeason as any)?.format || meta?.format || ""
        ).trim();

        const qs = new URLSearchParams();
        qs.set("seasonId", String(seasonId));
        if (effectiveTmdbId != null) qs.set("tmdbId", String(effectiveTmdbId));
        if (effectiveTmdbSeason != null) qs.set("tmdbSeason", String(effectiveTmdbSeason));
        if (effectiveOffset != null) qs.set("episodeOffset", String(effectiveOffset));
        if (sName) qs.set("seasonName", sName);
        if (sTot > 0) qs.set("totalEpisodes", String(sTot));
        if (effectiveMalId) qs.set("malId", String(effectiveMalId));
        if (effectiveStartDate) qs.set("startDate", effectiveStartDate);
        if (effectiveStatus) qs.set("status", effectiveStatus);
        if (effectiveFormat) qs.set("format", effectiveFormat);
        qs.set("epStart", String(epStart));
        qs.set("epEnd", String(epEnd));
        qs.set("v", ANIME_API_VERSION);

        const data = await fetchJson<{
          success: boolean;
          data: { episodes: Episode[]; totalEpisodes?: number };
        }>(`/api/anime/${encodeURIComponent(id)}/episodes?${qs.toString()}`);

        if (data.success && data.data?.episodes?.length) {
          const batchEps = enrichEpisodesWithStreamingBackup(
            data.data.episodes,
            animeRef.current?.streamingEpisodes
          );
          if (data.data.totalEpisodes && data.data.totalEpisodes > 0 && data.data.totalEpisodes !== 1500) {
            setSeasonTotalEpisodes((prev) => Math.max(prev || 0, data.data.totalEpisodes || 0));
          }
          setEpisodes((prev) => {
            const byKey = new Map<string, Episode>();
            for (const ep of prev) {
              byKey.set(`${String(ep.seasonId)}:${ep.episodeNum}`, ep);
            }
            for (const ep of batchEps) {
              byKey.set(`${String(seasonId)}:${ep.episodeNum}`, {
                ...ep,
                seasonId: String(seasonId),
              });
            }
            return Array.from(byKey.values()).sort((a, b) => {
              if ((a.seasonNum || 1) !== (b.seasonNum || 1)) {
                return (a.seasonNum || 1) - (b.seasonNum || 1);
              }
              return a.episodeNum - b.episodeNum;
            });
          });
          loadedRangesRef.current.add(rangeKey);
        }
      } catch (err) {
        if (!background) console.warn(`[useAnimeData] Batch ${epStart}-${epEnd} failed:`, err);
      } finally {
        inFlightRangesRef.current.delete(rangeKey);
        if (!background) setRangeLoading(false);
      }
    },
    [id, initialData, seasonTotalEpisodes]
  );

  // ── MAIN PIPELINE: PREVIEW -> PARALLEL BROWSER ANILIST + /META -> /EPISODES ──
  useEffect(() => {
    if (!id) return;

    const isRouteSwitch = prevRouteIdRef.current !== null && prevRouteIdRef.current !== id;
    prevRouteIdRef.current = id;
    const initialForRoute = isRouteSwitch ? undefined : initialData;

    const cachedMeta = readCachedAnimeMeta(id, initialForRoute);
    const preview = (!cachedMeta?.anime ? getAnimePreview(id) : null) as AnimeDetail | null;

    if (isRouteSwitch) {
      episodeRequestRef.current += 1;
      episodeAbortRef.current?.abort();
      loadedSeasonIdsRef.current.clear();
      loadedRangesRef.current.clear();
      inFlightRangesRef.current.clear();
      lastEpisodeHintsSigRef.current = "";
      watchOrderFetchedForRef.current = null;
      recsFetchedForRef.current = null;

      setError(null);
      setIsHiddenOverride(false);
      setRecommendations([]);
      setRecsLoading(false);

      const seedAnime = cachedMeta?.anime || preview || null;
      const nextNodes =
        cachedMeta?.franchiseNodes && cachedMeta.franchiseNodes.length > 1
          ? cachedMeta.franchiseNodes
          : [];
      const nextTargetSeasonId = resolveTargetSeasonIdForAnime(
        id,
        seedAnime,
        cachedMeta?.openedSeasonId,
        cachedMeta?.tmdbSeasonMap,
        nextNodes
      );
      const nextEps = readCachedSeasonEpisodes(id, nextTargetSeasonId);
      const nextPalette =
        getCachedCoverPalette(id) ||
        buildPaletteFromColor(seedAnime?.coverColor) ||
        buildPaletteFromSeed(`${id}|${seedAnime?.name || ""}`);

      animeRef.current = seedAnime;
      franchiseNodesRef.current = nextNodes;
      setAnime(seedAnime);
      setFranchiseNodes(nextNodes);
      setCurrentSeasonId(nextTargetSeasonId);
      setCoverPalette(nextPalette);

      if (nextEps?.episodes?.length) {
        const nextTotal =
          nextEps.totalEpisodes && nextEps.totalEpisodes > nextEps.episodes.length
            ? nextEps.totalEpisodes
            : nextEps.episodes.length;
        setSeasonTotalEpisodes(nextTotal);
        if (nextEps.isPaginated || nextTotal > nextEps.episodes.length) {
          loadedRangesRef.current.add(
            `${nextTargetSeasonId}:${nextEps.rangeStart || 1}-${
              nextEps.rangeEnd || nextEps.episodes.length
            }`
          );
        }
        loadedSeasonIdsRef.current.add(nextTargetSeasonId);
        setEpisodes(nextEps.episodes);
        setSeasonOverview(nextEps.seasonOverview || null);
        setEpisodesLoading(false);
      } else {
        const seededTot =
          seedAnime?.totalEpisodes && seedAnime.totalEpisodes !== 1500
            ? seedAnime.totalEpisodes
            : null;
        setSeasonTotalEpisodes(seededTot);
        setEpisodes([]);
        setSeasonOverview(null);
        setEpisodesLoading(true);
      }
    }

    let cancelled = false;
    const abortController = new AbortController();

    const updatePaletteAsync = (a: AnimeDetail, seasonCover?: string | null) => {
      if (a.coverColor) {
        const fromColor = buildPaletteFromColor(a.coverColor);
        if (fromColor) {
          setCachedCoverPalette(id, fromColor);
          if (!cancelled) setCoverPalette(fromColor);
          return;
        }
      }
      if (getCachedCoverPalette(id)) return;
      void resolveAnimeCoverPalette({
        id,
        coverColor: a.coverColor,
        posterUrl: seasonCover || a.poster,
        seed: `${a.id || id}|${a.name || ""}`,
      })
        .then((resolved) => {
          if (!cancelled) setCoverPalette(resolved);
        })
        .catch(() => {});
    };

    const applyMergedAndLoadEpisodes = (
      merged: NonNullable<ReturnType<typeof mergeAnimeMetaSources>>,
      triggerEpisodes: boolean
    ) => {
      if (cancelled) return;
      const a = merged.anime;
      animeRef.current = a;
      animeStatusRef.current = a.status || null;
      setAnime(a);
      setError(null);

      const cachedNodes = FRANCHISE_CACHE.get(String(id));
      const nodesToUse =
        merged.franchiseNodes.length > 1
          ? merged.franchiseNodes
          : cachedNodes && cachedNodes.length > 1
          ? cachedNodes
          : merged.franchiseNodes;

      if (nodesToUse.length > 1) {
        franchiseNodesRef.current = nodesToUse;
        setFranchiseNodes(nodesToUse);
        for (const n of nodesToUse) {
          FRANCHISE_CACHE.set(String(n.id), nodesToUse);
          if (n.idMal) FRANCHISE_CACHE.set(String(n.idMal), nodesToUse);
        }
      }

      const targetSeasonId = resolveTargetSeasonIdForAnime(
        id,
        a,
        merged.openedSeasonId,
        merged.tmdbSeasonMap,
        nodesToUse
      );
      setCurrentSeasonId(targetSeasonId);

      const availableSeasons = a.seasons || [];
      const urlSeasonId =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("seasonId")
          : null;
      const targetSeason =
        availableSeasons.find((s) => String(s.id) === String(targetSeasonId)) ||
        (!urlSeasonId
          ? availableSeasons.find((s) => s.isCurrent) || availableSeasons[0]
          : undefined);

      // Seed seasonTotalEpisodes without wiping an already higher known count
      const candidateTotal =
        targetSeason?.totalEpisodes && targetSeason.totalEpisodes !== 1500
          ? targetSeason.totalEpisodes
          : a.totalEpisodes && a.totalEpisodes !== 1500
          ? a.totalEpisodes
          : null;
      if (candidateTotal && candidateTotal > 0) {
        setSeasonTotalEpisodes((prev) => (prev && prev >= candidateTotal ? prev : candidateTotal));
      }

      updatePaletteAsync(a, targetSeason?.coverImage);

      if (triggerEpisodes) {
        const resolvedSeasonId = String(targetSeason?.id || targetSeasonId);
        void loadSeasonEpisodes(resolvedSeasonId, false, {
          tmdbId: targetSeason?.tmdbId ?? a.tmdbId,
          tmdbSeason: targetSeason?.tmdbSeasonNumber,
          episodeOffset: targetSeason?.episodeOffset,
          seasonName: targetSeason?.name || a.name,
          totalEpisodes: targetSeason?.totalEpisodes || a.totalEpisodes,
          malId: targetSeason?.idMal ?? a.idMal,
          startDate: formatStartDateIso(targetSeason?.startDate || a.startDate),
          isUpcoming: Boolean(a.isUpcoming),
          isUnavailable: Boolean(a.isUnavailable),
        });
      }
    };

    // Fast path: fresh cached full meta in sessionStorage
    if (cachedMeta?.anime) {
      const merged = mergeAnimeMetaSources(id, null, null, {
        anime: cachedMeta.anime,
        franchiseNodes: cachedMeta.franchiseNodes,
        openedSeasonId: cachedMeta.openedSeasonId,
        tmdbSeasonMap: cachedMeta.tmdbSeasonMap,
      });
      if (merged) {
        applyMergedAndLoadEpisodes(merged, true);
      }
      // If cached meta lacks confirmed English title on a numeric AniList ID, silently upgrade via browser AniList
      if (
        isNumericAniListId(id) &&
        (!cachedMeta.anime.hasEnglishTitle || isLikelyJapaneseText(cachedMeta.anime.name))
      ) {
        void fetchClientAniListMeta(id, abortController.signal).then((browserRes) => {
          if (cancelled || !browserRes) return;
          const upgraded = mergeAnimeMetaSources(id, null, browserRes, {
            anime: cachedMeta.anime,
            franchiseNodes: cachedMeta.franchiseNodes,
            openedSeasonId: cachedMeta.openedSeasonId,
            tmdbSeasonMap: cachedMeta.tmdbSeasonMap,
          });
          if (upgraded) {
            applyMergedAndLoadEpisodes(upgraded, false);
          }
        });
      }
      return () => {
        cancelled = true;
        abortController.abort();
      };
    }

    // Parallel execution: browser-direct AniList (~150-300ms) || server `/api/anime/[id]/meta`
    let latestBrowser: ClientAnimeMetaResult | null = null;
    let latestServer: ServerAnimeMetaPayload | null = null;
    let episodesTriggeredByBrowser = false;
    let serverMarkedHidden = false;

    const META_KEY = animeMetaCacheKey(id);

    const browserPromise = isNumericAniListId(id)
      ? fetchClientAniListMeta(id, abortController.signal)
      : Promise.resolve<ClientAnimeMetaResult | null>(null);

    const serverPromise = fetchServerMeta(id, abortController.signal);

    // 1. Browser AniList settles first in ~150-300ms: immediately paint full hero & kick off /episodes!
    browserPromise.then((browserRes) => {
      if (cancelled || !browserRes || serverMarkedHidden) return;
      latestBrowser = browserRes;
      if (browserRes.anime.streamingEpisodes?.length) {
        setEpisodes((prev) =>
          enrichEpisodesWithStreamingBackup(prev, browserRes.anime.streamingEpisodes)
        );
      }
      const merged = mergeAnimeMetaSources(id, preview, latestBrowser, latestServer);
      if (merged) {
        const shouldFetchEps = !latestServer;
        if (shouldFetchEps) episodesTriggeredByBrowser = true;
        applyMergedAndLoadEpisodes(merged, shouldFetchEps);
      }
    });

    // 2. Server `/meta` arrives: merges admin overrides, curated franchises, TMDB mapping, and logo
    serverPromise.then(({ payload, isHidden }) => {
      if (cancelled) return;
      if (isHidden) {
        serverMarkedHidden = true;
        setIsHiddenOverride(true);
        setEpisodes([]);
        setEpisodesLoading(false);
        return;
      }
      if (!payload?.anime) return;

      latestServer = payload;
      safeSessionSet(
        META_KEY,
        JSON.stringify({ success: true, data: payload, _cachedAt: Date.now() })
      );

      const merged = mergeAnimeMetaSources(id, preview, latestBrowser, latestServer);
      if (!merged) return;

      // Only re-trigger episodes if browser didn't already trigger them, OR if server brought
      // an upcoming/unavailable override, OR if targetSeasonId actually switched to a different season.
      // NEVER abort & restart an already-in-flight /episodes request just because browser lacked tmdbId
      // (the /episodes resolver already resolves curated/AniZip/TMDB server-side in one shot!).
      const targetSeasonId = resolveTargetSeasonIdForAnime(
        id,
        merged.anime,
        merged.openedSeasonId,
        merged.tmdbSeasonMap,
        merged.franchiseNodes
      );
      const targetSeason = (merged.anime.seasons || []).find(
        (s) => String(s.id) === String(targetSeasonId)
      );
      const resolvedSeasonId = String(targetSeason?.id || targetSeasonId);
      const lastTriggeredSeasonId = lastEpisodeHintsSigRef.current.split("|")[0] || "";

      const needsEpisodeRefresh =
        !episodesTriggeredByBrowser ||
        Boolean(merged.anime.isUpcoming || merged.anime.isUnavailable) ||
        (Boolean(lastTriggeredSeasonId) && resolvedSeasonId !== lastTriggeredSeasonId);

      applyMergedAndLoadEpisodes(merged, needsEpisodeRefresh);
    });

    // 3. Final reconciliation once both settle (NO redundant slow `/api/anime/[id]` retry!)
    Promise.allSettled([browserPromise, serverPromise]).then(async () => {
      if (cancelled || serverMarkedHidden) return;

      // If browser AniList succeeded and server `/meta` failed/404'd, cache the synthesized meta
      if (latestBrowser && !latestServer) {
        const synthesized = mergeAnimeMetaSources(id, preview, latestBrowser, null);
        if (synthesized) {
          safeSessionSet(
            META_KEY,
            JSON.stringify({
              success: true,
              data: {
                anime: synthesized.anime,
                franchiseNodes: synthesized.franchiseNodes,
                openedSeasonId: synthesized.openedSeasonId,
              },
              _cachedAt: Date.now(),
            })
          );
        }
        return;
      }

      // Neither browser AniList nor `/meta` returned data: try Kitsu / AniZip fallback
      if (!latestBrowser && !latestServer) {
        const fallback = await fetchClientFallbackMeta(id, abortController.signal);
        if (cancelled) return;
        if (fallback) {
          const merged = mergeAnimeMetaSources(id, preview, fallback, null);
          if (merged) {
            applyMergedAndLoadEpisodes(merged, true);
            return;
          }
        }
        if (!preview) {
          setError("Anime not found");
          setEpisodesLoading(false);
        } else {
          // Even if both APIs failed, keep preview visible and try loading episodes with preview hints
          void loadSeasonEpisodes(id, false, {
            seasonName: preview.name,
            totalEpisodes: preview.totalEpisodes,
          });
        }
      }
    });

    return () => {
      cancelled = true;
      abortController.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // ── DEFERRED WATCH ORDER HYDRATION (runs idle after hero + episodes start) ──
  const animeTitleRef = useRef<string>("");
  animeTitleRef.current = getSafeAnimeTitle(anime?.name || "");
  useEffect(() => {
    if (!id || !anime?.id || anime._isPreviewSeed || isHiddenOverride) return;

    const currentNodes = franchiseNodesRef.current;
    if (currentNodes.some((n) => n.curated)) return;

    const fetchKey = `${id}:${anime.id}`;
    if (watchOrderFetchedForRef.current === fetchKey) return;

    const mem = FRANCHISE_CACHE.get(String(id));
    if (mem && mem.length > currentNodes.length) {
      watchOrderFetchedForRef.current = fetchKey;
      setFranchiseNodes(mem);
      return;
    }

    let cancelled = false;
    const cancelIdle = scheduleIdle(() => {
      if (cancelled) return;

      const latestTitle = animeTitleRef.current || getSafeAnimeTitle(animeRef.current?.name || "");
      const normalize = (v: any) => String(v || "").replace(/[^a-z0-9]/g, "").toLowerCase();
      const currentAnimeId = String(anime.id || "").trim();
      const currentRouteId = String(id || "").trim();
      const currentTitleKey = normalize(latestTitle);

      const belongsToCurrentAnime = (nodes: FranchiseNode[]) =>
        nodes.some((n) => {
          const ids = [n.id, n.anilistId, n.idMal]
            .filter(Boolean)
            .map((v) => String(v).trim());
          if (currentAnimeId && ids.includes(currentAnimeId)) return true;
          if (!currentAnimeId && currentRouteId && ids.includes(currentRouteId)) return true;
          const nTitle = normalize(n.title);
          return Boolean(
            currentTitleKey &&
              nTitle &&
              (nTitle === currentTitleKey ||
                (currentTitleKey.length >= 5 &&
                  (nTitle.includes(currentTitleKey) || currentTitleKey.includes(nTitle))))
          );
        });

      void fetchJson<{ success: boolean; data: { franchiseNodes: FranchiseNode[] } }>(
        `/api/anime/${encodeURIComponent(id)}/watch-order?v=${ANIME_API_VERSION}&title=${encodeURIComponent(
          latestTitle
        )}`
      )
        .then((res) => {
          if (cancelled) return;
          watchOrderFetchedForRef.current = fetchKey;
          const nodes = res?.data?.franchiseNodes;
          if (nodes && nodes.length > 1 && belongsToCurrentAnime(nodes)) {
            if (nodes.length >= franchiseNodesRef.current.length) {
              setFranchiseNodes(nodes);
            }
            for (const n of nodes) {
              FRANCHISE_CACHE.set(String(n.id), nodes);
              if (n.idMal) FRANCHISE_CACHE.set(String(n.idMal), nodes);
            }
          }
        })
        .catch(() => {});
    }, 150);

    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [id, anime?.id, anime?._isPreviewSeed, isHiddenOverride]);

  // ── DEFERRED RECOMMENDATIONS HYDRATION ───────────────────────────────────
  const animeFormat = getSafeAnimeTitle(
    (currentSeasonInfo as any)?.format || anime?.format || anime?.type || "Anime"
  );
  useEffect(() => {
    if (!id || !anime?.id || anime._isPreviewSeed || isHiddenOverride) return;
    const targetId = anime.id || id;
    const fetchKey = `${id}:${targetId}`;
    if (recsFetchedForRef.current === fetchKey) return;

    const genres = Array.isArray(anime.genres) ? anime.genres : [];
    const title = getSafeAnimeTitle(anime.name || "");
    const safeSourceGenres = genres
      .filter(Boolean)
      .map((g: any) => (typeof g === "string" ? g.charCodeAt(0) : Number(g?.id || g) || 0));
    const getSafeTargetGenres = (targetG: any) =>
      (Array.isArray(targetG) ? targetG : [])
        .filter(Boolean)
        .map((g: any) => (typeof g === "string" ? g.charCodeAt(0) : Number(g?.id || g) || 0));

    const RECS_KEY = `cs_recs_v3_${targetId}`;
    try {
      const cached = sessionStorage.getItem(RECS_KEY);
      if (cached) {
        const p = JSON.parse(cached);
        if (Array.isArray(p) && p.length > 0) {
          recsFetchedForRef.current = fetchKey;
          setRecommendations(
            p.map((item: any) => ({
              ...item,
              reason: getRecommendationReason(safeSourceGenres, getSafeTargetGenres(item.genres)),
            }))
          );
          setRecsLoading(false);
          return;
        }
      }
    } catch {}

    let active = true;
    const cancelIdle = scheduleIdle(() => {
      if (!active) return;
      recsFetchedForRef.current = fetchKey;
      setRecsLoading(true);

      const excludeIds = new Set([
        String(id),
        String(anime.id || ""),
        ...(franchiseNodesRef.current || []).map((n) => String(n.id)),
      ]);
      const excludeParam = [...excludeIds].filter(Boolean).join(",");
      const genresParam = genres
        .filter(Boolean)
        .map((g: any) => (typeof g === "string" ? g : g?.name || ""))
        .filter(Boolean)
        .join(",");

      fetch(
        `/api/anime/recommendations/${encodeURIComponent(
          targetId
        )}?title=${encodeURIComponent(title)}&genres=${encodeURIComponent(
          genresParam
        )}&format=${encodeURIComponent(animeFormat || "")}&excludeIds=${encodeURIComponent(
          excludeParam
        )}`
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!active) return;
          const items = data?.items || [];
          if (items.length > 0) {
            setRecommendations(
              items.map((item: any) => ({
                ...item,
                reason: getRecommendationReason(
                  safeSourceGenres,
                  getSafeTargetGenres(item.genres)
                ),
              }))
            );
            safeSessionSet(RECS_KEY, JSON.stringify(items));
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setRecsLoading(false);
        });
    }, 250);

    return () => {
      active = false;
      cancelIdle();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anime?.id, anime?._isPreviewSeed, id, isHiddenOverride]);

  // ── DEDUPED EPISODES FOR CURRENT SEASON ──────────────────────────────────
  const dedupedCurrentEps = useMemo(() => {
    if (episodesLoading && episodes.length === 0) return [];
    const target = String(currentSeasonId || id || "").trim();
    const clean = target.replace(/\D/g, "");

    let matched = episodes.filter((e) => String(e.seasonId) === target);
    if (!matched.length) {
      const activeSeason = seasons.find(
        (s) =>
          String(s.id) === target ||
          (clean && String(s.id).replace(/\D/g, "") === clean) ||
          (s.idMal && String(s.idMal) === target) ||
          (clean && s.idMal && String(s.idMal).replace(/\D/g, "") === clean)
      );
      if (activeSeason) {
        matched = episodes.filter(
          (e) =>
            String(e.seasonId) === String(activeSeason.id) ||
            (activeSeason.idMal && String(e.seasonId) === String(activeSeason.idMal))
        );
      }
      if (!matched.length && clean && activeSeason && String(activeSeason.id).replace(/\D/g, "") === clean) {
        matched = episodes.filter((e) => String(e.seasonId || "").replace(/\D/g, "") === clean);
      }
    }

    const sorted = [...matched].sort((a, b) => a.episodeNum - b.episodeNum);
    const seen = new Set<number>();
    const out: Episode[] = [];
    for (const ep of sorted) {
      if (!seen.has(ep.episodeNum)) {
        seen.add(ep.episodeNum);
        out.push(ep);
      }
    }
    return out;
  }, [episodes, currentSeasonId, id, seasons, episodesLoading]);

  const selectSeason = useCallback(
    (sId: string, hints: SeasonLoadHints) => {
      if (sId === String(currentSeasonId)) return;
      setCurrentSeasonId(sId);
      setSeasonOverview(null);
      const nextTot =
        hints.totalEpisodes && hints.totalEpisodes > 0 && hints.totalEpisodes !== 1500
          ? hints.totalEpisodes
          : null;
      setSeasonTotalEpisodes(nextTot);
      void loadSeasonEpisodes(sId, false, hints);
    },
    [currentSeasonId, loadSeasonEpisodes]
  );

  return {
    anime,
    error,
    isHidden: isHiddenOverride || Boolean(anime?.isHidden),
    seasons,
    franchiseNodes,
    currentSeason,
    currentSeasonInfo,
    currentSeasonId,
    currentSeasonNumber,
    episodes,
    dedupedCurrentEps,
    episodesLoading,
    seasonOverview,
    seasonTotalEpisodes,
    rangeLoading,
    loadedRangesRef,
    recommendations,
    recsLoading,
    coverPalette,
    loadEpisodeBatch,
    selectSeason,
  };
}
