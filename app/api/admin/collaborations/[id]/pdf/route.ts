import { NextRequest, NextResponse } from 'next/server';
import { fetchLinkedBeatPreview, getCollabDb, requireAdminApi } from '@/lib/collaborations/db';
import { generateSignedCollaborationPdf } from '@/lib/collaborations/pdf';
import type {
  RgCollaboration,
  RgCollabSealedRecord,
  RgCollabSignature,
} from '@/lib/collaborations/types';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getCollabDb();

  const [collabRes, sealedRes] = await Promise.all([
    db.from('rg_collaborations').select('*').eq('id', id).maybeSingle(),
    db.from('rg_collab_sealed_records').select('*').eq('collaboration_id', id).maybeSingle(),
  ]);

  if (collabRes.error || !collabRes.data || sealedRes.error || !sealedRes.data) {
    return NextResponse.json({ error: 'Signed PDF not available.' }, { status: 404 });
  }

  const collab = collabRes.data as RgCollaboration;
  const sealed = sealedRes.data as RgCollabSealedRecord;

  const [sigsRes, linkedBeat] = await Promise.all([
    db
      .from('rg_collab_signatures')
      .select('*')
      .eq('collaboration_id', id)
      .eq('agreement_version', sealed.agreement_version),
    fetchLinkedBeatPreview(db, collab.linked_beat_id),
  ]);

  const sigs = (sigsRes.data || []) as RgCollabSignature[];
  const adminSig = sigs.find((s) => s.signer_role === 'admin');
  const collabSig = sigs.find((s) => s.signer_role === 'collaborator');
  if (!adminSig || !collabSig) {
    return NextResponse.json({ error: 'Signature records incomplete.' }, { status: 404 });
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
