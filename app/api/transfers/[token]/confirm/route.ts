import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { getTransfersDb, hashTransferToken, purgeTransferFilesFromR2, type RgTransferRecord } from "@/lib/transfers/server";

export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Inicia sesión para confirmar la descarga." }, { status: 401 });
  }

  const { token } = await context.params;
  if (!token || token.length < 16) {
    return NextResponse.json({ error: "Enlace inválido." }, { status: 404 });
  }

  const db = getTransfersDb();
  const tokenHash = hashTransferToken(token);
  const { data } = await db.from("rg_transfers").select("*").eq("token_hash", tokenHash).maybeSingle();
  if (!data) {
    return NextResponse.json({ error: "Envío no encontrado." }, { status: 404 });
  }

  const transfer = data as RgTransferRecord;
  if (user.id !== transfer.owner_user_id && user.id !== transfer.downloaded_by_user_id) {
    return NextResponse.json({ error: "No autorizado para eliminar este archivo." }, { status: 403 });
  }

  await purgeTransferFilesFromR2(transfer.id);
  await db
    .from("rg_transfers")
    .update({ status: "deleted", deleted_at: new Date().toISOString() })
    .eq("id", transfer.id);

  return NextResponse.json({ ok: true, status: "deleted" }, { headers: { "Cache-Control": "no-store" } });
}
