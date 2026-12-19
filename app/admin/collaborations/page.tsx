import React from "react";
import { AdminCollaborationsClient } from "@/components/admin/collaborations/AdminCollaborationsClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "RG Collaborations | RGodBeat Admin",
};

export default function AdminCollaborationsPage() {
  return <AdminCollaborationsClient />;
}
