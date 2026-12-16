import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Cloudflare R2 Storage Client (S3-compatible)
 * 10 GB Free Storage / Month with zero egress/bandwidth costs.
 */

const accountId = process.env.CLOUDFLARE_R2_ACCOUNT_ID?.trim();
const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY?.trim();
export const R2_BUCKET_NAME = process.env.CLOUDFLARE_R2_BUCKET_NAME?.trim() || "rgodbeat-masters";
export const R2_PUBLIC_BUCKET_NAME = process.env.CLOUDFLARE_R2_PUBLIC_BUCKET_NAME?.trim() || "rgodbeat-public";
export const R2_ROOMS_BUCKET_NAME = process.env.CLOUDFLARE_R2_ROOMS_BUCKET_NAME?.trim() || "rgodbeat-room";
export const R2_PUBLIC_URL = (
  process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_URL?.trim() ||
  process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim() ||
  ""
).replace(/\/+$/, "");

export function isR2Configured(): boolean {
  return Boolean(accountId && accessKeyId && secretAccessKey);
}

export function isR2PublicConfigured(): boolean {
  return isR2Configured() && Boolean(R2_PUBLIC_URL);
}

const bucketAccessCache = new Map<string, { ok: boolean; checkedAt: number }>();

/**
 * Verifies whether the active R2 API token actually has access to a given bucket
 * (cached for 5 minutes) so callers fall back cleanly instead of hitting 403 AccessDenied.
 */
export async function canAccessR2Bucket(bucket: string): Promise<boolean> {
  const cached = bucketAccessCache.get(bucket);
  if (cached && Date.now() - cached.checkedAt < 5 * 60_000) {
    return cached.ok;
  }
  const client = getR2Client();
  if (!client) return false;
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    bucketAccessCache.set(bucket, { ok: true, checkedAt: Date.now() });
    return true;
  } catch {
    bucketAccessCache.set(bucket, { ok: false, checkedAt: Date.now() });
    return false;
  }
}

let s3ClientInstance: S3Client | null = null;

function resolveR2Endpoint(rawId: string): string {
  let ep = rawId.trim();
  if (!ep.startsWith("http://") && !ep.startsWith("https://")) {
    ep = `https://${ep}`;
  }
  if (!ep.includes(".r2.cloudflarestorage.com")) {
    ep = `${ep}.r2.cloudflarestorage.com`;
  }
  return ep.replace(/\/+$/, "");
}

export function getR2Client(): S3Client | null {
  if (!isR2Configured()) {
    return null;
  }

  if (!s3ClientInstance) {
    const endpoint = resolveR2Endpoint(accountId!);
    s3ClientInstance = new S3Client({
      region: "auto",
      endpoint,
      credentials: {
        accessKeyId: accessKeyId!,
        secretAccessKey: secretAccessKey!,
      },
    });
  }

  return s3ClientInstance;
}

/**
 * Uploads a file buffer directly to Cloudflare R2.
 */
export async function uploadToR2(params: {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
  bucket?: string;
}): Promise<{ success: boolean; key: string; error?: string }> {
  const client = getR2Client();
  if (!client) {
    return {
      success: false,
      key: params.key,
      error: "Cloudflare R2 no está configurado para este entorno.",
    };
  }

  try {
    const bucket = params.bucket || R2_BUCKET_NAME;
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: params.key,
      Body: params.body,
      ContentType: params.contentType,
    });

    await client.send(command);
    return { success: true, key: params.key };
  } catch (err: unknown) {
    console.error("[R2 Storage] Upload error:", err);
    return { success: false, key: params.key, error: err instanceof Error ? err.message : "Upload failed" };
  }
}

/**
 * Generates a time-limited cryptographically signed PUT URL for direct browser uploads to Cloudflare R2.
 */
export async function getR2SignedUploadUrl(
  key: string,
  contentType: string,
  expiresInSeconds: number = 900,
  bucket?: string
): Promise<string | null> {
  const client = getR2Client();
  if (!client) return null;

  try {
    const command = new PutObjectCommand({
      Bucket: bucket || R2_BUCKET_NAME,
      Key: key,
      ContentType: contentType,
    });

    return await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  } catch (err) {
    console.error("[R2 Storage] Error generating signed upload URL:", err);
    return null;
  }
}

/**
 * Generates a time-limited cryptographically signed URL for authorized file downloads.
 */
export async function getR2SignedDownloadUrl(
  key: string,
  expiresInSeconds: number = 3600,
  bucket?: string
): Promise<string | null> {
  const client = getR2Client();
  if (!client) return null;

  try {
    const command = new GetObjectCommand({
      Bucket: bucket || R2_BUCKET_NAME,
      Key: key,
    });

    return await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  } catch (err) {
    console.error("[R2 Storage] Error generating signed URL:", err);
    return null;
  }
}

/**
 * Checks if an object exists in Cloudflare R2.
 */
export async function doesR2ObjectExist(key: string, bucket?: string): Promise<boolean> {
  const client = getR2Client();
  if (!client) return false;

  try {
    const command = new HeadObjectCommand({
      Bucket: bucket || R2_BUCKET_NAME,
      Key: key,
    });
    await client.send(command);
    return true;
  } catch {
    return false;
  }
}

/**
 * Deletes an object from Cloudflare R2.
 */
export async function deleteFromR2(key: string, bucket?: string): Promise<boolean> {
  const client = getR2Client();
  if (!client) return false;

  try {
    const command = new DeleteObjectCommand({
      Bucket: bucket || R2_BUCKET_NAME,
      Key: key,
    });
    await client.send(command);
    return true;
  } catch (err) {
    console.error("[R2 Storage] Error deleting object:", err);
    return false;
  }
}

/**
 * Downloads a file buffer directly from Cloudflare R2.
 */
export async function downloadFromR2(key: string, bucket?: string): Promise<Buffer | null> {
  const client = getR2Client();
  if (!client) return null;

  try {
    const command = new GetObjectCommand({
      Bucket: bucket || R2_BUCKET_NAME,
      Key: key,
    });
    const res = await client.send(command);
    if (!res.Body) return null;
    const byteArray = await res.Body.transformToByteArray();
    return Buffer.from(byteArray);
  } catch (err) {
    console.warn(`[R2 Storage] Error downloading ${key}:`, err);
    return null;
  }
}

/**
 * Deletes all objects with a given key prefix (e.g. all files in a project folder).
 */
export async function deleteR2Prefix(prefix: string, bucket?: string): Promise<boolean> {
  const client = getR2Client();
  if (!client) return false;

  try {
    const targetBucket = bucket || R2_BUCKET_NAME;
    const listCmd = new ListObjectsV2Command({
      Bucket: targetBucket,
      Prefix: prefix,
    });
    const listRes = await client.send(listCmd);
    if (listRes.Contents && listRes.Contents.length > 0) {
      for (const obj of listRes.Contents) {
        if (obj.Key) {
          await client.send(
            new DeleteObjectCommand({
              Bucket: targetBucket,
              Key: obj.Key,
            })
          );
        }
      }
    }
    return true;
  } catch (err) {
    console.error(`[R2 Storage] Error deleting prefix ${prefix}:`, err);
    return false;
  }
}
