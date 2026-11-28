"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Theme-aware page transition wrapper.
 *
 * Every route change (client navigation, browser back/forward, hard loads)
 * remounts this template, so the enter animation below plays consistently
 * and smoothly fades + slides the incoming page in over the active theme's
 * background. No hardcoded colors — everything resolves through the theme.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (typeof window !== "undefined") {
      if ("scrollRestoration" in window.history) {
        window.history.scrollRestoration = "manual";
      }
      window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  }, [pathname, searchParams]);

  return (
    <div
      onAnimationEnd={() => {
        /* The incoming page is now fully painted — lets the NavigationLoader
           end its screen exactly when the page is ready. */
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("sv:route-enter-complete"));
        }
      }}
      className="flex-1 flex flex-col min-h-[100dvh] animate-route-enter"
    >
      {children}
    </div>
  );
}
