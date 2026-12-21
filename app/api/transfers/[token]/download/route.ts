import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import {
  getTransfersDb,
  getTransferSignedDownloadUrl,
  hashTransferToken,
  POST_DOWNLOAD_PURGE_MINUTES,
  purgeTransferFilesFromR2,
  type RgTransferRecord,
} from "@/lib/transfers/server";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  // Account-gated download: recipient MUST have a free RGodBeat account
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json(
      { error: "Crea una cuenta gratis o inicia sesión en RGodBeat para descargar estos archivos." },
      { status: 401 }
    );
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
  // Strictly ONE-TIME download: once downloaded, link cannot be downloaded again
  if (transfer.status !== "ready") {
    return NextResponse.json(
      { error: "Este envío era de descarga única y ya fue descargado o eliminado." },
      { status: 410 }
    );
  }

  const now = Date.now();
  if (Date.parse(transfer.expires_at) <= now) {
    await purgeTransferFilesFromR2(transfer.id);
    await db
      .from("rg_transfers")
      .update({ status: "expired", deleted_at: new Date().toISOString() })
      .eq("id", transfer.id);
    return NextResponse.json({ error: "Este enlace ya venció y el archivo fue eliminado." }, { status: 410 });
  }

  const signedUrl = await getTransferSignedDownloadUrl(transfer);
  if (!signedUrl) {
    return NextResponse.json({ error: "Almacenamiento no disponible temporalmente." }, { status: 503 });
  }

  const nowIso = new Date(now).toISOString();
  const autoDeleteIso = new Date(now + POST_DOWNLOAD_PURGE_MINUTES * 60 * 1000).toISOString();

  // Atomically claim the single download (only succeeds if status is still 'ready')
  const { data: claimed } = await db
    .from("rg_transfers")
    .update({
      status: "downloaded",
      download_count: 1,
      downloaded_by_user_id: user.id,
      downloaded_by_email: user.email.trim().toLowerCase(),
      downloaded_at: nowIso,
      auto_delete_at: autoDeleteIso,
    })
    .eq("id", transfer.id)
    .eq("status", "ready")
    .select("id")
    .maybeSingle();

  if (!claimed) {
    return NextResponse.json(
      { error: "Este envío ya fue descargado." },
      { status: 410 }
    );
  }

  return NextResponse.json(
    { downloadUrl: signedUrl, autoDeleteAt: autoDeleteIso },
    { headers: { "Cache-Control": "no-store" } }
  );
}
