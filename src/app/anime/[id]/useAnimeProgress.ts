"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import type { SeasonInfo } from "@/lib/anime-fetch";
import { useSiteSettings, useWatchedEpisodes } from "@/lib/user-settings";
import {
  getSafeAnimeTitle,
  type AnimeDetail,
  type Episode,
  type FranchiseNode,
} from "@/lib/anime-client-meta";

// ─────────────────────────────────────────────────────────────────────────────
// STRICT ANIME PROGRESS MATCHING (No loose substring hijacks!)
// ─────────────────────────────────────────────────────────────────────────────

function normalizeExactTitle(raw: unknown): string {
  return getSafeAnimeTitle(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

/**
 * Matches a stored progress entry (from active tracker, CW cache, or server watch history)
 * against the currently viewed anime:
 * 1. Strict ID match first (exact match against routeId, anime.id, idMal, or season/franchise node IDs).
 *    If `targetMediaId` is present and does NOT match, returns false immediately (never falls back to title).
 * 2. Exact normalized title equality ONLY when no ID is stored.
 *    NEVER performs loose `.includes()` substring matching (prevents "Naruto" hijacking "Naruto Shippuden" or "Fate").
 */
export function doesAnimeProgressMatch(
  routeId: string,
  animeObj:
    | {
        id?: string | number | null;
        idMal?: string | number | null;
        name?: any;
        jname?: string | null;
        title?: any;
        seasons?: any[];
      }
    | null
    | undefined,
  nodes: FranchiseNode[] | null | undefined,
  targetMediaId: string | number | null | undefined,
  targetTitle?: string | null,
  extraTitles?: (string | null | undefined)[],
  extraIds?: (string | number | null | undefined)[]
): boolean {
  const strTargetId = String(targetMediaId ?? "").trim().toLowerCase();
  const hasMeaningfulId = Boolean(strTargetId && strTargetId !== "0" && strTargetId !== "null" && strTargetId !== "undefined");

  if (hasMeaningfulId) {
    const relatedIds = new Set<string>();
    const addId = (val: string | number | null | undefined) => {
      const s = String(val ?? "").trim().toLowerCase();
      if (s && s !== "0" && s !== "null" && s !== "undefined") {
        relatedIds.add(s);
      }
    };

    addId(routeId);
    addId(animeObj?.id);
    addId(animeObj?.idMal);
    for (const eid of extraIds || []) addId(eid);
    for (const s of animeObj?.seasons || []) {
      addId(s?.id);
      addId(s?.idMal);
    }
    for (const n of nodes || []) {
      addId(n?.id);
      addId((n as any)?.anilistId);
      addId(n?.idMal);
    }

    return relatedIds.has(strTargetId);
  }

  // Only match by exact normalized title when NO ID was stored
  if (targetTitle) {
    const normTarget = normalizeExactTitle(targetTitle);
    if (normTarget.length < 2) return false;

    const candidates = [
      animeObj?.name,
      animeObj?.title,
      animeObj?.jname,
      ...(extraTitles || []),
    ]
      .filter(Boolean)
      .map(normalizeExactTitle)
      .filter((c) => c.length >= 2);

    return candidates.some((cand) => cand === normTarget);
  }

  return false;
}

/**
 * Determines which season ID should be active on page open, honoring:
 * 1. Explicit `?seasonId=` URL param
 * 2. Exact route ID matching a known season node
 * 3. Explicit `?season=N` URL param or strict progress-matched active season
 * 4. `openedSeasonId` / `isCurrent` / `anime.id` / `routeId`
 */
export function resolveTargetSeasonIdForAnime(
  routeId: string,
  animeObj: AnimeDetail | null | undefined,
  metaOpenedSeasonId?: string | null,
  tmdbSeasonMap?: Record<string, number>,
  nodes?: FranchiseNode[]
): string {
  const availableSeasons = animeObj?.seasons || [];
  const isExplicitRouteNode = availableSeasons.some((s: SeasonInfo) => String(s.id) === String(routeId));
  let targetSeasonId = String(
    isExplicitRouteNode
      ? routeId
      : metaOpenedSeasonId ||
          animeObj?.openedSeasonId ||
          availableSeasons.find((s: SeasonInfo) => s.isCurrent)?.id ||
          animeObj?.id ||
          routeId
  );

  if (typeof window === "undefined") return targetSeasonId;

  const urlParams = new URLSearchParams(window.location.search);
  const urlSeasonId = urlParams.get("seasonId");
  const urlSeasonNum = Number(urlParams.get("season") || "");
  let effectiveSeasonNum = urlSeasonNum;

  if (!urlSeasonId && !isExplicitRouteNode && effectiveSeasonNum <= 0) {
    try {
      const act = localStorage.getItem("cinestream_active_anime_show");
      if (act) {
        const p = JSON.parse(act);
        if (
          p?.season &&
          Number(p.season) > 1 &&
          doesAnimeProgressMatch(routeId, animeObj, nodes, p?.id || p?.mediaId, p?.title)
        ) {
          effectiveSeasonNum = Number(p.season);
        }
      }
      if (effectiveSeasonNum <= 0) {
        const cw = localStorage.getItem("cinestream_cw_cache");
        if (cw) {
          const p = JSON.parse(cw);
          const found = (p?.items || []).find(
            (it: any) =>
              it.mediaType === "anime" &&
              doesAnimeProgressMatch(routeId, animeObj, nodes, it.mediaId, it.title)
          );
          if (found?.season && Number(found.season) > 1) {
            effectiveSeasonNum = Number(found.season);
          }
        }
      }
    } catch {}
  }

  if (urlSeasonId) {
    const found = availableSeasons.find((s: SeasonInfo) => String(s.id) === String(urlSeasonId));
    targetSeasonId = found ? String(found.id) : urlSeasonId;
  } else if (!isExplicitRouteNode && effectiveSeasonNum > 0) {
    const tvOnlySeasons = availableSeasons.filter((s: SeasonInfo) => {
      const lbl = (s.seasonLabel || "").toLowerCase();
      return !lbl.includes("special") && !lbl.includes("ova") && !lbl.includes("movie");
    });
    const entry = Object.entries(tmdbSeasonMap || {}).find(([, num]) => num === effectiveSeasonNum);
    if (entry) {
      const found = tvOnlySeasons.find((s: SeasonInfo) => String(s.id) === String(entry[0]));
      if (found) targetSeasonId = String(found.id);
    } else {
      const byLabel = tvOnlySeasons.find((s: SeasonInfo) => {
        const sNum =
          s.tmdbSeasonNumber ||
          (s.seasonLabel?.match(/season\s*(\d+)/i) ? parseInt(RegExp.$1, 10) : null);
        return sNum === effectiveSeasonNum;
      });
      if (byLabel) targetSeasonId = String(byLabel.id);
    }
  }

  return targetSeasonId;
}

// ─────────────────────────────────────────────────────────────────────────────
// HOOK: useAnimeProgress
// ─────────────────────────────────────────────────────────────────────────────

interface UseAnimeProgressArgs {
  id: string;
  anime: AnimeDetail | null;
  initialData?: any;
  seasons: SeasonInfo[];
  franchiseNodes: FranchiseNode[];
  currentSeason: SeasonInfo | null;
  currentSeasonInfo: any;
  currentSeasonId: string;
  currentSeasonNumber: number;
  displayTitle: string;
  displayPoster: string;
  episodes: Episode[];
  dedupedCurrentEps: Episode[];
}

export function useAnimeProgress({
  id,
  anime,
  initialData,
  seasons,
  franchiseNodes,
  currentSeason,
  currentSeasonInfo,
  currentSeasonId,
  currentSeasonNumber,
  displayTitle,
  displayPoster,
  episodes,
  dedupedCurrentEps,
}: UseAnimeProgressArgs) {
  const router = useRouter();
  const { status } = useSession();
  const { settings: siteSettings, updateSettings: updateSiteSettings } = useSiteSettings();
  const isInlinePlayer = siteSettings.playerStyle === "inline";

  const [playingSeason, setPlayingSeason] = useState<number>(1);
  const [playingEpisode, setPlayingEpisode] = useState<number>(1);
  const [hasActiveProgress, setHasActiveProgress] = useState(false);
  const [isProgressLoaded, setIsProgressLoaded] = useState(false);
  const [selectedEp, setSelectedEp] = useState<Episode | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [episodeNotice, setEpisodeNotice] = useState<string | null>(null);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("cinestream_anime_theater_mode") === "true";
      } catch {}
    }
    return false;
  });

  const playerRef = useRef<HTMLDivElement>(null);

  const activeSeasonWatchedId = String(currentSeasonId || anime?.id || id);
  const {
    isWatched: isEpisodeMarkedWatched,
    hasWatchedAny,
    markWatchedUpTo,
    toggleEpisodeWatched,
    markSeasonWatched,
    resetWatched,
  } = useWatchedEpisodes("anime", activeSeasonWatchedId, 1);

  // Reset per-route transient progress state on `id` change
  useEffect(() => {
    setHasActiveProgress(false);
    setIsProgressLoaded(false);
    setPlayingSeason(1);
    setPlayingEpisode(1);
    setSelectedEp(null);
    setIsPlaying(false);
    setEpisodeNotice(null);
  }, [id]);

  // Strict matcher bound to current anime
  const isAnimeMatching = useCallback(
    (targetMediaId: string | number | null | undefined, targetTitle?: string | null) => {
      return doesAnimeProgressMatch(
        id,
        anime,
        franchiseNodes,
        targetMediaId,
        targetTitle,
        [displayTitle, initialData?.name, (initialData as any)?.title],
        [
          currentSeasonId,
          initialData?.id,
          initialData?.idMal,
          ...(initialData?.seasons || []).flatMap((s: any) => [s?.id, s?.idMal]),
        ]
      );
    },
    [id, anime, initialData, currentSeasonId, franchiseNodes, displayTitle]
  );

  // Load active progress from URL, local active tracker, CW cache & server watch-history
  useEffect(() => {
    let initSeason = 1;
    let initEp = 1;
    let hasActive = false;
    let cwCacheFresh = false;

    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      const urlSeason = searchParams.get("season");
      const urlEp = searchParams.get("episode");
      const isAutoPlay = searchParams.get("autoplay") === "1";

      if (isAutoPlay || (urlEp && Number(urlEp) > 0)) {
        if (urlEp && Number(urlEp) > 0) initEp = Number(urlEp);
        if (urlSeason && Number(urlSeason) > 0) initSeason = Number(urlSeason);
        hasActive = true;
      } else {
        try {
          const activeShowRaw = localStorage.getItem("cinestream_active_anime_show");
          if (activeShowRaw) {
            const activeShow = JSON.parse(activeShowRaw);
            if (isAnimeMatching(activeShow?.id || activeShow?.mediaId, activeShow?.title)) {
              if (activeShow?.season && Number(activeShow.season) > 0) {
                initSeason = Number(activeShow.season);
              }
              const epNum = Number(activeShow?.episodeNum || activeShow?.episode || 0);
              if (epNum > 0) {
                initEp = epNum;
                hasActive = true;
              }
            }
          }
        } catch {}

        if (!hasActive) {
          try {
            const cwRaw = localStorage.getItem("cinestream_cw_cache");
            if (cwRaw) {
              const cw = JSON.parse(cwRaw);
              if (cw?.cachedAt && Date.now() - cw.cachedAt < 5 * 60 * 1000) {
                cwCacheFresh = true;
              }
              const found = (cw.items || []).find(
                (it: any) =>
                  it.mediaType === "anime" && isAnimeMatching(it.mediaId, it.title)
              );
              if (found && found.episode && Number(found.episode) > 0) {
                if (found.season && Number(found.season) > 0) initSeason = Number(found.season);
                initEp = Number(found.episode);
                hasActive = true;
              }
            }
          } catch {}
        }
      }
    }

    if (hasActive) {
      setPlayingSeason(initSeason);
      setPlayingEpisode(initEp);
      setHasActiveProgress(true);
    }

    let cancelled = false;
    if (status === "authenticated" && (!hasActive || !cwCacheFresh)) {
      fetch("/api/watch-history")
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled) return;
          if (data?.items && Array.isArray(data.items)) {
            const found = data.items.find(
              (it: any) =>
                it.mediaType === "anime" && isAnimeMatching(it.mediaId, it.title)
            );
            if (found && found.episode && Number(found.episode) > 0) {
              setPlayingSeason(Number(found.season || 1));
              setPlayingEpisode(Number(found.episode));
              setHasActiveProgress(true);
            }
          }
        })
        .catch(() => {});
    }

    setIsProgressLoaded(true);
    return () => {
      cancelled = true;
    };
  }, [id, anime?.id, anime?.name, isAnimeMatching, status]);

  // Real-time sync on watch history update or tab focus
  useEffect(() => {
    const handleWatchHistoryUpdate = () => {
      try {
        const activeShowRaw = localStorage.getItem("cinestream_active_anime_show");
        if (activeShowRaw) {
          const activeShow = JSON.parse(activeShowRaw);
          if (isAnimeMatching(activeShow?.id || activeShow?.mediaId, activeShow?.title)) {
            const s = Number(activeShow.season || 1);
            const e = Number(activeShow.episodeNum || activeShow.episode || 0);
            if (e > 0) {
              setPlayingSeason(s);
              setPlayingEpisode(e);
              setHasActiveProgress(true);
              return;
            }
          }
        }
        const cwRaw = localStorage.getItem("cinestream_cw_cache");
        if (cwRaw) {
          const cw = JSON.parse(cwRaw);
          const found = (cw.items || []).find(
            (it: any) => it.mediaType === "anime" && isAnimeMatching(it.mediaId, it.title)
          );
          if (found && found.episode && Number(found.episode) > 0) {
            setPlayingSeason(Number(found.season || 1));
            setPlayingEpisode(Number(found.episode));
            setHasActiveProgress(true);
          }
        }
      } catch {}
    };

    window.addEventListener("cinestream_watch_history_updated", handleWatchHistoryUpdate);
    window.addEventListener("focus", handleWatchHistoryUpdate);
    return () => {
      window.removeEventListener("cinestream_watch_history_updated", handleWatchHistoryUpdate);
      window.removeEventListener("focus", handleWatchHistoryUpdate);
    };
  }, [isAnimeMatching]);

  // Persist active anime tracker state
  useEffect(() => {
    if (typeof window !== "undefined" && isProgressLoaded && hasActiveProgress && (anime || id)) {
      try {
        localStorage.setItem(
          "cinestream_active_anime_show",
          JSON.stringify({
            id: String(anime?.id || id),
            mediaId: anime?.id || id,
            title: anime?.name || displayTitle,
            season: playingSeason,
            episodeNum: playingEpisode,
          })
        );
      } catch {}
    }
  }, [id, anime, displayTitle, playingSeason, playingEpisode, isProgressLoaded, hasActiveProgress]);

  // Synchronize selected episode with active progress in current season
  useEffect(() => {
    if (hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber) && playingEpisode) {
      const ep = dedupedCurrentEps.find((e) => Number(e.episodeNum) === Number(playingEpisode));
      if (ep) {
        setSelectedEp((prev) =>
          prev &&
          Number(prev.episodeNum) === Number(ep.episodeNum) &&
          String(prev.seasonId) === String(ep.seasonId)
            ? prev
            : ep
        );
      } else if (dedupedCurrentEps.length > 0) {
        setSelectedEp((prev) =>
          prev &&
          Number(prev.episodeNum) === Number(playingEpisode) &&
          String(prev.seasonId) === String(currentSeasonId)
            ? prev
            : {
                episodeId: `${currentSeasonId}-${playingEpisode}`,
                episodeNum: playingEpisode,
                title: `Episode ${playingEpisode}`,
                isReleased: true,
                seasonId: String(currentSeasonId),
                seasonNum: currentSeasonNumber,
              }
        );
      }
    }
  }, [hasActiveProgress, playingSeason, currentSeasonNumber, playingEpisode, dedupedCurrentEps, currentSeasonId]);

  // URL param restoration (`?episode=N&season=S&seasonId=ID&autoplay=1`)
  const autoPlayHandledRef = useRef<string | null>(null);
  useEffect(() => {
    if (!episodes.length || typeof window === "undefined") return;
    const urlParams = new URLSearchParams(window.location.search);
    const episodeParam = Number(urlParams.get("episode") || "");
    const seasonIdParam = urlParams.get("seasonId") || "";
    const autoPlay = urlParams.get("autoplay") === "1";

    if (episodeParam <= 0 && !autoPlay) return;

    const handleKey = `${id}:${episodeParam}:${seasonIdParam}:${autoPlay}`;
    const target =
      (episodeParam > 0
        ? episodes.find(
            (ep) =>
              (seasonIdParam ? String(ep.seasonId) === String(seasonIdParam) : true) &&
              ep.episodeNum === episodeParam
          )
        : null) ||
      episodes.find((ep) => ep.isReleased !== false) ||
      episodes[0];

    if (!target) return;

    if (!selectedEp || selectedEp.episodeNum === 1 || episodeParam > 0) {
      setSelectedEp(target);
    }

    if (autoPlay && autoPlayHandledRef.current !== handleKey) {
      autoPlayHandledRef.current = handleKey;
      if (isInlinePlayer) {
        setPlayingSeason(currentSeasonNumber);
        setPlayingEpisode(target.episodeNum);
        setHasActiveProgress(true);
        setIsPlaying(true);
        setTimeout(() => {
          playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
      } else {
        router.push(
          `/watch/anime/${target.seasonId || currentSeasonId || anime?.id || id}/${target.episodeNum}`
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodes, id, isInlinePlayer]);

  // Watch / Play episode handler — 100% `/watch/anime/[id]/[episode]` handoff contract
  const handleWatchEpisode = useCallback(
    (ep: Episode) => {
      if (ep.isReleased === false) {
        setEpisodeNotice(`Episode ${ep.episodeNum} hasn't been released yet.`);
        return;
      }
      setEpisodeNotice(null);
      setPlayingSeason(currentSeasonNumber);
      setPlayingEpisode(ep.episodeNum);
      setHasActiveProgress(true);
      setSelectedEp(ep);

      if (siteSettings.autoMarkPreviousWatched !== false) {
        markWatchedUpTo(ep.episodeNum);
      }

      try {
        localStorage.setItem(
          "cinestream_active_anime_show",
          JSON.stringify({
            id: String(anime?.id || id),
            mediaId: anime?.id || id,
            title: anime?.name || displayTitle,
            season: currentSeasonNumber,
            episodeNum: ep.episodeNum,
          })
        );
      } catch {}

      const target = ep.seasonId || currentSeasonId || anime?.id || id;
      const seasonQuery = currentSeasonNumber > 1 ? `?season=${currentSeasonNumber}` : "";

      // Mandatory handoff payload for `/watch/anime/[id]/[episode]`
      try {
        if (anime) {
          const matchedSeason =
            seasons.find((s) => String(s.id) === String(target)) || currentSeason || null;
          const resolvedMalId =
            matchedSeason?.idMal ??
            (currentSeasonInfo as any)?.idMal ??
            (String(target) === String(anime.id) ? anime.idMal : null) ??
            anime.idMal ??
            null;
          sessionStorage.setItem(
            `cinestream_anime_${target}`,
            JSON.stringify({
              ...anime,
              id: String(target),
              idMal: resolvedMalId ? String(resolvedMalId) : null,
              tmdbId:
                matchedSeason?.tmdbId ||
                (currentSeasonInfo as any)?.tmdbId ||
                anime.tmdbId ||
                null,
              tmdbSeason:
                matchedSeason?.tmdbSeasonNumber ||
                (currentSeasonInfo as any)?.tmdbSeasonNumber ||
                currentSeasonNumber ||
                1,
              episodeOffset:
                matchedSeason?.episodeOffset ||
                (currentSeasonInfo as any)?.episodeOffset ||
                0,
              totalEpisodes: matchedSeason?.totalEpisodes || anime.totalEpisodes || null,
              seasonNumber: currentSeasonNumber,
            })
          );
        }
      } catch {}

      if (isInlinePlayer) {
        const numericMediaId = parseInt(String(anime?.id || id).replace(/\D/g, ""), 10) || 0;
        if (numericMediaId > 0) {
          try {
            const saved = localStorage.getItem("cinestream_cw_cache");
            const parsed = saved ? JSON.parse(saved) : { items: [] };
            const items: any[] = Array.isArray(parsed.items) ? parsed.items : [];
            const updatedItem = {
              id: numericMediaId,
              mediaId: numericMediaId,
              mediaType: "anime",
              title: displayTitle || anime?.name || "Anime",
              posterPath: displayPoster || anime?.poster || null,
              season: currentSeasonNumber,
              episode: ep.episodeNum,
              episodeName: ep.title || `Episode ${ep.episodeNum}`,
              watchedAt: new Date().toISOString(),
            };
            const filtered = items.filter(
              (it) => !(String(it.mediaId) === String(numericMediaId) && it.mediaType === "anime")
            );
            filtered.unshift(updatedItem);
            localStorage.setItem(
              "cinestream_cw_cache",
              JSON.stringify({ items: filtered.slice(0, 30), cachedAt: Date.now() })
            );
            window.dispatchEvent(new Event("cinestream_watch_history_updated"));
          } catch {}

          if (status === "authenticated") {
            fetch("/api/watch-history", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                mediaId: numericMediaId,
                mediaType: "anime",
                title: displayTitle || anime?.name || "Anime",
                posterPath: displayPoster || anime?.poster || null,
                season: currentSeasonNumber,
                episode: ep.episodeNum,
                episodeName: ep.title || `Episode ${ep.episodeNum}`,
              }),
            }).catch(() => {});
          }
        }

        if (typeof window !== "undefined") {
          try {
            const url = new URL(window.location.href);
            url.searchParams.set("episode", String(ep.episodeNum));
            window.history.replaceState({}, "", url.toString());
          } catch {}
        }

        setIsPlaying(true);
        setTimeout(() => {
          playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 100);
        return;
      }

      router.push(`/watch/anime/${target}/${ep.episodeNum}${seasonQuery}`);
    },
    [
      anime,
      currentSeason,
      currentSeasonId,
      currentSeasonInfo,
      currentSeasonNumber,
      displayPoster,
      displayTitle,
      id,
      isInlinePlayer,
      markWatchedUpTo,
      router,
      seasons,
      siteSettings.autoMarkPreviousWatched,
      status,
    ]
  );

  const handleResetWatched = useCallback(() => {
    resetWatched();
    setHasActiveProgress(false);
    setPlayingEpisode(1);
    setSelectedEp(null);
    try {
      const raw = localStorage.getItem("cinestream_active_anime_show");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (String(parsed?.id) === String(anime?.id || id)) {
          localStorage.removeItem("cinestream_active_anime_show");
        }
      }
    } catch {}
  }, [anime?.id, id, resetWatched]);

  const handleToggleTheater = useCallback(() => {
    setIsTheaterMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("cinestream_anime_theater_mode", String(next));
      } catch {}
      return next;
    });
  }, []);

  return {
    siteSettings,
    updateSiteSettings,
    isInlinePlayer,
    playingSeason,
    playingEpisode,
    hasActiveProgress,
    selectedEp,
    setSelectedEp,
    isPlaying,
    setIsPlaying,
    episodeNotice,
    setEpisodeNotice,
    isTheaterMode,
    handleToggleTheater,
    playerRef,
    isEpisodeMarkedWatched,
    hasWatchedAny,
    toggleEpisodeWatched,
    markSeasonWatched,
    handleWatchEpisode,
    handleResetWatched,
  };
}
