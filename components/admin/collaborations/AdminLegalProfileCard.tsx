"use client";

import React, { useState } from "react";
import { Check, ChevronDown, ChevronUp, Loader2, ShieldCheck } from "lucide-react";
import { PRO_OPTIONS, type RgCollabAdminProfile } from "@/lib/collaborations/types";

interface AdminLegalProfileCardProps {
  profile: RgCollabAdminProfile;
  onSaved: (next: RgCollabAdminProfile) => void;
}

export function AdminLegalProfileCard({ profile, onSaved }: AdminLegalProfileCardProps) {
  const isIncomplete = !profile.legal_name?.trim();
  const [expanded, setExpanded] = useState(isIncomplete);
  const [legalName, setLegalName] = useState(profile.legal_name || "");
  const [stageName, setStageName] = useState(profile.stage_name || "RGodBeat");
  const [contactEmail, setContactEmail] = useState(profile.contact_email || "rgodbeat@gmail.com");
  const [proAffiliation, setProAffiliation] = useState(profile.pro_affiliation || "None");
  const [ipiCae, setIpiCae] = useState(profile.ipi_cae || "");
  const [publisherName, setPublisherName] = useState(profile.publisher_name || "");
  const [sigMode, setSigMode] = useState<"typed" | "drawn">(
    profile.default_signature_mode === "drawn" ? "drawn" : "typed"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      const res = await fetch("/api/admin/collaborations/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legal_name: legalName,
          stage_name: stageName,
          contact_email: contactEmail,
          pro_affiliation: proAffiliation === "None" ? null : proAffiliation,
          ipi_cae: ipiCae || null,
          publisher_name: publisherName || null,
          default_signature_mode: sigMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to save profile.");
        return;
      }
      onSaved(data.profile);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch {
      setError("Network error while saving legal profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl bg-[#111018] border border-white/[0.08] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
              isIncomplete
                ? "bg-amber-500/15 border-amber-500/35 text-amber-300"
                : "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-white">RG Producer Legal Profile</span>
              {isIncomplete ? (
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Setup Required
                </span>
              ) : (
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Auto-Fills All Collabs
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {isIncomplete
                ? "Save your legal name, PRO, and IPI/CAE once so every collaboration auto-populates."
                : `${profile.legal_name} (${profile.stage_name}) · ${profile.contact_email}${
                    profile.pro_affiliation ? ` · ${profile.pro_affiliation}` : ""
                  }${profile.ipi_cae ? ` · IPI ${profile.ipi_cae}` : ""}`}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
        )}
      </button>

      {expanded && (
        <form onSubmit={handleSave} className="px-5 pb-5 pt-2 border-t border-white/[0.06] space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Legal Name *
              </label>
              <input
                type="text"
                required
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Rafael Gamez"
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Stage Name *
              </label>
              <input
                type="text"
                required
                value={stageName}
                onChange={(e) => setStageName(e.target.value)}
                placeholder="RGodBeat"
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Official Contact Email *
              </label>
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="rgodbeat@gmail.com"
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                PRO Affiliation
              </label>
              <select
                value={proAffiliation}
                onChange={(e) => setProAffiliation(e.target.value)}
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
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
                IPI / CAE Number
              </label>
              <input
                type="text"
                value={ipiCae}
                onChange={(e) => setIpiCae(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Publisher / Editorial
              </label>
              <input
                type="text"
                value={publisherName}
                onChange={(e) => setPublisherName(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-purple-500 px-3.5 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-xs font-mono text-zinc-400">
              <span>Default signature:</span>
              {(["typed", "drawn"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSigMode(m)}
                  className={`px-3 py-1 rounded-full border uppercase text-[11px] cursor-pointer transition-colors ${
                    sigMode === m
                      ? "bg-purple-500/25 border-purple-400/60 text-white font-bold"
                      : "bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-full bg-gradient-to-r from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500 text-white text-xs font-mono font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : savedNotice ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : null}
              <span>{savedNotice ? "Profile Saved" : "Save Legal Profile"}</span>
            </button>
          </div>

          {error && (
            <p className="text-xs font-mono text-red-300 bg-red-950/50 border border-red-500/30 rounded-xl px-3 py-2">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
