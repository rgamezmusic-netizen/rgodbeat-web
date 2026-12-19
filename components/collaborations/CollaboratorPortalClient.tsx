"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  Lock,
  Music2,
  ShieldCheck,
} from "lucide-react";
import {
  COLLAB_STATUS_META,
  displayWorkTitle,
  PRO_OPTIONS,
  type CollaboratorPortalView,
  type SignatureMode,
} from "@/lib/collaborations/types";
import { SignaturePad } from "./SignaturePad";
import { useLanguage } from "@/contexts/LanguageContext";

interface CollaboratorPortalClientProps {
  token: string;
}

export function CollaboratorPortalClient({ token }: CollaboratorPortalClientProps) {
  const { lang, setLang } = useLanguage();
  const es = lang === "es";
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [collab, setCollab] = useState<CollaboratorPortalView | null>(null);

  // Collaborator Industry Form
  const [legalName, setLegalName] = useState("");
  const [stageName, setStageName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [pro, setPro] = useState("None");
  const [ipiCae, setIpiCae] = useState("");
  const [publisher, setPublisher] = useState("");
  const [proposedTitle, setProposedTitle] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  const loadPortal = useCallback(async () => {
    try {
      const res = await fetch(`/api/collaborations/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error || "Unable to open collaboration portal.");
        return;
      }
      setLoadError(null);
      const c = data.collaboration as CollaboratorPortalView;
      setCollab(c);
      setLegalName(c.collab_legal_name || "");
      setStageName(c.collab_stage_name || "");
      setEmail(c.collab_email || "");
      setPhone(c.collab_phone || "");
      setPro(c.collab_pro || "None");
      setIpiCae(c.collab_ipi_cae || "");
      setPublisher(c.collab_publisher || "");
      setProposedTitle(c.collab_proposed_title || "");
    } catch {
      setLoadError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadPortal();
    }, 0);
    return () => clearTimeout(id);
  }, [loadPortal]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    setJustSubmitted(false);
    try {
      const res = await fetch(`/api/collaborations/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collab_legal_name: legalName,
          collab_stage_name: stageName,
          collab_email: email,
          collab_phone: phone || null,
          collab_pro: pro,
          collab_ipi_cae: ipiCae || null,
          collab_publisher: publisher || null,
          collab_proposed_title: proposedTitle || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || "Unable to submit your details.");
        return;
      }
      setCollab(data.collaboration);
      setJustSubmitted(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setSubmitError("Network error while submitting. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCollaboratorSign = async (payload: {
    signature_mode: SignatureMode;
    signature_data: string;
    consent_accepted: boolean;
  }) => {
    setSigning(true);
    setSignError(null);
    try {
      const res = await fetch(`/api/collaborations/${encodeURIComponent(token)}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setSignError(data.error || "Unable to record your signature.");
        return;
      }
      await loadPortal();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setSignError("Network error while signing. Please try again.");
    } finally {
      setSigning(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#08080a] text-white flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-7 h-7 animate-spin text-purple-400" />
          <div className="text-xs font-mono uppercase tracking-[0.2em] text-zinc-400">
            Loading RGodBeat Portal...
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !collab) {
    return (
      <div className="min-h-screen bg-[#08080a] text-white flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-3xl bg-[#111018] border border-white/10 p-7 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-300 flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-lg font-extrabold text-white">Link Unavailable</h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            {loadError || "This private collaboration link is invalid or expired."}
          </p>
          <p className="text-xs font-mono text-zinc-500 pt-2">
            Need help? Contact{" "}
            <a href="mailto:rgodbeat@gmail.com" className="text-purple-400 underline">
              rgodbeat@gmail.com
            </a>
          </p>
        </div>
      </div>
    );
  }

  const statusMeta = COLLAB_STATUS_META[collab.status];
  const canEditDetails =
    collab.status === "invited" ||
    collab.status === "changes_requested" ||
    collab.status === "pending_review";

  return (
    <div className="min-h-screen bg-[#08080a] text-white pb-14 selection:bg-purple-500/30">
      {/* Compact Branded Mobile Header */}
      <header className="sticky top-0 z-30 bg-[#08080a]/90 backdrop-blur-md border-b border-white/[0.07] px-4 py-3.5">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-purple-400 shadow-[0_0_10px_#c084fc]" />
            <span className="text-xs font-mono font-extrabold uppercase tracking-[0.2em] text-white">
              RGODBEAT
            </span>
            <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/30 text-purple-300">
              Collab
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="inline-flex p-0.5 rounded-full bg-white/[0.06] border border-white/10 text-[10px] font-mono">
              <button
                type="button"
                onClick={() => setLang("en")}
                className={`px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
                  !es ? "bg-purple-600 text-white font-bold" : "text-zinc-400 hover:text-white"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang("es")}
                className={`px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
                  es ? "bg-purple-600 text-white font-bold" : "text-zinc-400 hover:text-white"
                }`}
              >
                ES
              </button>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full border text-[10px] font-mono font-bold uppercase ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </span>
            <span className="text-[10px] font-mono text-zinc-500">v{collab.agreement_version}</span>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-6 space-y-5">
        {/* Title Hero */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-purple-300">
            {es ? "Portal Privado de Colaboración" : "Private Collaboration Portal"}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {displayWorkTitle(collab)}
          </h1>
          <p className="text-xs text-zinc-400">
            {es ? "Productor:" : "Producer:"}{" "}
            <strong className="text-zinc-200">{collab.rg_stage_name}</strong> ({collab.rg_legal_name})
          </p>
        </div>

        {/* Success Notice */}
        {justSubmitted && (
          <div className="rounded-2xl bg-emerald-950/50 border border-emerald-500/40 p-4 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="text-sm font-bold text-emerald-200">Details Submitted for Review</div>
              <p className="text-xs text-emerald-100/80 leading-relaxed">
                {collab.rg_stage_name} has been notified. Once your details are approved, you&apos;ll be able to review and sign the final locked agreement here.
              </p>
            </div>
          </div>
        )}

        {/* Changes Requested Banner */}
        {collab.status === "changes_requested" && collab.admin_review_notes && (
          <div className="rounded-2xl bg-orange-950/50 border border-orange-500/45 p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-mono font-bold uppercase tracking-wider text-orange-300">
                Updates Requested by {collab.rg_stage_name}
              </div>
              <p className="text-sm text-orange-100 leading-relaxed">{collab.admin_review_notes}</p>
            </div>
          </div>
        )}

        {/* Optional Linked Beat Audio Preview */}
        {collab.linked_beat && (
          <div className="rounded-2xl bg-[#111018] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center gap-3">
              {collab.linked_beat.cover_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={collab.linked_beat.cover_url}
                  alt={collab.linked_beat.title}
                  className="w-12 h-12 rounded-xl object-cover ring-1 ring-white/15 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-purple-500/20 flex items-center justify-center shrink-0">
                  <Music2 className="w-5 h-5 text-purple-300" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase tracking-wider text-purple-300">
                  Reference Beat
                </div>
                <div className="text-sm font-bold text-white truncate">
                  {collab.linked_beat.title}
                </div>
                <div className="text-[11px] font-mono text-zinc-400">
                  {collab.linked_beat.bpm ? `${collab.linked_beat.bpm} BPM` : ""}
                  {collab.linked_beat.key ? ` · ${collab.linked_beat.key}` : ""}
                </div>
              </div>
            </div>
            {collab.linked_beat.preview_audio_url && (
              <audio
                controls
                preload="none"
                controlsList="nodownload"
                src={collab.linked_beat.preview_audio_url}
                className="w-full h-10"
              />
            )}
          </div>
        )}

        {/* Splits Summary Card */}
        <div className="rounded-2xl bg-[#111018] border border-white/[0.08] p-4 sm:p-5 space-y-3.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            {es ? "Resumen de Splits Propuestos" : "Proposed Split Summary"}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-black/45 border border-amber-500/25 p-3.5 space-y-1">
              <div className="text-[10px] font-mono uppercase text-amber-300 font-bold">
                {es ? "Composición / Pub." : "Composition / Pub."}
              </div>
              <div className="text-xl font-black font-mono text-white">
                {collab.collab_composition_split}%
              </div>
              <div className="text-[11px] text-zinc-400">
                {es ? "Tú" : "You"} · {collab.rg_stage_name} {collab.rg_composition_split}%
              </div>
            </div>

            <div className="rounded-2xl bg-black/45 border border-purple-500/25 p-3.5 space-y-1">
              <div className="text-[10px] font-mono uppercase text-purple-300 font-bold">
                {es ? "Master / Fonograma" : "Master Ownership"}
              </div>
              <div className="text-xl font-black font-mono text-white">
                {collab.collab_master_split}%
              </div>
              <div className="text-[11px] text-zinc-400">
                {es ? "Tú" : "You"} · {collab.rg_stage_name} {collab.rg_master_split}%
              </div>
            </div>
          </div>

          {collab.is_preexisting_material && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 flex items-start gap-2.5 text-xs text-amber-100 leading-relaxed">
              <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>
                <strong>Pre-Existing Instrumental:</strong> This instrumental is pre-existing material created by {collab.rg_stage_name}, documented explicitly in the agreement.
              </span>
            </div>
          )}

          {collab.custom_terms && (
            <div className="rounded-xl bg-black/35 border border-white/[0.06] p-3.5 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                <FileText className="w-3 h-3" />
                <span>Terms &amp; Notes</span>
              </div>
              <p className="text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed">
                {collab.custom_terms}
              </p>
            </div>
          )}
        </div>

        {/* Phase 3: Native E-Sign Flow (Approved or Partially Signed) */}
        {(collab.status === "approved" || collab.status === "partially_signed") && (
          <div className="rounded-2xl bg-[#111018] border border-purple-400/45 p-4 sm:p-6 space-y-4 shadow-xl">
            <div className="space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-purple-300 font-bold">
                Agreement v{collab.agreement_version} Locked &amp; Ready to Sign
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Your details and splits have been approved. Review the summary above and sign below.
              </p>
            </div>

            {collab.collaborator_signed ? (
              <div className="rounded-xl bg-emerald-950/45 border border-emerald-500/35 p-4 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-emerald-200">
                    Your Signature Is Recorded
                  </div>
                  <p className="text-xs text-emerald-100/80">
                    Waiting for {collab.rg_stage_name} to countersign. Once both signatures are complete, you&apos;ll receive your final sealed PDF by email and can download it right here.
                  </p>
                </div>
              </div>
            ) : (
              <SignaturePad
                defaultLegalName={collab.collab_legal_name || ""}
                agreementVersion={collab.agreement_version}
                submitting={signing}
                error={signError}
                onSign={handleCollaboratorSign}
              />
            )}
          </div>
        )}

        {/* Phase 3: Fully Signed & Sealed PDF Download */}
        {collab.status === "signed" && (
          <div className="rounded-2xl bg-gradient-to-br from-emerald-950/50 via-[#111018] to-purple-950/35 border border-emerald-500/45 p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="text-base font-extrabold text-white">
                  Agreement Signed &amp; Sealed
                </div>
                {collab.verification_id && (
                  <div className="text-xs font-mono text-amber-300">
                    ID: {collab.verification_id} · v{collab.agreement_version}
                  </div>
                )}
              </div>
            </div>

            {collab.sha256_hash && (
              <div className="rounded-xl bg-black/50 border border-white/[0.08] p-3 text-[10px] font-mono">
                <div className="text-zinc-500 mb-0.5">SHA-256 Fingerprint</div>
                <div className="text-emerald-300 break-all">{collab.sha256_hash}</div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <a
                href={`/api/collaborations/${encodeURIComponent(token)}/pdf`}
                className="flex-1 min-h-[46px] rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Download Final PDF</span>
              </a>
              {collab.verification_id && (
                <Link
                  href={`/collaborations/verify/${encodeURIComponent(collab.verification_id)}`}
                  className="min-h-[46px] px-5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-mono text-white inline-flex items-center justify-center gap-1.5"
                >
                  <span>Verify</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>

            <p className="text-[11px] text-zinc-400 leading-relaxed">
              A copy has been emailed to both parties (when email delivery is active). Stems are delivered manually via email.
            </p>
          </div>
        )}

        {/* Mobile-First Collaborator Industry Details Form */}
        {canEditDetails && (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl bg-[#111018] border border-white/[0.08] p-4 sm:p-6 space-y-4"
          >
            <div className="space-y-0.5">
              <h2 className="text-base font-bold text-white">
                {es ? "Tus Datos de Industria" : "Your Industry Details"}
              </h2>
              <p className="text-xs text-zinc-400">
                {es
                  ? "Se usan para preparar el split sheet y registrar créditos correctamente."
                  : "Used to prepare the split sheet and register credits accurately."}
              </p>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                  Full Legal Name *
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="As it appears on legal ID / PRO"
                  className="w-full min-h-[46px] rounded-xl bg-black/55 border border-white/12 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                  Artist / Stage Name *
                </label>
                <input
                  type="text"
                  required
                  value={stageName}
                  onChange={(e) => setStageName(e.target.value)}
                  placeholder="Your public artist or producer name"
                  className="w-full min-h-[46px] rounded-xl bg-black/55 border border-white/12 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                    Email *
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@email.com"
                    className="w-full min-h-[46px] rounded-xl bg-black/55 border border-white/12 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                    Phone (Optional)
                  </label>
                  <input
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 ..."
                    className="w-full min-h-[46px] rounded-xl bg-black/55 border border-white/12 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                    PRO Affiliation
                  </label>
                  <select
                    value={pro}
                    onChange={(e) => setPro(e.target.value)}
                    className="w-full min-h-[46px] rounded-xl bg-black/55 border border-white/12 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white focus:outline-none"
                  >
                    {PRO_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} className="bg-[#111018]">
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                    IPI / CAE Number (Optional)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={ipiCae}
                    onChange={(e) => setIpiCae(e.target.value)}
                    placeholder="9–11 digits"
                    className="w-full min-h-[46px] rounded-xl bg-black/55 border border-white/12 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                  Publisher / Editorial (Optional)
                </label>
                <input
                  type="text"
                  value={publisher}
                  onChange={(e) => setPublisher(e.target.value)}
                  placeholder="Leave blank if self-published"
                  className="w-full min-h-[46px] rounded-xl bg-black/55 border border-white/12 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                />
              </div>

              {collab.title_is_tbd && (
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-purple-300 mb-1.5">
                    Proposed Track Title (Title is TBD)
                  </label>
                  <input
                    type="text"
                    value={proposedTitle}
                    onChange={(e) => setProposedTitle(e.target.value)}
                    placeholder="Enter working title if decided"
                    className="w-full min-h-[46px] rounded-xl bg-black/55 border border-purple-500/35 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {submitError && (
              <div className="rounded-xl bg-red-950/50 border border-red-500/35 px-3.5 py-2.5 text-xs font-mono text-red-200">
                {submitError}
              </div>
            )}

            {/* Explicit Non-Binding Review Disclaimer */}
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 text-[11px] text-zinc-400 leading-relaxed">
              <strong className="text-zinc-200">{es ? "Solo Revisión:" : "Review Only:"}</strong>{" "}
              {es
                ? "Enviar tus datos NO constituye un contrato firmado. Ambas partes revisarán y firmarán la versión final bloqueada después de la aprobación."
                : "Submitting your information does not constitute a signed contract. Both parties will review and sign the final locked version only after approval."}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500 text-white text-xs font-mono font-extrabold uppercase tracking-[0.15em] shadow-[0_0_24px_rgba(168,85,247,0.35)] inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {collab.status === "pending_review"
                  ? es
                    ? "Actualizar Datos Enviados"
                    : "Update Submitted Details"
                  : es
                    ? "Enviar Datos para Revisión"
                    : "Submit Details for Review"}
              </span>
            </button>
          </form>
        )}

        {/* Footer Contact */}
        <footer className="text-center text-[11px] font-mono text-zinc-600 pt-2">
          RGodBeat Studio · Official contact:{" "}
          <a href="mailto:rgodbeat@gmail.com" className="text-zinc-400 hover:text-purple-300 underline">
            rgodbeat@gmail.com
          </a>
        </footer>
      </main>
    </div>
  );
}
