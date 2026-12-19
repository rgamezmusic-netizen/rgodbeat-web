'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Check, Eye, EyeOff, Lock } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { translateAuthError } from '@/lib/auth/client';
import { useLanguage } from '@/contexts/LanguageContext';

export function ChangePasswordForm() {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#security') {
      const id = window.setTimeout(() => setOpen(true), 0);
      return () => window.clearTimeout(id);
    }
  }, []);

  const hasMinLen = password.length >= 8;
  const matches = password.length > 0 && password === confirmation;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setFailed(false);
    if (!hasMinLen) {
      setFailed(true);
      setMessage(isEn ? 'Use at least 8 characters.' : 'Usa al menos 8 caracteres para la contraseña.');
      return;
    }
    if (!matches) {
      setFailed(true);
      setMessage(isEn ? 'Passwords do not match.' : 'Las contraseñas no coinciden.');
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.updateUser({ password });
      if (error || !data.user) {
        setFailed(true);
        setMessage(translateAuthError(error?.message));
        return;
      }
      // Close sessions on other devices for security.
      await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
      setPassword('');
      setConfirmation('');
      setMessage(
        isEn
          ? 'Password updated. Other active sessions were signed out.'
          : 'Contraseña actualizada. Se cerraron las sesiones en otros dispositivos.'
      );
    } catch {
      setFailed(true);
      setMessage(isEn ? 'Could not update password. Try again.' : 'No se pudo actualizar. Inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="security" className="scroll-mt-24 rounded-2xl border border-white/10 bg-[#0e0e14] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Lock className="w-4 h-4 text-amber-400" aria-hidden="true" />
          <h2 className="text-base sm:text-lg font-bold text-white">
            {isEn ? 'Security & Password' : 'Seguridad y contraseña'}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => { setOpen(v => !v); setMessage(''); }}
          className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] px-3.5 py-2 text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 cursor-pointer transition-colors"
        >
          {open ? (isEn ? 'Close' : 'Cerrar') : (isEn ? 'Change password' : 'Cambiar contraseña')}
        </button>
      </div>

      {open && (
        <form onSubmit={save} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label htmlFor="account-new-password" className="mb-1.5 block text-xs font-medium text-zinc-300">
                {isEn ? 'New password' : 'Nueva contraseña'}
              </label>
              <div className="relative">
                <input
                  id="account-new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  disabled={saving}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 pr-10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  aria-label={showPassword ? (isEn ? 'Hide password' : 'Ocultar') : (isEn ? 'Show password' : 'Mostrar')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="account-confirm-password" className="mb-1.5 block text-xs font-medium text-zinc-300">
                {isEn ? 'Repeat password' : 'Repite la contraseña'}
              </label>
              <input
                id="account-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                disabled={saving}
                value={confirmation}
                onChange={e => setConfirmation(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
            <button
              type="submit"
              disabled={saving || !hasMinLen || !matches}
              className="rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-sm font-bold text-black disabled:opacity-50 cursor-pointer transition-colors"
            >
              {saving ? (isEn ? 'Saving…' : 'Guardando…') : (isEn ? 'Save password' : 'Guardar contraseña')}
            </button>
          </div>
          <div className="flex flex-wrap gap-4 text-[11px] font-mono">
            <span className={`inline-flex items-center gap-1 ${hasMinLen ? 'text-emerald-400' : 'text-zinc-500'}`}>
              <Check size={12} /> {isEn ? '8+ characters' : 'Mínimo 8 caracteres'}
            </span>
            <span className={`inline-flex items-center gap-1 ${matches ? 'text-emerald-400' : 'text-zinc-500'}`}>
              <Check size={12} /> {isEn ? 'Passwords match' : 'Las contraseñas coinciden'}
            </span>
          </div>
        </form>
      )}
      {message && (
        <p role={failed ? 'alert' : 'status'} className={`mt-3 text-sm ${failed ? 'text-red-300' : 'text-emerald-300'}`}>
          {message}
        </p>
      )}
    </section>
  );
}
