import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { TransfersClient } from "@/components/account/TransfersClient";

export const dynamic = "force-dynamic";

export default async function AccountTransfersPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?redirect=/account/transfers");
  }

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
          <span className="text-amber-400 uppercase tracking-widest">RG TRANSFER</span>
        </div>

        <TransfersClient />
      </div>
    </div>
  );
}
