import { NextRequest, NextResponse } from "next/server";
import { getCollabDb } from "@/lib/collaborations/db";
import { executePartySignature, validateSignaturePayload } from "@/lib/collaborations/signing";
import { getOwnedCollaboration, requireProducerApi } from "@/lib/producers/collab-auth";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProducerApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const collab = await getOwnedCollaboration(id, auth.producer);
  if (!collab) {
    return NextResponse.json({ error: "Colaboración no encontrada." }, { status: 404 });
  }

  let body: {
    signature_mode?: unknown;
    signature_data?: unknown;
    consent_accepted?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  const parsed = validateSignaturePayload(body);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const db = getCollabDb();
  const result = await executePartySignature({
    db,
    req,
    collab,
    signerRole: "admin",
    signerLegalName: collab.rg_legal_name,
    signerEmail: collab.rg_contact_email || auth.user.email || auth.producer.contact_email,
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
    { headers: { "Cache-Control": "no-store" } }
  );
}
