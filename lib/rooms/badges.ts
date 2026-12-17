export interface RgAvatarBadge {
  id: string;
  emoji: string;
  label: string;
  bg: string;
  ring: string;
}

export const RG_AVATAR_BADGES: ReadonlyArray<RgAvatarBadge> = [
  { id: 'mic', emoji: '🎤', label: 'Mic', bg: 'from-purple-600 to-indigo-700', ring: 'border-purple-400/70' },
  { id: 'fire', emoji: '🔥', label: 'Fuego', bg: 'from-orange-500 to-red-600', ring: 'border-orange-400/70' },
  { id: 'crown', emoji: '👑', label: 'King', bg: 'from-amber-400 to-yellow-600', ring: 'border-amber-300/80' },
  { id: 'headphones', emoji: '🎧', label: 'Beatmaker', bg: 'from-fuchsia-600 to-purple-800', ring: 'border-fuchsia-400/70' },
  { id: 'keys', emoji: '🎹', label: 'Synth', bg: 'from-sky-500 to-indigo-700', ring: 'border-sky-400/70' },
  { id: 'bolt', emoji: '⚡', label: 'Volt', bg: 'from-yellow-400 to-amber-600', ring: 'border-yellow-300/80' },
  { id: 'disc', emoji: '💿', label: 'Platino', bg: 'from-slate-400 to-zinc-700', ring: 'border-zinc-300/70' },
  { id: 'alien', emoji: '👾', label: '8-Bit', bg: 'from-emerald-500 to-teal-700', ring: 'border-emerald-400/70' },
  { id: 'fox', emoji: '🦊', label: 'Fox', bg: 'from-orange-500 to-amber-700', ring: 'border-orange-300/70' },
  { id: 'dragon', emoji: '🐉', label: 'Dragón', bg: 'from-emerald-600 to-cyan-800', ring: 'border-emerald-300/70' },
  { id: 'skull', emoji: '💀', label: 'Dark', bg: 'from-zinc-700 to-neutral-900', ring: 'border-zinc-400/70' },
  { id: 'rocket', emoji: '🚀', label: 'Rocket', bg: 'from-violet-600 to-pink-600', ring: 'border-pink-400/70' },
];

export function toBadgeAvatarValue(badgeId: string): string {
  return `badge:${badgeId}`;
}

export function resolveAvatarBadge(avatarUrl: string | null | undefined): RgAvatarBadge | null {
  if (!avatarUrl || !avatarUrl.startsWith('badge:')) return null;
  const id = avatarUrl.slice(6);
  return RG_AVATAR_BADGES.find((b) => b.id === id) || null;
}
