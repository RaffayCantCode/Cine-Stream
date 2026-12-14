# Security Policy

## Supported Versions

Only the latest version on the `main` branch receives security updates.

| Version | Supported |
| ------- | --------- |
| `main` (latest) | :white_check_mark: |
| Older commits / tags | :x: |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, please use GitHub's private vulnerability reporting feature:
1. Go to the **Security** tab of the [Cine-Stream repository](https://github.com/RaffayCantCode/Cine-Stream/security).
2. Click **Advisories** -> **Report a vulnerability**.
3. Provide as much detail as possible:
   - Affected endpoint, file, or component
   - Steps to reproduce or proof-of-concept
   - Potential impact and any suggested remediation

### What to Expect
- **Acknowledgment:** Within 72 hours of your report.
- **Triage & Assessment:** Within 7 days, we will confirm the issue and determine its severity.
- **Fix & Disclosure:** Once a fix is verified and deployed, we will coordinate disclosure and credit you if desired.

## Security Best Practices for Self-Hosting

If you deploy your own instance of CineStream:
- Generate a strong, unique `NEXTAUTH_SECRET` (`openssl rand -base64 32`) and never commit `.env` or `.dev.vars` files.
- Keep `DATABASE_URL`, `TMDB_API_KEY`, `OPENSUBTITLES_API_KEY`, `RESEND_API_KEY`, and OAuth secrets stored only in your hosting provider's secret store (Cloudflare Pages / Vercel Environment Variables).
- Restrict `NEXTAUTH_URL` / allowed origins to your own deployment domain.
- Run `npm audit` regularly and apply security patches promptly.
