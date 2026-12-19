import { NextRequest, NextResponse } from 'next/server';
import {
  getCollabDb,
  getOrCreateAdminProfile,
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
  type LinkedBeatPreview,
  type RgCollaboration,
} from '@/lib/collaborations/types';
import { isCollabEmailConfigured, sendCollaboratorInviteEmail } from '@/lib/collaborations/email';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const db = getCollabDb();

  const [collabsRes, profile, beatsRes] = await Promise.all([
    db
      .from('rg_collaborations')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(100),
    getOrCreateAdminProfile(db),
    db
      .from('beats')
      .select('id,title,slug,bpm,key,cover_url,preview_audio_url')
      .eq('is_published', true)
      .order('created_at', { ascending: false })
      .limit(80),
  ]);

  if (collabsRes.error) {
    return NextResponse.json({ error: collabsRes.error.message }, { status: 500 });
  }

  const beatsList = (beatsRes.data || []) as LinkedBeatPreview[];
  const beatMap = new Map(beatsList.map((b) => [b.id, b]));

  const collaborations = ((collabsRes.data || []) as RgCollaboration[]).map((row) => ({
    ...row,
    invite_token_hash: undefined,
    linked_beat: row.linked_beat_id ? beatMap.get(row.linked_beat_id) || null : null,
  }));

  return NextResponse.json(
    {
      collaborations,
      profile,
      beats: beatsList,
      emailConfigured: isCollabEmailConfigured(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  let body: {
    linked_beat_id?: string | null;
    working_title?: string | null;
    title_is_tbd?: boolean;
    is_preexisting_material?: boolean;
    rg_composition_split?: number | string;
    collab_composition_split?: number | string;
    rg_master_split?: number | string;
    collab_master_split?: number | string;
    custom_terms?: string | null;
    collab_invited_email?: string | null;
    send_email?: boolean;
    invite_ttl_days?: number;
    save_as_draft?: boolean;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const db = getCollabDb();
  const profile = await getOrCreateAdminProfile(db);
  if (!profile.legal_name?.trim()) {
    return NextResponse.json(
      { error: 'Please complete and save your Admin Legal Profile first (Legal Name is required).' },
      { status: 400 }
    );
  }

  // Explicit separate split validation — no silent defaults
  const compSplit = validateSplitPair(
    body.rg_composition_split,
    body.collab_composition_split,
    'Composition / Publishing'
  );
  if ('error' in compSplit) {
    return NextResponse.json({ error: compSplit.error }, { status: 400 });
  }

  const masterSplit = validateSplitPair(
    body.rg_master_split,
    body.collab_master_split,
    'Master Ownership'
  );
  if ('error' in masterSplit) {
    return NextResponse.json({ error: masterSplit.error }, { status: 400 });
  }

  const titleIsTbd = Boolean(body.title_is_tbd);
  const workingTitle = titleIsTbd ? null : (body.working_title || '').trim().slice(0, 140) || null;
  if (!titleIsTbd && !workingTitle && !body.linked_beat_id) {
    return NextResponse.json(
      { error: 'Provide a working title, link an existing RG beat, or mark Title as TBD.' },
      { status: 400 }
    );
  }

  const invitedEmail = body.collab_invited_email?.trim().toLowerCase() || null;
  if (invitedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invitedEmail)) {
    return NextResponse.json({ error: 'Collaborator email format is invalid.' }, { status: 400 });
  }

  const saveAsDraft = Boolean(body.save_as_draft);
  const ttlDays = Math.max(1, Math.min(60, Math.floor(Number(body.invite_ttl_days) || DEFAULT_INVITE_TTL_DAYS)));
  const tokenBundle = saveAsDraft ? null : generateInviteToken(ttlDays);

  const { data: created, error } = await db
    .from('rg_collaborations')
    .insert({
      status: saveAsDraft ? 'draft' : 'invited',
      agreement_version: 1,
      linked_beat_id: body.linked_beat_id || null,
      working_title: workingTitle,
      title_is_tbd: titleIsTbd,
      is_preexisting_material: Boolean(body.is_preexisting_material),
      rg_composition_split: compSplit.rg,
      collab_composition_split: compSplit.collab,
      rg_master_split: masterSplit.rg,
      collab_master_split: masterSplit.collab,
      custom_terms: body.custom_terms?.trim().slice(0, 4000) || null,
      rg_legal_name: profile.legal_name.trim(),
      rg_stage_name: profile.stage_name.trim() || 'RGodBeat',
      rg_contact_email: profile.contact_email.trim() || 'rgodbeat@gmail.com',
      rg_pro: profile.pro_affiliation || null,
      rg_ipi_cae: profile.ipi_cae || null,
      rg_publisher: profile.publisher_name || null,
      collab_invited_email: invitedEmail,
      collab_email: invitedEmail,
      invite_token_hash: tokenBundle?.tokenHash || null,
      invite_expires_at: tokenBundle?.expiresAt || null,
      created_by: auth.user.id,
    })
    .select('*')
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || 'Unable to create collaboration.' },
      { status: 500 }
    );
  }

  const origin = req.nextUrl.origin;
  const inviteUrl = tokenBundle ? buildCollaboratorPortalUrl(tokenBundle.rawToken, origin) : null;

  await recordCollabAuditEvent(db, {
    collaborationId: created.id,
    actorRole: 'admin',
    actorLabel: auth.user.email,
    eventType: saveAsDraft ? 'created_draft' : 'created_and_invited',
    agreementVersion: 1,
    payload: {
      rg_composition_split: compSplit.rg,
      collab_composition_split: compSplit.collab,
      rg_master_split: masterSplit.rg,
      collab_master_split: masterSplit.collab,
      is_preexisting_material: Boolean(body.is_preexisting_material),
      invited_email: invitedEmail,
    },
  });

  let emailResult: { sent: boolean; reason?: string } | null = null;
  if (!saveAsDraft && body.send_email && invitedEmail && inviteUrl) {
    let linkedBeatTitle: string | null = null;
    if (created.linked_beat_id) {
      const { data: b } = await db
        .from('beats')
        .select('title')
        .eq('id', created.linked_beat_id)
        .maybeSingle();
      linkedBeatTitle = (b as { title?: string } | null)?.title || null;
    }

    emailResult = await sendCollaboratorInviteEmail({
      to: invitedEmail,
      workTitle: displayWorkTitle({
        working_title: created.working_title,
        title_is_tbd: created.title_is_tbd,
        linked_beat: linkedBeatTitle ? { title: linkedBeatTitle } : null,
      }),
      rgStageName: created.rg_stage_name,
      portalUrl: inviteUrl,
      rgCompSplit: compSplit.rg,
      collabCompSplit: compSplit.collab,
      rgMasterSplit: masterSplit.rg,
      collabMasterSplit: masterSplit.collab,
      idempotencyKey: `collab-invite:${created.id}:v1`,
    });

    await recordCollabAuditEvent(db, {
      collaborationId: created.id,
      actorRole: 'system',
      actorLabel: 'Resend',
      eventType: emailResult.sent ? 'invite_email_sent' : 'invite_email_skipped',
      agreementVersion: 1,
      payload: { to: invitedEmail, reason: emailResult.reason || null },
    });
  }

  return NextResponse.json(
    {
      collaboration: { ...created, invite_token_hash: undefined },
      inviteUrl,
      emailResult,
    },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}
