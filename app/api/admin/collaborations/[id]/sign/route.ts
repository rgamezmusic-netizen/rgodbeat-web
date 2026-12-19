import { NextRequest, NextResponse } from 'next/server';
import { getCollabDb, requireAdminApi } from '@/lib/collaborations/db';
import { executePartySignature, validateSignaturePayload } from '@/lib/collaborations/signing';
import type { RgCollaboration } from '@/lib/collaborations/types';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;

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
    .eq('id', id)
    .maybeSingle();

  if (error || !collabData) {
    return NextResponse.json({ error: 'Collaboration not found.' }, { status: 404 });
  }

  const collab = collabData as RgCollaboration;
  const result = await executePartySignature({
    db,
    req,
    collab,
    signerRole: 'admin',
    signerLegalName: collab.rg_legal_name,
    signerEmail: collab.rg_contact_email || auth.user.email,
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
      signature: result.signature,
      sealedRecord: result.sealedRecord,
      emailDelivery: result.emailDelivery || null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
