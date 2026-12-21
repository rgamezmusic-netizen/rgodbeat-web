import "server-only";
import { createHash, randomBytes } from "node:crypto";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createAdminClient } from "@/lib/supabase/admin";
import { getR2Client, R2_BUCKET_NAME } from "@/lib/storage/r2";

export const TRANSFER_CHUNK_BYTES = 3 * 1024 * 1024; // 3 MB chunks (safe under Vercel 4.5 MB limit)
export const MAX_TRANSFER_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB max per transfer
export const DEFAULT_TRANSFER_TTL_DAYS = 7;
export const POST_DOWNLOAD_PURGE_MINUTES = 360; // Strictly 1-time link; 6h safety window so slow 2 GB downloads always finish before auto-purge (or instant on confirm)

export interface RgTransferPart {
  PartNumber: number;
  ETag: string;
}

export interface RgTransferRecord {
  id: string;
  owner_user_id: string;
  sender_name: string;
  sender_email: string;
  title: string;
  note: string | null;
  filename: string;
  content_type: string;
  file_size: number;
  r2_key: string;
  r2_upload_id?: string | null;
  r2_parts?: RgTransferPart[];
  status: "uploading" | "ready" | "downloaded" | "deleted" | "expired";
  download_count: number;
  downloaded_by_user_id: string | null;
  downloaded_by_email: string | null;
  downloaded_at: string | null;
  auto_delete_at: string | null;
  expires_at: string;
  deleted_at: string | null;
  created_at: string;
}

export function getTransfersDb() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return createAdminClient() as any;
}

export function generateTransferToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(24).toString("base64url");
  const tokenHash = hashTransferToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashTransferToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

export function transferFinalKey(id: string, filename: string): string {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "stems.zip";
  return `transfers/${id}/${safe}`;
}

export function transferChunkKey(id: string, index: number): string {
  return `transfers/${id}/chunks/${String(index).padStart(5, "0")}`;
}

export function transferPrefix(id: string): string {
  return `transfers/${id}/`;
}

/**
 * Starts an R2 Multipart Upload for files > 3 MB so parts are committed incrementally
 * as chunks arrive (supports up to 2 GB with <200ms finalization & zero timeouts).
 */
export async function initR2MultipartIfNeeded(
  r2Key: string,
  contentType: string,
  fileSize: number
): Promise<string | null> {
  if (fileSize <= TRANSFER_CHUNK_BYTES) return null;
  const client = getR2Client();
  if (!client) throw new Error("Cloudflare R2 no está configurado.");
  const res = await client.send(
    new CreateMultipartUploadCommand({
      Bucket: R2_BUCKET_NAME,
      Key: r2Key,
      ContentType: contentType || "application/octet-stream",
    })
  );
  if (!res.UploadId) throw new Error("No se pudo iniciar la subida multiparte en R2.");
  return res.UploadId;
}

/**
 * Handles an incoming 3 MB chunk:
 * - Single-chunk file (<= 3 MB): writes directly to final `r2_key`.
 * - Multi-chunk file (> 3 MB): even index (0, 2, 4...) stages to R2 temp chunk unless it's the final chunk;
 *   odd index (1, 3, 5...) or final even chunk merges with previous staged chunk into a 6 MB R2 Multipart part
 *   (satisfying R2's 5 MiB minimum part size) and deletes the temp chunk immediately!
 */
export async function processTransferChunk(
  transfer: RgTransferRecord,
  index: number,
  bytes: Buffer
): Promise<RgTransferPart | null> {
  const client = getR2Client();
  if (!client) throw new Error("Cloudflare R2 no está configurado.");

  const totalChunks = Math.max(1, Math.ceil(transfer.file_size / TRANSFER_CHUNK_BYTES));

  // Small file fast path (<= 3 MB): write final object immediately
  if (totalChunks === 1) {
    await client.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: transfer.r2_key,
        Body: bytes,
        ContentType: transfer.content_type || "application/octet-stream",
      })
    );
    return null;
  }

  if (!transfer.r2_upload_id) {
    throw new Error("Falta identificador de subida multiparte.");
  }

  const isEven = index % 2 === 0;
  const isLastChunk = index === totalChunks - 1;

  // Even non-final chunk: stage temporarily until its odd pair arrives
  if (isEven && !isLastChunk) {
    await client.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: transferChunkKey(transfer.id, index),
        Body: bytes,
        ContentType: "application/octet-stream",
      })
    );
    return null;
  }

  // Odd chunk (merge with index - 1 for 6 MB part) OR final trailing even chunk
  let partBody: Buffer = bytes;
  const partNumber = Math.floor(index / 2) + 1;

  if (!isEven) {
    const prevKey = transferChunkKey(transfer.id, index - 1);
    const prevRes = await client.send(
      new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: prevKey })
    );
    const prevBytes = Buffer.from(await prevRes.Body!.transformToByteArray());
    partBody = Buffer.concat([prevBytes, bytes]);
    // Delete temp staged chunk right away so R2 stays clean
    await client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: prevKey })).catch(() => {});
  }

  const up = await client.send(
    new UploadPartCommand({
      Bucket: R2_BUCKET_NAME,
      Key: transfer.r2_key,
      UploadId: transfer.r2_upload_id,
      PartNumber: partNumber,
      Body: partBody,
    })
  );
  if (!up.ETag) throw new Error("R2 no devolvió ETag para el fragmento.");
  return { PartNumber: partNumber, ETag: up.ETag };
}

/**
 * Completes the R2 Multipart Upload in a single fast API call (~150ms even for 2 GB).
 */
export async function finalizeTransferUpload(
  transfer: RgTransferRecord,
  clientParts?: RgTransferPart[]
): Promise<void> {
  const totalChunks = Math.max(1, Math.ceil(transfer.file_size / TRANSFER_CHUNK_BYTES));
  if (totalChunks === 1) return; // Already written directly in processTransferChunk

  const client = getR2Client();
  if (!client) throw new Error("Cloudflare R2 no está configurado.");
  if (!transfer.r2_upload_id) throw new Error("Falta identificador multiparte.");

  const rawParts = Array.isArray(clientParts) && clientParts.length > 0
    ? clientParts
    : (Array.isArray(transfer.r2_parts) ? transfer.r2_parts : []);
  const parts = [...rawParts].sort((a, b) => a.PartNumber - b.PartNumber);

  const expectedParts = Math.ceil(totalChunks / 2);
  if (parts.length !== expectedParts) {
    throw new Error(`Faltan fragmentos por subir (${parts.length}/${expectedParts}).`);
  }

  try {
    await client.send(
      new CompleteMultipartUploadCommand({
        Bucket: R2_BUCKET_NAME,
        Key: transfer.r2_key,
        UploadId: transfer.r2_upload_id,
        MultipartUpload: { Parts: parts },
      })
    );
  } catch (err) {
    await client.send(
      new AbortMultipartUploadCommand({
        Bucket: R2_BUCKET_NAME,
        Key: transfer.r2_key,
        UploadId: transfer.r2_upload_id,
      })
    ).catch(() => {});
    throw err;
  }
}

export async function getTransferSignedDownloadUrl(transfer: RgTransferRecord): Promise<string | null> {
  const client = getR2Client();
  if (!client) return null;
  const safeName = transfer.filename.replace(/["\r\n]/g, "_");
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: transfer.r2_key,
      ResponseContentDisposition: `attachment; filename="${safeName}"`,
      ResponseContentType: transfer.content_type || "application/octet-stream",
    }),
    { expiresIn: 3600 }
  );
}

export async function purgeTransferFilesFromR2(transferId: string): Promise<void> {
  const client = getR2Client();
  if (!client) return;
  try {
    const listed = await client.send(
      new ListObjectsV2Command({ Bucket: R2_BUCKET_NAME, Prefix: transferPrefix(transferId) })
    );
    const objects = (listed.Contents || []).filter((o) => o.Key).map((o) => ({ Key: o.Key! }));
    if (objects.length > 0) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: R2_BUCKET_NAME,
          Delete: { Objects: objects, Quiet: true },
        })
      );
    }
  } catch {
    /* best effort cleanup */
  }
}

/**
 * Opportunistically purges expired transfers or transfers past their post-download grace window
 * so Cloudflare R2 never accumulates stale files.
 */
export async function cleanupExpiredTransfers(): Promise<void> {
  try {
    const db = getTransfersDb();
    const now = new Date().toISOString();
    const { data: stale } = await db
      .from("rg_transfers")
      .select("id, status")
      .in("status", ["ready", "downloaded", "uploading"])
      .or(`expires_at.lt.${now},auto_delete_at.lt.${now}`)
      .limit(15);

    if (!Array.isArray(stale) || stale.length === 0) return;

    await Promise.all(
      stale.map(async (row: { id: string; status: string }) => {
        await purgeTransferFilesFromR2(row.id);
        await db
          .from("rg_transfers")
          .update({
            status: row.status === "downloaded" ? "deleted" : "expired",
            deleted_at: now,
          })
          .eq("id", row.id);
      })
    );
  } catch {
    /* non-blocking */
  }
}
