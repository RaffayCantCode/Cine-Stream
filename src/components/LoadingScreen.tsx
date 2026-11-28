"use client";

import { useTheme } from "@/context/ThemeContext";
import { getTheme } from "@/lib/themes";

/**
 * Theme-aware branded loading screen.
 *
 * Rendered by the client-side `NavigationLoader` (every link/router
 * navigation), so every page switch shows the same themed logo animation
 * and never flashes the default palette.
 */
export function LoadingScreen() {
  const { theme } = useTheme();
  const accent = getTheme(theme).accent;

  return (
    <div className="fixed inset-0 z-[999999] flex flex-col items-center justify-center bg-[#07090e] text-foreground p-6 select-none">
      {/* Theme-tinted ambient glow */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(circle at center, ${accent}18 0%, transparent 65%)`,
        }}
      />

      <div className="relative flex flex-col items-center gap-6">
        {/* Animated logo */}
        <div className="relative w-24 h-24">
          {/* Pulsing theme ring */}
          <div
            className="absolute inset-0 rounded-[26px]"
            style={{
              boxShadow: `0 0 0 2px ${accent}33, 0 0 56px ${accent}4d`,
              animation: "loader-ring-pulse 2.2s ease-in-out infinite",
            }}
          />

          {/* Logo mark */}
          <img
            src="/logo-icon.svg?v=22"
            alt="CineStream"
            className="relative w-full h-full drop-shadow-lg"
            style={{
              animation: "loader-logo-in 0.7s ease-out both",
            }}
          />
        </div>

        {/* Text */}
        <div className="text-center space-y-2">
          <h2 className="font-black text-xl tracking-wider">
            <span className="text-foreground">CINE</span>
            <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
              STREAM
            </span>
          </h2>
          <p className="text-xs text-muted-foreground font-medium tracking-wide animate-pulse">
            Loading page...
          </p>
        </div>
      </div>
    </div>
  );
}
