import { EMBEDMASTER_PLAYER_ID } from "./streaming-fetch";

export interface AnimeEmbedUrlParams {
  provider: string;
  animeId: string;
  malId?: string | null;
  rootAnimeId?: string | null;
  rootMalId?: string | null;
  episode: number;
  episodeOffset?: number | null;
  tmdbId?: number | null;
  tmdbSeason?: number | null;
  tmdbEpisode?: number | null;
  isMovie?: boolean;
}

export interface ResolvedAnimeEmbedUrls {
  primaryUrl: string;
  alternateUrls: string[];
}

function cleanNumeric(id: string | null | undefined): string | null {
  if (!id) return null;
  const digits = id.replace(/\D/g, "");
  return digits || null;
}

function dedupe(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of urls) {
    if (u && !seen.has(u)) {
      seen.add(u);
      out.push(u);
    }
  }
  return out;
}

/**
 * Shared provider URL + mirror list builder for both WatchAnimeClient (CinemaPlayer)
 * and AnimePlayer (inline details player).
 */
export function buildAnimeEmbedUrls({
  provider,
  animeId,
  malId,
  rootAnimeId,
  rootMalId,
  episode,
  episodeOffset,
  tmdbId,
  tmdbSeason,
  tmdbEpisode,
  isMovie,
}: AnimeEmbedUrlParams): ResolvedAnimeEmbedUrls {
  const curAni = cleanNumeric(animeId);
  const curMal = cleanNumeric(malId);
  const mainAni = cleanNumeric(rootAnimeId) || curAni;
  const isSequel = Boolean(curAni && mainAni && curAni !== mainAni);
  const aniId = curAni || mainAni;
  const malClean = cleanNumeric(rootMalId) || curMal;
  const hasOwnMal = Boolean(curMal && curMal !== malClean);
  const effectiveMal = hasOwnMal ? (isSequel ? curMal : malClean) : (curMal || malClean);

  let primaryId = aniId || effectiveMal || "";
  if (!primaryId && typeof window !== "undefined") {
    const match = window.location.pathname.match(/\/anime\/(\d+)/);
    if (match?.[1]) primaryId = match[1];
  }

  const effectiveTmdbSeason = tmdbSeason || 1;
  const effectiveTmdbEpisode =
    tmdbEpisode != null ? tmdbEpisode : (episode || 1) + (episodeOffset || 0);

  let candidates: string[] = [];

  switch (provider) {
    case "animeplay":
    case "megaplay": {
      if (!primaryId && !effectiveMal) break;
      const base = effectiveMal
        ? `https://megaplay.buzz/stream/mal/${effectiveMal}/${episode}/sub`
        : `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub`;
      const altAni =
        effectiveMal && primaryId
          ? `https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub`
          : "";
      candidates = [base, `${base}?s=tcdn`, `${base}?s=bcdn`, altAni];
      break;
    }

    case "vidnest": {
      if (!primaryId) break;
      candidates = [
        `https://vidnest.fun/anime/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
        `https://vidnest.fun/animepahe/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
      ];
      break;
    }

    case "animepahe": {
      if (!primaryId) break;
      candidates = [
        `https://vidnest.fun/animepahe/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
        `https://vidnest.fun/anime/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
      ];
      break;
    }

    case "embedmaster": {
      if (tmdbId) {
        candidates = [
          isMovie
            ? `https://embedmaster.link/${EMBEDMASTER_PLAYER_ID}/movie/${tmdbId}`
            : `https://embedmaster.link/${EMBEDMASTER_PLAYER_ID}/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`,
        ];
      } else if (primaryId) {
        candidates = [
          `https://vidnest.fun/animepahe/${primaryId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
        ];
      }
      break;
    }

    case "vidsrc": {
      if (tmdbId) {
        candidates = [
          isMovie
            ? `https://vidsrc.sh/embed/movie/${tmdbId}`
            : `https://vidsrc.sh/embed/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`,
          isMovie
            ? `https://vidsrc.sh/embed/movie?tmdb=${tmdbId}`
            : `https://vidsrc.sh/embed/tv?tmdb=${tmdbId}&season=${effectiveTmdbSeason}&episode=${effectiveTmdbEpisode}`,
          isMovie
            ? `https://vidlink.pro/movie/${tmdbId}`
            : `https://vidlink.pro/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`,
        ];
      } else if (effectiveMal) {
        candidates = [`https://megaplay.buzz/stream/mal/${effectiveMal}/${episode}/sub`];
      } else if (primaryId) {
        candidates = [`https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub`];
      }
      break;
    }

    case "bingr": {
      if (aniId) {
        candidates = [`https://bingr.st/watch/anime/${aniId}/${episode}`];
      } else if (effectiveMal) {
        candidates = [`https://bingr.st/watch/anime/mal-${effectiveMal}/${episode}`];
      } else if (tmdbId) {
        candidates = [
          isMovie
            ? `https://bingr.st/watch/movie/${tmdbId}`
            : `https://bingr.st/watch/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`,
        ];
      } else if (primaryId) {
        candidates = [`https://bingr.st/watch/anime/${primaryId}/${episode}`];
      }
      break;
    }

    case "animesub": {
      const targetId = effectiveMal || primaryId;
      if (!targetId) break;
      candidates = [
        `https://megaplay.buzz/stream/mal/${targetId}/${episode}/sub`,
        `https://vidnest.fun/anime/${primaryId || targetId}/${episode}/sub?nextepisode=hide&prevepisode=hide`,
      ];
      break;
    }

    case "vidcore": {
      if (tmdbId) {
        candidates = [
          isMovie
            ? `https://vidcore.org/embed/movie/${tmdbId}`
            : `https://vidcore.org/embed/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`,
        ];
      } else if (effectiveMal) {
        candidates = [`https://megaplay.buzz/stream/mal/${effectiveMal}/${episode}/sub`];
      } else if (primaryId) {
        candidates = [`https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub`];
      }
      break;
    }

    case "videasy": {
      if (tmdbId) {
        candidates = [
          isMovie
            ? `https://embedmaster.link/${EMBEDMASTER_PLAYER_ID}/movie/${tmdbId}`
            : `https://embedmaster.link/${EMBEDMASTER_PLAYER_ID}/tv/${tmdbId}/${effectiveTmdbSeason}/${effectiveTmdbEpisode}`,
        ];
      } else if (effectiveMal) {
        candidates = [`https://megaplay.buzz/stream/mal/${effectiveMal}/${episode}/sub`];
      } else if (primaryId) {
        candidates = [`https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub`];
      }
      break;
    }

    default: {
      if (effectiveMal) {
        candidates = [`https://megaplay.buzz/stream/mal/${effectiveMal}/${episode}/sub`];
      } else if (primaryId) {
        candidates = [`https://megaplay.buzz/stream/ani/${primaryId}/${episode}/sub`];
      }
      break;
    }
  }

  const list = dedupe(candidates);
  return {
    primaryUrl: list[0] || "",
    alternateUrls: list.slice(1),
  };
}
