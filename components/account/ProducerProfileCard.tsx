'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { FileSignature, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

export interface ProducerCardInitial {
  id: string;
  slug: string;
  legal_name: string;
  stage_name: string;
  contact_email: string;
  pro_affiliation: string | null;
  ipi_cae: string | null;
  publisher_name: string | null;
  bio: string | null;
  is_primary: boolean;
}

export function ProducerProfileCard({
  initialProfile,
  userEmail,
}: {
  initialProfile: ProducerCardInitial | null;
  userEmail: string;
}) {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const [profile, setProfile] = useState<ProducerCardInitial | null>(initialProfile);
  const [open, setOpen] = useState(!initialProfile?.legal_name);

  const [legalName, setLegalName] = useState(initialProfile?.legal_name || '');
  const [stageName, setStageName] = useState(initialProfile?.stage_name || '');
  const [contactEmail, setContactEmail] = useState(initialProfile?.contact_email || userEmail);
  const [pro, setPro] = useState(initialProfile?.pro_affiliation || '');
  const [ipi, setIpi] = useState(initialProfile?.ipi_cae || '');
  const [publisher, setPublisher] = useState(initialProfile?.publisher_name || '');
  const [bio, setBio] = useState(initialProfile?.bio || '');

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    setFailed(false);
    try {
      const res = await fetch('/api/account/producer-profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legal_name: legalName,
          stage_name: stageName,
          contact_email: contactEmail,
          pro_affiliation: pro || null,
          ipi_cae: ipi || null,
          publisher_name: publisher || null,
          bio: bio || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al guardar perfil.');
      setProfile(data.profile);
      setMessage(
        isEn
          ? 'Producer legal profile saved. It auto-fills your collaborations and contracts.'
          : 'Perfil legal de productor guardado. Se rellena automáticamente en tus colaboraciones y contratos.'
      );
      setOpen(false);
    } catch (err) {
      setFailed(true);
      setMessage(err instanceof Error ? err.message : 'No pudimos guardar el perfil.');
    } finally {
      setSaving(false);
    }
  }

  const isReady = Boolean(profile?.legal_name && profile?.stage_name);

  return (
    <section className="rounded-2xl border border-purple-500/25 bg-gradient-to-br from-purple-950/20 via-[#0e0e14] to-[#0e0e14] p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <FileSignature className="w-4 h-4 text-purple-400" aria-hidden="true" />
            <h2 className="text-base sm:text-lg font-bold text-white">
              {isEn ? 'Producer Profile & Split Sheets' : 'Perfil de Productor y Colaboraciones'}
            </h2>
            {isReady ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-mono font-bold text-emerald-300 uppercase">
                <ShieldCheck className="w-3 h-3" /> {isEn ? 'Ready' : 'Activo'}
              </span>
            ) : (
              <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-mono font-bold text-amber-300 uppercase">
                {isEn ? 'Free · Commission per sale' : 'Gratis · Solo comisión por venta'}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400">
            {isEn
              ? 'Save your BMI/ASCAP & IPI details once to create legal split sheets and collaborations from your account.'
              : 'Guarda tus datos de BMI/ASCAP e IPI una sola vez para crear contratos de colaboración y split sheets directo desde tu perfil.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isReady && (
            <Link
              href="/account/collaborations"
              className="rounded-lg bg-purple-600 hover:bg-purple-500 px-4 py-2 text-xs font-mono font-bold uppercase tracking-wider text-white transition-colors"
            >
              {isEn ? 'My Collaborations →' : 'Mis Colaboraciones →'}
            </Link>
          )}
          <button
            type="button"
            onClick={() => { setOpen(v => !v); setMessage(''); }}
            className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] px-3.5 py-2 text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 cursor-pointer transition-colors"
          >
            {open ? (isEn ? 'Hide' : 'Ocultar') : (isReady ? (isEn ? 'Edit profile' : 'Editar datos') : (isEn ? 'Activate profile' : 'Activar perfil'))}
          </button>
        </div>
      </div>

      {isReady && !open && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl border border-white/[0.06] bg-black/25 p-3 text-xs font-mono">
          <div>
            <span className="block text-[10px] text-zinc-500 uppercase">{isEn ? 'Legal Name' : 'Nombre legal'}</span>
            <span className="text-zinc-200 truncate block">{profile?.legal_name}</span>
          </div>
          <div>
            <span className="block text-[10px] text-zinc-500 uppercase">{isEn ? 'Stage Name' : 'Alias'}</span>
            <span className="text-zinc-200 truncate block">{profile?.stage_name}</span>
          </div>
          <div>
            <span className="block text-[10px] text-zinc-500 uppercase">PRO / IPI</span>
            <span className="text-zinc-200 truncate block">
              {profile?.pro_affiliation || '—'}{profile?.ipi_cae ? ` · ${profile.ipi_cae}` : ''}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-zinc-500 uppercase">{isEn ? 'Publisher' : 'Editorial'}</span>
            <span className="text-zinc-200 truncate block">{profile?.publisher_name || 'Self-Published'}</span>
          </div>
        </div>
      )}

      {open && (
        <form onSubmit={handleSave} className="space-y-3 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>{isEn ? 'Legal Name (BMI/ASCAP) *' : 'Nombre legal (BMI/ASCAP) *'}</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={legalName}
                onChange={e => setLegalName(e.target.value)}
                placeholder="Rafael Gamez"
                className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-purple-400 focus:outline-none"
              />
            </label>
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>{isEn ? 'Producer / Artist Name *' : 'Nombre artístico / Productor *'}</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={stageName}
                onChange={e => setStageName(e.target.value)}
                placeholder="RGodBeat"
                className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-purple-400 focus:outline-none"
              />
            </label>
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>{isEn ? 'Official Contact Email *' : 'Correo oficial *'}</span>
              <input
                type="email"
                required
                maxLength={120}
                value={contactEmail}
                onChange={e => setContactEmail(e.target.value)}
                placeholder="rgodbeat@gmail.com"
                className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-purple-400 focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>PRO (BMI, ASCAP, SESAC)</span>
              <input
                type="text"
                maxLength={80}
                value={pro}
                onChange={e => setPro(e.target.value)}
                placeholder="BMI"
                className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-purple-400 focus:outline-none"
              />
            </label>
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>IPI / CAE #</span>
              <input
                type="text"
                maxLength={60}
                value={ipi}
                onChange={e => setIpi(e.target.value)}
                placeholder="000000000"
                className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white font-mono focus:border-purple-400 focus:outline-none"
              />
            </label>
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>{isEn ? 'Publisher / Editorial' : 'Editorial / Publisher'}</span>
              <input
                type="text"
                maxLength={120}
                value={publisher}
                onChange={e => setPublisher(e.target.value)}
                placeholder="Self-Published / BMI"
                className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-purple-400 focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs text-zinc-300">
            <span>{isEn ? 'Short Bio (optional)' : 'Bio corta (opcional)'}</span>
            <input
              type="text"
              maxLength={300}
              value={bio}
              onChange={e => setBio(e.target.value)}
              placeholder={isEn ? 'Music producer & beatmaker.' : 'Productor musical y beatmaker.'}
              className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-purple-400 focus:outline-none"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-purple-600 hover:bg-purple-500 px-5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider text-white disabled:opacity-50 cursor-pointer transition-colors"
            >
              {saving ? (isEn ? 'Saving…' : 'Guardando…') : (isEn ? 'Save Producer Profile' : 'Guardar Perfil de Productor')}
            </button>
          </div>
        </form>
      )}

      {message && (
        <p role={failed ? 'alert' : 'status'} className={`text-sm ${failed ? 'text-red-300' : 'text-emerald-300'}`}>
          {message}
        </p>
      )}
    </section>
  );
}
