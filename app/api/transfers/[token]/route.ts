import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { getTransfersDb, hashTransferToken, purgeTransferFilesFromR2, type RgTransferRecord } from "@/lib/transfers/server";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token || token.length < 16) {
    return NextResponse.json({ error: "Enlace inválido." }, { status: 404 });
  }

  const db = getTransfersDb();
  const tokenHash = hashTransferToken(token);
  const { data } = await db.from("rg_transfers").select("*").eq("token_hash", tokenHash).maybeSingle();
  if (!data) {
    return NextResponse.json({ error: "Este envío no existe o ya fue eliminado." }, { status: 404 });
  }

  const transfer = data as RgTransferRecord;
  const now = Date.now();
  const isExpired =
    Date.parse(transfer.expires_at) <= now ||
    (transfer.auto_delete_at ? Date.parse(transfer.auto_delete_at) <= now : false);

  if (isExpired && (transfer.status === "ready" || transfer.status === "downloaded")) {
    await purgeTransferFilesFromR2(transfer.id);
    const nextStatus = transfer.status === "downloaded" ? "deleted" : "expired";
    await db
      .from("rg_transfers")
      .update({ status: nextStatus, deleted_at: new Date().toISOString() })
      .eq("id", transfer.id);
    transfer.status = nextStatus;
  }

  const user = await getCurrentUser();

  return NextResponse.json(
    {
      transfer: {
        id: transfer.id,
        sender_name: transfer.sender_name,
        title: transfer.title,
        note: transfer.note,
        filename: transfer.filename,
        file_size: transfer.file_size,
        status: transfer.status,
        download_count: transfer.download_count,
        expires_at: transfer.expires_at,
        auto_delete_at: transfer.auto_delete_at,
      },
      viewerSignedIn: Boolean(user),
      viewerEmail: user?.email || null,
      canConfirmDelete: Boolean(
        user &&
          (transfer.status === "downloaded" || transfer.status === "ready") &&
          (user.id === transfer.owner_user_id || user.id === transfer.downloaded_by_user_id)
      ),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
