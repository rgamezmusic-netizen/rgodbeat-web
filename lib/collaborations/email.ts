import 'server-only';

export const COLLAB_REPLY_TO_EMAIL = 'rgodbeat@gmail.com';

export interface CollabEmailSendResult {
  sent: boolean;
  providerMessageId?: string;
  reason?: string;
}

function getResendConfig(): { apiKey: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = (
    process.env.RESEND_COLLAB_FROM_EMAIL?.trim() ||
    process.env.RESEND_FROM_EMAIL?.trim() ||
    ''
  );
  if (!apiKey || !from) return null;
  return { apiKey, from };
}

export function isCollabEmailConfigured(): boolean {
  return getResendConfig() !== null;
}

export async function sendCollabEmail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
  attachments?: Array<{ filename: string; content: string }>;
}): Promise<CollabEmailSendResult> {
  const cfg = getResendConfig();
  if (!cfg) {
    return { sent: false, reason: 'Resend is not configured in this environment.' };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
        ...(input.idempotencyKey ? { 'Idempotency-Key': input.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: cfg.from,
        to: [input.to],
        reply_to: COLLAB_REPLY_TO_EMAIL,
        subject: input.subject,
        text: input.text,
        html: input.html,
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      }),
      cache: 'no-store',
    });

    if (!response.ok) {
      return { sent: false, reason: `Resend HTTP ${response.status}` };
    }

    const result = (await response.json()) as { id?: string };
    return { sent: true, providerMessageId: result.id };
  } catch {
    return { sent: false, reason: 'Resend network error' };
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendCollaboratorInviteEmail(input: {
  to: string;
  workTitle: string;
  rgStageName: string;
  portalUrl: string;
  rgCompSplit: number;
  collabCompSplit: number;
  rgMasterSplit: number;
  collabMasterSplit: number;
  isChangesRequested?: boolean;
  reviewNotes?: string | null;
  idempotencyKey?: string;
}): Promise<CollabEmailSendResult> {
  const safeTitle = escapeHtml(input.workTitle);
  const safeStage = escapeHtml(input.rgStageName || 'RGodBeat');
  const safeUrl = escapeHtml(input.portalUrl);
  const safeNotes = input.reviewNotes ? escapeHtml(input.reviewNotes) : null;

  const subject = input.isChangesRequested
    ? `Action Needed: Update Your Details — ${input.workTitle} | RGodBeat Collaborations`
    : `Collaboration Invite: ${input.workTitle} | RGodBeat Studio`;

  const headline = input.isChangesRequested
    ? 'Updates Requested on Your Collaboration'
    : 'You’ve Been Invited to a RGodBeat Collaboration';

  const text = [
    headline,
    '',
    `Producer: ${input.rgStageName}`,
    `Project / Work: ${input.workTitle}`,
    `Composition / Publishing Split: ${input.rgStageName} ${input.rgCompSplit}% / Collaborator ${input.collabCompSplit}%`,
    `Master Ownership Split: ${input.rgStageName} ${input.rgMasterSplit}% / Collaborator ${input.collabMasterSplit}%`,
    ...(input.reviewNotes ? ['', `Notes from ${input.rgStageName}: ${input.reviewNotes}`] : []),
    '',
    `Open your private collaboration portal: ${input.portalUrl}`,
    '',
    'Note: Submitting your information is for review only and does not constitute a signed contract.',
    `Questions? Reply to this email or write to ${COLLAB_REPLY_TO_EMAIL}.`,
  ].join('\n');

  const html = `
    <div style="background:#08080a;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:28px 18px;">
      <div style="max-width:540px;margin:0 auto;background:#111018;border:1px solid rgba(168,85,247,0.3);border-radius:18px;padding:26px;">
        <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#c084fc;font-weight:700;">
          RGODBEAT · COLLABORATIONS
        </div>
        <h1 style="margin:10px 0 6px;font-size:20px;line-height:1.3;color:#ffffff;">${headline}</h1>
        <p style="margin:0 0 18px;font-size:13px;color:#a1a1aa;">
          ${safeStage} invited you to review project splits and submit your industry details for <strong style="color:#fff;">${safeTitle}</strong>.
        </p>
        <div style="background:#0a0910;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:14px;margin-bottom:18px;font-size:13px;">
          <div style="margin-bottom:6px;"><span style="color:#a1a1aa;">Composition / Publishing:</span> <strong style="color:#fbbf24;">${safeStage} ${input.rgCompSplit}% · You ${input.collabCompSplit}%</strong></div>
          <div><span style="color:#a1a1aa;">Master Ownership:</span> <strong style="color:#c084fc;">${safeStage} ${input.rgMasterSplit}% · You ${input.collabMasterSplit}%</strong></div>
        </div>
        ${
          safeNotes
            ? `<div style="background:rgba(251,191,36,0.08);border:1px solid rgba(251,191,36,0.3);border-radius:12px;padding:12px;margin-bottom:18px;font-size:13px;color:#fde68a;"><strong>Review Note:</strong> ${safeNotes}</div>`
            : ''
        }
        <a href="${safeUrl}" style="display:inline-block;background:linear-gradient(90deg,#a855f7,#7c3aed);color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:12px 22px;border-radius:999px;">
          Open Collaboration Portal →
        </a>
        <p style="margin:18px 0 0;font-size:11px;color:#71717a;line-height:1.5;">
          Submitting your details is for review only and is not a signed agreement.<br/>
          Official contact: <a href="mailto:${COLLAB_REPLY_TO_EMAIL}" style="color:#c084fc;">${COLLAB_REPLY_TO_EMAIL}</a>
        </p>
      </div>
    </div>
  `;

  return sendCollabEmail({
    to: input.to,
    subject,
    text,
    html,
    idempotencyKey: input.idempotencyKey,
  });
}
