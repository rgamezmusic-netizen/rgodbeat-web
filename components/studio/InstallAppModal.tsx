"use client";

import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Download, Ellipsis, ExternalLink, Menu, MoreVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useModalFocus } from '@/hooks/useModalFocus';
import { useAppInstallation } from '@/hooks/useAppInstallation';
import { useLanguage } from '@/contexts/LanguageContext';
import { BROWSER_LABELS, OS_LABELS, type BrowserName, type DeviceOS } from '@/lib/browser/device';
import { getInstallGuide, rememberInstallGuide } from '@/lib/browser/install-guide';

const EN_STEP_TITLES: Record<string, string> = {
  'Abre RGodbeat Studio': 'Open RGodbeat Studio',
  'Confirma la instalación': 'Confirm installation',
  'Sal del navegador integrado': 'Leave the in-app browser',
  'Abre tu navegador habitual': 'Open your main browser',
  'Sigue la guía de ese navegador': 'Follow your browser guide',
  'Abre Compartir en Safari': 'Open Share in Safari',
  'Añadir a pantalla de inicio': 'Add to Home Screen',
  'Abre Compartir en Chrome': 'Open Share in Chrome',
  'Comprueba las acciones de iOS': 'Check iOS share actions',
  'Abre el menú de Chrome': 'Open Chrome menu',
  'Instala en Android': 'Install on Android',
  'Abre el menú de Firefox': 'Open Firefox menu',
  'Instala desde Firefox': 'Install from Firefox',
  'Abre Samsung Internet': 'Open Samsung Internet',
  'Añade la página al inicio': 'Add page to Home Screen',
  'Abre el menú de la página en Opera': 'Open Opera page menu',
  'Busca la opción de instalación': 'Find the Install option',
  'Añadir al Dock': 'Add to Dock',
  'Confirma el nombre': 'Confirm the name',
  'Abre desde el Dock': 'Open from the Dock',
  'Instala desde Firefox en Windows': 'Install from Firefox on Windows',
  'Crea la app de Firefox': 'Create the Firefox web app',
  'Firefox en este sistema': 'Firefox on this system',
  'Elige cómo abrir el Studio': 'Choose how to open Studio',
  'Conserva tus proyectos': 'Keep your projects safe',
  'Elige una guía compatible': 'Choose a supported browser',
  'Guarda antes de cambiar de navegador': 'Save before switching browsers',
};

function translateStepTitle(title: string, isEn: boolean): string {
  if (!isEn) return title;
  if (EN_STEP_TITLES[title]) return EN_STEP_TITLES[title];
  if (title.startsWith('Abre Compartir en ')) return `Open Share in ${title.slice('Abre Compartir en '.length)}`;
  if (title.startsWith('Abre el menú de ')) return `Open ${title.slice('Abre el menú de '.length)} menu`;
  if (title.startsWith('Instala desde ')) return `Install from ${title.slice('Instala desde '.length)}`;
  if (title.startsWith('Revisa las opciones de ')) return `Check ${title.slice('Revisa las opciones de '.length)} options`;
  return title;
}

interface InstallAppModalProps { isOpen: boolean; onClose: () => void; isFirstVisitWelcome?: boolean }

export function InstallAppModal({ isOpen, onClose }: InstallAppModalProps) {
  const device = useDeviceProfile();
  const installation = useAppInstallation();
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const [showInstructions, setShowInstructions] = useState(false);
  const [osOverride, setOsOverride] = useState<DeviceOS | null>(null);
  const [browserOverride, setBrowserOverride] = useState<BrowserName | null>(null);
  const os = osOverride ?? device?.os ?? 'unknown';
  const browser = browserOverride ?? device?.browser ?? 'unknown';
  const guideKey = `${os}:${browser}`;
  const [stepState, setStepState] = useState({ key: guideKey, step: 0 });
  const activeStep = stepState.key === guideKey ? stepState.step : 0;
  const setActiveStep = (step: number) => setStepState({ key: guideKey, step });
  const dialog = useRef<HTMLElement>(null);
  const handleClose = useCallback(() => {
    if (installation.isPrompting) return;
    rememberInstallGuide();
    setStepState({ key: '', step: 0 }); setShowInstructions(false); onClose();
  }, [onClose, installation.isPrompting]);
  useModalFocus(isOpen, dialog, handleClose);

  if (!isOpen || typeof document === 'undefined') return null;
  const guide = getInstallGuide(os, browser);
  const step = guide.steps[activeStep];
  const manual = osOverride !== null || browserOverride !== null;
  const canPrompt = installation.canInstall && !manual;
  const quickInstall = canPrompt && !showInstructions;
  const iosGuide = os === 'ios' && browser !== 'in-app';
  const safariGuide = iosGuide && browser === 'safari';
  const lastStep = guide.steps.length - 1;
  const next = () => {
    if (installation.isPrompting) return;
    if (installation.isInstalled) { handleClose(); return; }
    if (quickInstall) {
      void installation.requestInstall().then(outcome => {
        if (outcome === 'accepted') handleClose();
      });
      return;
    }
    if (!iosGuide && activeStep < lastStep) { setActiveStep(activeStep + 1); return; }
    handleClose();
  };
  return createPortal(<div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm" onClick={handleClose}>
    <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby="install-title" tabIndex={-1} onClick={event => event.stopPropagation()} className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl border border-white/15 bg-gradient-to-b from-[#16141c] to-[#0c0b0f] p-4 text-white shadow-2xl sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2"><Smartphone className="shrink-0 text-[#c084fc]" size={22} aria-hidden="true" /><h2 id="install-title" className="text-lg font-bold text-white">{isEn ? 'Install RGodbeat Studio' : 'Instala RGodbeat Studio'}</h2></div>
        <button type="button" title={isEn ? 'Close' : 'Cerrar'} aria-label={isEn ? 'Close tutorial' : 'Cerrar tutorial'} disabled={installation.isPrompting} onClick={handleClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-white/10 disabled:opacity-40"><X size={22} /></button>
      </div>
      <p className="mt-1 text-xs text-[#c084fc]">{manual ? `${OS_LABELS[os]} · ${BROWSER_LABELS[browser]}` : device?.label || (isEn ? 'Detecting device…' : 'Detectando dispositivo…')}</p>
      {installation.isInstalled && <p className="mt-3 text-sm text-zinc-300">{isEn ? 'Studio is already installed or running as an app.' : 'Studio ya está instalado o abierto como app.'}</p>}
      {!installation.isInstalled && <>
      {!quickInstall && <>{iosGuide ? <ol className="mt-3 overflow-hidden rounded-2xl border border-[#a855f7]/25 bg-[#a855f7]/5">
        {guide.steps.map((item, index) => <li key={item.title} className={`p-3 ${index > 0 ? 'border-t border-[#a855f7]/20' : ''}`}>
          <h3 className="flex items-center gap-2 text-xs font-bold text-white"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#a855f7] text-[11px] font-black text-black" aria-hidden="true">{index + 1}</span><span className="sr-only">{index + 1}. </span><span>{translateStepTitle(item.title, isEn)}</span></h3>
          {index === 0 ? <div className="mt-2 flex items-center justify-between gap-1.5 rounded-xl border border-white/10 bg-zinc-950/90 px-2.5 py-2">
            <span className="truncate text-[11px] font-medium text-zinc-400">rgodbeat.com</span>
            <div className="flex items-center gap-1.5">
              {safariGuide && <>
                <span aria-label={isEn ? 'More Safari options' : 'Más opciones de Safari'} className="flex h-9 w-11 items-center justify-center rounded-full border-2 border-[#a855f7] bg-[#a855f7]/15 text-[#c084fc] shadow-[0_0_12px_rgba(168,85,247,0.35)]"><Ellipsis size={22} aria-hidden="true" /></span>
                <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
              </>}
              <span className="flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#a855f7] bg-[#a855f7] px-2.5 text-xs font-extrabold text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]"><Share size={16} aria-hidden="true" />{isEn ? 'Share' : 'Compartir'}</span>
            </div>
          </div> : <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-2.5 py-2">
            <span className="flex items-center gap-2 text-xs font-bold text-white"><PlusSquare size={18} aria-hidden="true" className="shrink-0 text-[#c084fc]" />{isEn ? 'Add to Home' : 'Añadir a inicio'}</span>
            <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
            <span className="rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-3 py-1.5 text-xs font-extrabold text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]">{isEn ? 'Add' : 'Añadir'}</span>
          </div>}
        </li>)}
      </ol> : <><div className="my-3 flex gap-2" aria-label={isEn ? `Step ${activeStep + 1} of ${guide.steps.length}` : `Paso ${activeStep + 1} de ${guide.steps.length}`}>
        {guide.steps.map((_, index) => <span key={index} className={`h-1.5 flex-1 rounded-full ${index <= activeStep ? 'bg-[#a855f7]' : 'bg-white/10'}`} />)}
      </div>
      <div aria-live="polite" className="rounded-2xl border border-[#a855f7]/25 bg-[#a855f7]/5 p-3.5">
        <span className="text-[11px] font-bold text-[#c084fc]">{isEn ? 'STEP' : 'PASO'} {activeStep + 1} / {guide.steps.length}</span>
        <h3 className="mt-1 text-sm font-bold text-white">{translateStepTitle(step.title, isEn)}</h3>
        {browser === 'in-app' ? (
          activeStep === 0 ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="flex h-9 w-11 items-center justify-center rounded-lg border-2 border-[#a855f7] bg-[#a855f7]/15 text-[#c084fc]"><Ellipsis size={20} aria-hidden="true" /></span>
            <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
            <span className="flex h-9 items-center gap-1.5 rounded-lg bg-[#a855f7] px-3 text-xs font-extrabold text-black"><ExternalLink size={15} aria-hidden="true" />{isEn ? 'Open in browser' : 'Abrir en navegador'}</span>
          </div> : <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-300">Safari / Chrome</span>
            <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
            <span className="rounded-lg bg-[#a855f7] px-3 py-1.5 text-xs font-extrabold text-black">{isEn ? 'Install App' : 'Instalar App'}</span>
          </div>
        ) : activeStep === 0 ? (
          os === 'macos' && browser === 'safari' ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-xs font-bold text-white">{isEn ? 'File / ' : 'Archivo / '}<Share size={13} className="inline" aria-hidden="true" /></span>
            <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
            <span className="rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-3 py-1.5 text-xs font-extrabold text-black">{isEn ? 'Add to Dock' : 'Añadir al Dock'}</span>
          </div> : os === 'android' && browser === 'samsung' ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-400">{isEn ? 'Bottom bar' : 'Barra inferior'}</span>
            <div className="flex items-center gap-2">
              <span className="flex h-9 items-center gap-1.5 rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-3 text-xs font-extrabold text-black"><Menu size={18} aria-hidden="true" />{isEn ? 'Menu' : 'Menú'}</span>
            </div>
          </div> : os === 'android' && browser === 'edge' ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-400">{isEn ? 'Bottom bar' : 'Barra inferior'}</span>
            <span className="flex h-9 items-center gap-1.5 rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-3 text-xs font-extrabold text-black"><Ellipsis size={20} aria-hidden="true" />{isEn ? 'Menu' : 'Menú'}</span>
          </div> : os === 'android' ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-400">rgodbeat.com</span>
            <span className="flex h-9 items-center gap-1 rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-2.5 text-xs font-extrabold text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]"><MoreVertical size={18} aria-hidden="true" />{isEn ? 'Menu' : 'Menú'}</span>
          </div> : <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-400">rgodbeat.com</span>
            <div className="flex items-center gap-2">
              <span className="flex h-9 items-center gap-1.5 rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-2.5 text-xs font-extrabold text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]"><Download size={16} aria-hidden="true" />{isEn ? 'Install' : 'Instalar'}</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#a855f7]/60 bg-[#a855f7]/15 text-[#c084fc]"><MoreVertical size={18} aria-hidden="true" /></span>
            </div>
          </div>
        ) : activeStep === 1 ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
          <span className="flex items-center gap-2 text-xs font-bold text-white"><PlusSquare size={18} className="shrink-0 text-[#c084fc]" aria-hidden="true" />{os === 'android' && browser === 'samsung' ? (isEn ? 'Home screen' : 'Pantalla de inicio') : os === 'macos' && browser === 'safari' ? 'RGodbeat Studio' : (isEn ? 'Install / Add' : 'Instalar / Añadir')}</span>
          <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
          <span className="rounded-lg bg-[#a855f7] px-3 py-1.5 text-xs font-extrabold text-black">{os === 'macos' && browser === 'safari' ? (isEn ? 'Add' : 'Añadir') : (isEn ? 'Install' : 'Instalar')}</span>
        </div> : <div className="mt-2.5 flex items-center justify-center gap-3 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#a855f7] bg-gradient-to-br from-amber-400 to-amber-500 text-xs font-black text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]">RG</span>
          <span className="text-xs font-bold text-white">RGodbeat</span>
        </div>}
      </div></>}</>}
      <p role="status" className="mt-3 text-sm text-purple-200 empty:hidden">{installation.isPrompting ? (isEn ? 'Confirm in your browser prompt…' : 'Confirma en el aviso de tu navegador…') : installation.status === 'accepted' ? (isEn ? 'Installation requested. Your browser will confirm when ready.' : 'Instalación solicitada. El navegador confirmará cuando termine.') : installation.status === 'dismissed' ? (isEn ? 'You can install later from your browser menu.' : 'Puedes instalarlo más tarde desde el menú del navegador.') : installation.status === 'error' ? (isEn ? 'Could not open install prompt. Follow your browser steps.' : 'No se pudo abrir la instalación. Sigue los pasos de tu navegador.') : ''}</p>
      {canPrompt && <button type="button" disabled={installation.isPrompting} onClick={() => setShowInstructions(value => !value)} className="mt-2 min-h-11 text-sm text-[#c084fc] underline">{showInstructions ? (isEn ? 'Use quick install' : 'Usar instalación rápida') : (isEn ? 'View instructions' : 'Ver instrucciones')}</button>}
      <details className="mt-3 text-sm text-zinc-300">
        <summary className="min-h-11 cursor-pointer py-3">{isEn ? 'More help' : 'Más ayuda'}</summary>
        <div className="grid grid-cols-2 gap-3">
          <label className="min-w-0 text-xs">{isEn ? 'Operating system' : 'Sistema operativo'}<select aria-label={isEn ? 'Operating system' : 'Sistema operativo'} value={os} onChange={event => { setStepState({ key: '', step: 0 }); setOsOverride(event.target.value as DeviceOS); }} className="mt-1 w-full rounded-lg border border-white/20 bg-zinc-900 p-2 text-sm">{Object.entries(OS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="min-w-0 text-xs">{isEn ? 'Browser' : 'Navegador'}<select aria-label={isEn ? 'Browser' : 'Navegador'} value={browser} onChange={event => { setStepState({ key: '', step: 0 }); setBrowserOverride(event.target.value as BrowserName); }} className="mt-1 w-full rounded-lg border border-white/20 bg-zinc-900 p-2 text-sm">{Object.entries(BROWSER_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        </div>
        {manual && <button type="button" onClick={() => { setStepState({ key: '', step: 0 }); setOsOverride(null); setBrowserOverride(null); }} className="mt-2 py-2 text-[#c084fc] underline">{isEn ? 'Auto-detect' : 'Detectar automáticamente'}</button>}
      {guide.source && <a href={guide.source} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block py-2 text-xs text-zinc-400 underline">{isEn ? 'Official browser help' : 'Ayuda oficial del navegador'}</a>}
      </details>
      </>}
      <div className="mt-2 flex gap-2">
        {!installation.isInstalled && !quickInstall && !iosGuide && activeStep > 0 && <button type="button" aria-label={isEn ? 'Previous step' : 'Paso anterior'} disabled={installation.isPrompting} onClick={() => setActiveStep(activeStep - 1)} className="min-h-11 rounded-xl bg-zinc-800 px-3 hover:bg-zinc-700"><ArrowLeft size={20} /></button>}
        <button type="button" disabled={installation.isPrompting} onClick={next} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#a855f7] px-3 py-3 text-sm font-bold text-black hover:bg-[#c084fc] disabled:opacity-50">{installation.isInstalled ? (isEn ? 'BACK TO STUDIO' : 'VOLVER AL STUDIO') : installation.isPrompting ? (isEn ? 'WAITING FOR CONFIRMATION…' : 'ESPERANDO CONFIRMACIÓN…') : quickInstall ? <><Download size={18} />{isEn ? 'INSTALL NOW →' : 'INSTALAR AHORA →'}</> : iosGuide ? (isEn ? 'GOT IT' : 'ENTENDIDO') : activeStep < lastStep ? (isEn ? 'NEXT →' : 'SIGUIENTE →') : (isEn ? 'DONE →' : 'LISTO →')}</button>
      </div>
    </section>
  </div>, document.body);
}
