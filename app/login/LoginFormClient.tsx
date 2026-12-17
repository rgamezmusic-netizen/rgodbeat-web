"use client";

import React, { useEffect, useState, useTransition } from "react";
import Link from "next/link";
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
  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptedTermsAndAge, setAcceptedTermsAndAge] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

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

  const handlePasswordReset = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage("Escribe primero el correo de tu cuenta para enviarte el enlace.");
      return;
    }

    startTransition(async () => {
      const { error } = await requestPasswordRecovery(cleanEmail, redirectParam);

      if (error) {
        setErrorMessage(error);
        return;
      }

      setSuccessMessage("Si ese correo tiene una cuenta, recibirás un enlace para definir una nueva contraseña. Revisa también Spam.");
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
          {mode === "signin" ? "Iniciar Sesión" : "Crear Cuenta"}
        </h1>

        <p className="text-xs sm:text-sm text-zinc-400 font-normal">
          {mode === "signin"
            ? "Accede a tus licencias, historial de descargas y salas en vivo."
            : "Regístrate para entrar a La Plaza, descargar beats y recibir licencias oficiales."}
        </p>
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
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
            />
          </div>

          <div className="-mt-1 text-right">
            <button
              type="button"
              onClick={handlePasswordReset}
              disabled={isPending}
              className="text-xs text-purple-300 underline-offset-4 hover:text-purple-200 hover:underline disabled:opacity-60"
            >
              {isPending ? "ENVIANDO…" : "¿Olvidaste tu contraseña?"}
            </button>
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
              {isPending ? "VERIFICANDO..." : "INGRESAR →"}
            </Button>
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
            <input
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
              Confirmar Contraseña
            </label>
            <input
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.08] focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
            />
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

      {/* Security Guarantee Note */}
      <div className="pt-4 border-t border-white/[0.06] text-center space-y-1">
        <span className="text-[11px] font-mono text-zinc-500 block">
          🔒 Encriptación bcrypt de nivel bancario protegida por Supabase
        </span>
        <span className="text-[10px] font-mono text-zinc-600 block">
          Tus datos personales y contraseñas nunca se guardan en texto plano
        </span>
      </div>
    </div>
  );
}
