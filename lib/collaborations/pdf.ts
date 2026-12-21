import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import {
  PDFDocument,
  PDFName,
  PDFStream,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import type {
  LinkedBeatPreview,
  RgCollaboration,
  RgCollabSealedRecord,
  RgCollabSignature,
} from './types';
import { displayWorkTitle } from './types';

function clean(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ');
}

function wrapPdfValue(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const paragraphs = clean(text).split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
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

/**
 * Generates an on-the-fly Collaboration Agreement PDF matching the exact visual template
 * of RGodBeat's official Beat License contracts (`lib/commerce/contracts.ts`).
 * 0 bytes stored in R2 or Supabase Storage.
 */
export async function generateSignedCollaborationPdf(input: {
  collab: RgCollaboration;
  linkedBeat: LinkedBeatPreview | null;
  adminSig?: RgCollabSignature | null;
  collabSig?: RgCollabSignature | null;
  sealed?: RgCollabSealedRecord | null;
  verifyUrl?: string;
  isDraft?: boolean;
}): Promise<Uint8Array> {
  const {
    collab,
    linkedBeat,
    adminSig = null,
    collabSig = null,
    sealed = null,
    verifyUrl = '',
    isDraft = false,
  } = input;

  const pdfDoc = await PDFDocument.create();
  const title = displayWorkTitle({ ...collab, linked_beat: linkedBeat });
  const refId = sealed ? sealed.verification_id : `DRAFT-v${collab.agreement_version}`;
  const versionStr = `v${sealed?.agreement_version ?? collab.agreement_version}`;
  const execDate = sealed
    ? new Date(sealed.sealed_at_utc).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
    : 'Pending Execution (Draft)';

  pdfDoc.setTitle(`RGODBEAT Official Collaboration Agreement - ${clean(title)}`);
  pdfDoc.setAuthor('RGODBEAT Music Production');
  pdfDoc.setSubject(`Collaboration ID: ${refId}`);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 50;
  const contentWidth = pageWidth - margin * 2;

  // Exact watermark setup from lib/commerce/contracts.ts
  let watermark: PDFImage | null = null;
  try {
    const logoPath = path.join(process.cwd(), 'public', 'images', 'rgodbeat-logo.png');
    if (fs.existsSync(logoPath)) {
      watermark = await pdfDoc.embedPng(fs.readFileSync(/*turbopackIgnore: true*/ logoPath));
      await watermark.embed();
      const logoImage = pdfDoc.context.lookup(watermark.ref, PDFStream);
      logoImage.dict.set(PDFName.of('Decode'), pdfDoc.context.obj([1, 0, 1, 0, 1, 0]));
    }
  } catch {
    watermark = null;
  }

  const drawWatermark = (page: PDFPage, centerY = pageHeight / 2) => {
    if (!watermark) return;
    const watermarkSize = watermark.scaleToFit(contentWidth, 190);
    page.drawImage(watermark, {
      x: (pageWidth - watermarkSize.width) / 2,
      y: centerY - watermarkSize.height / 2,
      width: watermarkSize.width,
      height: watermarkSize.height,
      opacity: 0.08,
    });
  };

  // =========================================================================
  // PAGE 1: Official Executive Certificate & Collaboration Summary
  // (Exact layout of lib/commerce/contracts.ts)
  // =========================================================================
  const page1 = pdfDoc.addPage([pageWidth, pageHeight]);
  page1.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(1, 1, 1) });
  drawWatermark(page1, 200);

  // Header Banner
  page1.drawRectangle({
    x: 0,
    y: pageHeight - 85,
    width: pageWidth,
    height: 85,
    color: rgb(0.06, 0.06, 0.08),
  });

  page1.drawText('RGODBEAT MUSIC PRODUCTION', {
    x: margin,
    y: pageHeight - 42,
    size: 16,
    font: fontBold,
    color: rgb(0.98, 0.98, 1),
  });

  page1.drawText(
    isDraft
      ? 'OFFICIAL COLLABORATION AGREEMENT (DRAFT PREVIEW)'
      : 'OFFICIAL COLLABORATION & SPLIT SHEET AGREEMENT',
    {
      x: margin,
      y: pageHeight - 62,
      size: 10,
      font: fontRegular,
      color: isDraft ? rgb(0.95, 0.72, 0.22) : rgb(0.66, 0.45, 0.98),
    }
  );

  page1.drawText(`VERSION: ${versionStr}`, {
    x: pageWidth - margin - 105,
    y: pageHeight - 52,
    size: 10,
    font: fontMono,
    color: rgb(0.8, 0.8, 0.85),
  });

  // Folio Box
  const folioY = pageHeight - 140;
  page1.drawRectangle({
    x: margin,
    y: folioY,
    width: contentWidth,
    height: 40,
    color: isDraft ? rgb(1, 0.98, 0.92) : rgb(0.96, 0.96, 0.98),
    borderColor: isDraft ? rgb(0.92, 0.75, 0.4) : rgb(0.85, 0.85, 0.9),
    borderWidth: 1,
  });

  page1.drawText('OFFICIAL VERIFICATION IDENTIFIER:', {
    x: margin + 14,
    y: folioY + 24,
    size: 8,
    font: fontBold,
    color: isDraft ? rgb(0.6, 0.4, 0.1) : rgb(0.4, 0.4, 0.45),
  });

  page1.drawText(refId, {
    x: margin + 14,
    y: folioY + 9,
    size: 12,
    font: fontBold,
    color: rgb(0.1, 0.1, 0.15),
  });

  page1.drawText(`STATUS: ${isDraft ? 'DRAFT' : 'SIGNED & SEALED'}`, {
    x: pageWidth - margin - 180,
    y: folioY + 16,
    size: 9,
    font: fontMono,
    color: rgb(0.4, 0.4, 0.45),
  });

  // Collaboration Summary Table
  const rowItems: Array<[string, string]> = [
    [
      'WORK / TRACK TITLE',
      `"${title}"${linkedBeat ? ` (Ref Beat: ${linkedBeat.title}${linkedBeat.bpm ? `, ${linkedBeat.bpm} BPM` : ''})` : ''}`,
    ],
    [
      'PRODUCER (RGODBEAT)',
      `${collab.rg_legal_name} p/k/a ${collab.rg_stage_name} (${collab.rg_contact_email}) | PRO: ${collab.rg_pro || 'None'} | IPI: ${collab.rg_ipi_cae || 'N/A'}`,
    ],
    [
      'COLLABORATOR',
      `${collab.collab_legal_name || '(Pending)'} p/k/a ${collab.collab_stage_name || '(Pending)'} (${collab.collab_email || collab.collab_invited_email || 'Pending'}) | PRO: ${collab.collab_pro || 'None'} | IPI: ${collab.collab_ipi_cae || 'N/A'}`,
    ],
    [
      'COMPOSITION / PUBLISHING',
      `${collab.rg_stage_name}: ${collab.rg_composition_split}%  |  ${collab.collab_stage_name || 'Collaborator'}: ${collab.collab_composition_split}%  (Total: 100%)`,
    ],
    [
      'MASTER OWNERSHIP',
      `${collab.rg_stage_name}: ${collab.rg_master_split}%  |  ${collab.collab_stage_name || 'Collaborator'}: ${collab.collab_master_split}%  (Total: 100%)`,
    ],
    ...(Array.isArray(collab.co_collaborators) && collab.co_collaborators.length > 0
      ? [
          [
            'CO-COLLABORATORS',
            collab.co_collaborators
              .map(
                (co) =>
                  `${co.legal_name}${co.stage_name ? ` (${co.stage_name})` : ''} — Pub ${co.composition_split}% / Master ${co.master_split}%${co.pro ? ` | PRO: ${co.pro}` : ''}${co.ipi_cae ? ` | IPI: ${co.ipi_cae}` : ''}`
              )
              .join(' ; '),
          ] as [string, string],
        ]
      : []),
    [
      'PRE-EXISTING MATERIAL',
      collab.is_preexisting_material
        ? `YES - Instrumental is pre-existing material created by ${collab.rg_stage_name}.`
        : 'NO - Created specifically for this collaboration.',
    ],
    ['STEM DELIVERY', 'Delivered via RG Transfer or email upon execution (no permanent cloud stem archive).'],
    ['DATE OF EXECUTION', execDate],
    ['GOVERNING LAW', 'State of Texas, USA (U.S. ESIGN Act & UETA Compliant)'],
  ];

  const rows = rowItems.map(([label, value]) => {
    const lines = wrapPdfValue(value, fontRegular, 8, contentWidth - 167);
    return { label, lines, height: Math.max(17, lines.length * 10.5 + 6) };
  });
  const tableHeight = 20 + rows.reduce((sum, row) => sum + row.height, 0);
  const tableTop = folioY - 12;
  const tableY = tableTop - tableHeight;

  page1.drawRectangle({
    x: margin,
    y: tableY,
    width: contentWidth,
    height: tableHeight,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.9, 0.9, 0.92),
    borderWidth: 1,
  });

  let currentY = tableTop - 16;
  rows.forEach(({ label, lines, height }) => {
    page1.drawText(label, {
      x: margin + 12,
      y: currentY,
      size: 7.4,
      font: fontBold,
      color: rgb(0.35, 0.35, 0.4),
    });
    lines.forEach((line, index) => {
      page1.drawText(line, {
        x: margin + 155,
        y: currentY - index * 10.5,
        size: 8,
        font: fontRegular,
        color: rgb(0.15, 0.15, 0.2),
      });
    });
    currentY -= height;
  });

  // Electronic Acceptance & Anti-Forgery Certification Box
  const noticeH = 82;
  const noticeY = tableY - noticeH - 14;
  page1.drawRectangle({
    x: margin,
    y: noticeY,
    width: contentWidth,
    height: noticeH,
    color: isDraft ? rgb(1, 0.98, 0.93) : rgb(0.97, 0.97, 1),
    borderColor: isDraft ? rgb(0.9, 0.78, 0.45) : rgb(0.8, 0.75, 0.95),
    borderWidth: 1,
  });

  page1.drawText(
    isDraft
      ? 'DRAFT PREVIEW — NOT YET LEGALLY EXECUTED'
      : 'ELECTRONIC ACCEPTANCE & SHA-256 ANTI-FORGERY CERTIFICATION',
    {
      x: margin + 12,
      y: noticeY + 64,
      size: 8.5,
      font: fontBold,
      color: isDraft ? rgb(0.65, 0.4, 0.05) : rgb(0.35, 0.2, 0.7),
    }
  );

  const noticeLines =
    isDraft || !sealed
      ? [
          'This document is a live draft preview generated on-the-fly for review prior to execution.',
          'Upon dual electronic signature by both parties, this Agreement will be locked as immutable,',
          'stamped with a permanent Verification ID and SHA-256 fingerprint, and emailed to both parties.',
          'The full legal terms and electronic signature blocks follow on Page 2.',
        ]
      : [
          'Both parties have electronically reviewed and executed this exact locked version under U.S. ESIGN / UETA.',
          `SHA-256 Fingerprint: ${sealed.sha256_hash}`,
          `Verify authenticity online: ${clean(verifyUrl)}`,
          'The full legal terms and dual electronic signature audit records follow on Page 2.',
        ];

  let nY = noticeY + 48;
  noticeLines.forEach((nl) => {
    page1.drawText(clean(nl).slice(0, 96), {
      x: margin + 12,
      y: nY,
      size: 7.4,
      font: nl.startsWith('SHA-256') ? fontMono : fontRegular,
      color: rgb(0.2, 0.2, 0.25),
    });
    nY -= 12;
  });

  // Executive Summary of Key Terms (over watermark)
  const highlightsTopY = noticeY - 22;
  if (highlightsTopY > 110) {
    page1.drawText('EXECUTIVE SUMMARY OF KEY TERMS', {
      x: margin,
      y: highlightsTopY,
      size: 9,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.15),
    });

    const highlights = [
      `* Composition / Publishing Split: ${collab.rg_stage_name} ${collab.rg_composition_split}% / ${collab.collab_stage_name || 'Collaborator'} ${collab.collab_composition_split}% (Total 100%).`,
      `* Master Ownership Split: ${collab.rg_stage_name} ${collab.rg_master_split}% / ${collab.collab_stage_name || 'Collaborator'} ${collab.collab_master_split}% (Total 100%).`,
      `* Credits: Customary producer & artist credits (including "Prod. by ${collab.rg_stage_name}") on all releases.`,
      ...(collab.custom_terms?.trim()
        ? [`* Special Notes: ${clean(collab.custom_terms.trim()).replace(/\n+/g, ' ').slice(0, 110)}`]
        : []),
    ];

    let hY = highlightsTopY - 16;
    highlights.forEach((hl) => {
      if (hY > 78) {
        page1.drawText(clean(hl).slice(0, 102), {
          x: margin,
          y: hY,
          size: 7.6,
          font: fontRegular,
          color: rgb(0.25, 0.25, 0.3),
        });
        hY -= 13.5;
      }
    });
  }

  // Page 1 Footer (exact contracts.ts style)
  page1.drawRectangle({
    x: margin,
    y: 35,
    width: contentWidth,
    height: 32,
    color: rgb(0.97, 0.97, 0.98),
    borderColor: rgb(0.9, 0.9, 0.92),
    borderWidth: 1,
  });

  page1.drawText(`ID: ${refId} * Version: ${versionStr} * RGODBEAT Official Document`, {
    x: margin + 12,
    y: 47,
    size: 7.5,
    font: fontMono,
    color: rgb(0.35, 0.35, 0.4),
  });

  page1.drawText('Page 1 of 2 — Terms & Signatures Follow', {
    x: pageWidth - margin - 185,
    y: 47,
    size: 7.5,
    font: fontRegular,
    color: rgb(0.5, 0.5, 0.55),
  });

  // =========================================================================
  // PAGE 2: Standard Legal Clauses & Dual Electronic Signatures
  // (Exact continuation layout of lib/commerce/contracts.ts)
  // =========================================================================
  const page2 = pdfDoc.addPage([pageWidth, pageHeight]);
  page2.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(1, 1, 1) });
  drawWatermark(page2, 130);

  page2.drawText('RGODBEAT OFFICIAL COLLABORATION AGREEMENT', {
    x: margin,
    y: pageHeight - 35,
    size: 8,
    font: fontBold,
    color: rgb(0.4, 0.25, 0.7),
  });

  page2.drawText(`ID: ${refId}   |   Page 2 of 2`, {
    x: pageWidth - margin - 185,
    y: pageHeight - 35,
    size: 8,
    font: fontMono,
    color: rgb(0.4, 0.4, 0.45),
  });

  page2.drawLine({
    start: { x: margin, y: pageHeight - 43 },
    end: { x: pageWidth - margin, y: pageHeight - 43 },
    thickness: 0.5,
    color: rgb(0.85, 0.85, 0.9),
  });

  let y2 = pageHeight - 66;
  const clauses: Array<[string, string]> = [
    [
      '1. OWNERSHIP & COPYRIGHT',
      'Each Party hereby confirms their respective undivided ownership percentage in both the Musical Composition (publishing) and the Master Sound Recording as stated on Page 1. Neither Party may register or claim a share exceeding their stated percentage.',
    ],
    [
      '2. PRE-EXISTING MATERIAL',
      collab.is_preexisting_material
        ? `The Parties expressly acknowledge that the underlying instrumental is pre-existing material authored and owned by ${collab.rg_stage_name}. This Agreement governs only the resulting collaborative Work and transfers no separate ownership in the isolated instrumental.`
        : 'All creative contributions made hereunder are original to this collaborative Work and governed strictly by the ownership percentages stated on Page 1.',
    ],
    [
      '3. PRO REGISTRATION & ROYALTIES',
      'Each Party (or their designated publisher/administrator) is solely responsible for registering their respective share with their Performing Rights Organization (BMI, ASCAP, SESAC, etc.) and collecting their respective income directly.',
    ],
    [
      '4. CREDITS & METADATA',
      `All commercial releases, streaming uploads (Spotify, Apple Music, YouTube, etc.), and promotional materials incorporating the Work shall accord customary producer and artist credit (including "Prod. by ${collab.rg_stage_name}") in all metadata fields.`,
    ],
    [
      '5. ORIGINALITY & CLEARANCES',
      'Each Party represents and warrants that their contribution is wholly original, does not infringe any third-party copyright, and contains no uncleared third-party samples unless separately cleared in writing.',
    ],
    [
      '6. ELECTRONIC EXECUTION & INTEGRITY (ESIGN / UETA)',
      'This Agreement is executed electronically under the U.S. ESIGN Act (15 U.S.C. Sec. 7001) and UETA. Upon dual execution, this document is cryptographically sealed with a SHA-256 hash; any subsequent alteration invalidates the digital seal.',
    ],
  ];

  for (const [heading, body] of clauses) {
    page2.drawText(heading, {
      x: margin,
      y: y2,
      size: 8.5,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.15),
    });
    y2 -= 12;
    for (const ln of wrapPdfValue(body, fontRegular, 8, contentWidth)) {
      page2.drawText(ln, {
        x: margin,
        y: y2,
        size: 8,
        font: fontRegular,
        color: rgb(0.2, 0.2, 0.25),
      });
      y2 -= 11;
    }
    y2 -= 8;
  }

  if (collab.custom_terms?.trim()) {
    page2.drawText('7. CUSTOM TERMS & SPECIAL PROVISIONS', {
      x: margin,
      y: y2,
      size: 8.5,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.15),
    });
    y2 -= 12;
    for (const ln of wrapPdfValue(collab.custom_terms.trim(), fontRegular, 8, contentWidth).slice(0, 6)) {
      page2.drawText(ln, {
        x: margin,
        y: y2,
        size: 8,
        font: fontRegular,
        color: rgb(0.2, 0.2, 0.25),
      });
      y2 -= 11;
    }
    y2 -= 8;
  }

  // Dual Signature Blocks
  y2 -= 6;
  page2.drawText('EXECUTION & ELECTRONIC SIGNATURES', {
    x: margin,
    y: y2,
    size: 9,
    font: fontBold,
    color: rgb(0.1, 0.1, 0.15),
  });
  y2 -= 14;

  const boxW = (contentWidth - 16) / 2;
  const sigH = 114;

  const drawSigCard = async (
    sig: RgCollabSignature | null,
    label: string,
    x: number,
    topY: number
  ) => {
    page2.drawRectangle({
      x,
      y: topY - sigH,
      width: boxW,
      height: sigH,
      color: rgb(1, 1, 1),
      borderColor: rgb(0.85, 0.85, 0.9),
      borderWidth: 1,
    });
    page2.drawText(label, {
      x: x + 10,
      y: topY - 14,
      size: 7.5,
      font: fontBold,
      color: rgb(0.4, 0.25, 0.7),
    });

    if (!sig) {
      page2.drawText('Pending Electronic Signature', {
        x: x + 12,
        y: topY - 44,
        size: 9.5,
        font: fontItalic,
        color: rgb(0.5, 0.5, 0.55),
      });
      page2.drawLine({
        start: { x: x + 10, y: topY - 58 },
        end: { x: x + boxW - 10, y: topY - 58 },
        thickness: 0.6,
        color: rgb(0.85, 0.85, 0.9),
      });
      page2.drawText('UTC timestamp & IP recorded on signing', {
        x: x + 10,
        y: topY - 74,
        size: 7.2,
        font: fontMono,
        color: rgb(0.5, 0.5, 0.55),
      });
      return;
    }

    let drewImg = false;
    if (sig.signature_mode === 'drawn' && sig.signature_data.startsWith('data:image/png;base64,')) {
      try {
        const b64 = sig.signature_data.replace(/^data:image\/png;base64,/, '');
        const img = await pdfDoc.embedPng(Buffer.from(b64, 'base64'));
        const scale = Math.min((boxW - 24) / img.width, 34 / img.height, 1);
        page2.drawImage(img, {
          x: x + 12,
          y: topY - 54 + (34 - img.height * scale) / 2,
          width: img.width * scale,
          height: img.height * scale,
        });
        drewImg = true;
      } catch {
        drewImg = false;
      }
    }
    if (!drewImg) {
      page2.drawText(clean(sig.signature_data || sig.signer_legal_name).slice(0, 30), {
        x: x + 12,
        y: topY - 42,
        size: 13.5,
        font: fontItalic,
        color: rgb(0.1, 0.1, 0.15),
      });
    }

    page2.drawLine({
      start: { x: x + 10, y: topY - 58 },
      end: { x: x + boxW - 10, y: topY - 58 },
      thickness: 0.6,
      color: rgb(0.85, 0.85, 0.9),
    });

    const lines = [
      `Legal Name: ${sig.signer_legal_name}`,
      `Email: ${sig.signer_email}`,
      `UTC: ${new Date(sig.signed_at_utc).toISOString()}`,
      `IP: ${sig.ip_address} | Mode: ${sig.signature_mode}`,
    ];
    let ly = topY - 70;
    for (const ln of lines) {
      page2.drawText(clean(ln).slice(0, 44), {
        x: x + 10,
        y: ly,
        size: 7.1,
        font: fontMono,
        color: rgb(0.35, 0.35, 0.4),
      });
      ly -= 10;
    }
  };

  await drawSigCard(adminSig, 'PRODUCER (RGODBEAT)', margin, y2);
  await drawSigCard(collabSig, 'COLLABORATOR', margin + boxW + 16, y2);

  // Page 2 Footer (exact contracts.ts footer)
  page2.drawLine({
    start: { x: margin, y: 40 },
    end: { x: pageWidth - margin, y: 40 },
    thickness: 0.5,
    color: rgb(0.85, 0.85, 0.9),
  });

  page2.drawText('Producer: RGodBeat • Austin, TX • Contact: rgodbeat@gmail.com', {
    x: margin,
    y: 26,
    size: 7.5,
    font: fontRegular,
    color: rgb(0.5, 0.5, 0.55),
  });

  page2.drawText(`ID: ${refId}`, {
    x: pageWidth - margin - 140,
    y: 26,
    size: 7.5,
    font: fontMono,
    color: rgb(0.5, 0.5, 0.55),
  });

  return pdfDoc.save();
}
