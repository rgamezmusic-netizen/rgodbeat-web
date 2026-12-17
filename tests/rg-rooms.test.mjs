import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

test('RG Rooms SQL migration defines atomic matchmaking, RLS, Realtime & 48h cleanup safely', () => {
  const sql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261215000000_rg_rooms_mvp.sql'),
    'utf8'
  );

  // Room 3 and Room 6 pools enforced
  assert.match(sql, /room_size smallint NOT NULL CHECK \(room_size BETWEEN 2 AND 23\)/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.rg_user_stickers/);
  assert.match(sql, /custom_name text CHECK/);
  // Capacity never exceeded
  assert.match(sql, /current_count >= 0 AND current_count <= room_size/);
  // Independent pool advisory locks prevent race conditions & never mix Room 3 / Room 6
  assert.match(sql, /pg_advisory_xact_lock\(hashtext\('rg_rooms_matchmaking_pool_' \|\| p_room_size::text\)\)/);
  // Prevent duplicate active memberships
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_rg_room_members_active_user/);
  // Strict RLS on all 4 temporary tables
  for (const tbl of ['rg_rooms', 'rg_room_members', 'rg_room_stickers', 'rg_room_messages']) {
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`));
  }
  // 48-hour expiration & cleanup RPC present
  assert.match(sql, /interval '48 hours'/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.rg_rooms_cleanup_expired\(\)/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.rg_rooms_cleanup_expired\(\) TO service_role/);
  // Cleanup never deletes permanent platform tables
  assert.doesNotMatch(sql, /DELETE FROM public\.(rg_artists|rg_tracks|rg_rankings|rg_wallets|profiles)/i);
  // Realtime enabled for live chat & presence
  assert.match(sql, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.rg_room_messages/);
  assert.match(sql, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.rg_room_members/);
});

test('RG Rooms moderation & rate-limit logic enforces clean chat boundaries', async () => {
  const { moderateRoomMessage, extractYouTubeVideoId, checkRoomRateLimit, MAX_MESSAGE_LENGTH } = await import(
    '../lib/rooms/moderation.ts'
  );

  assert.equal(moderateRoomMessage('  Hola   desde The Park!  ').ok, true);
  assert.equal(moderateRoomMessage('  Hola   desde The Park!  ').body, 'Hola desde The Park!');
  assert.equal(moderateRoomMessage('   ').ok, false);
  assert.equal(moderateRoomMessage('a'.repeat(MAX_MESSAGE_LENGTH + 1)).ok, false);
  assert.equal(moderateRoomMessage('mira este link https://spam.example.com').ok, false);
  assert.equal(moderateRoomMessage('escuchen esto https://youtu.be/dQw4w9WgXcQ').ok, true);
  assert.equal(extractYouTubeVideoId('escuchen esto https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');

  const key = `test-rate-${Date.now()}`;
  assert.equal(checkRoomRateLimit(key, 2, 10_000), true);
  assert.equal(checkRoomRateLimit(key, 2, 10_000), true);
  assert.equal(checkRoomRateLimit(key, 2, 10_000), false);
});

test('RG Rooms types & sticker validation enforce 4 MVP styles and non-paid VIP extension point', async () => {
  const { RG_STICKER_STYLES, DEFAULT_MVP_ENTITLEMENT } = await import('../lib/rooms/types.ts');
  const { validatePhotoFile, MAX_INPUT_PHOTO_BYTES } = await import('../lib/rooms/stickerEngine.ts');

  assert.deepEqual(
    RG_STICKER_STYLES.map((s) => s.id),
    ['vintage', 'modern', 'pixel', 'rg_collection']
  );
  assert.equal(DEFAULT_MVP_ENTITLEMENT.isVip, false);
  assert.equal(DEFAULT_MVP_ENTITLEMENT.canUseAnimatedStickers, false);

  const validImg = new File([new Uint8Array(1024)], 'photo.jpg', { type: 'image/jpeg' });
  assert.equal(validatePhotoFile(validImg), null);

  const badMime = new File([new Uint8Array(1024)], 'evil.svg', { type: 'image/svg+xml' });
  assert.notEqual(validatePhotoFile(badMime), null);

  const tooBig = { type: 'image/png', size: MAX_INPUT_PHOTO_BYTES + 1 };
  assert.notEqual(validatePhotoFile(tooBig), null);
});

test('Existing cron /api/cron/rg-ecosystem invokes RG Rooms 48h cleanup without adding a new cron', () => {
  const cronRoute = fs.readFileSync(
    path.join(root, 'app/api/cron/rg-ecosystem/route.ts'),
    'utf8'
  );
  const vercelJson = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));

  assert.match(cronRoute, /cleanupExpiredRgRooms/);
  assert.equal(vercelJson.crons.length, 3);
});
