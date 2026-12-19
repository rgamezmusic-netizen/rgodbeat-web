import { NextRequest, NextResponse } from 'next/server';
import { getCollabDb } from '@/lib/collaborations/db';
import { hashInviteToken } from '@/lib/collaborations/tokens';
import { executePartySignature, validateSignaturePayload } from '@/lib/collaborations/signing';
import type { RgCollaboration } from '@/lib/collaborations/types';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length < 16 || trimmed.length > 128) {
    return NextResponse.json({ error: 'Invalid link.' }, { status: 404 });
  }

  let body: {
    signature_mode?: unknown;
    signature_data?: unknown;
    consent_accepted?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = validateSignaturePayload(body);
  if ('error' in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const db = getCollabDb();
  const { data: collabData, error } = await db
    .from('rg_collaborations')
    .select('*')
    .eq('invite_token_hash', hashInviteToken(trimmed))
    .maybeSingle();

  if (error || !collabData) {
    return NextResponse.json({ error: 'Invalid or replaced link.' }, { status: 404 });
  }

  const collab = collabData as RgCollaboration;
  if (collab.invite_revoked_at || collab.status === 'cancelled') {
    return NextResponse.json({ error: 'This collaboration link has been revoked.' }, { status: 410 });
  }
  if (collab.invite_expires_at && new Date(collab.invite_expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'This collaboration link has expired.' }, { status: 410 });
  }
  if (!collab.collab_legal_name?.trim() || !collab.collab_email?.trim()) {
    return NextResponse.json(
      { error: 'Collaborator legal name and email are required before signing.' },
      { status: 400 }
    );
  }

  const result = await executePartySignature({
    db,
    req,
    collab,
    signerRole: 'collaborator',
    signerLegalName: collab.collab_legal_name,
    signerEmail: collab.collab_email,
    signatureMode: parsed.mode,
    signatureData: parsed.data,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(
    {
      ok: true,
      status: result.status,
      verificationId: result.sealedRecord?.verification_id || null,
      sha256Hash: result.sealedRecord?.sha256_hash || null,
      sealedAtUtc: result.sealedRecord?.sealed_at_utc || null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
