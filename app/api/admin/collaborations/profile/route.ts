import { NextRequest, NextResponse } from 'next/server';
import { getCollabDb, getOrCreateAdminProfile, requireAdminApi } from '@/lib/collaborations/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const db = getCollabDb();
    const profile = await getOrCreateAdminProfile(db);
    return NextResponse.json({ profile }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to load legal profile.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  let body: {
    legal_name?: string;
    stage_name?: string;
    contact_email?: string;
    pro_affiliation?: string | null;
    ipi_cae?: string | null;
    publisher_name?: string | null;
    default_signature_mode?: 'typed' | 'drawn';
    default_signature_data?: string | null;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const legalName = (body.legal_name || '').trim().slice(0, 120);
  const stageName = (body.stage_name || 'RGodBeat').trim().slice(0, 80) || 'RGodBeat';
  const contactEmail = (body.contact_email || 'rgodbeat@gmail.com').trim().slice(0, 120);
  if (!legalName) {
    return NextResponse.json({ error: 'Legal Name is required.' }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
    return NextResponse.json({ error: 'Valid Contact Email is required.' }, { status: 400 });
  }

  const sigMode = body.default_signature_mode === 'drawn' ? 'drawn' : 'typed';
  const sigData =
    typeof body.default_signature_data === 'string' && body.default_signature_data.trim()
      ? body.default_signature_data.trim().slice(0, 120_000)
      : null;

  const db = getCollabDb();
  const { data, error } = await db
    .from('rg_collab_admin_profile')
    .upsert(
      {
        id: true,
        legal_name: legalName,
        stage_name: stageName,
        contact_email: contactEmail,
        pro_affiliation: body.pro_affiliation?.trim().slice(0, 60) || null,
        ipi_cae: body.ipi_cae?.trim().slice(0, 40) || null,
        publisher_name: body.publisher_name?.trim().slice(0, 120) || null,
        default_signature_mode: sigMode,
        default_signature_data: sigData,
        updated_by: auth.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    )
    .select('*')
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save Admin Legal Profile.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ profile: data }, { headers: { 'Cache-Control': 'no-store' } });
}
