"use client";
export const runtime = 'edge';
import { useState, useEffect, use, useRef } from "react";
import Link from "next/link";
import { Sidebar } from "@/components/Sidebar";
import { CinematicHero } from "@/components/CinematicHero";
import { GridMediaCard } from "@/components/GridMediaCard";
import { Loader2, ArrowLeft } from "lucide-react";
import { fetchJson } from "@/lib/utils";
import { usePageContentReady } from "@/lib/pageLoad";

interface Collection {
  id: string | number;
  name: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  parts: any[];
  groups?: { name: string; parts: any[] }[];
}

export default function FranchisePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [collection, setCollection] = useState<Collection | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hydratedPosterIds = useRef<Set<string>>(new Set());
  const [postersLoading, setPostersLoading] = useState(true);
  const postersInFlightRef = useRef(0);
  usePageContentReady(!isLoading && !postersLoading);

  useEffect(() => {
    window.scrollTo(0, 0);
    hydratedPosterIds.current.clear();
    const load = async () => {
      try {
        const data = await fetchJson<Collection>(`/api/tmdb/collection/${id}?v=2`, { cacheTtlMs: 3600000 });
        setCollection(data);
      } catch (err) {
        setError("Failed to load franchise");
        setPostersLoading(false);
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [id]);

  useEffect(() => {
    if (!collection) return;

    const flatItems = [
      ...(collection.parts || []),
      ...(collection.groups || []).flatMap(group => group.parts || []),
    ];
    const missingPosterItems = flatItems.filter(item => {
      const key = `${item.media_type || "movie"}-${item.id}`;
      return item?.id && !item.poster_path && !hydratedPosterIds.current.has(key) && item.media_type !== "anime";
    });

    if (missingPosterItems.length === 0) {
      setPostersLoading(false);
      return;
    }

    postersInFlightRef.current += 1;
    setPostersLoading(true);

    let cancelled = false;

    const hydratePosters = async () => {
      const updates = new Map<string, any>();

      const searchFallback = async (item: any, mediaType: "movie" | "tv") => {
        const title = item.title || item.name;
        if (!title) return null;

        const search = await fetchJson<any>(
          `/api/tmdb/search?query=${encodeURIComponent(title)}&type=${mediaType}&page=1`,
          { skipCache: true }
        );
        const normalizedTitle = title.toLowerCase();
        const results = search.results || [];
        return (
          results.find((result: any) => (result.title || result.name || "").toLowerCase() === normalizedTitle && result.poster_path) ||
          results.find((result: any) => result.poster_path) ||
          null
        );
      };

      for (let i = 0; i < missingPosterItems.length; i += 6) {
        const batch = missingPosterItems.slice(i, i + 6);
        const results = await Promise.allSettled(
          batch.map(async (item) => {
            const rawMediaType = item.media_type || "movie";
            const key = `${rawMediaType}-${item.id}`;

            if (rawMediaType === "anime") {
              return {
                key,
                id: item.id,
                media_type: item.media_type,
                title: item.title || item.name,
                name: item.name || item.title,
                overview: item.overview || "",
                poster_path: item.poster_path || null,
                backdrop_path: item.backdrop_path || null,
                vote_average: item.vote_average ?? null,
                release_date: item.release_date || item.first_air_date || "",
                first_air_date: item.first_air_date || "",
              };
            }

            const mediaType = rawMediaType === "tv" ? "tv" : "movie";

            let detail: any = null;
            let fallback: any = null;

            try {
              detail = await fetchJson<any>(`/api/tmdb/${mediaType}/${item.id}`, {
                skipCache: true,
              });
            } catch {}

            if (!detail?.poster_path) {
              try {
                fallback = await searchFallback(item, mediaType);
              } catch {}
            }

            return {
              key,
              id: item.id,
              media_type: item.media_type,
              title: item.title || detail?.title || detail?.name || fallback?.title || fallback?.name,
              name: item.name || item.title || detail?.title || detail?.name || fallback?.title || fallback?.name,
              overview: item.overview || detail?.overview || fallback?.overview,
              poster_path: detail?.poster_path || fallback?.poster_path || item.poster_path || null,
              backdrop_path: item.backdrop_path || detail?.backdrop_path || fallback?.backdrop_path || null,
              vote_average: item.vote_average ?? detail?.vote_average ?? fallback?.vote_average,
              release_date: item.release_date || detail?.release_date || detail?.first_air_date || fallback?.release_date || fallback?.first_air_date,
              first_air_date: item.first_air_date || detail?.first_air_date || fallback?.first_air_date,
            };
          })
        );

        for (const result of results) {
          if (result.status === "fulfilled" && result.value.poster_path) {
            hydratedPosterIds.current.add(result.value.key);
            updates.set(result.value.key, result.value);
          }
        }

        if (cancelled || updates.size === 0) continue;

        setCollection(prev => {
          if (!prev) return prev;
          const applyUpdate = (item: any) => updates.get(`${item.media_type || "movie"}-${item.id}`) || item;
          return {
            ...prev,
            parts: (prev.parts || []).map(applyUpdate),
            groups: prev.groups?.map(group => ({
              ...group,
              parts: (group.parts || []).map(applyUpdate),
            })),
          };
        });
      }
    };

    hydratePosters()
      .catch(() => {})
      .finally(() => {
        postersInFlightRef.current -= 1;
        if (postersInFlightRef.current <= 0) {
          setPostersLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [collection]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <Sidebar />
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !collection) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <Sidebar />
        <p className="text-muted-foreground">{error || "Collection not found"}</p>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-background text-foreground font-sans overflow-hidden flex-col md:flex-row">
      <Sidebar />
      <main className="flex-1 h-[100dvh] overflow-y-auto w-full custom-scrollbar relative">
        {/* Cinematic Header */}
        <CinematicHero
          backdropPath={collection.backdrop_path}
          title={collection.name}
          theme="movie"
        >
          <div className="pb-6 sm:pb-12 px-4 sm:px-6 md:px-10 lg:px-12 xl:px-14 w-full flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-2xl">
              <Link 
                href="/browse/franchises"
                className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-1.5 sm:py-2 bg-black/60 hover:bg-white/20 backdrop-blur-xl text-white/90 hover:text-white rounded-full text-xs font-bold transition-all mb-4 sm:mb-6 border border-white/15 hover:border-white/30 shadow-lg w-fit"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Franchises
              </Link>
              <h1 className="text-2xl sm:text-4xl md:text-6xl font-black tracking-tight text-white mb-2 sm:mb-4 drop-shadow-md">
                {collection.name}
              </h1>
              {collection.overview && (
                <p className="text-white/80 max-w-2xl text-xs sm:text-sm md:text-base leading-relaxed font-medium line-clamp-3 sm:line-clamp-none">
                  {collection.overview}
                </p>
              )}
            </div>
          </div>
        </CinematicHero>

        <div className="w-full px-4 sm:px-6 md:px-10 lg:px-12 xl:px-14 pb-14 pt-8">
          {collection.groups && collection.groups.length > 0 ? (
            <div className="flex flex-col gap-12">
              {collection.groups.map((group, gIdx) => (
                <div key={gIdx}>
                  <div className="flex items-center gap-3 mb-6">
                    <div className="w-1.5 h-5 rounded-full bg-primary" />
                    <h2 className="text-xl font-extrabold tracking-tight text-foreground">{group.name}</h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8 4xl:grid-cols-10 gap-x-4 gap-y-6 sm:gap-x-5 sm:gap-y-8">
                    {group.parts.map((item, index) => (
                      <GridMediaCard key={item.id} item={item} index={index} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 mb-6">
                <div className="w-1.5 h-5 rounded-full bg-primary" />
                <h2 className="text-xl font-extrabold tracking-tight text-foreground">Chronological Order</h2>
              </div>
              
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8 4xl:grid-cols-10 gap-x-4 gap-y-6 sm:gap-x-5 sm:gap-y-8">
                {collection.parts.map((item, index) => (
                  <GridMediaCard key={item.id} item={item} index={index} />
                ))}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
