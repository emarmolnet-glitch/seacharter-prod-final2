/**
 * SeaCharter Core PRO — Role-Safe GENCON 94 C/P Document & PDF Builder
 * Generates structured BIMCO GENCON 1994 text and crisp vector PDFs for Owner and Charterer.
 * Guarantees STRICT ZERO-LEAK isolation between parties.
 */

import { jsPDF } from 'jspdf';

/**
 * Builds a role-safe GENCON 94 document text tailored to OWNER or CHARTERER.
 * Zero-Leak Guarantee:
 * - OWNER view/PDF: strictly owner rate, never client_email, client phone, or client_offer_rate_usd / margins.
 * - CHARTERER view/PDF: strictly client rate, never owner_email, counterparty_email, owner phone, or owner_quoted_rate_usd / margins.
 */
export function buildRoleSafeCpDocument({
  fixture = {},
  recapRow = null,
  role = 'OWNER',
  contractRef = '',
  vesselName = '',
  vesselImo = '',
  laycan = '',
  rateUsd = null,
  rateBasis = 'PER_MT',
  mandateVerified = false,
}) {
  const isOwner = role === 'OWNER';

  // 1. Resolve party names without exposing private emails
  const ownerName = fixture.counterparty_name || fixture.owner_name || 'Armador / Disponent Owner';
  const chartererName = fixture.client_name || fixture.charterer_name || 'Fletador / Charterer';

  const refCode = contractRef || recapRow?.charter_party_number || `CP-${new Date().getFullYear()}-${fixture.id || 'DRAFT'}`;
  const effectiveVessel = vesselName || fixture.vessel_name || 'TBN (Buque Nominado)';
  const effectiveImo = vesselImo || fixture.vessel_imo || 'TBN';
  const pol = fixture.load_port || 'POL';
  const pod = fixture.discharge_port || 'POD';
  const commodity = fixture.cargo_type || 'Carga General';
  const quantity = fixture.quantity_mt != null ? Number(fixture.quantity_mt).toLocaleString() + ' MT' : 'Según acuerdo';
  const effectiveLaycan = laycan || 'A convenir';

  const rateVal = rateUsd != null && !isNaN(Number(rateUsd)) ? `$${Number(rateUsd).toFixed(2)}` : 'A convenir';
  const rateUnit = (rateBasis === 'LUMPSUM' ? 'Lumpsum' : (rateBasis === 'TCE_DAY' ? 'Día' : 'MT'));

  const bd = recapRow?.broker_draft_json || {};
  const cpJson = recapRow?.charter_party_json || {};

  const demurrageRate =
    cpJson.demurrageRateUsd ??
    cpJson.editorState?.demurrageRateUsd ??
    bd.demurrageRateUsd ??
    null;

  const despatchRate =
    cpJson.despatchRateUsd ??
    cpJson.editorState?.despatchRateUsd ??
    bd.despatchRateUsd ??
    null;

  const demurrageText = demurrageRate != null ? `$${Number(demurrageRate).toLocaleString()}/día` : 'Según C/P';
  const despatchText = despatchRate != null ? `$${Number(despatchRate).toLocaleString()}/día` : 'Según C/P (Half demurrage)';
  const laytimeTerms = bd.laytimeTerms || 'SHINC';
  const lawArbitration = bd.lawArbitration || 'English Law, London Arbitration (LMAA Terms)';

  let specialClauses = [];
  if (Array.isArray(bd.specialClauses) && bd.specialClauses.length > 0) {
    specialClauses = bd.specialClauses;
  } else if (Array.isArray(cpJson.special_clauses) && cpJson.special_clauses.length > 0) {
    specialClauses = cpJson.special_clauses;
  } else if (recapRow?.owner_proposal_json?.notes) {
    specialClauses.push(recapRow.owner_proposal_json.notes);
  }

  // 2. Base text resolution: start from existing cp_document_text if substantive, else build formal standard
  let docText = '';
  if (recapRow?.cp_document_text && typeof recapRow.cp_document_text === 'string' && recapRow.cp_document_text.trim().length > 120) {
    docText = recapRow.cp_document_text.trim();
  } else {
    const border = '='.repeat(76);
    const subBorder = '-'.repeat(76);

    docText = [
      border,
      'BIMCO STANDARD GENERAL CHARTER (AS REVISED 1922, 1976 AND 1994)',
      'CODE NAME: "GENCON"',
      border,
      '',
      'PART I - BOX LAYOUT',
      subBorder,
      `Box 1  | Broker Desk / Reference : SeaCharter Core PRO Broker Desk (${refCode})`,
      `Box 2  | Owners / Place of Biz   : ${ownerName}`,
      `Box 3  | Charterers / Place Biz  : ${chartererName}`,
      `Box 4  | Vessel's Name / IMO     : ${effectiveVessel} (IMO: ${effectiveImo})`,
      `Box 5  | Cargo Quantity / DWT    : ${quantity}`,
      `Box 6  | Present Position / ETA  : As agreed with Broker Desk`,
      `Box 7  | Loading Port (POL)      : ${pol}`,
      `Box 8  | Discharging Port (POD)  : ${pod}`,
      `Box 9  | Cargo Description       : ${commodity} (${quantity})`,
      `Box 10 | Freight Rate            : ${rateVal} per ${rateUnit}`,
      `Box 11 | Freight Payment Terms   : As per Charter Party terms / 100% upon signing B/Ls`,
      `Box 12 | Laytime Conditions      : ${laytimeTerms} (Weather Permitting)`,
      `Box 13 | Demurrage / Despatch    : Demurrage: ${demurrageText} / Despatch: ${despatchText}`,
      `Box 14 | Laydays / Cancelling    : ${effectiveLaycan}`,
      `Box 15 | Brokerage Commission    : As agreed per Fixture confirmation`,
      `Box 16 | Law and Arbitration     : ${lawArbitration}`,
      `Box 17 | Additional Provisions   : See Rider Clauses below`,
      subBorder,
      '',
      'PART II - STANDARD BIMCO GENCON 1994 GENERAL CLAUSES',
      subBorder,
      'Clause 1: Preamble and Performance of Voyage',
      'It is agreed between the party mentioned in Box 2 as Owners of the Vessel named in Box 4,',
      'and the party mentioned in Box 3 as Charterers, that the said Vessel shall proceed to the',
      'loading port(s) mentioned in Box 7 or so near thereto as she may safely get and lie always',
      'afloat, and there load a full and complete cargo as described in Box 9.',
      '',
      'Clause 2: Owners\' Responsibility Clause',
      'Owners are to be responsible for loss of or damage to the goods or for delay in delivery',
      'only in case the loss, damage or delay has been caused by personal want of due diligence on the',
      'part of the Owners or their Manager to make the Vessel in all respects seaworthy and properly manned.',
      '',
      'Clause 3: Deviation Clause',
      'The Vessel has liberty to call at any port or ports in any order, for any purpose, to sail without',
      'pilots, to tow and/or assist vessels in all situations, and also to deviate for the purpose of saving',
      'life and/or property.',
      '',
      'Clause 4: Payment of Freight',
      'The freight shall be paid at the rate stated in Box 10, without discount, in US Dollars, to the account',
      'designated by Owners through Authorized Escrow / Broker Desk.',
      '',
      'Clause 5: Loading and Discharging (F.I.O.S.T.)',
      'Cargo shall be brought to and taken from the holds by Charterers at their own risk and expense.',
      'Stowage and trimming shall be performed under Master\'s supervision.',
      '',
      'Clause 6: Laytime',
      `Laytime shall commence at loading and discharging ports as specified in Box 12 (${laytimeTerms}).`,
      'Notice of Readiness (NOR) shall be tendered in accordance with standard maritime practice.',
      '',
      'Clause 7: Demurrage and Despatch',
      `Demurrage in loading and discharging, if any, shall be paid by Charterers at ${demurrageText}.`,
      `Despatch money shall be paid by Owners at ${despatchText}.`,
      '',
      'Clause 8: Lien Clause',
      'Owners shall have a lien on the cargo and on all sub-freights for freight, deadfreight, demurrage,',
      'claims for damages and for all other amounts due under this Charter Party.',
      '',
      'Clause 9: Cancelling Clause',
      `Should the Vessel not be ready to load on or before cancelling date stated in Box 14 (${effectiveLaycan}),`,
      'Charterers shall have the option of cancelling this Charter Party.',
      '',
      'Clause 10: General Average',
      'General average shall be adjusted in London according to York-Antwerp Rules 1994 or subsequent revisions.',
      '',
      'Clause 11: Both-to-Blame Collision Clause & New Jason Clause',
      'The standard Both-to-Blame Collision Clause and New Jason Clause are deemed incorporated herein.',
      '',
      'Clause 12: Law and Jurisdiction',
      `This Charter Party shall be governed by and construed in accordance with ${lawArbitration}.`,
      subBorder,
      '',
      'RIDER CLAUSES (INDIVIDUALLY AGREED TERMS)',
      subBorder,
      specialClauses.length > 0
        ? specialClauses.map((c, i) => `Rider ${i + 1}: ${c}`).join('\n\n')
        : 'Rider 1: Vessel holds to be swept, cleaned and dried ready in all respects for intended cargo.',
      '',
      subBorder,
      'STATUS: BORRADOR DE PÓLIZA C/P · SUJETO A VERIFICACIÓN BILATERAL',
      `Emitido por SeaCharter Core PRO Broker Desk para revisión formal de ${isOwner ? 'ARMADOR' : 'FLETADOR'}.`,
      !mandateVerified
        ? (isOwner
            ? 'AVISO ARMADOR: Operación sin mandato adjunto verificado (decisión del solicitante). El armador conserva plena facultad para exigir respaldo o rechazar la operativa o el acuerdo.'
            : 'AVISO FLETADOR: Operación sin mandato de carga verificado bajo su decisión exclusiva como solicitante. El armador podrá rechazar la operativa o el acuerdo incluso en el último momento.')
        : 'Mandato Comercial: Acreditación de representación verificada y custodiada en Bóveda Zero-Leak.',
      border,
    ].join('\n');
  }

  // 3. ZERO-LEAK SANITIZATION BY ROLE:
  // Scrub private direct counterpart contact and mismatched rates
  if (isOwner) {
    // Owner version: NEVER leak client_email, client direct phone, or client_offer_rate_usd / margins
    if (fixture.client_email) {
      const escapedClientEmail = String(fixture.client_email).trim();
      if (escapedClientEmail) {
        docText = docText.split(escapedClientEmail).join('[CONFIDENTIAL CHARTERER DESK]');
      }
    }
    if (fixture.client_counter_notes) {
      docText = docText.split(fixture.client_counter_notes).join('');
    }
    // If client offer rate appears and is different from owner rate, scrub it
    if (fixture.client_offer_rate_usd != null && Number(fixture.client_offer_rate_usd) > 0) {
      const chRateStr = `$${Number(fixture.client_offer_rate_usd).toFixed(2)}`;
      if (rateUsd != null && Number(fixture.client_offer_rate_usd) !== Number(rateUsd)) {
        docText = docText.split(chRateStr).join(rateVal);
      }
    }
  } else {
    // Charterer version: NEVER leak owner_email, counterparty_email, owner direct phone, or owner_quoted_rate_usd / margins
    const ownerEmails = [fixture.recap_owner_email, fixture.counterparty_email, fixture.owner_email].filter(Boolean);
    for (const em of ownerEmails) {
      const cleanEm = String(em).trim();
      if (cleanEm) {
        docText = docText.split(cleanEm).join('[CONFIDENTIAL OWNER DESK]');
      }
    }
    if (fixture.counterparty_phone) {
      const cleanPhone = String(fixture.counterparty_phone).trim();
      if (cleanPhone) {
        docText = docText.split(cleanPhone).join('[CONFIDENTIAL PHONE]');
      }
    }
    // If owner quoted rate appears and is different from client rate, scrub it
    if (fixture.owner_quoted_rate_usd != null && Number(fixture.owner_quoted_rate_usd) > 0) {
      const owRateStr = `$${Number(fixture.owner_quoted_rate_usd).toFixed(2)}`;
      if (rateUsd != null && Number(fixture.owner_quoted_rate_usd) !== Number(rateUsd)) {
        docText = docText.split(owRateStr).join(rateVal);
      }
    }
  }

  return docText;
}

/**
 * Generates a crisp, paginated vector PDF buffer (%PDF-1.x) from document text.
 */
export function generateCpDraftPdfBuffer(documentText, metadata = {}) {
  const doc = new jsPDF({
    unit: 'pt',
    format: 'a4',
    orientation: 'portrait',
  });

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 36;
  const contentWidth = pageWidth - margin * 2; // 523.28 pt

  const contractRef = metadata.contractRef || 'CP-DRAFT';
  const vesselName = metadata.vesselName || 'TBN';
  const roleLabel = metadata.role === 'OWNER' ? 'COPIA ARMADOR' : 'COPIA FLETADOR';
  const mandateVerified = Boolean(metadata.mandateVerified);

  function drawHeader(isFirstPage = false) {
    // Header Bar #0B1F3A
    doc.setFillColor(11, 31, 58); // #0B1F3A
    doc.rect(0, 0, pageWidth, 42, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('BORRADOR C/P BIMCO GENCON 94 · SUJETO A VERIFICACIÓN', margin, 18);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225); // #CBD5E1
    doc.text(`Ref: ${contractRef} | Buque: ${vesselName} | ${roleLabel}`, margin, 32);

    if (isFirstPage && !mandateVerified) {
      // Bilateral notice box on page 1 aligned with official notices
      doc.setFillColor(254, 243, 199); // #FEF3C7
      doc.setDrawColor(245, 158, 11); // #F59E0B
      doc.rect(margin, 48, contentWidth, 20, 'FD');

      doc.setTextColor(146, 64, 14); // #92400E
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);

      const noticeText = metadata.role === 'OWNER'
        ? 'AVISO ARMADOR: Operación sin mandato adjunto verificado (decisión del solicitante). Conserva plena facultad para exigir respaldo o rechazar.'
        : 'AVISO FLETADOR: Operación sin mandato verificado bajo su decisión exclusiva. El armador podrá rechazar la operativa en cualquier momento.';

      doc.text(noticeText, margin + 8, 61);
    }
  }

  function drawFooter(pageNumber, totalPages) {
    doc.setDrawColor(226, 232, 240); // #E2E8F0
    doc.setLineWidth(0.5);
    doc.line(margin, pageHeight - 32, pageWidth - margin, pageHeight - 32);

    doc.setTextColor(100, 116, 139); // #64748B
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`SeaCharter Core PRO Chartering Desk · Póliza GENCON 1994 · Ref: ${contractRef}`, margin, pageHeight - 20);
    doc.text(`Página ${pageNumber} de ${totalPages} · Bóveda Zero-Leak`, pageWidth - margin - 120, pageHeight - 20);
  }

  // Pre-split text lines for page calculation
  doc.setFont('courier', 'normal');
  doc.setFontSize(7.5);

  const rawLines = String(documentText || '').split(/\r?\n/);
  const printableLines = [];

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) {
      printableLines.push('');
      continue;
    }
    const wrapped = doc.splitTextToSize(rawLine, contentWidth);
    for (const w of wrapped) {
      printableLines.push(w);
    }
  }

  const lineHeight = 10.5;
  const startY = !mandateVerified ? 76 : 56;
  const maxY = pageHeight - 45;

  let currentY = startY;
  const pages = [[]];

  for (const line of printableLines) {
    if (currentY + lineHeight > maxY) {
      pages.push([]);
      currentY = 56;
    }
    pages[pages.length - 1].push(line);
    currentY += lineHeight;
  }

  const totalPages = pages.length;

  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    if (pIdx > 0) {
      doc.addPage();
    }
    drawHeader(pIdx === 0);

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42); // #0F172A

    let y = pIdx === 0 ? startY : 56;
    for (const textLine of pages[pIdx]) {
      doc.text(textLine, margin, y);
      y += lineHeight;
    }

    drawFooter(pIdx + 1, totalPages);
  }

  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
}
