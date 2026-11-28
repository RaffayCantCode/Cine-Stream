import type { NextConfig } from "next";

// Force a redeploy for Cloudflare nodejs_compat flag
const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  devIndicators: false,
  deploymentId: process.env.NODE_ENV !== "production" ? "dev-v4" : undefined,
  images: {
    unoptimized: true,
    minimumCacheTTL: 86400 * 30,
    formats: ["image/webp", "image/avif"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "image.tmdb.org",
        pathname: "/t/p/**",
      },
      // Anime API image sources
      {
        protocol: "https",
        hostname: "*.vercel.app",
      },
      {
        protocol: "https",
        hostname: "*.animekai.to",
      },
      {
        protocol: "https",
        hostname: "*.gogoanime.*",
      },
      {
        protocol: "https",
        hostname: "*.hianime.*",
      },
      {
        protocol: "https",
        hostname: "*.aniwatch.*",
      },
      {
        protocol: "https",
        hostname: "dropfile.cc",
      },
      {
        protocol: "https",
        hostname: "api.anipub.xyz",
      },
      {
        protocol: "https",
        hostname: "api.tatakai.me",
      },
      {
        protocol: "https",
        hostname: "s4.anilist.co",
      },
      {
        protocol: "https",
        hostname: "cdn.myanimelist.net",
      },
      {
        protocol: "https",
        hostname: "artworks.thetvdb.com",
      },
      // Kitsu CDN (used when AniList/Jikan are down and Kitsu is the fallback)
      {
        protocol: "https",
        hostname: "media.kitsu.app",
      },
      {
        protocol: "https",
        hostname: "*.kitsu.app",
      },
    ],
  },
  // Vercel / Cloudflare specific optimizations
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  experimental: {
    scrollRestoration: true,
    optimizePackageImports: [
      "lucide-react",
      "framer-motion",
      "date-fns",
      "react-icons",
      "recharts",
      "clsx",
      "tailwind-merge",
    ],
  },
  productionBrowserSourceMaps: false,
  compiler: {
    removeConsole: process.env.NODE_ENV === "production" ? { exclude: ["error", "warn"] } : false,
  },
  // Security & Cache control headers
  async headers() {
    const isProd = process.env.NODE_ENV === "production";
    return [
      ...(!isProd
        ? [
            {
              source: "/",
              headers: [{ key: "Clear-Site-Data", value: '"cache"' }],
            },
            {
              source: "/calendar",
              headers: [{ key: "Clear-Site-Data", value: '"cache"' }],
            },
            {
              source: "/shorts",
              headers: [{ key: "Clear-Site-Data", value: '"cache"' }],
            },
          ]
        : []),
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          {
            key: "X-Permitted-Cross-Domain-Policies",
            value: "none",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
          {
            key: "X-DNS-Prefetch-Control",
            value: "on",
          },
        ],
      },
      {
        source: "/_next/static/:path*",
        headers: isProd
          ? [
              {
                key: "Cache-Control",
                value: "public, max-age=31536000, immutable",
              },
              {
                key: "CDN-Cache-Control",
                value: "public, max-age=31536000, immutable",
              },
              {
                key: "Cloudflare-CDN-Cache-Control",
                value: "public, max-age=31536000, immutable",
              },
            ]
          : [
              {
                key: "Cache-Control",
                value: "no-store, no-cache, must-revalidate",
              },
            ],
      },
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
        ],
      },
      {
        source: "/manifest.json",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
      {
        source: "/logo-icon.svg",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
          {
            key: "CDN-Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/favicon.svg",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
          {
            key: "CDN-Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/favicon.ico",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
          {
            key: "CDN-Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
};

export default nextConfig;