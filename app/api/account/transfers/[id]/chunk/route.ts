import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import {
  finalizeTransferUpload,
  getTransfersDb,
  processTransferChunk,
  TRANSFER_CHUNK_BYTES,
  type RgTransferPart,
  type RgTransferRecord,
} from "@/lib/transfers/server";

export const dynamic = "force-dynamic";

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No autorizado." }, { status: 401 });

  const { id } = await context.params;
  const index = Number(req.nextUrl.searchParams.get("index"));
  if (!Number.isInteger(index) || index < 0) {
    return NextResponse.json({ error: "Índice de fragmento inválido." }, { status: 400 });
  }

  const db = getTransfersDb();
  const { data: row } = await db.from("rg_transfers").select("*").eq("id", id).maybeSingle();

  if (!row || row.owner_user_id !== user.id || row.status !== "uploading") {
    return NextResponse.json({ error: "Envío no disponible." }, { status: 404 });
  }

  const bytes = Buffer.from(await req.arrayBuffer());
  if (!bytes.length || bytes.length > TRANSFER_CHUNK_BYTES + 1024) {
    return NextResponse.json({ error: "Tamaño de fragmento inválido." }, { status: 400 });
  }

  try {
    const transfer = row as RgTransferRecord;
    const part = await processTransferChunk(transfer, index, bytes);
    if (part) {
      const existing: RgTransferPart[] = Array.isArray(transfer.r2_parts) ? transfer.r2_parts : [];
      const updated = [...existing.filter((p) => p.PartNumber !== part.PartNumber), part];
      await db.from("rg_transfers").update({ r2_parts: updated }).eq("id", id);
    }
    return NextResponse.json({ ok: true, index }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error subiendo fragmento." },
      { status: 500 }
    );
  }
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No autorizado." }, { status: 401 });

  const { id } = await context.params;
  const db = getTransfersDb();
  const { data: row } = await db.from("rg_transfers").select("*").eq("id", id).maybeSingle();

  if (!row || row.owner_user_id !== user.id) {
    return NextResponse.json({ error: "Envío no encontrado." }, { status: 404 });
  }

  const transfer = row as RgTransferRecord;
  if (transfer.status === "ready") {
    return NextResponse.json({ ok: true, status: "ready" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (transfer.status !== "uploading") {
    return NextResponse.json({ error: "Este envío ya no se puede finalizar." }, { status: 409 });
  }

  try {
    await finalizeTransferUpload(transfer);
    await db.from("rg_transfers").update({ status: "ready" }).eq("id", id);
    return NextResponse.json({ ok: true, status: "ready" }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error ensamblando archivo en R2." },
      { status: 500 }
    );
  }
}
