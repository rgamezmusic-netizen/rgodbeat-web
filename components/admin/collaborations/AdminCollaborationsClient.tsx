"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Copy,
  FileSignature,
  Loader2,
  Mail,
  Music2,
  Plus,
  X,
} from "lucide-react";
import {
  COLLAB_STATUS_META,
  displayWorkTitle,
  type LinkedBeatPreview,
  type RgCollabAdminProfile,
  type RgCollaboration,
} from "@/lib/collaborations/types";
import { AdminLegalProfileCard } from "./AdminLegalProfileCard";

export function AdminCollaborationsClient() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<RgCollabAdminProfile | null>(null);
  const [collaborations, setCollaborations] = useState<RgCollaboration[]>([]);
  const [beats, setBeats] = useState<LinkedBeatPreview[]>([]);
  const [emailConfigured, setEmailConfigured] = useState(false);

  // Create form state
  const [showCreate, setShowCreate] = useState(false);
  const [linkedBeatId, setLinkedBeatId] = useState("");
  const [workingTitle, setWorkingTitle] = useState("");
  const [titleIsTbd, setTitleIsTbd] = useState(false);
  const [isPreexisting, setIsPreexisting] = useState(false);
  const [rgCompSplit, setRgCompSplit] = useState("");
  const [collabCompSplit, setCollabCompSplit] = useState("");
  const [rgMasterSplit, setRgMasterSplit] = useState("");
  const [collabMasterSplit, setCollabMasterSplit] = useState("");
  const [customTerms, setCustomTerms] = useState("");
  const [invitedEmail, setInvitedEmail] = useState("");
  const [sendEmail, setSendEmail] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Prominent Newly Generated Invite Link Banner (shown immediately after creation!)
  const [createdBanner, setCreatedBanner] = useState<{
    id: string;
    title: string;
    inviteUrl: string;
    emailStatus?: string | null;
  } | null>(null);
  const [copiedBanner, setCopiedBanner] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/collaborations", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to load collaborations.");
        return;
      }
      setError(null);
      setCollaborations(data.collaborations || []);
      setProfile(data.profile || null);
      setBeats(data.beats || []);
      setEmailConfigured(Boolean(data.emailConfigured));
    } catch {
      setError("Network error while loading collaborations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(id);
  }, [loadData]);

  const handleCopyInvite = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedBanner(true);
      setTimeout(() => setCopiedBanner(false), 2500);
    } catch {
      // Fallback: user can select text directly
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/admin/collaborations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          linked_beat_id: linkedBeatId || null,
          working_title: titleIsTbd ? null : workingTitle,
          title_is_tbd: titleIsTbd,
          is_preexisting_material: isPreexisting,
          rg_composition_split: rgCompSplit,
          collab_composition_split: collabCompSplit,
          rg_master_split: rgMasterSplit,
          collab_master_split: collabMasterSplit,
          custom_terms: customTerms || null,
          collab_invited_email: invitedEmail || null,
          send_email: sendEmail && Boolean(invitedEmail.trim()),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Unable to create collaboration.");
        return;
      }

      const created = data.collaboration as RgCollaboration;
      const linkedBeat = created.linked_beat_id
        ? beats.find((b) => b.id === created.linked_beat_id) || null
        : null;

      if (data.inviteUrl) {
        setCreatedBanner({
          id: created.id,
          title: displayWorkTitle({ ...created, linked_beat: linkedBeat }),
          inviteUrl: data.inviteUrl,
          emailStatus: data.emailResult
            ? data.emailResult.sent
              ? "Invite email sent via Resend."
              : `Email skipped: ${data.emailResult.reason || "Not configured"}`
            : null,
        });
      }

      // Reset form and refresh list
      setShowCreate(false);
      setLinkedBeatId("");
      setWorkingTitle("");
      setTitleIsTbd(false);
      setIsPreexisting(false);
      setRgCompSplit("");
      setCollabCompSplit("");
      setRgMasterSplit("");
      setCollabMasterSplit("");
      setCustomTerms("");
      setInvitedEmail("");
      setSendEmail(false);
      await loadData();
    } catch {
      setFormError("Network error while creating collaboration.");
    } finally {
      setSubmitting(false);
    }
  };

  const pendingCount = collaborations.filter((c) => c.status === "pending_review").length;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FileSignature className="w-5 h-5 text-purple-400" />
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              RG Collaborations
            </h1>
            {pendingCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-mono font-bold">
                {pendingCount} Pending Review
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Private producer/artist split agreements, review workflow &amp; native e-sign. Separate from Beat Licensing.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setShowCreate((v) => !v);
          }}
          className="px-5 py-2.5 rounded-full bg-gradient-to-r from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500 text-white text-xs font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
        >
          {showCreate ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{showCreate ? "Close Form" : "New Collaboration"}</span>
        </button>
      </div>

      {/* Prominent Newly Generated Invite Link Banner (one-click copy for WhatsApp/DM!) */}
      {createdBanner && (
        <div className="rounded-2xl bg-gradient-to-r from-purple-950/70 via-[#151124] to-amber-950/40 border border-purple-400/50 p-5 space-y-3 shadow-[0_0_32px_rgba(168,85,247,0.2)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-widest text-amber-300 font-bold">
                Private Invite Link Ready — Copy Now
              </div>
              <h2 className="text-base font-bold text-white mt-0.5">
                {createdBanner.title}
              </h2>
              <p className="text-xs text-zinc-300 mt-0.5">
                For security, only the hashed token is stored in Supabase. Copy this link now to send via WhatsApp, DM, or email.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedBanner(null)}
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Dismiss banner"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              readOnly
              value={createdBanner.inviteUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-xs font-mono text-purple-200 select-all"
            />
            <button
              type="button"
              onClick={() => void handleCopyInvite(createdBanner.inviteUrl)}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
            >
              {copiedBanner ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedBanner ? "Copied!" : "Copy Link"}</span>
            </button>
            <Link
              href={`/admin/collaborations/${createdBanner.id}`}
              className="px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-xs font-mono text-white inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <span>Open</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {createdBanner.emailStatus && (
            <div className="text-[11px] font-mono text-zinc-300 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-purple-400" />
              <span>{createdBanner.emailStatus}</span>
            </div>
          )}
        </div>
      )}

      {/* Central Admin Legal Profile */}
      {profile && (
        <AdminLegalProfileCard profile={profile} onSaved={(next) => setProfile(next)} />
      )}

      {/* Create New Collaboration Form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl bg-[#111018] border border-purple-500/35 p-5 sm:p-6 space-y-5 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Create Collaboration Agreement</h2>
            <span className="text-[11px] font-mono text-zinc-400">
              Auto-populates RG Legal Profile
            </span>
          </div>

          {/* Track / Work Section */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Link Existing RG Beat (Optional Preview)
              </label>
              <select
                value={linkedBeatId}
                onChange={(e) => setLinkedBeatId(e.target.value)}
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
              >
                <option value="" className="bg-[#111018]">
                  — None (Custom / Unreleased Track) —
                </option>
                {beats.map((b) => (
                  <option key={b.id} value={b.id} className="bg-[#111018]">
                    {b.title} {b.bpm ? `(${b.bpm} BPM)` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  Working Title
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-purple-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={titleIsTbd}
                    onChange={(e) => setTitleIsTbd(e.target.checked)}
                    className="accent-purple-500"
                  />
                  <span>Title is TBD</span>
                </label>
              </div>
              <input
                type="text"
                disabled={titleIsTbd}
                value={workingTitle}
                onChange={(e) => setWorkingTitle(e.target.value)}
                placeholder={titleIsTbd ? "Collaborator can propose a title" : "e.g. Midnight Session"}
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white disabled:opacity-40 focus:outline-none"
              />
            </div>
          </div>

          {/* Pre-Existing Material Toggle */}
          <label className="flex items-start gap-3 p-3.5 rounded-xl bg-white/[0.025] border border-white/[0.08] cursor-pointer">
            <input
              type="checkbox"
              checked={isPreexisting}
              onChange={(e) => setIsPreexisting(e.target.checked)}
              className="mt-0.5 accent-amber-400"
            />
            <div>
              <div className="text-sm font-semibold text-white">
                Instrumental is Pre-Existing Material
              </div>
              <div className="text-xs text-zinc-400">
                Explicitly documented in the collaborator portal and final agreement.
              </div>
            </div>
          </label>

          {/* Explicit Separate Splits (No Silent Defaults!) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-black/40 border border-white/[0.08] space-y-3">
              <div className="text-xs font-mono font-bold uppercase tracking-wider text-amber-300">
                Composition / Publishing Split (Must = 100%)
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    RG % *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    step="0.01"
                    value={rgCompSplit}
                    onChange={(e) => setRgCompSplit(e.target.value)}
                    placeholder="50"
                    className="w-full rounded-xl bg-black/60 border border-white/10 focus:border-amber-400 px-3 py-2 text-sm text-white font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Collaborator % *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    step="0.01"
                    value={collabCompSplit}
                    onChange={(e) => setCollabCompSplit(e.target.value)}
                    placeholder="50"
                    className="w-full rounded-xl bg-black/60 border border-white/10 focus:border-amber-400 px-3 py-2 text-sm text-white font-mono focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-black/40 border border-white/[0.08] space-y-3">
              <div className="text-xs font-mono font-bold uppercase tracking-wider text-purple-300">
                Master Ownership Split (Must = 100%)
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    RG % *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    step="0.01"
                    value={rgMasterSplit}
                    onChange={(e) => setRgMasterSplit(e.target.value)}
                    placeholder="50"
                    className="w-full rounded-xl bg-black/60 border border-white/10 focus:border-purple-400 px-3 py-2 text-sm text-white font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Collaborator % *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    step="0.01"
                    value={collabMasterSplit}
                    onChange={(e) => setCollabMasterSplit(e.target.value)}
                    placeholder="50"
                    className="w-full rounded-xl bg-black/60 border border-white/10 focus:border-purple-400 px-3 py-2 text-sm text-white font-mono focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Custom Notes / Terms */}
          <div>
            <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
              Custom Notes / Terms (Credits, Distribution, Usage)
            </label>
            <textarea
              rows={3}
              value={customTerms}
              onChange={(e) => setCustomTerms(e.target.value)}
              placeholder='e.g. Producer credit: "Prod. by RGodBeat". Stems delivered manually via email upon final execution.'
              className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
            />
          </div>

          {/* Optional Collaborator Email + Resend Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Collaborator Email (Optional — can also share link via WhatsApp/DM)
              </label>
              <input
                type="email"
                value={invitedEmail}
                onChange={(e) => setInvitedEmail(e.target.value)}
                placeholder="artist@email.com"
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2.5 pb-2.5 text-xs font-mono text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={!invitedEmail.trim() || !emailConfigured}
                checked={sendEmail}
                onChange={(e) => setSendEmail(e.target.checked)}
                className="accent-purple-500"
              />
              <span>
                Send invite email via Resend
                {!emailConfigured ? " (Resend not configured locally)" : ""}
              </span>
            </label>
          </div>

          {formError && (
            <p className="text-xs font-mono text-red-300 bg-red-950/50 border border-red-500/30 rounded-xl px-3.5 py-2.5">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-full text-xs font-mono text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-full bg-gradient-to-r from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500 text-white text-xs font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Create &amp; Generate Invite Link</span>
            </button>
          </div>
        </form>
      )}

      {/* Collaborations List */}
      {loading ? (
        <div className="py-16 flex items-center justify-center text-zinc-400 gap-2 text-sm font-mono">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading collaborations...</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-red-950/40 border border-red-500/30 p-5 text-sm font-mono text-red-200">
          {error}
        </div>
      ) : collaborations.length === 0 ? (
        <div className="rounded-2xl bg-[#111018] border border-white/[0.07] py-14 px-6 text-center space-y-2">
          <FileSignature className="w-8 h-8 text-zinc-600 mx-auto" />
          <div className="text-sm font-bold text-white">No collaborations yet</div>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Save your RG Legal Profile above, then create your first collaboration to generate a private mobile portal link.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {collaborations.map((c) => {
            const meta = COLLAB_STATUS_META[c.status];
            return (
              <Link
                key={c.id}
                href={`/admin/collaborations/${c.id}`}
                className="group rounded-2xl bg-[#111018] hover:bg-[#161422] border border-white/[0.08] hover:border-purple-500/45 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-[10px] font-mono font-bold uppercase tracking-wider ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white/[0.05] text-[10px] font-mono text-zinc-300">
                      v{c.agreement_version}
                    </span>
                    {c.is_preexisting_material && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/25 text-[10px] font-mono text-amber-300">
                        Pre-existing Beat
                      </span>
                    )}
                    {c.linked_beat && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-purple-300">
                        <Music2 className="w-3 h-3" />
                        {c.linked_beat.title}
                      </span>
                    )}
                  </div>

                  <div className="text-base font-bold text-white truncate">
                    {displayWorkTitle(c)}
                  </div>

                  <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      Collaborator:{" "}
                      <strong className="text-zinc-200">
                        {c.collab_stage_name || c.collab_legal_name || c.collab_invited_email || "Awaiting submission"}
                      </strong>
                    </span>
                    <span>·</span>
                    <span className="font-mono text-[11px] text-amber-300/90">
                      Comp {c.rg_composition_split}/{c.collab_composition_split}
                    </span>
                    <span>·</span>
                    <span className="font-mono text-[11px] text-purple-300/90">
                      Master {c.rg_master_split}/{c.collab_master_split}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span className="text-[11px] font-mono text-zinc-500">
                    {new Date(c.updated_at).toLocaleDateString()}
                  </span>
                  <span className="px-3.5 py-1.5 rounded-full bg-white/[0.05] group-hover:bg-purple-500/25 text-xs font-mono text-zinc-200 group-hover:text-white inline-flex items-center gap-1.5 transition-colors">
                    <span>{c.status === "pending_review" ? "Review" : "Manage"}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
