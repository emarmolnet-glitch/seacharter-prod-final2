/**
 * Clean BIMCO GENCON 94 Document Printer & HTML Generator
 * Provides isolated, clean printouts without app UI chrome, MADRE, or blank pages.
 */
import { notifyInfo } from './appNotifier.mjs';

export function formatMaritimeDate(rawDate) {
  if (!rawDate) return '';
  const ymd = normalizeDateToYMD(rawDate);
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthName = months[parseInt(m, 10) - 1] || m;
  return `${parseInt(d, 10)} ${monthName} ${y}`;
}

export function normalizeDateToYMD(rawDate) {
  if (!rawDate) return '';
  if (typeof rawDate === 'string') {
    const trimmed = rawDate.trim();
    // Match YYYY-MM-DD
    const isoMatch = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (isoMatch) {
      const y = isoMatch[1];
      const m = String(isoMatch[2]).padStart(2, '0');
      const d = String(isoMatch[3]).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    // Match DD/MM/YYYY or DD-MM-YYYY
    const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dmyMatch) {
      const d = String(dmyMatch[1]).padStart(2, '0');
      const m = String(dmyMatch[2]).padStart(2, '0');
      const y = dmyMatch[3];
      return `${y}-${m}-${d}`;
    }

    // Check if string lacks a 4-digit year (e.g. 'Wed Dec 23', 'Sun Dec 27', '23 Dec')
    const hasYear = /\b(19\d{2}|20\d{2})\b/.test(trimmed);
    let dateStrToParse = trimmed;
    if (!hasYear) {
      const currentYear = new Date().getFullYear();
      dateStrToParse = `${trimmed} ${currentYear}`;
    }

    const parsed = new Date(dateStrToParse);
    if (!isNaN(parsed.getTime())) {
      let y = parsed.getFullYear();
      if (y < 2020) {
        y = new Date().getFullYear();
      }
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  const parsed = new Date(rawDate);
  if (!isNaN(parsed.getTime())) {
    let y = parsed.getFullYear();
    if (y < 2020) {
      y = new Date().getFullYear();
    }
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

export function stabilizeGenconHtml(rawHtml, workflow = {}, inquiry = {}) {
  if (!rawHtml || typeof rawHtml !== 'string') return rawHtml || '';
  let html = rawHtml;

  // 1. Estandarizar siempre en inglés con London (UK) por defecto si dice Madrid
  html = html.replace(/Madrid\s*\((España|Spain)\)/gi, 'London (UK)');

  // 2. Si dice Charterers TBA pero tenemos el fletador real en el expediente, rellenar con datos reales
  const chJson = workflow.charterer_details_json || {};
  const fnJson = workflow.final_recap_json || {};
  const fcJson = workflow.fixtureContext || {};
  const realCharterer =
    chJson.companyName ||
    chJson.charterer_company_name ||
    fnJson.chartererCompanyName ||
    fnJson.chartererName ||
    workflow.charterer_company_name ||
    workflow.charterer_name ||
    workflow.chartererName ||
    fcJson.charterer_name ||
    fcJson.chartererName ||
    fcJson.company_name ||
    inquiry.chartererName ||
    inquiry.charterer_name ||
    inquiry.companyName ||
    '';

  if (realCharterer && String(realCharterer).trim() && String(realCharterer).trim() !== 'Charterers TBA') {
    html = html.replace(/Charterers\s+TBA/g, String(realCharterer).trim());
  }

  // 3. Si dice Owners TBA pero tenemos el armador real en el expediente, rellenar con datos reales
  const owJson = workflow.owner_proposal_json || {};
  const realOwner =
    owJson.ownerLegalName ||
    owJson.owner_company_name ||
    fnJson.ownerCompanyName ||
    fnJson.ownerLegalName ||
    fnJson.ownerName ||
    workflow.owner_company_name ||
    workflow.owner_name ||
    workflow.ownerName ||
    fcJson.linked_owner_name ||
    fcJson.owner_name ||
    inquiry.ownerContactSnapshot?.company ||
    '';

  if (realOwner && String(realOwner).trim() && String(realOwner).trim() !== 'Owners TBA') {
    html = html.replace(/Owners\s+TBA/g, String(realOwner).trim());
  }

  return html;
}

export function buildFormalSignatureBlock({ ownerName = 'Owners TBA', chartererName = 'Charterers TBA', cpRef = 'CP-STANDARD' } = {}) {
  return `
    <div class="cp-formal-signatures-block" style="page-break-inside: avoid; margin-top: 24px; padding-top: 16px; border-top: 2px solid #000000; font-family: Arial, Helvetica, sans-serif; font-size: 8pt; color: #000000;">
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 16px;">
        <!-- Columna Armador -->
        <div style="border: 1px solid #000000; padding: 12px; background: #ffffff;">
          <div style="font-weight: 900; font-size: 8pt; text-transform: uppercase; border-bottom: 1px solid #000000; padding-bottom: 4px; margin-bottom: 8px;">
            FOR AND ON BEHALF OF THE OWNERS
          </div>
          <div style="font-size: 8.5pt; font-weight: bold; margin-bottom: 28px; min-height: 20px;">
            ${ownerName}
          </div>
          <div style="border-bottom: 1px solid #333333; margin-bottom: 6px;"></div>
          <div style="display: flex; justify-content: space-between; font-size: 7pt; color: #333333;">
            <span>Authorized Signature</span>
            <span>Date & Stamp</span>
          </div>
          <div style="margin-top: 6px; font-size: 7.5pt;">
            Name & Title: ___________________________
          </div>
        </div>

        <!-- Columna Cargador -->
        <div style="border: 1px solid #000000; padding: 12px; background: #ffffff;">
          <div style="font-weight: 900; font-size: 8pt; text-transform: uppercase; border-bottom: 1px solid #000000; padding-bottom: 4px; margin-bottom: 8px;">
            FOR AND ON BEHALF OF THE CHARTERERS
          </div>
          <div style="font-size: 8.5pt; font-weight: bold; margin-bottom: 28px; min-height: 20px;">
            ${chartererName}
          </div>
          <div style="border-bottom: 1px solid #333333; margin-bottom: 6px;"></div>
          <div style="display: flex; justify-content: space-between; font-size: 7pt; color: #333333;">
            <span>Authorized Signature</span>
            <span>Date & Stamp</span>
          </div>
          <div style="margin-top: 6px; font-size: 7.5pt;">
            Name & Title: ___________________________
          </div>
        </div>
      </div>

      <div style="text-align: center; border-top: 1px solid #cccccc; padding-top: 6px; font-size: 7.5pt; color: #555555;">
        <strong>ARRANGED THROUGH:</strong> SeaCharter Core PRO Broker Desk · Ref: <strong>${cpRef}</strong> · Governing Form: BIMCO GENCON 1994 Standard
      </div>
    </div>
  `;
}

export function replaceSignaturePageCleanly(html, sigBlock) {
  if (!html) return sigBlock;
  const hadPart2 = html.includes('PART II');
  const hadAddendum = html.includes('CONTRACT ADDENDUM');

  let result = html;

  if (result.includes('SIGNATURE PAGE')) {
    const sigIdx = result.indexOf('SIGNATURE PAGE');
    if (sigIdx !== -1) {
      const beforeSig = result.slice(0, sigIdx);
      const lastDivIdx = beforeSig.lastIndexOf('<div');
      const afterSig = result.slice(sigIdx);
      const firstClose = afterSig.indexOf('</div>');
      const secondClose = firstClose !== -1 ? afterSig.indexOf('</div>', firstClose + 6) : -1;

      if (lastDivIdx !== -1 && secondClose !== -1) {
        const replaceStart = lastDivIdx;
        const replaceEnd = sigIdx + secondClose + 6;
        const candidate = result.slice(0, replaceStart) + sigBlock + result.slice(replaceEnd);

        // Safeguard: verify we did NOT accidentally cut out PART II or CONTRACT ADDENDUM
        const safePart2 = !hadPart2 || candidate.includes('PART II');
        const safeAddendum = !hadAddendum || candidate.includes('CONTRACT ADDENDUM');
        if (safePart2 && safeAddendum) {
          result = candidate;
        }
      }
    }
  } else if (!result.includes('cp-formal-signatures-block')) {
    result = result + sigBlock;
  }

  // Final Safeguard: if somehow PART II or CONTRACT ADDENDUM were lost, restore original + append sigBlock
  if (hadPart2 && !result.includes('PART II')) {
    result = html + sigBlock;
  }
  if (hadAddendum && !result.includes('CONTRACT ADDENDUM')) {
    result = html + sigBlock;
  }

  return result;
}

export function printCleanGenconDocument({ html = '', text = '', title = 'BIMCO GENCON 94 Charter Party', sealInfo = null, ownerName = '', chartererName = '', cpRef = '', workflow = null, inquiry = null } = {}) {
  let docHtml = html || (typeof document !== 'undefined' && document.getElementById('gc-print-view')?.innerHTML) || (text ? `<pre style="font-family: monospace; font-size: 8.5pt; white-space: pre-wrap; padding: 12px;">${text.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>` : '');

  docHtml = stabilizeGenconHtml(docHtml, workflow || sealInfo?.workflow || {}, inquiry || {});

  // Extract owner/charterer/cpRef from DOM if not passed
  if (typeof document !== 'undefined') {
    if (!ownerName) ownerName = document.querySelector('#gc-print-view .lbl-own-name')?.textContent || document.getElementById('gc-owner-name')?.value || 'Owners TBA';
    if (!chartererName) chartererName = document.querySelector('#gc-print-view .lbl-chr-name')?.textContent || document.getElementById('gc-chart-name')?.value || 'Charterers TBA';
    if (!cpRef) cpRef = sealInfo?.cpNumber || document.querySelector('#gc-print-view .lbl-ref')?.textContent || document.getElementById('gc-ref')?.value || 'CP-STANDARD';
  }

  // Refine document HTML: eliminate sparse page breaks and replace old signature page with formal block
  const sigBlock = buildFormalSignatureBlock({ ownerName, chartererName, cpRef });
  docHtml = replaceSignaturePageCleanly(docHtml, sigBlock);

  // Smooth Contract Addendum page break to prevent huge blank gaps
  docHtml = docHtml.replace(/class="page-break pt-8 print:pt-4"/gi, 'class="pt-4" style="margin-top: 16px; page-break-inside: avoid;"');

  let sealHtml = '';
  if (sealInfo && sealInfo.isFinal && !docHtml.includes('digital-seal-block')) {
    const cpNumber = sealInfo.cpNumber || cpRef || 'CP-SEALED';
    const issuedDate = sealInfo.issuedAt ? new Date(sealInfo.issuedAt).toLocaleString('es-ES') : new Date().toLocaleString('es-ES');
    const ownerDate = sealInfo.ownerVerifiedAt ? new Date(sealInfo.ownerVerifiedAt).toLocaleString('es-ES') : 'VALIDADO';
    const chartererDate = sealInfo.chartererVerifiedAt ? new Date(sealInfo.chartererVerifiedAt).toLocaleString('es-ES') : 'VALIDADO';

    sealHtml = `
      <div class="digital-seal-block" style="border: 2px solid #059669; background: #f0fdf4; padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; font-family: monospace; font-size: 8pt; color: #065f46; page-break-inside: avoid;">
        <div style="font-weight: 900; font-size: 9.5pt; text-transform: uppercase; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between;">
          <span>SELLO DIGITAL DE CONFORMIDAD · FIXTURE & CHARTER PARTY FIXED</span>
          <span style="font-size: 8pt; background: #d1fae5; padding: 2px 8px; border-radius: 4px; border: 1px solid #a7f3d0;">OFICIAL BIMCO 1994</span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px;">
          <div><strong>REFERENCIA C/P:</strong> ${cpNumber}</div>
          <div><strong>FECHA EMISIÓN:</strong> ${issuedDate}</div>
          <div><strong>VERIFICACIÓN ARMADOR:</strong> CONFORME (${ownerDate})</div>
          <div><strong>VERIFICACIÓN CARGADOR:</strong> CONFORME (${chartererDate})</div>
        </div>
      </div>
    `;
  }

  const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${title}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 11mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 7.5pt;
      line-height: 1.28;
    }
    .gencon-grid {
      border: 2px solid #000000 !important;
      border-collapse: collapse !important;
      width: 100% !important;
      max-width: 100% !important;
      table-layout: fixed !important;
      margin-bottom: 12px;
      page-break-inside: avoid;
    }
    .gencon-box {
      border: 1px solid #000000;
      padding: 3.5px 5px;
      vertical-align: top;
      font-size: 7.5pt;
      background: #ffffff;
      color: #000000;
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
    }
    .gencon-box-title {
      font-weight: bold;
      font-size: 6.5pt;
      text-transform: uppercase;
      border-bottom: 1px solid #cccccc;
      margin-bottom: 2px;
      padding-bottom: 2px;
      color: #444444;
    }
    table {
      width: 100% !important;
      max-width: 100% !important;
      table-layout: fixed !important;
      border-collapse: collapse !important;
      page-break-inside: avoid;
    }
    .avoid-break {
      page-break-inside: avoid;
    }
    .page-break {
      page-break-before: always;
    }
    h1, h2, h3, h4 {
      margin: 4px 0;
      color: #000000;
    }
    @media screen {
      body {
        padding: 24px;
        max-width: 920px;
        margin: 0 auto;
        box-shadow: 0 0 20px rgba(0,0,0,0.1);
      }
    }
  </style>
</head>
<body>
  ${sealHtml}
  ${docHtml}
</body>
</html>`;

  if (typeof window !== 'undefined') {
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.open();
      printWindow.document.write(fullHtml);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        try {
          printWindow.print();
        } catch (e) {
          console.warn('[printCleanGenconDocument] print warning:', e);
        }
      }, 250);
      return printWindow;
    }
  }
}

export function downloadCpDraftEmlOrPdf({
  html = '',
  text = '',
  filename = 'CP-FINAL.pdf',
  to = '',
  subject = '',
  body = '',
  pdfBase64 = null,
  fallbackMailto = '',
} = {}) {
  const cleanFilename = String(filename || 'CP-FINAL').replace(/\.pdf$/i, '');
  const pdfName = `${cleanFilename}.pdf`;
  const emlName = `${cleanFilename}.eml`;

  let base64 = pdfBase64;

  if (!base64 && typeof window !== 'undefined') {
    try {
      const { jsPDF } = window.jspdf || {};
      if (typeof jsPDF === 'function') {
        const doc = new jsPDF({ unit: 'pt', format: 'a4' });
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text('RECOMMENDED BIMCO GENCON 1994 CHARTER PARTY', 40, 40);
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        const cleanText = text || document.getElementById('gc-print-view')?.innerText || 'GENCON 1994 Charter Party Contract Document';
        const lines = doc.splitTextToSize(cleanText, 515);
        let y = 60;
        for (let i = 0; i < lines.length; i++) {
          if (y > 800) {
            doc.addPage();
            y = 40;
          }
          doc.text(lines[i], 40, y);
          y += 11;
        }
        const ab = doc.output('arraybuffer');
        base64 = btoa(String.fromCharCode(...new Uint8Array(ab)));
      }
    } catch (e) {
      console.warn('[genconPrintHelper] jsPDF client generation warning:', e);
    }
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    // 1. Descarga automática de archivo PDF
    if (base64) {
      try {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const pdfBlob = new Blob([bytes], { type: 'application/pdf' });
        const pdfUrl = URL.createObjectURL(pdfBlob);
        const pdfLink = document.createElement('a');
        pdfLink.href = pdfUrl;
        pdfLink.download = pdfName;
        document.body.appendChild(pdfLink);
        pdfLink.click();
        setTimeout(() => {
          pdfLink.remove();
          URL.revokeObjectURL(pdfUrl);
        }, 1000);
      } catch (e) {
        console.warn('[genconPrintHelper] Error triggering PDF download:', e);
      }
    }

    // 2. Generación y descarga de borrador .eml con X-Unsent: 1 y PDF adjunto en MIME base64
    if (base64) {
      try {
        const boundary = `SEALED_CP_MIME_${Date.now()}`;
        const emlContent = [
          'X-Unsent: 1',
          `To: ${to || ''}`,
          `Subject: ${subject || 'BIMCO GENCON 94 Charter Party'}`,
          'MIME-Version: 1.0',
          `Content-Type: multipart/mixed; boundary="${boundary}"`,
          '',
          `--${boundary}`,
          'Content-Type: text/plain; charset="utf-8"',
          'Content-Transfer-Encoding: 8bit',
          '',
          body || '',
          '',
          `--${boundary}`,
          `Content-Type: application/pdf; name="${pdfName}"`,
          `Content-Disposition: attachment; filename="${pdfName}"`,
          'Content-Transfer-Encoding: base64',
          '',
          base64,
          '',
          `--${boundary}--`,
        ].join('\r\n');

        const emlBlob = new Blob([emlContent], { type: 'message/rfc822' });
        const emlUrl = URL.createObjectURL(emlBlob);
        const emlLink = document.createElement('a');
        emlLink.href = emlUrl;
        emlLink.download = emlName;
        document.body.appendChild(emlLink);
        emlLink.click();
        setTimeout(() => {
          emlLink.remove();
          URL.revokeObjectURL(emlUrl);
        }, 1000);
      } catch (e) {
        console.warn('[genconPrintHelper] Error generating .eml draft:', e);
      }
    }

    // 3. Aviso claro al usuario
    notifyInfo(`Correo preparado en tu cliente local. Como el enlace mailto: no permite adjuntar archivos automáticamente, se ha descargado ${pdfName} en tu equipo para adjuntarlo al instante.`, 'Correo Preparado');

    // 4. Apertura del cliente mailto
    if (fallbackMailto) {
      window.location.href = fallbackMailto;
    }
  }

  return {
    filename: pdfName,
    emlFilename: emlName,
    pdfBase64: base64,
  };
}
