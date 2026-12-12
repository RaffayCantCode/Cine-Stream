"use client";
export const runtime = 'edge';

import { useState, useRef, useEffect, Suspense, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { MediaCard } from "@/components/MediaCard";
import { PersonCard } from "@/components/PersonCard";
import { AnimeCard, AnimeItem } from "@/components/AnimeCard";
import { useDebounce } from "@/hooks/useDebounce";
import { Search as SearchIcon, Sparkles, HelpCircle, Loader2, X, Flame, Film, Tv } from "lucide-react";
import { Input } from "@/components/ui/Input";
import { fetchJson, filterReleasedSafeContent, filterExcludeAnime } from "@/lib/utils";
import { motion } from "framer-motion";
import { useContentMode } from "@/context/ContentModeContext";
import { generateSearchCandidates } from "@/lib/fuzzy-search";

interface MediaItem {
  id: number;
  title?: string;
  name?: string;
  poster_path?: string;
  media_type: "movie" | "tv" | "person";
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  adult?: boolean;
  profile_path?: string;
  known_for_department?: string;
  original_language?: string;
  genre_ids?: number[];
}

function transformClientAniListMedia(media: any): AnimeItem {
  let status = media.status || null;
  if (media.nextAiringEpisode && (status === "NOT_YET_RELEASED" || status === "NOT_YET_AIRED")) {
    status = "RELEASING";
  }
  return {
    id: String(media.id),
    idMal: media.idMal ? String(media.idMal) : null,
    name: media.title?.english || media.title?.romaji || media.title?.native || "Unknown",
    jname: media.title?.native || null,
    poster: media.coverImage?.extraLarge || media.coverImage?.large || "",
    coverColor: media.coverImage?.color || null,
    type: media.type || "TV",
    episodes: {
      sub:
        media.episodes ||
        (media.nextAiringEpisode?.episode && media.nextAiringEpisode.episode > 1
          ? media.nextAiringEpisode.episode - 1
          : null),
      dub: null,
    },
    rating: media.averageScore ? String((media.averageScore / 10).toFixed(1)) : null,
    description: media.description?.replace(/<[^>]*>/g, "") || "",
    genres: media.genres || [],
    status,
    season: media.season || null,
    seasonYear: media.seasonYear || null,
    format: media.format || null,
  };
}

async function directClientAniListSearch(queryTerm: string): Promise<AnimeItem[]> {
  try {
    const query = `query ($q: String) {
      Page(page: 1, perPage: 40) {
        media(type: ANIME, isAdult: false, search: $q) {
          id idMal isAdult title { romaji english native } coverImage { large extraLarge color }
          episodes genres averageScore description status type format season seasonYear nextAiringEpisode { episode }
        }
      }
    }`;
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ query, variables: { q: queryTerm } }),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = await res.json();
      const list = data?.data?.Page?.media || [];
      return list.map(transformClientAniListMedia).filter(Boolean);
    }
  } catch {}
  return [];
}


async function directClientKitsuSearch(queryTerm: string): Promise<AnimeItem[]> {
  try {
    const res = await fetch(`https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(queryTerm)}&page[limit]=25&include=categories`, {
      headers: { "Accept": "application/vnd.api+json" },
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = await res.json();
      const list = data?.data || [];
      const categoriesMap = new Map<string, string>();
      for (const inc of data.included || []) {
        if (inc.type === "categories" && inc.attributes?.title) {
          categoriesMap.set(inc.id, inc.attributes.title);
        }
      }
      return list.map((k: any) => {
        const attr = k.attributes || {};
        const catIds = k.relationships?.categories?.data?.map((c: any) => c.id) || [];
        const genres = catIds.map((cid: string) => categoriesMap.get(cid)).filter(Boolean);
        const subtype = (attr.subtype || "TV").toUpperCase();
        const titleEnglish = attr.titles?.en || null;
        const titleRomaji = attr.canonicalTitle || attr.titles?.en_jp || "Anime";
        let rating: string | null = null;
        if (attr.averageRating) {
          const r = parseFloat(attr.averageRating);
          if (!isNaN(r)) rating = (r / 10).toFixed(1);
        }
        return {
          id: `kitsu-${k.id}`,
          name: titleEnglish || titleRomaji,
          jname: attr.titles?.ja_jp || null,
          poster: attr.posterImage?.large || attr.posterImage?.original || "",
          bannerImage: attr.coverImage?.large || null,
          type: subtype,
          episodes: { sub: attr.episodeCount || null, dub: null },
          rating,
          description: attr.synopsis || attr.description || "",
          genres,
          status: attr.status === "current" ? "RELEASING" : (attr.status === "upcoming" ? "NOT_YET_RELEASED" : "FINISHED"),
          season: null,
          seasonYear: attr.startDate ? new Date(attr.startDate).getFullYear() : null,
          format: subtype,
          duration: attr.episodeLength || null,
        } as AnimeItem;
      });
    }
  } catch {}
  return [];
}

const globalSearchCache = new Map<string, { tmdb: MediaItem[]; anime: AnimeItem[]; corrected: string | null; suggestions: string[] }>();

function SearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") || "";
  const initialMode = searchParams.get("mode") || "";

  const [query, setQuery] = useState(initialQuery);
  const debouncedQuery = useDebounce(query, 280);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchCacheRef = useRef(globalSearchCache);
  
  const [results, setResults] = useState<MediaItem[]>([]);
  const [animeResults, setAnimeResults] = useState<AnimeItem[]>([]);
  const [correctedQuery, setCorrectedQuery] = useState<string | null>(null);
  
  // Related / Similar title word suggestions (clickable pills, zero media cards, zero gibberish)
  const [relatedSuggestions, setRelatedSuggestions] = useState<string[]>([]);
  
  const [isSearchingMedia, setIsSearchingMedia] = useState(false);
  const [isSearchingAnime, setIsSearchingAnime] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trendingItems, setTrendingItems] = useState<MediaItem[]>([]);
  const [trendingFilter, setTrendingFilter] = useState<"all" | "movie" | "tv">("all");
  const { mode, setMode } = useContentMode();

  useEffect(() => {
    let cancelled = false;
    fetchJson<{ results: MediaItem[] }>("/api/tmdb/trending")
      .then((data) => {
        if (cancelled || !Array.isArray(data?.results)) return;
        const cleaned = filterExcludeAnime(
          filterReleasedSafeContent(
            data.results.filter((r) => (r.media_type === "movie" || r.media_type === "tv") && r.poster_path)
          ) as MediaItem[]
        ) as MediaItem[];
        setTrendingItems(cleaned.slice(0, 15));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const isSearching = isSearchingMedia || isSearchingAnime;

  useEffect(() => {
    if (initialMode && ["all", "movies", "tv", "anime", "people"].includes(initialMode)) {
      setMode(initialMode as any);
    }
  }, []);

  const activeTab = mode;

  // Sync URL search params without triggering Next.js server network roundtrips
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (mode !== "all") params.set("mode", mode);

      const searchString = params.toString() ? `?${params.toString()}` : '';
      const newUrl = `/search${searchString}`;
      if (window.location.pathname + window.location.search !== newUrl) {
        window.history.replaceState(null, '', newUrl);
      }
    }
  }, [query, mode]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Main search effect: Real-time progressive streaming from parallel providers
  useEffect(() => {
    let cancelled = false;

    const executeSearch = async () => {
      const qLower = debouncedQuery.trim().toLowerCase();
      if (qLower.length < 2) {
        setResults([]);
        setAnimeResults([]);
        setRelatedSuggestions([]);
        setCorrectedQuery(null);
        setError(null);
        setIsSearchingMedia(false);
        setIsSearchingAnime(false);
        return;
      }

      // Check client memory cache for 0ms instant display
      if (searchCacheRef.current.has(qLower)) {
        const cached = searchCacheRef.current.get(qLower)!;
        setResults(cached.tmdb);
        setAnimeResults(cached.anime);
        setCorrectedQuery(cached.corrected);
        setRelatedSuggestions(cached.suggestions);
        setIsSearchingMedia(false);
        setIsSearchingAnime(false);
        setError(null);
        return;
      }

      setIsSearchingMedia(true);
      setIsSearchingAnime(true);
      setError(null);

      let currentTmdb: MediaItem[] = [];
      let currentAnime: AnimeItem[] = [];
      let mediaDone = false;
      let animeDone = false;

      const checkAutoCorrectAndFinish = async () => {
        if (cancelled) return;
        if (mediaDone && animeDone) {
          // If 0 results found from all sources, run typo auto-correct fallback
          if (currentTmdb.length === 0 && currentAnime.length === 0) {
            const candidates = generateSearchCandidates(debouncedQuery);
            if (candidates.length > 0) {
              const candidateResults = await Promise.allSettled(
                candidates.slice(0, 3).map(async (cand) => {
                  const [ct, ca] = await Promise.allSettled([
                    fetchJson<{ results: MediaItem[] }>(`/api/tmdb/search?query=${encodeURIComponent(cand)}`),
                    directClientAniListSearch(cand),
                  ]);
                  let cTmdb: MediaItem[] = [];
                  let cAnime: AnimeItem[] = [];
                  if (ct.status === "fulfilled" && ct.value?.results) {
                    cTmdb = filterExcludeAnime(
                      filterReleasedSafeContent(
                        ct.value.results.filter((r) => r.media_type === "movie" || r.media_type === "tv" || r.media_type === "person"),
                        true
                      ) as MediaItem[]
                    ) as MediaItem[];
                  }
                  if (ca.status === "fulfilled" && Array.isArray(ca.value)) {
                    cAnime = ca.value;
                  }
                  if (cTmdb.length > 0 || cAnime.length > 0) {
                    return { tmdb: cTmdb, anime: cAnime, title: cand.charAt(0).toUpperCase() + cand.slice(1) };
                  }
                  return null;
                })
              );

              if (!cancelled) {
                for (const r of candidateResults) {
                  if (r.status === "fulfilled" && r.value) {
                    currentTmdb = r.value.tmdb;
                    currentAnime = r.value.anime;
                    setResults(currentTmdb);
                    setAnimeResults(currentAnime);
                    setCorrectedQuery(r.value.title);
                    break;
                  }
                }
              }
            }
          }

          // Cache completed results
          if (!cancelled) {
            searchCacheRef.current.set(qLower, {
              tmdb: currentTmdb,
              anime: currentAnime,
              corrected: null,
              suggestions: [],
            });

            // Deferred background fetch for related suggestions
            fetchRelatedSuggestions(currentTmdb, currentAnime, null, debouncedQuery).then(suggestions => {
              if (!cancelled) {
                setRelatedSuggestions(suggestions);
                const existing = searchCacheRef.current.get(qLower);
                if (existing) {
                  existing.suggestions = suggestions;
                }
              }
            });
          }
        }
      };

      // ── Pipeline A: TMDB Search (Movies, TV Shows & People) ──────────────────
      const searchMedia = async () => {
        try {
          const res = await fetchJson<{ results: MediaItem[] }>(
            `/api/tmdb/search?query=${encodeURIComponent(debouncedQuery)}`,
            { cacheTtlMs: 0 }
          );
          if (cancelled) return;
          if (res?.results) {
            currentTmdb = filterExcludeAnime(
              filterReleasedSafeContent(
                res.results.filter((r) => r.media_type === "movie" || r.media_type === "tv" || r.media_type === "person"),
                true
              ) as MediaItem[]
            ) as MediaItem[];
            setResults(currentTmdb);
          }
        } catch {
          // Keep empty if failed
        } finally {
          if (!cancelled) {
            setIsSearchingMedia(false);
            mediaDone = true;
            checkAutoCorrectAndFinish();
          }
        }
      };

      // ── Pipeline B: Anime Search (Fast AniList Direct GraphQL Priority) ──────
      const searchAnime = async () => {
        try {
          // Priority 1: Fast direct AniList GraphQL (~200ms)
          let animeList = await directClientAniListSearch(debouncedQuery);

          // Priority 2: If AniList direct returned empty, try cleaned punctuation
          if (animeList.length === 0) {
            const cleaned = debouncedQuery.replace(/[-_:'"]/g, " ").replace(/\s+/g, " ").trim();
            if (cleaned && cleaned !== debouncedQuery) {
              animeList = await directClientAniListSearch(cleaned);
            }
          }

          // Priority 3: Server anime API route fallback
          if (animeList.length === 0) {
            try {
              const res = await fetchJson<{ success: boolean; data?: any }>(
                `/api/anime/search?q=${encodeURIComponent(debouncedQuery)}&v=anime-v19-fast`,
                { cacheTtlMs: 0 }
              );
              const list = Array.isArray(res?.data) ? res.data : res?.data?.animes;
              if (res?.success && Array.isArray(list) && list.length > 0) {
                animeList = list;
              }
            } catch {}
          }

          // Priority 4: Direct Kitsu search fallback
          if (animeList.length === 0) {
            animeList = await directClientKitsuSearch(debouncedQuery);
          }

          if (cancelled) return;
          currentAnime = animeList;
          setAnimeResults(animeList);
        } catch {
          // Keep empty if failed
        } finally {
          if (!cancelled) {
            setIsSearchingAnime(false);
            animeDone = true;
            checkAutoCorrectAndFinish();
          }
        }
      };

      // Launch both pipelines concurrently in true real time!
      searchMedia();
      searchAnime();
    };

    executeSearch();

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  // ── Phase 2: Background fetch for related suggestions (non-blocking) ──────────
  async function fetchRelatedSuggestions(
    mainTmdb: MediaItem[],
    mainAnime: AnimeItem[],
    correctedTitle: string | null,
    originalQuery: string
  ): Promise<string[]> {
    const suggestionsSet = new Set<string>();
    const qLower = originalQuery.toLowerCase().trim();
    const corrLower = correctedTitle ? correctedTitle.toLowerCase().trim() : "";

    const topMediaItem = mainTmdb.find((r) => (r.media_type === "movie" || r.media_type === "tv") && r.poster_path);
    const topAnimeItem = mainAnime.find((a: any) => a.poster || a.image);

    const promises: Promise<any>[] = [];

    if (topMediaItem) {
      promises.push(
        fetchJson<{ results: MediaItem[] }>(
          `/api/tmdb/recommendations?mediaId=${topMediaItem.id}&mediaType=${topMediaItem.media_type}`
        ).catch(() => ({ results: [] }))
      );
    }

    if (topAnimeItem) {
      promises.push(
        fetchJson<{ data?: { recommendations: AnimeItem[] } }>(
          `/api/anime/recommendations/${topAnimeItem.id}`
        ).catch(() => ({ data: { recommendations: [] } }))
      );
    }

    if (promises.length === 0) return [];

    const results = await Promise.allSettled(promises);

    const extractName = (item: any) => item?.title || item?.name || item?.original_title || item?.original_name;

    results.forEach((res) => {
      if (res.status !== "fulfilled" || !res.value) return;
      const val = res.value;

      if (val.results && Array.isArray(val.results)) {
        val.results.forEach((item: any) => {
          if (item && item.media_type !== "person") {
            const name = extractName(item);
            if (name && name.toLowerCase() !== qLower && name.toLowerCase() !== corrLower) {
              suggestionsSet.add(name);
            }
          }
        });
      } else if (val.data?.recommendations && Array.isArray(val.data.recommendations)) {
        val.data.recommendations.forEach((item: any) => {
          const name = extractName(item);
          if (name && name.toLowerCase() !== qLower && name.toLowerCase() !== corrLower) {
            suggestionsSet.add(name);
          }
        });
      }
    });

    return Array.from(suggestionsSet)
      .filter((term) => term.trim().length >= 2)
      .slice(0, 8);
  }

  // Purely in-memory tab filtering (instantaneous, 0 latency, 0 aborts)
  const filteredResults = useMemo(() => {
    if (activeTab === "movies") return results.filter((r) => r.media_type === "movie");
    if (activeTab === "tv") return results.filter((r) => r.media_type === "tv");
    if (activeTab === "people") return results.filter((r) => r.media_type === "person");
    if (activeTab === "anime") return [];
    return results;
  }, [results, activeTab]);



  const showAnime = activeTab === "all" || activeTab === "anime";
  const showMedia = activeTab !== "anime";

  const totalMainCount = (showMedia ? filteredResults.length : 0) + (showAnime ? animeResults.length : 0);
  const hasMainResults = totalMainCount > 0;
  const hasRelatedSuggestions = relatedSuggestions.length > 0;

  return (
    <div className="min-h-screen bg-background text-foreground pb-20">
      <Sidebar />

      <main className="w-full pt-8 md:pt-24 lg:pt-28">
        <div className="px-5 md:px-10 lg:px-12 3xl:px-16 w-full max-w-[1460px] 3xl:max-w-none mx-auto">
          
          {/* Search Bar Input */}
          <div className="relative max-w-3xl mx-auto mb-8">
            <div className="absolute inset-y-0 left-0 pl-5 flex items-center pointer-events-none">
              <SearchIcon className="h-6 w-6 text-white/30" />
            </div>
            <Input
              ref={inputRef}
              type="text"
              className="w-full h-16 pl-14 pr-24 premium-glass text-xl rounded-2xl focus-visible:ring-[#7288AE] focus-visible:ring-offset-0 text-white placeholder:text-white/30 shadow-xl"
              placeholder="Search movies, TV shows, anime, actors & directors..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {/* Live Search Indicator & Quick Clear Button */}
            <div className="absolute inset-y-0 right-0 pr-4 flex items-center gap-2">
              {isSearching && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#4B5694]/25 border border-[#7288AE]/30 text-[#9EB2D1] text-xs font-semibold animate-pulse shadow-sm">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9EB2D1]" />
                  <span className="hidden sm:inline">Searching...</span>
                </div>
              )}
              {query && (
                <button
                  type="button"
                  onClick={() => { setQuery(""); inputRef.current?.focus(); }}
                  className="p-1.5 rounded-full hover:bg-white/10 text-white/40 hover:text-white transition-colors"
                  aria-label="Clear search"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>

          {/* Filter Tabs & Live Status Bar */}
          {debouncedQuery.length >= 2 && (
            <div className="flex items-center gap-2 mb-8 max-w-3xl mx-auto flex-wrap">
              {(["all", "movies", "tv", "anime", "people"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setMode(tab as any)}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all duration-200 capitalize touch-manipulation ${
                    activeTab === tab
                      ? tab === "anime"
                        ? "bg-[#4B5694] text-white shadow-lg shadow-black/30"
                        : "bg-primary text-primary-foreground shadow-lg shadow-black/30"
                      : "bg-white/[0.05] text-white/50 hover:bg-white/[0.09] hover:text-white"
                  }`}
                >
                  {tab === "all" && "All"}
                  {tab === "movies" && "Movies"}
                  {tab === "tv" && "TV Shows"}
                  {tab === "anime" && "Anime (JP Dub)"}
                  {tab === "people" && "People"}
                </button>
              ))}
              {isSearching && hasMainResults && (
                <div className="ml-auto flex items-center gap-1.5 text-xs text-[#9EB2D1] font-medium animate-pulse">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading more results...</span>
                </div>
              )}
              {!isSearching && totalMainCount > 0 && (
                <span className="ml-auto text-xs text-white/30 font-medium">
                  {totalMainCount} result{totalMainCount !== 1 ? "s" : ""}
                </span>
              )}
            </div>
          )}

          {/* Initial Pre-Search State: Trending Today Showcase Grid (Cinejoy-style) */}
          {debouncedQuery.length < 2 ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-7 pt-2"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center text-rose-400 shadow-sm">
                    <Flame className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                      Trending Today
                    </h2>
                    <p className="text-xs text-white/45">
                      Most popular movies &amp; series everyone is watching right now
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 p-1 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                  {(
                    [
                      { id: "all", label: "All Trending" },
                      { id: "movie", label: "Movies", icon: Film },
                      { id: "tv", label: "TV Series", icon: Tv },
                    ] as const
                  ).map((t) => {
                    const Icon = (t as any).icon;
                    const active = trendingFilter === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTrendingFilter(t.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                          active
                            ? "bg-white text-black shadow-sm"
                            : "text-white/60 hover:text-white"
                        }`}
                      >
                        {Icon && <Icon className="w-3.5 h-3.5" />}
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {trendingItems.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 3xl:grid-cols-7 gap-4 sm:gap-5 md:gap-6">
                  {trendingItems
                    .filter((item) =>
                      trendingFilter === "all" ? true : item.media_type === trendingFilter
                    )
                    .slice(0, 15)
                    .map((item, i) => (
                      <div key={`trending-${item.media_type}-${item.id}`} className="w-full h-full flex justify-center">
                        <MediaCard item={item} index={i} priority={i < 5} showMediaBadge={true} />
                      </div>
                    ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5 md:gap-6">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <div key={i} className="aspect-[2/3] w-full rounded-2xl bg-muted/40 skeleton-pulse" />
                  ))}
                </div>
              )}
            </motion.div>
          ) : error ? (
            <div className="premium-glass max-w-lg mx-auto p-8 rounded-2xl text-center">
              <h3 className="text-lg font-bold text-white mb-2">Search unavailable</h3>
              <p className="text-sm text-white/50">{error}</p>
            </div>
          ) : isSearching && !hasMainResults ? (
            /* Loading Skeletons when 0 results have arrived yet */
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-5 3xl:grid-cols-7 4xl:grid-cols-9 ultrawide:grid-cols-12 gap-4 sm:gap-5 md:gap-6">
              {Array.from({ length: 15 }).map((_, i) => (
                <div key={i} className="aspect-[2/3] w-full rounded-2xl bg-muted/40 skeleton-pulse" />
              ))}
            </div>
          ) : (
            <div className="space-y-12">
              
              {/* Typo Auto-Correct Notification Banner */}
              {correctedQuery && (
                <div className="p-4 rounded-2xl bg-[#4B5694]/15 border border-[#7288AE]/30 flex items-center justify-between backdrop-blur-md mb-6">
                  <p className="text-xs sm:text-sm text-white/80 font-medium">
                    Showing results for <span className="font-bold text-white text-sm sm:text-base underline underline-offset-4 decoration-[#7288AE]">{correctedQuery}</span> (searched for &quot;{debouncedQuery}&quot;)
                  </p>
                </div>
              )}

              {/* Main Search Results — rendered progressively as each source streams in! */}
              {hasMainResults && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-5 3xl:grid-cols-7 4xl:grid-cols-9 ultrawide:grid-cols-12 gap-4 sm:gap-5 md:gap-6 pt-3 -mt-3">
                    {showMedia && filteredResults.map((item, i) => (
                      <div key={`main-media-${item.id}`} className="w-full h-full flex justify-center">
                        {item.media_type === "person" ? (
                          <PersonCard item={item} />
                        ) : (
                          <MediaCard item={item} index={i} showMediaBadge={true} />
                        )}
                      </div>
                    ))}
                    {showAnime && animeResults.map((item, i) => (
                      <div key={`main-anime-${item.id}`} className="w-full h-full flex justify-center">
                        <AnimeCard item={item} index={filteredResults.length + i} />
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* Related & Similar Titles (Clickable Word/Title Pills, Zero Media Cards) */}
              {hasRelatedSuggestions && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-12 pt-8 border-t border-white/10 space-y-5"
                >
                  {/* Section Header */}
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-[#4B5694]/20 border border-[#7288AE]/30 text-[#9EB2D1]">
                      <Sparkles className="w-5 h-5 text-[#9EB2D1]" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-white tracking-tight">
                        {!hasMainResults ? "No exact match found — Did you mean?" : "Related & Similar Titles"}
                      </h3>
                      <p className="text-xs text-white/50 mt-0.5">
                        Click any title to search for related media
                      </p>
                    </div>
                  </div>

                  {/* Suggestion Pills / Tag Buttons */}
                  <div className="flex items-center gap-2.5 flex-wrap">
                    {relatedSuggestions.map((term) => (
                      <button
                        key={term}
                        onClick={() => setQuery(term)}
                        className="px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-[#7288AE]/30 border border-white/10 hover:border-[#7288AE]/50 text-xs sm:text-sm font-bold text-white/90 hover:text-white transition-all transform active:scale-95 flex items-center gap-2 group shadow-sm backdrop-blur-md touch-manipulation"
                      >
                        <SearchIcon className="w-3.5 h-3.5 text-[#9EB2D1] group-hover:text-white transition-colors" />
                        <span>{term}</span>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* No results at all */}
              {!hasMainResults && !hasRelatedSuggestions && (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <div className="max-w-md premium-glass p-8 rounded-2xl">
                    <HelpCircle className="w-12 h-12 text-[#9EB2D1] mx-auto mb-4 opacity-50" />
                    <h3 className="text-xl font-bold text-white mb-2">No results found</h3>
                    <p className="text-sm text-white/40 mb-4">
                      We couldn&apos;t find anything matching &quot;{debouncedQuery}&quot;.
                    </p>
                    <p className="text-xs text-white/30">
                      Try checking the spelling, using fewer keywords, or searching by actor name.
                    </p>
                  </div>
                </div>
              )}

            </div>
          )}

        </div>
      </main>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background text-foreground pb-20">
        <Sidebar />
        <main className="w-full pt-8 md:pt-24 lg:pt-28 flex justify-center items-center h-[50vh]">
          <div className="w-10 h-10 border-3 border-white/10 border-t-[#7288AE] rounded-full animate-spin" />
        </main>
      </div>
    }>
      <SearchContent />
    </Suspense>
  );
}
