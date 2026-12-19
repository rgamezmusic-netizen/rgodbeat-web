import React from "react";
import Link from "next/link";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { getCollabDb } from "@/lib/collaborations/db";
import { verifySealedIntegrity } from "@/lib/collaborations/crypto";
import type { RgCollabSealedRecord } from "@/lib/collaborations/types";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Document Integrity Verification | RGodBeat Collaborations",
  robots: { index: false, follow: false },
};

export default async function VerifyCollaborationPage({
  params,
}: {
  params: Promise<{ verificationId: string }>;
}) {
  const { verificationId } = await params;
  const db = getCollabDb();

  const { data } = await db
    .from("rg_collab_sealed_records")
    .select("*")
    .eq("verification_id", verificationId.trim())
    .maybeSingle();

  if (!data) {
    return (
      <div className="min-h-screen bg-[#08080a] text-white flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-3xl bg-[#111018] border border-red-500/30 p-7 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-red-400 mx-auto" />
          <h1 className="text-lg font-extrabold text-white">Verification Record Not Found</h1>
          <p className="text-xs text-zinc-400">
            No sealed RGodBeat Collaboration record matches ID{" "}
            <strong className="font-mono text-zinc-200">{verificationId}</strong>.
          </p>
        </div>
      </div>
    );
  }

  const sealed = data as RgCollabSealedRecord;
  const check = verifySealedIntegrity(sealed);
  const workTitle =
    (sealed.canonical_snapshot?.work as { title?: string } | undefined)?.title || "RGodBeat Work";

  return (
    <div className="min-h-screen bg-[#08080a] text-white flex items-center justify-center p-5">
      <div
        className={`w-full max-w-lg rounded-3xl bg-[#111018] border p-6 sm:p-8 space-y-5 shadow-2xl ${
          check.authentic ? "border-emerald-500/45" : "border-red-500/55"
        }`}
      >
        <div className="flex items-center gap-3">
          {check.authentic ? (
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
          ) : (
            <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/40 text-red-300 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6" />
            </div>
          )}
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-400">
              RGODBEAT CRYPTOGRAPHIC VERIFICATION
            </div>
            <h1
              className={`text-xl font-extrabold ${
                check.authentic ? "text-emerald-300" : "text-red-300"
              }`}
            >
              {check.authentic ? "Authentic / Unaltered" : "Tampered / Hash Mismatch"}
            </h1>
          </div>
        </div>

        <div className="rounded-2xl bg-black/50 border border-white/[0.08] p-4 space-y-2 text-xs font-mono">
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Verification ID</span>
            <span className="text-amber-300 font-bold">{sealed.verification_id}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Work</span>
            <span className="text-white text-right">{workTitle}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Agreement Version</span>
            <span className="text-zinc-200">v{sealed.agreement_version}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Sealed (UTC)</span>
            <span className="text-zinc-200">{new Date(sealed.sealed_at_utc).toISOString()}</span>
          </div>
          <div className="pt-2 border-t border-white/[0.07]">
            <div className="text-zinc-500 mb-1">SHA-256 Fingerprint</div>
            <div className="text-[11px] text-emerald-300 break-all">{check.computedHash}</div>
          </div>
        </div>

        <p className="text-[11px] text-zinc-500 leading-relaxed">
          This check recomputes the SHA-256 hash directly from the immutable canonical snapshot stored at execution time. Private personal contact details are intentionally omitted from public verification.
        </p>

        <div className="text-center pt-1">
          <Link href="/" className="text-xs font-mono text-purple-400 hover:text-white">
            RGodBeat Studio →
          </Link>
        </div>
      </div>
    </div>
  );
}
