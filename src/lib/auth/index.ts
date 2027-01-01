import { NextRequest } from "next/server";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { verifyPassword, hashPassword } from "@/lib/auth/password";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { recordUserActivity } from "@/lib/user-activity";

const ROLE_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes (admin APIs still verify directly against DB)
const roleCache = new Map<string, { role: string; expiresAt: number }>();

function cacheRole(userId: string, role: string) {
  if (roleCache.size > 1000) {
    const oldest = roleCache.keys().next().value;
    if (oldest) roleCache.delete(oldest);
  }
  roleCache.set(userId, { role, expiresAt: Date.now() + ROLE_CACHE_TTL_MS });
}

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

function getDatabase() {
  try {
    return getDb();
  } catch {
    return null;
  }
}

const authSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;

let _auth: ReturnType<typeof NextAuth> | null = null;

function getAuth() {
  if (!_auth) {
    _auth = NextAuth({
      secret: authSecret,
      trustHost: true,
      session: { strategy: "jwt" },
      pages: { signIn: "/login" },
      providers: [
        Credentials({
          credentials: {
            email: { label: "Email", type: "email" },
            password: { label: "Password", type: "password" },
          },
          authorize: async (credentials) => {
            const validated = credentialsSchema.safeParse(credentials);
            if (!validated.success) return null;

            const { email, password } = validated.data;
            const emailNormalized = email.trim().toLowerCase();

            const database = getDatabase();
            if (!database) return null;

            const user = await database.query.users.findFirst({
              where: eq(users.email, emailNormalized),
            });

            if (!user || !user.password) return null;

            // Block suspended, banned, or inactive accounts from signing in
            if (user.status && user.status !== "active") return null;

            const { valid: isValid, needsUpgrade } = await verifyPassword(password, user.password);
            if (!isValid) return null;

            // Transparently migrate legacy bcrypt users to native WebCrypto PBKDF2
            // so future logins consume <1ms Worker CPU instead of >100ms.
            if (needsUpgrade) {
              try {
                const upgradedHash = await hashPassword(password);
                await database
                  .update(users)
                  .set({ password: upgradedHash })
                  .where(eq(users.id, user.id));
              } catch {}
            }

            // Mark the user active and clear stale manga history before the
            // session starts, so a return after 30+ days starts clean.
            await recordUserActivity(user.id);

            return {
              id: user.id,
              email: user.email,
              name: user.name,
              image: user.image,
              role: user.role || "user",
            };
          },
        }),
      ],
      callbacks: {
        redirect: ({ url, baseUrl }) => {
          // Allow safe relative callback URLs (reject protocol-relative "//evil.com")
          if (url.startsWith("/") && !url.startsWith("//")) {
            return `${baseUrl}${url}`;
          }

          try {
            const targetUrl = new URL(url);
            const allowedOrigin = new URL(baseUrl).origin;

            // Only allow http/https redirects to the same origin (or explicitly configured hosts)
            if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
              return baseUrl;
            }

            if (targetUrl.origin === allowedOrigin) {
              return targetUrl.toString();
            }

            const extraHosts = (process.env.ALLOWED_REDIRECT_HOSTS || "")
              .split(",")
              .map((h) => h.trim().toLowerCase())
              .filter(Boolean);

            if (extraHosts.includes(targetUrl.hostname.toLowerCase())) {
              return targetUrl.toString();
            }

            return baseUrl;
          } catch {
            return baseUrl;
          }
        },
        session: ({ session, token }) => ({
          ...session,
          user: {
            ...session.user,
            id: token.sub,
            role: (token.role as string) || "user",
          },
        }),
        jwt: async ({ token, user }) => {
          const now = Date.now();
          if (user) {
            token.sub = user.id;
            token.role = (user as any).role || "user";
            token.roleCheckedAt = now;
            if (token.sub) {
              cacheRole(token.sub, token.role as string);
            }
          }
          if (token.sub) {
            const lastChecked = typeof token.roleCheckedAt === "number" ? token.roleCheckedAt : 0;
            if (lastChecked > 0 && now - lastChecked < ROLE_CACHE_TTL_MS) {
              return token;
            }
            const cached = roleCache.get(token.sub);
            if (cached && cached.expiresAt > now) {
              token.role = cached.role;
              token.roleCheckedAt = now;
            } else {
              const database = getDatabase();
              if (database) {
                try {
                  const dbUser = await database.query.users.findFirst({
                    where: eq(users.id, token.sub),
                    columns: { role: true },
                  });
                  if (dbUser?.role) {
                    token.role = dbUser.role;
                    token.roleCheckedAt = now;
                    cacheRole(token.sub, dbUser.role);
                  }
                } catch {
                  // Keep existing token.role if DB query fails
                }
              }
            }
          }
          return token;
        },
      },
    });
  }
  return _auth;
}

export function auth() {
  return getAuth().auth();
}

export function signIn() {
  return getAuth().signIn();
}

export function signOut() {
  return getAuth().signOut();
}

export const GET = (req: NextRequest) => getAuth().handlers.GET(req);
export const POST = (req: NextRequest) => getAuth().handlers.POST(req);
