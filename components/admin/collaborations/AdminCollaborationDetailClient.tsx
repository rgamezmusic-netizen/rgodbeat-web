"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  History,
  Link2,
  Loader2,
  Mail,
  Music2,
  Pencil,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  COLLAB_STATUS_META,
  displayWorkTitle,
  type RgCollabAuditEvent,
  type RgCollaboration,
  type RgCollabSealedRecord,
  type RgCollabSignature,
  type SignatureMode,
} from "@/lib/collaborations/types";
import { SignaturePad } from "@/components/collaborations/SignaturePad";

interface AdminCollaborationDetailClientProps {
  collaborationId: string;
}

export function AdminCollaborationDetailClient({
  collaborationId,
}: AdminCollaborationDetailClientProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [collab, setCollab] = useState<RgCollaboration | null>(null);
  const [events, setEvents] = useState<RgCollabAuditEvent[]>([]);
  const [signatures, setSignatures] = useState<RgCollabSignature[]>([]);
  const [sealedRecord, setSealedRecord] = useState<RgCollabSealedRecord | null>(null);
  const [emailConfigured, setEmailConfigured] = useState(false);

  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    authentic: boolean;
    computedHash: string;
    storedHash: string;
  } | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedRegSheet, setCopiedRegSheet] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  // Request changes form
  const [showChangesBox, setShowChangesBox] = useState(false);
  const [changeNotes, setChangeNotes] = useState("");

  // Edit terms/splits form
  const [editingTerms, setEditingTerms] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editTbd, setEditTbd] = useState(false);
  const [editPreexisting, setEditPreexisting] = useState(false);
  const [editRgComp, setEditRgComp] = useState("");
  const [editCollabComp, setEditCollabComp] = useState("");
  const [editRgMaster, setEditRgMaster] = useState("");
  const [editCollabMaster, setEditCollabMaster] = useState("");
  const [editCustomTerms, setEditCustomTerms] = useState("");

  // Regenerate Invite Confirmation Modal + Fresh Link Banner (UX Note #1!)
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [regenEmail, setRegenEmail] = useState("");
  const [regenSendEmail, setRegenSendEmail] = useState(false);
  const [freshInviteUrl, setFreshInviteUrl] = useState<string | null>(null);
  const [copiedFresh, setCopiedFresh] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/collaborations/${collaborationId}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to load collaboration.");
        return;
      }
      setError(null);
      const c = data.collaboration as RgCollaboration;
      setCollab(c);
      setEvents(data.events || []);
      setSignatures(data.signatures || []);
      setSealedRecord(data.sealedRecord || null);
      setEmailConfigured(Boolean(data.emailConfigured));
      setRegenEmail(c.collab_email || c.collab_invited_email || "");
    } catch {
      setError("Network error while loading collaboration.");
    } finally {
      setLoading(false);
    }
  }, [collaborationId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadDetail();
    }, 0);
    return () => clearTimeout(id);
  }, [loadDetail]);

  const openEditTerms = () => {
    if (!collab) return;
    setEditTitle(collab.working_title || "");
    setEditTbd(collab.title_is_tbd);
    setEditPreexisting(collab.is_preexisting_material);
    setEditRgComp(String(collab.rg_composition_split));
    setEditCollabComp(String(collab.collab_composition_split));
    setEditRgMaster(String(collab.rg_master_split));
    setEditCollabMaster(String(collab.collab_master_split));
    setEditCustomTerms(collab.custom_terms || "");
    setEditingTerms(true);
    setActionErr(null);
  };

  const runAction = async (
    action: string,
    payload: Record<string, unknown> = {}
  ): Promise<Record<string, unknown> | null> => {
    setBusyAction(action);
    setActionErr(null);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/admin/collaborations/${collaborationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionErr(data.error || "Action failed.");
        return null;
      }
      await loadDetail();
      return data;
    } catch {
      setActionErr("Network error.");
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await runAction("update", {
      working_title: editTbd ? null : editTitle,
      title_is_tbd: editTbd,
      is_preexisting_material: editPreexisting,
      rg_composition_split: editRgComp,
      collab_composition_split: editCollabComp,
      rg_master_split: editRgMaster,
      collab_master_split: editCollabMaster,
      custom_terms: editCustomTerms,
    });
    if (res) {
      setEditingTerms(false);
      setActionMsg(
        res.versionBumped
          ? "Terms updated — version incremented and status reset to Pending Review."
          : "Agreement terms updated."
      );
    }
  };

  const handleApprove = async () => {
    const res = await runAction("approve");
    if (res) {
      setActionMsg("Collaboration approved and terms locked. Ready for Phase 3 e-signature.");
    }
  };

  const handleRequestChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await runAction("request_changes", { admin_review_notes: changeNotes });
    if (res) {
      setShowChangesBox(false);
      setChangeNotes("");
      setActionMsg("Changes requested. Share the portal link (or regenerate & email) so the collaborator can update.");
    }
  };

  const handleConfirmRegenerate = async () => {
    const res = await runAction("regenerate_invite", {
      collab_invited_email: regenEmail || null,
      send_email: regenSendEmail && Boolean(regenEmail.trim()),
    });
    if (res && typeof res.inviteUrl === "string") {
      setFreshInviteUrl(res.inviteUrl);
      setConfirmRegen(false);
      const emailRes = res.emailResult as { sent?: boolean; reason?: string } | null;
      setActionMsg(
        emailRes
          ? emailRes.sent
            ? "New link generated (previous link invalidated) and sent via Resend."
            : `New link generated (previous link invalidated). Email skipped: ${emailRes.reason || "Resend not configured"}.`
          : "New invite link generated. The previous link has been invalidated."
      );
    }
  };

  const handleCopyFresh = async () => {
    if (!freshInviteUrl) return;
    try {
      await navigator.clipboard.writeText(freshInviteUrl);
      setCopiedFresh(true);
      setTimeout(() => setCopiedFresh(false), 2500);
    } catch {
      // Fallback select
    }
  };

  const handleAdminSign = async (payload: {
    signature_mode: SignatureMode;
    signature_data: string;
    consent_accepted: boolean;
  }) => {
    setSigning(true);
    setSignError(null);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/admin/collaborations/${collaborationId}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setSignError(data.error || "Unable to record signature.");
        return;
      }
      await loadDetail();
      setActionMsg(
        data.status === "signed"
          ? "Agreement fully signed, SHA-256 sealed, and PDF ready!"
          : "Your producer signature is recorded. Waiting for collaborator signature."
      );
    } catch {
      setSignError("Network error while signing.");
    } finally {
      setSigning(false);
    }
  };

  const handleRunIntegrityCheck = async () => {
    setVerifying(true);
    setActionErr(null);
    try {
      const res = await fetch(`/api/admin/collaborations/${collaborationId}/verify`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setActionErr(data.error || "Integrity check failed.");
        return;
      }
      setVerifyResult({
        authentic: Boolean(data.authentic),
        computedHash: data.computedHash,
        storedHash: data.storedHash,
      });
    } catch {
      setActionErr("Network error while verifying hash.");
    } finally {
      setVerifying(false);
    }
  };

  const handleCopyRegistrationSheet = async () => {
    if (!collab) return;
    const lines = [
      `=== REGISTRY SPLIT SHEET (BMI / ASCAP / SYMPHONIC / MLC) ===`,
      `Work Title: ${displayWorkTitle(collab)}`,
      `Agreement Version: v${collab.agreement_version} (${collab.status.toUpperCase()})`,
      collab.linked_beat ? `Reference Beat: ${collab.linked_beat.title}${collab.linked_beat.bpm ? ` (${collab.linked_beat.bpm} BPM)` : ""}` : null,
      ``,
      `1) PRODUCER (${collab.rg_stage_name || "RGodBeat"})`,
      `   Legal Name: ${collab.rg_legal_name || "Pending"}`,
      `   Email: ${collab.rg_contact_email}`,
      `   PRO: ${collab.rg_pro || "Pending"} | IPI/CAE: ${collab.rg_ipi_cae || "Pending"}`,
      `   Publisher: ${collab.rg_publisher || "Self-Published"}`,
      `   Publishing/Composition Split: ${collab.rg_composition_split}%`,
      `   Master Split: ${collab.rg_master_split}%`,
      ``,
      `2) COLLABORATOR (${collab.collab_stage_name || "Pending"})`,
      `   Legal Name: ${collab.collab_legal_name || "Pending"}`,
      `   Email: ${collab.collab_email || collab.collab_invited_email || "Pending"}`,
      `   PRO: ${collab.collab_pro || "None / Pending"} | IPI/CAE: ${collab.collab_ipi_cae || "None / Pending"}`,
      `   Publisher: ${collab.collab_publisher || "Self-Published"}`,
      `   Publishing/Composition Split: ${collab.collab_composition_split}%`,
      `   Master Split: ${collab.collab_master_split}%`,
    ];
    if (Array.isArray(collab.co_collaborators) && collab.co_collaborators.length > 0) {
      collab.co_collaborators.forEach((co, idx) => {
        lines.push(
          ``,
          `${idx + 3}) CO-COLLABORATOR (${co.stage_name || co.role || "Co-Writer"})`,
          `   Legal Name: ${co.legal_name}`,
          `   PRO: ${co.pro || "None"} | IPI/CAE: ${co.ipi_cae || "None"}`,
          `   Publisher: ${co.publisher || "Self-Published"}`,
          `   Publishing Split: ${co.composition_split}% | Master Split: ${co.master_split}%`
        );
      });
    }
    try {
      await navigator.clipboard.writeText(lines.filter((l) => l !== null).join("\n"));
      setCopiedRegSheet(true);
      setTimeout(() => setCopiedRegSheet(false), 2500);
    } catch {
      /* clipboard blocked */
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-sm font-mono text-zinc-400">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading collaboration...</span>
      </div>
    );
  }

  if (error || !collab) {
    return (
      <div className="space-y-4">
        <Link
          href="/admin/collaborations"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-400 hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Collaborations</span>
        </Link>
        <div className="rounded-2xl bg-red-950/40 border border-red-500/30 p-5 text-sm font-mono text-red-200">
          {error || "Collaboration not found."}
        </div>
      </div>
    );
  }

  const meta = COLLAB_STATUS_META[collab.status];
  const isLocked = collab.status === "signed";

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb + Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <Link
            href="/admin/collaborations"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-400 hover:text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Collaborations</span>
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              {displayWorkTitle(collab)}
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-full border text-[11px] font-mono font-bold uppercase ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-[11px] font-mono text-zinc-300">
              v{collab.agreement_version}
            </span>
          </div>
          <p className="text-xs text-zinc-400">{meta.description}</p>
        </div>

        {/* Primary Action Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyRegistrationSheet()}
            className="px-3.5 py-2 rounded-full bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-200 text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedRegSheet ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copiado para BMI/Symphonic</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar datos BMI / Symphonic</span>
              </>
            )}
          </button>

          {!isLocked && collab.status !== "cancelled" && (
            <>
            {collab.status === "pending_review" && (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleApprove()}
                  className="px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busyAction === "approve" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Approve</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setShowChangesBox((v) => !v)}
                  className="px-4 py-2 rounded-full bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/40 text-orange-200 text-xs font-mono font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Request Changes</span>
                </button>
              </>
            )}

            <a
              href={`/api/admin/collaborations/${collab.id}/pdf?draft=1`}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-mono text-zinc-200 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-amber-300" />
              <span>Preview Draft PDF</span>
            </a>

            <button
              type="button"
              onClick={openEditTerms}
              className="px-3.5 py-2 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-mono text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Terms</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmRegen(true)}
              className="px-3.5 py-2 rounded-full bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-200 text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Regenerate Link</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => {
                if (window.confirm("Cancel this collaboration and invalidate the invite link?")) {
                  void runAction("cancel");
                }
              }}
              className="px-3.5 py-2 rounded-full bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback Notices */}
      {actionMsg && (
        <div className="rounded-xl bg-emerald-950/50 border border-emerald-500/35 px-4 py-3 text-xs font-mono text-emerald-200">
          {actionMsg}
        </div>
      )}
      {actionErr && (
        <div className="rounded-xl bg-red-950/50 border border-red-500/35 px-4 py-3 text-xs font-mono text-red-200">
          {actionErr}
        </div>
      )}

      {/* Prominent Fresh Invite Link Banner */}
      {freshInviteUrl && (
        <div className="rounded-2xl bg-gradient-to-r from-purple-950/70 to-amber-950/40 border border-purple-400/50 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-amber-300 font-bold inline-flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5" />
              <span>New Private Invite Link (Previous Link Invalidated)</span>
            </span>
            <button
              type="button"
              onClick={() => setFreshInviteUrl(null)}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              readOnly
              value={freshInviteUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 rounded-xl bg-black/60 border border-white/15 px-3.5 py-2 text-xs font-mono text-purple-200 select-all"
            />
            <button
              type="button"
              onClick={() => void handleCopyFresh()}
              className="px-5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              {copiedFresh ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedFresh ? "Copied!" : "Copy Link"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Regenerate Link Confirmation Warning (UX Note #1) */}
      {confirmRegen && (
        <div className="rounded-2xl bg-[#16121f] border border-amber-400/50 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-white">
                Regenerate Invite Link?
              </h3>
              <p className="text-xs text-zinc-300">
                Generating a new link will <strong>immediately invalidate the previous invite link</strong>. Anyone opening the old link will see an invalid-link error.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                Collaborator Email (Optional)
              </label>
              <input
                type="email"
                value={regenEmail}
                onChange={(e) => setRegenEmail(e.target.value)}
                placeholder="artist@email.com"
                className="w-full rounded-xl bg-black/50 border border-white/10 px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
            <label className="inline-flex items-center gap-2 pb-2 text-xs font-mono text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={!regenEmail.trim() || !emailConfigured}
                checked={regenSendEmail}
                onChange={(e) => setRegenSendEmail(e.target.checked)}
                className="accent-purple-500"
              />
              <Mail className="w-3.5 h-3.5 text-purple-400" />
              <span>Email new link via Resend</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmRegen(false)}
              className="px-4 py-2 rounded-full text-xs font-mono text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyAction === "regenerate_invite"}
              onClick={() => void handleConfirmRegenerate()}
              className="px-5 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
            >
              {busyAction === "regenerate_invite" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Confirm &amp; Invalidate Old Link</span>
            </button>
          </div>
        </div>
      )}

      {/* Request Changes Box */}
      {showChangesBox && (
        <form
          onSubmit={handleRequestChanges}
          className="rounded-2xl bg-[#16121e] border border-orange-500/40 p-5 space-y-3"
        >
          <div className="text-sm font-bold text-orange-200">
            Request Changes from Collaborator
          </div>
          <textarea
            required
            rows={3}
            value={changeNotes}
            onChange={(e) => setChangeNotes(e.target.value)}
            placeholder="Explain clearly what needs to be corrected (e.g. legal name spelling, IPI number, or proposed track title)..."
            className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-orange-400 px-3.5 py-2.5 text-sm text-white focus:outline-none"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowChangesBox(false)}
              className="px-4 py-2 rounded-full text-xs font-mono text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyAction === "request_changes"}
              className="px-5 py-2 rounded-full bg-orange-500 hover:bg-orange-400 text-black text-xs font-mono font-extrabold uppercase tracking-wider cursor-pointer"
            >
              Send Back for Edits
            </button>
          </div>
        </form>
      )}

      {/* Inline Terms Editor (with Version Lock warning) */}
      {editingTerms && (
        <form
          onSubmit={handleSaveTerms}
          className="rounded-2xl bg-[#141220] border border-purple-500/45 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Edit Agreement Terms &amp; Splits</h3>
            {(collab.status === "approved" || collab.status === "partially_signed") && (
              <span className="text-[11px] font-mono text-amber-300">
                Editing after approval will bump version to v{collab.agreement_version + 1} &amp; reset to Pending Review
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-mono text-zinc-400">Working Title</label>
                <label className="inline-flex items-center gap-1 text-[11px] font-mono text-purple-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editTbd}
                    onChange={(e) => setEditTbd(e.target.checked)}
                  />
                  <span>TBD</span>
                </label>
              </div>
              <input
                type="text"
                disabled={editTbd}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl bg-black/50 border border-white/10 px-3 py-2 text-sm text-white disabled:opacity-40"
              />
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-black/40 border border-white/10 cursor-pointer self-end">
              <input
                type="checkbox"
                checked={editPreexisting}
                onChange={(e) => setEditPreexisting(e.target.checked)}
              />
              <span className="text-xs text-zinc-200">Instrumental is Pre-Existing Material</span>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-mono text-amber-300 mb-1">RG Comp %</label>
              <input
                type="number"
                required
                min={0}
                max={100}
                step="0.01"
                value={editRgComp}
                onChange={(e) => setEditRgComp(e.target.value)}
                className="w-full rounded-xl bg-black/60 border border-white/10 px-3 py-2 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono text-amber-300 mb-1">Collab Comp %</label>
              <input
                type="number"
                required
                min={0}
                max={100}
                step="0.01"
                value={editCollabComp}
                onChange={(e) => setEditCollabComp(e.target.value)}
                className="w-full rounded-xl bg-black/60 border border-white/10 px-3 py-2 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono text-purple-300 mb-1">RG Master %</label>
              <input
                type="number"
                required
                min={0}
                max={100}
                step="0.01"
                value={editRgMaster}
                onChange={(e) => setEditRgMaster(e.target.value)}
                className="w-full rounded-xl bg-black/60 border border-white/10 px-3 py-2 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono text-purple-300 mb-1">Collab Master %</label>
              <input
                type="number"
                required
                min={0}
                max={100}
                step="0.01"
                value={editCollabMaster}
                onChange={(e) => setEditCollabMaster(e.target.value)}
                className="w-full rounded-xl bg-black/60 border border-white/10 px-3 py-2 text-sm font-mono text-white"
              />
            </div>
          </div>

          <textarea
            rows={3}
            value={editCustomTerms}
            onChange={(e) => setEditCustomTerms(e.target.value)}
            placeholder="Custom notes / terms..."
            className="w-full rounded-xl bg-black/50 border border-white/10 px-3.5 py-2.5 text-sm text-white"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingTerms(false)}
              className="px-4 py-2 rounded-full text-xs font-mono text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyAction === "update"}
              className="px-5 py-2 rounded-full bg-purple-600 hover:bg-purple-500 text-white text-xs font-mono font-bold uppercase cursor-pointer"
            >
              Save Changes
            </button>
          </div>
        </form>
      )}

      {/* Main Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Splits & Terms Card */}
        <div className="rounded-2xl bg-[#111018] border border-white/[0.08] p-5 space-y-4">
          <div className="text-xs font-mono uppercase tracking-wider text-zinc-400">
            Splits &amp; Work Details
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-black/40 border border-amber-500/20 p-3.5">
              <div className="text-[10px] font-mono uppercase text-amber-300">
                Composition / Publishing
              </div>
              <div className="text-lg font-extrabold font-mono text-white mt-1">
                {collab.rg_composition_split}% / {collab.collab_composition_split}%
              </div>
              <div className="text-[11px] text-zinc-400">
                {collab.rg_stage_name} · Collaborator
              </div>
            </div>

            <div className="rounded-xl bg-black/40 border border-purple-500/20 p-3.5">
              <div className="text-[10px] font-mono uppercase text-purple-300">
                Master Ownership
              </div>
              <div className="text-lg font-extrabold font-mono text-white mt-1">
                {collab.rg_master_split}% / {collab.collab_master_split}%
              </div>
              <div className="text-[11px] text-zinc-400">
                {collab.rg_stage_name} · Collaborator
              </div>
            </div>
          </div>

          {collab.is_preexisting_material && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-200">
              <strong>Pre-Existing Material:</strong> Instrumental is documented as pre-existing material owned/created by {collab.rg_stage_name}.
            </div>
          )}

          {collab.linked_beat && (
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Music2 className="w-4 h-4 text-purple-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    {collab.linked_beat.title}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400">
                    {collab.linked_beat.bpm ? `${collab.linked_beat.bpm} BPM` : ""}{" "}
                    {collab.linked_beat.key ? `· ${collab.linked_beat.key}` : ""}
                  </div>
                </div>
              </div>
              {collab.linked_beat.preview_audio_url && (
                <audio
                  controls
                  preload="none"
                  src={collab.linked_beat.preview_audio_url}
                  className="h-8 max-w-[180px]"
                />
              )}
            </div>
          )}

          {collab.custom_terms && (
            <div className="space-y-1">
              <div className="text-[11px] font-mono uppercase text-zinc-500">Custom Terms</div>
              <p className="text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed bg-black/30 rounded-xl p-3 border border-white/[0.06]">
                {collab.custom_terms}
              </p>
            </div>
          )}
        </div>

        {/* Both Parties Legal Info */}
        <div className="rounded-2xl bg-[#111018] border border-white/[0.08] p-5 space-y-4">
          <div className="text-xs font-mono uppercase tracking-wider text-zinc-400">
            Parties Legal Information
          </div>

          <div className="rounded-xl bg-black/40 border border-white/[0.06] p-3.5 space-y-1 text-xs">
            <div className="text-[10px] font-mono uppercase text-purple-300 font-bold">
              Producer (Auto-Populated)
            </div>
            <div className="text-sm font-bold text-white">
              {collab.rg_legal_name} ({collab.rg_stage_name})
            </div>
            <div className="text-zinc-400">{collab.rg_contact_email}</div>
            <div className="text-zinc-500 font-mono text-[11px]">
              PRO: {collab.rg_pro || "None"} · IPI: {collab.rg_ipi_cae || "—"} · Publisher:{" "}
              {collab.rg_publisher || "—"}
            </div>
          </div>

          <div className="rounded-xl bg-black/40 border border-white/[0.06] p-3.5 space-y-1 text-xs">
            <div className="text-[10px] font-mono uppercase text-amber-300 font-bold">
              Collaborator
            </div>
            {collab.collab_legal_name ? (
              <>
                <div className="text-sm font-bold text-white">
                  {collab.collab_legal_name} ({collab.collab_stage_name})
                </div>
                <div className="text-zinc-400">
                  {collab.collab_email}
                  {collab.collab_phone ? ` · ${collab.collab_phone}` : ""}
                </div>
                <div className="text-zinc-500 font-mono text-[11px]">
                  PRO: {collab.collab_pro || "None"} · IPI: {collab.collab_ipi_cae || "—"} ·
                  Publisher: {collab.collab_publisher || "—"}
                </div>
                {collab.collab_proposed_title && (
                  <div className="text-purple-300 text-[11px] pt-1">
                    Proposed Title: <strong>{collab.collab_proposed_title}</strong>
                  </div>
                )}
              </>
            ) : (
              <div className="text-zinc-500 italic">
                Waiting for collaborator to submit their legal details via the private portal link.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Phase 3: Native E-Signature (when Approved or Partially Signed) */}
      {(collab.status === "approved" || collab.status === "partially_signed") && (
        <div className="rounded-2xl bg-[#111018] border border-purple-500/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-purple-300 font-bold">
                Native E-Signature · Agreement v{collab.agreement_version}
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Both parties sign this exact locked version. Once both sign, the agreement is SHA-256 sealed and immutable.
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <span
                className={`px-2.5 py-1 rounded-full border ${
                  signatures.some((s) => s.signer_role === "admin")
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-white/[0.04] border-white/10 text-zinc-400"
                }`}
              >
                Producer {signatures.some((s) => s.signer_role === "admin") ? "✓ Signed" : "Pending"}
              </span>
              <span
                className={`px-2.5 py-1 rounded-full border ${
                  signatures.some((s) => s.signer_role === "collaborator")
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-white/[0.04] border-white/10 text-zinc-400"
                }`}
              >
                Collaborator{" "}
                {signatures.some((s) => s.signer_role === "collaborator") ? "✓ Signed" : "Pending"}
              </span>
            </div>
          </div>

          {!signatures.some((s) => s.signer_role === "admin") ? (
            <SignaturePad
              defaultLegalName={collab.rg_legal_name}
              agreementVersion={collab.agreement_version}
              submitting={signing}
              error={signError}
              onSign={handleAdminSign}
            />
          ) : (
            <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/30 p-3.5 text-xs font-mono text-emerald-200">
              ✓ Your Producer signature is recorded on v{collab.agreement_version}. Waiting for the collaborator to sign via their portal link.
            </div>
          )}
        </div>
      )}

      {/* Phase 3: Cryptographic Seal, Final PDF Download & SHA-256 Integrity Check */}
      {collab.status === "signed" && sealedRecord && (
        <div className="rounded-2xl bg-gradient-to-br from-emerald-950/40 via-[#111018] to-purple-950/30 border border-emerald-500/40 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-white">
                  Signed &amp; Cryptographically Sealed (Immutable)
                </div>
                <div className="text-xs font-mono text-amber-300">
                  Verification ID: {sealedRecord.verification_id} · v{sealedRecord.agreement_version}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/api/admin/collaborations/${collab.id}/pdf`}
                className="px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Final PDF</span>
              </a>

              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleRunIntegrityCheck()}
                className="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/15 text-xs font-mono text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                {verifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>Integrity Check</span>
              </button>

              <Link
                href={`/collaborations/verify/${encodeURIComponent(sealedRecord.verification_id)}`}
                target="_blank"
                className="px-3.5 py-2 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-xs font-mono text-zinc-300 inline-flex items-center gap-1"
              >
                <span>Public Verify</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>

          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-3 text-[11px] font-mono space-y-1">
            <div className="text-zinc-500">Stored SHA-256 Fingerprint</div>
            <div className="text-emerald-300 break-all">{sealedRecord.sha256_hash}</div>
          </div>

          {verifyResult && (
            <div
              className={`rounded-xl border p-3.5 text-xs font-mono flex items-start gap-2.5 ${
                verifyResult.authentic
                  ? "bg-emerald-950/60 border-emerald-400/50 text-emerald-200"
                  : "bg-red-950/60 border-red-500/50 text-red-200"
              }`}
            >
              {verifyResult.authentic ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 min-w-0">
                <div className="font-bold">
                  {verifyResult.authentic
                    ? "AUTHENTIC / UNALTERED — Recomputed SHA-256 matches sealed snapshot."
                    : "TAMPERED — Recomputed SHA-256 does NOT match sealed hash!"}
                </div>
                <div className="text-[10px] text-zinc-400 break-all">
                  Recomputed: {verifyResult.computedHash}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Audit Timeline */}
      <div className="rounded-2xl bg-[#111018] border border-white/[0.08] p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-400">
          <History className="w-3.5 h-3.5 text-purple-400" />
          <span>Audit Timeline</span>
        </div>
        {events.length === 0 ? (
          <p className="text-xs text-zinc-500">No events logged yet.</p>
        ) : (
          <div className="space-y-2">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-white/[0.05] pb-2 last:border-0 last:pb-0"
              >
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-white/[0.05] font-mono text-[10px] text-purple-300">
                    v{ev.agreement_version}
                  </span>
                  <span className="font-mono text-zinc-200">{ev.event_type}</span>
                  {ev.actor_label && (
                    <span className="text-zinc-500">by {ev.actor_label}</span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-zinc-500">
                  {new Date(ev.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
