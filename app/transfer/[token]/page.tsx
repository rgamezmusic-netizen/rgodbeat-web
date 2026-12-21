import { TransferDownloadClient } from "@/components/transfers/TransferDownloadClient";

export const dynamic = "force-dynamic";

export default async function PublicTransferPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <TransferDownloadClient token={token} />;
}
