import 'server-only';
import type { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchLinkedBeatPreview, recordCollabAuditEvent } from './db';
import {
  buildCanonicalSnapshot,
  computeSnapshotHash,
  generateVerificationId,
} from './crypto';
import { generateSignedCollaborationPdf } from './pdf';
import { COLLAB_REPLY_TO_EMAIL, sendCollabEmail } from './email';
import {
  displayWorkTitle,
  type RgCollaboration,
  type RgCollabSealedRecord,
  type RgCollabSignature,
  type SignatureMode,
} from './types';

export const LEGAL_ESIGN_CONSENT_TEXT =
  'I have reviewed the locked terms, ownership splits, and party information for this version and agree that my electronic signature is legally binding and equivalent to a handwritten signature.';

export function extractRequestAuditInfo(req: NextRequest): {
  ipAddress: string;
  userAgent: string;
} {
  const forwarded = req.headers.get('x-forwarded-for');
  const realIp = req.headers.get('x-real-ip');
  const ipAddress = (forwarded?.split(',')[0]?.trim() || realIp?.trim() || 'unknown').slice(0, 80);
  const userAgent = (req.headers.get('user-agent') || 'unknown').slice(0, 300);
  return { ipAddress, userAgent };
}

export function validateSignaturePayload(body: {
  signature_mode?: unknown;
  signature_data?: unknown;
  consent_accepted?: unknown;
}): { mode: SignatureMode; data: string } | { error: string } {
  if (body.consent_accepted !== true) {
    return { error: 'You must accept the legal electronic signature consent checkbox.' };
  }

  const mode: SignatureMode = body.signature_mode === 'drawn' ? 'drawn' : 'typed';
  const raw = typeof body.signature_data === 'string' ? body.signature_data.trim() : '';

  if (mode === 'drawn') {
    if (!raw.startsWith('data:image/png;base64,')) {
      return { error: 'Drawn signature must be a valid PNG canvas image.' };
    }
    if (raw.length < 200 || raw.length > 180_000) {
      return { error: 'Drawn signature is empty or exceeds size limit.' };
    }
  } else {
    if (raw.length < 2 || raw.length > 100) {
      return { error: 'Typed signature must be between 2 and 100 characters.' };
    }
  }

  return { mode, data: raw };
}

export async function executePartySignature(input: {
  db: SupabaseClient;
  req: NextRequest;
  collab: RgCollaboration;
  signerRole: 'admin' | 'collaborator';
  signerLegalName: string;
  signerEmail: string;
  signatureMode: SignatureMode;
  signatureData: string;
}): Promise<
  | {
      ok: true;
      status: 'partially_signed' | 'signed';
      signature: RgCollabSignature;
      sealedRecord: RgCollabSealedRecord | null;
      emailDelivery?: { producerSent: boolean; collaboratorSent: boolean };
    }
  | { ok: false; status: number; error: string }
> {
  const {
    db,
    req,
    collab,
    signerRole,
    signerLegalName,
    signerEmail,
    signatureMode,
    signatureData,
  } = input;

  if (collab.status !== 'approved' && collab.status !== 'partially_signed') {
    return {
      ok: false,
      status: 409,
      error: 'Agreement must be Approved (or Partially Signed) before signing.',
    };
  }

  // Check if this party already signed the current locked version
  const { data: existingSigsData } = await db
    .from('rg_collab_signatures')
    .select('*')
    .eq('collaboration_id', collab.id)
    .eq('agreement_version', collab.agreement_version);

  const existingSigs = (existingSigsData || []) as RgCollabSignature[];
  if (existingSigs.some((s) => s.signer_role === signerRole)) {
    return {
      ok: false,
      status: 409,
      error: `The ${signerRole} has already signed agreement v${collab.agreement_version}.`,
    };
  }

  const { ipAddress, userAgent } = extractRequestAuditInfo(req);
  const signedAtUtc = new Date().toISOString();

  const { data: insertedSig, error: sigErr } = await db
    .from('rg_collab_signatures')
    .insert({
      collaboration_id: collab.id,
      agreement_version: collab.agreement_version,
      signer_role: signerRole,
      signer_legal_name: signerLegalName,
      signer_email: signerEmail,
      signature_mode: signatureMode,
      signature_data: signatureData,
      consent_accepted: true,
      consent_text: LEGAL_ESIGN_CONSENT_TEXT,
      signed_at_utc: signedAtUtc,
      ip_address: ipAddress,
      user_agent: userAgent,
    })
    .select('*')
    .single();

  if (sigErr || !insertedSig) {
    return {
      ok: false,
      status: 500,
      error: sigErr?.message || 'Unable to record signature.',
    };
  }

  const newSig = insertedSig as RgCollabSignature;
  const allSigs = [...existingSigs, newSig];
  const adminSig = allSigs.find((s) => s.signer_role === 'admin');
  const collabSig = allSigs.find((s) => s.signer_role === 'collaborator');

  await recordCollabAuditEvent(db, {
    collaborationId: collab.id,
    actorRole: signerRole,
    actorLabel: `${signerLegalName} (${signerEmail})`,
    eventType: `${signerRole}_signed`,
    agreementVersion: collab.agreement_version,
    payload: { mode: signatureMode, ip_address: ipAddress },
  });

  // First signature -> move to partially_signed
  if (!adminSig || !collabSig) {
    await db
      .from('rg_collaborations')
      .update({ status: 'partially_signed' })
      .eq('id', collab.id);

    return {
      ok: true,
      status: 'partially_signed',
      signature: newSig,
      sealedRecord: null,
    };
  }

  // Second signature -> SEAL CRYPTOGRAPHICALLY (SHA-256) + LOCK AS SIGNED + EMAIL PDF TO BOTH PARTIES!
  const sealedAtUtc = new Date().toISOString();
  const verificationId = generateVerificationId();
  const linkedBeat = await fetchLinkedBeatPreview(db, collab.linked_beat_id);

  const canonicalSnapshot = buildCanonicalSnapshot({
    verificationId,
    sealedAtUtc,
    collab,
    linkedBeat,
    adminSig,
    collabSig,
  });
  const sha256Hash = computeSnapshotHash(canonicalSnapshot);

  const { data: sealedData, error: sealErr } = await db
    .from('rg_collab_sealed_records')
    .insert({
      collaboration_id: collab.id,
      verification_id: verificationId,
      agreement_version: collab.agreement_version,
      canonical_snapshot: canonicalSnapshot,
      sha256_hash: sha256Hash,
      sealed_at_utc: sealedAtUtc,
    })
    .select('*')
    .single();

  if (sealErr || !sealedData) {
    return {
      ok: false,
      status: 500,
      error: sealErr?.message || 'Unable to create cryptographic seal.',
    };
  }

  const sealedRecord = sealedData as RgCollabSealedRecord;

  await db
    .from('rg_collaborations')
    .update({ status: 'signed', signed_at: sealedAtUtc })
    .eq('id', collab.id);

  await recordCollabAuditEvent(db, {
    collaborationId: collab.id,
    actorRole: 'system',
    actorLabel: 'CryptoSeal',
    eventType: 'agreement_sealed_and_signed',
    agreementVersion: collab.agreement_version,
    payload: { verification_id: verificationId, sha256_hash: sha256Hash },
  });

  // Generate final immutable PDF & email copy to BOTH parties via Resend
  const origin = (
    req.nextUrl.origin ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://www.rgodbeat.com'
  ).replace(/\/+$/, '');
  const verifyUrl = `${origin}/collaborations/verify/${encodeURIComponent(verificationId)}`;
  const workTitle = displayWorkTitle({ ...collab, linked_beat: linkedBeat });

  let producerSent = false;
  let collaboratorSent = false;

  try {
    const pdfBytes = await generateSignedCollaborationPdf({
      collab,
      linkedBeat,
      adminSig,
      collabSig,
      sealed: sealedRecord,
      verifyUrl,
    });
    const pdfBase64 = Buffer.from(pdfBytes).toString('base64');
    const safeFilename = `RGodBeat-Collab-${verificationId}.pdf`;

    const subject = `Signed Agreement: ${workTitle} (${verificationId}) | RGodBeat`;
    const text = [
      `Your RGodBeat Collaboration Agreement is fully signed and cryptographically sealed.`,
      '',
      `Work: ${workTitle}`,
      `Verification ID: ${verificationId}`,
      `Version: v${sealedRecord.agreement_version}`,
      `SHA-256 Fingerprint: ${sha256Hash}`,
      `Verify authenticity: ${verifyUrl}`,
      '',
      `Your final immutable PDF copy is attached to this email.`,
      `Stems will be delivered manually via email. Official contact: ${COLLAB_REPLY_TO_EMAIL}`,
    ].join('\n');

    const html = `
      <div style="background:#08080a;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:24px 16px;">
        <div style="max-width:540px;margin:0 auto;background:#111018;border:1px solid rgba(52,211,153,0.35);border-radius:18px;padding:24px;">
          <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#34d399;font-weight:700;">
            RGODBEAT · SIGNED &amp; SEALED
          </div>
          <h1 style="margin:10px 0 8px;font-size:20px;color:#ffffff;">${workTitle}</h1>
          <p style="margin:0 0 16px;font-size:13px;color:#a1a1aa;">
            Both parties have executed agreement <strong>v${sealedRecord.agreement_version}</strong>. Your immutable signed PDF is attached.
          </p>
          <div style="background:#090910;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:12px;font-family:monospace;font-size:11px;color:#e4e4e7;margin-bottom:16px;">
            <div>Verification ID: <strong style="color:#fbbf24;">${verificationId}</strong></div>
            <div style="margin-top:4px;word-break:break-all;">SHA-256: ${sha256Hash}</div>
          </div>
          <a href="${verifyUrl}" style="display:inline-block;background:#10b981;color:#052e16;text-decoration:none;font-weight:700;font-size:12px;padding:10px 18px;border-radius:999px;">
            Verify Document Authenticity →
          </a>
          <p style="margin:16px 0 0;font-size:11px;color:#71717a;">
            Stems are delivered manually via email. Questions? Reply to <a href="mailto:${COLLAB_REPLY_TO_EMAIL}" style="color:#c084fc;">${COLLAB_REPLY_TO_EMAIL}</a>.
          </p>
        </div>
      </div>
    `;

    const attachment = [{ filename: safeFilename, content: pdfBase64 }];
    const [pRes, cRes] = await Promise.all([
      sendCollabEmail({
        to: collab.rg_contact_email || COLLAB_REPLY_TO_EMAIL,
        subject,
        text,
        html,
        attachments: attachment,
        idempotencyKey: `collab-signed-pdf:${verificationId}:producer`,
      }),
      collab.collab_email
        ? sendCollabEmail({
            to: collab.collab_email,
            subject,
            text,
            html,
            attachments: attachment,
            idempotencyKey: `collab-signed-pdf:${verificationId}:collaborator`,
          })
        : Promise.resolve({ sent: false }),
    ]);

    producerSent = pRes.sent;
    collaboratorSent = cRes.sent;

    await recordCollabAuditEvent(db, {
      collaborationId: collab.id,
      actorRole: 'system',
      actorLabel: 'Resend',
      eventType: 'final_pdf_emails_processed',
      agreementVersion: collab.agreement_version,
      payload: { producer_sent: producerSent, collaborator_sent: collaboratorSent },
    });
  } catch {
    // PDF is always downloadable on-demand from Admin & Collaborator Portal even if email skips
  }

  return {
    ok: true,
    status: 'signed',
    signature: newSig,
    sealedRecord,
    emailDelivery: { producerSent, collaboratorSent },
  };
}
