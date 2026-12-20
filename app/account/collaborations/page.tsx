import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { getProducerProfileForUser } from "@/lib/producers/server";
import { ProducerCollaborationsClient } from "@/components/account/ProducerCollaborationsClient";

export const dynamic = "force-dynamic";

export default async function AccountCollaborationsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?redirect=/account/collaborations");
  }

  const producer = await getProducerProfileForUser(user);

  return (
    <div className="min-h-screen bg-[#08080a] text-white pt-6 sm:pt-12 pb-20 px-4 sm:px-6 lg:px-8">
      <div
        style={{ paddingTop: "max(16px, calc(env(safe-area-inset-top, 0px) + 12px))" }}
        className="max-w-4xl mx-auto space-y-6"
      >
        <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
          <Link href="/account" className="hover:text-white transition-colors">
            ← VOLVER A TU CUENTA
          </Link>
          <span className="text-purple-400 uppercase tracking-widest">SPLIT SHEETS</span>
        </div>

        {!producer || !producer.legal_name.trim() ? (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 space-y-3">
            <h1 className="text-xl font-bold text-white">Activa tu Perfil de Productor primero</h1>
            <p className="text-sm text-zinc-300">
              Guarda tu nombre legal, alias y datos de PRO/IPI en Tu Cuenta una sola vez para empezar a crear contratos de colaboración.
            </p>
            <Link
              href="/account"
              className="inline-block rounded-lg bg-amber-400 px-4 py-2 text-xs font-mono font-bold uppercase text-black hover:bg-amber-300"
            >
              Ir a Tu Cuenta →
            </Link>
          </div>
        ) : (
          <ProducerCollaborationsClient />
        )}
      </div>
    </div>
  );
}
