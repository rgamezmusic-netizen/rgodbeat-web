import Image from "next/image";
import Link from 'next/link';
import React, { useRef, useState, useEffect } from 'react';
import type { CloudProjectSlotInfo } from '@/lib/studio/cloudProject';
import { useStudioI18n } from '@/lib/studio/i18n';
import {
  Layers,
  Disc3,
  Undo2,
  Redo2,
  Smartphone,
  Cloud,
  Plus,
  Loader2,
  FolderOpen,
  Save,
  FolderKanban,
  LogOut,
  ChevronDown,
  Music,
  User,
  Settings,
  Globe,
} from 'lucide-react';

interface TopBarProps {
  onOpenLoadBeat: () => void;
  onExport: () => void;
  isExporting: boolean;
  countInEnabled: boolean;
  onToggleCountIn: () => void;
  hasRecordings: boolean;
  isRecording: boolean;
  activeView: 'studio' | 'editor';
  onChangeView: (view: 'studio' | 'editor') => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  undoCount?: number;
  redoCount?: number;
  currentBeatTitle?: string;
  currentBeatBpm?: number;
  accessStatus?: {
    isDemo: boolean;
    isLoggedIn?: boolean;
    hasActivePass: boolean;
    daysRemaining: number;
    email?: string | null;
    name?: string;
  };
  onOpenUnlockModal?: () => void;
  onLogout?: () => void;
  onOpenInstallModal?: () => void;
  onOpenSettings?: () => void;
  projectMenuTriggerRef?: React.Ref<HTMLButtonElement>;
  onSaveCloudProject?: () => void;
  onLoadCloudProject?: () => void;
  onOpenCloudGallery?: () => void;
  onLoadPreviousCloudProject?: () => void;
  onNewProject?: () => void;
  onSaveDeviceProject?: () => void;
  onLoadDeviceProject?: (file: File) => void;
  isSavingDevice?: boolean;
  isSavingCloud?: boolean;
  isLoadingCloud?: boolean;
  hasCloudProject?: boolean;
  hasPreviousCloudProject?: boolean;
  cloudSlots?: CloudProjectSlotInfo[];
  onSaveAndExit?: () => void;
  isSavingAndExiting?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenLoadBeat,
  hasRecordings,
  isRecording,
  activeView,
  onChangeView,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  currentBeatTitle,
  accessStatus,
  onOpenUnlockModal,
  onLogout,
  onOpenInstallModal,
  onOpenSettings,
  projectMenuTriggerRef,
  onSaveCloudProject,
  onOpenCloudGallery,
  onNewProject,
  onSaveDeviceProject,
  onLoadDeviceProject,
  isSavingDevice = false,
  isSavingCloud = false,
  isLoadingCloud = false,
  onSaveAndExit,
}) => {
  const { locale, toggleLocale, t } = useStudioI18n();
  const deviceFileInputRef = useRef<HTMLInputElement>(null);
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  // Close menus on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowProjectMenu(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setShowAccountMenu(false);
      }
    };
    if (showProjectMenu || showAccountMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showProjectMenu, showAccountMenu]);

  const isUserLoggedIn = Boolean(accessStatus?.isLoggedIn || accessStatus?.email);
  const isSuperAdmin = ['admin@rgodbeat.com', 'rgamezmusic@gmail.com', 'rgodbeat@gmail.com'].includes(
    accessStatus?.email?.toLowerCase() || ''
  );
  const daysText = isSuperAdmin
    ? t.topBar.vipPass
    : accessStatus?.daysRemaining && accessStatus.daysRemaining > 0
    ? `${accessStatus.daysRemaining} ${accessStatus.daysRemaining === 1 ? t.common.day : t.common.days}`
    : accessStatus?.hasActivePass
    ? t.topBar.activePass
    : t.topBar.connected;

  return (
    <>
      <header
        style={{ paddingTop: 'max(8px, calc(env(safe-area-inset-top, 0px) + 6px))' }}
        className="sticky top-0 z-30 flex flex-nowrap items-center justify-between w-full min-h-[52px] sm:min-h-[58px] px-2 sm:px-4 py-1.5 sm:py-2 bg-[#09090b]/95 backdrop-blur-md border-b border-zinc-800/80 gap-1 sm:gap-2 box-border"
      >
        {/* LEFT ZONE: Studio Logo */}
        <div className="flex items-center min-w-0 shrink-0">
          <Link
            href="/"
            onClick={(e) => {
              if (onSaveAndExit) {
                e.preventDefault();
                onSaveAndExit();
              }
            }}
            className="flex items-center group shrink-0 h-7 sm:h-9 px-0.5 rounded-lg hover:bg-white/[0.06] transition-all cursor-pointer"
            title="Guardar y volver a la tienda principal"
          >
            <Image
              width={1000}
              height={467}
              sizes="(min-width: 640px) 60px, 43px"
              loading="lazy"
              src="/images/rgodbeat-studio-logo.png"
              alt="RGodbeat Studio"
              style={{ aspectRatio: "1000 / 467" }}
              className="h-5 sm:h-7 w-auto max-w-[70px] xs:max-w-[85px] sm:max-w-[125px] object-contain filter brightness-125 drop-shadow-[0_0_10px_rgba(255,255,255,0.3)] group-hover:scale-105 transition-all duration-200"
            />
          </Link>
        </div>

        {/* CENTER ZONE: 4 Centered Buttons (View Switchers are LARGER in the center, Beat and Options symmetrical & square) */}
        <div className="flex items-center justify-center gap-1.5 sm:gap-3 flex-1 min-w-0 px-0.5 sm:px-2">
          {/* Button 1 (Opción Izquierda): Beat Selector (Mismo tamaño cuadrado que el de Opciones) */}
          <button
            type="button"
            onClick={onOpenLoadBeat}
            className="w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-xl bg-[#16141c] border border-[#a855f7]/35 hover:border-[#c084fc]/70 hover:bg-[#1e1a28] cursor-pointer transition-all shadow-sm shrink-0 active:scale-95"
            title={`Beat: ${currentBeatTitle || 'Beat actual'}. Clic para cambiar beat o cargar audio`}
          >
            <Music className="w-4 h-4 sm:w-5 sm:h-5 text-[#c084fc] shrink-0" />
          </button>

          {/* VIEW SWITCHER CLUSTER: MÁS GRANDE Y OCUPANDO EL CENTRO */}
          <div className="flex-1 max-w-[340px] sm:max-w-[440px] h-10 sm:h-11 flex items-center bg-[#16141c] p-1 rounded-2xl border border-[#a855f7]/35 shadow-inner gap-1 min-w-0">
            {/* Button 2: Ventana Principal (Grabador) */}
            <button
              type="button"
              onClick={() => onChangeView('studio')}
              aria-label="Grabador"
              className={`flex-1 h-full px-1 sm:px-4 flex items-center justify-center gap-1.5 sm:gap-2 rounded-xl text-xs sm:text-sm font-mono font-bold transition-all cursor-pointer min-w-0 ${
                activeView === 'studio'
                  ? 'bg-gradient-to-r from-[#a855f7] to-[#7c3aed] text-white shadow-md shadow-purple-500/30 font-black scale-[1.02]'
                  : 'text-white/70 hover:text-white hover:bg-white/[0.06]'
              }`}
              title="Ventana Principal: Grabador & Reproductor"
            >
              <Disc3 className="w-4 h-4 sm:w-4.5 sm:h-4.5 shrink-0" />
              <span className="hidden min-[480px]:inline font-bold whitespace-nowrap text-[11px] sm:text-xs">Grabador</span>
            </button>

            {/* Button 3: Ventana de Edición (Multitrack) */}
            <button
              type="button"
              onClick={() => onChangeView('editor')}
              aria-label="Edición"
              className={`flex-1 h-full px-1 sm:px-4 flex items-center justify-center gap-1.5 sm:gap-2 rounded-xl text-xs sm:text-sm font-mono font-bold transition-all cursor-pointer relative min-w-0 ${
                activeView === 'editor'
                  ? 'bg-gradient-to-r from-[#a855f7] to-[#7c3aed] text-white shadow-md shadow-purple-500/30 font-black scale-[1.02]'
                  : 'text-white/70 hover:text-white hover:bg-white/[0.06]'
              }`}
              title="Ventana de Edición: Multitrack & Tomas"
            >
              <Layers className="w-4 h-4 sm:w-4.5 sm:h-4.5 shrink-0" />
              <span className="hidden min-[480px]:inline font-bold whitespace-nowrap text-[11px] sm:text-xs">{t.topBar.edit}</span>
              {hasRecordings && (
                <span className="hidden sm:block w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              )}
            </button>
          </div>

          {/* Button 4 (Opción Derecha): Proyecto Dropdown (Mismo tamaño cuadrado que el de Beat) */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              ref={projectMenuTriggerRef}
              aria-expanded={showProjectMenu}
              aria-controls={showProjectMenu ? 'studio-project-menu' : undefined}
              onClick={() => setShowProjectMenu(!showProjectMenu)}
              className="w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-xl bg-[#16141c] border border-[#a855f7]/35 hover:border-[#c084fc]/70 hover:bg-[#1e1a28] text-white/80 hover:text-white transition-all shrink-0 cursor-pointer shadow-sm active:scale-95"
              title={t.topBar.projectOptions}
            >
              <FolderKanban className="w-4 h-4 sm:w-5 sm:h-5 text-[#c084fc] shrink-0" />
            </button>

            {/* Dropdown Menu Box */}
            {showProjectMenu && (
              <div id="studio-project-menu" className="absolute left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-auto sm:right-0 mt-2 w-56 max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain rounded-2xl bg-gradient-to-b from-[#16141c] to-[#0c0b0f] border border-[#a855f7]/35 shadow-[0_24px_60px_rgba(0,0,0,0.75)] z-50 p-2 space-y-1 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
                {/* Save Cloud */}
                {onSaveCloudProject && (
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      onSaveCloudProject();
                    }}
                    disabled={isSavingCloud}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono text-[#c084fc] hover:bg-[#a855f7]/15 transition-all text-left cursor-pointer"
                  >
                    {isSavingCloud ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#c084fc]" />
                    ) : (
                      <Cloud className="w-4 h-4 text-[#c084fc]" />
                    )}
                    <span>{isSavingCloud ? t.topBar.savingCloud : t.topBar.saveCloud}</span>
                  </button>
                )}

                {onOpenCloudGallery && <button
                  type="button"
                  onClick={() => { setShowProjectMenu(false); onOpenCloudGallery(); }}
                  disabled={isRecording || isLoadingCloud}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono text-emerald-300 hover:bg-emerald-500/15 transition-all text-left cursor-pointer disabled:opacity-40"
                ><FolderOpen className="w-4 h-4 shrink-0" /><span>{t.topBar.myProjects}</span></button>}

                <div className="h-[1px] bg-zinc-800 my-1" />

                {/* Save Local Device */}
                {onSaveDeviceProject && (
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      onSaveDeviceProject();
                    }}
                    disabled={isSavingDevice}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono text-zinc-300 hover:bg-zinc-800 transition-all text-left cursor-pointer"
                  >
                    <Save className="w-4 h-4 text-zinc-400" />
                    <span>{t.topBar.downloadFile}</span>
                  </button>
                )}

                {/* Load Local Device */}
                {onLoadDeviceProject && (
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      deviceFileInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono text-purple-300 hover:bg-purple-950/30 transition-all text-left cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4 text-purple-400" />
                    <span>{t.topBar.openFile}</span>
                  </button>
                )}

                {/* New Project */}
                {onNewProject && (
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      onNewProject();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono text-zinc-300 hover:bg-zinc-800 transition-all text-left cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-zinc-400" />
                    <span>{t.topBar.newProject}</span>
                  </button>
                )}

                <div className="h-[1px] bg-zinc-800 my-1" />

                {/* Install App */}
                {onOpenSettings && (
                  <button type="button" onClick={() => {
                    setShowProjectMenu(false);
                    onOpenSettings();
                  }} className="w-full min-h-11 flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono text-zinc-300 hover:bg-zinc-800 transition-all text-left cursor-pointer">
                    <Settings className="w-4 h-4 text-[#c084fc]" />
                    <span>{t.topBar.appSettings}</span>
                  </button>
                )}
                {onOpenInstallModal && (
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      onOpenInstallModal();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono text-zinc-300 hover:bg-zinc-800 transition-all text-left cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4 text-[#c084fc]" />
                    <span>{t.topBar.installApp}</span>
                  </button>
                )}

                {/* Exit */}
                {onSaveAndExit && (
                  <button
                    onClick={() => {
                      setShowProjectMenu(false);
                      onSaveAndExit();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono text-red-300 hover:bg-red-950/30 transition-all text-left cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-red-400" />
                    <span>{t.topBar.saveAndExit}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT ZONE: Login / Account Pill at Far Right */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Subtle Undo / Redo for quick correction (desktop only) */}
          <div className="hidden xl:flex items-center bg-zinc-900/90 p-0.5 rounded-lg border border-zinc-800 shrink-0">
            <button
              onClick={onUndo}
              disabled={!canUndo}
              className={`p-1.5 rounded-md text-xs transition-all ${
                canUndo ? 'text-[#c084fc] hover:bg-zinc-800 cursor-pointer' : 'text-zinc-600 opacity-40 cursor-not-allowed'
              }`}
              title="Deshacer (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onRedo}
              disabled={!canRedo}
              className={`p-1.5 rounded-md text-xs transition-all ${
                canRedo ? 'text-[#c084fc] hover:bg-zinc-800 cursor-pointer' : 'text-zinc-600 opacity-40 cursor-not-allowed'
              }`}
              title="Rehacer (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Hidden file input for opening .rgodbeat files */}
          {onLoadDeviceProject && (
            <input
              ref={deviceFileInputRef}
              type="file"
              accept=".rgodbeat,.json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onLoadDeviceProject(f);
                e.target.value = '';
              }}
            />
          )}

          {/* Recording Badge */}
          {isRecording && (
            <div className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-full bg-red-950/70 border border-red-500/50 text-red-400 text-xs font-mono animate-pulse shrink-0">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              <span className="font-bold text-[10px]">REC</span>
            </div>
          )}

          {/* Account / Login Pill Button (Shows Days Remaining & Prevents Multiple Logins) */}
          {isUserLoggedIn ? (
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setShowAccountMenu(!showAccountMenu)}
                className="flex items-center gap-1.5 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-mono font-medium bg-zinc-900 text-zinc-200 border border-emerald-500/40 hover:border-emerald-400 transition-all shrink-0 cursor-pointer shadow-sm active:scale-95"
                title={`Cuenta activa: ${accessStatus?.email || 'Conectado'} (${daysText})`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="text-[11px] sm:text-xs font-bold text-emerald-300 whitespace-nowrap">
                  {daysText}
                </span>
                <ChevronDown className="w-3 h-3 text-zinc-500 hidden sm:inline" />
              </button>

              {/* Account Dropdown Menu */}
              {showAccountMenu && (
                <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-gradient-to-b from-[#16141c] to-[#0c0b0f] border border-zinc-700/80 shadow-2xl z-50 p-3 space-y-3 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 font-bold text-xs shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-mono font-bold text-white truncate">
                        {accessStatus?.email || 'Usuario Conectado'}
                      </p>
                      <p className="text-[11px] font-mono text-emerald-400 flex items-center gap-1 font-semibold mt-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                        <span className="truncate">{daysText.includes(t.common.day) || daysText.includes(t.common.days) ? `${daysText} ${t.common.remaining}` : daysText}</span>
                      </p>
                    </div>
                  </div>

                  {onLogout && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAccountMenu(false);
                        onLogout();
                      }}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-mono font-bold bg-red-950/60 hover:bg-red-900/80 text-red-300 border border-red-500/40 hover:border-red-400 transition-all cursor-pointer shadow-sm active:scale-95"
                    >
                      <LogOut className="w-3.5 h-3.5 text-red-400" />
                      <span>{t.topBar.logout}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            onOpenUnlockModal && (
              <button
                type="button"
                onClick={onOpenUnlockModal}
                className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl text-xs font-mono font-bold bg-[#a855f7]/15 hover:bg-[#a855f7]/25 text-[#c084fc] border border-[#a855f7]/40 hover:border-[#a855f7] transition-all cursor-pointer shadow-sm active:scale-95 shrink-0"
                title={t.topBar.login}
              >
                <User className="w-3.5 h-3.5 text-[#c084fc]" />
                <span className="hidden xs:inline">{t.topBar.login}</span>
                <span className="xs:hidden">{t.topBar.login}</span>
              </button>
            )
          )}

          {/* Language Switcher ES | EN */}
          <button
            type="button"
            onClick={toggleLocale}
            className="flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-mono font-bold bg-zinc-900 border border-zinc-800 hover:border-[#a855f7]/50 text-zinc-300 hover:text-white transition-all shrink-0 cursor-pointer shadow-sm active:scale-95"
            title={locale === 'es' ? 'Switch to English' : 'Cambiar a Español'}
            aria-label={locale === 'es' ? 'Switch to English' : 'Cambiar a Español'}
          >
            <Globe className="w-3.5 h-3.5 text-[#c084fc] shrink-0" />
            <span className={locale === 'es' ? 'text-[#c084fc] font-black' : 'text-zinc-500'}>ES</span>
            <span className="text-zinc-650">/</span>
            <span className={locale === 'en' ? 'text-[#c084fc] font-black' : 'text-zinc-500'}>EN</span>
          </button>
        </div>
      </header>
    </>
  );
};
