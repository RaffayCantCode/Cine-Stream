"use client";

import React, { Component, type ReactNode, useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { Sidebar } from "@/components/Sidebar";
import { AnimeCard } from "@/components/AnimeCard";
import { WatchlistButton } from "@/components/WatchlistButton";
import { EpisodeViewSelector, EpisodeListView, EpisodeGridView, EpisodeNumbersView, EpisodePagination, EpisodeChunkBar, EpisodeControlsToolbar, type EpisodeItem, type EpisodeViewMode } from "@/components/episodes/EpisodeViews";
import { EndsAtBadge } from "@/components/EndsAtBadge";
import { usePageContentReady } from "@/lib/pageLoad";
import { useMediaLogo } from "@/components/MediaLogo";
import { fetchJson, cn, getRecommendationReason } from "@/lib/utils";
import {
  buildPaletteFromColor,
  buildPaletteFromSeed,
  fetchAniListCoverColor,
  getCachedCoverPalette,
  setCachedCoverPalette,
  resolveAnimeCoverPalette,
  withAlpha,
  readableTextOn,
  type CoverPalette,
} from "@/lib/cover-palette";
import {
  ANIME_API_VERSION,
  animeEpisodesCacheKey,
  animeMetaCacheKey,
  animeMetaUrl,
  getAnimePreview,
  getInFlightAnimePreload,
} from "@/lib/anime-cache";
import type { SeasonInfo } from "@/lib/anime-fetch";
import { useTheme } from "@/context/ThemeContext";
import { AnimeSeasonSelector, type FranchiseNodeItem } from "@/components/AnimeSeasonSelector";
import { Star, ArrowLeft, ChevronLeft, ChevronRight, ChevronDown, Play, Film, CalendarDays, ListVideo, Radio, Clock, Tv, X, Building2, Sparkles, RotateCcw, CheckCircle2 } from "lucide-react";
import { useSiteSettings, useWatchedEpisodes } from "@/lib/user-settings";
import { ANIME_EMBED_ORIGINS, prewarmEmbedOrigins } from "@/lib/embed-warmup";

const AnimePlayer = dynamic(() => import("@/components/AnimePlayer").then((m) => m.AnimePlayer), { ssr: false });

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

interface AnimeDetail {
  id: string;
  idMal?: string | null;
  name: string;
  hasEnglishTitle?: boolean;
  jname?: string | null;
  poster: string;
  description?: string;
  type?: string | null;
  rating?: string | null;
  score?: string | null;
  status?: string | null;
  genres?: string[];
  totalEpisodes?: number;
  seasons: SeasonInfo[];
  season?: string | null;
  seasonYear?: number | null;
  format?: string | null;
  openedSeasonId?: string | null;
  tmdbId?: number | null;
  duration?: number | null;
  trailerId?: string | null;
  nextAiringEpisode?: { episode: number; airingAt: number; timeUntilAiring: number } | null;
  backdrop?: string | null;
  bannerImage?: string | null;
  logoUrl?: string | null;
  popularity?: number | null;
  studios?: string[];
  startDate?: { year?: number | null; month?: number | null; day?: number | null } | null;
  endDate?: { year?: number | null; month?: number | null; day?: number | null } | null;
  coverColor?: string | null;
}

interface Episode {
  episodeId: string;
  episodeNum: number;
  title?: string;
  thumbnail?: string | null;
  malUrl?: string | null;
  isFiller?: boolean;
  releasedDate?: string;
  isReleased?: boolean;
  description?: string;
  vote_average?: number;
  vote_count?: number;
  runtime?: number;
  seasonNum?: number;
  seasonId?: string;
  seasonName?: string;
  seasonMalId?: number | null;
  isPlaceholder?: boolean;
}

interface FranchiseNode {
  id: string;
  idMal?: number | null;
  title: string;
  episodes?: number | null;
  totalEpisodes?: number | null;
  format?: string | null;
  seasonYear?: number | null;
  coverImage?: string | null;
  bannerImage?: string | null;
  tmdbId?: number | null;
  tmdbSeasonNumber?: number | null;
  episodeOffset?: number;
}

interface SeasonLoadHints {
  tmdbId?: number | null;
  tmdbSeason?: number | null;
  episodeOffset?: number | null;
  seasonName?: string | null;
  totalEpisodes?: number | null;
  isUpcoming?: boolean;
  isUnavailable?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

const JAPANESE_SCRIPT_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;

function isLikelyJapaneseText(str?: string | null): boolean {
  return Boolean(str && typeof str === "string" && JAPANESE_SCRIPT_RE.test(str));
}

export function getSafeAnimeTitle(raw: any): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw;
  if (typeof raw === "object") {
    return raw.english || raw.romaji || raw.native || raw.name || raw.title || "";
  }
  return String(raw);
}

export function getSafeAnimeDescription(raw: any): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw.replace(/<[^>]*>/g, "").trim();
  if (typeof raw === "object") {
    return getSafeAnimeTitle(raw);
  }
  return String(raw);
}

function safeSessionSet(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(key, value);
  } catch {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && (k.startsWith("cs_anime_") || k.startsWith("cs_recs_") || k.startsWith("logo_") || k.startsWith("artwork_"))) {
          sessionStorage.removeItem(k);
        }
      }
      sessionStorage.setItem(key, value);
    } catch {}
  }
}

function formatAnimeStatus(raw?: string | null): { label: string; style: "finished" | "airing" | "upcoming" } {
  if (!raw) return { label: "FINISHED", style: "finished" };
  const s = raw.toUpperCase().replace(/_/g, " ").trim();
  if (s.includes("RELEASING") || s.includes("CURRENTLY AIRING") || s === "AIRING") return { label: "CURRENTLY AIRING", style: "airing" };
  if (s.includes("NOT YET") || s.includes("UPCOMING") || s.includes("CANCELLED")) return { label: "NOT YET AIRED", style: "upcoming" };
  return { label: "FINISHED", style: "finished" };
}

type PartialDate = { year?: number | null; month?: number | null; day?: number | null } | null | undefined;

function formatDatePart(date: PartialDate): string | null {
  if (!date?.year) return null;
  if (!date.month) return String(date.year);
  const parsed = new Date(date.year, date.month - 1, date.day || 1);
  if (Number.isNaN(parsed.getTime())) return String(date.year);
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: date.day ? "numeric" : undefined,
    year: "numeric",
  });
}

function formatAiredRange(start?: PartialDate, end?: PartialDate): string | null {
  const from = formatDatePart(start);
  const to = formatDatePart(end);
  if (!from && !to) return null;
  if (from && to && from !== to) return `${from} – ${to}`;
  return from || to;
}

function formatSeasonLabel(season?: string | null, year?: number | null): string | null {
  if (!season && !year) return null;
  const label = season ? season.charAt(0).toUpperCase() + season.slice(1).toLowerCase() : "";
  return [label, year].filter(Boolean).join(" ") || null;
}

interface CachedAnimeMetaResult {
  anime: AnimeDetail;
  franchiseNodes: FranchiseNode[];
  openedSeasonId: string;
  tmdbSeasonMap?: Record<string, number>;
  fromInitialData?: boolean;
}

function doesAnimeProgressMatch(
  routeId: string,
  animeObj: { id?: string | number | null; idMal?: string | number | null; name?: any; jname?: string | null; title?: any; tmdbId?: any; seasons?: any[] } | null | undefined,
  nodes: FranchiseNode[] | null | undefined,
  targetMediaId: string | number | null | undefined,
  targetTitle?: string | null,
  extraTitles?: (string | null | undefined)[],
  extraIds?: (string | number | null | undefined)[]
): boolean {
  if (!targetMediaId && !targetTitle) return false;
  const strTargetId = String(targetMediaId || "").trim();
  const cleanTargetId = strTargetId.replace(/\D/g, "");

  const allRelatedIds = new Set<string>([
    String(routeId || "").trim(),
    String(animeObj?.id || "").trim(),
    String((animeObj as any)?.tmdbId || "").trim(),
    String(animeObj?.idMal || "").trim(),
    ...(extraIds || []).map((v) => String(v || "").trim()),
    ...(animeObj?.seasons || []).flatMap((s: any) => [String(s.id || "").trim(), String(s.idMal || "").trim(), String(s.tmdbId || "").trim()]),
    ...(nodes || []).flatMap((n: any) => [String(n.id || "").trim(), String(n.idMal || "").trim(), String(n.tmdbId || "").trim()]),
  ]);
  allRelatedIds.delete("");

  if (strTargetId && allRelatedIds.has(strTargetId)) return true;
  if (cleanTargetId) {
    for (const rid of allRelatedIds) {
      const cleanRid = rid.replace(/\D/g, "");
      if (cleanRid && cleanRid === cleanTargetId) return true;
    }
  }

  if (targetTitle) {
    const cleanTargetTitle = getSafeAnimeTitle(targetTitle).toLowerCase().trim();
    const candidates = [
      animeObj?.name,
      animeObj?.title,
      animeObj?.jname,
      ...(extraTitles || []),
    ]
      .filter(Boolean)
      .map((t) => getSafeAnimeTitle(t).toLowerCase().trim());

    for (const cand of candidates) {
      if (!cand || !cleanTargetTitle) continue;
      if (cand === cleanTargetTitle) return true;
      if (cand.length >= 4 && cleanTargetTitle.length >= 4) {
        if (cand.replace(/[^a-z0-9]/g, "") === cleanTargetTitle.replace(/[^a-z0-9]/g, "")) return true;
        if (cand.includes(cleanTargetTitle) || cleanTargetTitle.includes(cand)) return true;
      }
    }
  }

  return false;
}

function resolveTargetSeasonIdForAnime(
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
      : (metaOpenedSeasonId || animeObj?.openedSeasonId || availableSeasons.find((s: SeasonInfo) => s.isCurrent)?.id || animeObj?.id || routeId)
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
        if (p?.season && Number(p.season) > 1 && doesAnimeProgressMatch(routeId, animeObj, nodes, p?.id || p?.mediaId, p?.title)) {
          effectiveSeasonNum = Number(p.season);
        }
      }
      if (effectiveSeasonNum <= 0) {
        const cw = localStorage.getItem("cinestream_cw_cache");
        if (cw) {
          const p = JSON.parse(cw);
          const found = (p?.items || []).find(
            (it: any) => it.mediaType === "anime" && doesAnimeProgressMatch(routeId, animeObj, nodes, it.mediaId, it.title)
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
        const sNum = s.tmdbSeasonNumber || (s.seasonLabel?.match(/season\s*(\d+)/i) ? parseInt(RegExp.$1, 10) : null);
        return sNum === effectiveSeasonNum;
      });
      if (byLabel) targetSeasonId = String(byLabel.id);
    }
  }

  return targetSeasonId;
}

function readCachedAnimeMeta(id: string, initialData?: any): CachedAnimeMetaResult | null {
  if (!id) return null;
  if (initialData?.id && !(initialData as any)?._isPreviewSeed) {
    const nodes = Array.isArray(initialData.franchiseNodes) ? initialData.franchiseNodes : [];
    const anime = initialData as AnimeDetail;
    const openedSeasonId = resolveTargetSeasonIdForAnime(id, anime, initialData.openedSeasonId, initialData.tmdbSeasonMap, nodes);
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
    if (!p?.success || !p?.data?.anime || (p.data.anime as any)?._isPreviewSeed) return null;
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
    const openedSeasonId = resolveTargetSeasonIdForAnime(id, anime, p.data.openedSeasonId, p.data.tmdbSeasonMap, nodes);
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

interface CachedSeasonEpisodes {
  episodes: Episode[];
  seasonOverview: string | null;
  totalEpisodes?: number | null;
  isPaginated?: boolean;
  rangeStart?: number;
  rangeEnd?: number;
}

function readCachedSeasonEpisodes(
  id: string,
  seasonId: string
): CachedSeasonEpisodes | null {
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
          totalEpisodes: typeof p.totalEpisodes === "number" && p.totalEpisodes > 0 ? p.totalEpisodes : null,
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

const PALETTE_TIMEOUT_MS = 550;

// Direct browser fallback from residential IP when server API is blocked or unreachable
async function clientFetchAnimeFallback(
  rawId: string,
  signal?: AbortSignal
): Promise<{ anime: AnimeDetail; franchiseNodes?: FranchiseNode[]; tmdbSeasonMap?: Record<string, number> } | null> {
  const idStr = String(rawId || "").trim();
  const isKitsu = idStr.startsWith("kitsu-");
  const numOnly = parseInt(idStr.replace(/\D/g, ""), 10);

  // 1. Direct AniList GraphQL query from browser (residential IP)
  if (!isKitsu && !isNaN(numOnly) && numOnly > 0) {
    try {
      const q = `query ($id: Int) {
        Media(id: $id, type: ANIME, isAdult: false) {
          id
          idMal
          title { romaji english native }
          coverImage { large extraLarge color }
          bannerImage
          format
          season
          seasonYear
          status
          averageScore
          genres
          description
          episodes
          duration
          trailer { id site }
          nextAiringEpisode { episode airingAt timeUntilAiring }
          popularity
          startDate { year month day }
          endDate { year month day }
          studios { nodes { name isAnimationStudio } }
          relations {
            edges {
              relationType
              node {
                id
                idMal
                title { romaji english native }
                episodes
                status
                season
                seasonYear
                format
                duration
                bannerImage
                coverImage { large extraLarge }
              }
            }
          }
        }
      }`;

      const res = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ query: q, variables: { id: numOnly } }),
        signal: signal || AbortSignal.timeout(6000),
      });

      if (res.ok) {
        const json = await res.json();
        const media = json?.data?.Media;
        if (media) {
          const englishTitle =
            typeof media.title?.english === "string" &&
            media.title.english.trim() &&
            !isLikelyJapaneseText(media.title.english)
              ? media.title.english.trim()
              : null;
          const title = getSafeAnimeTitle(englishTitle || media.title?.romaji || media.title?.native || "Anime");
          const poster = media.coverImage?.extraLarge || media.coverImage?.large || "";
          const banner = media.bannerImage || null;
          const isMovie = media.format === "MOVIE";
          const eps = isMovie ? 1 : (media.episodes || 12);
          const score = media.averageScore ? (media.averageScore / 10).toFixed(1) : null;
          const desc = getSafeAnimeDescription(media.description);

          const nodes: FranchiseNode[] = [{
            id: String(media.id),
            idMal: media.idMal ? Number(media.idMal) : null,
            title,
            episodes: eps,
            totalEpisodes: eps,
            format: media.format || "TV",
            seasonYear: media.seasonYear || null,
            coverImage: poster,
            bannerImage: banner,
          }];

          if (Array.isArray(media.relations?.edges)) {
            for (const edge of media.relations.edges) {
              const rel = edge.relationType;
              if (["SEQUEL", "PREQUEL", "ALTERNATIVE", "SIDE_STORY", "SPIN_OFF"].includes(rel) && edge.node?.id) {
                const n = edge.node;
                nodes.push({
                  id: String(n.id),
                  idMal: n.idMal ? Number(n.idMal) : null,
                  title: getSafeAnimeTitle(n.title?.english || n.title?.romaji || n.title?.native || "Season"),
                  episodes: n.episodes || null,
                  totalEpisodes: n.episodes || null,
                  format: n.format || "TV",
                  seasonYear: n.seasonYear || null,
                  coverImage: n.coverImage?.extraLarge || n.coverImage?.large || null,
                  bannerImage: n.bannerImage || null,
                });
              }
            }
          }

          const seasons: SeasonInfo[] = nodes.map((node, idx) => ({
            id: String(node.id),
            name: node.title,
            seasonLabel: node.format === "MOVIE" ? `Movie ${idx + 1}` : (nodes.length > 1 ? `Season ${idx + 1}` : "Season 1"),
            totalEpisodes: node.totalEpisodes || node.episodes || eps,
            isCurrent: String(node.id) === String(media.id),
            idMal: node.idMal,
            seasonYear: node.seasonYear,
            status: media.status,
            coverImage: node.coverImage || poster,
            bannerImage: node.bannerImage || banner,
          }));

          const anime: AnimeDetail = {
            id: String(media.id),
            idMal: media.idMal ? String(media.idMal) : null,
            name: title,
            hasEnglishTitle: Boolean(englishTitle),
            jname: media.title?.native || null,
            poster,
            bannerImage: banner,
            description: desc,
            type: media.format || "TV",
            format: media.format || "TV",
            rating: score,
            score,
            status: media.status || null,
            genres: media.genres || [],
            totalEpisodes: eps,
            seasons,
            season: media.season || null,
            seasonYear: media.seasonYear || null,
            openedSeasonId: String(media.id),
            trailerId: media.trailer?.site === "youtube" ? media.trailer.id : null,
            duration: media.duration || null,
            nextAiringEpisode: media.nextAiringEpisode || null,
            popularity: typeof media.popularity === "number" ? media.popularity : null,
            studios: Array.isArray(media.studios?.nodes)
              ? media.studios.nodes
                  .filter((studio: any) => studio?.isAnimationStudio !== false)
                  .map((studio: any) => studio?.name)
                  .filter(Boolean)
              : [],
            startDate: media.startDate || null,
            endDate: media.endDate || null,
            coverColor: media.coverImage?.color || null,
          };

          return { anime, franchiseNodes: nodes };
        }
      }
    } catch (err) {
      console.warn("[AnimeClient] AniList direct client query failed:", err);
    }
  }

  // 2. Direct Kitsu API query from browser (only for real Kitsu IDs — a plain
  // numeric ID here is an AniList ID and would resolve to a different anime)
  if (isKitsu) {
    try {
      const cleanKitsuId = idStr.replace(/^kitsu-/, "").trim();
      const kRes = await fetch(`https://kitsu.io/api/edge/anime/${encodeURIComponent(cleanKitsuId)}?include=categories`, {
        headers: { "Accept": "application/vnd.api+json" },
        signal: signal || AbortSignal.timeout(6000),
      });

      if (kRes.ok) {
        const kJson = await kRes.json();
        const kData = kJson?.data;
        if (kData) {
          const attr = kData.attributes || {};
          const kitsuEnglish = [attr.titles?.en, attr.titles?.en_us, attr.titles?.en_gb]
            .find((t) => typeof t === "string" && t.trim() && !isLikelyJapaneseText(t))
            ?.trim() || null;
          const title = getSafeAnimeTitle(kitsuEnglish || attr.canonicalTitle || attr.titles?.en_jp || "Anime");
          const poster = attr.posterImage?.large || attr.posterImage?.original || "";
          const banner = attr.coverImage?.large || attr.coverImage?.original || null;
          const eps = attr.episodeCount || 1;
          const score = attr.averageRating ? (parseFloat(attr.averageRating) / 10).toFixed(1) : null;
          const desc = getSafeAnimeDescription(attr.synopsis || attr.description);

          const seasonInfo: SeasonInfo = {
            id: `kitsu-${kData.id}`,
            name: title,
            seasonLabel: "Season 1",
            totalEpisodes: eps,
            isCurrent: true,
            coverImage: poster,
            bannerImage: banner,
          };

          const anime: AnimeDetail = {
            id: `kitsu-${kData.id}`,
            name: title,
            hasEnglishTitle: Boolean(kitsuEnglish),
            jname: attr.titles?.ja_jp || null,
            poster,
            bannerImage: banner,
            description: desc,
            type: (attr.subtype || "TV").toUpperCase(),
            format: (attr.subtype || "TV").toUpperCase(),
            rating: score,
            score,
            status: attr.status === "current" ? "RELEASING" : (attr.status === "finished" ? "FINISHED" : "NOT_YET_RELEASED"),
            genres: [],
            totalEpisodes: eps,
            seasons: [seasonInfo],
            openedSeasonId: `kitsu-${kData.id}`,
          };

          return { anime, franchiseNodes: [] };
        }
      }
    } catch (err) {
      console.warn("[AnimeClient] Kitsu direct client query failed:", err);
    }
  }

  // 3. Direct AniZip mappings query from browser
  try {
    const param = isKitsu
      ? `kitsu_id=${idStr.replace("kitsu-", "")}`
      : !isNaN(numOnly) && numOnly > 0
      ? `anilist_id=${numOnly}`
      : null;

    if (param) {
      const azRes = await fetch(`https://api.ani.zip/mappings?${param}`, {
        signal: signal || AbortSignal.timeout(4000),
      });
      if (azRes.ok) {
        const az = await azRes.json();
        const titles = az?.titles || {};
        const azEnglish = [titles.en, titles["en-us"], titles.en_us]
          .find((t) => typeof t === "string" && t.trim() && !isLikelyJapaneseText(t))
          ?.trim() || null;
        const title = getSafeAnimeTitle(azEnglish || titles["x-jat"] || az?.mappings?.canonicalTitle || titles.ja || "Anime");
        const poster = az?.images?.[0]?.url || "";
        const eps = az?.episodes ? Object.keys(az.episodes).length : 12;

        const seasonInfo: SeasonInfo = {
          id: idStr,
          name: title,
          seasonLabel: "Season 1",
          totalEpisodes: eps,
          isCurrent: true,
          coverImage: poster,
          bannerImage: null,
        };

        const anime: AnimeDetail = {
          id: idStr,
          name: title,
          hasEnglishTitle: Boolean(azEnglish),
          jname: titles.ja || null,
          poster,
          bannerImage: null,
          description: "Anime details loaded from secondary metadata service.",
          type: (az?.mappings?.type || "TV").toUpperCase(),
          format: (az?.mappings?.type || "TV").toUpperCase(),
          rating: null,
          score: null,
          status: "FINISHED",
          genres: [],
          totalEpisodes: eps,
          seasons: [seasonInfo],
          openedSeasonId: idStr,
        };

        return { anime, franchiseNodes: [] };
      }
    }
  } catch {}

  return null;
}

class AnimeContentErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { hasError: boolean; error: Error | null; retryCount: number }> {
  private autoRetryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(props: { children: ReactNode; fallback?: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null, retryCount: 0 };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("[AnimeContentErrorBoundary] Caught exception in anime content:", error, errorInfo);

    // Auto-retry once silently for transient hydration/timing errors (params not yet ready)
    if (this.state.retryCount < 1) {
      this.autoRetryTimer = setTimeout(() => {
        this.setState((prev) => ({ hasError: false, error: null, retryCount: prev.retryCount + 1 }));
      }, 100);
    }
  }

  componentWillUnmount() {
    if (this.autoRetryTimer) clearTimeout(this.autoRetryTimer);
  }

  render() {
    if (this.state.hasError && this.state.retryCount >= 1) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div className="px-5 md:px-12 max-w-screen-2xl mx-auto pt-16">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center backdrop-blur-xl max-w-lg mx-auto space-y-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/20 text-purple-300 flex items-center justify-center mx-auto text-xl font-bold">
              !
            </div>
            <div className="text-xl font-black text-white">Something went wrong displaying this anime</div>
            <div className="text-sm text-white/60">An unexpected rendering issue occurred. You can retry or head back to the anime directory.</div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => this.setState({ hasError: false, error: null, retryCount: 0 })}
                className="px-5 py-2.5 rounded-xl bg-white text-black text-sm font-bold hover:bg-white/90 transition-all active:scale-95 shadow-md"
              >
                Retry
              </button>
              <Link
                href="/anime"
                className="px-5 py-2.5 rounded-xl bg-[#4B5694] hover:bg-[#5a67ad] text-white text-sm font-bold transition-all active:scale-95 shadow-md"
              >
                Back to Anime
              </Link>
            </div>
          </div>
        </div>
      );
    }
    if (this.state.hasError) {
      // Auto-retrying silently — show a spinner while we wait
      return (
        <div className="min-h-screen w-full flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#7288AE] animate-spin" />
        </div>
      );
    }
    return this.props.children;
  }
}

const FRANCHISE_CACHE = new Map<string, FranchiseNode[]>();

// ─────────────────────────────────────────────────────────────────────────────
// HERO INFO RAIL
// ─────────────────────────────────────────────────────────────────────────────

function MetaStat({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5 transition-colors hover:border-white/[0.14] hover:bg-white/[0.055] md:flex-row md:items-center md:justify-between md:gap-3">
      <span className="flex shrink-0 items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/35">
        <Icon className="h-3 w-3 text-[color:var(--anime-accent)]" />
        {label}
      </span>
      <span className="min-w-0 text-[13px] font-black text-white md:text-right">{value}</span>
    </div>
  );
}

function TrailerButton({ trailerId, onClick }: { trailerId?: string | null; onClick: () => void }) {
  if (!trailerId) return null;
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-5 py-3.5 text-sm font-bold text-white shadow-lg backdrop-blur-md transition-all hover:bg-white/20 active:scale-95 sm:px-6 sm:py-4"
    >
      <Film className="h-4 w-4 shrink-0 text-[color:var(--anime-accent)]" />
      <span>Trailer</span>
    </button>
  );
}


// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

export default function AnimeClient({ initialData }: { initialData?: any | null } = {}) {
  const router = useRouter();
  const params = useParams();
  // Normalize id: always a string even if params haven't hydrated yet on first SSR render
  const id = (params?.id as string) || "";
  const { data: session, status } = useSession();
  const [playingSeason, setPlayingSeason] = useState<number>(1);
  const [playingEpisode, setPlayingEpisode] = useState<number>(1);
  const [hasActiveProgress, setHasActiveProgress] = useState(false);
  const [isProgressLoaded, setIsProgressLoaded] = useState(false);

  // ── Core state ───────────────────────────────────────────────────────────
  const initSnapshotRef = useRef<{
    meta: CachedAnimeMetaResult | null;
    targetSeasonId: string;
    episodesData: CachedSeasonEpisodes | null;
    palette: CoverPalette | null;
  } | null>(null);

  if (!initSnapshotRef.current) {
    const meta = readCachedAnimeMeta(id, initialData);
    const preview = !meta?.anime ? getAnimePreview(id) : null;
    const metaNodes = meta?.franchiseNodes?.length
      ? meta.franchiseNodes
      : initialData?.franchiseNodes;
    const targetSeasonId = resolveTargetSeasonIdForAnime(
      id,
      meta?.anime || initialData || null,
      (meta as any)?.openedSeasonId ?? initialData?.openedSeasonId,
      meta?.tmdbSeasonMap ?? initialData?.tmdbSeasonMap,
      metaNodes
    );
    const episodesData =
      typeof window !== "undefined" && id && meta?.anime
        ? readCachedSeasonEpisodes(id, targetSeasonId)
        : null;
    const seededFromMeta = (meta?.anime?.coverColor || preview?.coverColor)
      ? buildPaletteFromColor(meta?.anime?.coverColor || preview?.coverColor)
      : null;
    const cachedPalette =
      typeof window !== "undefined" && id ? getCachedCoverPalette(id) : null;
    initSnapshotRef.current = {
      meta: meta || (preview ? { anime: preview as AnimeDetail, franchiseNodes: [], openedSeasonId: id } : null),
      targetSeasonId,
      episodesData,
      palette: cachedPalette || seededFromMeta,
    };
  }

  const mountSnapshot = initSnapshotRef.current;

  const [anime, setAnime] = useState<AnimeDetail | null>(
    () => mountSnapshot.meta?.anime || null
  );
  const [settledMetaId, setSettledMetaId] = useState<string | null>(() =>
    mountSnapshot.meta?.anime && !(mountSnapshot.meta.anime as any)._isPreviewSeed ? id : null
  );
  const [isLoading, setIsLoading] = useState(() => !mountSnapshot.meta?.anime);

  const [episodes, setEpisodes] = useState<Episode[]>(
    () => mountSnapshot.episodesData?.episodes || []
  );
  const [settledEpisodesId, setSettledEpisodesId] = useState<string | null>(() =>
    mountSnapshot.episodesData ? id : null
  );
  const [episodesLoading, setEpisodesLoading] = useState(
    () => !mountSnapshot.episodesData
  );
  const [error, setError] = useState<string | null>(null);
  const [selectedEp, setSelectedEp] = useState<Episode | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [episodeNotice, setEpisodeNotice] = useState<string | null>(null);
  const [descExpanded, setDescExpanded] = useState(false);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [franchiseNodes, setFranchiseNodes] = useState<FranchiseNode[]>(() => {
    const nodes = mountSnapshot.meta?.franchiseNodes;
    if (nodes && nodes.length > 1) return nodes;
    if (initialData?.franchiseNodes?.length > 1) return initialData.franchiseNodes;
    return [];
  });
  const [currentSeasonId, setCurrentSeasonId] = useState<string>(
    () => mountSnapshot.targetSeasonId || id
  );
  const [seasonOverview, setSeasonOverview] = useState<string | null>(
    () => mountSnapshot.episodesData?.seasonOverview || null
  );
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const [episodeSearchQuery, setEpisodeSearchQuery] = useState("");
  const [episodeSortOrder, setEpisodeSortOrder] = useState<"asc" | "desc">("asc");
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("cinestream_anime_theater_mode") === "true";
      } catch {}
    }
    return false;
  });
  const playerRef = useRef<HTMLDivElement>(null);
  const { settings: siteSettings, updateSettings: updateSiteSettings } = useSiteSettings();
  const isInlinePlayer = siteSettings.playerStyle === "inline";
  const episodeView: EpisodeViewMode = siteSettings.animeEpisodeViewMode;
  const activeSeasonWatchedId = String(currentSeasonId || anime?.id || id);
  const {
    isWatched: isEpisodeMarkedWatched,
    hasWatchedAny,
    markWatchedUpTo,
    toggleEpisodeWatched,
    markSeasonWatched,
    resetWatched,
  } = useWatchedEpisodes("anime", activeSeasonWatchedId, 1);
  const [episodePage, setEpisodePage] = useState(1);
  const [listChunkIndex, setListChunkIndex] = useState(0);
  const [seasonTotalEpisodes, setSeasonTotalEpisodes] = useState<number | null>(() => {
    const fromEps = mountSnapshot.episodesData?.totalEpisodes;
    if (fromEps && fromEps > 0) return fromEps;
    const metaTot = mountSnapshot.meta?.anime?.totalEpisodes;
    if (metaTot && metaTot > 0 && metaTot !== 1500) return metaTot;
    return null;
  });
  const [rangeLoading, setRangeLoading] = useState(false);
  const loadedRangesRef = useRef<Set<string>>(
    new Set(
      mountSnapshot.episodesData?.isPaginated && mountSnapshot.episodesData?.episodes?.length
        ? [
            `${String(mountSnapshot.targetSeasonId || id)}:${mountSnapshot.episodesData.rangeStart || 1}-${mountSnapshot.episodesData.rangeEnd || mountSnapshot.episodesData.episodes.length}`,
          ]
        : []
    )
  );
  const inFlightRangesRef = useRef<Set<string>>(new Set());
  const [paletteState, setPaletteState] = useState<{
    id: string;
    palette: CoverPalette;
    ready: boolean;
  }>(() => ({
    id,
    palette:
      mountSnapshot.palette ||
      buildPaletteFromSeed(`${id}|${mountSnapshot.meta?.anime?.name || ""}`),
    ready: Boolean(mountSnapshot.palette),
  }));
  const paletteReady = Boolean(id && paletteState.id === id && paletteState.ready);
  const coverPalette =
    paletteState.id === id
      ? paletteState.palette
      : buildPaletteFromSeed(`${id}|${anime?.name || ""}`);
  const [revealedId, setRevealedId] = useState<string | null>(null);

  // ── Refs ─────────────────────────────────────────────────────────────────
  const prevIdRef = useRef<string | null>(null);
  const loadedSeasonIds = useRef<Set<string>>(
    new Set(
      mountSnapshot.episodesData?.episodes?.length
        ? [String(mountSnapshot.targetSeasonId || id)]
        : []
    )
  );
  const animeStatusRef = useRef<string | null>(null);
  // Refs mirror the latest meta so async loaders never read a stale render closure.
  const animeRef = useRef<AnimeDetail | null>(anime);
  const franchiseNodesRef = useRef<FranchiseNode[]>(franchiseNodes);
  // Guards against slow episode responses overwriting newer season selections.
  const episodeRequestRef = useRef(0);
  const episodeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => { animeRef.current = anime; }, [anime]);
  useEffect(() => { franchiseNodesRef.current = franchiseNodes; }, [franchiseNodes]);
  useEffect(() => () => { episodeAbortRef.current?.abort(); }, []);

  // ── Derived: logo, banner, title ─────────────────────────────────────────
  const animeTitle = getSafeAnimeTitle(anime?.name || (anime as any)?.title || "");
  const effectiveInitialLogo = (initialData as any)?.logoUrl || (anime as any)?.logoUrl || null;
  const { logoUrl, matchedTitle: tmdbMatchedTitle } = useMediaLogo(
    anime ? id : "",
    "anime",
    anime ? animeTitle : "",
    effectiveInitialLogo
  );
  const effectiveLogo = (anime as any)?.logoUrl || (initialData as any)?.logoUrl || logoUrl;
  const [logoImgError, setLogoImgError] = useState(false);

  useEffect(() => {
    setLogoImgError(false);
  }, [effectiveLogo, id]);

  const seasons = useMemo(() => anime?.seasons || [], [anime]);
  const currentSeason = useMemo(() => seasons.find(s => String(s.id) === String(currentSeasonId)) || null, [seasons, currentSeasonId]);
  const currentSeasonInfo = useMemo(() => {
    const target = String(currentSeasonId || "").trim();
    if (!target) return null;

    // 1. Direct ID match first
    const fromSeasonDirect = seasons.find(s => String(s.id) === target);
    if (fromSeasonDirect) return fromSeasonDirect;

    const fromNodesDirect = (franchiseNodes || []).find(n => String(n.id) === target);
    if (fromNodesDirect) return fromNodesDirect;

    // 2. MAL ID match
    const fromSeasonMal = seasons.find(s => s.idMal && String(s.idMal) === target);
    if (fromSeasonMal) return fromSeasonMal;

    const fromNodesMal = (franchiseNodes || []).find(n => n.idMal && String(n.idMal) === target);
    if (fromNodesMal) return fromNodesMal;

    return null;
  }, [seasons, franchiseNodes, currentSeasonId]);

  const displayPoster = (currentSeasonInfo as any)?.coverImage || (currentSeason as any)?.coverImage || anime?.poster || "";
  const isViewingMainSeason =
    !currentSeasonId ||
    String(currentSeasonId) === String(anime?.id || "") ||
    String(currentSeasonId) === String(id || "");
  const rawSeasonTitle = getSafeAnimeTitle(
    (currentSeasonInfo as any)?.title || (currentSeasonInfo as any)?.name || currentSeason?.name || ""
  );
  const rawAnimeTitle = getSafeAnimeTitle(anime?.name || "");
  const rawTmdbTitle = getSafeAnimeTitle(tmdbMatchedTitle || "");
  const displayTitle = (() => {
    // Prefer the confirmed English title for the primary anime entry so Kitsu/Romaji season nodes never override it.
    if (isViewingMainSeason && anime?.hasEnglishTitle && rawAnimeTitle && !isLikelyJapaneseText(rawAnimeTitle)) {
      return rawAnimeTitle;
    }
    if (isViewingMainSeason && !anime?.hasEnglishTitle && rawTmdbTitle && !isLikelyJapaneseText(rawTmdbTitle)) {
      return rawTmdbTitle;
    }
    if (rawSeasonTitle && !isLikelyJapaneseText(rawSeasonTitle)) {
      return rawSeasonTitle;
    }
    if (rawAnimeTitle && !isLikelyJapaneseText(rawAnimeTitle)) {
      return rawAnimeTitle;
    }
    if (rawTmdbTitle && !isLikelyJapaneseText(rawTmdbTitle)) {
      return rawTmdbTitle;
    }
    return rawSeasonTitle || rawAnimeTitle || "";
  })();
  const displayYear = (currentSeasonInfo as any)?.seasonYear || currentSeason?.seasonYear || anime?.seasonYear || null;
  const displayFormat = getSafeAnimeTitle((currentSeasonInfo as any)?.format || (currentSeasonInfo as any)?.type || anime?.format || anime?.type || "Anime");
  const displayStatus = getSafeAnimeTitle(currentSeason?.status || (currentSeasonInfo as any)?.status || anime?.status || "");

  // Page palette is resolved together with metadata/episodes before reveal so
  // colors never flash after first paint.

  const accentVars = useMemo(
    () =>
      ({
        "--anime-accent": coverPalette.accent,
        "--anime-accent-2": coverPalette.accent2,
        "--anime-accent-contrast": readableTextOn(coverPalette.accentRgb),
        "--anime-accent-08": withAlpha(coverPalette.accentRgb, 0.08),
        "--anime-accent-15": withAlpha(coverPalette.accentRgb, 0.15),
        "--anime-accent-25": withAlpha(coverPalette.accentRgb, 0.25),
        "--anime-accent-40": withAlpha(coverPalette.accentRgb, 0.4),
        "--anime-accent-2-12": withAlpha(coverPalette.accent2Rgb, 0.12),
        "--anime-accent-2-25": withAlpha(coverPalette.accent2Rgb, 0.25),
        "--anime-accent-2-40": withAlpha(coverPalette.accent2Rgb, 0.4),
      }) as React.CSSProperties,
    [coverPalette]
  );
  const watchButtonStyle = useMemo(
    () =>
      ({
        backgroundImage: `linear-gradient(135deg, ${coverPalette.accent} 0%, ${coverPalette.accent2} 100%)`,
        color: readableTextOn(coverPalette.accentRgb),
      }) as React.CSSProperties,
    [coverPalette]
  );

  const effectiveError = settledMetaId === id ? error : null;
  const metaReady = Boolean(!isLoading && settledMetaId === id && anime);
  const episodesReady = Boolean(!episodesLoading && settledEpisodesId === id);
  // Decouple hero/details reveal from episode grid so the page renders immediately once
  // metadata + cover palette settle, while the episode section shows its inline skeleton.
  const isInitialLoadDone = Boolean(
    id &&
      ((metaReady && paletteReady) ||
        effectiveError ||
        (anime && settledMetaId === id && (anime as any)?.isHidden))
  );

  useEffect(() => {
    if (isInitialLoadDone && revealedId !== id) {
      setRevealedId(id);
    }
  }, [isInitialLoadDone, revealedId, id]);

  const isPageReady = Boolean(id && (isInitialLoadDone || revealedId === id));
  usePageContentReady(isPageReady);

  // ── Episodes for current season ───────────────────────────────────────────
  const currentSeasonEps = useMemo(() => {
    // While loading, always return empty — prevents previous season's episodes from showing
    if (episodesLoading) return [];

    const target = String(currentSeasonId || id || "").trim();
    const clean = target.replace(/\D/g, "");

    // 1. Try direct match
    const direct = episodes.filter(e => String(e.seasonId) === target);
    if (direct.length) return direct.sort((a, b) => a.episodeNum - b.episodeNum);

    // 2. Season object lookup fallback
    const activeSeason = seasons.find(s =>
      String(s.id) === target ||
      (clean && String(s.id).replace(/\D/g, "") === clean) ||
      (s.idMal && String(s.idMal) === target) ||
      (clean && s.idMal && String(s.idMal).replace(/\D/g, "") === clean)
    );
    if (activeSeason) {
      const byId = episodes.filter(e =>
        String(e.seasonId) === String(activeSeason.id) ||
        (activeSeason.idMal && String(e.seasonId) === String(activeSeason.idMal))
      );
      if (byId.length) return byId.sort((a, b) => a.episodeNum - b.episodeNum);
    }

    // 3. Numeric match fallback only if clean target is active season
    if (clean && activeSeason && String(activeSeason.id).replace(/\D/g, "") === clean) {
      const numeric = episodes.filter(e => String(e.seasonId || "").replace(/\D/g, "") === clean);
      if (numeric.length) return numeric.sort((a, b) => a.episodeNum - b.episodeNum);
    }

    return [];
  }, [episodes, currentSeasonId, id, seasons, episodesLoading]);


  // Deduplicate
  const dedupedCurrentEps = useMemo(() => {
    const seen = new Set<number>();
    const out: Episode[] = [];
    for (const ep of currentSeasonEps) {
      if (!seen.has(ep.episodeNum)) { seen.add(ep.episodeNum); out.push(ep); }
    }
    return out;
  }, [currentSeasonEps]);

  const isMovieFormat = anime?.format === "MOVIE" || anime?.type === "MOVIE" || (currentSeasonInfo as any)?.seasonLabel?.toLowerCase().startsWith("movie") || (currentSeasonInfo as any)?.format === "MOVIE";
  const isSpecialFormat = isMovieFormat || (currentSeasonInfo as any)?.seasonLabel?.toLowerCase().startsWith("ova") || (currentSeasonInfo as any)?.seasonLabel?.toLowerCase().startsWith("special") || (currentSeasonInfo as any)?.format === "OVA" || (currentSeasonInfo as any)?.format === "SPECIAL";
  const isSingleItem = (dedupedCurrentEps.length <= 1 && isSpecialFormat) || isMovieFormat;

  // ── Scroll to top and reset progress on id change ────────────────────────
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    setHasActiveProgress(false);
    setIsProgressLoaded(false);
    setPlayingSeason(1);
    setPlayingEpisode(1);
    setSelectedEp(null);
    setTrailerOpen(false);
  }, [id]);

  useEffect(() => {
    if (!trailerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTrailerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [trailerOpen]);

  useEffect(() => {
    if (typeof document !== "undefined" && displayTitle) {
      document.title = `${displayTitle} - CineStream`;
    }
  }, [displayTitle]);

  useEffect(() => { setDescExpanded(false); }, [currentSeasonId, seasonOverview]);
  useEffect(() => { setEpisodePage(1); setListChunkIndex(0); setSeasonTotalEpisodes(null); }, [currentSeasonId]);

  // ── Compute active numeric season number ──────────────────────────────────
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
    const idx = seasons.findIndex(item => String(item.id) === String(currentSeasonId));
    if (idx >= 0) return idx + 1;
    return 1;
  }, [currentSeasonInfo, currentSeason, seasons, currentSeasonId]);

  // ── Anime Progress Matcher ────────────────────────────────────────────────
  const isAnimeMatching = useCallback((targetMediaId: string | number | null | undefined, targetTitle?: string | null) => {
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
        (initialData as any)?.tmdbId,
        initialData?.idMal,
        ...(initialData?.seasons || []).flatMap((s: any) => [s.id, s.idMal, s.tmdbId]),
      ]
    );
  }, [id, anime, initialData, currentSeasonId, franchiseNodes, displayTitle]);

  // ── Load active progress from URL, active tracker, CW cache & server ──────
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
        // 1. Check local active tracker
        try {
          const activeShowRaw = localStorage.getItem("cinestream_active_anime_show");
          if (activeShowRaw) {
            const activeShow = JSON.parse(activeShowRaw);
            if (isAnimeMatching(activeShow?.id || activeShow?.mediaId, activeShow?.title)) {
              if (activeShow?.season && Number(activeShow.season) > 0) initSeason = Number(activeShow.season);
              const epNum = Number(activeShow?.episodeNum || activeShow?.episode || 0);
              if (epNum > 0) {
                initEp = epNum;
                hasActive = true;
              }
            }
          }
        } catch {}

        // 2. Check Continue Watching cache
        if (!hasActive) {
          try {
            const cwRaw = localStorage.getItem("cinestream_cw_cache");
            if (cwRaw) {
              const cw = JSON.parse(cwRaw);
              if (cw?.cachedAt && Date.now() - cw.cachedAt < 5 * 60 * 1000) {
                cwCacheFresh = true;
              }
              const found = (cw.items || []).find(
                (it: any) => it.mediaType === "anime" && isAnimeMatching(it.mediaId, it.title)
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

    // 3. Query server watch history if authenticated and not found in fresh local cache
    if (status === "authenticated" && (!hasActive || !cwCacheFresh)) {
      fetch("/api/watch-history")
        .then(res => (res.ok ? res.json() : null))
        .then(data => {
          if (data?.items && Array.isArray(data.items)) {
            const found = data.items.find(
              (it: any) => it.mediaType === "anime" && isAnimeMatching(it.mediaId, it.title)
            );
            if (found && found.episode && Number(found.episode) > 0) {
              const sNum = Number(found.season || 1);
              const eNum = Number(found.episode);
              setPlayingSeason(sNum);
              setPlayingEpisode(eNum);
              setHasActiveProgress(true);
            }
          }
        })
        .catch(() => {});
    }

    setIsProgressLoaded(true);
  }, [id, anime?.id, anime?.name, isAnimeMatching, status]);

  // ── Real-time sync on watch history update or tab focus ───────────────────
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

  // ── Persist active anime tracker state (matches TvClient.tsx) ────────────
  useEffect(() => {
    if (typeof window !== "undefined" && isProgressLoaded && hasActiveProgress && (anime || id)) {
      try {
        localStorage.setItem("cinestream_active_anime_show", JSON.stringify({
          id: String(anime?.id || id),
          mediaId: anime?.id || id,
          title: anime?.name || displayTitle,
          season: playingSeason,
          episodeNum: playingEpisode,
        }));
      } catch {}
    }
  }, [id, anime, displayTitle, playingSeason, playingEpisode, isProgressLoaded, hasActiveProgress]);

  // ── Synchronize selected episode with active progress in current season ──
  useEffect(() => {
    if (hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber) && playingEpisode) {
      const ep = dedupedCurrentEps.find(e => Number(e.episodeNum) === Number(playingEpisode));
      if (ep) {
        setSelectedEp(prev =>
          prev && Number(prev.episodeNum) === Number(ep.episodeNum) && String(prev.seasonId) === String(ep.seasonId)
            ? prev
            : ep
        );
      } else if (dedupedCurrentEps.length > 0) {
        setSelectedEp(prev =>
          prev && Number(prev.episodeNum) === Number(playingEpisode) && String(prev.seasonId) === String(currentSeasonId)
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

  // ── Synchronize chunk bar and grid pagination to active episode ──────────
  useEffect(() => {
    const knownTotal = seasonTotalEpisodes || dedupedCurrentEps.length;
    const gridSize = knownTotal > 500 ? 50 : 25;
    const listChunkSize = knownTotal > 300 ? 25 : knownTotal > 100 ? 20 : 10;
    if (hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber) && playingEpisode) {
      const targetPage = Math.floor((playingEpisode - 1) / gridSize) + 1;
      setEpisodePage(targetPage);
      setListChunkIndex(Math.floor((playingEpisode - 1) / listChunkSize));
    } else if (selectedEp?.episodeNum) {
      setEpisodePage(Math.floor((selectedEp.episodeNum - 1) / gridSize) + 1);
      setListChunkIndex(Math.floor((selectedEp.episodeNum - 1) / listChunkSize));
    }
    // Note: intentionally NOT depending on dedupedCurrentEps.length or selectedEp object identity
    // so loading a new modular batch on Page 2+ never snaps the user back to Page 1!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasActiveProgress, playingSeason, currentSeasonNumber, playingEpisode, selectedEp?.episodeNum]);

  // ── LOAD SEASON EPISODES (called from one place only) ────────────────────
  const loadSeasonEpisodes = useCallback(async (
    seasonId: string,
    force = false,
    hints: SeasonLoadHints = {}
  ) => {
    if (!force && loadedSeasonIds.current.has(seasonId)) {
      setEpisodesLoading(false);
      setSettledEpisodesId(id);
      return;
    }

    const EP_KEY = animeEpisodesCacheKey(id, seasonId);
    // Serve a fresh session copy before toggling loading state so cached seasons render immediately.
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
            `${seasonId}:${cachedEpData.rangeStart || 1}-${cachedEpData.rangeEnd || cachedEpData.episodes.length}`
          );
        }
        setEpisodes(prev => {
          const other = prev.filter(e => String(e.seasonId) !== String(seasonId));
          return [...other, ...cachedEpData.episodes].sort((a, b) => a.episodeNum - b.episodeNum);
        });
        setSeasonOverview(cachedEpData.seasonOverview || null);
        loadedSeasonIds.current.add(seasonId);
        setEpisodesLoading(false);
        setSettledEpisodesId(id);
        return;
      }
    }

    // Every load supersedes any in-flight one. Older responses are ignored so a
    // slow season can never overwrite the season the user is currently viewing.
    const requestId = ++episodeRequestRef.current;
    episodeAbortRef.current?.abort();
    const controller = new AbortController();
    episodeAbortRef.current = controller;
    const isLatest = () => requestId === episodeRequestRef.current;

    setEpisodesLoading(true);
    setSeasonOverview(null);

    const meta = animeRef.current;
    const nodes = franchiseNodesRef.current;
    const matchingSeason =
      meta?.seasons?.find(s => String(s.id) === String(seasonId)) ||
      (initialData?.seasons || []).find((s: any) => String(s.id) === String(seasonId)) ||
      nodes?.find(n => String(n.id) === String(seasonId));

    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 9000);

    try {
      const sName = getSafeAnimeTitle(
        hints.seasonName || (matchingSeason as any)?.name || (matchingSeason as any)?.title || meta?.name || ""
      );
      const rawTot = hints.totalEpisodes || (matchingSeason as any)?.totalEpisodes || (matchingSeason as any)?.episodes || meta?.totalEpisodes || 0;
      const sTot = rawTot === 1500 ? 0 : rawTot;
      const isOngoingUnknown =
        String((matchingSeason as any)?.status || meta?.status || "").toUpperCase().includes("RELEASING") && !sTot;
      const isLongAnime = sTot > 60 || isOngoingUnknown;
      const effectiveTmdbId = hints.tmdbId ?? (matchingSeason as any)?.tmdbId ?? meta?.tmdbId ?? null;
      const effectiveTmdbSeason = hints.tmdbSeason ?? (matchingSeason as any)?.tmdbSeasonNumber ?? null;
      const effectiveOffset = hints.episodeOffset ?? (matchingSeason as any)?.episodeOffset ?? 0;
      const tmdbQ = effectiveTmdbId != null ? `&tmdbId=${effectiveTmdbId}` : "";
      const tsQ = effectiveTmdbSeason != null ? `&tmdbSeason=${effectiveTmdbSeason}` : "";
      const offQ = effectiveOffset != null ? `&episodeOffset=${effectiveOffset}` : "";
      const nameQ = sName ? `&seasonName=${encodeURIComponent(sName)}` : "";
      const totQ = sTot > 0 ? `&totalEpisodes=${sTot}` : "";
      // Always pass autoPaginate=1 when not passing explicit epStart/epEnd so even cold direct
      // opens of Naruto Shippuden (500 eps) or One Piece (1180+ eps) paginate to 1..50 automatically!
      const rangeQ = isLongAnime ? `&epStart=1&epEnd=50` : `&autoPaginate=1`;
      const data = await fetchJson<{
        success: boolean;
        data: {
          episodes: Episode[];
          totalEpisodes?: number;
          isPaginated?: boolean;
          rangeStart?: number;
          rangeEnd?: number;
          seasonOverview?: string | null;
          isUpcoming?: boolean;
          isUnavailable?: boolean;
        };
      }>(
        `/api/anime/${id}/episodes?seasonId=${encodeURIComponent(seasonId)}${tmdbQ}${tsQ}${offQ}${nameQ}${totQ}${rangeQ}&v=${ANIME_API_VERSION}`,
        { signal: controller.signal, skipCache: force }
      );
      clearTimeout(timeout);
      if (!isLatest()) return;

      const isUpcoming = Boolean(hints.isUpcoming || (matchingSeason as any)?.isUpcoming || (meta as any)?.isUpcoming || data.data?.isUpcoming);
      const isUnavailable = Boolean(hints.isUnavailable || (matchingSeason as any)?.isUnavailable || (meta as any)?.isUnavailable || data.data?.isUnavailable);

      if (isUpcoming || isUnavailable) {
        setEpisodes(prev => prev.filter(e => String(e.seasonId) !== String(seasonId)));
        setSeasonOverview(data.data?.seasonOverview || null);
        loadedSeasonIds.current.add(seasonId);
        setEpisodesLoading(false);
        setSettledEpisodesId(id);
        return;
      }

      if (data.success && data.data?.episodes?.length) {
        const sorted = data.data.episodes.sort((a, b) => a.episodeNum - b.episodeNum);
        const totalFromApi = Math.max(
          Number(data.data.totalEpisodes || 0),
          sTot > 0 ? sTot : 0,
          sorted.length
        );
        const serverPaginated = Boolean(data.data.isPaginated || totalFromApi > sorted.length);
        setSeasonTotalEpisodes(totalFromApi);
        if (serverPaginated) {
          const rStart = Number(data.data.rangeStart || sorted[0]?.episodeNum || 1);
          const rEnd = Number(data.data.rangeEnd || sorted[sorted.length - 1]?.episodeNum || sorted.length);
          loadedRangesRef.current.add(`${seasonId}:${rStart}-${rEnd}`);
        }
        setEpisodes(prev => {
          const other = prev.filter(e => String(e.seasonId) !== String(seasonId));
          const seen = new Set<number>();
          const deduped: Episode[] = [];
          for (const ep of sorted) {
            if (!seen.has(ep.episodeNum)) { seen.add(ep.episodeNum); deduped.push({ ...ep, seasonId: String(seasonId) }); }
          }
          return [...other, ...deduped].sort((a, b) => {
            if ((a.seasonNum || 1) !== (b.seasonNum || 1)) return (a.seasonNum || 1) - (b.seasonNum || 1);
            return a.episodeNum - b.episodeNum;
          });
        });
        setSeasonOverview(data.data.seasonOverview || null);
        loadedSeasonIds.current.add(seasonId);
        setEpisodesLoading(false);
        setSettledEpisodesId(id);
        if (sorted.length > 0 && sorted.length <= 100) {
          safeSessionSet(
            EP_KEY,
            JSON.stringify({
              episodes: sorted.map(ep => ({ ...ep, seasonId: String(seasonId) })),
              totalEpisodes: totalFromApi,
              isPaginated: serverPaginated,
              rangeStart: Number(data.data.rangeStart || 1),
              rangeEnd: Number(data.data.rangeEnd || sorted.length),
              seasonOverview: data.data.seasonOverview || null,
              status: animeStatusRef.current || "",
              _cachedAt: Date.now(),
            })
          );
        }
        return;
      }
    } catch (err) {
      clearTimeout(timeout);
      if (!isLatest()) return;
      if (controller.signal.aborted && !timedOut) return;
      console.warn(`[AnimeClient] Episode API failed for ${seasonId}:`, err);
    }

    // Try browser-direct AniZip mappings before synthetic fallback
    try {
      const cleanSeasonNum = String(seasonId).replace(/\D/g, "");
      if (cleanSeasonNum && isLatest()) {
        const isKitsuSeason = String(seasonId).startsWith("kitsu");
        const azUrl = `https://api.ani.zip/mappings?${isKitsuSeason ? "kitsu_id=" : "anilist_id="}${cleanSeasonNum}`;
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
                  title: ep.title?.en || ep.title?.["x-jat"] || ep.title?.ja || `Episode ${n}`,
                  thumbnail: ep.image || null,
                  description: ep.overview || ep.summary || null,
                  releasedDate: ep.airdate || null,
                  isFiller: Boolean(ep.is_filler),
                  isReleased: true,
                  seasonId: String(seasonId),
                  seasonNum: 1,
                };
              })
              .filter(e => !isNaN(e.episodeNum))
              .sort((a, b) => a.episodeNum - b.episodeNum);

            if (azEpisodes.length > 0) {
              if (!isLatest()) return;
              setEpisodes(prev => {
                const other = prev.filter(e => String(e.seasonId) !== String(seasonId));
                return [...other, ...azEpisodes];
              });
              loadedSeasonIds.current.add(seasonId);
              setEpisodesLoading(false);
              setSettledEpisodesId(id);
              return;
            }
          }
        }
      }
    } catch {}

    if (!isLatest()) return;

    // Fallback: generate placeholder episodes
    const matchSeason = meta?.seasons?.find(s => String(s.id) === String(seasonId)) || (nodes || []).find(n => String(n.id) === String(seasonId)) || matchingSeason;
    const isMov = ((matchSeason as any)?.seasonLabel || "").startsWith("Movie") || (matchSeason as any)?.format === "MOVIE" || meta?.format === "MOVIE";
    const count = isMov ? 1 : Math.max((matchSeason as any)?.totalEpisodes || (matchSeason as any)?.episodes || hints.totalEpisodes || 1, 1);
    const fallback: Episode[] = Array.from({ length: count }, (_, i) => ({
      episodeId: `${seasonId}-${i + 1}`,
      episodeNum: i + 1,
      title: isMov ? getSafeAnimeTitle((matchSeason as any)?.name || (matchSeason as any)?.title || meta?.name || "Complete Movie") : `Episode ${i + 1}`,
      description: isMov ? getSafeAnimeDescription(meta?.description) : undefined,
      thumbnail: isMov ? ((matchSeason as any)?.coverImage || meta?.poster) : undefined,
      isReleased: true,
      seasonId: String(seasonId),
      seasonNum: 1,
    }));
    setEpisodes(prev => {
      const other = prev.filter(e => String(e.seasonId) !== String(seasonId));
      return [...other, ...fallback].sort((a, b) => a.episodeNum - b.episodeNum);
    });
    loadedSeasonIds.current.add(seasonId);
    setEpisodesLoading(false);
    setSettledEpisodesId(id);
  }, [id, initialData]);

  // ── MODULAR BATCH LOADER FOR LONG ANIME (loads 50 episodes per batch on page/chunk change) ──
  const loadEpisodeBatch = useCallback(async (
    seasonId: string,
    epStart: number,
    epEnd: number,
    background = false
  ) => {
    const rangeKey = `${seasonId}:${epStart}-${epEnd}`;
    if (loadedRangesRef.current.has(rangeKey) || inFlightRangesRef.current.has(rangeKey)) return;
    inFlightRangesRef.current.add(rangeKey);
    if (!background) setRangeLoading(true);

    const meta = animeRef.current;
    const nodes = franchiseNodesRef.current;
    const matchingSeason =
      meta?.seasons?.find(s => String(s.id) === String(seasonId)) ||
      (initialData?.seasons || []).find((s: any) => String(s.id) === String(seasonId)) ||
      nodes?.find(n => String(n.id) === String(seasonId));

    try {
      const sName = getSafeAnimeTitle(
        (matchingSeason as any)?.name || (matchingSeason as any)?.title || meta?.name || ""
      );
      const sTot = seasonTotalEpisodes || (matchingSeason as any)?.totalEpisodes || (matchingSeason as any)?.episodes || meta?.totalEpisodes || 0;
      const effectiveTmdbId = (matchingSeason as any)?.tmdbId ?? meta?.tmdbId ?? null;
      const effectiveTmdbSeason = (matchingSeason as any)?.tmdbSeasonNumber ?? null;
      const effectiveOffset = (matchingSeason as any)?.episodeOffset ?? 0;
      const tmdbQ = effectiveTmdbId != null ? `&tmdbId=${effectiveTmdbId}` : "";
      const tsQ = effectiveTmdbSeason != null ? `&tmdbSeason=${effectiveTmdbSeason}` : "";
      const offQ = effectiveOffset != null ? `&episodeOffset=${effectiveOffset}` : "";
      const nameQ = sName ? `&seasonName=${encodeURIComponent(sName)}` : "";
      const totQ = sTot > 0 ? `&totalEpisodes=${sTot}` : "";

      const data = await fetchJson<{ success: boolean; data: { episodes: Episode[]; totalEpisodes?: number } }>(
        `/api/anime/${id}/episodes?seasonId=${encodeURIComponent(seasonId)}${tmdbQ}${tsQ}${offQ}${nameQ}${totQ}&epStart=${epStart}&epEnd=${epEnd}&v=${ANIME_API_VERSION}`
      );

      if (data.success && data.data?.episodes?.length) {
        const batchEps = data.data.episodes;
        if (data.data.totalEpisodes && data.data.totalEpisodes > 0) {
          setSeasonTotalEpisodes(prev => Math.max(prev || 0, data.data.totalEpisodes || 0));
        }
        setEpisodes(prev => {
          const byKey = new Map<string, Episode>();
          for (const ep of prev) {
            byKey.set(`${String(ep.seasonId)}:${ep.episodeNum}`, ep);
          }
          for (const ep of batchEps) {
            byKey.set(`${String(seasonId)}:${ep.episodeNum}`, { ...ep, seasonId: String(seasonId) });
          }
          return Array.from(byKey.values()).sort((a, b) => {
            if ((a.seasonNum || 1) !== (b.seasonNum || 1)) return (a.seasonNum || 1) - (b.seasonNum || 1);
            return a.episodeNum - b.episodeNum;
          });
        });
        loadedRangesRef.current.add(rangeKey);
      }
    } catch (err) {
      if (!background) console.warn(`[AnimeClient] Batch ${epStart}-${epEnd} failed:`, err);
    } finally {
      inFlightRangesRef.current.delete(rangeKey);
      if (!background) setRangeLoading(false);
    }
  }, [id, initialData, seasonTotalEpisodes]);

  // Trigger modular batch fetch + next-batch background prefetch when navigating pages/chunks/sorting/searching on long anime
  useEffect(() => {
    const infoTotal = (currentSeasonInfo as any)?.totalEpisodes;
    const knownSeasonTotal =
      seasonTotalEpisodes ||
      (infoTotal && infoTotal !== 1500 ? infoTotal : 0);
    if (!currentSeasonId || episodesLoading || knownSeasonTotal <= 60) return;

    const BATCH = 50;
    const isBatchCovered = (start: number, end: number) => {
      const key = `${currentSeasonId}:${start}-${end}`;
      if (loadedRangesRef.current.has(key)) return true;
      let count = 0;
      for (const ep of dedupedCurrentEps) {
        if (ep.episodeNum >= start && ep.episodeNum <= end) count++;
      }
      return count >= Math.min(end - start + 1, 5);
    };

    // If user typed a specific episode number in search (e.g. "500" or "1071"), load its batch immediately
    const qNumMatch = episodeSearchQuery.trim().match(/^(?:ep?\.?\s*)?(\d+)$/i);
    if (qNumMatch) {
      const targetEpNum = parseInt(qNumMatch[1], 10);
      if (targetEpNum >= 1 && targetEpNum <= knownSeasonTotal) {
        const bStart = Math.floor((targetEpNum - 1) / BATCH) * BATCH + 1;
        const bEnd = Math.min(bStart + BATCH - 1, knownSeasonTotal);
        if (!isBatchCovered(bStart, bEnd)) {
          void loadEpisodeBatch(currentSeasonId, bStart, bEnd, false);
        }
      }
      return;
    }

    let rangeStartEp = 1;
    let rangeEndEp = 1;
    if (episodeView === "grid") {
      const gridSize = knownSeasonTotal > 500 ? 50 : 25;
      if (episodeSortOrder === "desc") {
        rangeEndEp = Math.max(1, knownSeasonTotal - (episodePage - 1) * gridSize);
        rangeStartEp = Math.max(1, rangeEndEp - gridSize + 1);
      } else {
        rangeStartEp = (episodePage - 1) * gridSize + 1;
        rangeEndEp = Math.min(episodePage * gridSize, knownSeasonTotal);
      }
    } else if (episodeView === "list") {
      const listChunkSize = knownSeasonTotal > 300 ? 25 : knownSeasonTotal > 100 ? 20 : 10;
      if (episodeSortOrder === "desc") {
        rangeEndEp = Math.max(1, knownSeasonTotal - listChunkIndex * listChunkSize);
        rangeStartEp = Math.max(1, rangeEndEp - listChunkSize + 1);
      } else {
        rangeStartEp = listChunkIndex * listChunkSize + 1;
        rangeEndEp = Math.min((listChunkIndex + 1) * listChunkSize, knownSeasonTotal);
      }
    } else {
      return;
    }

    const firstBatchStart = Math.floor((rangeStartEp - 1) / BATCH) * BATCH + 1;
    const lastBatchStart = Math.floor((rangeEndEp - 1) / BATCH) * BATCH + 1;
    for (let bStart = firstBatchStart; bStart <= lastBatchStart; bStart += BATCH) {
      const bEnd = Math.min(bStart + BATCH - 1, knownSeasonTotal);
      if (!isBatchCovered(bStart, bEnd)) {
        void loadEpisodeBatch(currentSeasonId, bStart, bEnd, false);
      }
    }

    // Silently prefetch the next 50-episode batch in the user's current sort direction
    if (episodeSortOrder === "desc") {
      const prevStart = firstBatchStart - BATCH;
      if (prevStart >= 1) {
        const prevEnd = Math.min(prevStart + BATCH - 1, knownSeasonTotal);
        if (!isBatchCovered(prevStart, prevEnd)) {
          void loadEpisodeBatch(currentSeasonId, prevStart, prevEnd, true);
        }
      }
    } else {
      const nextStart = lastBatchStart + BATCH;
      if (nextStart <= knownSeasonTotal) {
        const nextEnd = Math.min(nextStart + BATCH - 1, knownSeasonTotal);
        if (!isBatchCovered(nextStart, nextEnd)) {
          void loadEpisodeBatch(currentSeasonId, nextStart, nextEnd, true);
        }
      }
    }
  }, [
    currentSeasonId,
    episodesLoading,
    seasonTotalEpisodes,
    currentSeasonInfo,
    episodeView,
    episodePage,
    listChunkIndex,
    episodeSortOrder,
    episodeSearchQuery,
    dedupedCurrentEps,
    loadEpisodeBatch,
  ]);

  // ── MAIN DATA LOADING EFFECT ─────────────────────────────────────────────
  // Resolves meta, episodes, and cover palette together before revealing the
  // page so neither theme colors nor episode lists pop in after first paint.
  useEffect(() => {
    if (!id) return;
    // A repeated invocation for the same id (React StrictMode/Fast Refresh)
    // reuses the initial-mount path instead of returning early, otherwise the
    // aborted first request would leave the page stuck on its loading state.
    const isFirstMount = prevIdRef.current === null || prevIdRef.current === id;
    prevIdRef.current = id;
    const initialForRoute = isFirstMount ? initialData : undefined;

    // Navigating to a new anime: sync from session cache if available, else reset to loading
    if (!isFirstMount) {
      episodeRequestRef.current += 1;
      episodeAbortRef.current?.abort();
      loadedSeasonIds.current.clear();
      loadedRangesRef.current.clear();
      inFlightRangesRef.current.clear();
      setSeasonTotalEpisodes(null);

      const nextCachedMeta = readCachedAnimeMeta(id, initialForRoute);
      const nextPreview = !nextCachedMeta?.anime ? getAnimePreview(id) : null;
      const nextPalette = getCachedCoverPalette(id) ||
        ((nextCachedMeta?.anime?.coverColor || nextPreview?.coverColor)
          ? buildPaletteFromColor(nextCachedMeta?.anime?.coverColor || nextPreview?.coverColor)
          : null);

      setSelectedEp(null);
      setIsPlaying(false);
      setRecommendations([]);
      setError(null);

      if (nextCachedMeta?.anime) {
        const nextNodes = nextCachedMeta.franchiseNodes?.length > 1 ? nextCachedMeta.franchiseNodes : [];
        const nextEps = readCachedSeasonEpisodes(id, nextCachedMeta.openedSeasonId);
        animeRef.current = nextCachedMeta.anime;
        animeStatusRef.current = nextCachedMeta.anime.status || null;
        setAnime(nextCachedMeta.anime);
        setSettledMetaId(id);
        setIsLoading(false);

        franchiseNodesRef.current = nextNodes;
        setFranchiseNodes(nextNodes);
        setCurrentSeasonId(nextCachedMeta.openedSeasonId || id);

        if (nextEps?.episodes?.length) {
          const nextTotal =
            nextEps.totalEpisodes && nextEps.totalEpisodes > nextEps.episodes.length
              ? nextEps.totalEpisodes
              : nextEps.episodes.length;
          setSeasonTotalEpisodes(nextTotal);
          if (nextEps.isPaginated || nextTotal > nextEps.episodes.length) {
            loadedRangesRef.current.add(
              `${String(nextCachedMeta.openedSeasonId || id)}:${nextEps.rangeStart || 1}-${nextEps.rangeEnd || nextEps.episodes.length}`
            );
          }
          loadedSeasonIds.current.add(String(nextCachedMeta.openedSeasonId || id));
          setEpisodes(nextEps.episodes);
          setSeasonOverview(nextEps.seasonOverview || null);
          setEpisodesLoading(false);
          setSettledEpisodesId(id);
        } else {
          setEpisodes([]);
          setSeasonOverview(null);
          setEpisodesLoading(true);
          setSettledEpisodesId(null);
        }

        setPaletteState(
          nextPalette
            ? { id, palette: nextPalette, ready: true }
            : { id, palette: buildPaletteFromSeed(`${id}|${nextCachedMeta.anime.name || ""}`), ready: false }
        );
      } else if (nextPreview) {
        animeRef.current = nextPreview as AnimeDetail;
        animeStatusRef.current = nextPreview.status || null;
        setAnime(nextPreview as AnimeDetail);
        setSettledMetaId(null);
        setIsLoading(false);
        setEpisodes([]);
        setSettledEpisodesId(null);
        setEpisodesLoading(true);
        setSeasonOverview(null);
        setFranchiseNodes([]);
        franchiseNodesRef.current = [];
        setCurrentSeasonId(id);
        setPaletteState(
          nextPalette
            ? { id, palette: nextPalette, ready: true }
            : { id, palette: buildPaletteFromSeed(`${id}|${nextPreview.name || ""}`), ready: false }
        );
      } else {
        animeRef.current = null;
        animeStatusRef.current = null;
        setAnime(null);
        setSettledMetaId(null);
        setIsLoading(true);
        setEpisodes([]);
        setSettledEpisodesId(null);
        setEpisodesLoading(true);
        setSeasonOverview(null);
        setFranchiseNodes([]);
        franchiseNodesRef.current = [];
        setCurrentSeasonId(id);
        setPaletteState(
          nextPalette
            ? { id, palette: nextPalette, ready: true }
            : { id, palette: buildPaletteFromSeed(String(id)), ready: false }
        );
      }
    }

    let cancelled = false;
    const abortController = new AbortController();

    const run = async () => {
      const META_KEY = animeMetaCacheKey(id);
      let cachedMeta = readCachedAnimeMeta(id, initialForRoute);
      const cachedSeasonEps = cachedMeta?.anime
        ? readCachedSeasonEpisodes(id, cachedMeta.openedSeasonId)
        : null;
      const inFlightPreload = getInFlightAnimePreload(id);

      const hasReadyPaletteNow = Boolean(
        getCachedCoverPalette(id) || cachedMeta?.anime?.coverColor || getAnimePreview(id)?.coverColor
      );
      const earlyColorPromise =
        !hasReadyPaletteNow && /^\d+$/.test(String(id))
          ? fetchAniListCoverColor(id).catch(() => null)
          : Promise.resolve(null);

      // Note: fetchJson(animeMetaUrl(id)) automatically deduplicates against any
      // in-flight card hover/press preload without blocking on an artificial timeout.
      void inFlightPreload;

      let metaData: any = null;
      if (cachedMeta?.anime) {
        metaData = {
          success: true,
          data: {
            anime: cachedMeta.anime,
            franchiseNodes: cachedMeta.franchiseNodes,
            openedSeasonId: cachedMeta.openedSeasonId,
            tmdbSeasonMap: cachedMeta.tmdbSeasonMap,
          },
        };
      }

      if (!metaData) {
        try {
          metaData = await fetchJson<{ success: boolean; data: { anime: AnimeDetail; franchiseNodes?: FranchiseNode[]; openedSeasonId?: string; tmdbSeasonMap?: Record<string, number> } }>(
            animeMetaUrl(id),
            { signal: abortController.signal }
          );
          if (metaData?.success && metaData?.data?.anime) {
            safeSessionSet(META_KEY, JSON.stringify({ ...metaData, _cachedAt: Date.now() }));
          }
        } catch {
          try {
            const direct = await fetchJson<{ success: boolean; data: AnimeDetail }>(`/api/anime/${id}`, { signal: abortController.signal });
            if (direct?.success && direct.data) metaData = { success: true, data: { anime: direct.data } };
          } catch {}
        }
      }

      // Direct residential browser fallback when server edge APIs fail or are blocked
      if (!metaData?.success || !metaData?.data?.anime) {
        try {
          const directFallback = await clientFetchAnimeFallback(id, abortController.signal);
          if (directFallback?.anime) {
            metaData = {
              success: true,
              data: {
                anime: directFallback.anime,
                franchiseNodes: directFallback.franchiseNodes,
                tmdbSeasonMap: directFallback.tmdbSeasonMap,
              },
            };
            safeSessionSet(META_KEY, JSON.stringify({ ...metaData, _cachedAt: Date.now() }));
          }
        } catch (e) {
          console.warn("[AnimeClient] Direct client fallback failed:", e);
        }
      }

      if (cancelled) return;

      if (!metaData?.success || !metaData?.data?.anime) {
        setError("Anime not found");
        setSettledMetaId(id);
        setSettledEpisodesId(id);
        setIsLoading(false);
        setEpisodesLoading(false);
        setPaletteState((prev) =>
          prev.id === id && prev.ready ? prev : { id, palette: buildPaletteFromSeed(String(id)), ready: true }
        );
        return;
      }

      const a = metaData.data.anime as AnimeDetail;
      if (!a.logoUrl && effectiveLogo) a.logoUrl = effectiveLogo;

      // Preserve the English title shown on the homepage/browse card if the server fell back to Romaji/Japanese.
      const cachedPreview = getAnimePreview(id);
      const previewTitle = getSafeAnimeTitle(cachedPreview?.name || "");
      const previewIsEnglish = Boolean(
        previewTitle &&
        !isLikelyJapaneseText(previewTitle) &&
        (cachedPreview?.hasEnglishTitle === true || (!a.hasEnglishTitle && previewTitle.toLowerCase() !== getSafeAnimeTitle(a.name).toLowerCase()))
      );
      if ((!a.hasEnglishTitle || isLikelyJapaneseText(a.name)) && previewIsEnglish) {
        const oldName = a.name;
        a.name = previewTitle;
        a.hasEnglishTitle = true;
        if (Array.isArray(a.seasons)) {
          a.seasons = a.seasons.map((s) =>
            (String(s.id) === String(a.id) || String(s.id) === String(id)) && (!s.name || s.name === oldName || isLikelyJapaneseText(s.name))
              ? { ...s, name: previewTitle }
              : s
          );
        }
      }

      animeStatusRef.current = a.status || null;

      animeRef.current = a;
      setAnime(a);
      setSettledMetaId(id);
      setIsLoading(false);

      // If we still don't have a confirmed English title (e.g. direct URL load when edge AniList was throttled),
      // query AniList directly from the browser's residential IP to upgrade the title to English.
      const numericAnilistId = !String(a.id || id).startsWith("kitsu-")
        ? parseInt(String(a.id || id).replace(/\D/g, ""), 10)
        : NaN;
      if ((!a.hasEnglishTitle || isLikelyJapaneseText(a.name)) && !isNaN(numericAnilistId) && numericAnilistId > 0) {
        fetch("https://graphql.anilist.co", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            query: `query ($id: Int) { Media(id: $id, type: ANIME) { title { english romaji } } }`,
            variables: { id: numericAnilistId },
          }),
          signal: abortController.signal,
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((json) => {
            if (cancelled) return;
            const en = json?.data?.Media?.title?.english;
            if (typeof en === "string" && en.trim() && !isLikelyJapaneseText(en)) {
              const cleanEn = en.trim();
              setAnime((prev) => {
                if (!prev) return prev;
                const oldName = prev.name;
                const updatedSeasons = Array.isArray(prev.seasons)
                  ? prev.seasons.map((s) =>
                      (String(s.id) === String(prev.id) || String(s.id) === String(id)) &&
                      (!s.name || s.name === oldName || isLikelyJapaneseText(s.name))
                        ? { ...s, name: cleanEn }
                        : s
                    )
                  : prev.seasons;
                const nextAnime = { ...prev, name: cleanEn, hasEnglishTitle: true, seasons: updatedSeasons };
                animeRef.current = nextAnime;
                return nextAnime;
              });
              setFranchiseNodes((prev) =>
                prev.map((n) =>
                  String(n.id) === String(numericAnilistId) || String(n.id) === String(id)
                    ? { ...n, title: cleanEn }
                    : n
                )
              );
            }
          })
          .catch(() => {});
      }

      const cachedNodes = FRANCHISE_CACHE.get(String(id));
      const rawNewNodes =
        metaData.data.franchiseNodes?.length > 1
          ? metaData.data.franchiseNodes
          : (cachedNodes && cachedNodes.length > 1 ? cachedNodes : []);
      const newNodes =
        a.hasEnglishTitle && a.name
          ? rawNewNodes.map((n: FranchiseNode) =>
              (String(n.id) === String(a.id) || String(n.id) === String(id)) &&
              (!n.title || isLikelyJapaneseText(n.title))
                ? { ...n, title: a.name }
                : n
            )
          : rawNewNodes;
      if (newNodes?.length > 1) {
        franchiseNodesRef.current = newNodes;
        setFranchiseNodes(newNodes);
        for (const n of newNodes) {
          FRANCHISE_CACHE.set(String(n.id), newNodes);
          if ((n as any).idMal) FRANCHISE_CACHE.set(String((n as any).idMal), newNodes);
        }
      }

      const targetSeasonId = resolveTargetSeasonIdForAnime(
        id,
        a,
        metaData.data.openedSeasonId,
        metaData.data.tmdbSeasonMap,
        newNodes
      );
      if (!cancelled) setCurrentSeasonId(targetSeasonId);

      const availableSeasons = a.seasons || [];
      const urlParams = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
      const urlSeasonId = urlParams.get("seasonId");
      const targetSeason =
        availableSeasons.find((s: SeasonInfo) => String(s.id) === String(targetSeasonId)) ||
        (!urlSeasonId ? (availableSeasons.find((s: SeasonInfo) => s.isCurrent) || availableSeasons[0]) : undefined);

      // Resolve cover palette in parallel with initial episodes, capped so slow artwork never stalls reveal.
      const posterForPalette = (targetSeason as any)?.coverImage || a.poster || "";
      const heroBannerForWarm = (targetSeason as any)?.bannerImage || a.bannerImage || a.backdrop || "";
      if (typeof window !== "undefined") {
        if (heroBannerForWarm) {
          const bannerImg = new window.Image();
          bannerImg.src = heroBannerForWarm;
        }
        if (posterForPalette) {
          const posterImg = new window.Image();
          posterImg.src = posterForPalette;
        }
      }
      const paletteSeed = `${a.id || id}|${a.name || ""}`;
      const fallbackSeedPalette = buildPaletteFromSeed(paletteSeed);

      const resolvePaletteTask = async (): Promise<CoverPalette> => {
        const cached = getCachedCoverPalette(id);
        if (cached) return cached;
        if (a.coverColor) {
          const fromMeta = buildPaletteFromColor(a.coverColor);
          if (fromMeta) {
            setCachedCoverPalette(id, fromMeta);
            return fromMeta;
          }
        }
        const earlyHex = await earlyColorPromise;
        return resolveAnimeCoverPalette({
          id,
          coverColor: earlyHex || null,
          posterUrl: posterForPalette,
          seed: paletteSeed,
        });
      };

      const palettePromise = Promise.race([
        resolvePaletteTask(),
        new Promise<CoverPalette>((resolve) =>
          setTimeout(() => resolve(fallbackSeedPalette), PALETTE_TIMEOUT_MS)
        ),
      ]).then((resolved) => {
        if (!cancelled) {
          setPaletteState((prev) =>
            prev.id === id && prev.ready ? prev : { id, palette: resolved, ready: true }
          );
        }
      });

      const resolvedSeasonId = String(targetSeason?.id || targetSeasonId);
      // Fire episode loading with authoritative meta hints without blocking hero/details reveal
      void loadSeasonEpisodes(
        resolvedSeasonId,
        false,
        {
          tmdbId: targetSeason?.tmdbId,
          tmdbSeason: targetSeason?.tmdbSeasonNumber,
          episodeOffset: targetSeason?.episodeOffset,
          seasonName: targetSeason?.name,
          totalEpisodes: targetSeason?.totalEpisodes,
          isUpcoming: Boolean((a as any).isUpcoming),
          isUnavailable: Boolean((a as any).isUnavailable),
        }
      );

      await palettePromise;
    };

    run().catch((e) => {
      if (!cancelled) {
        setError(e instanceof Error ? e.message : "Failed to load anime");
        setSettledMetaId(id);
        setSettledEpisodesId(id);
        setIsLoading(false);
        setEpisodesLoading(false);
        setPaletteState((prev) =>
          prev.id === id && prev.ready ? prev : { id, palette: buildPaletteFromSeed(String(id)), ready: true }
        );
      }
    });

    return () => {
      cancelled = true;
      abortController.abort();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // ── Watch order background hydration ─────────────────────────────────────
  const watchOrderFetchedForRef = useRef<string | null>(null);
  useEffect(() => {
    // Wait for the authoritative meta first: firing the watch-order crawl in
    // parallel doubles AniList traffic (which can trip the circuit breaker) and
    // lets a franchise response overwrite the current anime's season bar.
    if (!id || !anime?.id) return;

    const currentNodes = franchiseNodesRef.current;
    // Curated franchises from the meta response are already complete and exact.
    if ((currentNodes || []).some(n => (n as any).curated)) return;

    const fetchKey = `${id}:${anime.id}`;
    if (watchOrderFetchedForRef.current === fetchKey) return;
    watchOrderFetchedForRef.current = fetchKey;

    let cancelled = false;
    const mem = FRANCHISE_CACHE.get(String(id));
    if (mem && mem.length > currentNodes.length) {
      setFranchiseNodes(mem);
      return;
    }

    const normalize = (v: any) => String(v || "").replace(/[^a-z0-9]/g, "").toLowerCase();
    const currentAnimeId = String(anime.id || "").trim();
    const currentRouteId = String(id || "").trim();
    const currentTitleKey = normalize(animeTitle);
    const belongsToCurrentAnime = (nodes: FranchiseNode[]) =>
      nodes.some(n => {
        const ids = [n.id, (n as any).anilistId, n.idMal].filter(Boolean).map(v => String(v).trim());
        if (currentAnimeId && ids.includes(currentAnimeId)) return true;
        if (!currentAnimeId && currentRouteId && ids.includes(currentRouteId)) return true;
        const nTitle = normalize(n.title);
        return Boolean(currentTitleKey && nTitle && (nTitle.includes(currentTitleKey) || currentTitleKey.includes(nTitle)));
      });

    const runWatchOrder = async () => {
      try {
        const res = await fetchJson<{ success: boolean; data: { franchiseNodes: FranchiseNode[] } }>(
          `/api/anime/${id}/watch-order?v=${ANIME_API_VERSION}&title=${encodeURIComponent(animeTitle)}`
        );
        if (cancelled) return;
        const nodes = res?.data?.franchiseNodes;
        if (nodes && nodes.length > 1) {
          // Reject a graph that doesn't actually contain the anime on screen.
          if (!belongsToCurrentAnime(nodes)) return;
          if (nodes.length >= franchiseNodesRef.current.length) {
            setFranchiseNodes(nodes);
          }
          for (const n of nodes) {
            FRANCHISE_CACHE.set(String(n.id), nodes);
            if ((n as any).idMal) FRANCHISE_CACHE.set(String((n as any).idMal), nodes);
          }
        }
      } catch {}
    };
    void runWatchOrder();
    return () => { cancelled = true; };
  }, [id, anime?.id, animeTitle]);

  // ── Recommendations ───────────────────────────────────────────────────────
  const recsFetchedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!id || !anime?.id) return;
    const targetId = anime.id || id;
    const fetchKey = `${id}:${targetId}`;
    if (recsFetchedForRef.current === fetchKey) return;
    recsFetchedForRef.current = fetchKey;

    let active = true;
    setRecsLoading(true);

    const excludeIds = new Set([String(id), String(anime.id || ""), ...(franchiseNodesRef.current || []).map(n => String(n.id))]);
    const genres = Array.isArray(anime.genres) ? anime.genres : [];
    const title = getSafeAnimeTitle(anime.name || (anime as any)?.title || "");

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
          const withReasons = p.map((item: any) => ({
            ...item,
            reason: getRecommendationReason(safeSourceGenres, getSafeTargetGenres(item.genres)),
          }));
          setRecommendations(withReasons);
          setRecsLoading(false);
          return;
        }
      }
    } catch {}

    const runRecs = async () => {
      try {
        const excludeParam = [...excludeIds].filter(Boolean).join(",");
        const genresParam = genres
          .filter(Boolean)
          .map(g => (typeof g === "string" ? g : (g as any)?.name || ""))
          .filter(Boolean)
          .join(",");
        const res = await fetch(`/api/anime/recommendations/${encodeURIComponent(targetId)}?title=${encodeURIComponent(title)}&genres=${encodeURIComponent(genresParam)}&format=${encodeURIComponent(displayFormat || "")}&excludeIds=${encodeURIComponent(excludeParam)}`);
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          const items = data?.items || [];
          if (items.length > 0) {
            const withReasons = items.map((item: any) => ({
              ...item,
              reason: getRecommendationReason(safeSourceGenres, getSafeTargetGenres(item.genres)),
            }));
            setRecommendations(withReasons);
            safeSessionSet(RECS_KEY, JSON.stringify(items));
          }
        }
      } catch {}
      if (active) setRecsLoading(false);
    };
    void runRecs();

    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anime?.id, id]);

  // ── URL param restoration (autoplay/episode) ──────────────────────────────
  useEffect(() => {
    if (!episodes.length) return;
    const urlParams = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
    const episodeParam = Number(urlParams.get("episode") || "");
    const seasonIdParam = urlParams.get("seasonId") || "";
    const autoPlay = urlParams.get("autoplay") === "1";

    if (episodeParam > 0 || autoPlay) {
      const target =
        (episodeParam > 0
          ? episodes.find((ep) => (seasonIdParam ? ep.seasonId === seasonIdParam : true) && ep.episodeNum === episodeParam)
          : null) ||
        episodes.find((ep) => ep.isReleased !== false) ||
        episodes[0];
      if (target) {
        if (!selectedEp || selectedEp.episodeNum === 1 || episodeParam > 0) {
          setSelectedEp(target);
        }
        if (autoPlay) {
          if (isInlinePlayer) {
            setPlayingSeason(currentSeasonNumber);
            setPlayingEpisode(target.episodeNum);
            setHasActiveProgress(true);
            setIsPlaying(true);
            setTimeout(() => {
              playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 120);
          } else {
            router.push(`/watch/anime/${target.seasonId || currentSeasonId || anime?.id || id}/${target.episodeNum}`);
          }
        }
      }
    }
  }, [episodes, id, isInlinePlayer]);

  // Pre-warm anime embed origins in the background while user browses episodes
  useEffect(() => {
    prewarmEmbedOrigins(ANIME_EMBED_ORIGINS);
  }, []);

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleSeasonClick = useCallback((season: SeasonInfo | FranchiseNodeItem) => {
    const sId = String(season.id);
    if (sId === String(currentSeasonId)) return;
    setCurrentSeasonId(sId);
    setEpisodePage(1);
    setListChunkIndex(0);
    setSeasonTotalEpisodes(Number((season as any).totalEpisodes || (season as any).episodes || 0));
    setIsPlaying(false);
    setSelectedEp(null);
    setEpisodeNotice(null);
    setSeasonOverview(null);
    loadSeasonEpisodes(sId, false, {
      tmdbId: (season as any).tmdbId,
      tmdbSeason: (season as any).tmdbSeasonNumber,
      episodeOffset: (season as any).episodeOffset,
      seasonName: (season as any).name || (season as any).title,
      totalEpisodes: (season as any).totalEpisodes || (season as any).episodes,
      isUpcoming: Boolean((season as any).isUpcoming),
      isUnavailable: Boolean((season as any).isUnavailable),
    });
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("seasonId", sId);
      const sNum = (season as any).tmdbSeasonNumber || (season.seasonLabel?.match(/season\s*(\d+)/i) ? parseInt(RegExp.$1, 10) : null);
      if (sNum && sNum > 1) {
        url.searchParams.set("season", String(sNum));
      } else {
        url.searchParams.delete("season");
      }
      url.searchParams.delete("episode");
      window.history.replaceState({}, "", url.toString());
    }
  }, [currentSeasonId, loadSeasonEpisodes]);

  const handleWatchEpisode = useCallback((ep: Episode) => {
    if (ep.isReleased === false) { setEpisodeNotice(`Episode ${ep.episodeNum} hasn't been released yet.`); return; }
    setEpisodeNotice(null);
    setPlayingSeason(currentSeasonNumber);
    setPlayingEpisode(ep.episodeNum);
    setHasActiveProgress(true);
    setSelectedEp(ep);
    if (siteSettings.autoMarkPreviousWatched !== false) {
      markWatchedUpTo(ep.episodeNum);
    }
    try {
      localStorage.setItem("cinestream_active_anime_show", JSON.stringify({
        id: String(anime?.id || id),
        mediaId: anime?.id || id,
        title: anime?.name || displayTitle,
        season: currentSeasonNumber,
        episodeNum: ep.episodeNum,
      }));
    } catch {}
    const target = ep.seasonId || currentSeasonId || anime?.id || id;
    const seasonQuery = currentSeasonNumber > 1 ? `?season=${currentSeasonNumber}` : "";
    try {
      if (anime) {
        const matchedSeason =
          seasons.find((s) => String(s.id) === String(target)) ||
          currentSeason ||
          null;
        const resolvedMalId =
          matchedSeason?.idMal ??
          (currentSeasonInfo as any)?.idMal ??
          (String(target) === String(anime.id) ? anime.idMal : null) ??
          anime.idMal ??
          null;
        sessionStorage.setItem(`cinestream_anime_${target}`, JSON.stringify({
          ...anime,
          id: String(target),
          idMal: resolvedMalId ? String(resolvedMalId) : null,
          tmdbId: matchedSeason?.tmdbId || (currentSeasonInfo as any)?.tmdbId || anime.tmdbId || null,
          tmdbSeason: matchedSeason?.tmdbSeasonNumber || (currentSeasonInfo as any)?.tmdbSeasonNumber || currentSeasonNumber || 1,
          episodeOffset: matchedSeason?.episodeOffset || (currentSeasonInfo as any)?.episodeOffset || 0,
          totalEpisodes: matchedSeason?.totalEpisodes || anime.totalEpisodes || null,
          seasonNumber: currentSeasonNumber,
        }));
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
          const filtered = items.filter((it) => !(String(it.mediaId) === String(numericMediaId) && it.mediaType === "anime"));
          filtered.unshift(updatedItem);
          localStorage.setItem("cinestream_cw_cache", JSON.stringify({ items: filtered.slice(0, 30) }));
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
  }, [anime, currentSeason, currentSeasonId, currentSeasonInfo, currentSeasonNumber, displayPoster, displayTitle, id, isInlinePlayer, markWatchedUpTo, router, seasons, siteSettings.autoMarkPreviousWatched, status]);

  // ── Episode list conversion ───────────────────────────────────────────────
  const episodeToItem = useCallback((ep: Episode): EpisodeItem => {
    const unreleased = ep.isReleased === false;
    const backdropFallback = (anime as any)?.bannerImage || initialData?.bannerImage || displayPoster || null;
    const thumbSrc = unreleased ? (ep.thumbnail || null) : (ep.thumbnail || (isSingleItem && displayPoster) || backdropFallback);
    const isSameSeason = Number(playingSeason) === Number(currentSeasonNumber) || !playingSeason;
    const isWatching = Boolean(
      hasActiveProgress &&
      isSameSeason &&
      Number(playingEpisode) === Number(ep.episodeNum)
    );
    const isSelected = isWatching || (Boolean(selectedEp) && (selectedEp?.episodeId === ep.episodeId || Number(selectedEp?.episodeNum) === Number(ep.episodeNum)) && isSameSeason);
    const isWatched = !unreleased && (
      isEpisodeMarkedWatched(ep.episodeNum) ||
      Boolean(hasActiveProgress && isSameSeason && Number(playingEpisode) >= Number(ep.episodeNum))
    );
    return {
      key: `${currentSeasonId}-${ep.episodeNum}-${ep.episodeId || "ep"}`,
      number: ep.episodeNum,
      title: ep.title || (isSingleItem ? displayTitle : `Episode ${ep.episodeNum}`),
      description: ep.description || null,
      thumbnail: thumbSrc || null,
      airDate: ep.releasedDate || null,
      runtime: ep.runtime || null,
      rating: ep.vote_average || null,
      hasRating: Boolean(ep.vote_average && ep.vote_average > 0 && ep.vote_count && ep.vote_count > 5),
      isFiller: Boolean(ep.isFiller),
      isReleased: ep.isReleased !== false,
      isSelected,
      isPlaying: isPlaying && isSelected,
      isWatched,
      portrait: isSingleItem,
      spoilerFree: siteSettings.spoilerFreeMode,
      onToggleWatched: () => toggleEpisodeWatched(ep.episodeNum),
      onClick: () => handleWatchEpisode(ep),
    };
  }, [anime, currentSeasonId, currentSeasonNumber, displayPoster, displayTitle, handleWatchEpisode, hasActiveProgress, initialData?.bannerImage, isEpisodeMarkedWatched, isPlaying, isSingleItem, playingEpisode, playingSeason, selectedEp, siteSettings.spoilerFreeMode, toggleEpisodeWatched]);

  const episodeItems = useMemo(() => dedupedCurrentEps.map(episodeToItem), [dedupedCurrentEps, episodeToItem]);

  // ── Theme ─────────────────────────────────────────────────────────────────
  const { theme } = useTheme();
  const pageBgClass = useMemo(() => {
    const map: Record<string, string> = { global: "bg-[#07080d]", glass: "bg-transparent", oled: "bg-[#000000]", cinema: "bg-[#140509]", wisteria: "bg-[#0e071c]", solaris: "bg-[#100b05]" };
    return map[theme] || "bg-[#07080d]";
  }, [theme]);

  const animeScore = (() => {
    const r = parseFloat(String(anime?.rating || (anime as any)?.score || "0"));
    return !isNaN(r) && r > 0 ? (r > 10 ? r / 10 : r) : 0;
  })();
  const animeDescription = seasonOverview || (currentSeasonInfo as any)?.description || (currentSeason as any)?.description || anime?.description || "";
  const isLongDescription = animeDescription.length > 200;
  const rawSeasonInfoTotal = (currentSeasonInfo as any)?.totalEpisodes || (currentSeasonInfo as any)?.episodes || currentSeason?.totalEpisodes || (anime as any)?.totalEpisodes || 0;
  const cleanSeasonInfoTotal = rawSeasonInfoTotal === 1500 ? 0 : rawSeasonInfoTotal;
  const episodeCount = isMovieFormat
    ? 1
    : Math.max(
        seasonTotalEpisodes || 0,
        cleanSeasonInfoTotal,
        dedupedCurrentEps.length,
        1
      );
  const airedRange = formatAiredRange(anime?.startDate, anime?.endDate);
  const studioName = (Array.isArray(anime?.studios) ? anime.studios : []).filter(Boolean)[0] || null;
  const seasonLabel = formatSeasonLabel(anime?.season, anime?.seasonYear);
  const statusMeta = formatAnimeStatus(displayStatus);
  const statusLabel =
    statusMeta.style === "airing" ? "Ongoing" : statusMeta.style === "upcoming" ? "Upcoming" : "Completed";
  const statusDotClass =
    statusMeta.style === "airing"
      ? "bg-emerald-400 animate-pulse"
      : statusMeta.style === "upcoming"
      ? "bg-sky-400"
      : "bg-white/50";

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────

  // Guard: if params haven't hydrated yet on first SSR pass, show spinner
  if (!id) {
    return (
      <div className={`relative min-h-screen ${pageBgClass} text-foreground pb-20`}>
        <Sidebar />
        <div className="min-h-screen w-full flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#7288AE] animate-spin" />
        </div>
      </div>
    );
  }

  return (
    <div
      style={accentVars}
      className={`relative min-h-screen ${pageBgClass} text-foreground pb-20 overflow-x-clip transition-colors duration-500`}
    >
      <Sidebar />

      <AnimeContentErrorBoundary>
        <main className="relative z-10 w-full pt-0 bleed-header select-none">
          {!isPageReady ? (
            <div className="min-h-screen w-full flex items-center justify-center">
              <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#7288AE] animate-spin" />
            </div>
          ) : (effectiveError || !anime || (anime as any)?.isHidden) ? (
            <div className="px-5 md:px-12 max-w-screen-2xl mx-auto pt-16">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center backdrop-blur-xl max-w-lg mx-auto space-y-3">
                <div className="text-xl font-bold text-white mb-2">Title Unavailable</div>
                <div className="text-sm text-white/50 mb-4">{effectiveError || "This anime is currently not available to view. Please check back later or explore other anime."}</div>
                <Link href="/anime" className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#4B5694] hover:bg-[#5a67ad] text-white rounded-xl text-sm font-bold transition-all">
                  <ArrowLeft className="w-4 h-4" /> Back to Anime
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* ── Hero (CSS-only backdrop, no banner download) ────────── */}
              <section className="relative isolate overflow-hidden">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 -z-10"
                  style={{
                    maskImage: "linear-gradient(to bottom, black 0%, black 62%, transparent 100%)",
                    WebkitMaskImage: "linear-gradient(to bottom, black 0%, black 62%, transparent 100%)",
                  }}
                >
                  <div
                    className="absolute inset-0"
                    style={{
                      backgroundImage: `radial-gradient(ellipse at 12% -10%, ${withAlpha(
                        coverPalette.accentRgb,
                        0.34
                      )}, transparent 58%), radial-gradient(ellipse at 88% 8%, ${withAlpha(
                        coverPalette.accent2Rgb,
                        0.22
                      )}, transparent 55%)`,
                    }}
                  />
                  <div
                    className="absolute -left-24 top-4 h-72 w-72 rounded-full blur-[110px]"
                    style={{ backgroundColor: withAlpha(coverPalette.accentRgb, 0.28) }}
                  />
                  <div
                    className="absolute right-0 top-0 h-80 w-80 rounded-full blur-[120px]"
                    style={{ backgroundColor: withAlpha(coverPalette.accent2Rgb, 0.2) }}
                  />
                  <div
                    className="absolute inset-0 opacity-[0.05]"
                    style={{
                      backgroundImage:
                        "linear-gradient(rgba(255,255,255,0.45) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.45) 1px, transparent 1px)",
                      backgroundSize: "72px 72px",
                      maskImage: "linear-gradient(to bottom, black, transparent 78%)",
                      WebkitMaskImage: "linear-gradient(to bottom, black, transparent 78%)",
                    }}
                  />
                  <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                </div>

                {anime.jname && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 select-none [writing-mode:vertical-rl] text-5xl font-black tracking-[0.4em] text-white/[0.035] xl:block"
                  >
                    {anime.jname}
                  </div>
                )}

                <div className="relative mx-auto w-full max-w-screen-2xl px-4 pb-7 pt-[calc(4.5rem+env(safe-area-inset-top))] sm:px-6 sm:pt-20 md:px-10 md:pt-24 lg:px-12 xl:px-14 xl:pt-32">
                  <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] md:items-start md:gap-x-6 md:gap-y-4 lg:grid-cols-[minmax(0,270px)_minmax(0,1fr)] lg:gap-x-8 xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,300px)] xl:gap-x-8 2xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)_minmax(0,320px)]">
                      {/* Poster */}
                      <div className="relative order-1 shrink-0 self-start md:col-start-1 md:row-start-1 md:w-full">
                        <div
                          className="absolute -inset-3 rounded-[2rem] blur-xl"
                          style={{
                            backgroundImage: `linear-gradient(135deg, ${withAlpha(
                              coverPalette.accentRgb,
                              0.42
                            )} 0%, ${withAlpha(coverPalette.accent2Rgb, 0.26)} 55%, transparent 100%)`,
                          }}
                        />
                        <div className="relative w-40 overflow-hidden rounded-[1.6rem] border border-white/[0.12] bg-white/[0.03] shadow-[0_28px_80px_-14px_rgba(0,0,0,0.95)] ring-1 ring-inset ring-white/[0.06] sm:w-52 md:w-full">
                          <div className="aspect-[2/3]">
                            <img
                              src={displayPoster}
                              alt={displayTitle}
                              className="h-full w-full object-cover"
                              loading="eager"
                              fetchPriority="high"
                              decoding="async"
                            />
                          </div>
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
                        </div>
                        {animeScore > 0 && (
                          <div className="absolute -bottom-2.5 -right-2 flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-[#0b0d12]/95 px-2.5 py-1.5 shadow-xl backdrop-blur-md sm:-right-3">
                            <Star className="h-3.5 w-3.5 fill-current text-amber-300" />
                            <span className="text-[13px] font-black text-white">{animeScore.toFixed(1)}</span>
                            <span className="text-[10px] font-bold text-white/35">/10</span>
                          </div>
                        )}
                      </div>

                      {/* Title & primary actions */}
                      <div className="order-2 min-w-0 space-y-2.5 sm:space-y-3.5 md:col-start-2 md:row-span-2 md:row-start-1 md:self-start md:pt-1 xl:row-span-1">
                        <div>
                          <h1 className="sr-only">{displayTitle}</h1>
                          {effectiveLogo && !logoImgError ? (
                            <div className="mb-2 max-w-[260px] sm:max-w-[320px] md:max-w-[390px] lg:max-w-[430px]">
                              <img
                                src={effectiveLogo}
                                alt={displayTitle}
                                onError={() => setLogoImgError(true)}
                                className="max-h-14 w-auto object-contain object-left drop-shadow-[0_6px_30px_rgba(0,0,0,0.95)] sm:max-h-16 md:max-h-20 lg:max-h-24"
                              />
                              {displayTitle && anime?.name && displayTitle.toLowerCase() !== getSafeAnimeTitle(anime.name).toLowerCase() ? (
                                <div className="mt-2 text-sm font-black tracking-wide text-white/90">{displayTitle}</div>
                              ) : null}
                            </div>
                          ) : (
                            <h1 className="select-text break-words text-3xl font-black leading-[1.02] tracking-tight text-white sm:text-4xl lg:text-5xl xl:text-[3.5rem]">
                              {displayTitle}
                            </h1>
                          )}
                          {anime.jname && (
                            <p className="mt-1 select-text text-xs font-semibold italic text-[#9db2d8] sm:text-sm">{anime.jname}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.16em]"
                            style={{
                              borderColor: "var(--anime-accent-40)",
                              backgroundColor: "var(--anime-accent-15)",
                              color: "var(--anime-accent)",
                            }}
                          >
                            <Tv className="h-3 w-3" />
                            {displayFormat}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.16em]",
                              statusMeta.style === "airing"
                                ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                                : statusMeta.style === "upcoming"
                                ? "border-sky-400/25 bg-sky-400/10 text-sky-300"
                                : "border-white/10 bg-white/[0.04] text-white/55"
                            )}
                          >
                            <span className={cn("h-1.5 w-1.5 rounded-full", statusDotClass)} />
                            {statusLabel}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {(Array.isArray(anime.genres) ? anime.genres : []).slice(0, 6).map((g: any, i: number) => {
                            const label = typeof g === "string" ? g : g?.name || "";
                            if (!label) return null;
                            return (
                              <span
                                key={typeof g === "string" ? g : g?.id || i}
                                className="rounded-full border px-2.5 py-1 text-[10px] font-bold"
                                style={{
                                  borderColor: "var(--anime-accent-2-40)",
                                  backgroundColor: "var(--anime-accent-2-12)",
                                  color: coverPalette.accent2,
                                }}
                              >
                                {label}
                              </span>
                            );
                          })}
                        </div>

                        {animeDescription && (
                          <div>
                            <p
                              className={cn(
                                "max-w-2xl select-text text-xs leading-relaxed text-white/60 sm:text-sm md:text-[15px]",
                                isLongDescription && !descExpanded && "line-clamp-2 sm:line-clamp-3"
                              )}
                            >
                              {animeDescription}
                            </p>
                            {isLongDescription && (
                              <button
                                onClick={() => setDescExpanded((v) => !v)}
                                className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[color:var(--anime-accent)] transition-all hover:brightness-125 sm:text-sm"
                              >
                                {descExpanded ? "Read less" : "Read more"}
                                <ChevronDown className={cn("h-3.5 w-3.5 transition-transform sm:h-4 sm:w-4", descExpanded && "rotate-180")} />
                              </button>
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          {(anime as any)?.isUpcoming || (anime as any)?.status === "upcoming" || (currentSeasonInfo as any)?.isUpcoming ? (
                            <>
                              <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-300 sm:px-4 sm:py-3 sm:text-sm">
                                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-400" />
                                <span>This entry is upcoming. Please check back later.</span>
                              </div>
                              <WatchlistButton mediaId={parseInt(String(anime.id).replace(/\D/g, ""), 10) || 0} mediaType="anime" title={displayTitle || getSafeAnimeTitle(anime.name)} posterPath={anime.poster || null} />
                              <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                            </>
                          ) : (anime as any)?.isUnavailable || (anime as any)?.status === "unavailable" || (currentSeasonInfo as any)?.isUnavailable ? (
                            <>
                              <div className="flex items-center gap-2.5 rounded-xl border border-zinc-700/60 bg-zinc-800/80 px-3.5 py-2.5 text-xs font-semibold text-zinc-300 sm:px-4 sm:py-3 sm:text-sm">
                                <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-400" />
                                <span>This title is currently unavailable on this site. Please check back later.</span>
                              </div>
                              <WatchlistButton mediaId={parseInt(String(anime.id).replace(/\D/g, ""), 10) || 0} mediaType="anime" title={displayTitle || getSafeAnimeTitle(anime.name)} posterPath={anime.poster || null} />
                              <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                            </>
                          ) : dedupedCurrentEps.length > 0 ? (
                            <>
                              <button
                                onClick={() => {
                                  const activeEp =
                                    (hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber)
                                      ? dedupedCurrentEps.find((e) => Number(e.episodeNum) === Number(playingEpisode))
                                      : null) || selectedEp;
                                  const target = activeEp || dedupedCurrentEps.find((ep) => ep.isReleased !== false) || dedupedCurrentEps[0];
                                  if (target) handleWatchEpisode(target);
                                }}
                                style={watchButtonStyle}
                                className="group flex items-center gap-2 rounded-xl px-6 py-3.5 text-xs font-bold shadow-xl shadow-black/30 transition-all duration-200 hover:brightness-110 active:scale-95 sm:px-8 sm:py-4 sm:text-sm"
                              >
                                <Play className="h-4 w-4 fill-current transition-transform group-hover:scale-110 sm:h-5 sm:w-5" />
                                {isMovieFormat
                                  ? `Watch ${dedupedCurrentEps.length > 1 ? `Movie ${dedupedCurrentEps[0]?.episodeNum || 1}` : "Movie"}`
                                  : hasActiveProgress && playingEpisode
                                  ? `Watch Ep ${playingEpisode}`
                                  : `Watch Ep ${selectedEp?.episodeNum || dedupedCurrentEps[0]?.episodeNum || 1}`}
                              </button>
                              <WatchlistButton mediaId={parseInt(String(anime.id).replace(/\D/g, ""), 10) || 0} mediaType="anime" title={displayTitle || getSafeAnimeTitle(anime.name)} posterPath={anime.poster || null} />
                              <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                            </>
                          ) : episodesLoading ? (
                            <>
                              <div className="h-12 w-36 animate-pulse rounded-xl bg-white/10" />
                              <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                            </>
                          ) : (
                            <>
                              <button disabled className="flex cursor-not-allowed items-center gap-2 rounded-xl bg-white/10 px-6 py-3.5 text-xs font-bold text-white/30 sm:px-8 sm:py-4 sm:text-sm">
                                No Episodes Available
                              </button>
                              <TrailerButton trailerId={anime.trailerId} onClick={() => setTrailerOpen(true)} />
                            </>
                          )}
                        </div>
                      </div>

                    {/* Vertical series info rail */}
                    <aside className="relative order-3 flex w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025] p-3 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl md:col-start-1 md:row-start-2 xl:col-start-3 xl:row-start-1 xl:self-start">
                      <div
                        className="absolute inset-x-6 top-0 h-px"
                        style={{
                          backgroundImage: `linear-gradient(to right, transparent, ${withAlpha(
                            coverPalette.accentRgb,
                            0.75
                          )}, transparent)`,
                        }}
                      />
                      <div className="flex items-center justify-between gap-3 pb-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: coverPalette.accent,
                              boxShadow: `0 0 10px ${withAlpha(coverPalette.accentRgb, 0.9)}`,
                            }}
                          />
                          <span className="text-[10px] font-black uppercase tracking-[0.24em] text-white/40">Series info</span>
                        </div>
                        <span
                          className="rounded-md border px-1.5 py-0.5 text-[9px] font-black tracking-wider"
                          style={{
                            borderColor: "var(--anime-accent-25)",
                            backgroundColor: "var(--anime-accent-08)",
                            color: "var(--anime-accent)",
                          }}
                        >
                          {displayYear || displayFormat || "ANIME"}
                        </span>
                      </div>
                      <p
                        className="break-words whitespace-normal pb-2.5 text-sm font-bold leading-snug text-white/90"
                        title={displayTitle || getSafeAnimeTitle(anime.name)}
                      >
                        {displayTitle || getSafeAnimeTitle(anime.name)}
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-1">
                        <MetaStat icon={Tv} label="Format" value={isMovieFormat ? "Movie" : displayFormat} />
                        <MetaStat
                          icon={ListVideo}
                          label="Episodes"
                          value={isMovieFormat ? "1" : `${episodeCount}`}
                        />
                        {anime?.duration ? (
                          <MetaStat icon={Clock} label="Duration" value={`${anime.duration} min`} />
                        ) : null}
                        {airedRange ? (
                          <MetaStat icon={CalendarDays} label="Aired" value={airedRange} />
                        ) : null}
                        {animeScore > 0 ? (
                          <MetaStat icon={Star} label="Score" value={animeScore.toFixed(1)} />
                        ) : null}
                        {studioName ? (
                          <MetaStat
                            icon={Building2}
                            label="Studio"
                            value={
                              <span className="block truncate" title={studioName}>
                                {studioName}
                              </span>
                            }
                          />
                        ) : null}
                        {seasonLabel ? (
                          <MetaStat icon={Sparkles} label="Season" value={seasonLabel} />
                        ) : null}
                        <MetaStat
                          icon={Radio}
                          label="Status"
                          value={
                            <span className="inline-flex items-center gap-1.5">
                              <span className={cn("h-1.5 w-1.5 rounded-full", statusDotClass)} />
                              {statusLabel}
                            </span>
                          }
                        />
                      </div>
                    </aside>
                  </div>
                </div>
              </section>

              {/* Main Content */}
              <div className="mx-auto w-full max-w-screen-2xl px-4 sm:px-6 md:px-10 lg:px-12 xl:px-14">
                <div className="mt-5 flex items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
                  <Link href="/anime" className="inline-flex items-center gap-2 text-sm text-white/40 transition-colors hover:text-white">
                    <ArrowLeft className="h-4 w-4" /> Back to Anime
                  </Link>
                  <span className="hidden items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/25 sm:flex">
                    <span className="h-px w-8 bg-white/15" />
                    Stream in HD
                  </span>
                </div>

              {episodeNotice && (
                <div className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm font-semibold text-amber-200">{episodeNotice}</div>
              )}

              {/* Inline Details-Page Anime Player */}
              {isInlinePlayer && isPlaying && selectedEp && (
                <div
                  ref={playerRef}
                  className={`mt-8 scroll-mt-20 md:scroll-mt-24 select-none ${
                    isTheaterMode ? "space-y-6" : "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start"
                  }`}
                >
                  <div className="w-full min-w-0">
                    <AnimePlayer
                      key={`${currentSeasonId}-${selectedEp.episodeNum}-${selectedEp.episodeId || "ep"}`}
                      animeId={String(currentSeason?.id || currentSeasonId || anime.id || id)}
                      malId={String((currentSeasonInfo as any)?.idMal || currentSeason?.idMal || anime.idMal || "") || null}
                      animeTitle={displayTitle || anime.name}
                      episode={selectedEp.episodeNum}
                      rootAnimeId={(() => {
                        const rootS = seasons[0];
                        const rId = rootS?.id || anime?.id;
                        if (!rId || String(rId).startsWith("kitsu-")) {
                          if (anime?.id && /^\d+$/.test(String(anime.id))) return String(anime.id);
                          if (anime?.idMal) return `mal-${anime.idMal}`;
                          return String(anime?.id || rId || "");
                        }
                        return String(rId);
                      })()}
                      rootMalId={seasons[0]?.idMal ? String(seasons[0].idMal) : (anime?.idMal ? String(anime.idMal) : null)}
                      episodeOffset={(currentSeason as any)?.episodeOffset || (currentSeasonInfo as any)?.episodeOffset || 0}
                      tmdbId={(currentSeason as any)?.tmdbId || (currentSeasonInfo as any)?.tmdbId || (anime as any)?.tmdbId || null}
                      tmdbSeason={(currentSeason as any)?.tmdbSeasonNumber || (currentSeasonInfo as any)?.tmdbSeasonNumber || currentSeasonNumber || null}
                      isMovie={isMovieFormat}
                      startProgress={typeof window !== "undefined" ? Number(new URLSearchParams(window.location.search).get("t") || 0) : 0}
                      onAutoNext={() => {
                        if (!siteSettings.autoNextEpisode) return;
                        const curIdx = dedupedCurrentEps.findIndex((e) => e.episodeNum === selectedEp.episodeNum);
                        if (curIdx >= 0 && curIdx < dedupedCurrentEps.length - 1) {
                          const nxt = dedupedCurrentEps[curIdx + 1];
                          if (nxt && nxt.isReleased !== false) handleWatchEpisode(nxt);
                        }
                      }}
                      isTheaterMode={isTheaterMode}
                      onToggleTheater={() => {
                        setIsTheaterMode((prev) => {
                          const next = !prev;
                          try {
                            localStorage.setItem("cinestream_anime_theater_mode", String(next));
                          } catch {}
                          return next;
                        });
                      }}
                    />

                    {(() => {
                      const curIdx = dedupedCurrentEps.findIndex((e) => e.episodeNum === selectedEp.episodeNum);
                      const prevEpItem = curIdx > 0 ? dedupedCurrentEps[curIdx - 1] : null;
                      const nextEpItem = curIdx >= 0 && curIdx < dedupedCurrentEps.length - 1 ? dedupedCurrentEps[curIdx + 1] : null;
                      return (
                        <div className="mt-4 flex items-center justify-between gap-4 flex-wrap">
                          <div className="flex items-center gap-3 min-w-0">
                            {isSingleItem ? (
                              <span className="text-base sm:text-lg font-black text-white truncate">
                                {selectedEp.title || displayTitle || anime?.name}
                              </span>
                            ) : (
                              <>
                                <span className="text-base sm:text-lg font-black text-white shrink-0">
                                  Episode {selectedEp.episodeNum}
                                </span>
                                {selectedEp.title && (
                                  <span className="text-sm text-white/50 truncate">— {selectedEp.title}</span>
                                )}
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => prevEpItem && prevEpItem.isReleased !== false && handleWatchEpisode(prevEpItem)}
                              disabled={!prevEpItem || prevEpItem.isReleased === false}
                              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] disabled:opacity-30 text-white/70 hover:text-white text-xs font-bold transition-all cursor-pointer"
                            >
                              <ChevronLeft className="w-4 h-4" /> Prev
                            </button>
                            {dedupedCurrentEps.length > 0 && (
                              <span className="text-xs sm:text-sm text-white/40 px-2 font-medium">
                                {Math.max(curIdx + 1, 1)} / {dedupedCurrentEps.length}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => nextEpItem && nextEpItem.isReleased !== false && handleWatchEpisode(nextEpItem)}
                              disabled={!nextEpItem || nextEpItem.isReleased === false}
                              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary hover:bg-primary/85 disabled:opacity-30 text-primary-foreground text-xs font-bold transition-all shadow-lg cursor-pointer"
                            >
                              Next <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  <aside
                    className={`w-full shrink-0 rounded-2xl border border-white/[0.06] bg-white/[0.02] overflow-hidden flex flex-col ${
                      isTheaterMode ? "max-h-[380px]" : "xl:w-[340px] max-h-[60vh] xl:max-h-[70vh]"
                    }`}
                  >
                    <div className="p-4 border-b border-white/[0.06] bg-white/[0.01] flex items-center justify-between">
                      <div className="text-sm font-bold text-white">Episode Queue</div>
                      <span className="text-xs font-normal text-white/40">{dedupedCurrentEps.length} eps</span>
                    </div>
                    <div
                      className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${
                        isTheaterMode ? "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2" : "space-y-1"
                      }`}
                    >
                      {dedupedCurrentEps.map((ep) => {
                        const isActiveEp = selectedEp.episodeNum === ep.episodeNum;
                        const isUnreleased = ep.isReleased === false;
                        return (
                          <button
                            key={`anime-queue-${ep.episodeNum}`}
                            type="button"
                            onClick={() => handleWatchEpisode(ep)}
                            className={`w-full text-left px-3 py-2.5 rounded-xl transition-all flex items-center gap-3 cursor-pointer ${
                              isActiveEp
                                ? "bg-primary text-primary-foreground font-bold shadow-md"
                                : isUnreleased
                                ? "bg-white/[0.025] text-white/30 hover:bg-amber-400/10 hover:text-amber-200 border border-amber-400/10"
                                : "bg-white/[0.04] text-white/55 hover:bg-white/[0.08] hover:text-white"
                            }`}
                          >
                            <span className="text-sm font-black w-10 shrink-0">E{ep.episodeNum}</span>
                            <span className="text-xs truncate flex-1 line-clamp-1">
                              {ep.title || `Episode ${ep.episodeNum}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </aside>
                </div>
              )}

              {/* Episodes Section */}
              <section id="anime-episodes-section" className="mt-10 space-y-4">
                {/* TV-Style Seasons, Movies & Specials Selector */}
                <AnimeSeasonSelector
                  franchiseNodes={franchiseNodes}
                  currentSeasons={seasons}
                  currentAnimeId={id}
                  currentSeasonId={currentSeasonId}
                  animeTitle={displayTitle || getSafeAnimeTitle(anime.name)}
                  onSelectSeason={handleSeasonClick}
                />

                {/* Episodes header */}
                <div id="anime-episodes-list" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-1.5 h-6 rounded-full shadow-lg"
                      style={{
                        backgroundImage: `linear-gradient(to bottom, ${coverPalette.accent2}, ${coverPalette.accent})`,
                      }}
                    />
                    <h2 className="text-2xl font-black text-white tracking-tight">Episodes</h2>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap max-w-xl justify-end">
                    {(hasWatchedAny || (hasActiveProgress && (Number(playingSeason) === Number(currentSeasonNumber) || !playingSeason) && Number(playingEpisode) > 0)) && (
                      <button
                        type="button"
                        onClick={() => {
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
                        }}
                        title="Reset watched episode badges for this season"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] hover:border-white/20 text-xs font-semibold text-white/75 hover:text-white transition-all cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Reset Watched</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Episodes Toolbar (Search, Sort, Spoiler-Free, Mark Season Watched, Reset) */}
                {!episodesLoading && dedupedCurrentEps.length > 0 && (
                  <EpisodeControlsToolbar
                    searchQuery={episodeSearchQuery}
                    onSearchChange={(q) => {
                      setEpisodeSearchQuery(q);
                      setEpisodePage(1);
                      setListChunkIndex(0);
                    }}
                    sortOrder={episodeSortOrder}
                    onToggleSortOrder={() => {
                      setEpisodeSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                      setEpisodePage(1);
                      setListChunkIndex(0);
                    }}
                    spoilerFree={siteSettings.spoilerFreeMode}
                    onToggleSpoilerFree={() =>
                      updateSiteSettings({ spoilerFreeMode: !siteSettings.spoilerFreeMode })
                    }
                    onMarkSeasonWatched={() => {
                      const totalKnown = Math.max(seasonTotalEpisodes || 0, dedupedCurrentEps.length);
                      if (totalKnown > dedupedCurrentEps.length) {
                        const nextUnreleased = anime?.nextAiringEpisode?.episode || null;
                        const maxReleased = nextUnreleased && nextUnreleased > 1 ? Math.min(totalKnown, nextUnreleased - 1) : totalKnown;
                        const allNums = Array.from({ length: maxReleased }, (_, i) => i + 1);
                        markSeasonWatched(allNums);
                      } else {
                        const releasedNums = dedupedCurrentEps
                          .filter((ep) => ep.isReleased !== false)
                          .map((ep) => ep.episodeNum);
                        markSeasonWatched(releasedNums);
                      }
                    }}
                    onResetWatched={() => {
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
                    }}
                    hasWatchedAny={Boolean(
                      hasWatchedAny ||
                        (hasActiveProgress &&
                          (Number(playingSeason) === Number(currentSeasonNumber) || !playingSeason) &&
                          Number(playingEpisode) > 0)
                    )}
                    totalEpisodes={Math.max(seasonTotalEpisodes || 0, dedupedCurrentEps.length)}
                  />
                )}

                {/* Episode Display */}
                {(() => {
                  if (episodesLoading && dedupedCurrentEps.length === 0) {
                    return (
                      <div className="flex flex-col items-center justify-center p-12 rounded-2xl border border-white/[0.06] bg-white/[0.02] min-h-[260px] text-center backdrop-blur-md relative overflow-hidden">
                        <div className="absolute inset-0 bg-gradient-to-tr from-[#4B5694]/5 via-transparent to-[#7288AE]/5 animate-pulse" />
                        <div className="relative z-10 space-y-4">
                          <div className="relative w-16 h-16 mx-auto animate-spin">
                            <div className="absolute inset-0 border-4 border-[#7288AE]/10 rounded-full" />
                            <div className="absolute inset-0 border-4 border-t-primary rounded-full" />
                          </div>
                          <div className="space-y-1">
                            <h3 className="text-lg font-bold text-white tracking-wide animate-pulse">Episodes Loading</h3>
                            <p className="text-sm text-white/40">Please wait while we fetch the latest episodes...</p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if ((anime as any)?.isUpcoming || anime.status === "upcoming" || (currentSeasonInfo as any)?.isUpcoming) {
                    return (
                      <div className="p-10 text-center rounded-2xl border border-amber-500/30 bg-amber-950/20 backdrop-blur-md my-4">
                        <div className="text-4xl mb-3">⏳</div>
                        <h3 className="text-lg font-black text-amber-300 mb-1">Upcoming Anime Release</h3>
                        <p className="text-xs text-zinc-300/80 max-w-md mx-auto leading-relaxed">This entry is scheduled as Upcoming. Episodes and streaming will be available as soon as it premieres!</p>
                      </div>
                    );
                  }

                  if ((anime as any)?.isUnavailable || anime.status === "unavailable" || (currentSeasonInfo as any)?.isUnavailable) {
                    return (
                      <div className="p-10 text-center rounded-2xl border border-zinc-700/50 bg-zinc-900/40 backdrop-blur-md my-4">
                        <div className="text-4xl mb-3">🔒</div>
                        <h3 className="text-lg font-black text-zinc-300 mb-1">Currently Unavailable</h3>
                        <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">This title is currently unavailable for streaming on this site. Please check back later.</p>
                      </div>
                    );
                  }

                  if (dedupedCurrentEps.length === 0) {
                    const isNotYet = anime.status === "NOT_YET_RELEASED" || anime.status === "NOT_YET_AIRED" || anime.status === "Not Yet Aired";
                    return (
                      <div className="p-10 text-center rounded-2xl border border-emerald-500/25 bg-emerald-950/20 backdrop-blur-md my-4">
                        <div className="text-4xl mb-3">📅</div>
                        <h3 className="text-lg font-black text-emerald-300 mb-1">{isNotYet ? "Not Yet Released" : "No Episodes Available"}</h3>
                        <p className="text-xs text-zinc-300/80 max-w-md mx-auto leading-relaxed">
                          {isNotYet ? `This anime season (${anime.seasonYear || "Upcoming"}) has not started broadcasting yet.` : "No episodes are currently available for this season."}
                        </p>
                      </div>
                    );
                  }

                  const qTrim = episodeSearchQuery.trim().toLowerCase();
                  const isSearching = Boolean(qTrim);
                  const isDescending = episodeSortOrder === "desc";
                  const filteredByQuery = isSearching
                    ? episodeItems.filter(
                        (it) =>
                          String(it.number) === qTrim.replace(/^ep?\.?\s*/i, "") ||
                          (it.title || "").toLowerCase().includes(qTrim) ||
                          (it.description || "").toLowerCase().includes(qTrim)
                      )
                    : episodeItems;
                  const activeEpisodeItems = isDescending
                    ? [...filteredByQuery].sort((a, b) => b.number - a.number)
                    : filteredByQuery;

                  const infoTotalEps = (currentSeasonInfo as any)?.totalEpisodes;
                  const effectiveTotalEps = isSearching
                    ? activeEpisodeItems.length
                    : Math.max(
                        seasonTotalEpisodes || 0,
                        infoTotalEps && infoTotalEps !== 1500 ? infoTotalEps : 0,
                        episodeItems.length
                      );

                  if (episodeView === "numbers") {
                    let numberItems = activeEpisodeItems;
                    if (isSearching && numberItems.length === 0 && rangeLoading) {
                      return (
                        <div className="flex items-center justify-center py-10 text-xs font-bold text-white/50">
                          Loading episode...
                        </div>
                      );
                    }
                    if (!isSearching && effectiveTotalEps > activeEpisodeItems.length) {
                      const byNum = new Map(activeEpisodeItems.map((it) => [it.number, it]));
                      const nextUnreleasedNum = anime?.nextAiringEpisode?.episode || null;
                      const built = Array.from({ length: effectiveTotalEps }, (_, idx) => {
                        const n = idx + 1;
                        const existing = byNum.get(n);
                        if (existing) return existing;
                        const isReleased = nextUnreleasedNum ? n < nextUnreleasedNum : true;
                        return {
                          key: `${currentSeasonId}-${n}-lazy`,
                          number: n,
                          title: `Episode ${n}`,
                          isReleased,
                          isWatched: isEpisodeMarkedWatched(n),
                          isPlaying: hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber) && playingEpisode === n,
                          onClick: () => handleWatchEpisode({
                            episodeId: `${currentSeasonId}-${n}`,
                            episodeNum: n,
                            title: `Episode ${n}`,
                            seasonId: String(currentSeasonId),
                            isReleased,
                          }),
                        };
                      });
                      numberItems = isDescending ? built.reverse() : built;
                    }
                    return <div key={`numbers-${currentSeasonId}`}><EpisodeNumbersView items={numberItems} /></div>;
                  }

                  if (episodeView === "grid") {
                    const gridSize = effectiveTotalEps > 500 ? 50 : 25;
                    const totalPages = Math.ceil(effectiveTotalEps / gridSize);
                    const activePage = Math.min(Math.max(1, episodePage), Math.max(1, totalPages));
                    let sliced: EpisodeItem[];
                    if (!isSearching && effectiveTotalEps > activeEpisodeItems.length) {
                      if (isDescending) {
                        const highEp = Math.max(1, effectiveTotalEps - (activePage - 1) * gridSize);
                        const lowEp = Math.max(1, highEp - gridSize + 1);
                        sliced = activeEpisodeItems.filter((it) => it.number >= lowEp && it.number <= highEp);
                      } else {
                        const startEp = (activePage - 1) * gridSize + 1;
                        const endEp = Math.min(activePage * gridSize, effectiveTotalEps);
                        sliced = activeEpisodeItems.filter((it) => it.number >= startEp && it.number <= endEp);
                      }
                    } else {
                      sliced = activeEpisodeItems.slice((activePage - 1) * gridSize, activePage * gridSize);
                    }
                    const onPageChange = (p: number) => { setEpisodePage(p); document.getElementById("anime-episodes-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); };
                    return (
                      <div key={`grid-${currentSeasonId}-${activePage}-${episodeSortOrder}`}>
                        {totalPages > 1 && <div className="mb-6"><EpisodePagination currentPage={activePage} totalPages={totalPages} totalItems={effectiveTotalEps} itemsPerPage={gridSize} onPageChange={onPageChange} /></div>}
                        {sliced.length === 0 && rangeLoading ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
                            {Array.from({ length: Math.min(gridSize, 12) }).map((_, idx) => (
                              <div key={idx} className="space-y-2">
                                <div className="aspect-video w-full rounded-xl bg-white/[0.04] animate-pulse" />
                                <div className="h-3.5 w-3/4 rounded bg-white/[0.04] animate-pulse" />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <EpisodeGridView items={sliced} layout="comfortable" />
                        )}
                        {totalPages > 1 && <div className="mt-8"><EpisodePagination currentPage={activePage} totalPages={totalPages} totalItems={effectiveTotalEps} itemsPerPage={gridSize} onPageChange={onPageChange} /></div>}
                      </div>
                    );
                  }

                  const CHUNK = effectiveTotalEps > 300 ? 25 : effectiveTotalEps > 100 ? 20 : 10;
                  const totalChunks = Math.ceil(effectiveTotalEps / CHUNK);
                  const activeChunk = Math.min(Math.max(0, listChunkIndex), Math.max(0, totalChunks - 1));
                  let slicedChunk: EpisodeItem[];
                  if (!isSearching && effectiveTotalEps > activeEpisodeItems.length) {
                    if (isDescending) {
                      const highEp = Math.max(1, effectiveTotalEps - activeChunk * CHUNK);
                      const lowEp = Math.max(1, highEp - CHUNK + 1);
                      slicedChunk = activeEpisodeItems.filter((it) => it.number >= lowEp && it.number <= highEp);
                    } else {
                      const chunkStartEp = activeChunk * CHUNK + 1;
                      const chunkEndEp = Math.min((activeChunk + 1) * CHUNK, effectiveTotalEps);
                      slicedChunk = activeEpisodeItems.filter((it) => it.number >= chunkStartEp && it.number <= chunkEndEp);
                    }
                  } else {
                    slicedChunk = activeEpisodeItems.slice(activeChunk * CHUNK, activeChunk * CHUNK + CHUNK);
                  }
                  const onChunkChange = (c: number) => { setListChunkIndex(c); document.getElementById("anime-episodes-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); };

                  return (
                    <div key={`list-${currentSeasonId}-${activeChunk}-${episodeSortOrder}`}>
                      {effectiveTotalEps > CHUNK && <div className="flex justify-end mt-2 mb-6"><EpisodeChunkBar totalEpisodes={effectiveTotalEps} chunkSize={CHUNK} activeChunkIndex={activeChunk} onChunkChange={onChunkChange} activeEpisodeNumber={hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber) ? playingEpisode : selectedEp?.episodeNum} /></div>}
                      {slicedChunk.length === 0 && rangeLoading ? (
                        <div className="space-y-3">
                          {Array.from({ length: Math.min(CHUNK, 10) }).map((_, idx) => (
                            <div key={idx} className="h-24 w-full rounded-xl bg-white/[0.04] animate-pulse" />
                          ))}
                        </div>
                      ) : (
                        <EpisodeListView items={slicedChunk} />
                      )}
                      {effectiveTotalEps > CHUNK && <div className="flex justify-end mt-8 pt-4 border-t border-white/[0.06]"><EpisodeChunkBar totalEpisodes={effectiveTotalEps} chunkSize={CHUNK} activeChunkIndex={activeChunk} onChunkChange={onChunkChange} activeEpisodeNumber={hasActiveProgress && Number(playingSeason) === Number(currentSeasonNumber) ? playingEpisode : selectedEp?.episodeNum} /></div>}
                    </div>
                  );
                })()}
              </section>

              {/* Recommendations */}
              {recommendations.length > 0 && (
                <>
                  <div className="mt-16 mb-6 px-5 md:px-0">
                    <h2 className="text-lg md:text-2xl font-black text-white tracking-tight flex items-center gap-3">
                      <div
                        className="w-1.5 h-6 rounded-full"
                        style={{
                          backgroundImage: `linear-gradient(to bottom, ${coverPalette.accent2}, ${coverPalette.accent})`,
                        }}
                      />
                      You May Like
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8 4xl:grid-cols-10 gap-x-4 gap-y-6 px-5 md:px-0 pt-3 -mt-3">
                    {recommendations.slice(0, 20).map((item: any, i: number) => {
                      const cls = i < 4 ? "block" : i < 6 ? "hidden sm:block" : i < 8 ? "hidden md:block" : i < 10 ? "hidden lg:block" : i < 12 ? "hidden xl:block" : i < 14 ? "hidden 2xl:block" : i < 16 ? "hidden 3xl:block" : "hidden 4xl:block";
                      return <div key={item.id} className={cls}><AnimeCard item={item} index={i} /></div>;
                    })}
                  </div>
                </>
              )}

              {recsLoading && !recommendations.length && (
                <>
                  <div className="mt-16 mb-6 px-5 md:px-0">
                    <h2 className="text-lg md:text-2xl font-black text-white tracking-tight flex items-center gap-3">
                      <div
                        className="w-1.5 h-6 rounded-full"
                        style={{
                          backgroundImage: `linear-gradient(to bottom, ${coverPalette.accent2}, ${coverPalette.accent})`,
                        }}
                      />
                      You May Like
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8 4xl:grid-cols-10 gap-x-4 gap-y-6 px-5 md:px-0 pt-3 -mt-3">
                    {Array.from({ length: 20 }).map((_, i) => {
                      const cls = i < 4 ? "block" : i < 6 ? "hidden sm:block" : i < 8 ? "hidden md:block" : i < 10 ? "hidden lg:block" : i < 12 ? "hidden xl:block" : i < 14 ? "hidden 2xl:block" : i < 16 ? "hidden 3xl:block" : "hidden 4xl:block";
                      return <div key={i} className={cn("aspect-[2/3] w-full shrink-0 rounded-2xl shimmer", cls)} style={{ animationDelay: `${i * 80}ms` }} />;
                    })}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </main>
      </AnimeContentErrorBoundary>

      {trailerOpen && anime?.trailerId && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-3 backdrop-blur-md sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`${displayTitle} trailer`}
          onClick={() => setTrailerOpen(false)}
        >
          <div
            className="relative aspect-video w-full max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setTrailerOpen(false)}
              className="absolute right-3 top-3 z-10 rounded-full border border-white/20 bg-black/80 p-2 text-white transition-colors hover:bg-red-600"
              aria-label="Close trailer"
            >
              <X className="h-5 w-5" />
            </button>
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${anime.trailerId}?autoplay=1&mute=0&controls=1&rel=0&playsinline=1`}
              className="h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              title={`${displayTitle} Trailer`}
            />
          </div>
        </div>
      )}
    </div>
  );
}
