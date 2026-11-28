"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTheme } from "@/context/ThemeContext";
import { getTheme } from "@/lib/themes";

const normalizePath = (p: string) => p.replace(/\/+$/, "") || "/";
const isWatchRoute = (p: string) => p === "/watch" || p.startsWith("/watch/");

/**
 * Subscription-grade instant navigation indicator.
 *
 * Renders a sleek, GPU-composited top accent progress bar while a route
 * transition is in flight, completes immediately on route commit, and never
 * renders or lingers on `/watch/*` media player pages.
 */
export function NavigationLoader() {
  const pathname = usePathname();
  const { theme } = useTheme();
  const accent = getTheme(theme).accent;

  const [state, setState] = useState<"idle" | "loading" | "finishing">("idle");
  const stateRef = useRef<"idle" | "loading" | "finishing">("idle");
  const finishTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const activePathRef = useRef(normalizePath(pathname));

  const setBarState = (next: "idle" | "loading" | "finishing") => {
    stateRef.current = next;
    setState(next);
  };

  const clearTimers = () => {
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  };

  const startProgress = (targetPath: string) => {
    const currentPath = activePathRef.current;
    if (targetPath === currentPath) return;
    // Never show the progress bar when entering or switching within media player pages
    if (isWatchRoute(targetPath) || isWatchRoute(currentPath)) {
      clearTimers();
      setBarState("idle");
      return;
    }

    clearTimers();
    setBarState("loading");

    // Hard safety cap so an aborted navigation never leaves the bar stuck
    safetyTimerRef.current = window.setTimeout(() => {
      safetyTimerRef.current = null;
      setBarState("idle");
    }, 4500);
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

  // Complete immediately when the new route commits, and unconditionally clear on /watch/*
  useEffect(() => {
    const nextPath = normalizePath(pathname);
    activePathRef.current = nextPath;

    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }

    if (isWatchRoute(nextPath)) {
      clearTimers();
      if (stateRef.current !== "idle") {
        setBarState("idle");
      }
      return;
    }

    if (stateRef.current === "loading") {
      setBarState("finishing");
      finishTimerRef.current = window.setTimeout(() => {
        finishTimerRef.current = null;
        setBarState("idle");
      }, 200);
    }

    return () => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
        finishTimerRef.current = null;
      }
    };
  }, [pathname]);

  if (state === "idle" || isWatchRoute(normalizePath(pathname))) return null;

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
