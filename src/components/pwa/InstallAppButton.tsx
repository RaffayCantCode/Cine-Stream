"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Download } from "lucide-react";
import { cn } from "@/lib/utils";

const InstallAppModal = dynamic(
  () => import("./InstallAppModal").then((m) => m.InstallAppModal),
  { ssr: false }
);

interface InstallAppButtonProps {
  compact?: boolean;
  className?: string;
}

export function InstallAppButton({ compact = false, className }: InstallAppButtonProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Check if app is already running in standalone PWA / installed app mode
    const checkStandalone = () => {
      const isStandaloneMode =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: window-controls-overlay)").matches ||
        window.matchMedia("(display-mode: minimal-ui)").matches ||
        (window.navigator as any).standalone === true ||
        document.referrer.includes("android-app://");

      let isStored = false;
      try {
        isStored =
          sessionStorage.getItem("cine_stream_standalone") === "true" ||
          localStorage.getItem("cine_stream_installed") === "true";
      } catch {}

      if (isStandaloneMode || isStored) {
        try {
          sessionStorage.setItem("cine_stream_standalone", "true");
        } catch {}
        setIsStandalone(true);
      }
    };

    checkStandalone();

    // Check if browser recognizes app as installed
    if (typeof navigator !== "undefined" && "getInstalledRelatedApps" in navigator) {
      (navigator as any)
        .getInstalledRelatedApps()
        .then((apps: any[]) => {
          if (Array.isArray(apps) && apps.length > 0) {
            setIsStandalone(true);
            try {
              sessionStorage.setItem("cine_stream_standalone", "true");
              localStorage.setItem("cine_stream_installed", "true");
            } catch {}
          }
        })
        .catch(() => {});
    }

    const mqlStandalone = window.matchMedia("(display-mode: standalone)");
    const mqlWco = window.matchMedia("(display-mode: window-controls-overlay)");
    const mqlMinimal = window.matchMedia("(display-mode: minimal-ui)");
    const mqlFullscreen = window.matchMedia("(display-mode: fullscreen)");

    if (mqlStandalone?.addEventListener) mqlStandalone.addEventListener("change", checkStandalone);
    if (mqlWco?.addEventListener) mqlWco.addEventListener("change", checkStandalone);
    if (mqlMinimal?.addEventListener) mqlMinimal.addEventListener("change", checkStandalone);
    if (mqlFullscreen?.addEventListener) mqlFullscreen.addEventListener("change", checkStandalone);
    window.addEventListener("fullscreenchange", checkStandalone);

    // Listen for beforeinstallprompt event on Chrome/Edge/Brave/Android
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);

    // Listen for appinstalled event
    const handleAppInstalled = () => {
      setIsStandalone(true);
      try {
        sessionStorage.setItem("cine_stream_standalone", "true");
        localStorage.setItem("cine_stream_installed", "true");
      } catch {}
      setDeferredPrompt(null);
    };

    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      if (mqlStandalone?.removeEventListener) mqlStandalone.removeEventListener("change", checkStandalone);
      if (mqlWco?.removeEventListener) mqlWco.removeEventListener("change", checkStandalone);
      if (mqlMinimal?.removeEventListener) mqlMinimal.removeEventListener("change", checkStandalone);
      if (mqlFullscreen?.removeEventListener) mqlFullscreen.removeEventListener("change", checkStandalone);
      window.removeEventListener("fullscreenchange", checkStandalone);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choiceResult = await deferredPrompt.userChoice;
        if (choiceResult.outcome === "accepted") {
          setIsStandalone(true);
          try {
            sessionStorage.setItem("cine_stream_standalone", "true");
            localStorage.setItem("cine_stream_installed", "true");
          } catch {}
        }
        setDeferredPrompt(null);
      } catch (err) {
        console.warn("Install prompt failed, falling back to modal:", err);
        setModalOpen(true);
      }
    } else {
      setModalOpen(true);
    }
  };

  // If already installed and opened as a desktop/mobile app, completely hide the button
  if (isStandalone) {
    return null;
  }

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={handleInstallClick}
          className={cn(
            "p-1.5 sm:p-2 text-primary hover:text-primary hover:bg-primary/10 rounded-xl transition-all touch-manipulation cursor-pointer flex items-center gap-1 text-xs font-bold",
            className
          )}
          title="Download App"
          aria-label="Download App"
        >
          <Download className="w-4 h-4 text-primary" />
        </button>
      ) : (
        <div className={cn("px-3 py-1", className)}>
          <button
            type="button"
            onClick={handleInstallClick}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] hover:border-primary/40 text-white/80 hover:text-white font-bold text-xs transition-all group cursor-pointer"
          >
            <Download className="w-4 h-4 text-primary group-hover:scale-110 transition-transform shrink-0" />
            <span className="truncate">Download App</span>
          </button>
        </div>
      )}

      {modalOpen && (
        <InstallAppModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onInstallDesktop={handleInstallClick}
          canPromptDesktop={Boolean(deferredPrompt)}
        />
      )}
    </>
  );
}
