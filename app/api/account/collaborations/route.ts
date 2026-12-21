import { NextRequest, NextResponse } from "next/server";
import {
  buildCollaboratorPortalUrl,
  generateInviteToken,
} from "@/lib/collaborations/tokens";
import { getCollabDb, recordCollabAuditEvent } from "@/lib/collaborations/db";
import { isCollabEmailConfigured, sendCollaboratorInviteEmail } from "@/lib/collaborations/email";
import { requireProducerApi } from "@/lib/producers/collab-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireProducerApi();
  if (!auth.ok) return auth.response;

  const db = getCollabDb();
  const query = db
    .from("rg_collaborations")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);

  let rows: unknown[] = [];
  if (auth.producer.id === "primary-fallback") {
    const { data } = await query;
    rows = data || [];
  } else if (auth.producer.is_primary) {
    const { data, error } = await query.or(`producer_id.eq.${auth.producer.id},producer_id.is.null`);
    if (error) {
      const fallback = await db.from("rg_collaborations").select("*").order("created_at", { ascending: false }).limit(100);
      rows = fallback.data || [];
    } else {
      rows = data || [];
    }
  } else {
    const { data } = await query.eq("producer_id", auth.producer.id);
    rows = data || [];
  }

  // Fetch published beats so producer can optionally attach a beat preview to the collaboration
  const { data: beatsData } = await db
    .from("beats")
    .select("id, title, bpm, musical_key")
    .eq("published", true)
    .order("created_at", { ascending: false })
    .limit(60);

  return NextResponse.json(
    {
      producer: auth.producer,
      collaborations: rows,
      beats: beatsData || [],
      emailConfigured: isCollabEmailConfigured(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireProducerApi();
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  const titleIsTbd = Boolean(body.title_is_tbd);
  const workingTitle = typeof body.working_title === "string" ? body.working_title.trim().slice(0, 140) : "";
  if (!titleIsTbd && workingTitle.length < 2) {
    return NextResponse.json({ error: "Escribe el título del tema o marca TBD." }, { status: 400 });
  }

  const rgComp = Number(body.rg_composition_split);
  const collabComp = Number(body.collab_composition_split);
  const rgMaster = Number(body.rg_master_split);
  const collabMaster = Number(body.collab_master_split);

  if (
    !Number.isFinite(rgComp) ||
    !Number.isFinite(collabComp) ||
    !Number.isFinite(rgMaster) ||
    !Number.isFinite(collabMaster) ||
    rgComp < 0 ||
    collabComp < 0 ||
    rgMaster < 0 ||
    collabMaster < 0 ||
    Math.round((rgComp + collabComp) * 100) !== 10000 ||
    Math.round((rgMaster + collabMaster) * 100) !== 10000
  ) {
    return NextResponse.json(
      { error: "Los splits de Composición y Master deben sumar 100% cada uno." },
      { status: 400 }
    );
  }

  const invitedEmail =
    typeof body.collab_invited_email === "string" && body.collab_invited_email.trim()
      ? body.collab_invited_email.trim().toLowerCase().slice(0, 140)
      : null;
  if (invitedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invitedEmail)) {
    return NextResponse.json({ error: "Correo del colaborador inválido." }, { status: 400 });
  }

  const customTerms = typeof body.custom_terms === "string" ? body.custom_terms.trim().slice(0, 2000) : null;
  const isPreexisting = Boolean(body.is_preexisting_material);
  const sendEmail = Boolean(body.send_email) && Boolean(invitedEmail);
  const linkedBeatId =
    typeof body.linked_beat_id === "string" && /^[0-9a-f-]{36}$/i.test(body.linked_beat_id.trim())
      ? body.linked_beat_id.trim()
      : null;

  const coCollaborators = Array.isArray(body.co_collaborators)
    ? body.co_collaborators
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .slice(0, 8)
        .map((item) => ({
          legal_name: typeof item.legal_name === "string" ? item.legal_name.trim().slice(0, 120) : "",
          stage_name: typeof item.stage_name === "string" ? item.stage_name.trim().slice(0, 80) || null : null,
          role: typeof item.role === "string" ? item.role.trim().slice(0, 40) || null : null,
          pro: typeof item.pro === "string" ? item.pro.trim().slice(0, 60) || null : null,
          ipi_cae: typeof item.ipi_cae === "string" ? item.ipi_cae.trim().slice(0, 60) || null : null,
          publisher: typeof item.publisher === "string" ? item.publisher.trim().slice(0, 100) || null : null,
          composition_split: Math.max(0, Math.min(100, Number(item.composition_split) || 0)),
          master_split: Math.max(0, Math.min(100, Number(item.master_split) || 0)),
        }))
        .filter((co) => co.legal_name.length >= 2)
    : [];

  const { rawToken, tokenHash, expiresAt } = generateInviteToken();

  const db = getCollabDb();
  const insertPayload: Record<string, unknown> = {
    status: "invited",
    agreement_version: 1,
    linked_beat_id: linkedBeatId,
    working_title: titleIsTbd ? null : workingTitle,
    title_is_tbd: titleIsTbd,
    is_preexisting_material: isPreexisting,
    rg_composition_split: rgComp,
    collab_composition_split: collabComp,
    rg_master_split: rgMaster,
    collab_master_split: collabMaster,
    custom_terms: customTerms,
    rg_legal_name: auth.producer.legal_name,
    rg_stage_name: auth.producer.stage_name,
    rg_contact_email: auth.producer.contact_email,
    rg_pro: auth.producer.pro_affiliation,
    rg_ipi_cae: auth.producer.ipi_cae,
    rg_publisher: auth.producer.publisher_name,
    collab_invited_email: invitedEmail,
    invite_token_hash: tokenHash,
    invite_expires_at: expiresAt,
    created_by: auth.user.id,
  };

  if (auth.producer.id !== "primary-fallback") {
    insertPayload.producer_id = auth.producer.id;
  }
  if (coCollaborators.length > 0) {
    insertPayload.co_collaborators = coCollaborators;
  }

  let { data: created, error } = await db
    .from("rg_collaborations")
    .insert(insertPayload)
    .select("*")
    .single();

  // Graceful fallback if producer_id / co_collaborators columns haven't been added yet
  if (error && (insertPayload.producer_id || insertPayload.co_collaborators)) {
    delete insertPayload.producer_id;
    delete insertPayload.co_collaborators;
    const retry = await db.from("rg_collaborations").insert(insertPayload).select("*").single();
    created = retry.data;
    error = retry.error;
  }

  if (error || !created) {
    return NextResponse.json({ error: "No se pudo crear la colaboración." }, { status: 500 });
  }

  const origin = (req.nextUrl.origin || process.env.NEXT_PUBLIC_SITE_URL || "https://www.rgodbeat.com").replace(/\/+$/, "");
  const inviteUrl = buildCollaboratorPortalUrl(rawToken, origin);

  await recordCollabAuditEvent(db, {
    collaborationId: created.id,
    actorRole: "admin",
    actorLabel: auth.user.email || auth.producer.contact_email,
    eventType: "created",
    agreementVersion: 1,
    payload: { producer_slug: auth.producer.slug, title: workingTitle || "TBD" },
  });

  let emailResult: { sent: boolean; reason?: string } | null = null;
  if (sendEmail && invitedEmail) {
    emailResult = await sendCollaboratorInviteEmail({
      to: invitedEmail,
      workTitle: workingTitle || "Untitled Collaboration (TBD)",
      rgStageName: auth.producer.stage_name,
      portalUrl: inviteUrl,
      rgCompSplit: rgComp,
      collabCompSplit: collabComp,
      rgMasterSplit: rgMaster,
      collabMasterSplit: collabMaster,
    });
  }

  return NextResponse.json(
    { collaboration: created, inviteUrl, emailResult },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
