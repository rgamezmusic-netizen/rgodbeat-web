import { createClient } from "@/lib/supabase/server";
import { LicenseOption, LicenseTier } from "@/types";

// Standard formatting and feature inclusions by tier
const TIER_METADATA: Record<
  string,
  { format: string; features: string[]; recommended?: boolean }
> = {
  mp3: {
    format: "MP3 (320 kbps) · Instant PDF",
    features: [
      "Non-Exclusive commercial release (Spotify, Apple, YouTube)",
      "Untagged MP3 320 kbps + Official PDF License",
      "Includes 30 days RGodBeat Studio access",
    ],
  },
  wav: {
    format: "MP3 + WAV 24/16-bit · Instant PDF",
    features: [
      "Non-Exclusive commercial release (Spotify, Apple, YouTube)",
      "Untagged MP3 + Master WAV + Official PDF License",
      "Includes 30 days RGodBeat Studio access",
    ],
    recommended: true,
  },
  unlimited: {
    format: "MP3 + WAV + Grouped Stems · Instant PDF",
    features: [
      "Non-Exclusive unlimited commercial release + remix rights",
      "Untagged MP3 + Master WAV + Official PDF License",
      "Grouped WAV Stems included upon request",
      "Includes 30 days RGodBeat Studio access",
    ],
  },
  exclusive: {
    format: "Exclusive Rights + Full Stems · Beat Retired",
    features: [
      "Exclusive worldwide commercial rights — beat retired from store",
      "Untagged MP3 + Master WAV + Official Exclusive PDF",
      "Grouped WAV Stems included upon request",
      "Includes 30 days RGodBeat Studio access",
    ],
  },
};

/**
 * Fetch all active license types from Supabase (excluding standalone stems)
 */
export async function getLicenseTypes(): Promise<LicenseOption[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("license_types")
      .select("id, name, slug, description, price, sort_order, active")
      .eq("active", true)
      .neq("slug", "stems")
      .order("sort_order", { ascending: true });

    if (error) {
      console.error("[Licenses] Error fetching license types:", error.message);
      throw new Error(`Failed to load license types: ${error.message}`);
    }

    interface LicenseTypeRow {
      id: string;
      slug: string;
      name: string;
      description?: string | null;
      price: number | string;
    }

    const rows = (data as unknown as LicenseTypeRow[]) || [];
    return rows.map((lt) => {
      const tier = lt.slug as LicenseTier;
      const meta = TIER_METADATA[tier] || {
        format: lt.description || lt.name,
        features: ["Standard commercial distribution", "Stereo master output"],
      };

      return {
        id: lt.id,
        slug: tier,
        name: lt.name,
        price: Number(lt.price),
        format: meta.format,
        features: meta.features,
        recommended: meta.recommended,
      };
    });
  } catch (err: unknown) {
    console.error("[Licenses] Unexpected error:", err instanceof Error ? err.message : err);
    throw err;
  }
}

/**
 * Fetch active beat licenses for a given beat ID
 */
export async function getBeatLicenses(beatId: string): Promise<Record<LicenseTier, number>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("beat_licenses")
      .select(`
        price_override,
        license_type:license_types(slug, price)
      `)
      .eq("beat_id", beatId)
      .eq("active", true);

    if (error) {
      console.error("[Licenses] Error fetching beat licenses:", error.message);
      throw new Error(`Failed to load beat licenses: ${error.message}`);
    }

    const pricing: Partial<Record<LicenseTier, number>> = {};

    interface BeatLicenseRow {
      price_override: number | string | null;
      license_type: { slug?: string; price: number | string } | null;
    }

    ((data as unknown as BeatLicenseRow[]) || []).forEach((row) => {
      const lt = row.license_type;
      if (!lt || !lt.slug) return;
      const tier = lt.slug as LicenseTier;
      const finalPrice = row.price_override !== null && row.price_override !== undefined
        ? Number(row.price_override)
        : Number(lt.price);
      pricing[tier] = finalPrice;
    });

    return pricing as Record<LicenseTier, number>;
  } catch (err: unknown) {
    console.error("[Licenses] Unexpected error:", err instanceof Error ? err.message : err);
    throw err;
  }
}
