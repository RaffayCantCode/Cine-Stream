import type { Metadata, Viewport } from "next";
import { Outfit, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { PageTransitionOverlay } from "@/components/PageTransitionOverlay";
import { NavigationLoader } from "@/components/NavigationLoader";
import { BackToTopButton } from "@/components/BackToTopButton";

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#020817",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://cine-stream.site"),
  title: {
    template: "%s",
    default: "CineStream",
  },
  icons: {
    icon: [
      { url: "/favicon.svg?v=23", type: "image/svg+xml" },
      { url: "/icon-192.png?v=23", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png?v=23", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png?v=23", sizes: "180x180", type: "image/png" },
      { url: "/apple-icon.png?v=23", sizes: "180x180", type: "image/png" },
    ],
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "CineStream",
  },
  openGraph: {
    title: "CineStream - Movies, TV & Anime",
    description: "Stream premium curated Movies, TV Shows, and Anime.",
    url: "https://cine-stream.site",
    siteName: "CineStream",
    images: [
      {
        url: "/icon.png?v=23",
        width: 512,
        height: 512,
        alt: "CineStream Logo",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "CineStream - Movies, TV & Anime",
    description: "Stream premium curated Movies, TV Shows, and Anime.",
    images: ["/icon.png?v=23"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        {/* Preconnect to TMDB image CDN and AniList */}
        <link rel="preconnect" href="https://image.tmdb.org" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://image.tmdb.org" />
        <link rel="preconnect" href="https://s4.anilist.co" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://s4.anilist.co" />
        <link rel="preconnect" href="https://graphql.anilist.co" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://graphql.anilist.co" />
        <link rel="preconnect" href="https://api.ani.zip" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://api.ani.zip" />

        {/* Pre-warm DNS for primary streaming embed hosts */}
        <link rel="dns-prefetch" href="https://www.vidy.st" />
        <link rel="dns-prefetch" href="https://vidora.ac" />
        <link rel="dns-prefetch" href="https://player.cinezo.live" />
        <link rel="dns-prefetch" href="https://vidarium.st" />
        <link rel="dns-prefetch" href="https://vidbolt.xyz" />
        <link rel="dns-prefetch" href="https://embedmaster.link" />
        <link rel="dns-prefetch" href="https://embdmstrplayer.com" />
        <link rel="dns-prefetch" href="https://megaplay.buzz" />
        <link rel="dns-prefetch" href="https://novuscloud.buzz" />
        <link rel="dns-prefetch" href="https://player.yenime.net" />
        <link rel="dns-prefetch" href="https://anisrc.ru" />
        <link rel="dns-prefetch" href="https://justplay.boo" />
        {/* Local development must not be controlled by the production SW.
            Dev chunks keep stable URLs, so a cache-first worker would serve
            stale code after every rebuild. */}
        {process.env.NODE_ENV !== "production" && (
          <script dangerouslySetInnerHTML={{ __html: `
            (function() {
              try {
                var h = window.location.hostname;
                if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]') {
                  if ('serviceWorker' in navigator) {
                    navigator.serviceWorker.getRegistrations().then(function(regs) {
                      regs.forEach(function(r) { r.unregister(); });
                    });
                  }
                  if (typeof caches !== 'undefined') {
                    caches.keys().then(function(keys) {
                      keys.forEach(function(k) {
                        if (k.indexOf('cinestream-') === 0) caches.delete(k);
                      });
                    });
                  }
                }
              } catch(e) {}
            })();
          `}} />
        )}

        {/* Deployment Cache Invalidation */}
        <script dangerouslySetInnerHTML={{ __html: `
          (function() {
            /* If accessed from a Cloudflare Pages preview/dev URL, migrate instantly to production domain */
            try {
              var host = window.location.hostname;
              if (host && host.indexOf('pages.dev') !== -1) {
                if ('serviceWorker' in navigator) {
                  navigator.serviceWorker.getRegistrations().then(function(regs) {
                    regs.forEach(function(r) { r.unregister(); });
                  });
                }
                window.location.replace('https://cine-stream.site' + window.location.pathname + window.location.search);
                return;
              }
            } catch(e) {}
          })();
          (function() {
            /* Restore saved theme & navigation layout before first paint to avoid a flash */
            try {
              var THEMES = ['global','glass','oled','cinema','wisteria','solaris'];
              var t = window.localStorage.getItem('cinestream.theme');
              if (THEMES.indexOf(t) !== -1 && t !== 'global') {
                document.documentElement.classList.add('theme-' + t);
              }
              var rawSettings = window.localStorage.getItem('cinestream_site_settings_v1');
              if (
                rawSettings &&
                (rawSettings.indexOf('"navigationStyle":"sidebar"') !== -1 ||
                  (rawSettings.indexOf('"navigationStyle"') === -1 && rawSettings.indexOf('"designMode":"legacy"') !== -1))
              ) {
                document.documentElement.classList.add('nav-sidebar');
              }
            } catch(e) {}
          })();
          (function() {
            var BUILD_VER = 'v39-public-api-cache';
            try {
              if (typeof localStorage !== 'undefined') {
                var ver = localStorage.getItem('sv_build_ver');
                if (ver !== BUILD_VER) {
                  localStorage.setItem('sv_build_ver', BUILD_VER);
                  if (typeof caches !== 'undefined') {
                    caches.keys().then(function(keys) {
                      keys.forEach(function(k) {
                        if (k.indexOf('v39') === -1) {
                          caches.delete(k);
                        }
                      });
                    });
                  }
                }
              }
            } catch(e) {}
          })();
        `}} />

        {/* Web App Manifest for PWA & Address Bar Install Icon */}
        <link rel="manifest" href="/manifest.json" />

        {/* Explicit Apple Touch Icons for iPhone Home Screen Bookmark & PWA */}
        <link rel="icon" type="image/svg+xml" href="/favicon.svg?v=23" />
        <link rel="shortcut icon" href="/favicon.svg?v=23" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=23" />
        <link rel="apple-touch-icon-precomposed" sizes="180x180" href="/apple-touch-icon-precomposed.png?v=23" />
        <link rel="apple-touch-icon" href="/apple-icon.png?v=23" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="CineStream" />
      </head>
      <body className={`${outfit.variable} ${plusJakartaSans.variable} font-sans antialiased bg-background text-foreground`}>
        {/* Global Background Glow (pure CSS radial-gradient — zero blur compositing cost) */}
        <div
          className="fixed inset-0 pointer-events-none overflow-hidden z-[-1]"
          style={{
            background:
              "radial-gradient(ellipse 45% 45% at 15% 5%, hsl(var(--primary) / 0.045), transparent 70%), radial-gradient(ellipse 45% 45% at 85% 95%, hsl(var(--secondary) / 0.045), transparent 70%)",
          }}
        />
        <Providers>
          {children}
          <BackToTopButton />
          <PageTransitionOverlay />
          <NavigationLoader />
        </Providers>
      </body>
    </html>
  );
}
