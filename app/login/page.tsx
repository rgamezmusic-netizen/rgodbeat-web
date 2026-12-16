import React from "react";
import Link from "next/link";
import { LoginFormClient } from "./LoginFormClient";

export const dynamic = "force-dynamic";

interface LoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(val: string | string[] | undefined): string | null {
  if (Array.isArray(val)) return val[0] ?? null;
  return typeof val === "string" ? val : null;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const redirectParam = firstParam(params.redirect);
  const emailConfirmed = firstParam(params.confirmed) === "1";
  const giftContextId = firstParam(params.gift_context);
  const initialMode = firstParam(params.mode) === "signup" ? "signup" : "signin";
  const initialError =
    firstParam(params.error) === "services_unavailable"
      ? "Supabase no está configurado para este entorno. Las funciones de cuenta permanecen protegidas."
      : null;

  return (
    <div
      style={{ paddingTop: "max(2rem, calc(env(safe-area-inset-top, 0px) + 1.5rem))" }}
      className="min-h-screen bg-[#08080a] text-white flex flex-col items-center justify-center px-4 pb-12 relative overflow-hidden selection:bg-purple-500/30 selection:text-white"
    >
      {/* Background Ambience */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-gradient-to-br from-purple-900/10 via-indigo-950/5 to-transparent rounded-full blur-3xl pointer-events-none" />

      {/* Top Brand Link */}
      <div className="mb-6 text-center">
        <Link
          href="/"
          className="text-xs font-mono text-zinc-400 hover:text-white transition-colors tracking-widest uppercase flex items-center gap-1.5 justify-center py-2 px-3 rounded-lg bg-white/[0.04] border border-white/[0.06] hover:bg-white/[0.08]"
        >
          <span>←</span>
          <span>VOLVER A LA TIENDA</span>
        </Link>
      </div>

      {/* Rendered directly via SSR — never blocks on a client Suspense loader */}
      <LoginFormClient
        redirectParam={redirectParam}
        emailConfirmed={emailConfirmed}
        giftContextId={giftContextId}
        initialMode={initialMode}
        initialError={initialError}
      />
    </div>
  );
}
