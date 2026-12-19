import { NextRequest, NextResponse } from 'next/server';
import {
  fetchLinkedBeatPreview,
  getCollabDb,
  recordCollabAuditEvent,
} from '@/lib/collaborations/db';
import { hashInviteToken } from '@/lib/collaborations/tokens';
import {
  displayWorkTitle,
  type CollaboratorPortalView,
  type RgCollaboration,
} from '@/lib/collaborations/types';
import { COLLAB_REPLY_TO_EMAIL, sendCollabEmail } from '@/lib/collaborations/email';

export const dynamic = 'force-dynamic';

function toPortalView(
  row: RgCollaboration,
  linkedBeat: Awaited<ReturnType<typeof fetchLinkedBeatPreview>>
): CollaboratorPortalView {
  return {
    id: row.id,
    status: row.status,
    agreement_version: row.agreement_version,
    working_title: row.working_title,
    title_is_tbd: row.title_is_tbd,
    is_preexisting_material: row.is_preexisting_material,
    rg_composition_split: Number(row.rg_composition_split),
    collab_composition_split: Number(row.collab_composition_split),
    rg_master_split: Number(row.rg_master_split),
    collab_master_split: Number(row.collab_master_split),
    custom_terms: row.custom_terms,
    admin_review_notes: row.admin_review_notes,
    rg_stage_name: row.rg_stage_name,
    rg_legal_name: row.rg_legal_name,
    rg_contact_email: row.rg_contact_email,
    rg_pro: row.rg_pro,
    rg_ipi_cae: row.rg_ipi_cae,
    rg_publisher: row.rg_publisher,
    collab_legal_name: row.collab_legal_name,
    collab_stage_name: row.collab_stage_name,
    collab_email: row.collab_email,
    collab_phone: row.collab_phone,
    collab_pro: row.collab_pro,
    collab_ipi_cae: row.collab_ipi_cae,
    collab_publisher: row.collab_publisher,
    collab_proposed_title: row.collab_proposed_title,
    collab_submitted_at: row.collab_submitted_at,
    invite_expires_at: row.invite_expires_at,
    linked_beat: linkedBeat,
  };
}

async function resolveTokenCollaboration(rawToken: string) {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16 || trimmed.length > 128) {
    return { error: 'Invalid invite link.', status: 404 as const };
  }

  const db = getCollabDb();
  const tokenHash = hashInviteToken(trimmed);

  const { data, error } = await db
    .from('rg_collaborations')
    .select('*')
    .eq('invite_token_hash', tokenHash)
    .maybeSingle();

  if (error || !data) {
    return { error: 'This collaboration link is invalid or has been replaced.', status: 404 as const };
  }

  const row = data as RgCollaboration;
  if (row.invite_revoked_at || row.status === 'cancelled') {
    return { error: 'This collaboration link has been revoked or cancelled.', status: 410 as const };
  }

  // Signed agreements remain readable even after the original invite TTL passes
  if (
    row.status !== 'signed' &&
    row.invite_expires_at &&
    new Date(row.invite_expires_at).getTime() < Date.now()
  ) {
    if (row.status === 'invited' || row.status === 'changes_requested') {
      await db.from('rg_collaborations').update({ status: 'expired' }).eq('id', row.id);
    }
    return {
      error: 'This collaboration link has expired. Ask RGodBeat for a fresh link.',
      status: 410 as const,
    };
  }

  return { db, row };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const resolved = await resolveTokenCollaboration(token);
  if ('error' in resolved) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const [linkedBeat, sigsRes, sealedRes] = await Promise.all([
    fetchLinkedBeatPreview(resolved.db, resolved.row.linked_beat_id),
    resolved.db
      .from('rg_collab_signatures')
      .select('signer_role,agreement_version')
      .eq('collaboration_id', resolved.row.id)
      .eq('agreement_version', resolved.row.agreement_version),
    resolved.db
      .from('rg_collab_sealed_records')
      .select('verification_id,sha256_hash,sealed_at_utc')
      .eq('collaboration_id', resolved.row.id)
      .maybeSingle(),
  ]);

  const sigs = (sigsRes.data || []) as Array<{ signer_role: string }>;
  const sealed = sealedRes.data as {
    verification_id?: string;
    sha256_hash?: string;
    sealed_at_utc?: string;
  } | null;

  return NextResponse.json(
    {
      collaboration: {
        ...toPortalView(resolved.row, linkedBeat),
        admin_signed: sigs.some((s) => s.signer_role === 'admin'),
        collaborator_signed: sigs.some((s) => s.signer_role === 'collaborator'),
        verification_id: sealed?.verification_id || null,
        sha256_hash: sealed?.sha256_hash || null,
        sealed_at_utc: sealed?.sealed_at_utc || null,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const resolved = await resolveTokenCollaboration(token);
  if ('error' in resolved) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const { db, row } = resolved;

  if (!['invited', 'changes_requested', 'pending_review'].includes(row.status)) {
    return NextResponse.json(
      { error: 'This collaboration is no longer accepting detail edits.' },
      { status: 409 }
    );
  }

  let body: {
    collab_legal_name?: string;
    collab_stage_name?: string;
    collab_email?: string;
    collab_phone?: string | null;
    collab_pro?: string | null;
    collab_ipi_cae?: string | null;
    collab_publisher?: string | null;
    collab_proposed_title?: string | null;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const legalName = (body.collab_legal_name || '').trim().slice(0, 120);
  const stageName = (body.collab_stage_name || '').trim().slice(0, 80);
  const email = (body.collab_email || '').trim().toLowerCase().slice(0, 120);
  const phone = body.collab_phone?.trim().slice(0, 40) || null;
  const pro = body.collab_pro?.trim().slice(0, 60) || 'None';
  const ipi = body.collab_ipi_cae?.trim().slice(0, 40) || null;
  const publisher = body.collab_publisher?.trim().slice(0, 120) || null;
  const proposedTitle = row.title_is_tbd
    ? body.collab_proposed_title?.trim().slice(0, 140) || null
    : row.collab_proposed_title;

  if (!legalName) {
    return NextResponse.json({ error: 'Your full legal name is required.' }, { status: 400 });
  }
  if (!stageName) {
    return NextResponse.json({ error: 'Your artist / stage name is required.' }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'A valid email address is required.' }, { status: 400 });
  }

  const { data: updated, error } = await db
    .from('rg_collaborations')
    .update({
      status: 'pending_review',
      collab_legal_name: legalName,
      collab_stage_name: stageName,
      collab_email: email,
      collab_phone: phone,
      collab_pro: pro,
      collab_ipi_cae: ipi,
      collab_publisher: publisher,
      collab_proposed_title: proposedTitle,
      collab_submitted_at: new Date().toISOString(),
    })
    .eq('id', row.id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'Unable to submit your details.' },
      { status: 500 }
    );
  }

  await recordCollabAuditEvent(db, {
    collaborationId: row.id,
    actorRole: 'collaborator',
    actorLabel: `${stageName} (${email})`,
    eventType: 'collaborator_submitted',
    agreementVersion: row.agreement_version,
    payload: { pro, has_ipi: Boolean(ipi), has_publisher: Boolean(publisher) },
  });

  // Notify RG admin quietly via Resend (non-blocking if Resend isn't configured locally)
  const linkedBeat = await fetchLinkedBeatPreview(db, row.linked_beat_id);
  const title = displayWorkTitle({ ...updated, linked_beat: linkedBeat });
  const adminUrl = `${(process.env.NEXT_PUBLIC_SITE_URL || 'https://www.rgodbeat.com').replace(/\/+$/, '')}/admin/collaborations/${row.id}`;
  void sendCollabEmail({
    to: row.rg_contact_email || COLLAB_REPLY_TO_EMAIL,
    subject: `Pending Review: ${stageName} submitted details for ${title}`,
    text: `${stageName} (${legalName}, ${email}) submitted their collaboration details for "${title}".\nReview in Admin: ${adminUrl}`,
    html: `<p><strong>${stageName}</strong> (${legalName}, ${email}) submitted their collaboration details for <strong>${title}</strong>.</p><p><a href="${adminUrl}">Review in RG Admin →</a></p>`,
  });

  return NextResponse.json(
    { collaboration: toPortalView(updated as RgCollaboration, linkedBeat) },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
