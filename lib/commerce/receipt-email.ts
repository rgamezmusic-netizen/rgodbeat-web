import "server-only";
import { generateContractPdfBuffer } from "./contracts";

export type LicenseContractParams = Parameters<typeof generateContractPdfBuffer>[0];

const OFFICIAL_CONTACT_EMAIL = "rgodbeat@gmail.com";

function getResendCredentials(): { apiKey: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = (
    process.env.RESEND_FROM_EMAIL?.trim() ||
    process.env.RESEND_COLLAB_FROM_EMAIL?.trim() ||
    ""
  );
  if (!apiKey || !from) return null;
  return { apiKey, from };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function postResendEmail(payload: {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
  attachments?: Array<{ filename: string; content: string }>;
}): Promise<boolean> {
  const creds = getResendCredentials();
  if (!creds) return false;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        "Content-Type": "application/json",
        ...(payload.idempotencyKey ? { "Idempotency-Key": payload.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: creds.from,
        to: [payload.to],
        reply_to: OFFICIAL_CONTACT_EMAIL,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        ...(payload.attachments?.length ? { attachments: payload.attachments } : {}),
      }),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface ReceiptOrderItemInput {
  beatTitle: string;
  licenseTier: string;
  unitPrice: number;
  licenseId: string;
  contractParams: LicenseContractParams;
}

/**
 * Sends:
 * 1) Bilingual (EN/ES) purchase confirmation email to the buyer with official PDF license contract(s) attached (generated on-the-fly, 0 bytes in storage).
 * 2) Instant sale alert to rgodbeat@gmail.com.
 * Strictly non-blocking & idempotent per orderId — never fails an already-paid order.
 */
export async function sendBeatPurchaseReceiptAndAlert(input: {
  orderId: string;
  customerName: string;
  customerEmail: string;
  totalAmount: number;
  currency: string;
  siteOrigin?: string;
  items: ReceiptOrderItemInput[];
}): Promise<void> {
  if (!getResendCredentials() || input.items.length === 0) return;

  const origin = (
    input.siteOrigin ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://www.rgodbeat.com"
  ).replace(/\/+$/, "");
  const accountUrl = `${origin}/account`;
  const hasExclusive = input.items.some((i) => i.licenseTier.toLowerCase() === "exclusive");
  const hasStemsEligible = input.items.some((i) =>
    ["unlimited", "exclusive"].includes(i.licenseTier.toLowerCase())
  );

  // Generate on-the-fly PDF license contracts to attach (up to 4 items per email to stay well under Resend size limit)
  const attachments: Array<{ filename: string; content: string }> = [];
  for (const item of input.items.slice(0, 4)) {
    try {
      const pdfBytes = await generateContractPdfBuffer(item.contractParams);
      const cleanTitle = item.beatTitle.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
      attachments.push({
        filename: `${cleanTitle}_${item.licenseTier.toUpperCase()}_${item.licenseId}.pdf`,
        content: Buffer.from(pdfBytes).toString("base64"),
      });
    } catch {
      // Never block email if a single PDF fails
    }
  }

  const formattedTotal = `$${Number(input.totalAmount).toFixed(2)} ${(input.currency || "USD").toUpperCase()}`;
  const itemLinesText = input.items
    .map(
      (i) =>
        `- ${i.beatTitle} (${i.licenseTier.toUpperCase()}) — $${Number(i.unitPrice).toFixed(2)} | License ID: ${i.licenseId}`
    )
    .join("\n");

  const itemLinesHtml = input.items
    .map(
      (i) => `
      <li style="margin-bottom:8px;">
        <strong style="color:#ffffff;">${escapeHtml(i.beatTitle)}</strong>
        <span style="color:#c084fc;"> (${escapeHtml(i.licenseTier.toUpperCase())})</span>
        — <strong style="color:#fbbf24;">$${Number(i.unitPrice).toFixed(2)}</strong><br/>
        <span style="font-family:monospace;font-size:11px;color:#a1a1aa;">License ID: ${escapeHtml(i.licenseId)}</span>
      </li>`
    )
    .join("");

  const buyerSubject = `Your RGodBeat License & Downloads — Order #${input.orderId.slice(0, 8).toUpperCase()}`;
  const buyerText = [
    `Thank you for your purchase, ${input.customerName}! / ¡Gracias por tu compra!`,
    "",
    `Order / Orden: #${input.orderId.slice(0, 8).toUpperCase()}`,
    `Total: ${formattedTotal}`,
    "",
    itemLinesText,
    "",
    `Your official PDF license contract(s) are attached to this email.`,
    `Download your MP3/WAV files anytime in your account: ${accountUrl}`,
    `Bonus included: 30 days of RGodBeat Studio access activated automatically.`,
    ...(hasStemsEligible
      ? [
          "",
          `Stems (Unlimited / Exclusive): Request your grouped WAV stems from your account page (${accountUrl}) or reply to this email.`,
        ]
      : []),
    "",
    `Questions / Soporte: ${OFFICIAL_CONTACT_EMAIL}`,
  ].join("\n");

  const buyerHtml = `
    <div style="background:#08080a;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:28px 16px;">
      <div style="max-width:560px;margin:0 auto;background:#111018;border:1px solid rgba(168,85,247,0.35);border-radius:18px;padding:26px;">
        <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#c084fc;font-weight:700;">
          RGODBEAT · OFFICIAL LICENSE RECEIPT
        </div>
        <h1 style="margin:10px 0 6px;font-size:20px;color:#ffffff;">
          Thank you, ${escapeHtml(input.customerName)}! / ¡Gracias por tu compra!
        </h1>
        <p style="margin:0 0 16px;font-size:13px;color:#a1a1aa;">
          Your payment is confirmed and your official PDF license contract is attached. / Tu pago está confirmado y tu contrato PDF oficial va adjunto.
        </p>
        <div style="background:#090910;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:14px;margin-bottom:18px;">
          <div style="font-family:monospace;font-size:11px;color:#a1a1aa;margin-bottom:8px;">
            ORDER #${escapeHtml(input.orderId.slice(0, 8).toUpperCase())} · TOTAL: <strong style="color:#fbbf24;">${escapeHtml(formattedTotal)}</strong>
          </div>
          <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.5;">
            ${itemLinesHtml}
          </ul>
        </div>
        <div style="margin-bottom:16px;">
          <a href="${escapeHtml(accountUrl)}" style="display:inline-block;background:linear-gradient(90deg,#a855f7,#7c3aed);color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:12px 22px;border-radius:999px;">
            Access Downloads &amp; Studio / Ir a Descargas →
          </a>
        </div>
        <p style="margin:0 0 8px;font-size:12px;color:#34d399;">
          ✓ Includes 30 days of RGodBeat Studio access automatically.
        </p>
        ${
          hasStemsEligible
            ? `<p style="margin:0 0 8px;font-size:12px;color:#fde68a;">★ Stems Included: Request your grouped WAV stems from your account dashboard or reply to this email.</p>`
            : ""
        }
        <p style="margin:14px 0 0;font-size:11px;color:#71717a;">
          Official contact / Soporte: <a href="mailto:${OFFICIAL_CONTACT_EMAIL}" style="color:#c084fc;">${OFFICIAL_CONTACT_EMAIL}</a>
        </p>
      </div>
    </div>
  `;

  // 1. Send buyer receipt + PDF attachment
  await postResendEmail({
    to: input.customerEmail,
    subject: buyerSubject,
    text: buyerText,
    html: buyerHtml,
    attachments,
    idempotencyKey: `order-receipt:${input.orderId}`,
  });

  // 2. Send instant admin sale alert to rgodbeat@gmail.com
  const adminUrl = `${origin}/admin/orders`;
  const adminSubject = `${hasExclusive ? "🔥 EXCLUSIVE SALE" : "💰 Nueva Venta"}: ${formattedTotal} — ${input.items[0].beatTitle}`;
  const adminText = [
    `Nueva venta completada en RGodBeat!`,
    `Orden: #${input.orderId.slice(0, 8).toUpperCase()}`,
    `Comprador: ${input.customerName} (${input.customerEmail})`,
    `Total: ${formattedTotal}`,
    "",
    itemLinesText,
    "",
    `Ver en Admin: ${adminUrl}`,
  ].join("\n");

  await postResendEmail({
    to: OFFICIAL_CONTACT_EMAIL,
    subject: adminSubject,
    text: adminText,
    html: `<div style="font-family:sans-serif;padding:16px;"><h2>${escapeHtml(adminSubject)}</h2><p><strong>Comprador:</strong> ${escapeHtml(input.customerName)} (${escapeHtml(input.customerEmail)})</p><ul>${itemLinesHtml}</ul><p><a href="${escapeHtml(adminUrl)}">Ver en Admin Orders →</a></p></div>`,
    idempotencyKey: `order-admin-alert:${input.orderId}`,
  });
}

/**
 * Instant alert to rgodbeat@gmail.com when a buyer submits a new Grouped Stems request.
 */
export async function sendStemRequestAdminAlert(input: {
  ticketId: string;
  purchaseId: string;
  beatTitle: string;
  licenseTier: string;
  customerEmail: string;
  siteOrigin?: string;
}): Promise<void> {
  if (!getResendCredentials()) return;
  const origin = (
    input.siteOrigin ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://www.rgodbeat.com"
  ).replace(/\/+$/, "");
  const adminUrl = `${origin}/admin/stem-requests`;

  await postResendEmail({
    to: OFFICIAL_CONTACT_EMAIL,
    subject: `🎛️ Nueva Solicitud de Stems: ${input.beatTitle} (${input.licenseTier.toUpperCase()})`,
    text: [
      `Un comprador solicitó stems agrupados:`,
      `Beat: ${input.beatTitle}`,
      `Licencia: ${input.licenseTier.toUpperCase()}`,
      `Cliente: ${input.customerEmail}`,
      `Ticket ID: ${input.ticketId}`,
      "",
      `Gestionar en Admin: ${adminUrl}`,
    ].join("\n"),
    html: `<div style="font-family:sans-serif;padding:16px;"><h2>🎛️ Nueva Solicitud de Stems</h2><p><strong>Beat:</strong> ${escapeHtml(input.beatTitle)} (${escapeHtml(input.licenseTier.toUpperCase())})</p><p><strong>Cliente:</strong> ${escapeHtml(input.customerEmail)}</p><p><a href="${escapeHtml(adminUrl)}">Abrir Admin Stem Requests →</a></p></div>`,
    idempotencyKey: `stem-request-alert:${input.ticketId}`,
  });
}
