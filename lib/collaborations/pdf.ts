import 'server-only';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type {
  LinkedBeatPreview,
  RgCollaboration,
  RgCollabSealedRecord,
  RgCollabSignature,
} from './types';
import { displayWorkTitle } from './types';

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ');
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const paragraphs = sanitizeWinAnsi(text).split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

export async function generateSignedCollaborationPdf(input: {
  collab: RgCollaboration;
  linkedBeat: LinkedBeatPreview | null;
  adminSig: RgCollabSignature;
  collabSig: RgCollabSignature;
  sealed: RgCollabSealedRecord;
  verifyUrl: string;
}): Promise<Uint8Array> {
  const { collab, linkedBeat, adminSig, collabSig, sealed, verifyUrl } = input;
  const pdfDoc = await PDFDocument.create();
  const title = displayWorkTitle({ ...collab, linked_beat: linkedBeat });

  pdfDoc.setTitle(`RGodBeat Collaboration Agreement - ${sanitizeWinAnsi(title)}`);
  pdfDoc.setAuthor('RGodBeat Studio');
  pdfDoc.setSubject(`Verification ID: ${sealed.verification_id}`);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const pageWidth = 612; // US Letter
  const pageHeight = 792;
  const margin = 44;
  const contentWidth = pageWidth - margin * 2;

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin + 36) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  // Header Bar
  page.drawRectangle({
    x: margin,
    y: y - 54,
    width: contentWidth,
    height: 54,
    color: rgb(0.07, 0.06, 0.11),
    borderColor: rgb(0.55, 0.3, 0.85),
    borderWidth: 1,
  });

  page.drawText('RGODBEAT STUDIO', {
    x: margin + 14,
    y: y - 22,
    size: 13,
    font: fontBold,
    color: rgb(0.82, 0.65, 1),
  });
  page.drawText('COLLABORATION & SPLIT AGREEMENT', {
    x: margin + 14,
    y: y - 38,
    size: 9,
    font: fontBold,
    color: rgb(0.95, 0.95, 0.97),
  });

  const rightHeader1 = `VERIFICATION ID: ${sealed.verification_id}`;
  const rightHeader2 = `VERSION v${sealed.agreement_version}  |  SEALED: ${new Date(sealed.sealed_at_utc).toISOString()}`;
  page.drawText(rightHeader1, {
    x: pageWidth - margin - 14 - fontMono.widthOfTextAtSize(rightHeader1, 8.5),
    y: y - 22,
    size: 8.5,
    font: fontMono,
    color: rgb(0.98, 0.78, 0.22),
  });
  page.drawText(rightHeader2, {
    x: pageWidth - margin - 14 - fontMono.widthOfTextAtSize(rightHeader2, 7.5),
    y: y - 38,
    size: 7.5,
    font: fontMono,
    color: rgb(0.75, 0.75, 0.8),
  });

  y -= 72;

  // Section Helper
  const drawSectionHeading = (label: string) => {
    ensureSpace(28);
    page.drawText(label.toUpperCase(), {
      x: margin,
      y,
      size: 9.5,
      font: fontBold,
      color: rgb(0.45, 0.22, 0.75),
    });
    y -= 6;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.75,
      color: rgb(0.84, 0.84, 0.88),
    });
    y -= 14;
  };

  // 1. WORK & MATERIAL DETAILS
  drawSectionHeading('1. Work & Material Identification');
  const workLines = [
    `Work Title: ${title}`,
    ...(linkedBeat ? [`Reference RG Beat: ${linkedBeat.title}${linkedBeat.bpm ? ` (${linkedBeat.bpm} BPM)` : ''}`] : []),
    `Pre-Existing Instrumental Material: ${
      collab.is_preexisting_material
        ? `YES - Instrumental is explicitly documented as pre-existing material created by ${collab.rg_stage_name}.`
        : 'NO - Created specifically for this collaboration.'
    }`,
    'Stem Delivery: Stems are delivered manually via email upon full execution (not stored on platform).',
  ];
  for (const line of workLines) {
    for (const wrapped of wrapText(line, fontRegular, 9.5, contentWidth)) {
      ensureSpace(14);
      page.drawText(wrapped, { x: margin, y, size: 9.5, font: fontRegular, color: rgb(0.12, 0.12, 0.15) });
      y -= 13;
    }
  }
  y -= 8;

  // 2. EXPLICIT SPLITS (Composition & Master strictly separate)
  drawSectionHeading('2. Agreed Ownership Splits (Explicit & Separate)');
  ensureSpace(58);
  const boxW = (contentWidth - 12) / 2;

  page.drawRectangle({
    x: margin,
    y: y - 48,
    width: boxW,
    height: 48,
    color: rgb(0.97, 0.96, 0.99),
    borderColor: rgb(0.82, 0.78, 0.92),
    borderWidth: 0.8,
  });
  page.drawText('COMPOSITION / PUBLISHING SPLIT', {
    x: margin + 10,
    y: y - 16,
    size: 8,
    font: fontBold,
    color: rgb(0.45, 0.22, 0.75),
  });
  page.drawText(
    sanitizeWinAnsi(`${collab.rg_stage_name}: ${collab.rg_composition_split}%   |   ${collab.collab_stage_name || 'Collaborator'}: ${collab.collab_composition_split}%`),
    {
      x: margin + 10,
      y: y - 34,
      size: 10,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.14),
    }
  );

  page.drawRectangle({
    x: margin + boxW + 12,
    y: y - 48,
    width: boxW,
    height: 48,
    color: rgb(0.97, 0.96, 0.99),
    borderColor: rgb(0.82, 0.78, 0.92),
    borderWidth: 0.8,
  });
  page.drawText('MASTER OWNERSHIP SPLIT', {
    x: margin + boxW + 22,
    y: y - 16,
    size: 8,
    font: fontBold,
    color: rgb(0.45, 0.22, 0.75),
  });
  page.drawText(
    sanitizeWinAnsi(`${collab.rg_stage_name}: ${collab.rg_master_split}%   |   ${collab.collab_stage_name || 'Collaborator'}: ${collab.collab_master_split}%`),
    {
      x: margin + boxW + 22,
      y: y - 34,
      size: 10,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.14),
    }
  );
  y -= 62;

  // 3. PARTIES LEGAL DETAILS
  drawSectionHeading('3. Parties Legal & Publishing Details');
  const partyBlocks = [
    {
      heading: 'PRODUCER (RGODBEAT)',
      lines: [
        `Legal Name: ${collab.rg_legal_name}`,
        `Stage Name: ${collab.rg_stage_name}`,
        `Email: ${collab.rg_contact_email}`,
        `PRO: ${collab.rg_pro || 'None'}  |  IPI/CAE: ${collab.rg_ipi_cae || 'N/A'}`,
        `Publisher / Editorial: ${collab.rg_publisher || 'Self-Published / N/A'}`,
      ],
    },
    {
      heading: 'COLLABORATOR',
      lines: [
        `Legal Name: ${collab.collab_legal_name || ''}`,
        `Stage Name: ${collab.collab_stage_name || ''}`,
        `Email: ${collab.collab_email || ''}${collab.collab_phone ? `  |  Phone: ${collab.collab_phone}` : ''}`,
        `PRO: ${collab.collab_pro || 'None'}  |  IPI/CAE: ${collab.collab_ipi_cae || 'N/A'}`,
        `Publisher / Editorial: ${collab.collab_publisher || 'Self-Published / N/A'}`,
      ],
    },
  ];

  ensureSpace(88);
  for (let idx = 0; idx < partyBlocks.length; idx++) {
    const px = idx === 0 ? margin : margin + boxW + 12;
    page.drawRectangle({
      x: px,
      y: y - 82,
      width: boxW,
      height: 82,
      color: rgb(0.985, 0.985, 0.99),
      borderColor: rgb(0.86, 0.86, 0.9),
      borderWidth: 0.75,
    });
    page.drawText(partyBlocks[idx].heading, {
      x: px + 10,
      y: y - 14,
      size: 8,
      font: fontBold,
      color: rgb(0.35, 0.35, 0.42),
    });
    let py = y - 27;
    for (const pl of partyBlocks[idx].lines) {
      page.drawText(sanitizeWinAnsi(pl).slice(0, 52), {
        x: px + 10,
        y: py,
        size: 8.2,
        font: fontRegular,
        color: rgb(0.12, 0.12, 0.15),
      });
      py -= 12;
    }
  }
  y -= 96;

  // 4. CUSTOM TERMS & NOTES
  if (collab.custom_terms?.trim()) {
    drawSectionHeading('4. Custom Terms, Credits & Distribution Notes');
    for (const line of wrapText(collab.custom_terms, fontRegular, 9, contentWidth)) {
      ensureSpace(13);
      page.drawText(line, { x: margin, y, size: 9, font: fontRegular, color: rgb(0.15, 0.15, 0.18) });
      y -= 12.5;
    }
    y -= 8;
  }

  // 5. DUAL ELECTRONIC SIGNATURES & AUDIT EVIDENCE
  drawSectionHeading(collab.custom_terms?.trim() ? '5. Electronic Signatures & Audit Evidence' : '4. Electronic Signatures & Audit Evidence');
  ensureSpace(138);

  const drawSignatureCard = async (
    sig: RgCollabSignature,
    roleTitle: string,
    x: number,
    topY: number
  ) => {
    page.drawRectangle({
      x,
      y: topY - 122,
      width: boxW,
      height: 122,
      color: rgb(0.99, 0.99, 1),
      borderColor: rgb(0.75, 0.72, 0.85),
      borderWidth: 0.8,
    });
    page.drawText(roleTitle, {
      x: x + 10,
      y: topY - 14,
      size: 8,
      font: fontBold,
      color: rgb(0.45, 0.22, 0.75),
    });

    // Render signature visual (PNG canvas or typed cursive-style)
    let renderedImage = false;
    if (sig.signature_mode === 'drawn' && sig.signature_data.startsWith('data:image/png;base64,')) {
      try {
        const b64 = sig.signature_data.replace(/^data:image\/png;base64,/, '');
        const img = await pdfDoc.embedPng(Buffer.from(b64, 'base64'));
        const maxW = boxW - 24;
        const maxH = 38;
        const scale = Math.min(maxW / img.width, maxH / img.height, 1);
        const w = img.width * scale;
        const h = img.height * scale;
        page.drawImage(img, {
          x: x + 12,
          y: topY - 58 + (maxH - h) / 2,
          width: w,
          height: h,
        });
        renderedImage = true;
      } catch {
        renderedImage = false;
      }
    }
    if (!renderedImage) {
      const typed = sanitizeWinAnsi(sig.signature_data || sig.signer_legal_name).slice(0, 34);
      page.drawText(typed, {
        x: x + 12,
        y: topY - 44,
        size: 15,
        font: fontItalic,
        color: rgb(0.08, 0.08, 0.14),
      });
    }

    page.drawLine({
      start: { x: x + 10, y: topY - 62 },
      end: { x: x + boxW - 10, y: topY - 62 },
      thickness: 0.6,
      color: rgb(0.78, 0.78, 0.84),
    });

    const auditLines = [
      `Signer: ${sig.signer_legal_name}`,
      `Email: ${sig.signer_email}`,
      `UTC: ${new Date(sig.signed_at_utc).toISOString()}`,
      `IP: ${sig.ip_address}  |  Mode: ${sig.signature_mode}`,
    ];
    let ay = topY - 74;
    for (const al of auditLines) {
      page.drawText(sanitizeWinAnsi(al).slice(0, 50), {
        x: x + 10,
        y: ay,
        size: 7.4,
        font: fontMono,
        color: rgb(0.3, 0.3, 0.36),
      });
      ay -= 11;
    }
  };

  await drawSignatureCard(adminSig, 'PRODUCER SIGNATURE (RGODBEAT)', margin, y);
  await drawSignatureCard(collabSig, 'COLLABORATOR SIGNATURE', margin + boxW + 12, y);
  y -= 136;

  // 6. CRYPTOGRAPHIC ANTI-FORGERY SEAL
  ensureSpace(78);
  page.drawRectangle({
    x: margin,
    y: y - 66,
    width: contentWidth,
    height: 66,
    color: rgb(0.07, 0.06, 0.11),
    borderColor: rgb(0.2, 0.72, 0.52),
    borderWidth: 1,
  });
  page.drawText('CRYPTOGRAPHIC ANTI-FORGERY SEAL (SHA-256)', {
    x: margin + 12,
    y: y - 16,
    size: 8,
    font: fontBold,
    color: rgb(0.28, 0.88, 0.65),
  });
  page.drawText(`Verification ID: ${sealed.verification_id}   |   Agreement Version: v${sealed.agreement_version}`, {
    x: margin + 12,
    y: y - 30,
    size: 8,
    font: fontMono,
    color: rgb(0.95, 0.95, 0.98),
  });
  page.drawText(`SHA-256: ${sealed.sha256_hash}`, {
    x: margin + 12,
    y: y - 43,
    size: 7.5,
    font: fontMono,
    color: rgb(0.98, 0.78, 0.22),
  });
  page.drawText(`Verify authenticity: ${sanitizeWinAnsi(verifyUrl)}`, {
    x: margin + 12,
    y: y - 56,
    size: 7.4,
    font: fontMono,
    color: rgb(0.72, 0.72, 0.8),
  });

  return pdfDoc.save();
}
