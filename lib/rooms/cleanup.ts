import 'server-only';
import { ListObjectsV2Command, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  deleteFromR2,
  getR2Client,
  R2_BUCKET_NAME,
  R2_PUBLIC_BUCKET_NAME,
  R2_ROOMS_BUCKET_NAME,
} from '@/lib/storage/r2';

export interface RgRoomsCleanupResult {
  cleanedAt: string;
  deletedMessages: number;
  deletedStickers: number;
  deletedMembers: number;
  deletedRooms: number;
  deletedR2Objects: number;
  deletedSupabaseObjects: number;
  deletedExpiredSamples: number;
}

const SAMPLE_FILE_RE = /(\d{13})_[0-9a-f-]{36}\.[a-z0-9]{2,4}$/i;

async function sweepOrphanedExpiredSamples(): Promise<number> {
  let removed = 0;
  const client = getR2Client();
  if (!client) return 0;
  const buckets = Array.from(new Set([R2_ROOMS_BUCKET_NAME, R2_BUCKET_NAME]));
  const now = Date.now();

  for (const bucket of buckets) {
    try {
      const listRes = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: 'rooms/samples/',
          MaxKeys: 200,
        })
      );
      for (const obj of listRes.Contents || []) {
        if (!obj.Key) continue;
        const m = obj.Key.match(SAMPLE_FILE_RE);
        if (m && Number(m[1]) <= now) {
          await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: obj.Key }));
          removed++;
        }
      }
    } catch {
      // Bucket may not be accessible by this token; continue cleanly
    }
  }
  return removed;
}

/**
 * Idempotent 48-hour expiration sweep for RG Rooms.
 * 1. Calls `rg_rooms_cleanup_expired()` RPC in Supabase to purge expired messages,
 *    stickers metadata, abandoned memberships, and expired rooms.
 * 2. Purges every expired temporary sticker file from Cloudflare R2 or Supabase Storage.
 * 3. NEVER touches permanent platform data (artists, tracks, rankings, wallets, accounts).
 */
export async function cleanupExpiredRgRooms(): Promise<RgRoomsCleanupResult> {
  const admin = createAdminClient();
  // Cast via unknown because rg_rooms tables are added in migration 20261215000000_rg_rooms_mvp.sql
  const { data, error } = await (
    admin as unknown as {
      rpc: (name: string) => Promise<{ data: unknown; error: { message?: string } | null }>;
    }
  ).rpc('rg_rooms_cleanup_expired');

  if (error) {
    throw new Error(`RG Rooms cleanup RPC failed: ${error.message || 'UNKNOWN'}`);
  }

  const summary = (data || {}) as {
    cleanedAt?: string;
    deletedMessages?: number;
    deletedStickers?: number;
    deletedMembers?: number;
    deletedRooms?: number;
    expiredStickerObjects?: Array<{
      id: string;
      storage_provider: 'r2_public' | 'supabase_public';
      storage_key: string;
    }>;
  };

  let deletedR2Objects = 0;
  let deletedSupabaseObjects = 0;
  const supabaseKeys: string[] = [];

  for (const item of summary.expiredStickerObjects || []) {
    if (!item?.storage_key) continue;
    if (item.storage_provider === 'r2_public') {
      const ok = await deleteFromR2(item.storage_key, R2_PUBLIC_BUCKET_NAME);
      if (ok) deletedR2Objects++;
    } else if (item.storage_provider === 'supabase_public') {
      supabaseKeys.push(item.storage_key);
    }
  }

  if (supabaseKeys.length > 0) {
    const { error: rmErr } = await admin.storage.from('rgodbeat-public').remove(supabaseKeys);
    if (!rmErr) {
      deletedSupabaseObjects = supabaseKeys.length;
    }
  }

  const deletedExpiredSamples = await sweepOrphanedExpiredSamples();

  return {
    cleanedAt: summary.cleanedAt || new Date().toISOString(),
    deletedMessages: summary.deletedMessages ?? 0,
    deletedStickers: summary.deletedStickers ?? 0,
    deletedMembers: summary.deletedMembers ?? 0,
    deletedRooms: summary.deletedRooms ?? 0,
    deletedR2Objects,
    deletedSupabaseObjects,
    deletedExpiredSamples,
  };
}
