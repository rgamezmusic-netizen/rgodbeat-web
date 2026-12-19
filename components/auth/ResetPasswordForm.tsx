"use client";

import Link from "next/link";
import { Check, Eye, EyeOff } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSiteAdmin } from "@/lib/auth/admin";
import { safeAuthRedirect } from "@/lib/auth/redirect";
import { clearRecoverySessionMarker, requestPasswordRecovery, resolveAuthRecovery } from "@/lib/auth/recovery";
import { translateAuthError } from "@/lib/auth/client";
import { useLanguage } from "@/contexts/LanguageContext";

export default function ResetPasswordForm() {
  const { lang } = useLanguage();
  const isEn = lang === "en";
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [existingSessionEmail, setExistingSessionEmail] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    let active = true;
    void resolveAuthRecovery().then(async result => {
      if (!active) return;
      const isValid = Boolean(result.user && !result.error);
      setReady(isValid);
      if (result.user?.email) setEmail(result.user.email);
      setMessage(result.error || "");
      if (!isValid) {
        // If user clicked the same email link twice, click #1 may have already signed them in.
        try {
          const { data } = await createClient().auth.getUser();
          if (active && data.user?.email) {
            setExistingSessionEmail(data.user.email);
            setEmail(prev => prev || data.user!.email || "");
          }
        } catch { /* ignore */ }
      }
      if (active) setChecking(false);
    });
    return () => { active = false; };
  }, []);

  const hasMinLen = password.length >= 8;
  const matches = password.length > 0 && password === confirmation;

  async function sendRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cooldown > 0) return;
    setSending(true); setSent(false); setMessage("");
    const { error } = await requestPasswordRecovery(email, new URL(window.location.href).searchParams.get("next"));
    setSending(false);
    if (error) setMessage(error);
    else {
      setSent(true);
      setCooldown(60);
      setMessage(
        isEn
          ? "If an account exists for that email, we sent a new link. Check Spam and click the newest email once."
          : "Si ese correo tiene una cuenta, enviamos un enlace nuevo. Revisa también Spam y abre el correo más reciente una sola vez."
      );
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (!hasMinLen) { setMessage(isEn ? "Use at least 8 characters." : "Usa al menos 8 caracteres para la contraseña."); return; }
    if (!matches) { setMessage(isEn ? "Passwords do not match." : "Las contraseñas no coinciden."); return; }
    setSaving(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.updateUser({ password });
      if (error || !data.user) {
        if (error && /session|expired|not authenticated/i.test(error.message)) {
          setReady(false); setSent(false);
          setMessage(isEn ? "Your session expired. Request a new link below." : "La sesión venció. Solicita un enlace nuevo aquí.");
        } else setMessage(translateAuthError(error?.message));
        setSaving(false); return;
      }
      clearRecoverySessionMarker();
      // Close any other active sessions on other devices after a password reset.
      await supabase.auth.signOut({ scope: "others" }).catch(() => {});
      const fallback = isSiteAdmin(data.user) ? "/admin" : "/account";
      const next = new URL(window.location.href).searchParams.get("next");
      window.location.replace(safeAuthRedirect(next, fallback));
    } catch {
      setMessage(isEn ? "Could not save. Check your connection and try again." : "No se pudo guardar. Revisa la conexión e inténtalo de nuevo.");
      setSaving(false);
    }
  }

  const inputClass = "w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none";
  const buttonClass = "w-full rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2.5 font-semibold text-black disabled:opacity-50 cursor-pointer transition-colors";
  return <main className="flex min-h-screen items-center justify-center bg-[#08080a] px-4 text-white">
    <section className="w-full max-w-md space-y-5 rounded-2xl border border-white/10 bg-[#101014] p-7">
      <p className="text-xs font-mono uppercase tracking-[.2em] text-amber-400">
        {isEn ? "RGODBEAT • YOUR ACCOUNT" : "RGODBEAT • TU CUENTA"}
      </p>
      <h1 className="text-2xl font-bold">
        {ready ? (isEn ? "Set your new password" : "Define tu contraseña") : (isEn ? "Reset password" : "Recuperar contraseña")}
      </h1>
      {checking ? <p role="status" className="text-sm text-zinc-400">{isEn ? "Validating link…" : "Validando el enlace…"}</p> : ready ? <form onSubmit={savePassword} className="space-y-4">
        <p className="break-all text-sm text-zinc-400">{isEn ? "Account" : "Cuenta"}: <strong className="text-white">{email}</strong></p>
        <label className="block space-y-1 text-sm text-zinc-300">
          {isEn ? "New password" : "Nueva contraseña"}
          <div className="relative">
            <input type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} disabled={saving} value={password} onChange={event => setPassword(event.target.value)} className={`${inputClass} pr-10`} />
            <button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? (isEn ? "Hide password" : "Ocultar contraseña") : (isEn ? "Show password" : "Mostrar contraseña")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer">
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </label>
        <label className="block space-y-1 text-sm text-zinc-300">
          {isEn ? "Repeat password" : "Repite la contraseña"}
          <input type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} disabled={saving} value={confirmation} onChange={event => setConfirmation(event.target.value)} className={inputClass} />
        </label>
        <div className="flex flex-wrap gap-4 text-[11px] font-mono">
          <span className={`inline-flex items-center gap-1 ${hasMinLen ? "text-emerald-400" : "text-zinc-500"}`}>
            <Check size={12} /> {isEn ? "8+ characters" : "Mínimo 8 caracteres"}
          </span>
          <span className={`inline-flex items-center gap-1 ${matches ? "text-emerald-400" : "text-zinc-500"}`}>
            <Check size={12} /> {isEn ? "Passwords match" : "Coinciden"}
          </span>
        </div>
        <button disabled={saving || !hasMinLen || !matches} className={buttonClass}>
          {saving ? (isEn ? "Saving…" : "Guardando…") : (isEn ? "Save password" : "Guardar contraseña")}
        </button>
      </form> : <div className="space-y-5">
        {existingSessionEmail && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200 space-y-2.5">
            <p>
              {isEn
                ? <>You are already signed in as <strong className="break-all">{existingSessionEmail}</strong> in this browser (clicking the link twice signs you in on the first click).</>
                : <>Ya tienes una sesión activa como <strong className="break-all">{existingSessionEmail}</strong> en este navegador (si abriste el enlace dos veces, el primer clic ya te inició sesión).</>}
            </p>
            <Link href="/account#security" className="inline-block rounded-lg bg-emerald-400 px-3.5 py-2 text-xs font-bold text-black hover:bg-emerald-300">
              {isEn ? "Change password in My Account →" : "Cambiar contraseña en Tu Cuenta →"}
            </Link>
          </div>
        )}
        <form onSubmit={sendRecovery} className="space-y-4">
          <p className="text-sm text-zinc-400">
            {isEn
              ? "Enter your account email to receive a new link. Open the newest email once."
              : "Escribe el correo de tu cuenta para recibir un enlace nuevo. Ábrelo una sola vez desde el correo más reciente."}
          </p>
          <label className="block space-y-1 text-sm text-zinc-300">
            {isEn ? "Email address" : "Correo electrónico"}
            <input type="email" autoComplete="email" required maxLength={254} disabled={sending} value={email} onChange={event => setEmail(event.target.value)} className={inputClass} />
          </label>
          <button disabled={sending || cooldown > 0} className={buttonClass}>
            {sending
              ? (isEn ? "Sending…" : "Enviando…")
              : cooldown > 0
                ? (isEn ? `Resend in ${cooldown}s` : `Reenviar en ${cooldown}s`)
                : (isEn ? "Send recovery link" : "Enviar enlace de recuperación")}
          </button>
        </form>
      </div>}
      {message && <p role={sent ? "status" : "alert"} className={`text-sm ${sent ? "text-emerald-300" : "text-red-300"}`}>{message}</p>}
      <Link href="/login" className="block text-center text-sm text-amber-300 underline-offset-4 hover:underline">
        {isEn ? "Back to sign in" : "Volver a iniciar sesión"}
      </Link>
    </section>
  </main>;
}
