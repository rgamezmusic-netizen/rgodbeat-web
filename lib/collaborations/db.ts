import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { createPhase2AdminClient } from '@/lib/rg/phase2/database';
import { getCurrentUser } from '@/lib/auth/server';
import { isSiteAdmin } from '@/lib/auth/admin';
import type { LinkedBeatPreview, RgCollabAdminProfile } from './types';

export function getCollabDb(): SupabaseClient {
  return createPhase2AdminClient() as unknown as SupabaseClient;
}

export async function requireAdminApi(): Promise<
  | { ok: true; user: { id: string; email: string } }
  | { ok: false; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    };
  }
  if (!isSiteAdmin(user)) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Admin access required.' }, { status: 403 }),
    };
  }
  return {
    ok: true,
    user: { id: user.id, email: user.email || 'rgodbeat@gmail.com' },
  };
}

export async function getOrCreateAdminProfile(db: SupabaseClient): Promise<RgCollabAdminProfile> {
  const { data, error } = await db
    .from('rg_collab_admin_profile')
    .select('*')
    .eq('id', true)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load Admin Legal Profile: ${error.message}`);
  }

  if (data) return data as RgCollabAdminProfile;

  const { data: inserted, error: insertError } = await db
    .from('rg_collab_admin_profile')
    .insert({
      id: true,
      legal_name: '',
      stage_name: 'RGodBeat',
      contact_email: 'rgodbeat@gmail.com',
      default_signature_mode: 'typed',
    })
    .select('*')
    .single();

  if (insertError || !inserted) {
    throw new Error(`Unable to initialize Admin Legal Profile: ${insertError?.message || 'unknown'}`);
  }
  return inserted as RgCollabAdminProfile;
}

export async function recordCollabAuditEvent(
  db: SupabaseClient,
  input: {
    collaborationId: string;
    actorRole: 'admin' | 'collaborator' | 'system';
    actorLabel?: string | null;
    eventType: string;
    agreementVersion: number;
    payload?: Record<string, unknown>;
  }
): Promise<void> {
  await db.from('rg_collab_audit_events').insert({
    collaboration_id: input.collaborationId,
    actor_role: input.actorRole,
    actor_label: input.actorLabel || null,
    event_type: input.eventType,
    agreement_version: input.agreementVersion,
    payload: input.payload || {},
  });
}

export async function fetchLinkedBeatPreview(
  db: SupabaseClient,
  beatId: string | null | undefined
): Promise<LinkedBeatPreview | null> {
  if (!beatId) return null;
  const { data, error } = await db
    .from('beats')
    .select('id,title,slug,bpm,key,cover_url,preview_audio_url')
    .eq('id', beatId)
    .maybeSingle();

  if (error || !data) return null;
  return data as LinkedBeatPreview;
}
