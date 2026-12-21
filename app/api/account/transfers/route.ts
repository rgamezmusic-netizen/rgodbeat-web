import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { isR2Configured } from "@/lib/storage/r2";
import {
  cleanupExpiredTransfers,
  DEFAULT_TRANSFER_TTL_DAYS,
  generateTransferToken,
  getTransfersDb,
  initR2MultipartIfNeeded,
  MAX_TRANSFER_BYTES,
  TRANSFER_CHUNK_BYTES,
  transferFinalKey,
} from "@/lib/transfers/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Inicia sesión para ver tus envíos." }, { status: 401 });
  }

  // Opportunistic cleanup of expired / post-download-grace transfers
  void cleanupExpiredTransfers();

  const db = getTransfersDb();
  const { data, error } = await db
    .from("rg_transfers")
    .select(
      "id, sender_name, title, note, filename, file_size, status, download_count, downloaded_by_email, downloaded_at, auto_delete_at, expires_at, deleted_at, created_at"
    )
    .eq("owner_user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json(
      { error: "No pudimos cargar tus envíos. Verifica que la tabla rg_transfers esté creada en Supabase." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { transfers: data || [], r2Configured: isR2Configured(), maxBytes: MAX_TRANSFER_BYTES },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "Inicia sesión para subir archivos." }, { status: 401 });
  }
  if (!isR2Configured()) {
    return NextResponse.json({ error: "El almacenamiento R2 no está configurado." }, { status: 503 });
  }

  void cleanupExpiredTransfers();

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : null;
  const filename = typeof body.filename === "string" ? body.filename.trim().slice(0, 180) : "";
  const contentType =
    typeof body.contentType === "string" && body.contentType.trim()
      ? body.contentType.trim().slice(0, 120)
      : "application/octet-stream";
  const fileSize = Number(body.fileSize);

  if (title.length < 2) {
    return NextResponse.json({ error: "Escribe un título para el envío (ej. Stems — Nombre del tema)." }, { status: 400 });
  }
  if (!filename || filename.includes("..")) {
    return NextResponse.json({ error: "Nombre de archivo inválido." }, { status: 400 });
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_TRANSFER_BYTES) {
    return NextResponse.json({ error: "El archivo debe pesar entre 1 byte y 2 GB." }, { status: 400 });
  }

  const id = crypto.randomUUID();
  const { rawToken, tokenHash } = generateTransferToken();
  const r2Key = transferFinalKey(id, filename);
  const r2UploadId = await initR2MultipartIfNeeded(r2Key, contentType, Math.round(fileSize));
  const expiresAt = new Date(Date.now() + DEFAULT_TRANSFER_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const senderName =
    (typeof body.senderName === "string" && body.senderName.trim().slice(0, 80)) ||
    (user.user_metadata?.full_name as string | undefined)?.trim() ||
    user.email.split("@")[0] ||
    "RGodBeat";

  const db = getTransfersDb();
  const { data: created, error } = await db
    .from("rg_transfers")
    .insert({
      id,
      owner_user_id: user.id,
      sender_name: senderName,
      sender_email: user.email.trim().toLowerCase(),
      title,
      note: note || null,
      filename,
      content_type: contentType,
      file_size: Math.round(fileSize),
      r2_key: r2Key,
      r2_upload_id: r2UploadId,
      r2_parts: [],
      token_hash: tokenHash,
      status: "uploading",
      expires_at: expiresAt,
    })
    .select("id, title, filename, file_size, status, expires_at")
    .single();

  if (error || !created) {
    console.error("[RG Transfer] Insert failed:", error);
    const code = (error as { code?: string } | null)?.code;
    const msg =
      code === "42703" || code === "23514"
        ? "Actualiza la tabla rg_transfers corriendo de nuevo el SQL 20261221000000_rg_transfers.sql en Supabase (columnas de 2 GB)."
        : `No se pudo iniciar el envío (${code || "DB"}). Verifica que el SQL 20261221000000_rg_transfers.sql esté aplicado en Supabase.`;
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  const origin = (req.nextUrl.origin || process.env.NEXT_PUBLIC_SITE_URL || "https://www.rgodbeat.com").replace(/\/+$/, "");
  const transferUrl = `${origin}/transfer/${encodeURIComponent(rawToken)}`;

  return NextResponse.json(
    {
      transfer: created,
      transferUrl,
      chunkBytes: TRANSFER_CHUNK_BYTES,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
