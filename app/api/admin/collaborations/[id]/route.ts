import { NextRequest, NextResponse } from 'next/server';
import {
  fetchLinkedBeatPreview,
  getCollabDb,
  recordCollabAuditEvent,
  requireAdminApi,
} from '@/lib/collaborations/db';
import {
  buildCollaboratorPortalUrl,
  DEFAULT_INVITE_TTL_DAYS,
  generateInviteToken,
} from '@/lib/collaborations/tokens';
import {
  displayWorkTitle,
  validateSplitPair,
  type RgCollaboration,
} from '@/lib/collaborations/types';
import { isCollabEmailConfigured, sendCollaboratorInviteEmail } from '@/lib/collaborations/email';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getCollabDb();

  const [collabRes, eventsRes, sigsRes, sealedRes] = await Promise.all([
    db.from('rg_collaborations').select('*').eq('id', id).maybeSingle(),
    db
      .from('rg_collab_audit_events')
      .select('*')
      .eq('collaboration_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
    db
      .from('rg_collab_signatures')
      .select('*')
      .eq('collaboration_id', id)
      .order('signed_at_utc', { ascending: true }),
    db.from('rg_collab_sealed_records').select('*').eq('collaboration_id', id).maybeSingle(),
  ]);

  if (collabRes.error) {
    return NextResponse.json({ error: collabRes.error.message }, { status: 500 });
  }
  if (!collabRes.data) {
    return NextResponse.json({ error: 'Collaboration not found.' }, { status: 404 });
  }

  const row = collabRes.data as RgCollaboration;
  const linkedBeat = await fetchLinkedBeatPreview(db, row.linked_beat_id);
  const currentVersionSigs = (sigsRes.data || []).filter(
    (s) => (s as { agreement_version?: number }).agreement_version === row.agreement_version
  );

  return NextResponse.json(
    {
      collaboration: { ...row, invite_token_hash: undefined, linked_beat: linkedBeat },
      events: eventsRes.data || [],
      signatures: currentVersionSigs,
      sealedRecord: sealedRes.data || null,
      emailConfigured: isCollabEmailConfigured(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: {
    action?:
      | 'update'
      | 'approve'
      | 'request_changes'
      | 'regenerate_invite'
      | 'revoke_invite'
      | 'cancel';
    working_title?: string | null;
    title_is_tbd?: boolean;
    is_preexisting_material?: boolean;
    rg_composition_split?: number | string;
    collab_composition_split?: number | string;
    rg_master_split?: number | string;
    collab_master_split?: number | string;
    custom_terms?: string | null;
    admin_review_notes?: string | null;
    collab_invited_email?: string | null;
    send_email?: boolean;
    invite_ttl_days?: number;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const db = getCollabDb();
  const { data: existingData, error: fetchErr } = await db
    .from('rg_collaborations')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr || !existingData) {
    return NextResponse.json({ error: 'Collaboration not found.' }, { status: 404 });
  }

  const existing = existingData as RgCollaboration;
  if (existing.status === 'signed') {
    return NextResponse.json(
      { error: 'Signed agreements are immutable and cannot be modified.' },
      { status: 409 }
    );
  }

  const action = body.action;
  if (!action) {
    return NextResponse.json({ error: 'Action is required.' }, { status: 400 });
  }

  // 1. APPROVE
  if (action === 'approve') {
    if (existing.status !== 'pending_review') {
      return NextResponse.json(
        { error: 'Only collaborations in Pending Review can be approved.' },
        { status: 409 }
      );
    }
    if (!existing.collab_legal_name?.trim() || !existing.collab_email?.trim()) {
      return NextResponse.json(
        { error: 'Collaborator legal name and email must be submitted before approval.' },
        { status: 400 }
      );
    }

    const { data: updated, error } = await db
      .from('rg_collaborations')
      .update({
        status: 'approved',
        approved_at: new Date().toISOString(),
        admin_review_notes: null,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json({ error: error?.message || 'Unable to approve.' }, { status: 500 });
    }

    await recordCollabAuditEvent(db, {
      collaborationId: id,
      actorRole: 'admin',
      actorLabel: auth.user.email,
      eventType: 'approved',
      agreementVersion: existing.agreement_version,
    });

    return NextResponse.json({ collaboration: { ...updated, invite_token_hash: undefined } });
  }

  // 2. REQUEST CHANGES
  if (action === 'request_changes') {
    if (!['pending_review', 'approved', 'partially_signed'].includes(existing.status)) {
      return NextResponse.json(
        { error: 'Changes can only be requested after collaborator submission.' },
        { status: 409 }
      );
    }

    const notes = (body.admin_review_notes || '').trim().slice(0, 1500);
    if (!notes) {
      return NextResponse.json(
        { error: 'Please include a short note explaining what needs to be updated.' },
        { status: 400 }
      );
    }

    const wasLocked = existing.status === 'approved' || existing.status === 'partially_signed';
    const nextVersion = wasLocked ? existing.agreement_version + 1 : existing.agreement_version;

    const { data: updated, error } = await db
      .from('rg_collaborations')
      .update({
        status: 'changes_requested',
        agreement_version: nextVersion,
        approved_at: null,
        admin_review_notes: notes,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json({ error: error?.message || 'Unable to request changes.' }, { status: 500 });
    }

    await recordCollabAuditEvent(db, {
      collaborationId: id,
      actorRole: 'admin',
      actorLabel: auth.user.email,
      eventType: 'changes_requested',
      agreementVersion: nextVersion,
      payload: { notes, version_bumped: wasLocked },
    });

    return NextResponse.json({ collaboration: { ...updated, invite_token_hash: undefined } });
  }

  // 3. UPDATE TERMS / SPLITS (with Version Locking!)
  if (action === 'update') {
    if (existing.status === 'cancelled') {
      return NextResponse.json({ error: 'Cancelled agreements cannot be edited.' }, { status: 409 });
    }

    const compSplit = validateSplitPair(
      body.rg_composition_split ?? existing.rg_composition_split,
      body.collab_composition_split ?? existing.collab_composition_split,
      'Composition / Publishing'
    );
    if ('error' in compSplit) {
      return NextResponse.json({ error: compSplit.error }, { status: 400 });
    }

    const masterSplit = validateSplitPair(
      body.rg_master_split ?? existing.rg_master_split,
      body.collab_master_split ?? existing.collab_master_split,
      'Master Ownership'
    );
    if ('error' in masterSplit) {
      return NextResponse.json({ error: masterSplit.error }, { status: 400 });
    }

    const wasLocked = existing.status === 'approved' || existing.status === 'partially_signed';
    const nextVersion = wasLocked ? existing.agreement_version + 1 : existing.agreement_version;
    const nextStatus = wasLocked ? 'pending_review' : existing.status;

    const titleIsTbd =
      typeof body.title_is_tbd === 'boolean' ? body.title_is_tbd : existing.title_is_tbd;
    const workingTitle = titleIsTbd
      ? null
      : (body.working_title !== undefined ? body.working_title : existing.working_title)
          ?.trim()
          .slice(0, 140) || null;

    const { data: updated, error } = await db
      .from('rg_collaborations')
      .update({
        status: nextStatus,
        agreement_version: nextVersion,
        approved_at: wasLocked ? null : existing.approved_at,
        working_title: workingTitle,
        title_is_tbd: titleIsTbd,
        is_preexisting_material:
          typeof body.is_preexisting_material === 'boolean'
            ? body.is_preexisting_material
            : existing.is_preexisting_material,
        rg_composition_split: compSplit.rg,
        collab_composition_split: compSplit.collab,
        rg_master_split: masterSplit.rg,
        collab_master_split: masterSplit.collab,
        custom_terms:
          body.custom_terms !== undefined
            ? body.custom_terms?.trim().slice(0, 4000) || null
            : existing.custom_terms,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json({ error: error?.message || 'Unable to update.' }, { status: 500 });
    }

    await recordCollabAuditEvent(db, {
      collaborationId: id,
      actorRole: 'admin',
      actorLabel: auth.user.email,
      eventType: wasLocked ? 'terms_edited_version_bumped' : 'terms_updated',
      agreementVersion: nextVersion,
      payload: {
        previous_version: existing.agreement_version,
        new_version: nextVersion,
        rg_composition_split: compSplit.rg,
        collab_composition_split: compSplit.collab,
        rg_master_split: masterSplit.rg,
        collab_master_split: masterSplit.collab,
      },
    });

    return NextResponse.json({
      collaboration: { ...updated, invite_token_hash: undefined },
      versionBumped: wasLocked,
    });
  }

  // 4. REGENERATE INVITE LINK (invalidates previous link!)
  if (action === 'regenerate_invite') {
    if (existing.status === 'cancelled') {
      return NextResponse.json({ error: 'Cannot invite on a cancelled collaboration.' }, { status: 409 });
    }

    const ttlDays = Math.max(
      1,
      Math.min(60, Math.floor(Number(body.invite_ttl_days) || DEFAULT_INVITE_TTL_DAYS))
    );
    const tokenBundle = generateInviteToken(ttlDays);
    const nextStatus =
      existing.status === 'draft' || existing.status === 'expired' ? 'invited' : existing.status;

    const targetEmail =
      body.collab_invited_email?.trim().toLowerCase() ||
      existing.collab_email ||
      existing.collab_invited_email ||
      null;

    const { data: updated, error } = await db
      .from('rg_collaborations')
      .update({
        status: nextStatus,
        invite_token_hash: tokenBundle.tokenHash,
        invite_expires_at: tokenBundle.expiresAt,
        invite_revoked_at: null,
        ...(targetEmail ? { collab_invited_email: targetEmail } : {}),
      })
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json({ error: error?.message || 'Unable to regenerate link.' }, { status: 500 });
    }

    const inviteUrl = buildCollaboratorPortalUrl(tokenBundle.rawToken, req.nextUrl.origin);

    await recordCollabAuditEvent(db, {
      collaborationId: id,
      actorRole: 'admin',
      actorLabel: auth.user.email,
      eventType: 'invite_regenerated',
      agreementVersion: existing.agreement_version,
      payload: { expires_at: tokenBundle.expiresAt, target_email: targetEmail },
    });

    let emailResult: { sent: boolean; reason?: string } | null = null;
    if (body.send_email && targetEmail) {
      const linkedBeat = await fetchLinkedBeatPreview(db, existing.linked_beat_id);
      emailResult = await sendCollaboratorInviteEmail({
        to: targetEmail,
        workTitle: displayWorkTitle({ ...existing, linked_beat: linkedBeat }),
        rgStageName: existing.rg_stage_name,
        portalUrl: inviteUrl,
        rgCompSplit: Number(existing.rg_composition_split),
        collabCompSplit: Number(existing.collab_composition_split),
        rgMasterSplit: Number(existing.rg_master_split),
        collabMasterSplit: Number(existing.collab_master_split),
        isChangesRequested: existing.status === 'changes_requested',
        reviewNotes: existing.admin_review_notes,
        idempotencyKey: `collab-invite:${id}:${tokenBundle.tokenHash.slice(0, 12)}`,
      });
    }

    return NextResponse.json({
      collaboration: { ...updated, invite_token_hash: undefined },
      inviteUrl,
      emailResult,
    });
  }

  // 5. REVOKE INVITE LINK
  if (action === 'revoke_invite') {
    const { data: updated, error } = await db
      .from('rg_collaborations')
      .update({ invite_revoked_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json({ error: error?.message || 'Unable to revoke link.' }, { status: 500 });
    }

    await recordCollabAuditEvent(db, {
      collaborationId: id,
      actorRole: 'admin',
      actorLabel: auth.user.email,
      eventType: 'invite_revoked',
      agreementVersion: existing.agreement_version,
    });

    return NextResponse.json({ collaboration: { ...updated, invite_token_hash: undefined } });
  }

  // 6. CANCEL COLLABORATION
  if (action === 'cancel') {
    const { data: updated, error } = await db
      .from('rg_collaborations')
      .update({
        status: 'cancelled',
        invite_revoked_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json({ error: error?.message || 'Unable to cancel.' }, { status: 500 });
    }

    await recordCollabAuditEvent(db, {
      collaborationId: id,
      actorRole: 'admin',
      actorLabel: auth.user.email,
      eventType: 'cancelled',
      agreementVersion: existing.agreement_version,
    });

    return NextResponse.json({ collaboration: { ...updated, invite_token_hash: undefined } });
  }

  return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
}
