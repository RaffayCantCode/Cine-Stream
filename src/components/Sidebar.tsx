"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { 
  Home, 
  TrendingUp,
  Film, 
  Tv, 
  Sparkles, 
  BookOpen, 
  Library,
  Search, 
  User, 
  LogIn, 
  LogOut, 
  Compass, 
  ShieldCheck, 
  Bookmark, 
  Settings,
  Bug,
} from "lucide-react";
import { memo, useEffect, useState, useRef, useMemo } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useSession, signIn, signOut } from "next-auth/react";
import { useWatchlist } from "@/context/WatchlistContext";
import { useTheme } from "@/context/ThemeContext";
import { getTheme } from "@/lib/themes";
import { useSiteSettings } from "@/lib/user-settings";
import { ThemeButton } from "@/components/ThemeButton";
import { WatchlistLink } from "@/components/WatchlistLink";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";
import { prefetchBrowseRoute, prefetchPrimaryBrowse, prefetchPrimaryBrowseRoutes } from "@/lib/browse-prefetch";

// The admin panel is a large, admin-only chunk. Loading it lazily keeps it out
// of the bundle (and off the hydration path) for every regular visitor.
const AdminPanelModal = dynamic(
  () => import("@/components/admin/AdminPanelModal").then((m) => m.AdminPanelModal),
  { ssr: false }
);

const navLinks = [
  { href: "/", label: "Home", icon: Home },
  { href: "/browse/movies", label: "Movies", icon: Film },
  { href: "/browse/tv", label: "Shows", icon: Tv },
  { href: "/anime", label: "Anime", icon: Sparkles },
  { href: "/manga", label: "Manga", icon: BookOpen },
];

const legacyNavItems: { href: string; icon: any; label: string; subtitle?: string }[] = [
  { href: "/", icon: Home, label: "Home" },
  { href: "/browse/trending", icon: TrendingUp, label: "Trending" },
  { href: "/browse/movies", icon: Film, label: "Movies" },
  { href: "/browse/tv", icon: Tv, label: "TV Shows" },
  { href: "/anime", icon: Sparkles, label: "Anime", subtitle: "JP Dub + Eng Subtitles" },
  { href: "/manga", icon: BookOpen, label: "Manga", subtitle: "Manga & Manhwa" },
  { href: "/browse/franchises", icon: Library, label: "Franchises", subtitle: "Collections & Sagas" },
  { href: "/watchlist", icon: Bookmark, label: "Wishlist" },
];

export const Sidebar = memo(function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session, status } = useSession();
  const watchlist = useWatchlist();
  const watchlistCount = watchlist?.items?.length || 0;

  const isAuthenticated = status === "authenticated";
  const user = session?.user;
  const isAdmin = isAuthenticated && (user?.role === "admin" || user?.role === "owner");

  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);

  const { settings } = useSiteSettings();
  const isLegacy = settings.designMode === "legacy";

  const { theme, customThemes } = useTheme();
  const currentTheme = useMemo(() => getTheme(theme, customThemes), [theme, customThemes]);

  const themeNavStyles = useMemo(() => {
    switch (theme) {
      case "cinema":
        return {
          triggerIdle: "bg-[#450A14] hover:bg-[#5C0E1C] border-[#F2C14E] text-[#FDE68A] ring-1 ring-[#F2C14E]/50 shadow-[0_4px_22px_rgba(242,193,78,0.25)]",
          triggerActive: "bg-[#F2C14E] text-[#1A0408] border-[#F2C14E] shadow-[0_0_25px_rgba(242,193,78,0.7)] font-black",
          iconOpen: "text-[#1A0408]",
          iconClosed: "text-[#F2C14E]",
          capsuleBg: "bg-[#2A060E]/98 border-[#F2C14E]/70 shadow-[0_16px_45px_rgba(69,10,20,0.9)]",
          activeLink: "bg-[#F2C14E] text-[#1A0408] font-black shadow-md",
        };
      case "wisteria":
        return {
          triggerIdle: "bg-[#3B1466] hover:bg-[#4E1985] border-[#ED80E9] text-[#F5D0FE] ring-1 ring-[#ED80E9]/50 shadow-[0_4px_22px_rgba(237,128,233,0.3)]",
          triggerActive: "bg-[#ED80E9] text-[#120624] border-[#ED80E9] shadow-[0_0_25px_rgba(237,128,233,0.7)] font-black",
          iconOpen: "text-[#120624]",
          iconClosed: "text-[#ED80E9]",
          capsuleBg: "bg-[#1E0A36]/98 border-[#ED80E9]/70 shadow-[0_16px_45px_rgba(59,20,102,0.9)]",
          activeLink: "bg-[#ED80E9] text-[#120624] font-black shadow-md",
        };
      case "solaris":
        return {
          triggerIdle: "bg-[#333810] hover:bg-[#454B16] border-[#FFFF66] text-[#FEF9C3] ring-1 ring-[#FFFF66]/50 shadow-[0_4px_22px_rgba(255,255,102,0.3)]",
          triggerActive: "bg-[#FFFF66] text-[#141608] border-[#FFFF66] shadow-[0_0_25px_rgba(255,255,102,0.7)] font-black",
          iconOpen: "text-[#141608]",
          iconClosed: "text-[#FFFF66]",
          capsuleBg: "bg-[#1B1E08]/98 border-[#FFFF66]/70 shadow-[0_16px_45px_rgba(51,56,16,0.9)]",
          activeLink: "bg-[#FFFF66] text-[#141608] font-black shadow-md",
        };
      case "glass":
        return {
          triggerIdle: "bg-[#1B2B50]/90 hover:bg-[#253B6D] border-[#8FA8F2] text-[#DBEAFE] ring-1 ring-[#8FA8F2]/50 shadow-[0_4px_22px_rgba(143,168,242,0.35)]",
          triggerActive: "bg-[#8FA8F2] text-[#0A0E1A] border-[#8FA8F2] shadow-[0_0_25px_rgba(143,168,242,0.7)] font-black",
          iconOpen: "text-[#0A0E1A]",
          iconClosed: "text-[#8FA8F2]",
          capsuleBg: "bg-[#0F1A33]/95 border-[#8FA8F2]/70 shadow-[0_16px_45px_rgba(27,43,80,0.9)] backdrop-blur-2xl",
          activeLink: "bg-[#8FA8F2] text-[#0A0E1A] font-black shadow-md",
        };
      case "oled":
        return {
          triggerIdle: "bg-black hover:bg-neutral-950 border-[#E63946] text-white ring-1 ring-[#E63946]/50 shadow-[0_4px_22px_rgba(230,57,70,0.35)]",
          triggerActive: "bg-[#E63946] text-white border-[#E63946] shadow-[0_0_25px_rgba(230,57,70,0.7)] font-black",
          iconOpen: "text-white",
          iconClosed: "text-[#E63946]",
          capsuleBg: "bg-black/98 border-[#E63946]/60 shadow-[0_16px_45px_rgba(0,0,0,1)]",
          activeLink: "bg-[#E63946] text-white font-black shadow-md",
        };
      case "global":
      default:
        if (theme?.startsWith("custom_") && currentTheme) {
          const primaryColor = currentTheme.primary || "#6366F1";
          const cardBg = currentTheme.card || currentTheme.background || "#0B0F19";
          return {
            triggerIdle: "ring-1 shadow-[0_8px_30px_rgba(0,0,0,0.85)]",
            triggerIdleStyle: { backgroundColor: cardBg, borderColor: primaryColor, color: "#ffffff" },
            triggerActive: "font-black",
            triggerActiveStyle: { backgroundColor: primaryColor, color: "#000000", borderColor: primaryColor, boxShadow: `0 0 25px ${primaryColor}90` },
            iconOpen: "text-black",
            iconClosed: "text-white",
            capsuleBg: "shadow-[0_16px_45px_rgba(0,0,0,0.85)]",
            capsuleStyle: { backgroundColor: `${cardBg}F8`, borderColor: primaryColor },
            activeLink: "font-black shadow-md",
            activeLinkStyle: { backgroundColor: primaryColor, color: "#000000" },
          };
        }
        // Midnight Black (Global)
        return {
          triggerIdle: "bg-[#0B0F19] hover:bg-[#151D2E] border-[#3B4861] text-[#F8FAFC] ring-1 ring-[#3B4861]/50 shadow-[0_8px_30px_rgba(0,0,0,0.85)]",
          triggerActive: "bg-white text-black border-white shadow-[0_0_22px_rgba(255,255,255,0.45)] font-black",
          iconOpen: "text-black",
          iconClosed: "text-[#94A3B8]",
          capsuleBg: "bg-[#0B0F19]/98 border-[#3B4861]/60 shadow-[0_16px_45px_rgba(0,0,0,0.85)]",
          activeLink: "bg-white text-black font-black shadow-md",
        };
    }
  }, [theme, currentTheme]);

  const containerRef = useRef<HTMLDivElement>(null);

  // Close menus on route change
  useEffect(() => {
    setMenuOpen(false);
    setAccountOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  // Warm the primary Movies/TV destinations once per session. Their nav links
  // only exist while the menu is open, so Next cannot auto-prefetch the routes
  // — warm both the data and the route payloads explicitly.
  useEffect(() => {
    if (pathname !== "/") {
      router.prefetch("/");
    }
    prefetchPrimaryBrowse(pathname);
    prefetchPrimaryBrowseRoutes((href) => router.prefetch(href));
  }, [pathname, router]);

  // Click outside to close capsules
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setAccountOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setAccountOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const isWatchPage = pathname?.startsWith("/watch/") || pathname === "/watch";
  if (isWatchPage) return null;

  if (isLegacy) {
    return (
      <>
        {/* ── Legacy Mobile Top Header ── */}
        <header className="md:hidden fixed top-0 inset-x-0 h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] premium-glass z-40 flex items-center justify-between px-3 transform-gpu will-change-transform">
          <Link href="/" className="flex items-center gap-1.5 shrink-0 min-w-0">
            <img src="/logo-icon.svg?v=22" alt="CineStream" className="w-7 h-7 sm:w-8 sm:h-8 drop-shadow-md shrink-0" />
            <span className="font-extrabold text-sm sm:text-base tracking-wider hidden min-[420px]:inline-block truncate">
              <span className="text-white">CINE</span>
              <span className="bg-gradient-to-r from-[#7B8EA9] via-[#A3B3CC] to-[#D3D1CE] bg-clip-text text-transparent">STREAM</span>
            </span>
          </Link>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <ThemeButton compact className="md:hidden" />
            <WatchlistLink compact className="md:hidden" />
            <InstallAppButton compact className="md:hidden" />
            <Link
              href="/settings"
              className={cn(
                "p-1.5 sm:p-2 text-white/55 hover:text-white rounded-xl transition-all touch-manipulation",
                pathname === "/settings" && "text-white bg-white/[0.08]"
              )}
              aria-label="Settings"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </Link>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setAdminPanelOpen(true)}
                className="p-1.5 sm:p-2 text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 rounded-xl transition-all touch-manipulation cursor-pointer"
                aria-label="Admin Panel"
                title="Admin Panel"
              >
                <ShieldCheck className="w-4 h-4" />
              </button>
            )}
            <Link
              href="/search"
              className={cn(
                "p-1.5 sm:p-2 text-white/50 hover:text-white rounded-xl transition-all touch-manipulation",
                pathname === "/search" && "text-[#7288AE] bg-white/[0.06]"
              )}
              aria-label="Search"
            >
              <Search className="w-4 h-4 sm:w-5 sm:h-5" />
            </Link>

            {status !== "loading" && (
              isAuthenticated && user ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setProfileOpen((v) => !v)}
                    className="flex items-center p-1.5 hover:bg-white/[0.06] rounded-full transition-all touch-manipulation cursor-pointer"
                  >
                    {user.image ? (
                      <img
                        src={user.image}
                        alt={user.name ?? "User"}
                        className="w-8 h-8 rounded-full object-cover ring-1 ring-white/20"
                      />
                    ) : (
                      <div className="p-2 rounded-xl bg-white/[0.06] text-white/60">
                        <User className="w-5 h-5" />
                      </div>
                    )}
                  </button>
                  {profileOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                      <div className="absolute top-full right-0 mt-2 z-50 w-52 py-2 rounded-2xl bg-zinc-900 border border-white/15 shadow-2xl shadow-black/80 overflow-hidden">
                        <div className="px-4 py-2.5 border-b border-white/10">
                          <p className="text-sm font-extrabold text-white truncate">{user.name}</p>
                          {isAdmin && (
                            <span className="inline-block mt-1 text-[10px] uppercase font-black px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Admin
                            </span>
                          )}
                        </div>
                        <Link
                          href="/settings"
                          onClick={() => setProfileOpen(false)}
                          className="flex items-center gap-2.5 w-full px-4 py-2.5 text-xs font-bold text-white/80 hover:text-white hover:bg-white/10 transition-colors border-b border-white/10"
                        >
                          <Settings className="w-4 h-4" />
                          Settings
                        </Link>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setAdminPanelOpen(true);
                              setProfileOpen(false);
                            }}
                            className="flex items-center gap-2.5 w-full px-4 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/10 transition-colors border-b border-white/10 cursor-pointer"
                          >
                            <ShieldCheck className="w-4 h-4 text-amber-400" />
                            Admin Panel
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            signOut({ callbackUrl: window.location.origin });
                            setProfileOpen(false);
                          }}
                          className="flex items-center gap-2.5 w-full px-4 py-2.5 text-xs font-bold text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <LogOut className="w-4 h-4" />
                          Log out
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => signIn()}
                  className="p-2.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 transition-colors flex items-center justify-center touch-manipulation shadow-md cursor-pointer"
                  aria-label="Log in"
                >
                  <LogIn className="w-4 h-4" />
                </button>
              )
            )}
          </div>
        </header>

        {/* ── Legacy Mobile Bottom Navigation Bar ── */}
        <nav className="md:hidden fixed bottom-0 inset-x-0 h-[calc(4rem+env(safe-area-inset-bottom))] premium-glass z-40 flex items-center justify-around pb-[env(safe-area-inset-bottom)] px-2 transform-gpu will-change-transform">
          {legacyNavItems
            .filter((item) => item.href !== "/browse/franchises" && item.href !== "/watchlist")
            .map(({ href, icon: Icon, label }) => {
              const isActive = pathname === href || (href !== "/" && pathname.startsWith(href));
              return (
                <Link
                  key={href}
                  href={href}
                  onMouseEnter={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
                  onFocus={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
                  onPointerDown={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
                  className={cn(
                    "relative flex-1 h-full flex flex-col items-center justify-center transition-all duration-300 select-none touch-manipulation cursor-pointer",
                    isActive ? "text-white" : "text-white/40 hover:text-white"
                  )}
                >
                  {isActive && (
                    <div className="absolute top-0 w-8 h-1 rounded-full bg-white transition-all duration-300" />
                  )}
                  <Icon className="w-5 h-5 mb-0.5" />
                  <span className="text-[9px] font-semibold tracking-tight truncate max-w-full">
                    {label}
                  </span>
                </Link>
              );
            })}
        </nav>

        {/* ── Legacy Desktop Left Sidebar ── */}
        <aside
          data-legacy-sidebar="true"
          className="hidden md:flex fixed top-0 left-0 bottom-0 w-56 lg:w-64 z-50 flex-col bg-background/95 backdrop-blur-sm border-r border-white/[0.08] shadow-[8px_0_32px_rgba(0,0,0,0.6)]"
        >
          {/* Logo */}
          <div className="pt-4 pb-2 px-4 flex items-center justify-between gap-2">
            <Link
              href="/"
              prefetch={true}
              onMouseEnter={() => router.prefetch("/")}
              className="flex items-center gap-3 group min-w-0"
            >
              <img src="/logo-icon.svg?v=22" alt="CineStream" className="w-8 h-8 shrink-0 group-hover:scale-105 transition-transform" />
              <span className="font-extrabold text-xl tracking-wider truncate">
                <span className="text-white">CINE</span>
                <span className="bg-gradient-to-r from-[#7B8EA9] via-[#A3B3CC] to-[#D3D1CE] bg-clip-text text-transparent">STREAM</span>
              </span>
            </Link>
            <ThemeButton compact className="shrink-0" />
          </div>

          {/* Primary Navigation (includes Manga!) */}
          <nav className="flex-1 px-3 py-1 flex flex-col gap-0.5 overflow-y-auto custom-scrollbar">
            {legacyNavItems.map((item) => {
              const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
              const isWishlist = item.href === "/watchlist";

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onMouseEnter={() => { prefetchBrowseRoute(item.href); router.prefetch(item.href); }}
                  onFocus={() => { prefetchBrowseRoute(item.href); router.prefetch(item.href); }}
                  onPointerDown={() => { prefetchBrowseRoute(item.href); router.prefetch(item.href); }}
                  className={cn(
                    "group relative flex items-center gap-3 px-3 py-2 rounded-xl transition-all duration-200 select-none",
                    isActive
                      ? "text-white font-extrabold"
                      : "text-white/85 font-bold hover:text-white hover:bg-white/[0.08]"
                  )}
                >
                  {isActive && (
                    <motion.div
                      layoutId="legacy-nav-pill"
                      className="absolute inset-0 rounded-xl -z-10 bg-white/15 border border-white/30 shadow-[0_4px_20px_rgba(255,255,255,0.15)] backdrop-blur-md"
                      transition={{ type: "spring", stiffness: 380, damping: 35 }}
                    />
                  )}

                  <item.icon
                    className={cn(
                      "w-4 h-4 shrink-0 transition-colors",
                      isWishlist
                        ? "text-amber-400"
                        : isActive
                        ? "text-foreground"
                        : "text-white/80 group-hover:text-white"
                    )}
                  />

                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="text-xs lg:text-sm font-bold truncate tracking-tight">
                      {item.label}
                    </span>
                    {item.subtitle && (
                      <span className="text-[9px] text-white/60 truncate leading-tight font-semibold">
                        {item.subtitle}
                      </span>
                    )}
                  </div>

                  {isWishlist && watchlistCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black shrink-0">
                      {watchlistCount > 99 ? "99+" : watchlistCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Install / Download App */}
          <InstallAppButton />

          {/* Report Issue */}
          <div className="px-3 py-0.5">
            <Link
              href="/contact"
              className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-white/60 hover:text-[#f59e0b] hover:bg-[#f59e0b]/[0.06] transition-all text-xs font-semibold"
            >
              <Bug className="w-4 h-4 shrink-0" />
              <span>Report Issue</span>
            </Link>
          </div>

          {/* Search */}
          <div className="px-3 py-0.5">
            <Link
              href="/search"
              className={cn(
                "flex items-center gap-2.5 px-3 py-2 rounded-xl transition-all",
                pathname === "/search"
                  ? "bg-white/15 text-white font-extrabold border border-white/25"
                  : "text-white/80 hover:text-white hover:bg-white/[0.06] font-bold"
              )}
            >
              <Search className="w-4 h-4 shrink-0" />
              <span className="text-xs">Search</span>
            </Link>
          </div>

          {/* Login / Account */}
          <div className="relative pt-2 px-3 pb-1.5 border-t border-white/[0.06]">
            {status !== "loading" && (
              isAuthenticated && user ? (
                <>
                  <button
                    type="button"
                    onClick={() => setProfileOpen((v) => !v)}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white hover:bg-white/[0.08] transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {user.image ? (
                        <img
                          src={user.image}
                          alt={user.name ?? "User"}
                          className="w-7 h-7 rounded-full object-cover ring-1 ring-white/20 shrink-0"
                        />
                      ) : (
                        <div className="p-1 rounded-lg bg-white/10 text-white shrink-0">
                          <User className="w-4 h-4" />
                        </div>
                      )}
                      <span className="text-xs font-extrabold text-white truncate">
                        {user.name}
                      </span>
                    </div>
                  </button>
                  {profileOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                      <div className="absolute bottom-full left-3 right-3 mb-2 z-50 py-2 rounded-2xl bg-zinc-900 border border-white/15 shadow-2xl shadow-black/90 overflow-hidden">
                        <div className="px-4 py-2.5 border-b border-white/10">
                          <p className="text-sm font-extrabold text-white truncate">{user.name}</p>
                          {user.email && (
                            <p className="text-xs text-white/60 truncate mt-0.5">{user.email}</p>
                          )}
                          {isAdmin && (
                            <span className="inline-block mt-1 text-[10px] uppercase font-black px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Admin
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            signOut({ callbackUrl: window.location.origin });
                            setProfileOpen(false);
                          }}
                          className="flex items-center gap-2.5 w-full px-4 py-2.5 text-xs font-bold text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <LogOut className="w-4 h-4" />
                          Log out
                        </button>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => signIn()}
                  className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-extrabold transition-all shadow-lg shadow-black/30 active:scale-95 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Log in</span>
                </button>
              )
            )}
          </div>

          {/* Settings & Admin (Below Login and Search) */}
          <div className="px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] space-y-1">
            <Link
              href="/settings"
              className={cn(
                "w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-all",
                pathname === "/settings"
                  ? "bg-white/15 border border-white/25 text-white font-extrabold"
                  : "bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-white/80 hover:text-white font-bold"
              )}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span className="truncate">Settings</span>
            </Link>

            {isAdmin && (
              <button
                type="button"
                onClick={() => setAdminPanelOpen(true)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-amber-300 hover:text-amber-200 font-extrabold text-xs transition-all shadow-sm cursor-pointer group"
              >
                <ShieldCheck className="w-4 h-4 text-amber-400 group-hover:scale-110 transition-transform shrink-0" />
                <span className="truncate">Admin Panel</span>
              </button>
            )}
          </div>
        </aside>

        {/* Admin Panel Modal */}
        {isAdmin && (
          <AdminPanelModal
            isOpen={adminPanelOpen}
            onClose={() => setAdminPanelOpen(false)}
            onOpen={() => setAdminPanelOpen(true)}
          />
        )}
      </>
    );
  }

  return (
    <>
      {/* ── Desktop Top-Left Brand Logo Button (navigates to Home) ── */}
      <Link
        href="/"
        prefetch={true}
        onMouseEnter={() => router.prefetch("/")}
        onPointerDown={() => router.prefetch("/")}
        className="hidden md:flex fixed top-4 left-6 z-[60] items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-black/40 hover:bg-black/70 border border-white/10 backdrop-blur-xl transition-all duration-200 hover:scale-[1.03] active:scale-95 group shadow-lg"
        aria-label="CineStream Home"
        title="Go to Home"
      >
        <img src="/logo-icon.svg?v=22" alt="CineStream" className="w-7 h-7 shrink-0 drop-shadow group-hover:scale-105 transition-transform" />
        <span className="font-black text-base tracking-wider">
          <span className="text-white">CINE</span>
          <span className="bg-gradient-to-r from-[#7B8EA9] via-[#A3B3CC] to-[#D3D1CE] bg-clip-text text-transparent">STREAM</span>
        </span>
      </Link>

      {/* ── Top-Right Dual Slide-Out Navigation Capsules (Desktop) ── */}
      <div 
        ref={containerRef}
        className="hidden md:flex fixed top-4 right-5 z-[60] flex-col items-end gap-2 select-none"
      >
        {/* 1. TOP CAPSULE: Explore / Main Navigation */}
        <div className="flex items-center justify-end">
          {menuOpen && (
            <nav
              style={themeNavStyles.capsuleStyle}
              className={cn(
                "flex items-center gap-1.5 p-1.5 mr-2 rounded-full backdrop-blur-2xl border animate-capsule-in-right",
                themeNavStyles.capsuleBg
              )}
            >
                {navLinks.map(({ href, label, icon: Icon }) => {
                  const isActive = pathname === href || (href !== "/" && pathname.startsWith(href));
                  return (
                    <Link
                      key={href}
                      href={href}
                      onMouseEnter={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
                      onFocus={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
                      onPointerDown={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
                      style={isActive ? themeNavStyles.activeLinkStyle : undefined}
                      className={cn(
                        "flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all duration-200",
                        isActive
                          ? themeNavStyles.activeLink
                          : "text-white/70 hover:text-white hover:bg-white/[0.08]"
                      )}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </Link>
                  );
                })}

                <div className="w-px h-4 bg-white/15 mx-0.5" />

                <Link
                  href="/search"
                  style={pathname === "/search" ? themeNavStyles.activeLinkStyle : undefined}
                  className={cn(
                    "p-2 rounded-full transition-all text-xs font-bold flex items-center justify-center",
                    pathname === "/search"
                      ? themeNavStyles.activeLink
                      : "text-white/70 hover:text-white hover:bg-white/[0.08]"
                  )}
                  title="Search"
                >
                  <Search className="w-3.5 h-3.5" />
                </Link>
            </nav>
          )}

          {/* Menu Trigger Button */}
          <button
            type="button"
            onClick={() => {
              setMenuOpen((prev) => !prev);
              setAccountOpen(false);
              // The menu links are only mounted while the capsule is open;
              // start warming them as soon as it opens (no-op if prefetched).
              router.prefetch("/browse/movies");
              router.prefetch("/browse/tv");
              router.prefetch("/anime");
            }}
            style={menuOpen ? themeNavStyles.triggerActiveStyle : themeNavStyles.triggerIdleStyle}
            className={cn(
              "h-10 px-4 rounded-full border backdrop-blur-2xl flex items-center gap-2 transition-all duration-200 hover:scale-[1.03] active:scale-95 cursor-pointer",
              menuOpen ? themeNavStyles.triggerActive : themeNavStyles.triggerIdle
            )}
            aria-label="Toggle Navigation Menu"
          >
            <Compass className={cn("w-4 h-4 transition-transform duration-300", menuOpen ? `rotate-45 ${themeNavStyles.iconOpen}` : themeNavStyles.iconClosed)} />
            <span className="text-xs font-extrabold tracking-wide uppercase">Menu</span>
          </button>
        </div>

        {/* 2. BOTTOM CAPSULE: Account & Preferences (Directly Below Menu Button) */}
        <div className="flex items-center justify-end">
          {accountOpen && (
            <div
              style={themeNavStyles.capsuleStyle}
              className={cn(
                "flex items-center gap-1.5 p-1.5 mr-2 rounded-full backdrop-blur-2xl border animate-capsule-in-right",
                themeNavStyles.capsuleBg
              )}
            >
                {/* Wishlist Link */}
                <Link
                  href="/watchlist"
                  className={cn(
                    "flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all",
                    pathname === "/watchlist"
                      ? "bg-amber-400 text-black font-black"
                      : "text-white/70 hover:text-white hover:bg-white/[0.08]"
                  )}
                >
                  <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                  <span>Wishlist</span>
                  {watchlistCount > 0 && (
                    <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black">
                      {watchlistCount}
                    </span>
                  )}
                </Link>

                {/* Settings Page */}
                <Link
                  href="/settings"
                  style={pathname === "/settings" ? themeNavStyles.activeLinkStyle : undefined}
                  className={cn(
                    "flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all",
                    pathname === "/settings"
                      ? themeNavStyles.activeLink
                      : "text-white/70 hover:text-white hover:bg-white/[0.08]"
                  )}
                  title="Site Settings"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Settings</span>
                </Link>

                {/* Admin Panel Button if Admin or Owner */}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false);
                      setAdminPanelOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-amber-300 hover:bg-amber-500/20 transition-all cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                    <span>Admin</span>
                  </button>
                )}

                <div className="w-px h-4 bg-white/15 mx-0.5" />

                {/* Log In / Log Out */}
                {isAuthenticated && user ? (
                  <button
                    type="button"
                    onClick={() => signOut({ callbackUrl: window.location.origin })}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold text-red-400 hover:bg-red-500/20 transition-all cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Log Out</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => signIn()}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-black bg-primary text-primary-foreground hover:bg-primary/90 transition-all cursor-pointer shadow-sm"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Log In</span>
                  </button>
                )}
            </div>
          )}

          {/* Account Trigger Button */}
          <button
            type="button"
            onClick={() => {
              setAccountOpen((prev) => !prev);
              setMenuOpen(false);
            }}
            style={accountOpen ? themeNavStyles.triggerActiveStyle : themeNavStyles.triggerIdleStyle}
            className={cn(
              "h-10 px-3.5 rounded-full border backdrop-blur-2xl flex items-center gap-2 transition-all duration-200 hover:scale-[1.03] active:scale-95 cursor-pointer",
              accountOpen ? themeNavStyles.triggerActive : themeNavStyles.triggerIdle
            )}
            aria-label="Toggle Account Menu"
          >
            {isAuthenticated && user ? (
              user.image ? (
                <img
                  src={user.image}
                  alt={user.name || "User"}
                  className="w-5 h-5 rounded-full object-cover ring-1 ring-white/30"
                />
              ) : (
                <div className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-[10px] font-black">
                  {user.name?.[0]?.toUpperCase() || "U"}
                </div>
              )
            ) : (
              <User className={cn("w-4 h-4", accountOpen ? themeNavStyles.iconOpen : themeNavStyles.iconClosed)} />
            )}
            <span className="text-xs font-extrabold tracking-wide uppercase">
              {isAuthenticated && user?.name ? user.name.split(" ")[0] : "Account"}
            </span>
          </button>
        </div>
      </div>

      {/* ── Mobile Top Header Bar ── */}
      <header className="md:hidden fixed top-0 inset-x-0 h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] bg-[#090b10]/85 backdrop-blur-2xl border-b border-white/10 z-[60] flex items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <img src="/logo-icon.svg?v=22" alt="CineStream" className="w-7 h-7 shrink-0 drop-shadow-md" />
          <span className="font-black text-sm tracking-wider">
            <span className="text-white">CINE</span>
            <span className="bg-gradient-to-r from-[#7B8EA9] via-[#A3B3CC] to-[#D3D1CE] bg-clip-text text-transparent">STREAM</span>
          </span>
        </Link>

        <div className="flex items-center gap-1.5">
          <Link
            href="/search"
            className={cn(
              "p-2 text-white/70 hover:text-white rounded-xl transition-all",
              pathname === "/search" && "text-white bg-white/10"
            )}
            aria-label="Search"
          >
            <Search className="w-4 h-4" />
          </Link>

          <Link
            href="/watchlist"
            className={cn(
              "p-2 text-white/70 hover:text-white rounded-xl transition-all relative",
              pathname === "/watchlist" && "text-white bg-white/10"
            )}
            aria-label="Wishlist"
          >
            <Bookmark className="w-4 h-4 text-amber-400" />
            {watchlistCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-400 ring-2 ring-black" />
            )}
          </Link>

          {/* Mobile Account Button */}
          <button
            type="button"
            onClick={() => setAccountOpen((prev) => !prev)}
            style={accountOpen ? themeNavStyles.triggerActiveStyle : themeNavStyles.triggerIdleStyle}
            className={cn(
              "p-1.5 ml-0.5 rounded-xl border backdrop-blur-md transition-all active:scale-95 cursor-pointer",
              accountOpen ? themeNavStyles.triggerActive : themeNavStyles.triggerIdle
            )}
            aria-label="Account"
          >
            {isAuthenticated && user ? (
              user.image ? (
                <img
                  src={user.image}
                  alt={user.name || "User"}
                  className="w-6 h-6 rounded-full object-cover ring-1 ring-white/30"
                />
              ) : (
                <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center text-[10px] font-black">
                  {user.name?.[0]?.toUpperCase() || "U"}
                </div>
              )
            ) : (
              <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                <User className={cn("w-3.5 h-3.5", accountOpen ? themeNavStyles.iconOpen : themeNavStyles.iconClosed)} />
              </div>
            )}
          </button>
        </div>
      </header>

      {/* ── Mobile Account Dropdown Sheet ── */}
      {accountOpen && (
        <div
          style={themeNavStyles.capsuleStyle}
          className={cn(
            "md:hidden fixed top-[calc(3.75rem+env(safe-area-inset-top))] right-3 z-[65] w-56 rounded-2xl backdrop-blur-2xl border p-3 shadow-2xl space-y-1.5 animate-capsule-in-down",
            themeNavStyles.capsuleBg
          )}
        >
            {isAuthenticated && user && (
              <div className="px-2.5 py-1.5 mb-1.5 border-b border-white/10">
                <p className="text-xs font-bold text-white truncate">{user.name || "User"}</p>
                <p className="text-[10px] text-white/50 truncate">{user.email}</p>
              </div>
            )}
            <Link
              href="/watchlist"
              onClick={() => setAccountOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Bookmark className="w-4 h-4 text-amber-400" />
              <span>Wishlist ({watchlistCount})</span>
            </Link>
            <Link
              href="/settings"
              onClick={() => setAccountOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Settings className="w-4 h-4 text-primary" />
              <span>Settings</span>
            </Link>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  setAdminPanelOpen(true);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <span>Admin Panel</span>
              </button>
            )}
            <div className="pt-1 border-t border-white/10">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => signOut({ callbackUrl: window.location.origin })}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-red-400 hover:bg-red-500/20 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Log Out</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => signIn()}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-black bg-primary text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Log In</span>
                </button>
              )}
            </div>
        </div>
      )}

      {/* ── Mobile Floating Bottom Dock (Cinejoy Subscription-Grade Pill) ── */}
      <nav className="md:hidden fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] inset-x-3 sm:inset-x-6 h-15 rounded-3xl bg-[#090b12]/90 backdrop-blur-2xl border border-white/15 z-40 flex items-center justify-around p-1.5 shadow-[0_18px_45px_rgba(0,0,0,0.92)]">
        {[
          { href: "/", icon: Home, label: "Home" },
          { href: "/browse/movies", icon: Film, label: "Movies" },
          { href: "/browse/tv", icon: Tv, label: "Shows" },
          { href: "/anime", icon: Sparkles, label: "Anime" },
          { href: "/manga", icon: BookOpen, label: "Manga" },
        ].map(({ href, icon: Icon, label }) => {
          const isActive = pathname === href || (href !== "/" && pathname.startsWith(href));

          return (
            <Link
              key={href}
              href={href}
              onMouseEnter={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
              onFocus={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
              onPointerDown={() => { prefetchBrowseRoute(href); router.prefetch(href); }}
              className={cn(
                "relative flex-1 h-full rounded-2xl flex flex-col items-center justify-center transition-all duration-200 select-none touch-manipulation cursor-pointer",
                isActive
                  ? "bg-white/15 text-white ring-1 ring-white/25 shadow-md"
                  : "text-white/50 hover:text-white/85"
              )}
            >
              <Icon className={cn("w-4 h-4 mb-0.5 transition-transform", isActive && "scale-110")} />
              <span className="text-[10px] font-extrabold tracking-tight">{label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Admin Panel Modal */}
      {isAdmin && (
        <AdminPanelModal
          isOpen={adminPanelOpen}
          onClose={() => setAdminPanelOpen(false)}
          onOpen={() => setAdminPanelOpen(true)}
        />
      )}
    </>
  );
});
