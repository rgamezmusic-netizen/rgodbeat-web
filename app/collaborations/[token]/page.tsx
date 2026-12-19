import React from "react";
import { CollaboratorPortalClient } from "@/components/collaborations/CollaboratorPortalClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "RG Collaborations Portal | RGodBeat",
  description: "Private RGodBeat producer & artist collaboration portal.",
  robots: { index: false, follow: false },
};

export default async function CollaboratorPortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <CollaboratorPortalClient token={token} />;
}
