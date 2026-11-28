"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTheme } from "@/context/ThemeContext";
import { getTheme } from "@/lib/themes";

const normalizePath = (p: string) => p.replace(/\/+$/, "") || "/";

/**
 * Subscription-grade instant navigation indicator.
 *
 * Instead of blocking the screen with a full-screen splash overlay on every
 * click, this renders a sleek, GPU-composited top accent progress bar while a
 * route transition is in flight and completes immediately when the new route
 * commits — giving every navigation across Home, Movies, Shows, Anime, and
 * detail pages an instant, fluid streaming-app feel.
 */
export function NavigationLoader() {
  const pathname = usePathname();
  const { theme } = useTheme();
  const accent = getTheme(theme).accent;

  const [state, setState] = useState<"idle" | "loading" | "finishing">("idle");
  const finishTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const activePathRef = useRef(normalizePath(pathname));

  const startProgress = (targetPath: string) => {
    const currentPath = activePathRef.current;
    if (targetPath === currentPath) return;
    // Skip bar for seamless episode switches inside the watch player
    if (currentPath.startsWith("/watch/") && targetPath.startsWith("/watch/")) {
      return;
    }

    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }

    setState("loading");

    // Hard safety cap so a cancelled/aborted navigation never leaves the bar stuck
    safetyTimerRef.current = window.setTimeout(() => {
      safetyTimerRef.current = null;
      setState("idle");
    }, 6000);
  };

  // Detect internal link clicks immediately on pointer click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      const link = (e.target as Element | null)?.closest?.(
        "a[href]"
      ) as HTMLAnchorElement | null;
      if (!link) return;
      if (link.target === "_blank" || link.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(link.getAttribute("href") ?? "", window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      startProgress(normalizePath(url.pathname));
    };

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Detect programmatic router.push / replace via Navigation API when supported
  useEffect(() => {
    if (typeof window === "undefined" || !("navigation" in window)) return;
    const onNavigate = (e: Event) => {
      const nav = e as unknown as {
        hashChange?: boolean;
        destination?: { url?: string };
      };
      if (nav.hashChange) return;
      try {
        const url = new URL(nav.destination?.url ?? "");
        if (url.origin !== window.location.origin) return;
        startProgress(normalizePath(url.pathname));
      } catch {
        return;
      }
    };
    const navigation = (window as unknown as { navigation?: EventTarget })
      .navigation;
    navigation?.addEventListener("navigate", onNavigate);
    return () => navigation?.removeEventListener("navigate", onNavigate);
  }, []);

  // Complete immediately when the new route commits
  useEffect(() => {
    const nextPath = normalizePath(pathname);
    activePathRef.current = nextPath;

    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }

    if (state === "loading") {
      setState("finishing");
      finishTimerRef.current = window.setTimeout(() => {
        finishTimerRef.current = null;
        setState("idle");
      }, 220);
    }

    return () => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
        finishTimerRef.current = null;
      }
    };
  }, [pathname]);

  if (state === "idle") return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 inset-x-0 z-[999999] h-[2.5px] pointer-events-none overflow-hidden"
    >
      <div
        className={
          state === "finishing"
            ? "h-full w-full transition-opacity duration-200 ease-out opacity-0"
            : "h-full w-full origin-left animate-nav-progress"
        }
        style={{
          background: `linear-gradient(90deg, ${accent}cc 0%, ${accent} 65%, #ffffff 100%)`,
          boxShadow: `0 0 12px ${accent}, 0 0 4px ${accent}`,
        }}
      />
    </div>
  );
}
