'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Check, Copy, Download, FileSignature, Loader2, Plus, Trash2, X } from 'lucide-react';
import {
  COLLAB_STATUS_META,
  displayWorkTitle,
  type CoCollaboratorEntry,
  type RgCollaboration,
} from '@/lib/collaborations/types';
import { useLanguage } from '@/contexts/LanguageContext';

interface BeatOption {
  id: string;
  title: string;
  bpm: number | null;
  musical_key: string | null;
}

function csvCell(v: string | number | null | undefined): string {
  const str = String(v ?? '');
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function ProducerCollaborationsClient() {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const [loading, setLoading] = useState(true);
  const [collabs, setCollabs] = useState<RgCollaboration[]>([]);
  const [beats, setBeats] = useState<BeatOption[]>([]);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [linkedBeatId, setLinkedBeatId] = useState('');
  const [workingTitle, setWorkingTitle] = useState('');
  const [titleIsTbd, setTitleIsTbd] = useState(false);
  const [isPreexisting, setIsPreexisting] = useState(true);
  const [rgComp, setRgComp] = useState(50);
  const [rgMaster, setRgMaster] = useState(50);
  const [coCollabs, setCoCollabs] = useState<CoCollaboratorEntry[]>([]);
  const [invitedEmail, setInvitedEmail] = useState('');
  const [sendEmail, setSendEmail] = useState(false);
  const [customTerms, setCustomTerms] = useState('');
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  const [newInviteUrl, setNewInviteUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadList = useCallback(async () => {
    try {
      const res = await fetch('/api/account/collaborations', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'No se pudieron cargar las colaboraciones.');
        return;
      }
      setCollabs(data.collaborations || []);
      setBeats(data.beats || []);
      setEmailConfigured(Boolean(data.emailConfigured));
    } catch {
      setError('Error de conexión al cargar colaboraciones.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadList(), 0);
    return () => window.clearTimeout(t);
  }, [loadList]);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateErr(null);
    setCreating(true);
    try {
      const res = await fetch('/api/account/collaborations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          linked_beat_id: linkedBeatId || null,
          working_title: workingTitle,
          title_is_tbd: titleIsTbd,
          is_preexisting_material: isPreexisting,
          rg_composition_split: rgComp,
          collab_composition_split: 100 - rgComp,
          rg_master_split: rgMaster,
          collab_master_split: 100 - rgMaster,
          co_collaborators: coCollabs.filter((c) => c.legal_name.trim().length >= 2),
          collab_invited_email: invitedEmail || null,
          send_email: sendEmail,
          custom_terms: customTerms || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateErr(data.error || 'No se pudo crear la colaboración.');
        return;
      }
      setNewInviteUrl(data.inviteUrl || null);
      setLinkedBeatId('');
      setWorkingTitle('');
      setCoCollabs([]);
      setInvitedEmail('');
      setCustomTerms('');
      setShowCreate(false);
      await loadList();
    } catch {
      setCreateErr('Error de red al crear la colaboración.');
    } finally {
      setCreating(false);
    }
  }

  async function copyInvite() {
    if (!newInviteUrl) return;
    try {
      await navigator.clipboard.writeText(newInviteUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch { /* ignore */ }
  }

  function handleExportCsv() {
    if (!collabs.length) return;
    const headers = [
      'Work Title',
      'Status',
      'Version',
      'Producer Legal Name',
      'Producer PRO',
      'Producer IPI/CAE',
      'Producer Publisher',
      'Producer Publishing %',
      'Producer Master %',
      'Collaborator Legal Name',
      'Collaborator Stage Name',
      'Collaborator PRO',
      'Collaborator IPI/CAE',
      'Collaborator Publisher',
      'Collaborator Publishing %',
      'Collaborator Master %',
      'Co-Collaborators',
      'Signed At',
    ];
    const rows = collabs.map((c) => {
      const coText = Array.isArray(c.co_collaborators) && c.co_collaborators.length > 0
        ? c.co_collaborators.map((co) => `${co.legal_name} (Pub ${co.composition_split}% / Master ${co.master_split}% | PRO:${co.pro || '-'} | IPI:${co.ipi_cae || '-'})`).join('; ')
        : '';
      return [
        displayWorkTitle(c),
        c.status,
        `v${c.agreement_version}`,
        c.rg_legal_name,
        c.rg_pro || '',
        c.rg_ipi_cae || '',
        c.rg_publisher || '',
        c.rg_composition_split,
        c.rg_master_split,
        c.collab_legal_name || '',
        c.collab_stage_name || '',
        c.collab_pro || '',
        c.collab_ipi_cae || '',
        c.collab_publisher || '',
        c.collab_composition_split,
        c.collab_master_split,
        coText,
        c.signed_at || '',
      ].map(csvCell).join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RGodBeat-Collaborations-BMI-MLC-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
            <FileSignature className="w-6 h-6 text-purple-400" />
            <span>{isEn ? 'My Collaborations' : 'Mis Colaboraciones'}</span>
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            {isEn
              ? 'Create legal split sheets with your saved Producer Profile and send private invite links.'
              : 'Crea split sheets legales con tu Perfil de Productor guardado y envía el link privado por WhatsApp o correo.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {collabs.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] px-4 py-2.5 text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-amber-300" />
              <span>{isEn ? 'Export BMI / MLC CSV' : 'Exportar CSV (BMI/MLC)'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => { setShowCreate(v => !v); setCreateErr(null); }}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-purple-600 hover:bg-purple-500 px-5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider text-white cursor-pointer transition-colors"
          >
            {showCreate ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showCreate ? (isEn ? 'Close' : 'Cerrar') : (isEn ? 'New Collaboration' : 'Nueva Colaboración')}</span>
          </button>
        </div>
      </div>

      {newInviteUrl && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-4 space-y-2.5">
          <p className="text-xs font-mono font-bold uppercase text-emerald-300">
            {isEn ? 'Private Invite Link Ready (Copy & Send via WhatsApp/DM)' : 'Link Privado Listo (Copia y envía por WhatsApp/DM)'}
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              readOnly
              value={newInviteUrl}
              className="flex-1 rounded-lg border border-white/15 bg-black/50 px-3 py-2 text-xs font-mono text-emerald-100"
            />
            <button
              type="button"
              onClick={() => void copyInvite()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 px-4 py-2 text-xs font-mono font-bold text-black cursor-pointer"
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedLink ? (isEn ? 'Copied!' : '¡Copiado!') : (isEn ? 'Copy Link' : 'Copiar Link')}</span>
            </button>
          </div>
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="rounded-2xl border border-purple-500/30 bg-[#0e0e14] p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-purple-300">
            {isEn ? 'Create New Split Sheet' : 'Crear Nuevo Acuerdo de Colaboración'}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>{isEn ? 'Track / Work Title' : 'Título del tema'}</span>
              <input
                type="text"
                disabled={titleIsTbd || creating}
                required={!titleIsTbd}
                value={workingTitle}
                onChange={e => setWorkingTitle(e.target.value)}
                placeholder="Ej: Midnight Session"
                className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 text-sm text-white disabled:opacity-40"
              />
            </label>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={titleIsTbd} onChange={e => setTitleIsTbd(e.target.checked)} className="accent-purple-500" />
                <span>{isEn ? 'Title is TBD (artist will propose)' : 'Título por definir (TBD)'}</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={isPreexisting} onChange={e => setIsPreexisting(e.target.checked)} className="accent-purple-500" />
                <span>{isEn ? 'Instrumental is pre-existing material' : 'El beat es material pre-existente'}</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/10 bg-black/25 p-3 space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-zinc-400">{isEn ? 'Composition / Publishing' : 'Composición / Publishing'}</span>
                <span className="text-purple-300 font-bold">{rgComp}% / {100 - rgComp}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={rgComp}
                onChange={e => setRgComp(Number(e.target.value))}
                className="w-full accent-purple-500"
              />
            </div>
            <div className="rounded-xl border border-white/10 bg-black/25 p-3 space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-zinc-400">{isEn ? 'Master Ownership' : 'Propiedad del Master'}</span>
                <span className="text-amber-300 font-bold">{rgMaster}% / {100 - rgMaster}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={rgMaster}
                onChange={e => setRgMaster(Number(e.target.value))}
                className="w-full accent-amber-400"
              />
            </div>
          </div>

          {beats.length > 0 && (
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>{isEn ? 'Link Beat from Catalog (optional — adds audio preview for collaborator)' : 'Vincular Beat del Catálogo (opcional — agrega preview al portal)'}</span>
              <select
                value={linkedBeatId}
                onChange={(e) => setLinkedBeatId(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 text-sm text-white"
              >
                <option value="">{isEn ? '— None (custom instrumental) —' : '— Ninguno (instrumental aparte) —'}</option>
                {beats.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}{b.bpm ? ` · ${b.bpm} BPM` : ''}{b.musical_key ? ` · ${b.musical_key}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Optional Additional Co-Collaborators (2nd artist / co-producer) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-400">
                {isEn ? 'Extra Co-Writers / Co-Producers (optional)' : 'Co-Colaboradores adicionales (opcional)'}
              </span>
              <button
                type="button"
                onClick={() =>
                  setCoCollabs((prev) => [
                    ...prev,
                    { legal_name: '', stage_name: '', pro: '', ipi_cae: '', composition_split: 0, master_split: 0 },
                  ])
                }
                className="text-xs font-mono text-purple-300 hover:text-purple-200 underline cursor-pointer"
              >
                + {isEn ? 'Add Co-Collaborator' : 'Agregar Co-Colaborador'}
              </button>
            </div>
            {coCollabs.map((co, idx) => (
              <div key={idx} className="rounded-xl border border-white/10 bg-black/30 p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 items-center">
                <input
                  type="text"
                  placeholder={isEn ? 'Legal Name' : 'Nombre legal'}
                  value={co.legal_name}
                  onChange={(e) => setCoCollabs((list) => list.map((it, i) => (i === idx ? { ...it, legal_name: e.target.value } : it)))}
                  className="col-span-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="PRO / IPI"
                  value={co.ipi_cae || ''}
                  onChange={(e) => setCoCollabs((list) => list.map((it, i) => (i === idx ? { ...it, ipi_cae: e.target.value } : it)))}
                  className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Pub %"
                  value={co.composition_split}
                  onChange={(e) => setCoCollabs((list) => list.map((it, i) => (i === idx ? { ...it, composition_split: Number(e.target.value) } : it)))}
                  className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Master %"
                  value={co.master_split}
                  onChange={(e) => setCoCollabs((list) => list.map((it, i) => (i === idx ? { ...it, master_split: Number(e.target.value) } : it)))}
                  className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => setCoCollabs((list) => list.filter((_, i) => i !== idx))}
                  className="justify-self-end p-1.5 rounded-lg text-red-400 hover:bg-red-500/15 cursor-pointer"
                  aria-label="Remove"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>{isEn ? 'Collaborator Email (optional)' : 'Correo del colaborador (opcional)'}</span>
              <input
                type="email"
                value={invitedEmail}
                onChange={e => setInvitedEmail(e.target.value)}
                placeholder="artista@correo.com"
                className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 text-sm text-white"
              />
            </label>
            {emailConfigured && invitedEmail.trim() && (
              <label className="flex items-end pb-2.5 gap-2 text-xs text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={sendEmail} onChange={e => setSendEmail(e.target.checked)} className="accent-purple-500" />
                <span>{isEn ? 'Also send invite link by email' : 'Enviar también el link por correo'}</span>
              </label>
            )}
          </div>

          <label className="block space-y-1 text-xs text-zinc-300">
            <span>{isEn ? 'Custom Notes / Credits (optional)' : 'Notas / Créditos (opcional)'}</span>
            <textarea
              rows={2}
              value={customTerms}
              onChange={e => setCustomTerms(e.target.value)}
              placeholder='Ej: Crédito "Prod. by RGodBeat". Stems se entregan por correo al firmar.'
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>

          {createErr && <p className="text-xs text-red-300">{createErr}</p>}

          <button
            type="submit"
            disabled={creating}
            className="w-full sm:w-auto rounded-lg bg-amber-400 hover:bg-amber-300 px-6 py-2.5 text-xs font-mono font-extrabold uppercase text-black disabled:opacity-50 cursor-pointer"
          >
            {creating ? (isEn ? 'Creating…' : 'Creando…') : (isEn ? 'Create & Generate Link' : 'Crear y Generar Link')}
          </button>
        </form>
      )}

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs font-mono text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isEn ? 'Loading…' : 'Cargando…'}</span>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-xs text-red-200">{error}</div>
      ) : collabs.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#0e0e14] p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-white">
            {isEn ? 'No collaborations yet' : 'Aún no has creado colaboraciones'}
          </p>
          <p className="text-xs text-zinc-400">
            {isEn
              ? 'Click "New Collaboration" to generate your first private split-sheet link.'
              : 'Toca «Nueva Colaboración» para generar tu primer link privado de split sheet.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {collabs.map((c) => {
            const meta = COLLAB_STATUS_META[c.status];
            return (
              <Link
                key={c.id}
                href={`/account/collaborations/${c.id}`}
                className="block rounded-2xl border border-white/[0.08] hover:border-purple-500/40 bg-[#0e0e14] p-4 sm:p-5 transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-white">{displayWorkTitle(c)}</h3>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold uppercase ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-500">v{c.agreement_version}</span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      {c.collab_stage_name || c.collab_legal_name || c.collab_invited_email || (isEn ? 'Pending collaborator' : 'Colaborador pendiente')}
                      {' · '}
                      Pub: {c.rg_composition_split}%/{c.collab_composition_split}% · Master: {c.rg_master_split}%/{c.collab_master_split}%
                    </p>
                  </div>
                  <span className="text-xs font-mono text-purple-300 shrink-0">
                    {isEn ? 'Open →' : 'Abrir →'}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
