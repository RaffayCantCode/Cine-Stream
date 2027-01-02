interface StreamingAPIConfig {
  name: string;
  baseUrl: string;
  type: string;
  quality: "Best" | "Stable" | "Good" | "Ok" | "Backup";
  supportsNativeFullscreen?: boolean;
  healthCheckUrl?: string;
}

const STREAMING_APIS: StreamingAPIConfig[] = [
  {
    name: "Source 1",
    baseUrl: "https://www.vidy.st",
    type: "vidy",
    quality: "Best",
    supportsNativeFullscreen: true,
    healthCheckUrl: "https://www.vidy.st",
  },
  {
    name: "Source 2",
    baseUrl: "https://vidora.ac",
    type: "vidora",
    quality: "Best",
    supportsNativeFullscreen: true,
    healthCheckUrl: "https://vidora.ac",
  },
  {
    name: "Source 3",
    baseUrl: "https://player.cinezo.live",
    type: "cinezo",
    quality: "Good",
    supportsNativeFullscreen: true,
    healthCheckUrl: "https://player.cinezo.live",
  },
  {
    name: "Source 4",
    baseUrl: "https://vidarium.st",
    type: "vidarium",
    quality: "Good",
    supportsNativeFullscreen: true,
    healthCheckUrl: "https://vidarium.st",
  },
  {
    name: "Source 5",
    baseUrl: "https://vidbolt.xyz",
    type: "vidbolt",
    quality: "Good",
    supportsNativeFullscreen: true,
    healthCheckUrl: "https://vidbolt.xyz",
  },
  {
    name: "Source 6",
    baseUrl: "https://embedmaster.link",
    type: "embedmaster",
    quality: "Good",
    supportsNativeFullscreen: true,
    healthCheckUrl: "https://embedmaster.link",
  },
];

export const EMBEDMASTER_PLAYER_ID = "v29psuwudy778gxesg";

export interface CustomSubtitleOption {
  url: string;
  label: string;
}

function appendEmbedMasterSubtitles(embedUrl: string, subtitles?: CustomSubtitleOption[]): string {
  if (!subtitles || subtitles.length === 0) return embedUrl;
  const params = subtitles
    .filter((sub) => Boolean(sub?.url))
    .map(
      (sub) =>
        `sub_url[]=${encodeURIComponent(sub.url)}&sub_label[]=${encodeURIComponent(sub.label || "Custom Subtitle")}`
    )
    .join("&");
  if (!params) return embedUrl;
  return `${embedUrl}${embedUrl.includes("?") ? "&" : "?"}${params}`;
}

function appendVidoraSubtitles(embedUrl: string, subtitles?: CustomSubtitleOption[]): string {
  if (!subtitles || subtitles.length === 0) return embedUrl;
  const sub = subtitles.find((item) => Boolean(item?.url));
  if (!sub) return embedUrl;
  const sep = embedUrl.includes("?") ? "&" : "?";
  const label = encodeURIComponent(sub.label || "External Subtitle");
  return `${embedUrl}${sep}sub_url=${encodeURIComponent(sub.url)}&sub_label=${label}`;
}

function buildEmbedUrl(
  api: StreamingAPIConfig,
  type: "movie" | "tv",
  id: number | string,
  season?: number,
  episode?: number,
  progress?: number,
  subtitles?: CustomSubtitleOption[]
): string {
  switch (api.type) {
    case "vidy":
      if (type === "movie") return `${api.baseUrl}/movie/${id}`;
      return `${api.baseUrl}/tv/${id}/${season ?? 1}/${episode ?? 1}?nextEpisode=false&episodeSelector=false&autoplayNextEpisode=false`;

    case "vidora": {
      const baseEmbed =
        type === "movie"
          ? `${api.baseUrl}/movie/${id}`
          : `${api.baseUrl}/tv/${id}/${season ?? 1}/${episode ?? 1}?nextbutton=false&autonextepisode=false`;
      return appendVidoraSubtitles(baseEmbed, subtitles);
    }

    case "cinezo": {
      const params =
        "autoplay=true&poster=false&chromecast=false&servericon=true&setting=true&pip=true&font=Roboto&fontcolor=8B5CF6&fontsize=20&opacity=0.5&primarycolor=8B5CF6&secondarycolor=ffffff&iconcolor=ffffff";
      if (type === "movie") return `${api.baseUrl}/embed/movie/${id}?${params}`;
      return `${api.baseUrl}/embed/tv/${id}/${season ?? 1}/${episode ?? 1}?${params}`;
    }

    case "vidarium":
      if (type === "movie") return `${api.baseUrl}/embed/movie/${id}`;
      return `${api.baseUrl}/embed/tv/${id}/${season ?? 1}/${episode ?? 1}?autonext=0&episodes=0&hide=episodes`;

    case "vidgold":
      if (type === "movie") return `${api.baseUrl}/embed/movie/${id}`;
      return `${api.baseUrl}/embed/tv/${id}/${season ?? 1}/${episode ?? 1}`;

    case "embedmaster": {
      const baseEmbed =
        type === "movie"
          ? `${api.baseUrl}/${EMBEDMASTER_PLAYER_ID}/movie/${id}`
          : `${api.baseUrl}/${EMBEDMASTER_PLAYER_ID}/tv/${id}/${season ?? 1}/${episode ?? 1}`;
      return appendEmbedMasterSubtitles(baseEmbed, subtitles);
    }

    case "vidlove":
      if (type === "movie") return `${api.baseUrl}/embed/movie/${id}`;
      return `${api.baseUrl}/embed/tv/${id}/${season ?? 1}/${episode ?? 1}`;

    case "bingr":
      if (type === "movie") return `${api.baseUrl}/watch/movie/${id}`;
      return `${api.baseUrl}/watch/tv/${id}/${season ?? 1}/${episode ?? 1}`;

    case "vidbolt":
      // Official format: /movie/{tmdb} and /tv/{tmdb}/{s}/{e}. Hide the in-player Episodes + Next Episode buttons.
      if (type === "movie") return `${api.baseUrl}/movie/${id}`;
      return `${api.baseUrl}/tv/${id}/${season ?? 1}/${episode ?? 1}?nextEpisodeButton=false&episodesButton=false`;

    case "vidlink":
      if (type === "movie") return `${api.baseUrl}/movie/${id}`;
      return `${api.baseUrl}/tv/${id}/${season ?? 1}/${episode ?? 1}`;

    case "vidrift":
      if (type === "movie") return `${api.baseUrl}/movie/${id}`;
      return `${api.baseUrl}/tv/${id}/${season ?? 1}/${episode ?? 1}?nextButton=false&autoNext=false`;

    case "vidsrc":
      if (type === "movie") return `${api.baseUrl}/embed/movie/${id}`;
      return `${api.baseUrl}/embed/tv/${id}/${season ?? 1}/${episode ?? 1}`;

    case "autoembed":
      if (type === "movie") return `${api.baseUrl}/movie/tmdb/${id}?color=8B5CF6&lang=en`;
      return `${api.baseUrl}/tv/tmdb/${id}-${season ?? 1}-${episode ?? 1}?color=8B5CF6&lang=en`;

    case "videasy":
      if (type === "movie") return `${api.baseUrl}/movie/${id}?color=8B5CF6`;
      return `${api.baseUrl}/tv/${id}/${season ?? 1}/${episode ?? 1}?color=8B5CF6`;

    case "vidcore":
      if (type === "movie") return `${api.baseUrl}/embed/movie/${id}`;
      return `${api.baseUrl}/embed/tv/${id}/${season ?? 1}/${episode ?? 1}`;

    case "vidnest":
      if (type === "movie") return `${api.baseUrl}/movie/${id}`;
      return `${api.baseUrl}/tv/${id}/${season ?? 1}/${episode ?? 1}?nextepisode=hide&prevepisode=hide`;

    default:
      return "";
  }
}

export interface StreamingSource {
  url: string;
  name: string;
  type: string;
  quality: "Best" | "Stable" | "Good" | "Ok" | "Backup";
  tag?: string;
  supportsNativeFullscreen?: boolean;
}

// Default provider order for movies/TV (source of truth for the admin config).
export function getDefaultMovieOrder(): string[] {
  return STREAMING_APIS.map((api) => api.type);
}

export function getStreamingSources(
  type: "movie" | "tv",
  id: number | string,
  season?: number,
  episode?: number,
  progress?: number,
  subtitles?: CustomSubtitleOption[]
): StreamingSource[] {
  const defaultMovieTags: Record<string, string> = {
    vidy: "best",
    vidora: "best",
    cinezo: "good",
    vidarium: "good",
    vidbolt: "good",
    embedmaster: "good",
  };
  return STREAMING_APIS.map((api) => ({
    url: buildEmbedUrl(api, type, id, season, episode, progress, subtitles),
    name: api.name,
    type: api.type,
    quality: api.quality,
    tag: defaultMovieTags[api.type] || api.quality.toLowerCase(),
    supportsNativeFullscreen: api.supportsNativeFullscreen,
  }));
}

export function getFallbackEmbedUrl(type: "movie" | "tv", id: number | string, season?: number, episode?: number): string {
  return type === "movie"
    ? `https://www.vidy.st/movie/${id}`
    : `https://www.vidy.st/tv/${id}/${season ?? 1}/${episode ?? 1}?nextEpisode=false&episodeSelector=false&autoplayNextEpisode=false`;
}

export async function checkSourceHealth(): Promise<Record<string, { status: "online" | "offline"; latency?: number }>> {
  const results: Record<string, { status: "online" | "offline"; latency?: number }> = {};
  await Promise.allSettled(
    STREAMING_APIS.map(async (api) => {
      const start = Date.now();
      try {
        const res = await fetch(api.healthCheckUrl || api.baseUrl, {
          method: "HEAD",
          redirect: "follow",
          signal: AbortSignal.timeout(5000),
        });
        results[api.type] = {
          status: res.ok || res.status < 500 ? "online" : "offline",
          latency: Date.now() - start,
        };
      } catch {
        try {
          const fallbackRes = await fetch(api.healthCheckUrl || api.baseUrl, {
            method: "GET",
            redirect: "follow",
            signal: AbortSignal.timeout(5000),
          });
          results[api.type] = {
            status: fallbackRes.ok || fallbackRes.status < 500 ? "online" : "offline",
            latency: Date.now() - start,
          };
        } catch {
          results[api.type] = {
            status: "offline",
            latency: Date.now() - start,
          };
        }
      }
    })
  );
  return results;
}
