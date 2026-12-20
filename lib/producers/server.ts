import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSiteAdmin } from "@/lib/auth/admin";

export interface RgProducerProfile {
  id: string;
  slug: string;
  auth_user_id: string | null;
  legal_name: string;
  stage_name: string;
  contact_email: string;
  pro_affiliation: string | null;
  ipi_cae: string | null;
  publisher_name: string | null;
  logo_url: string | null;
  bio: string | null;
  platform_fee_bps: number;
  is_primary: boolean;
  active: boolean;
}

function slugifyStageName(input: string, fallbackSuffix: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return base || `producer-${fallbackSuffix.slice(0, 6)}`;
}

/**
 * Resolves the producer profile owned by `user`.
 * - Checks `rg_producers` by `auth_user_id`.
 * - For site admins (`rgodbeat@gmail.com` / `rgamezmusic@gmail.com`), falls back to the primary RGodBeat producer row.
 * - If `rg_producers` migration has not been applied yet, falls back gracefully to `rg_collab_admin_profile` for admins.
 */
export async function getProducerProfileForUser(user: User): Promise<RgProducerProfile | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = createAdminClient() as any;
  const admin = isSiteAdmin(user);

  const { data: ownRow, error: ownErr } = await supabase
    .from("rg_producers")
    .select("*")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (!ownErr && ownRow) {
    return ownRow as RgProducerProfile;
  }

  if (!ownErr && admin) {
    const { data: primaryRow } = await supabase
      .from("rg_producers")
      .select("*")
      .eq("is_primary", true)
      .limit(1)
      .maybeSingle();
    if (primaryRow) return primaryRow as RgProducerProfile;
  }

  // Graceful fallback before new SQL migration is applied (admins only)
  if (ownErr && admin) {
    const { data: legacy } = await supabase
      .from("rg_collab_admin_profile")
      .select("*")
      .eq("id", true)
      .maybeSingle();
    if (legacy) {
      return {
        id: "primary-fallback",
        slug: "rgodbeat",
        auth_user_id: user.id,
        legal_name: legacy.legal_name || "",
        stage_name: legacy.stage_name || "RGodBeat",
        contact_email: legacy.contact_email || user.email || "rgodbeat@gmail.com",
        pro_affiliation: legacy.pro_affiliation || null,
        ipi_cae: legacy.ipi_cae || null,
        publisher_name: legacy.publisher_name || null,
        logo_url: null,
        bio: null,
        platform_fee_bps: 0,
        is_primary: true,
        active: true,
      };
    }
  }

  return null;
}

export interface ProducerProfileInput {
  legal_name: string;
  stage_name: string;
  contact_email: string;
  pro_affiliation?: string | null;
  ipi_cae?: string | null;
  publisher_name?: string | null;
  bio?: string | null;
}

export async function upsertProducerProfileForUser(
  user: User,
  input: ProducerProfileInput
): Promise<{ profile: RgProducerProfile | null; error: string | null }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = createAdminClient() as any;
  const admin = isSiteAdmin(user);
  const existing = await getProducerProfileForUser(user);

  const clean = {
    legal_name: input.legal_name.trim().slice(0, 120),
    stage_name: input.stage_name.trim().slice(0, 80) || "Producer",
    contact_email: (input.contact_email || user.email || "").trim().toLowerCase().slice(0, 120),
    pro_affiliation: input.pro_affiliation?.trim().slice(0, 80) || null,
    ipi_cae: input.ipi_cae?.trim().slice(0, 60) || null,
    publisher_name: input.publisher_name?.trim().slice(0, 120) || null,
    bio: input.bio?.trim().slice(0, 400) || null,
    updated_at: new Date().toISOString(),
  };

  // Fallback path if rg_producers table hasn't been migrated yet (admin only)
  if (existing?.id === "primary-fallback" && admin) {
    const { error } = await supabase
      .from("rg_collab_admin_profile")
      .update({
        legal_name: clean.legal_name,
        stage_name: clean.stage_name,
        contact_email: clean.contact_email,
        pro_affiliation: clean.pro_affiliation,
        ipi_cae: clean.ipi_cae,
        publisher_name: clean.publisher_name,
        updated_by: user.id,
        updated_at: clean.updated_at,
      })
      .eq("id", true);
    if (error) return { profile: null, error: "No pudimos guardar el perfil legal." };
    return { profile: { ...existing, ...clean }, error: null };
  }

  if (existing) {
    const { data, error } = await supabase
      .from("rg_producers")
      .update({
        ...clean,
        ...(existing.auth_user_id ? {} : { auth_user_id: user.id }),
      })
      .eq("id", existing.id)
      .select("*")
      .single();

    if (error || !data) {
      return { profile: null, error: "No pudimos actualizar tu perfil de productor." };
    }

    // Keep singleton admin profile synced when primary RGodBeat profile updates
    if (data.is_primary || admin) {
      await supabase
        .from("rg_collab_admin_profile")
        .update({
          legal_name: clean.legal_name,
          stage_name: clean.stage_name,
          contact_email: clean.contact_email,
          pro_affiliation: clean.pro_affiliation,
          ipi_cae: clean.ipi_cae,
          publisher_name: clean.publisher_name,
          updated_by: user.id,
          updated_at: clean.updated_at,
        })
        .eq("id", true);
    }

    return { profile: data as RgProducerProfile, error: null };
  }

  // Create brand-new producer profile for this user (no subscription required; commission per sale)
  let slug = slugifyStageName(clean.stage_name, user.id);
  const { data: collision } = await supabase
    .from("rg_producers")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (collision) {
    slug = `${slug}-${user.id.slice(0, 4)}`;
  }

  const { data: inserted, error: insertErr } = await supabase
    .from("rg_producers")
    .insert({
      slug,
      auth_user_id: user.id,
      ...clean,
      platform_fee_bps: admin ? 0 : 1000,
      is_primary: false,
      active: true,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    return {
      profile: null,
      error: "No pudimos activar tu perfil de productor. Verifica que la migración SQL esté aplicada.",
    };
  }

  return { profile: inserted as RgProducerProfile, error: null };
}
