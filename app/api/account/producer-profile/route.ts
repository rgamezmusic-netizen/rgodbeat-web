import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { getProducerProfileForUser, upsertProducerProfileForUser } from "@/lib/producers/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Inicia sesión para ver tu perfil de productor." }, { status: 401 });
  }
  const profile = await getProducerProfileForUser(user);
  return NextResponse.json({ profile }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Inicia sesión para guardar tu perfil de productor." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  const legal_name = typeof body.legal_name === "string" ? body.legal_name.trim() : "";
  const stage_name = typeof body.stage_name === "string" ? body.stage_name.trim() : "";
  const contact_email = typeof body.contact_email === "string" ? body.contact_email.trim() : (user.email || "");

  if (legal_name.length < 2) {
    return NextResponse.json({ error: "Escribe tu nombre legal completo (como figura en tu PRO)." }, { status: 400 });
  }
  if (stage_name.length < 2) {
    return NextResponse.json({ error: "Escribe tu nombre artístico o de productor." }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact_email)) {
    return NextResponse.json({ error: "Escribe un correo de contacto válido." }, { status: 400 });
  }

  const { profile, error } = await upsertProducerProfileForUser(user, {
    legal_name,
    stage_name,
    contact_email,
    pro_affiliation: typeof body.pro_affiliation === "string" ? body.pro_affiliation : null,
    ipi_cae: typeof body.ipi_cae === "string" ? body.ipi_cae : null,
    publisher_name: typeof body.publisher_name === "string" ? body.publisher_name : null,
    bio: typeof body.bio === "string" ? body.bio : null,
  });

  if (error || !profile) {
    return NextResponse.json({ error: error || "No pudimos guardar el perfil." }, { status: 500 });
  }

  return NextResponse.json({ profile }, { headers: { "Cache-Control": "no-store" } });
}
