export type RgRoomSize = number; // Standard pools: 3 & 6; VIP custom rooms: 2..23
export type RgRoomStatus = 'open' | 'full' | 'closed' | 'expired';
export type RgStickerStyle = 'vintage' | 'modern' | 'pixel' | 'rg_collection';
export type RgRoomMessageType = 'text' | 'sticker' | 'system';

export const FREE_SAVED_STICKER_LIMIT = 10;
export const VIP_SAVED_STICKER_LIMIT = 30;
export const MAX_VIP_ROOM_SIZE = 23;

/**
 * Entitlement state mapped directly from RGodBeat's existing Studio/Pro pass.
 */
export interface RgRoomEntitlement {
  isVip: boolean;
  unlockedPacks: string[];
  canUseAnimatedStickers: boolean;
  maxSavedStickers: number;
  canRenameRoom: boolean;
  canCreateCustomSize: boolean;
}

export interface RgUserSticker {
  id: string;
  public_url: string;
  style: RgStickerStyle;
  byte_size: number;
  width: number;
  height: number;
  caption: string | null;
  created_at: string;
}

export interface RgRoomBeatItem {
  id: string;
  slug: string;
  title: string;
  bpm: number;
  key: string;
  cover: string;
  previewUrl: string;
}

export interface RgStickerMeta {
  packId?: string | null;
  animated?: boolean;
  animationStyle?: string | null;
  vipTierRequired?: string | null;
}

export interface RgActiveRoomSummary {
  id: string;
  room_number: number;
  room_size: number;
  custom_name: string | null;
  current_count: number;
  status: RgRoomStatus;
  has_passcode?: boolean;
}

export interface RgRoom {
  id: string;
  room_number?: number;
  room_size: RgRoomSize;
  custom_name?: string | null;
  has_passcode?: boolean;
  status: RgRoomStatus;
  current_count: number;
  created_by?: string | null;
  creator_name?: string | null;
  /** Provider-agnostic future voice transport hook (e.g. 'livekit') — null in MVP */
  voice_transport?: string | null;
  voice_room_ref?: string | null;
  last_activity_at: string;
  expires_at: string;
  created_at: string;
}

export interface RgRoomUserStats {
  rooms_created: number;
  rooms_joined: number;
  messages_sent: number;
  stickers_sent: number;
  snake_wins?: number;
  snake_points?: number;
}

export function getRoomUserBadge(stats: RgRoomUserStats): string {
  if (stats.rooms_created >= 15 || stats.messages_sent >= 100) return 'Leyenda Park';
  if (stats.rooms_created >= 5 || stats.stickers_sent >= 10) return 'Conector';
  if (stats.rooms_created >= 1) return 'Host';
  return 'Artista';
}

export interface RgRoomMember {
  id: string;
  user_id: string;
  artist_name: string;
  artist_slug: string | null;
  avatar_url: string | null;
  role: 'member' | 'moderator';
  joined_at: string;
}

export interface RgRoomMessage {
  id: string;
  room_id: string;
  user_id: string;
  artist_name: string;
  artist_slug: string | null;
  avatar_url: string | null;
  message_type: RgRoomMessageType;
  body: string | null;
  sticker_id: string | null;
  sticker_url: string | null;
  sticker_style: RgStickerStyle | null;
  sticker_meta: RgStickerMeta | null;
  is_moderated: boolean;
  created_at: string;
  expires_at: string;
}

export const RG_STICKER_STYLES: ReadonlyArray<{
  id: RgStickerStyle;
  label: string;
  tagline: string;
}> = [
  { id: 'vintage', label: 'VINTAGE', tagline: 'Retro & grano coleccionable' },
  { id: 'modern', label: 'MODERN', tagline: 'Limpio, brillo glossy' },
  { id: 'pixel', label: 'PIXEL', tagline: 'Estilo pixel-art retro' },
  { id: 'rg_collection', label: 'RG COLLECTION', tagline: 'Sello RGodBeat morado/oro' },
];

export const DEFAULT_MVP_ENTITLEMENT: RgRoomEntitlement = {
  isVip: false,
  unlockedPacks: ['core_mvp'],
  canUseAnimatedStickers: false,
  maxSavedStickers: FREE_SAVED_STICKER_LIMIT,
  canRenameRoom: false,
  canCreateCustomSize: false,
};
