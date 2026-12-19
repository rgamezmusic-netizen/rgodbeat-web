import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  LinkedBeatPreview,
  RgCollaboration,
  RgCollabSealedRecord,
  RgCollabSignature,
} from './types';
import { displayWorkTitle } from './types';

/**
 * Deterministic canonical JSON serialization (recursively sorts all object keys)
 * so SHA-256 recomputation is 100% identical across Postgres JSONB round-trips.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
  return `{${entries.join(',')}}`;
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function generateVerificationId(): string {
  const year = new Date().getUTCFullYear();
  const code = randomBytes(5).toString('hex').toUpperCase();
  return `RGC-${year}-${code}`;
}

export interface CanonicalAgreementSnapshot {
  schema_version: '1.0';
  verification_id: string;
  collaboration_id: string;
  agreement_version: number;
  sealed_at_utc: string;
  work: {
    title: string;
    working_title: string | null;
    proposed_title: string | null;
    title_is_tbd: boolean;
    is_preexisting_material: boolean;
    linked_beat_title: string | null;
  };
  splits: {
    rg_composition_split: number;
    collab_composition_split: number;
    rg_master_split: number;
    collab_master_split: number;
  };
  custom_terms: string | null;
  parties: {
    producer: {
      legal_name: string;
      stage_name: string;
      contact_email: string;
      pro: string | null;
      ipi_cae: string | null;
      publisher: string | null;
    };
    collaborator: {
      legal_name: string;
      stage_name: string;
      email: string;
      phone: string | null;
      pro: string | null;
      ipi_cae: string | null;
      publisher: string | null;
    };
  };
  signatures: {
    admin: {
      signer_legal_name: string;
      signer_email: string;
      signature_mode: string;
      signature_sha256: string;
      consent_text: string;
      signed_at_utc: string;
      ip_address: string;
      user_agent: string;
    };
    collaborator: {
      signer_legal_name: string;
      signer_email: string;
      signature_mode: string;
      signature_sha256: string;
      consent_text: string;
      signed_at_utc: string;
      ip_address: string;
      user_agent: string;
    };
  };
}

export function buildCanonicalSnapshot(input: {
  verificationId: string;
  sealedAtUtc: string;
  collab: RgCollaboration;
  linkedBeat: LinkedBeatPreview | null;
  adminSig: RgCollabSignature;
  collabSig: RgCollabSignature;
}): CanonicalAgreementSnapshot {
  const { verificationId, sealedAtUtc, collab, linkedBeat, adminSig, collabSig } = input;
  return {
    schema_version: '1.0',
    verification_id: verificationId,
    collaboration_id: collab.id,
    agreement_version: collab.agreement_version,
    sealed_at_utc: sealedAtUtc,
    work: {
      title: displayWorkTitle({ ...collab, linked_beat: linkedBeat }),
      working_title: collab.working_title,
      proposed_title: collab.collab_proposed_title,
      title_is_tbd: collab.title_is_tbd,
      is_preexisting_material: collab.is_preexisting_material,
      linked_beat_title: linkedBeat?.title || null,
    },
    splits: {
      rg_composition_split: Number(collab.rg_composition_split),
      collab_composition_split: Number(collab.collab_composition_split),
      rg_master_split: Number(collab.rg_master_split),
      collab_master_split: Number(collab.collab_master_split),
    },
    custom_terms: collab.custom_terms,
    parties: {
      producer: {
        legal_name: collab.rg_legal_name,
        stage_name: collab.rg_stage_name,
        contact_email: collab.rg_contact_email,
        pro: collab.rg_pro,
        ipi_cae: collab.rg_ipi_cae,
        publisher: collab.rg_publisher,
      },
      collaborator: {
        legal_name: collab.collab_legal_name || '',
        stage_name: collab.collab_stage_name || '',
        email: collab.collab_email || '',
        phone: collab.collab_phone,
        pro: collab.collab_pro,
        ipi_cae: collab.collab_ipi_cae,
        publisher: collab.collab_publisher,
      },
    },
    signatures: {
      admin: {
        signer_legal_name: adminSig.signer_legal_name,
        signer_email: adminSig.signer_email,
        signature_mode: adminSig.signature_mode,
        signature_sha256: sha256Hex(adminSig.signature_data),
        consent_text: adminSig.consent_text,
        signed_at_utc: adminSig.signed_at_utc,
        ip_address: adminSig.ip_address,
        user_agent: adminSig.user_agent,
      },
      collaborator: {
        signer_legal_name: collabSig.signer_legal_name,
        signer_email: collabSig.signer_email,
        signature_mode: collabSig.signature_mode,
        signature_sha256: sha256Hex(collabSig.signature_data),
        consent_text: collabSig.consent_text,
        signed_at_utc: collabSig.signed_at_utc,
        ip_address: collabSig.ip_address,
        user_agent: collabSig.user_agent,
      },
    },
  };
}

export function computeSnapshotHash(snapshot: Record<string, unknown> | CanonicalAgreementSnapshot): string {
  return sha256Hex(canonicalJsonStringify(snapshot));
}

export function verifySealedIntegrity(sealed: Pick<RgCollabSealedRecord, 'canonical_snapshot' | 'sha256_hash'>): {
  authentic: boolean;
  computedHash: string;
  storedHash: string;
} {
  const computedHash = computeSnapshotHash(sealed.canonical_snapshot);
  const storedHash = sealed.sha256_hash;

  let authentic = false;
  if (computedHash.length === storedHash.length) {
    try {
      authentic = timingSafeEqual(
        Buffer.from(computedHash, 'utf8'),
        Buffer.from(storedHash, 'utf8')
      );
    } catch {
      authentic = false;
    }
  }

  return { authentic, computedHash, storedHash };
}
