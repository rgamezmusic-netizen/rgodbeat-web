import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LICENSOR_CONTRACT_NAME } from "./contracts";

export interface ProducerContractProfile {
  producerId?: string;
  licensorName: string;
  producerEmail: string;
  producerPro: string;
  producerIpi: string;
  producerPublisher: string;
}

const DEFAULT_PROFILE: ProducerContractProfile = {
  licensorName: LICENSOR_CONTRACT_NAME,
  producerEmail: "rgodbeat@gmail.com",
  producerPro: "BMI (On File)",
  producerIpi: "On file upon PRO registration",
  producerPublisher: "RGodBeat Publishing",
};

/**
 * Loads the producer legal profile from `rg_producers` (if `producerId` is provided)
 * or from the active singleton `rg_collab_admin_profile` (managed in /admin/collaborations).
 * Single source of truth shared across Beat Licensing PDFs and RG Collaborations.
 */
export async function resolveProducerContractProfile(
  supabase: SupabaseClient,
  producerId?: string | null
): Promise<ProducerContractProfile> {
  try {
    // 1. If a specific producer_id is provided (multi-producer mode), check rg_producers first
    if (producerId) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: prod } = await (supabase as any)
        .from("rg_producers")
        .select("id, legal_name, stage_name, contact_email, pro_affiliation, ipi_cae, publisher_name")
        .eq("id", producerId)
        .maybeSingle();

      if (prod) {
        const legal = String(prod.legal_name || "").trim();
        const stage = String(prod.stage_name || "RGODBEAT").trim();
        return {
          producerId: prod.id,
          licensorName: legal ? `${legal.toUpperCase()} (${stage.toUpperCase()})` : DEFAULT_PROFILE.licensorName,
          producerEmail: String(prod.contact_email || DEFAULT_PROFILE.producerEmail).trim(),
          producerPro: String(prod.pro_affiliation || "").trim() || DEFAULT_PROFILE.producerPro,
          producerIpi: String(prod.ipi_cae || "").trim() || DEFAULT_PROFILE.producerIpi,
          producerPublisher: String(prod.publisher_name || "").trim() || DEFAULT_PROFILE.producerPublisher,
        };
      }
    }

    // 2. Fall back to the central Admin Legal Profile in rg_collab_admin_profile
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any)
      .from("rg_collab_admin_profile")
      .select("legal_name, stage_name, contact_email, pro_affiliation, ipi_cae, publisher_name")
      .eq("id", true)
      .maybeSingle();

    if (error || !data) return DEFAULT_PROFILE;

    const legal = String(data.legal_name || "").trim();
    const stage = String(data.stage_name || "RGODBEAT").trim();
    const licensorName = legal
      ? `${legal.toUpperCase()} (${stage.toUpperCase()})`
      : DEFAULT_PROFILE.licensorName;

    return {
      licensorName,
      producerEmail: String(data.contact_email || DEFAULT_PROFILE.producerEmail).trim(),
      producerPro: String(data.pro_affiliation || "").trim() || DEFAULT_PROFILE.producerPro,
      producerIpi: String(data.ipi_cae || "").trim() || DEFAULT_PROFILE.producerIpi,
      producerPublisher: String(data.publisher_name || "").trim() || DEFAULT_PROFILE.producerPublisher,
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}
