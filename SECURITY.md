# Security Policy

## Supported Versions

Only the latest commit on the `main` branch receives security updates.

| Version | Supported |
| ------- | --------- |
| `main` (latest) | :white_check_mark: |
| Older commits / tags | :x: |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, pull requests, or discussions.**

Use GitHub's **Private Vulnerability Reporting** feature:
1. Go to the **Security** tab of [RaffayCantCode/Cine-Stream](https://github.com/RaffayCantCode/Cine-Stream/security).
2. Click **Advisories** → **Report a vulnerability** (or open [New Security Advisory](https://github.com/RaffayCantCode/Cine-Stream/security/advisories/new)).
3. Include as much detail as possible:
   - Affected route, API endpoint, file, or component
   - Minimal steps to reproduce or proof-of-concept
   - Potential security impact and any suggested remediation

### Response Timeline
- **Acknowledgment:** Within 72 hours
- **Triage & Assessment:** Within 7 days
- **Fix & Coordinated Disclosure:** Once verified and deployed, we will coordinate disclosure and credit you if desired.

## Scope

### In Scope
- Authentication, session handling, and authorization (`src/lib/auth/`, `/api/auth`, `/api/admin`)
- Injection vulnerabilities (SQL injection in Drizzle queries, XSS, SSRF in `/api/image-proxy` or proxy routes)
- Sensitive data exposure, secret leakage, or misconfigured CORS / security headers

### Out of Scope
- Vulnerabilities, ads, popups, or uptime issues on independent third-party embed or metadata providers
- Denial-of-Service (DoS / DDoS), rate-limit exhaustion, or automated vulnerability scanner noise
- Social engineering, phishing, or attacks requiring physical access to a user's device
- Missing best-practice headers without a demonstrable security impact

## Safe Harbor

We support good-faith security research. If you make a good-faith effort to avoid privacy violations, data destruction, and service disruption—and report findings privately through GitHub Security Advisories—we will not pursue legal action against you for your research.

## Security Hardening for Self-Hosting

If you deploy your own instance of CineStream:
- Generate a strong, unique `NEXTAUTH_SECRET` (`openssl rand -base64 32`) and never commit `.env`, `.env.local`, or `.dev.vars`.
- Store `DATABASE_URL`, `TMDB_API_KEY`, `OPENSUBTITLES_API_KEY`, `RESEND_API_KEY`, and OAuth secrets exclusively in your hosting provider's encrypted secret store (Cloudflare Pages / Vercel Environment Variables).
- Set `NEXTAUTH_URL` strictly to your canonical HTTPS production domain.
- Keep HTTP security headers enabled via [`public/_headers`](./public/_headers) and review Dependabot / CodeQL alerts regularly.
