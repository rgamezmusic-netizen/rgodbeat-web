export type CollabStatus =
  | 'draft'
  | 'invited'
  | 'pending_review'
  | 'changes_requested'
  | 'approved'
  | 'partially_signed'
  | 'signed'
  | 'cancelled'
  | 'expired';

export type SignatureMode = 'typed' | 'drawn';

export interface RgCollabAdminProfile {
  id: boolean;
  legal_name: string;
  stage_name: string;
  contact_email: string;
  pro_affiliation: string | null;
  ipi_cae: string | null;
  publisher_name: string | null;
  default_signature_mode: SignatureMode;
  default_signature_data: string | null;
  updated_at: string;
}

export interface LinkedBeatPreview {
  id: string;
  title: string;
  slug: string;
  bpm: number | null;
  key: string | null;
  cover_url: string | null;
  preview_audio_url: string | null;
}

export interface CoCollaboratorEntry {
  legal_name: string;
  stage_name?: string | null;
  role?: string | null;
  email?: string | null;
  pro?: string | null;
  ipi_cae?: string | null;
  publisher?: string | null;
  composition_split: number;
  master_split: number;
}

export interface RgCollaboration {
  id: string;
  producer_id?: string | null;
  co_collaborators?: CoCollaboratorEntry[];
  status: CollabStatus;
  agreement_version: number;
  linked_beat_id: string | null;
  working_title: string | null;
  title_is_tbd: boolean;
  is_preexisting_material: boolean;
  rg_composition_split: number;
  collab_composition_split: number;
  rg_master_split: number;
  collab_master_split: number;
  custom_terms: string | null;
  admin_review_notes: string | null;
  rg_legal_name: string;
  rg_stage_name: string;
  rg_contact_email: string;
  rg_pro: string | null;
  rg_ipi_cae: string | null;
  rg_publisher: string | null;
  collab_invited_email: string | null;
  collab_legal_name: string | null;
  collab_stage_name: string | null;
  collab_email: string | null;
  collab_phone: string | null;
  collab_pro: string | null;
  collab_ipi_cae: string | null;
  collab_publisher: string | null;
  collab_proposed_title: string | null;
  collab_submitted_at: string | null;
  invite_expires_at: string | null;
  invite_revoked_at: string | null;
  approved_at: string | null;
  signed_at: string | null;
  created_at: string;
  updated_at: string;
  linked_beat?: LinkedBeatPreview | null;
}

/** Scoped public payload returned to the Collaborator Portal (never leaks admin internal notes/hashes). */
export interface CollaboratorPortalView {
  id: string;
  status: CollabStatus;
  agreement_version: number;
  working_title: string | null;
  title_is_tbd: boolean;
  is_preexisting_material: boolean;
  rg_composition_split: number;
  collab_composition_split: number;
  rg_master_split: number;
  collab_master_split: number;
  custom_terms: string | null;
  admin_review_notes: string | null;
  rg_stage_name: string;
  rg_legal_name: string;
  rg_contact_email: string;
  rg_pro: string | null;
  rg_ipi_cae: string | null;
  rg_publisher: string | null;
  collab_legal_name: string | null;
  collab_stage_name: string | null;
  collab_email: string | null;
  collab_phone: string | null;
  collab_pro: string | null;
  collab_ipi_cae: string | null;
  collab_publisher: string | null;
  collab_proposed_title: string | null;
  collab_submitted_at: string | null;
  invite_expires_at: string | null;
  linked_beat: LinkedBeatPreview | null;
  admin_signed?: boolean;
  collaborator_signed?: boolean;
  verification_id?: string | null;
  sha256_hash?: string | null;
  sealed_at_utc?: string | null;
}

export interface RgCollabSignature {
  id: string;
  collaboration_id: string;
  agreement_version: number;
  signer_role: 'admin' | 'collaborator';
  signer_legal_name: string;
  signer_email: string;
  signature_mode: SignatureMode;
  signature_data: string;
  consent_accepted: boolean;
  consent_text: string;
  signed_at_utc: string;
  ip_address: string;
  user_agent: string;
}

export interface RgCollabSealedRecord {
  id: string;
  collaboration_id: string;
  verification_id: string;
  agreement_version: number;
  canonical_snapshot: Record<string, unknown>;
  sha256_hash: string;
  sealed_at_utc: string;
}

export interface RgCollabAuditEvent {
  id: string;
  collaboration_id: string;
  actor_role: 'admin' | 'collaborator' | 'system';
  actor_label: string | null;
  event_type: string;
  agreement_version: number;
  payload: Record<string, unknown>;
  created_at: string;
}

export const PRO_OPTIONS = [
  'None',
  'BMI',
  'ASCAP',
  'SESAC',
  'GMR',
  'SOCAN',
  'PRS',
  'SGAE',
  'SACM',
  'SAYCO',
  'Other',
] as const;

export const COLLAB_STATUS_META: Record<
  CollabStatus,
  { label: string; badgeClass: string; description: string }
> = {
  draft: {
    label: 'Draft',
    badgeClass: 'bg-zinc-800/80 text-zinc-300 border-zinc-700',
    description: 'Internal draft before inviting collaborator.',
  },
  invited: {
    label: 'Invited',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    description: 'Waiting for collaborator to submit legal details.',
  },
  pending_review: {
    label: 'Pending Review',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    description: 'Collaborator submitted details — ready for RG review.',
  },
  changes_requested: {
    label: 'Changes Requested',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
    description: 'Sent back to collaborator for updates.',
  },
  approved: {
    label: 'Approved',
    badgeClass: 'bg-purple-500/20 text-purple-200 border-purple-400/40',
    description: 'Terms locked and ready for dual-party signature.',
  },
  partially_signed: {
    label: 'Partially Signed',
    badgeClass: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40',
    description: 'One party signed — waiting for the second signature.',
  },
  signed: {
    label: 'Signed',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    description: 'Fully executed and cryptographically sealed.',
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/35',
    description: 'Agreement cancelled and invite link invalidated.',
  },
  expired: {
    label: 'Expired',
    badgeClass: 'bg-zinc-900 text-zinc-500 border-zinc-800',
    description: 'Invite link expired before completion.',
  },
};

export function validateSplitPair(
  rgRaw: unknown,
  collabRaw: unknown,
  label: string
): { rg: number; collab: number } | { error: string } {
  const rg = Number(rgRaw);
  const collab = Number(collabRaw);
  if (!Number.isFinite(rg) || !Number.isFinite(collab)) {
    return { error: `${label} splits must be valid numbers.` };
  }
  if (rg < 0 || rg > 100 || collab < 0 || collab > 100) {
    return { error: `${label} splits must be between 0% and 100%.` };
  }
  const roundedRg = Math.round(rg * 100) / 100;
  const roundedCollab = Math.round(collab * 100) / 100;
  if (Math.abs(roundedRg + roundedCollab - 100) > 0.001) {
    return { error: `${label} splits must total exactly 100%.` };
  }
  return { rg: roundedRg, collab: roundedCollab };
}

export function displayWorkTitle(collab: {
  working_title?: string | null;
  collab_proposed_title?: string | null;
  title_is_tbd?: boolean;
  linked_beat?: { title?: string | null } | null;
}): string {
  const explicit = collab.working_title?.trim();
  if (explicit) return explicit;
  const proposed = collab.collab_proposed_title?.trim();
  if (proposed) return `${proposed} (Proposed)`;
  if (collab.linked_beat?.title?.trim()) return collab.linked_beat.title.trim();
  return collab.title_is_tbd ? 'Untitled (TBD)' : 'Untitled Track';
}
