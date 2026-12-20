'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  COLLAB_STATUS_META,
  displayWorkTitle,
  type RgCollaboration,
  type RgCollabSealedRecord,
  type RgCollabSignature,
  type SignatureMode,
} from '@/lib/collaborations/types';
import { SignaturePad } from '@/components/collaborations/SignaturePad';
import { useLanguage } from '@/contexts/LanguageContext';

export function ProducerCollaborationDetailClient({ collaborationId }: { collaborationId: string }) {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [collab, setCollab] = useState<RgCollaboration | null>(null);
  const [signatures, setSignatures] = useState<RgCollabSignature[]>([]);
  const [sealed, setSealed] = useState<RgCollabSealedRecord | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [newInviteUrl, setNewInviteUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedReg, setCopiedReg] = useState(false);

  const [showChanges, setShowChanges] = useState(false);
  const [changeNotes, setChangeNotes] = useState('');

  const [signing, setSigning] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/account/collaborations/${collaborationId}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Colaboración no encontrada.');
        return;
      }
      setCollab(data.collaboration);
      setSignatures(data.signatures || []);
      setSealed(data.sealedRecord || null);
    } catch {
      setError('Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [collaborationId]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadDetail(), 0);
    return () => window.clearTimeout(t);
  }, [loadDetail]);

  async function runAction(action: string, notes?: string) {
    setBusy(action);
    setActionErr(null);
    try {
      const res = await fetch(`/api/account/collaborations/${collaborationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(notes ? { notes } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionErr(data.error || 'No se pudo completar la acción.');
        return;
      }
      if (data.inviteUrl) setNewInviteUrl(data.inviteUrl);
      if (action === 'request_changes') {
        setShowChanges(false);
        setChangeNotes('');
      }
      await loadDetail();
    } catch {
      setActionErr('Error de red.');
    } finally {
      setBusy(null);
    }
  }

  async function handleSign(payload: { signature_mode: SignatureMode; signature_data: string; consent_accepted: boolean }) {
    setSigning(true);
    setSignErr(null);
    try {
      const res = await fetch(`/api/account/collaborations/${collaborationId}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setSignErr(data.error || 'No se pudo registrar tu firma.');
        return;
      }
      await loadDetail();
    } catch {
      setSignErr('Error de red al firmar.');
    } finally {
      setSigning(false);
    }
  }

  async function handleCopyRegSheet() {
    if (!collab) return;
    const text = [
      `=== REGISTRY SPLIT SHEET (BMI / ASCAP / SYMPHONIC / MLC) ===`,
      `Work Title: ${displayWorkTitle(collab)}`,
      `Version: v${collab.agreement_version} (${collab.status.toUpperCase()})`,
      ``,
      `1) PRODUCER (${collab.rg_stage_name})`,
      `   Legal Name: ${collab.rg_legal_name}`,
      `   Email: ${collab.rg_contact_email}`,
      `   PRO: ${collab.rg_pro || 'Pending'} | IPI/CAE: ${collab.rg_ipi_cae || 'Pending'}`,
      `   Publisher: ${collab.rg_publisher || 'Self-Published'}`,
      `   Publishing: ${collab.rg_composition_split}% | Master: ${collab.rg_master_split}%`,
      ``,
      `2) COLLABORATOR (${collab.collab_stage_name || 'Pending'})`,
      `   Legal Name: ${collab.collab_legal_name || 'Pending'}`,
      `   Email: ${collab.collab_email || collab.collab_invited_email || 'Pending'}`,
      `   PRO: ${collab.collab_pro || 'None'} | IPI/CAE: ${collab.collab_ipi_cae || 'None'}`,
      `   Publisher: ${collab.collab_publisher || 'Self-Published'}`,
      `   Publishing: ${collab.collab_composition_split}% | Master: ${collab.collab_master_split}%`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReg(true);
      setTimeout(() => setCopiedReg(false), 2500);
    } catch { /* ignore */ }
  }

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs font-mono text-zinc-400">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>{isEn ? 'Loading…' : 'Cargando…'}</span>
      </div>
    );
  }

  if (error || !collab) {
    return <div className="rounded-2xl border border-red-500/30 bg-red-950/30 p-5 text-sm text-red-200">{error || 'No encontrada.'}</div>;
  }

  const meta = COLLAB_STATUS_META[collab.status];
  const isLocked = collab.status === 'signed';
  const producerSigned = signatures.some((s) => s.signer_role === 'admin');
  const collabSigned = signatures.some((s) => s.signer_role === 'collaborator');
  const canProducerSign = (collab.status === 'approved' || collab.status === 'partially_signed') && !producerSigned;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-extrabold text-white">{displayWorkTitle(collab)}</h1>
            <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-mono font-bold uppercase ${meta.badgeClass}`}>
              {meta.label}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-[11px] font-mono text-zinc-300">v{collab.agreement_version}</span>
          </div>
          <p className="text-xs text-zinc-400">{meta.description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyRegSheet()}
            className="px-3.5 py-2 rounded-full bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-200 text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedReg ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedReg ? (isEn ? 'Copied!' : '¡Copiado!') : (isEn ? 'Copy BMI / Symphonic' : 'Copiar BMI / Symphonic')}</span>
          </button>

          <a
            href={`/api/account/collaborations/${collab.id}/pdf${isLocked ? '' : '?draft=1'}`}
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-mono text-zinc-200 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-amber-300" />
            <span>{isLocked ? (isEn ? 'Final PDF' : 'PDF Final') : (isEn ? 'Preview Draft PDF' : 'Ver Borrador PDF')}</span>
          </a>

          {!isLocked && collab.status !== 'cancelled' && (
            <>
              {collab.status === 'pending_review' && (
                <>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void runAction('approve')}
                    className="px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-mono font-extrabold uppercase inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Approve' : 'Aprobar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowChanges(v => !v)}
                    className="px-3.5 py-2 rounded-full bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/40 text-orange-200 text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Request Changes' : 'Pedir Cambios'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  if (window.confirm(isEn ? 'Regenerate invite link? This invalidates the previous link.' : '¿Regenerar el link? El link anterior dejará de funcionar.')) {
                    void runAction('regenerate_link');
                  }
                }}
                className="px-3.5 py-2 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-mono text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isEn ? 'New Link' : 'Nuevo Link'}</span>
              </button>

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  if (window.confirm(isEn ? 'Cancel this collaboration?' : '¿Cancelar esta colaboración?')) {
                    void runAction('cancel');
                  }
                }}
                className="px-3.5 py-2 rounded-full bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>{isEn ? 'Cancel' : 'Cancelar'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {actionErr && <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-xs text-red-200">{actionErr}</div>}

      {newInviteUrl && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-4 space-y-2">
          <p className="text-xs font-mono font-bold text-emerald-300 uppercase">
            {isEn ? 'New Invite Link' : 'Nuevo Link Privado'}
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input readOnly value={newInviteUrl} className="flex-1 rounded-lg border border-white/15 bg-black/50 px-3 py-2 text-xs font-mono text-emerald-100" />
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(newInviteUrl);
                setCopiedUrl(true);
                setTimeout(() => setCopiedUrl(false), 2000);
              }}
              className="rounded-lg bg-emerald-400 px-4 py-2 text-xs font-mono font-bold text-black cursor-pointer"
            >
              {copiedUrl ? (isEn ? 'Copied!' : '¡Copiado!') : (isEn ? 'Copy' : 'Copiar')}
            </button>
          </div>
        </div>
      )}

      {showChanges && (
        <div className="rounded-2xl border border-orange-500/30 bg-orange-950/20 p-4 space-y-3">
          <textarea
            rows={2}
            value={changeNotes}
            onChange={e => setChangeNotes(e.target.value)}
            placeholder={isEn ? 'Explain what the collaborator should update…' : 'Indica qué debe corregir el colaborador…'}
            className="w-full rounded-lg border border-white/15 bg-black/40 p-3 text-sm text-white"
          />
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runAction('request_changes', changeNotes)}
            className="rounded-lg bg-orange-400 px-4 py-2 text-xs font-mono font-bold text-black cursor-pointer"
          >
            {isEn ? 'Send Back for Changes' : 'Enviar solicitud de cambios'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-white/10 bg-[#0e0e14] p-5 space-y-2 text-xs font-mono">
          <span className="text-[10px] uppercase tracking-widest text-purple-400 font-bold">PRODUCER</span>
          <p className="text-base font-bold text-white font-sans">{collab.rg_legal_name} ({collab.rg_stage_name})</p>
          <p className="text-zinc-400">{collab.rg_contact_email}</p>
          <p className="text-zinc-300">PRO: {collab.rg_pro || '—'} · IPI: {collab.rg_ipi_cae || '—'}</p>
          <p className="text-zinc-300">Publisher: {collab.rg_publisher || 'Self-Published'}</p>
          <p className="text-purple-300 font-bold pt-1">Publishing: {collab.rg_composition_split}% · Master: {collab.rg_master_split}%</p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0e0e14] p-5 space-y-2 text-xs font-mono">
          <span className="text-[10px] uppercase tracking-widest text-amber-400 font-bold">COLLABORATOR</span>
          <p className="text-base font-bold text-white font-sans">
            {collab.collab_legal_name || (isEn ? 'Pending submission' : 'Pendiente de completar')}
            {collab.collab_stage_name ? ` (${collab.collab_stage_name})` : ''}
          </p>
          <p className="text-zinc-400">{collab.collab_email || collab.collab_invited_email || '—'}</p>
          <p className="text-zinc-300">PRO: {collab.collab_pro || '—'} · IPI: {collab.collab_ipi_cae || '—'}</p>
          <p className="text-zinc-300">Publisher: {collab.collab_publisher || '—'}</p>
          <p className="text-amber-300 font-bold pt-1">Publishing: {collab.collab_composition_split}% · Master: {collab.collab_master_split}%</p>
        </div>
      </div>

      {canProducerSign && (
        <div className="rounded-2xl border border-purple-500/30 bg-[#0e0e14] p-5 space-y-4">
          <h2 className="text-base font-bold text-white">
            {isEn ? 'Sign Agreement (Producer)' : 'Firmar Acuerdo (Productor)'}
          </h2>
          <SignaturePad
            defaultLegalName={collab.rg_legal_name}
            agreementVersion={collab.agreement_version}
            submitting={signing}
            error={signErr}
            onSign={handleSign}
          />
        </div>
      )}

      {sealed && (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-5 space-y-2 text-xs font-mono">
          <div className="flex items-center gap-2 text-emerald-300 font-bold uppercase">
            <ShieldCheck className="w-4 h-4" />
            <span>{isEn ? 'Cryptographically Sealed (SHA-256)' : 'Sellado Criptográficamente (SHA-256)'}</span>
          </div>
          <p className="text-zinc-300">Verification ID: <strong className="text-white">{sealed.verification_id}</strong></p>
          <p className="text-zinc-400 break-all">SHA-256: {sealed.sha256_hash}</p>
          <p className="text-zinc-400">
            Producer: {producerSigned ? '✓ Signed' : 'Pending'} · Collaborator: {collabSigned ? '✓ Signed' : 'Pending'}
          </p>
        </div>
      )}
    </div>
  );
}
