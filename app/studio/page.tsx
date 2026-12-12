"use client";

import React, { useSyncExternalStore } from "react";
import { StudioApp } from "@/components/studio/StudioApp";
import { StudioI18nProvider } from "@/lib/studio/i18n";

const emptySubscribe = () => () => {};

export default function StudioPage() {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  return (
    <div
      className="min-h-screen bg-[var(--studio-bg)] text-white"
      style={{
        minHeight: "100dvh",
        backgroundColor: "var(--studio-bg, #08080a)",
        color: "#ffffff",
      }}
    >
      {mounted ? (
        <StudioI18nProvider>
          <StudioApp />
        </StudioI18nProvider>
      ) : (
        <div
          style={{
            minHeight: "100dvh",
            backgroundColor: "var(--studio-bg, #08080a)",
            color: "var(--studio-label, #c084fc)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "12px",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
            padding: "16px",
            textAlign: "center",
          }}
        >
          <span
            style={{
              fontSize: "12px",
              letterSpacing: "0.18em",
              fontWeight: 800,
              color: "var(--studio-label, #c084fc)",
              textTransform: "uppercase",
            }}
          >
            RGODBEAT STUDIO
          </span>
        </div>
      )}
    </div>
  );
}
