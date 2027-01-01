# Contributing to CineStream

Thank you for your interest in contributing to **CineStream**! Whether you're fixing a bug, improving accessibility, refining UI themes, or proposing a new feature, your help is appreciated.

## Getting Started

1. **Fork** the repository on GitHub.
2. **Clone** your fork locally:
   ```bash
   git clone https://github.com/<your-username>/Cine-Stream.git
   cd Cine-Stream
   ```
3. **Install dependencies** and configure `.env.local` from `.env.example`:
   ```bash
   npm install
   cp .env.example .env.local
   ```
4. **Create a feature branch** from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```

## Development Guidelines

- **TypeScript & Linting**: Ensure your changes pass `npm run lint` and `npm run build` with no TypeScript or ESLint errors.
- **Keep PRs Focused**: Submit one logical change per pull request so reviews stay fast and clear.
- **Database Changes**: If you update `src/lib/db/schema.ts`, generate the corresponding Drizzle migration with `npm run db:generate` and include it in your PR.
- **Cloudflare Edge Compatibility**: Keep API routes and server utilities compatible with Cloudflare Pages (`nodejs_compat` runtime).
- **Never Commit Secrets**: Do not commit `.env`, `.env.local`, `.dev.vars`, or API keys.

## Submitting a Pull Request

1. Commit your changes with clear, descriptive commit messages.
2. Push your branch to your fork and open a Pull Request against `main`.
3. Fill out the PR template describing what changed, why, and how you tested it (include screenshots for UI changes).

## Reporting Issues

- Use the **Bug Report** or **Feature Request** issue templates when opening a new issue.
- For security vulnerabilities, please follow [SECURITY.md](./SECURITY.md) instead of opening a public issue.

## License

By contributing to CineStream, you agree that your contributions will be licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see [LICENSE](./LICENSE).
