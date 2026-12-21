import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function PublicTransferPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const targetAccountUrl = `/account?transfer=${encodeURIComponent(token)}`;
  const user = await getCurrentUser();

  if (!user) {
    // Require free account creation first, then land directly in their profile to download
    redirect(`/login?mode=signup&redirect=${encodeURIComponent(targetAccountUrl)}`);
  }

  // Already signed in: go straight to their profile with the download ready
  redirect(targetAccountUrl);
}
