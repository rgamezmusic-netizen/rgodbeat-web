import { NextRequest, NextResponse } from 'next/server';
import { getCollabDb, requireAdminApi } from '@/lib/collaborations/db';
import { verifySealedIntegrity } from '@/lib/collaborations/crypto';
import type { RgCollabSealedRecord } from '@/lib/collaborations/types';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getCollabDb();

  const { data, error } = await db
    .from('rg_collab_sealed_records')
    .select('*')
    .eq('collaboration_id', id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json(
      { error: 'This collaboration has not been sealed yet.' },
      { status: 404 }
    );
  }

  const sealed = data as RgCollabSealedRecord;
  const verification = verifySealedIntegrity(sealed);

  return NextResponse.json(
    {
      authentic: verification.authentic,
      verificationId: sealed.verification_id,
      agreementVersion: sealed.agreement_version,
      sealedAtUtc: sealed.sealed_at_utc,
      computedHash: verification.computedHash,
      storedHash: verification.storedHash,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
