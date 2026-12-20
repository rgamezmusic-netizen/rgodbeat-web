import "server-only";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth/server";
import { getProducerProfileForUser, type RgProducerProfile } from "@/lib/producers/server";
import { getCollabDb } from "@/lib/collaborations/db";
import type { RgCollaboration } from "@/lib/collaborations/types";

export async function requireProducerApi(): Promise<
  | { ok: true; user: User; producer: RgProducerProfile }
  | { ok: false; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Inicia sesión para continuar." }, { status: 401 }),
    };
  }
  const producer = await getProducerProfileForUser(user);
  if (!producer || !producer.legal_name.trim()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Completa y guarda tu Perfil de Productor en /account antes de crear colaboraciones." },
        { status: 400 }
      ),
    };
  }
  return { ok: true, user, producer };
}

export async function getOwnedCollaboration(
  collabId: string,
  producer: RgProducerProfile
): Promise<RgCollaboration | null> {
  const db = getCollabDb();
  const { data, error } = await db
    .from("rg_collaborations")
    .select("*")
    .eq("id", collabId)
    .maybeSingle();

  if (error || !data) return null;
  const collab = data as RgCollaboration;

  // Primary RGodBeat producer also owns legacy collaborations created before producer_id existed
  const isOwner =
    (producer.id !== "primary-fallback" && collab.producer_id === producer.id) ||
    (producer.is_primary && (!collab.producer_id || producer.id === "primary-fallback"));

  return isOwner ? collab : null;
}
