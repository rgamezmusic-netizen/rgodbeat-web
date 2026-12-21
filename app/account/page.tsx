import React from "react";
import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getCurrentUser, signOutAdmin } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Button } from "@/components/ui/Button";
import { extractLicenseMetadata } from "@/lib/commerce/contracts";
import { listStemRequestsForCustomer, isTierEligibleForStems } from "@/lib/stems/tickets";
import { RequestStemsButton } from "@/components/stems/RequestStemsButton";
import { GiftStatusList } from "@/components/commerce/GiftStatusList";
import { ReceivedGiftList } from "@/components/commerce/ReceivedGiftList";
import { linkVerifiedCommerceCustomer } from "@/lib/commerce/authorization";
import { getRgWalletSummary } from "@/lib/rg/product/wallet";
import { RgAccountWallet } from "@/components/rg/RgAccountWallet";
import { LegalNameForm } from '@/components/account/LegalNameForm';
import { ChangePasswordForm } from '@/components/account/ChangePasswordForm';
import { ProducerProfileCard } from '@/components/account/ProducerProfileCard';
import { TransferDownloadClient } from '@/components/transfers/TransferDownloadClient';
import { getProducerProfileForUser } from '@/lib/producers/server';
import { getLegalName } from '@/lib/account/legal-name';
import { getPublicStorageUrl } from '@/lib/storage/public';

export const dynamic = "force-dynamic";

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ transfer?: string }>;
}) {
  const query = await searchParams;
  const transferToken = typeof query.transfer === "string" && query.transfer.trim().length >= 16
    ? query.transfer.trim()
    : null;
  const user = await getCurrentUser();

  if (!user) {
    const target = transferToken ? `/account?transfer=${encodeURIComponent(transferToken)}` : "/account";
    redirect(`/login?mode=signup&redirect=${encodeURIComponent(target)}`);
  }

  let wallet: Awaited<ReturnType<typeof getRgWalletSummary>> | null = null;
  try {
    wallet = await getRgWalletSummary(user.id);
  } catch {
    // A failed read must not appear as an empty wallet.
  }

  const supabase = createAdminClient();

  // Resolve through the private Auth↔customer bridge; guest purchase history stays on the same customer row.
  const linkedCustomerId = await linkVerifiedCommerceCustomer(supabase, user);
  const { data: customer } = linkedCustomerId
    ? await supabase.from("customers").select("id,name,email,created_at").eq("id", linkedCustomerId).maybeSingle()
    : { data: null };

  // Fetch purchases and entitlements for this user/email
  let purchases: Array<{
    id: string;
    license_tier: string;
    status: string;
    created_at: string;
    beats: { id: string; title: string; slug: string; cover_path: string | null; bpm: number | null; musical_key: string | null } | null;
    license_types: { name: string } | null;
  }> = [];
  if (customer?.id) {
    const { data: customerPurchases } = await supabase
      .from("purchases")
      .select(`
        id,
        license_tier,
        status,
        created_at,
        beats (
          id,
          title,
          slug,
          cover_path,
          bpm,
          musical_key
        ),
        license_types (
          name
        )
      `)
      .eq("customer_id", customer.id)
      .order("created_at", { ascending: false });

    purchases = customerPurchases || [];
  }

  // Fetch any active or delivered stem requests for this customer
  const customerEmail = customer?.email || user.email || "";
  const existingStemTickets = customerEmail ? await listStemRequestsForCustomer(customerEmail) : [];

  // Fetch unified La Plaza & RG Snake trophies/stats (1 lightweight query)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: roomStats } = await (supabase as any)
    .from("rg_room_user_stats")
    .select("rooms_created,rooms_joined,stickers_sent,snake_wins,snake_points")
    .eq("user_id", user.id)
    .maybeSingle();

  const displayName = customer?.name || user.user_metadata?.full_name || user.email?.split("@")[0] || "Artista";
  const hasPurchases = purchases.length > 0;
  const producerProfile = await getProducerProfileForUser(user);

  return (
    <div className="min-h-screen bg-[#08080a] text-white pt-6 sm:pt-12 pb-20 px-4 sm:px-6 lg:px-8 selection:bg-purple-500/30 selection:text-white">
      <div
        style={{ paddingTop: 'max(16px, calc(env(safe-area-inset-top, 0px) + 12px))' }}
        className="max-w-5xl mx-auto space-y-8"
      >
        {/* Top Navigation Links */}
        <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
          <Link href="/" className="hover:text-white transition-colors flex items-center gap-1.5">
            <span>←</span>
            <span>VOLVER A LA TIENDA</span>
          </Link>
          <Link href="/studio" className="text-amber-300 hover:text-amber-200 transition-colors flex items-center gap-1.5 font-bold">
            <span>STUDIO APP 🎙️ →</span>
          </Link>
        </div>

        {/* Incoming RG Transfer Auto-Download Card (when arriving from /transfer/[token]) */}
        {transferToken && (
          <TransferDownloadClient token={transferToken} embedded autoStart />
        )}

        {/* Top Header Card */}
        <div className="p-6 sm:p-8 rounded-2xl bg-[#0e0e14] border border-white/[0.08] shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-80 h-80 bg-purple-600/10 rounded-full blur-3xl pointer-events-none" />

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[11px] font-mono tracking-[0.2em] text-purple-400 uppercase font-bold">
                PORTAL DE ARTISTA // RGODBEAT
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white uppercase font-sans">
              Bienvenido, {displayName}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 font-mono">
              Cuenta: <span className="text-zinc-200">{user.email}</span>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/beats"
              className="px-4 py-2.5 rounded-lg text-xs font-mono font-bold tracking-wider uppercase bg-purple-600 hover:bg-purple-500 text-white transition-colors"
            >
              EXPLORAR BEATS →
            </Link>
            <form action={signOutAdmin}>
              <button
                type="submit"
                className="px-3.5 py-2.5 rounded-lg text-xs font-mono font-bold tracking-wider uppercase bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                CERRAR SESIÓN
              </button>
            </form>
          </div>
        </div>

        <LegalNameForm initialName={getLegalName(user) || ''} />
        <ProducerProfileCard initialProfile={producerProfile} userEmail={user.email || ''} />

        {/* RG Transfer — Account-Gated Stems Delivery */}
        <div className="px-5 py-4 rounded-2xl bg-gradient-to-r from-amber-950/25 via-[#0e0e14] to-[#0e0e14] border border-amber-400/25 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-400 font-bold">
              RG TRANSFER · ENVÍO DE STEMS
            </span>
            <p className="text-xs text-zinc-300">
              Sube stems ZIP/WAV (hasta 2 GB), manda tu link privado y se borra automático al descargarse.
            </p>
          </div>
          <Link
            href="/account/transfers"
            className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-xs font-mono font-extrabold uppercase text-black transition-colors shrink-0"
          >
            ENVIAR STEMS →
          </Link>
        </div>

        <ChangePasswordForm />
        <RgAccountWallet wallet={wallet} />

        {/* Studio Pass Compact Status */}
        <div className="px-5 py-4 rounded-2xl bg-gradient-to-r from-purple-950/35 via-[#0e0e14] to-[#0e0e14] border border-purple-500/20 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[10px] font-mono font-bold uppercase">
              STUDIO PASS
            </span>
            <span className="text-xs font-mono text-zinc-300">App Móvil & Grabación</span>
          </div>
          <span className={`text-xs sm:text-sm font-mono font-bold ${hasPurchases ? "text-emerald-400" : "text-amber-400"}`}>
            {hasPurchases ? "ACTIVO (30 DÍAS)" : "INCLUIDO AL COMPRAR UN BEAT"}
          </span>
        </div>

        {/* La Plaza & Minigames Trophies Strip (Unified Account Stats) */}
        <div className="p-5 rounded-2xl bg-[#0e0e14] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#c084fc] font-bold">
                LA PLAZA · TROFEOS
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-mono text-zinc-400">
              <span title="Partidas ganadas">
                🏆 <strong className="text-[#fbbf24]">{Number(roomStats?.snake_wins ?? 0)}</strong>
              </span>
              <span title="Puntos RG Snake">
                🐍 <strong className="text-white">{Number(roomStats?.snake_points ?? 0)}</strong>
              </span>
              <span title="Salas creadas">
                💬 <strong className="text-white">{Number(roomStats?.rooms_created ?? 0)}</strong>
              </span>
              <span title="Stickers enviados">
                🎨 <strong className="text-white">{Number(roomStats?.stickers_sent ?? 0)}</strong>
              </span>
            </div>
          </div>
          <Link
            href="/rooms"
            className="px-4 py-2 rounded-full bg-[#a855f7]/20 hover:bg-[#a855f7]/35 border border-[#a855f7]/45 text-xs font-mono font-bold text-[#e9d5ff] transition-colors shrink-0 text-center"
          >
            IR A LA PLAZA →
          </Link>
        </div>

        <GiftStatusList />
        <ReceivedGiftList />

        {/* Purchases Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
            <h2 className="text-lg font-extrabold tracking-tight text-white uppercase font-sans">
              Mis compras y licencias
            </h2>
            <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-white/[0.04] text-zinc-300 border border-white/[0.08]">
              {purchases.length} {purchases.length === 1 ? "BEAT" : "BEATS"}
            </span>
          </div>

          {hasPurchases ? (
            <div className="grid grid-cols-1 gap-4">
              {purchases.map((purchase) => {
                const beat = purchase.beats;
                const licenseName = purchase.license_types?.name || purchase.license_tier?.toUpperCase() || "LICENCIA";
                const isWavEligible = ["wav", "stems", "unlimited", "exclusive"].includes(purchase.license_tier);

                return (
                  <div
                    key={purchase.id}
                    className="p-5 rounded-xl bg-[#0e0e14] border border-white/[0.06] hover:border-white/10 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4">
                      {/* Cover Preview */}
                      <div className="w-16 h-16 rounded-lg bg-zinc-900 border border-white/10 overflow-hidden shrink-0 relative flex items-center justify-center">
                        {beat?.cover_path && getPublicStorageUrl(beat.cover_path) ? (
                          <Image
                            src={getPublicStorageUrl(beat.cover_path)!}
                            alt={beat.title || "Beat Cover"}
                            fill
                            sizes="64px"
                            loading="lazy"
                            className="object-cover"
                          />
                        ) : (
                          <span className="text-xl">🎵</span>
                        )}
                      </div>

                      {/* Info */}
                      <div className="space-y-1">
                        <Link
                          href={`/beats/${beat?.slug || ""}`}
                          className="font-bold text-white text-base hover:text-purple-300 transition-colors uppercase tracking-tight"
                        >
                          {beat?.title || "Beat"}
                        </Link>
                        <div className="flex items-center gap-2 text-xs font-mono text-zinc-400">
                          <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[10px] font-bold uppercase">
                            {licenseName}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {extractLicenseMetadata(purchase).licenseId}
                          </span>
                          {beat?.bpm && <span>• {beat.bpm} BPM</span>}
                          {beat?.musical_key && <span>• {beat.musical_key}</span>}
                        </div>
                      </div>
                    </div>

                    {/* Action Download Buttons */}
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                      {/* View Official License Ticket */}
                      <Link
                        href={`/tickets/${purchase.id}`}
                        className="flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-mono font-bold tracking-wider uppercase bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 transition-colors text-center flex items-center justify-center gap-1.5"
                      >
                        <span>🎫</span>
                        <span>TICKET OFICIAL</span>
                      </Link>

                      {/* Download Master Audio */}
                      <a
                        href={`/api/download/${purchase.id}?fileType=${isWavEligible ? "wav" : "mp3"}`}
                        className="flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-mono font-bold tracking-wider uppercase bg-white/[0.06] hover:bg-white/10 border border-white/10 text-white transition-colors text-center"
                      >
                        DESCARGAR {isWavEligible ? "WAV MASTER" : "MP3"}
                      </a>

                      {/* Download Contract License */}
                      <a
                        href={`/api/download/${purchase.id}?fileType=contract`}
                        className="flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-mono font-bold tracking-wider uppercase bg-purple-600/30 hover:bg-purple-600/50 border border-purple-500/30 text-purple-200 transition-colors text-center"
                      >
                        CONTRATO PDF
                      </a>

                      {/* Grouped Stems Access Upon Request (UNLIMITED & EXCLUSIVE ONLY) */}
                      {isTierEligibleForStems(purchase.license_tier) && (() => {
                        const matchingTicket = existingStemTickets.find((t) => t.purchaseId === purchase.id);
                        return (
                          <RequestStemsButton
                            purchaseId={purchase.id}
                            beatTitle={beat?.title}
                            initialTicketId={matchingTicket?.ticketId}
                            initialStatus={matchingTicket?.status}
                          />
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Empty State */
            <div className="p-12 rounded-2xl bg-[#0e0e14]/50 border border-white/[0.06] text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-2xl">
                🎧
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-white uppercase">Aún no tienes beats comprados</h3>
                <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                  Explora nuestro catálogo Top 23. Cuando adquieras un beat, tus descargas y licencias aparecerán aquí automáticamente.
                </p>
              </div>
              <div className="pt-2">
                <Button href="/beats" variant="primary" size="md">
                  VER TOP 23 BEATS →
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
