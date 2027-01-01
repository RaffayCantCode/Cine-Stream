<div align="center">

<a href="https://cine-stream.site">
  <img src="./public/logo-icon.svg" alt="CineStream Logo" width="88" height="88" />
</a>

# CineStream

**An open-source media discovery, catalog, and third-party aggregator interface for Movies, TV Shows, Anime, and Manga.**

Designed as a sleek, customizable frontend UI for public metadata APIs and external aggregators — **no media is hosted or stored by CineStream**. Built with Next.js 15, React 19, Drizzle ORM, and Cloudflare Pages.

<p>
  <a href="https://cine-stream.site">
    <img src="https://img.shields.io/badge/Live_Site-cine--stream.site-0F172A?style=for-the-badge&logo=cloudflarepages&logoColor=F38020" alt="Live Site" />
  </a>
  <a href="https://github.com/RaffayCantCode/Cine-Stream/blob/main/LICENSE">
    <img src="https://img.shields.io/badge/License-AGPL--3.0-blue?style=for-the-badge" alt="License: AGPL-3.0" />
  </a>
  <a href="https://github.com/RaffayCantCode/Cine-Stream/stargazers">
    <img src="https://img.shields.io/github/stars/RaffayCantCode/Cine-Stream?style=for-the-badge&color=F59E0B" alt="GitHub Stars" />
  </a>
  <a href="https://github.com/RaffayCantCode/Cine-Stream/issues">
    <img src="https://img.shields.io/github/issues/RaffayCantCode/Cine-Stream?style=for-the-badge&color=6366F1" alt="GitHub Issues" />
  </a>
  <a href="https://github.com/RaffayCantCode/Cine-Stream/commits/main">
    <img src="https://img.shields.io/github/last-commit/RaffayCantCode/Cine-Stream?style=for-the-badge&color=10B981" alt="Last Commit" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 15" />
  <img src="https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Drizzle_ORM-0.38-C5F74F?style=flat-square&logo=drizzle&logoColor=black" alt="Drizzle ORM" />
  <img src="https://img.shields.io/badge/Cloudflare_D1-Edge_SQL-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare D1" />
  <img src="https://img.shields.io/badge/PWA-Installable-5A0FC8?style=flat-square&logo=pwa&logoColor=white" alt="Installable PWA" />
</p>

<p>
  <a href="#-features">Features</a> •
  <a href="#-showcase">Showcase</a> •
  <a href="#-themes">Themes</a> •
  <a href="#-tech-stack">Tech Stack</a> •
  <a href="#-getting-started">Getting Started</a> •
  <a href="#-deployment">Deployment</a> •
  <a href="#-contributing">Contributing</a>
</p>

</div>

---

## ✨ Overview

**CineStream** is an open-source web interface and media discovery client that brings movie, TV, anime, and manga catalogs together into one fast, edge-deployed UI. It focuses purely on design, discovery, metadata browsing, adaptive theming, and personal progress tracking while allowing users to interface with independent third-party aggregators. **CineStream does not host, upload, store, or control any media content** and has no affiliation with any external aggregator or provider.

<div align="center">
  <img src="https://github.com/user-attachments/assets/b623ac2b-f97b-4af0-ac95-c3489e041355" alt="CineStream Homepage" width="100%" />
</div>

---

## 🚀 Features

### 🎬 Unified Entertainment & Reading Hub
- **Movies & TV Shows** — Browse trending, popular, top-rated, and franchise collections powered by TMDB with full season & episode selectors and person filmographies.
- **Anime Streaming** — Dedicated anime catalog enriched with AniList, Kitsu, and AniZip metadata, supporting Japanese audio with English subtitles (sub/dub) and episode availability tracking.
- **Manga, Manhwa & Manhua** — Extensive library with a responsive high-resolution chapter reader, chapter release history, and smooth page navigation.

### ⚡ Resilient Playback & Reader Experience
- **Multi-Source Failover** — Multiple movie, TV, and anime streaming engines with automatic source switching and DNS pre-warming for fast startup.
- **Subtitles & HLS Support** — Built-in HLS.js playback support and OpenSubtitles integration where available.
- **Continue Watching & Reading** — Automatic tracking of movie timestamps, TV/anime episodes, and exact manga chapters & page numbers with one-click cleanup.

### 👤 Accounts, Sync & Personalization
- **Flexible Authentication** — Powered by NextAuth.js v5 with email/password credentials (`bcrypt-ts`) and optional Google & GitHub OAuth.
- **Watchlist & History** — Persistent per-user watchlists, watch history, manga reading history, and synced preferences backed by Drizzle ORM.
- **Installable PWA** — Full `manifest.json` with standalone mode, Window Controls Overlay support, service worker caching, and quick app shortcuts for Movies, TV, Anime, and Manga.

### 🔍 Smart Discovery
- **Unified Fuzzy Search** — Instantly search across movies, TV shows, anime, manga, and people from one interface.
- **Curated Browse & Spotlight** — Filter by genre, provider, and category with prefetched catalog views.

---

## 🎨 Themes

CineStream ships with **6 handcrafted built-in themes** plus a **custom theme builder** synced to your account:

| Theme | Style | Description |
| :--- | :--- | :--- |
| **Global** | Dynamic Ambient | Adaptive atmosphere whose palette morphs dynamically with the active banner artwork. |
| **Glass** | Liquid Glass | Multi-spectral animated aurora with floating frosted crystal surfaces. |
| **OLED** | True Black & Red | Pure AMOLED `#000000` canvas with high-contrast crimson accents. |
| **Cinema** | Velvet & Gold | Grand theater burgundy noir paired with imperial gold highlights. |
| **Wisteria** | Electric Bloom | Midnight violet cosmos with radiant lilac and magenta tones. |
| **Solaris** | Solar Flare | Deep eclipse backdrop with warm amber and golden flare accents. |

---

## 📸 Showcase

<table>
  <tr>
    <td width="50%">
      <img src="https://github.com/user-attachments/assets/821e2cce-e435-420a-99a9-acc66e48734a" alt="Movie & TV Streaming" />
      <p align="center"><strong>Movie & TV Streaming</strong> — Multi-source playback & metadata</p>
    </td>
    <td width="50%">
      <img src="https://github.com/user-attachments/assets/c5d51ffe-e4a0-4c47-8d55-980945e7679b" alt="Anime Streaming" />
      <p align="center"><strong>Anime Hub</strong> — Dedicated engines, sub/dub & episode tracking</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="https://github.com/user-attachments/assets/572a2f8c-d34a-4036-bc5d-e647d726c0e5" alt="Manga & Manhwa Reader" />
      <p align="center"><strong>Manga & Manhwa Reader</strong> — Interactive chapter viewer & progress sync</p>
    </td>
    <td width="50%">
      <img src="https://github.com/user-attachments/assets/8ea9902b-b5a0-4872-92a8-08440d18c8e7" alt="Discovery & Details" />
      <p align="center"><strong>Rich Detail Views</strong> — Adaptive palettes, cast & recommendations</p>
    </td>
  </tr>
</table>

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | [Next.js 15](https://nextjs.org/) (App Router), [React 19](https://react.dev/), [TypeScript 5](https://www.typescriptlang.org/) |
| **Styling & UI** | [Tailwind CSS](https://tailwindcss.com/), [Radix UI](https://www.radix-ui.com/), [Framer Motion](https://www.framer.com/motion/), [Lucide Icons](https://lucide.dev/) |
| **State & Data Fetching** | [TanStack Query](https://tanstack.com/query), [SWR](https://swr.vercel.app/), [Zod](https://zod.dev/), [React Hook Form](https://react-hook-form.com/) |
| **Authentication** | [NextAuth.js v5](https://authjs.dev/) (`@auth/drizzle-adapter`, Credentials + Google/GitHub OAuth) |
| **Database & ORM** | [Drizzle ORM](https://orm.drizzle.team/), [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite) / Neon Postgres |
| **Media & Streaming** | [HLS.js](https://github.com/video-dev/hls.js), TMDB API, AniList GraphQL, Kitsu, AniZip, OpenSubtitles |
| **Deployment** | [Cloudflare Pages](https://pages.cloudflare.com/) (`@cloudflare/next-on-pages`) & [Wrangler](https://developers.cloudflare.com/workers/wrangler/) |

---

## 📁 Project Structure

```text
Cine-Stream/
├── .github/                  # Dependabot, issue & PR templates
├── drizzle/                  # Generated Drizzle SQL migrations
├── public/                   # Brand SVGs, PWA icons, manifest.json & service worker
├── scripts/                  # D1 SQL generation & helper scripts
├── src/
│   ├── app/                  # Next.js App Router pages & edge API routes
│   │   ├── api/              # Auth, TMDB, Anime, Manga, Stream, Subtitles, Themes, Watchlist, History
│   │   ├── anime/            # Anime catalog & detail/player views
│   │   ├── browse/           # Filtered movie & TV discovery
│   │   ├── manga/            # Manga/Manhwa catalog, details & chapter reader
│   │   ├── movie/            # Movie detail pages
│   │   ├── tv/               # TV show detail & episode pages
│   │   ├── watch/            # Unified video player route
│   │   ├── watchlist/        # User watchlist management
│   │   ├── search/           # Unified search interface
│   │   └── settings/         # Account, preferences & theme studio
│   ├── components/           # Reusable UI, players, manga reader, sidebar & dialogs
│   └── lib/                  # Auth, Drizzle schema/DB, themes, caching & media engines
├── drizzle.config.ts         # Drizzle Kit configuration
├── next.config.ts            # Next.js & Cloudflare build configuration
└── wrangler.toml             # Cloudflare Pages & D1 database bindings
```

---

## 🧑‍💻 Getting Started

### Prerequisites

- **Node.js** `18.18+` (or `20+` recommended)
- **npm** `9+`
- A free **[TMDB API Bearer Token](https://www.themoviedb.org/settings/api)**
- A database connection (**Cloudflare D1** or **PostgreSQL / Neon**)

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/RaffayCantCode/Cine-Stream.git
cd Cine-Stream

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.example .env.local
```

### Environment Variables

Edit `.env.local` with your values (see [`.env.example`](./.env.example)):

| Variable | Required | Description |
| :--- | :---: | :--- |
| `TMDB_API_KEY` | Yes | TMDB API Read Access Bearer Token |
| `NEXTAUTH_SECRET` | Yes | Session encryption secret (`openssl rand -base64 32`) |
| `NEXTAUTH_URL` | Yes | Canonical app URL (`http://localhost:3000` locally) |
| `DATABASE_URL` | Local / Postgres | Postgres connection string (or use Cloudflare D1 `DB` binding) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional | Google OAuth provider credentials |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Optional | GitHub OAuth provider credentials |
| `OPENSUBTITLES_API_KEY` | Optional | OpenSubtitles integration for external subtitles |
| `RESEND_API_KEY` / `CONTACT_EMAIL` | Optional | Enables the `/contact` form via Resend |

### Running Locally

```bash
# Apply Drizzle database migrations
npm run db:migrate

# Start the Next.js development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. On Windows, you can also launch the local setup using [`run-local.bat`](./run-local.bat).

### Useful Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the local Next.js development server |
| `npm run build` | Create a production Next.js build |
| `npm run lint` | Run ESLint across the project |
| `npm run db:generate` | Generate new Drizzle SQL migrations from `src/lib/db/schema.ts` |
| `npm run db:migrate` | Run pending Drizzle database migrations |
| `npm run db:studio` | Launch Drizzle Studio to inspect the database |
| `npm run pages:build` | Build for Cloudflare Pages via `@cloudflare/next-on-pages` |

---

## ☁️ Deployment

### Cloudflare Pages (Recommended)

CineStream is pre-configured for Cloudflare Pages with `nodejs_compat` and D1 bindings in [`wrangler.toml`](./wrangler.toml):

1. Create a Cloudflare D1 database and update `database_id` in `wrangler.toml` (or bind `DB` in the Cloudflare Pages dashboard).
2. Set the build command to `npm run pages:build` and output directory to `.vercel/output/static`.
3. Add the required environment variables in **Cloudflare Pages → Settings → Environment Variables**.
4. Apply the SQL migrations from `drizzle/` to your D1 database.

---

## 🙏 Credits & Data Sources

- **[TMDB](https://www.themoviedb.org/)** — Movie, TV show, and person metadata
- **[AniList](https://anilist.co/)**, **[Kitsu](https://kitsu.app/)**, & **[AniZip](https://api.ani.zip/)** — Anime metadata and episode mapping
- **[OpenSubtitles](https://www.opensubtitles.com/)** — Subtitle lookup support
- **Manga & Embed Providers** — Third-party media indexing and streaming sources

---

## 🤝 Contributing

Contributions, bug reports, and feature suggestions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) and our [Code of Conduct](./CODE_OF_CONDUCT.md) before opening a pull request.

## 🔒 Security

If you discover a security vulnerability, **do not open a public issue**. Please report it privately through [GitHub Security Advisories](https://github.com/RaffayCantCode/Cine-Stream/security/advisories/new) following [SECURITY.md](./SECURITY.md).

## ⚠️ Legal, Non-Hosting & Third-Party Aggregator Notice

CineStream is strictly an **open-source frontend UI and metadata discovery client**.
- **No Hosted Content:** This repository contains UI and application source code only. CineStream does **not** host, store, upload, cache, or distribute any video, audio, or manga files on its servers.
- **Independent Third-Party Aggregators:** Any external playback or reading sources are provided entirely by independent, unaffiliated third-party aggregators. The author of CineStream acts solely as the interface designer and has no ownership, control, or affiliation with those external services.
- **Public Metadata APIs:** Catalog information (titles, posters, synopses, cast, episodes) is retrieved from public APIs (TMDB, AniList, Kitsu, AniZip). All trademarks and media artwork belong to their respective owners.
- **Good-Faith Contact:** See [NOTICE](./NOTICE) for full warranty disclaimers, limitation of liability, non-affiliation statements, and good-faith DMCA / content removal contact instructions. Please support original creators, studios, and publishers through official licensed services.

## 📄 License

Copyright © 2026 Raffay (`RaffayCantCode`).

Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see [LICENSE](./LICENSE) and [NOTICE](./NOTICE) for full details. Anyone who modifies or hosts a modified version of CineStream over a network must disclose their complete source code under the same license and retain copyright attribution.

---

<div align="center">
  <sub>Built with ❤️ by <a href="https://github.com/RaffayCantCode">Raffay</a> • Live at <a href="https://cine-stream.site">cine-stream.site</a></sub>
</div>
