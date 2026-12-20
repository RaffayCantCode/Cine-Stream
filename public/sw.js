// CineStream Service Worker
// Strategy: Fast Network-first with timeout for HTML, Cache-first for static + images
// CACHE_VERSION is updated to bust previous worker cache.
const CACHE_VERSION = 'v39-public-api-cache';
const CACHE_NAME = `cinestream-${CACHE_VERSION}`;
const IMAGE_CACHE = `cinestream-images-${CACHE_VERSION}`;
const STATIC_CACHE = `cinestream-static-${CACHE_VERSION}`;
const API_CACHE = `cinestream-api-${CACHE_VERSION}`;
const MAX_IMAGE_CACHE_ENTRIES = 250;
const MAX_API_CACHE_ENTRIES = 150;

let apiWritesSinceTrim = 0;
async function trimApiCache(cache) {
  apiWritesSinceTrim++;
  if (apiWritesSinceTrim < 20) return;
  apiWritesSinceTrim = 0;
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_API_CACHE_ENTRIES) {
      const excess = keys.length - MAX_API_CACHE_ENTRIES;
      await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
    }
  } catch {}
}

function getPublicApiTtlMs(url) {
  const p = url.pathname;
  // Never cache private, auth, admin, user-specific, or explicitly cache-busted calls
  if (
    url.searchParams.has('t') ||
    p.startsWith('/api/auth') ||
    p.startsWith('/api/admin') ||
    p.startsWith('/api/watch-history') ||
    p.startsWith('/api/watchlist') ||
    p.startsWith('/api/user') ||
    p.startsWith('/api/preferences') ||
    p.startsWith('/api/contact') ||
    p.startsWith('/api/manga/history') ||
    p.startsWith('/api/anime/redirect') ||
    p.startsWith('/api/stream/resolve') ||
    p.startsWith('/api/stream/health') ||
    p.startsWith('/api/subtitles')
  ) {
    return 0;
  }
  if (p.startsWith('/api/tmdb/genres/') || p.startsWith('/api/tmdb/logo')) {
    return 24 * 60 * 60 * 1000; // 24 hours
  }
  if (p.startsWith('/api/tmdb/') || p.startsWith('/api/anime/') || p.startsWith('/api/manga/')) {
    return 30 * 60 * 1000; // 30 minutes
  }
  if (p === '/api/stream/sources') {
    return 10 * 60 * 1000; // 10 minutes
  }
  if (
    p === '/api/home-sections' ||
    p === '/api/spotlight' ||
    p === '/api/themes' ||
    p === '/api/announcements'
  ) {
    return 15 * 60 * 1000; // 15 minutes
  }
  return 0;
}

let imageWritesSinceTrim = 0;
async function trimImageCache(cache) {
  imageWritesSinceTrim++;
  if (imageWritesSinceTrim < 25) return;
  imageWritesSinceTrim = 0;
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_IMAGE_CACHE_ENTRIES) {
      const excess = keys.length - MAX_IMAGE_CACHE_ENTRIES;
      await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
    }
  } catch {}
}

const STATIC_ASSETS = [
  '/manifest.json',
  '/favicon.svg',
  '/favicon.svg?v=22',
  '/logo-icon.svg',
  '/logo-icon.svg?v=22',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png'
];

// Install — pre-cache static shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// Activate — clean ALL old caches (anything not matching current CACHE_VERSION)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => ![CACHE_NAME, IMAGE_CACHE, STATIC_CACHE, API_CACHE].includes(k))
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Never intercept auth, API writes, watch pages, or external embeds
  if (
    request.method !== 'GET' ||
    url.pathname.startsWith('/api/auth') ||
    url.pathname.startsWith('/api/watch-history') ||
    url.pathname.startsWith('/watch')
  ) {
    return;
  }

  // Cache-first for explicit media image CDNs only; NEVER intercept any other cross-origin requests (embeds, video streams, etc.)
  if (url.origin !== self.location.origin) {
    const isImageDomain =
      url.hostname === 'image.tmdb.org' ||
      url.hostname === 's4.anilist.co' ||
      url.hostname === 'media.kitsu.app' ||
      url.hostname === 'artworks.thetvdb.com' ||
      url.hostname.includes('myanimelist.net');

    if (!isImageDomain) {
      return;
    }

    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone()).then(() => trimImageCache(cache)).catch(() => {});
        }
        return response;
      })
    );
    return;
  }

  // Network-first for HTML page navigations — NEVER fallback to '/' home page on sub-routes!
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
            return response;
          }
          // If server returns Cloudflare 1102 / 503 / 500 / 502 / 504, check if we have a cached shell
          if (response && response.status >= 500 && response.status <= 504) {
            const cache = await caches.open(STATIC_CACHE);
            const matched = await cache.match(request);
            if (matched) return matched;
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(STATIC_CACHE);
          const matched = await cache.match(request);
          if (matched) return matched;
          return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
        })
    );
    return;
  }

  // Cache-first for Next.js static assets (_next/static)
  if (url.pathname.startsWith('/_next/static')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      })
    );
    return;
  }

  // Cache-first for shell static assets (SVGs, favicon, manifest, icons)
  const isStaticShell =
    url.pathname === '/logo-icon.svg' ||
    url.pathname === '/favicon.svg' ||
    url.pathname === '/manifest.json' ||
    url.pathname.startsWith('/icon-') ||
    url.pathname.startsWith('/apple-') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.ico') ||
    url.pathname.endsWith('.woff2');

  if (isStaticShell) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = (await cache.match(request)) || (await cache.match(url.pathname));
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // Cache-first for same-origin /api/image-proxy so proxied manga pages & covers
  // never re-hit the Cloudflare Worker on the same device.
  if (url.pathname === '/api/image-proxy') {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone()).then(() => trimImageCache(cache)).catch(() => {});
        }
        return response;
      })
    );
    return;
  }

  // TTL-bounded cache for read-only public GET API routes to dramatically cut
  // Cloudflare Worker requests while keeping user/admin data strictly live.
  if (url.pathname.startsWith('/api/')) {
    const ttlMs = getPublicApiTtlMs(url);
    if (ttlMs <= 0) {
      event.respondWith(fetch(request));
      return;
    }

    event.respondWith(
      caches.open(API_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          const cachedAt = Number(cached.headers.get('x-sw-cached-at') || 0);
          if (cachedAt > 0 && Date.now() - cachedAt < ttlMs) {
            return cached;
          }
        }
        try {
          const response = await fetch(request);
          const cc = (response?.headers?.get('cache-control') || '').toLowerCase();
          const isCacheable = response && response.ok && !cc.includes('no-store') && !cc.includes('private');
          if (isCacheable) {
            const headers = new Headers(response.headers);
            headers.set('x-sw-cached-at', String(Date.now()));
            const body = await response.clone().arrayBuffer();
            const stamped = new Response(body, {
              status: response.status,
              statusText: response.statusText,
              headers,
            });
            cache.put(request, stamped).then(() => trimApiCache(cache)).catch(() => {});
          }
          return response;
        } catch (err) {
          if (cached) return cached;
          throw err;
        }
      })
    );
    return;
  }

  // Network-first for all other same-origin requests with safe cache fallback
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(request);
      return cached || new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
    })
  );
});

