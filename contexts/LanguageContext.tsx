"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { applyLanguageToSubtree } from "@/lib/i18n/domTranslator";

export type RgLang = "es" | "en";

interface LanguageContextValue {
  lang: RgLang;
  setLang: (next: RgLang) => void;
  hasChosen: boolean;
}

const STORAGE_KEY = "rg_lang";

const LanguageContext = createContext<LanguageContextValue>({
  lang: "es",
  setLang: () => {},
  hasChosen: true,
});

function readStoredLang(): RgLang | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "es") return stored;
  } catch {
    // Ignore storage restriction
  }
  return null;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<RgLang>("es");
  const [hasChosen, setHasChosen] = useState<boolean>(true);
  const pathname = usePathname() || "";

  useEffect(() => {
    const id = setTimeout(() => {
      const saved = readStoredLang();
      if (saved) {
        setLangState(saved);
        setHasChosen(true);
        document.documentElement.lang = saved;
      } else {
        const browserLang = navigator.language?.toLowerCase().startsWith("en") ? "en" : "es";
        setLangState(browserLang);
        setHasChosen(false);
        document.documentElement.lang = browserLang;
      }
    }, 0);
    return () => clearTimeout(id);
  }, []);

  // Keep entire app DOM synchronized with selected language (Home, Beats, Rooms, Account, Services, Collaborations)
  // Note: /studio uses its own native StudioI18nProvider synced directly via rg_lang + rg-lang-change!
  useEffect(() => {
    if (typeof document === "undefined" || !document.body) return;
    if (pathname.startsWith("/admin") || pathname.startsWith("/studio")) return;

    applyLanguageToSubtree(document.body, lang);

    let scheduled = false;
    const pendingNodes = new Set<Node>();

    const flush = () => {
      scheduled = false;
      for (const node of pendingNodes) {
        if (node.isConnected) {
          applyLanguageToSubtree(node, lang);
        }
      }
      pendingNodes.clear();
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "characterData" && m.target) {
          pendingNodes.add(m.target);
        } else if (m.type === "childList") {
          for (const added of m.addedNodes) {
            pendingNodes.add(added);
          }
        }
      }
      if (!scheduled && pendingNodes.size > 0) {
        scheduled = true;
        requestAnimationFrame(flush);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => observer.disconnect();
  }, [lang, pathname]);

  // Listen for language changes triggered from inside Studio
  useEffect(() => {
    const onGlobalChange = () => {
      const saved = readStoredLang();
      if (saved) setLangState(saved);
    };
    window.addEventListener("rg-lang-change", onGlobalChange);
    return () => window.removeEventListener("rg-lang-change", onGlobalChange);
  }, []);

  const setLang = useCallback((next: RgLang) => {
    setLangState(next);
    setHasChosen(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      window.localStorage.setItem("rgodbeat_studio_lang", next);
      document.cookie = `${STORAGE_KEY}=${next}; path=/; max-age=31536000; SameSite=Lax`;
      document.documentElement.lang = next;
      window.dispatchEvent(new Event("rg-lang-change"));
    } catch {
      // Ignore storage error
    }
  }, []);

  return (
    <LanguageContext.Provider value={{ lang, setLang, hasChosen }}>
      {children}
      <LanguageWelcomeScreen />
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

function LanguageWelcomeScreen() {
  const { hasChosen, setLang } = useLanguage();
  const pathname = usePathname() || "";

  // Never interrupt OBS overlays, Admin CMS, or public verification links
  if (
    hasChosen ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/rooms/overlay") ||
    pathname.startsWith("/collaborations/verify")
  ) {
    return null;
  }

  return (
    <div
      data-no-translate="true"
      className="fixed inset-0 z-[95] flex items-center justify-center p-6 bg-[#07070a]/96 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label="Choose your language"
    >
      {/* Subtle Ambient Glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[380px] h-[380px] rounded-full bg-purple-600/20 blur-[110px]" />
      </div>

      <div className="relative w-full max-w-sm rounded-3xl bg-[#100f17]/90 border border-white/[0.1] p-8 text-center space-y-7 shadow-[0_32px_100px_rgba(0,0,0,0.95)]">
        <div className="flex flex-col items-center space-y-3">
          <Image
            src="/images/rgodbeat-logo.png"
            alt="RGodbeat"
            width={180}
            height={63}
            priority
            className="h-12 w-auto object-contain"
          />
          <p className="text-[11px] font-mono uppercase tracking-[0.24em] text-zinc-400">
            Select Language · Elige Idioma
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setLang("en")}
            className="min-h-[52px] rounded-2xl bg-white/[0.06] hover:bg-purple-600 border border-white/[0.12] hover:border-purple-400 text-sm font-extrabold tracking-wide text-white transition-all cursor-pointer active:scale-[0.97]"
          >
            English
          </button>
          <button
            type="button"
            onClick={() => setLang("es")}
            className="min-h-[52px] rounded-2xl bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-sm font-extrabold tracking-wide text-white shadow-[0_0_28px_rgba(168,85,247,0.45)] transition-all cursor-pointer active:scale-[0.97]"
          >
            Español
          </button>
        </div>
      </div>
    </div>
  );
}
