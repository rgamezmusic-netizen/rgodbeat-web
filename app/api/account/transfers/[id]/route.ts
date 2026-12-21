import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { getTransfersDb, purgeTransferFilesFromR2 } from "@/lib/transfers/server";

export const dynamic = "force-dynamic";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No autorizado." }, { status: 401 });

  const { id } = await context.params;
  const db = getTransfersDb();
  const { data: row } = await db
    .from("rg_transfers")
    .select("id, owner_user_id")
    .eq("id", id)
    .maybeSingle();

  if (!row || row.owner_user_id !== user.id) {
    return NextResponse.json({ error: "Envío no encontrado." }, { status: 404 });
  }

  await purgeTransferFilesFromR2(id);
  await db
    .from("rg_transfers")
    .update({ status: "deleted", deleted_at: new Date().toISOString() })
    .eq("id", id);

  return NextResponse.json({ ok: true, status: "deleted" }, { headers: { "Cache-Control": "no-store" } });
}
