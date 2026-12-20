import { NextRequest, NextResponse } from "next/server";
import {
  buildCollaboratorPortalUrl,
  generateInviteToken,
} from "@/lib/collaborations/tokens";
import { getCollabDb, recordCollabAuditEvent } from "@/lib/collaborations/db";
import { getOwnedCollaboration, requireProducerApi } from "@/lib/producers/collab-auth";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProducerApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const collab = await getOwnedCollaboration(id, auth.producer);
  if (!collab) {
    return NextResponse.json({ error: "Colaboración no encontrada." }, { status: 404 });
  }

  const db = getCollabDb();
  const [sigsRes, sealedRes] = await Promise.all([
    db
      .from("rg_collab_signatures")
      .select("*")
      .eq("collaboration_id", id)
      .eq("agreement_version", collab.agreement_version),
    db.from("rg_collab_sealed_records").select("*").eq("collaboration_id", id).maybeSingle(),
  ]);

  return NextResponse.json(
    {
      collaboration: collab,
      signatures: sigsRes.data || [],
      sealedRecord: sealedRes.data || null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(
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
  if (collab.status === "signed") {
    return NextResponse.json({ error: "Un acuerdo firmado es inmutable." }, { status: 409 });
  }

  let body: { action?: string; notes?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  const db = getCollabDb();
  const now = new Date().toISOString();

  if (body.action === "approve") {
    if (collab.status !== "pending_review") {
      return NextResponse.json({ error: "Solo puedes aprobar cuando está en Pending Review." }, { status: 400 });
    }
    const { data, error } = await db
      .from("rg_collaborations")
      .update({ status: "approved", approved_at: now, admin_review_notes: null, updated_at: now })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !data) return NextResponse.json({ error: "No se pudo aprobar." }, { status: 500 });
    await recordCollabAuditEvent(db, {
      collaborationId: id,
      actorRole: "admin",
      actorLabel: auth.user.email || auth.producer.contact_email,
      eventType: "approved",
      agreementVersion: collab.agreement_version,
    });
    return NextResponse.json({ collaboration: data }, { headers: { "Cache-Control": "no-store" } });
  }

  if (body.action === "request_changes") {
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : "";
    if (notes.length < 3) {
      return NextResponse.json({ error: "Indica brevemente qué cambio necesitas." }, { status: 400 });
    }
    const { data, error } = await db
      .from("rg_collaborations")
      .update({ status: "changes_requested", admin_review_notes: notes, updated_at: now })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !data) return NextResponse.json({ error: "No se pudo actualizar." }, { status: 500 });
    return NextResponse.json({ collaboration: data }, { headers: { "Cache-Control": "no-store" } });
  }

  if (body.action === "regenerate_link") {
    const { rawToken, tokenHash, expiresAt } = generateInviteToken();
    const { data, error } = await db
      .from("rg_collaborations")
      .update({
        invite_token_hash: tokenHash,
        invite_expires_at: expiresAt,
        invite_revoked_at: null,
        updated_at: now,
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !data) return NextResponse.json({ error: "No se pudo regenerar el enlace." }, { status: 500 });
    const origin = (req.nextUrl.origin || process.env.NEXT_PUBLIC_SITE_URL || "https://www.rgodbeat.com").replace(/\/+$/, "");
    return NextResponse.json(
      { collaboration: data, inviteUrl: buildCollaboratorPortalUrl(rawToken, origin) },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (body.action === "cancel") {
    const { data, error } = await db
      .from("rg_collaborations")
      .update({ status: "cancelled", invite_revoked_at: now, updated_at: now })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !data) return NextResponse.json({ error: "No se pudo cancelar." }, { status: 500 });
    return NextResponse.json({ collaboration: data }, { headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({ error: "Acción no reconocida." }, { status: 400 });
}
