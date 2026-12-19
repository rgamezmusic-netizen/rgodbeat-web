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
  const isDraftRequested = req.nextUrl.searchParams.get('draft') === '1';
  const db = getCollabDb();

  const [collabRes, sealedRes] = await Promise.all([
    db.from('rg_collaborations').select('*').eq('id', id).maybeSingle(),
    db.from('rg_collab_sealed_records').select('*').eq('collaboration_id', id).maybeSingle(),
  ]);

  if (collabRes.error || !collabRes.data) {
    return NextResponse.json({ error: 'Collaboration not found.' }, { status: 404 });
  }

  const collab = collabRes.data as RgCollaboration;
  const sealed = (sealedRes.data as RgCollabSealedRecord | null) || null;

  if (!isDraftRequested && !sealed) {
    return NextResponse.json({ error: 'Signed PDF not available yet. Use ?draft=1 for preview.' }, { status: 404 });
  }

  const targetVersion = sealed ? sealed.agreement_version : collab.agreement_version;
  const [sigsRes, linkedBeat] = await Promise.all([
    db
      .from('rg_collab_signatures')
      .select('*')
      .eq('collaboration_id', id)
      .eq('agreement_version', targetVersion),
    fetchLinkedBeatPreview(db, collab.linked_beat_id),
  ]);

  const sigs = (sigsRes.data || []) as RgCollabSignature[];
  const adminSig = sigs.find((s) => s.signer_role === 'admin') || null;
  const collabSig = sigs.find((s) => s.signer_role === 'collaborator') || null;

  const isDraft = isDraftRequested || !sealed || !adminSig || !collabSig;
  const origin = (req.nextUrl.origin || process.env.NEXT_PUBLIC_SITE_URL || 'https://www.rgodbeat.com').replace(/\/+$/, '');
  const verifyUrl = sealed
    ? `${origin}/collaborations/verify/${encodeURIComponent(sealed.verification_id)}`
    : '';

  const pdfBytes = await generateSignedCollaborationPdf({
    collab,
    linkedBeat,
    adminSig,
    collabSig,
    sealed,
    verifyUrl,
    isDraft,
  });

  const filename = isDraft
    ? `RGodBeat-Collab-DRAFT-v${collab.agreement_version}.pdf`
    : `RGodBeat-Collab-${sealed!.verification_id}.pdf`;

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${isDraft ? 'inline' : 'attachment'}; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
