"use client";

import { Download, Mic2 } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { useAppInstallation } from "@/hooks/useAppInstallation";
import { useLanguage } from "@/contexts/LanguageContext";
import { rememberInstallGuide } from "@/lib/browser/install-guide";
import styles from "./Hero.module.css";

const InstallAppModal = dynamic(() => import("@/components/studio/InstallAppModal").then(mod => mod.InstallAppModal));

export function InstallStudioButton() {
  const router = useRouter();
  const installation = useAppInstallation();
  const { lang } = useLanguage();
  const isEn = lang === "en";
  const [showGuide, setShowGuide] = useState(false);
  const [guideWasOpened, setGuideWasOpened] = useState(false);

  const openGuide = () => {
    setGuideWasOpened(true);
    setShowGuide(true);
  };

  if (installation.isInstalled) {
    return (
      <button
        type="button"
        onClick={() => router.push('/studio')}
        aria-label={isEn ? "Open RGODBEAT Studio" : "Abrir RGODBEAT Studio"}
        className={`${styles.action} ${styles.installActionButton}`}
      >
        <Mic2 aria-hidden="true" size={18} />
        <span>{isEn ? "OPEN STUDIO" : "ABRIR STUDIO"}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          // Browsers that support a native prompt require it to be called
          // directly from this user gesture. Apple browsers show the guide.
          if (installation.canInstall) {
            void installation.requestInstall().then(outcome => {
              if (outcome === 'accepted') {
                rememberInstallGuide();
                router.push('/studio');
              } else if (outcome === 'dismissed' || outcome === 'error') {
                openGuide();
              }
            });
          } else {
            openGuide();
          }
        }}
        disabled={installation.isPrompting}
        aria-label={isEn ? "Install RGODBEAT Studio" : "Instalar RGODBEAT Studio"}
        className={`${styles.action} ${styles.installActionButton}`}
      >
        <Download aria-hidden="true" size={18} />
        <span>
          {installation.isPrompting
            ? (isEn ? "CONFIRM INSTALL" : "CONFIRMA INSTALACIÓN")
            : (isEn ? "INSTALL STUDIO" : "INSTALAR STUDIO")}
        </span>
      </button>
      {guideWasOpened && (
        <InstallAppModal
          isOpen={showGuide}
          onClose={() => setShowGuide(false)}
        />
      )}
    </>
  );
}
