"use client";

import React, { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Eye, EyeOff } from "lucide-react";
import { signInWithEmail, signUpWithEmail } from "@/lib/auth/client";
import { createClient } from "@/lib/supabase/client";
import { isSiteAdmin } from "@/lib/auth/admin";
import { requestPasswordRecovery } from "@/lib/auth/recovery";
import { safeAuthRedirect } from "@/lib/auth/redirect";
import { Button } from "@/components/ui/Button";
import { SignupPromotion } from "@/components/auth/SignupPromotion";

interface LoginFormClientProps {
  redirectParam: string | null;
  emailConfirmed: boolean;
  giftContextId: string | null;
  initialMode: "signin" | "signup";
  initialError: string | null;
}

export function LoginFormClient({
  redirectParam,
  emailConfirmed,
  giftContextId,
  initialMode,
  initialError,
}: LoginFormClientProps) {
  const [mode, setMode] = useState<"signin" | "signup" | "recover">(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTermsAndAge, setAcceptedTermsAndAge] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [recoverCooldown, setRecoverCooldown] = useState(0);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (recoverCooldown <= 0) return;
    const t = window.setTimeout(() => setRecoverCooldown(c => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [recoverCooldown]);

  useEffect(() => {
    if (!emailConfirmed) return;
    const destination = safeAuthRedirect(redirectParam, "/");
    const supabase = createClient();
    let redirected = false;
    const redirectIfConfirmed = (user: { email_confirmed_at?: string | null; confirmed_at?: string | null } | null) => {
      if (redirected || !user || !(user.email_confirmed_at || user.confirmed_at)) return;
      redirected = true;
      window.location.replace(destination);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      redirectIfConfirmed(session?.user ?? null);
    });
    void supabase.auth.getSession().then(({ data }) => redirectIfConfirmed(data.session?.user ?? null));
    return () => subscription.unsubscribe();
  }, [emailConfirmed, redirectParam]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMessage("Por favor ingresa tu correo y contraseña.");
      return;
    }

    startTransition(async () => {
      const { user, error } = await signInWithEmail(cleanEmail, password);

      if (error || !user) {
        setErrorMessage(error?.message || "Credenciales incorrectas. Verifica tu correo y contraseña.");
        return;
      }

      const admin = isSiteAdmin(user);
      const destination = safeAuthRedirect(redirectParam, admin ? "/admin" : "/account");

      // Full window redirect guarantees cookies sync with Supabase SSR middleware
      window.location.href = destination;
    });
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMessage("Por favor completa todos los campos requeridos.");
      return;
    }

    if (password.length < 8 || password.length > 128) {
      setErrorMessage("La contraseña debe tener entre 8 y 128 caracteres.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Las contraseñas no coinciden.");
      return;
    }

    if (!acceptedTermsAndAge) {
      setErrorMessage("Debes confirmar que tienes al menos 13 años y aceptar los Términos del Servicio.");
      return;
    }

    startTransition(async () => {
      const { user, session, requiresEmailConfirmation, error } = await signUpWithEmail(cleanEmail, password, fullName, giftContextId);

      if (error) {
        setErrorMessage(error.message || "Error al crear la cuenta. Inténtalo de nuevo.");
        return;
      }

      if (session && user) {
        const admin = isSiteAdmin(user);
        const destination = safeAuthRedirect(redirectParam, admin ? "/admin" : "/account");
        window.location.href = destination;
      } else {
        setSuccessMessage(requiresEmailConfirmation
          ? "Si el registro puede completarse, recibirás un enlace para confirmar el correo. Revisa también Spam."
          : "No pudimos iniciar tu sesión automáticamente. Intenta iniciar sesión en un momento.");
        setEmail(cleanEmail);
        setMode("signin");
      }
    });
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recoverCooldown > 0) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage("Escribe un correo válido para enviarte el enlace de recuperación.");
      return;
    }

    startTransition(async () => {
      const { error } = await requestPasswordRecovery(cleanEmail, redirectParam);

      if (error) {
        setErrorMessage(error);
        return;
      }

      setRecoverCooldown(60);
      setSuccessMessage("¡Listo! Si ese correo tiene una cuenta, enviamos un enlace a tu bandeja (revisa también Spam). Ábrelo una sola vez.");
    });
  };

  return (
    <div className="w-full max-w-md p-8 sm:p-10 rounded-2xl bg-[#0e0e14] border border-white/[0.08] shadow-2xl relative z-10 space-y-7">
      {/* Header */}
      <div className="space-y-2 text-center sm:text-left">
        <div className="flex items-center justify-center sm:justify-start gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shadow-[0_0_8px_rgba(168,85,247,0.8)]" />
          <span className="text-[11px] font-mono tracking-[0.22em] text-purple-400 uppercase">
            RGODBEAT SECURE ACCESS
          </span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white uppercase font-sans">
          {mode === "signin" ? "Iniciar Sesión" : mode === "signup" ? "Crear Cuenta" : "Recuperar Contraseña"}
        </h1>
      </div>

      <SignupPromotion />

      {/* Tabs Switcher */}
      <div className="flex p-1 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs font-mono">
        <button
          type="button"
          onClick={() => {
            setMode("signin");
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
          className={`flex-1 py-2 rounded-lg font-bold transition-all cursor-pointer ${
            mode === "signin"
              ? "bg-purple-600 text-white shadow-md"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          INICIAR SESIÓN
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signup");
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
          className={`flex-1 py-2 rounded-lg font-bold transition-all cursor-pointer ${
            mode === "signup"
              ? "bg-purple-600 text-white shadow-md"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          CREAR CUENTA
        </button>
      </div>

      {/* Success Alert */}
      {successMessage && (
        <div className="p-3.5 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-300 flex items-start gap-2.5">
          <svg className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span className="leading-relaxed">{successMessage}</span>
        </div>
      )}

      {emailConfirmed && mode === "signin" && !successMessage && (
        <div role="status" className="p-3.5 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-300">
          Correo confirmado. Abriendo RGODBEAT… Si no continúa, inicia sesión con ese correo.
        </div>
      )}

      {/* Error Alert */}
      {errorMessage && (
        <div className="p-3.5 rounded-lg bg-red-950/30 border border-red-500/30 text-xs text-red-300 flex items-start gap-2.5">
          <svg className="w-4 h-4 text-red-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span className="leading-relaxed">{errorMessage}</span>
        </div>
      )}

      {/* Sign In Form */}
      {mode === "signin" ? (
        <form onSubmit={handleSignIn} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Correo Electrónico
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              className="w-full px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Contraseña
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-4 py-3 pr-11 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <div className="-mt-1 text-right">
            <button
              type="button"
              onClick={() => {
                setMode("recover");
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className="text-xs text-purple-300 underline-offset-4 hover:text-purple-200 hover:underline cursor-pointer"
            >
              ¿Olvidaste tu contraseña?
            </button>
          </div>

          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isPending}
              className="w-full justify-center text-xs font-mono tracking-widest uppercase font-bold"
            >
              {isPending ? "VERIFICANDO..." : "INGRESAR →"}
            </Button>
          </div>
        </form>
      ) : mode === "recover" ? (
        /* Dedicated Password Recovery Form */
        <form onSubmit={handlePasswordReset} className="space-y-4">
          <p className="text-xs text-zinc-400 leading-relaxed">
            Ingresa tu correo y te enviaremos un enlace seguro para crear una nueva contraseña. Ábrelo una sola vez.
          </p>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Correo Electrónico
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              className="w-full px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
            />
          </div>
          <div className="pt-1 space-y-2.5">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isPending || recoverCooldown > 0}
              className="w-full justify-center text-xs font-mono tracking-widest uppercase font-bold"
            >
              {isPending
                ? "ENVIANDO..."
                : recoverCooldown > 0
                  ? `REENVIAR EN ${recoverCooldown}S`
                  : "ENVIAR ENLACE DE RECUPERACIÓN →"}
            </Button>
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className="w-full text-center text-xs text-zinc-400 hover:text-white py-1 cursor-pointer"
            >
              ← Volver a iniciar sesión
            </button>
          </div>
        </form>
      ) : (
        /* Sign Up Form */
        <form onSubmit={handleSignUp} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Nombre o Alias Artístico
            </label>
            <input
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ej: MC Darian"
              className="w-full px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Correo Electrónico
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="artista@correo.com"
              className="w-full px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Contraseña (mínimo 8 caracteres)
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-4 py-3 pr-11 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Confirmar Contraseña
            </label>
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
            />
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-mono">
              <span className={`inline-flex items-center gap-1 ${password.length >= 8 ? "text-emerald-400" : "text-zinc-500"}`}>
                <Check size={12} /> Mínimo 8 caracteres
              </span>
              <span className={`inline-flex items-center gap-1 ${password.length > 0 && password === confirmPassword ? "text-emerald-400" : "text-zinc-500"}`}>
                <Check size={12} /> Coinciden
              </span>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-[11px] text-zinc-400 leading-relaxed cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={acceptedTermsAndAge}
              onChange={(e) => setAcceptedTermsAndAge(e.target.checked)}
              required
              className="mt-0.5 accent-purple-500 w-4 h-4 rounded shrink-0 cursor-pointer"
            />
            <span>
              Confirmo que tengo al menos <strong>13 años</strong> y acepto los{" "}
              <Link href="/terms" className="text-purple-300 underline hover:text-white">
                Términos y Reglas de Comunidad
              </Link>{" "}
              y la{" "}
              <Link href="/privacy" className="text-purple-300 underline hover:text-white">
                Privacidad
              </Link>
              .
            </span>
          </label>

          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isPending}
              className="w-full justify-center text-xs font-mono tracking-widest uppercase font-bold"
            >
              {isPending ? "CREANDO CUENTA..." : "REGISTRARME GRATIS →"}
            </Button>
          </div>
        </form>
      )}

      {/* Minimal Security Indicator */}
      <div className="pt-3 border-t border-white/[0.06] text-center">
        <span className="text-[10px] font-mono text-zinc-500">
          🔒 Conexión segura
        </span>
      </div>
    </div>
  );
}
