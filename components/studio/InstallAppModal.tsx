"use client";

import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Download, Ellipsis, ExternalLink, Menu, MoreVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useModalFocus } from '@/hooks/useModalFocus';
import { useAppInstallation } from '@/hooks/useAppInstallation';
import { BROWSER_LABELS, OS_LABELS, type BrowserName, type DeviceOS } from '@/lib/browser/device';
import { getInstallGuide, rememberInstallGuide } from '@/lib/browser/install-guide';

interface InstallAppModalProps { isOpen: boolean; onClose: () => void; isFirstVisitWelcome?: boolean }

export function InstallAppModal({ isOpen, onClose }: InstallAppModalProps) {
  const device = useDeviceProfile();
  const installation = useAppInstallation();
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
        <div className="flex items-center gap-2"><Smartphone className="shrink-0 text-[#c084fc]" size={22} aria-hidden="true" /><h2 id="install-title" className="text-lg font-bold text-white">Instala RGodbeat Studio</h2></div>
        <button type="button" title="Cerrar" aria-label="Cerrar tutorial" disabled={installation.isPrompting} onClick={handleClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-white/10 disabled:opacity-40"><X size={22} /></button>
      </div>
      <p className="mt-1 text-xs text-[#c084fc]">{manual ? `${OS_LABELS[os]} · ${BROWSER_LABELS[browser]}` : device?.label || 'Detectando dispositivo…'}</p>
      {installation.isInstalled && <p className="mt-3 text-sm text-zinc-300">Studio ya está instalado o abierto como app.</p>}
      {!installation.isInstalled && <>
      {!quickInstall && <>{iosGuide ? <ol className="mt-3 overflow-hidden rounded-2xl border border-[#a855f7]/25 bg-[#a855f7]/5">
        {guide.steps.map((item, index) => <li key={item.title} className={`p-3 ${index > 0 ? 'border-t border-[#a855f7]/20' : ''}`}>
          <h3 className="flex items-center gap-2 text-xs font-bold text-white"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#a855f7] text-[11px] font-black text-black" aria-hidden="true">{index + 1}</span><span className="sr-only">{index + 1}. </span><span>{item.title}</span></h3>
          {index === 0 ? <div className="mt-2 flex items-center justify-between gap-1.5 rounded-xl border border-white/10 bg-zinc-950/90 px-2.5 py-2">
            <span className="truncate text-[11px] font-medium text-zinc-400">rgodbeat.com</span>
            <div className="flex items-center gap-1.5">
              {safariGuide && <>
                <span aria-label="Más opciones de Safari" className="flex h-9 w-11 items-center justify-center rounded-full border-2 border-[#a855f7] bg-[#a855f7]/15 text-[#c084fc] shadow-[0_0_12px_rgba(168,85,247,0.35)]"><Ellipsis size={22} aria-hidden="true" /></span>
                <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
              </>}
              <span className="flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#a855f7] bg-[#a855f7] px-2.5 text-xs font-extrabold text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]"><Share size={16} aria-hidden="true" />Compartir</span>
            </div>
          </div> : <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-2.5 py-2">
            <span className="flex items-center gap-2 text-xs font-bold text-white"><PlusSquare size={18} aria-hidden="true" className="shrink-0 text-[#c084fc]" />Añadir a inicio</span>
            <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
            <span className="rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-3 py-1.5 text-xs font-extrabold text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]">Añadir</span>
          </div>}
        </li>)}
      </ol> : <><div className="my-3 flex gap-2" aria-label={`Paso ${activeStep + 1} de ${guide.steps.length}`}>
        {guide.steps.map((_, index) => <span key={index} className={`h-1.5 flex-1 rounded-full ${index <= activeStep ? 'bg-[#a855f7]' : 'bg-white/10'}`} />)}
      </div>
      <div aria-live="polite" className="rounded-2xl border border-[#a855f7]/25 bg-[#a855f7]/5 p-3.5">
        <span className="text-[11px] font-bold text-[#c084fc]">PASO {activeStep + 1} / {guide.steps.length}</span>
        <h3 className="mt-1 text-sm font-bold text-white">{step.title}</h3>
        {browser === 'in-app' ? (
          activeStep === 0 ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="flex h-9 w-11 items-center justify-center rounded-lg border-2 border-[#a855f7] bg-[#a855f7]/15 text-[#c084fc]"><Ellipsis size={20} aria-hidden="true" /></span>
            <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
            <span className="flex h-9 items-center gap-1.5 rounded-lg bg-[#a855f7] px-3 text-xs font-extrabold text-black"><ExternalLink size={15} aria-hidden="true" />Abrir en navegador</span>
          </div> : <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-300">Safari / Chrome</span>
            <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
            <span className="rounded-lg bg-[#a855f7] px-3 py-1.5 text-xs font-extrabold text-black">Instalar App</span>
          </div>
        ) : activeStep === 0 ? (
          os === 'macos' && browser === 'safari' ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-xs font-bold text-white">Archivo / <Share size={13} className="inline" aria-hidden="true" /></span>
            <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
            <span className="rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-3 py-1.5 text-xs font-extrabold text-black">Añadir al Dock</span>
          </div> : os === 'android' && browser === 'samsung' ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-400">Barra inferior</span>
            <div className="flex items-center gap-2">
              <span className="flex h-9 items-center gap-1.5 rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-3 text-xs font-extrabold text-black"><Menu size={18} aria-hidden="true" />Menú</span>
            </div>
          </div> : os === 'android' && browser === 'edge' ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-400">Barra inferior</span>
            <span className="flex h-9 items-center gap-1.5 rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-3 text-xs font-extrabold text-black"><Ellipsis size={20} aria-hidden="true" />Menú</span>
          </div> : os === 'android' ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-400">rgodbeat.com</span>
            <span className="flex h-9 items-center gap-1 rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-2.5 text-xs font-extrabold text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]"><MoreVertical size={18} aria-hidden="true" />Menú</span>
          </div> : <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
            <span className="truncate text-xs font-medium text-zinc-400">rgodbeat.com</span>
            <div className="flex items-center gap-2">
              <span className="flex h-9 items-center gap-1.5 rounded-lg border-2 border-[#a855f7] bg-[#a855f7] px-2.5 text-xs font-extrabold text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]"><Download size={16} aria-hidden="true" />Instalar</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#a855f7]/60 bg-[#a855f7]/15 text-[#c084fc]"><MoreVertical size={18} aria-hidden="true" /></span>
            </div>
          </div>
        ) : activeStep === 1 ? <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
          <span className="flex items-center gap-2 text-xs font-bold text-white"><PlusSquare size={18} className="shrink-0 text-[#c084fc]" aria-hidden="true" />{os === 'android' && browser === 'samsung' ? 'Pantalla de inicio' : os === 'macos' && browser === 'safari' ? 'RGodbeat Studio' : 'Instalar / Añadir'}</span>
          <ArrowRight size={15} className="shrink-0 text-[#c084fc]" aria-hidden="true" />
          <span className="rounded-lg bg-[#a855f7] px-3 py-1.5 text-xs font-extrabold text-black">{os === 'macos' && browser === 'safari' ? 'Añadir' : 'Instalar'}</span>
        </div> : <div className="mt-2.5 flex items-center justify-center gap-3 rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#a855f7] bg-gradient-to-br from-amber-400 to-amber-500 text-xs font-black text-black shadow-[0_0_12px_rgba(168,85,247,0.35)]">RG</span>
          <span className="text-xs font-bold text-white">RGodbeat</span>
        </div>}
      </div></>}</>}
      <p role="status" className="mt-3 text-sm text-purple-200 empty:hidden">{installation.isPrompting ? 'Confirma en el aviso de tu navegador…' : installation.status === 'accepted' ? 'Instalación solicitada. El navegador confirmará cuando termine.' : installation.status === 'dismissed' ? 'Puedes instalarlo más tarde desde el menú del navegador.' : installation.status === 'error' ? 'No se pudo abrir la instalación. Sigue los pasos de tu navegador.' : ''}</p>
      {canPrompt && <button type="button" disabled={installation.isPrompting} onClick={() => setShowInstructions(value => !value)} className="mt-2 min-h-11 text-sm text-[#c084fc] underline">{showInstructions ? 'Usar instalación rápida' : 'Ver instrucciones'}</button>}
      <details className="mt-3 text-sm text-zinc-300">
        <summary className="min-h-11 cursor-pointer py-3">Más ayuda</summary>
        <div className="grid grid-cols-2 gap-3">
          <label className="min-w-0 text-xs">Sistema operativo<select aria-label="Sistema operativo" value={os} onChange={event => { setStepState({ key: '', step: 0 }); setOsOverride(event.target.value as DeviceOS); }} className="mt-1 w-full rounded-lg border border-white/20 bg-zinc-900 p-2 text-sm">{Object.entries(OS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="min-w-0 text-xs">Navegador<select aria-label="Navegador" value={browser} onChange={event => { setStepState({ key: '', step: 0 }); setBrowserOverride(event.target.value as BrowserName); }} className="mt-1 w-full rounded-lg border border-white/20 bg-zinc-900 p-2 text-sm">{Object.entries(BROWSER_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        </div>
        {manual && <button type="button" onClick={() => { setStepState({ key: '', step: 0 }); setOsOverride(null); setBrowserOverride(null); }} className="mt-2 py-2 text-[#c084fc] underline">Detectar automáticamente</button>}
      {guide.source && <a href={guide.source} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block py-2 text-xs text-zinc-400 underline">Ayuda oficial del navegador</a>}
      </details>
      </>}
      <div className="mt-2 flex gap-2">
        {!installation.isInstalled && !quickInstall && !iosGuide && activeStep > 0 && <button type="button" aria-label="Paso anterior" disabled={installation.isPrompting} onClick={() => setActiveStep(activeStep - 1)} className="min-h-11 rounded-xl bg-zinc-800 px-3 hover:bg-zinc-700"><ArrowLeft size={20} /></button>}
        <button type="button" disabled={installation.isPrompting} onClick={next} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#a855f7] px-3 py-3 text-sm font-bold text-black hover:bg-[#c084fc] disabled:opacity-50">{installation.isInstalled ? 'VOLVER AL STUDIO' : installation.isPrompting ? 'ESPERANDO CONFIRMACIÓN…' : quickInstall ? <><Download size={18} />INSTALAR AHORA →</> : iosGuide ? 'ENTENDIDO' : activeStep < lastStep ? 'SIGUIENTE →' : 'LISTO →'}</button>
      </div>
    </section>
  </div>, document.body);
}
