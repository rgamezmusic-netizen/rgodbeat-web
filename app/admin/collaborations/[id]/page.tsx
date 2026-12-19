import React from "react";
import { AdminCollaborationDetailClient } from "@/components/admin/collaborations/AdminCollaborationDetailClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Collaboration Detail | RGodBeat Admin",
};

export default async function AdminCollaborationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AdminCollaborationDetailClient collaborationId={id} />;
}
