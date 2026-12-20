import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { ProducerCollaborationDetailClient } from "@/components/account/ProducerCollaborationDetailClient";

export const dynamic = "force-dynamic";

export default async function AccountCollaborationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?redirect=/account/collaborations");
  }

  const { id } = await params;

  return (
    <div className="min-h-screen bg-[#08080a] text-white pt-6 sm:pt-12 pb-20 px-4 sm:px-6 lg:px-8">
      <div
        style={{ paddingTop: "max(16px, calc(env(safe-area-inset-top, 0px) + 12px))" }}
        className="max-w-4xl mx-auto space-y-6"
      >
        <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
          <Link href="/account/collaborations" className="hover:text-white transition-colors">
            ← MIS COLABORACIONES
          </Link>
          <span className="text-purple-400 uppercase tracking-widest">SPLIT SHEET</span>
        </div>

        <ProducerCollaborationDetailClient collaborationId={id} />
      </div>
    </div>
  );
}
