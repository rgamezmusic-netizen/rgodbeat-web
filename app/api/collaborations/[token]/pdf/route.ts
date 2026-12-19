import { NextRequest, NextResponse } from 'next/server';
import { fetchLinkedBeatPreview, getCollabDb } from '@/lib/collaborations/db';
import { hashInviteToken } from '@/lib/collaborations/tokens';
import { generateSignedCollaborationPdf } from '@/lib/collaborations/pdf';
import type {
  RgCollaboration,
  RgCollabSealedRecord,
  RgCollabSignature,
} from '@/lib/collaborations/types';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length < 16 || trimmed.length > 128) {
    return NextResponse.json({ error: 'Invalid link.' }, { status: 404 });
  }

  const db = getCollabDb();
  const { data: collabData, error } = await db
    .from('rg_collaborations')
    .select('*')
    .eq('invite_token_hash', hashInviteToken(trimmed))
    .maybeSingle();

  if (error || !collabData) {
    return NextResponse.json({ error: 'Collaboration not found.' }, { status: 404 });
  }

  const collab = collabData as RgCollaboration;
  if (collab.status !== 'signed') {
    return NextResponse.json({ error: 'PDF is only available once fully signed.' }, { status: 409 });
  }

  const { data: sealedData } = await db
    .from('rg_collab_sealed_records')
    .select('*')
    .eq('collaboration_id', collab.id)
    .maybeSingle();

  if (!sealedData) {
    return NextResponse.json({ error: 'Sealed record not found.' }, { status: 404 });
  }
  const sealed = sealedData as RgCollabSealedRecord;

  const [sigsRes, linkedBeat] = await Promise.all([
    db
      .from('rg_collab_signatures')
      .select('*')
      .eq('collaboration_id', collab.id)
      .eq('agreement_version', sealed.agreement_version),
    fetchLinkedBeatPreview(db, collab.linked_beat_id),
  ]);

  const sigs = (sigsRes.data || []) as RgCollabSignature[];
  const adminSig = sigs.find((s) => s.signer_role === 'admin');
  const collabSig = sigs.find((s) => s.signer_role === 'collaborator');
  if (!adminSig || !collabSig) {
    return NextResponse.json({ error: 'Signatures incomplete.' }, { status: 404 });
  }

  const origin = (req.nextUrl.origin || process.env.NEXT_PUBLIC_SITE_URL || 'https://www.rgodbeat.com').replace(/\/+$/, '');
  const verifyUrl = `${origin}/collaborations/verify/${encodeURIComponent(sealed.verification_id)}`;

  const pdfBytes = await generateSignedCollaborationPdf({
    collab,
    linkedBeat,
    adminSig,
    collabSig,
    sealed,
    verifyUrl,
  });

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="RGodBeat-Collab-${sealed.verification_id}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
