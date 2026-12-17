import 'server-only';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSiteAdmin } from '@/lib/auth/admin';

export interface ResolvedRoomIdentity {
  userId: string;
  artistName: string;
  artistSlug: string | null;
  avatarUrl: string | null;
  isVip: boolean;
}

/**
 * Resolves the authenticated user's RG Artist identity, profile avatar, and VIP status
 * using existing `rg_artists`, `customers.studio_access_until`, and `isSiteAdmin`
 * (zero duplicated entitlement or profile tables).
 */
export async function resolveRoomIdentity(
  user: User
): Promise<ResolvedRoomIdentity> {
  const supabase = await createClient();
  const admin = createAdminClient();
  const siteAdmin = isSiteAdmin(user);

  const [artistRes, customerRes] = await Promise.all([
    supabase
      .from('rg_artists')
      .select('stage_name, slug')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .maybeSingle(),
    !siteAdmin && user.email
      ? admin
          .from('customers')
          .select('studio_access_until')
          .eq('email', user.email)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const artist = artistRes.data as { stage_name?: string; slug?: string } | null;
  const customer = customerRes.data as { studio_access_until?: string | null } | null;
  const accessUntil = customer?.studio_access_until
    ? new Date(customer.studio_access_until)
    : null;
  const isVip = siteAdmin || Boolean(accessUntil && accessUntil > new Date());
  const meta = (user.user_metadata || {}) as Record<string, unknown>;

  const fallbackEmailName = (user.email || '').split('@')[0]?.slice(0, 32) || 'RG Artist';
  const artistName = (
    artist?.stage_name ||
    (typeof meta.artist_name === 'string' ? meta.artist_name : '') ||
    (typeof meta.full_name === 'string' ? meta.full_name : '') ||
    (typeof meta.name === 'string' ? meta.name : '') ||
    fallbackEmailName
  )
    .trim()
    .slice(0, 80);

  const rawAvatar =
    (typeof meta.avatar_url === 'string' &&
    (meta.avatar_url.startsWith('http') || meta.avatar_url.startsWith('badge:'))
      ? meta.avatar_url
      : null) ||
    (typeof meta.picture === 'string' && meta.picture.startsWith('http')
      ? meta.picture
      : null);

  return {
    userId: user.id,
    artistName: artistName || 'RG Artist',
    artistSlug: artist?.slug || null,
    avatarUrl: rawAvatar,
    isVip,
  };
}
