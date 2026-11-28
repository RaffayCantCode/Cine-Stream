"use client";

import { useEffect, useState } from "react";
import { useTheme } from "@/context/ThemeContext";

interface AmbientBackdropGlowProps {
  backdropUrl?: string | null;
  opacity?: number;
  overlayClassName?: string;
}

export function AmbientBackdropGlow({
  backdropUrl,
  opacity = 0.78,
  overlayClassName = "bg-[#07080d]/25",
}: AmbientBackdropGlowProps) {
  let activeTheme = "global";
  try {
    const themeContext = useTheme();
    if (themeContext?.theme) activeTheme = themeContext.theme;
  } catch {}

  const lowResBackdropUrl = backdropUrl
    ? backdropUrl.replace(/\/t\/p\/(original|w1280|w780|w500)\//, "/t/p/w300/")
    : null;

  const [ambientBackdrop, setAmbientBackdrop] = useState<{
    current: string | null;
    previous: string | null;
  }>({
    current: lowResBackdropUrl,
    previous: null,
  });

  useEffect(() => {
    if (lowResBackdropUrl && lowResBackdropUrl !== ambientBackdrop.current) {
      setAmbientBackdrop((prev) => ({
        current: lowResBackdropUrl,
        previous: prev.current,
      }));
      const t = setTimeout(() => {
        setAmbientBackdrop((prev) => ({ ...prev, previous: null }));
      }, 1100);
      return () => clearTimeout(t);
    }
  }, [lowResBackdropUrl, ambientBackdrop.current]);

  // Dynamic ambient backdrop is ONLY active for the "global" theme!
  if (activeTheme !== "global") {
    return null;
  }

  if (!ambientBackdrop.current && !ambientBackdrop.previous) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
      aria-hidden="true"
      style={{
        transform: "translate3d(0, 0, 0)",
        contain: "strict",
        backfaceVisibility: "hidden",
      }}
    >
      {ambientBackdrop.previous && (
        <img
          src={ambientBackdrop.previous}
          alt=""
          decoding="async"
          className="absolute top-0 left-0 w-[25%] h-[25%] origin-top-left object-cover blur-[16px] opacity-0 scale-[4.5] saturate-[2.0] brightness-[1.02] transition-opacity duration-1000 ease-in-out pointer-events-none"
          style={{ backfaceVisibility: "hidden" }}
          aria-hidden
        />
      )}
      {ambientBackdrop.current && (
        <img
          key={ambientBackdrop.current}
          src={ambientBackdrop.current}
          alt=""
          decoding="async"
          style={{ opacity, backfaceVisibility: "hidden" }}
          className="absolute top-0 left-0 w-[25%] h-[25%] origin-top-left object-cover blur-[16px] scale-[4.5] saturate-[2.0] brightness-[1.02] transition-opacity duration-1000 ease-in-out pointer-events-none animate-in fade-in duration-1000"
          aria-hidden
        />
      )}
      {/* Subtle overlay allowing light and vibrant banner colors to authentically shine through */}
      <div className={`absolute inset-0 ${overlayClassName} transition-colors duration-1000`} />
    </div>
  );
}
