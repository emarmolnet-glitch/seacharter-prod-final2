import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';
import { ensureCircularOffersTable } from './_shared/circular-offers-db.js';
import { normalizeLanguageCode, appendLangToUrl } from './_shared/email-templates.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-api-key',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

function escapeHtml(str: any): string {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function resolveEmailLogoUrl(): string {
  const envLogo = (process.env.EMAIL_LOGO_URL || '').trim();
  if (envLogo.startsWith('https://')) {
    try {
      const u = new URL(envLogo);
      if (u.protocol === 'https:') {
        return envLogo;
      }
    } catch (_) {}
  }
  return 'https://calm-shortbread-55bcfc.netlify.app/assets/logo%20charter%20core%20pro.png';
}

function normalizeEmail(raw: any): string {
  if (!raw || typeof raw !== 'string') return '';
  const match = raw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0].trim().toLowerCase() : '';
}

function appendLangIfEn(url: string, isEnOrLang: any): string {
  const targetLang = typeof isEnOrLang === 'string' ? isEnOrLang : (isEnOrLang ? 'en' : 'es');
  return appendLangToUrl(url, targetLang);
}

export interface BuildCircularEmailOptions {
  lang: 'en' | 'es' | 'fr';
  logoUrl: string;
  emailSubject: string;
  ref: string;
  pol: string;
  pod: string;
  corridor: string;
  cargo: string;
  quantityMt: number | null;
  quantityStr: string;
  laycan: string;
  terms: string;
  loadRateStr: string;
  dischargeRateStr: string;
  freightDisplay: string;
  commissionPct: number | string;
  chartererDisplay: string;
  notes?: string;
  replyToEmail: string;
  ctaUrl?: string;
  recipientGreetingName?: string;
}

export function buildCircularEmailHtml(opts: BuildCircularEmailOptions): string {
  const {
    lang,
    logoUrl,
    emailSubject,
    ref,
    pol,
    pod,
    corridor,
    cargo,
    quantityStr,
    laycan,
    terms,
    loadRateStr,
    dischargeRateStr,
    freightDisplay,
    commissionPct,
    chartererDisplay,
    notes,
    replyToEmail,
    ctaUrl,
    recipientGreetingName,
  } = opts;

  const encodedReSubject = encodeURIComponent(`RE: ${emailSubject}`);
  const mailtoBackupUrl = `mailto:${encodeURIComponent(replyToEmail)}?subject=${encodedReSubject}`;
  const resolvedCtaUrl = (ctaUrl && ctaUrl.trim()) || mailtoBackupUrl;

  const greeting = recipientGreetingName
    ? (lang === 'en' ? `Dear ${escapeHtml(recipientGreetingName)},` : `Estimados/as Sres./Sras. de ${escapeHtml(recipientGreetingName)},`)
    : (lang === 'en' ? 'Dear Shipowners & Tonnage Providers,' : 'Estimados Armadores y Fletadores de Buques,');

  const introText = lang === 'en'
    ? 'Please find below our firm cargo inquiry available for immediate fixing. We kindly invite your suitable firm rated vessel proposals:'
    : 'A continuación detallamos nuestra orden de carga firme abierta para fijación inmediata. Rogamos envíen sus propuestas de buque cotizadas en firme:';

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(emailSubject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <!-- PREHEADER OCULTO PARA BANDEJA DE ENTRADA (OUTLOOK / GMAIL) -->
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f1f5f9;">
    ${lang === 'en'
      ? `Firm Cargo Order · ${escapeHtml(pol)} → ${escapeHtml(pod)} · ${escapeHtml(quantityStr)} ${escapeHtml(cargo)} · Laycan ${escapeHtml(laycan)}`
      : `Orden de Carga Firme · ${escapeHtml(pol)} → ${escapeHtml(pod)} · ${escapeHtml(quantityStr)} ${escapeHtml(cargo)} · Laycan ${escapeHtml(laycan)}`
    }
  </div>
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <!--[if mso]><table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" width="600"><tr><td width="600"><![endif]-->
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; width: 100%; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
          <!-- CABECERA #0f172a EN TABLA -->
          <tr>
            <td style="background-color: #0f172a; padding: 24px 28px;">
              <table width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" valign="middle">
                    <img src="${escapeHtml(logoUrl)}" alt="Charter Core PRO" width="175" height="44" border="0" style="display:block;border:0;outline:none;text-decoration:none;width:175px;height:auto;max-width:175px;color:#ffffff;font-weight:800;" />
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:4px 10px;font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#fef3c7;background-color:#78350f;border:1px solid #b45309;border-radius:9999px;">
                      CARGO CIRCULAR · FIRM INQUIRY
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 28px 32px 20px;">
              <p style="font-size: 15px; color: #0f172a; margin: 0 0 12px; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                ${greeting}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                ${introText}
              </p>

              <!-- TABLA COMERCIAL LIMPIA (FIRM CARGO ORDER / ZERO-LEAK) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; margin-bottom: 24px;">
                <tr>
                  <td colspan="2" style="background-color: #0f172a; padding: 10px 14px; font-size: 13px; font-weight: 800; color: #ffffff; letter-spacing: 0.02em; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Firm Cargo Order / Commercial Terms' : (lang === 'fr' ? 'Ordre de Cargaison Ferme / Conditions Commerciales' : 'Orden de Carga Firme / Términos Comerciales')}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Reference / Expediente:' : (lang === 'fr' ? 'Référence / Dossier :' : 'Referencia / Expediente:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(ref)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Route (POL → POD):' : (lang === 'fr' ? 'Route (POL → POD) :' : 'Ruta (POL → POD):')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(pol)} &rarr; ${escapeHtml(pod)}${corridor ? ' (' + escapeHtml(corridor) + ')' : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Commodity & Packing:' : (lang === 'fr' ? 'Marchandise et Emballage :' : 'Mercancía y Embalaje:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(cargo)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Cargo Quantity:' : (lang === 'fr' ? 'Volume de Cargaison :' : 'Volumen de Carga:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(quantityStr)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Laycan Window:' : (lang === 'fr' ? 'Fenêtre de Laycan :' : 'Ventana Laycan:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(laycan)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Loading / Discharge Terms:' : (lang === 'fr' ? 'Conditions de Chargement / Déchargement :' : 'Términos de Carga / Descarga:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(terms)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Load Rate & Laytime POL:' : (lang === 'fr' ? 'Cadence Chargement et Staries POL :' : 'Ritmo Carga y Plancha POL:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(loadRateStr)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Discharge Rate & Laytime POD:' : (lang === 'fr' ? 'Cadence Déchargement et Staries POD :' : 'Ritmo Descarga y Plancha POD:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(dischargeRateStr)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Freight Indication:' : (lang === 'fr' ? 'Indication de Fret :' : 'Indicación de Flete:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0284c7; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(freightDisplay)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Commission:' : (lang === 'fr' ? 'Commission :' : 'Comisión:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(commissionPct)}% ${lang === 'en' ? 'Brokerage Commission' : (lang === 'fr' ? 'Commission Courtage' : 'Comisión Bróker')}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Charterer Account:' : (lang === 'fr' ? 'Compte Affréteur :' : 'Fletador / Cargador:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(chartererDisplay)}
                  </td>
                </tr>
                ${notes ? `
                <tr>
                  <td colspan="2" style="padding: 8px 14px; font-size: 12px; color: #475569; font-style: italic; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>${lang === 'en' ? 'Additional Instructions:' : (lang === 'fr' ? 'Instructions Complémentaires :' : 'Instrucciones Adicionales:')}</strong> ${escapeHtml(notes)}
                  </td>
                </tr>` : ''}
              </table>

              <!-- BOTÓN CTA COMPATIBLE CON OUTLOOK (bgcolor="#0284c7") -->
              <table border="0" cellspacing="0" cellpadding="0" align="center" role="presentation" style="margin: 0 auto;">
                <tr>
                  <td align="center" style="padding: 20px 0 12px 0;">
                    <table border="0" cellspacing="0" cellpadding="0" role="presentation">
                      <tr>
                        <td align="center" bgcolor="#0284c7" style="border-radius: 8px; background-color: #0284c7; padding: 12px 26px;">
                          <a href="${resolvedCtaUrl}" target="_blank" style="background-color: #0284c7; border: 12px solid #0284c7; border-radius: 8px; color: #ffffff !important; font-weight: 800; text-decoration: none; display: inline-block; font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; letter-spacing: 0.02em;">
                            ${lang === 'en' ? 'SUBMIT VESSEL &amp; BEST FREIGHT RATE &rarr;' : (lang === 'fr' ? 'PROPOSER NAVIRE ET MEILLEUR FRET &rarr;' : 'ENVIAR BUQUE Y MEJOR FLETE &rarr;')}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- ENLACE CORTO DE RESPALDO -->
              <p style="font-size: 12px; line-height: 1.5; color: #64748b; margin: 0 0 16px; text-align: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                <a href="${escapeHtml(mailtoBackupUrl)}" style="color: #0284c7; font-weight: 600; text-decoration: underline;">
                  ${lang === 'en'
                    ? 'Or reply directly to this email with your vessel proposal and best freight rate.'
                    : 'O responda directamente a este correo con su propuesta de buque y mejor oferta de flete.'}
                </a>
              </p>
            </td>
          </tr>

          <!-- PIE INSTITUCIONAL CORPORATIVO (SIN IMG DUPLICADO) -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 24px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
              <p style="font-size: 13px; font-weight: 800; color: #0f172a; margin: 0 0 4px;">
                Chartering Desk · Charter Core PRO
              </p>
              <p style="font-size: 11px; font-weight: 600; color: #0284c7; margin: 0 0 10px;">
                SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO
              </p>
              <p style="font-size: 11px; line-height: 1.6; color: #475569; margin: 0 0 4px;">
                Email: <a href="mailto:chartering@chartercorepro.com" style="color:#0284c7;text-decoration:none;font-weight:600;">chartering@chartercorepro.com</a> | Web: <a href="https://chartercorepro.com" style="color:#0284c7;text-decoration:none;font-weight:600;">https://chartercorepro.com</a>
              </p>
              <p style="font-size: 11px; line-height: 1.6; color: #475569; margin: 0 0 4px;">
                Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)
              </p>
              <p style="font-size: 11px; line-height: 1.6; color: #475569; margin: 0 0 14px;">
                ${lang === 'en' ? 'Hours: Monday to Friday, 9:00 to 18:00 (CET)' : 'Horario: Lunes a Viernes, 9:00 a 18:00 (CET)'}
              </p>

              <!-- AVISO ZERO-LEAK EN BLOQUE #f8fafc CON BORDE IZQUIERDO #0284c7 -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border-left: 4px solid #0284c7; border-radius: 0 6px 6px 0;">
                <tr>
                  <td style="padding: 10px 14px; font-size: 11px; line-height: 1.5; color: #334155;">
                    <strong>${lang === 'en' ? 'Zero-Leak Confidentiality Notice:' : 'Aviso breve de confidencialidad Zero-Leak:'}</strong>
                    ${lang === 'en'
                      ? 'This cargo circular is distributed exclusively to vetted shipowners and commercial operators. Counterparty identity and private negotiation parameters are strictly shielded under the Charter Core PRO Zero-Leak protocol.'
                      : 'Esta circular de carga se distribuye exclusivamente a armadores y operadores comerciales verificados. La identidad de las contrapartes y los parámetros privados de negociación permanecen estrictamente blindados bajo el protocolo Zero-Leak de Charter Core PRO.'
                    }
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table><!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildCircularEmailText(opts: BuildCircularEmailOptions): string {
  const {
    lang,
    emailSubject,
    ref,
    pol,
    pod,
    corridor,
    cargo,
    quantityStr,
    laycan,
    terms,
    loadRateStr,
    dischargeRateStr,
    freightDisplay,
    commissionPct,
    chartererDisplay,
    notes,
    replyToEmail,
    recipientGreetingName,
  } = opts;

  if (lang === 'en') {
    return `${emailSubject}
Ref: ${ref}

${recipientGreetingName ? `Dear ${recipientGreetingName},` : 'Dear Shipowners & Tonnage Providers,'}

Please find below our firm cargo inquiry available for immediate fixing:

FIRM CARGO ORDER / COMMERCIAL TERMS:
- Reference: ${ref}
- Route (POL → POD): ${pol} → ${pod}${corridor ? ` (${corridor})` : ''}
- Commodity & Packing: ${cargo}
- Cargo Quantity: ${quantityStr}
- Laycan Window: ${laycan}
- Loading / Discharge Terms: ${terms}
- Load Rate & Laytime POL: ${loadRateStr}
- Discharge Rate & Laytime POD: ${dischargeRateStr}
- Freight Indication: ${freightDisplay}
- Commission: ${commissionPct}% Brokerage Commission
- Charterer: ${chartererDisplay}
${notes ? `- Additional Instructions: ${notes}\n` : ''}
Please propose suitable tonnage rated firm replying directly to this email (${replyToEmail}).

---
Chartering Desk · Charter Core PRO
SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO
Email: chartering@chartercorepro.com | Web: https://chartercorepro.com
Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)
Hours: Monday to Friday, 9:00 to 18:00 (CET)

Zero-Leak Confidentiality Notice: This cargo circular is distributed exclusively to vetted shipowners and commercial operators. Counterparty identity and private negotiation parameters are strictly shielded under the Charter Core PRO Zero-Leak protocol.`;
  }

  return `${emailSubject}
Ref: ${ref}

${recipientGreetingName ? `Estimados/as Sres./Sras. de ${recipientGreetingName},` : 'Estimados Armadores y Fletadores de Buques,'}

A continuación detallamos nuestra orden de carga firme abierta para fijación inmediata:

ORDEN DE CARGA FIRME / TÉRMINOS COMERCIALES:
- Referencia: ${ref}
- Ruta (POL → POD): ${pol} → ${pod}${corridor ? ` (${corridor})` : ''}
- Mercancía y Embalaje: ${cargo}
- Volumen de Carga: ${quantityStr}
- Ventana Laycan: ${laycan}
- Términos de Carga / Descarga: ${terms}
- Ritmo Carga y Plancha POL: ${loadRateStr}
- Ritmo Descarga y Plancha POD: ${dischargeRateStr}
- Indicación de Flete: ${freightDisplay}
- Comisión: ${commissionPct}% Comisión Bróker
- Fletador / Cargador: ${chartererDisplay}
${notes ? `- Instrucciones Adicionales: ${notes}\n` : ''}
Rogamos envíen sus propuestas de buque cotizadas en firme respondiendo directamente a este correo (${replyToEmail}).

---
Chartering Desk · Charter Core PRO
SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO
Email: chartering@chartercorepro.com | Web: https://chartercorepro.com
Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)
Hours: Monday to Friday, 9:00 to 18:00 (CET)

Aviso breve de confidencialidad Zero-Leak: Esta circular de carga se distribuye exclusivamente a armadores y operadores comerciales verificados. La identidad de las contrapartes y los parámetros privados de negociación permanecen estrictamente blindados bajo el protocolo Zero-Leak de Charter Core PRO.`;
}

export default async function handler(req: Request, context: Context): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, error: 'Método no permitido. Utilice POST.' }),
      { status: 405, headers: CORS_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));

    const lang = normalizeLanguageCode(body.lang || 'en');
    const isPreviewOnly = Boolean(body.preview_only || body.previewOnly);

    // Ports & Core route
    const pol = String(body.loadPort || body.pol || (lang === 'en' ? '1 SP MED' : '1 SP MED')).trim().toUpperCase();
    const pod = String(body.dischargePort || body.pod || (lang === 'en' ? '1 SP SPAIN MED' : '1 SP ESPAÑA MED')).trim().toUpperCase();
    const corridor = String(body.corridor || 'MED').trim().toUpperCase();
    const ref = String(body.ref || body.reference || `FX-${Date.now().toString().slice(-6)}`).trim().toUpperCase();

    // Cargo & Quantity
    const cargo = String(body.cargoType || body.cargo || (lang === 'en' ? 'Dry Bulk' : 'Granel Seco')).trim();
    const rawQty = body.quantityMt != null ? Number(body.quantityMt) : (body.quantity != null ? Number(body.quantity) : null);
    const quantityMt = Number.isFinite(rawQty) && (rawQty as number) > 0 ? (rawQty as number) : null;
    const quantityStr = quantityMt
      ? `${quantityMt.toLocaleString('en-US')} MT (MOLOO 5%)`
      : (lang === 'en' ? 'TBN MT' : 'TBN MT');

    // Laycan & Terms
    const laycan = String(body.laycan || (lang === 'en' ? 'Prompt / PPT' : 'Pronto / PPT')).trim();
    const terms = String(body.loadingTerms || body.terms || 'FIOS BSS 1/1 - REVERSIBLE LAYTIME').trim();

    // Rates & Laytime
    const loadRateVal = Number(body.loadRateMtDay || body.loadRate) || 0;
    const dischRateVal = Number(body.dischargeRateMtDay || body.dischRate) || 0;
    const lPol = String(body.laytimePol || 'SHINC').trim().toUpperCase();
    const lPod = String(body.laytimePod || 'SHINC').trim().toUpperCase();

    const loadRateStr = loadRateVal > 0
      ? `${loadRateVal.toLocaleString('en-US')} MT/${lang === 'en' ? 'day' : 'día'} ${lPol}`
      : (lang === 'en' ? `CQD / Customary (${lPol})` : `CQD / Ritmo habitual (${lPol})`);

    const dischargeRateStr = dischRateVal > 0
      ? `${dischRateVal.toLocaleString('en-US')} MT/${lang === 'en' ? 'day' : 'día'} ${lPod}`
      : (lang === 'en' ? `CQD / Customary (${lPod})` : `CQD / Ritmo habitual (${lPod})`);

    // Freight indication (Zero-Leak)
    const freightMode = String(body.freightMode || 'INVITE_BEST').trim().toUpperCase();
    const rawFreight = body.freightIndication != null ? String(body.freightIndication).trim() : '';
    let freightDisplay = lang === 'en' ? "Invite Owners' Best" : "Invite Owners' Best / A cotizar por el armador";

    if (freightMode !== 'INVITE_BEST' && rawFreight) {
      const parsedFreight = parseFloat(rawFreight.replace(',', '.').replace(/[^0-9.]/g, ''));
      if (Number.isFinite(parsedFreight) && parsedFreight > 0) {
        freightDisplay = `USD ${parsedFreight.toFixed(2)}/MT`;
      } else if (!/invite owners/i.test(rawFreight) && !/ideas invited/i.test(rawFreight)) {
        freightDisplay = rawFreight;
      }
    }

    const commissionPct = (body.commissionPct != null && !isNaN(Number(body.commissionPct)))
      ? Number(body.commissionPct)
      : 1.25;

    // Zero-Leak Charterer Shielding
    const revealCharterer = Boolean(body.revealCharterer === true);
    const rawCharterer = String(body.chartererName || body.charterer || '').trim();
    let chartererDisplay = lang === 'en'
      ? 'Verified Direct Charterer (Zero-Leak Protected)'
      : 'Fletador Directo Verificado (Protegido Zero-Leak)';

    if (revealCharterer && rawCharterer) {
      chartererDisplay = rawCharterer;
    }

    const notes = body.notes && typeof body.notes === 'string' ? body.notes.trim() : '';
    const logoUrl = resolveEmailLogoUrl();

    // Broker Copy & Reply-To
    const rawBrokerEmail = body.brokerEmail || body.broker_email || '';
    const normalizedBrokerEmail = normalizeEmail(rawBrokerEmail);
    const shouldSendCopyToBroker = Boolean(body.sendCopyToBroker || body.send_copy_to_broker);
    const replyToEmail = normalizedBrokerEmail || 'chartering@chartercorepro.com';

    // Subject
    const emailSubject = lang === 'en'
      ? `Charter Core PRO — Firm Cargo Circular · ${pol} → ${pod} · ${quantityStr} ${cargo} · Laycan ${laycan}`
      : `Charter Core PRO — Circular Marítima Firme · ${pol} → ${pod} · ${quantityStr} ${cargo} · Laycan ${laycan}`;

    // 4. Base URL Resolution (Prioritize MAGIC_LINK_BASE_URL if starting with https://)
    let baseUrl = '';
    const magicLinkBase = (process.env.MAGIC_LINK_BASE_URL || '').trim();
    if (magicLinkBase.startsWith('https://')) {
      baseUrl = magicLinkBase.replace(/\/+$/, '');
    } else {
      const origin = req.headers.get('origin') || req.headers.get('referer');
      if (origin) {
        try {
          const u = new URL(origin);
          baseUrl = u.origin;
        } catch (_) {}
      }
      if (!baseUrl) {
        baseUrl = process.env.URL || 'https://neon-seachartercorepro-4ce09d.netlify.app';
      }
    }
    baseUrl = baseUrl.replace(/\/+$/, '');

    const rawDefaultCtaUrl = body.ctaUrl || `${baseUrl}/circular-offer?token=preview`;
    const defaultCtaUrl = appendLangToUrl(rawDefaultCtaUrl, lang);

    // Strict Zero-Leak commercial snapshot (NO breakEven, NO ownerMargin, NO tce)
    const circularSnapshot = {
      ref,
      pol,
      pod,
      corridor,
      cargo,
      quantityMt,
      quantityStr,
      laycan,
      terms,
      loadRateStr,
      dischargeRateStr,
      freightDisplay,
      commissionPct,
      chartererDisplay,
      notes,
    };

    // Build base email options
    const emailOpts: BuildCircularEmailOptions = {
      lang,
      logoUrl,
      emailSubject,
      ref,
      pol,
      pod,
      corridor,
      cargo,
      quantityMt,
      quantityStr,
      laycan,
      terms,
      loadRateStr,
      dischargeRateStr,
      freightDisplay,
      commissionPct,
      chartererDisplay,
      notes,
      replyToEmail,
      ctaUrl: defaultCtaUrl,
    };

    const emailHtml = buildCircularEmailHtml(emailOpts);
    const emailText = buildCircularEmailText(emailOpts);

    // PREVIEW ONLY MODE: Zero side effects
    if (isPreviewOnly) {
      return new Response(
        JSON.stringify({
          ok: true,
          email_subject: emailSubject,
          email_html: emailHtml,
          email_text: emailText,
          email_sent: false,
          email_provider: 'preview',
          lang,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // Parse recipients
    const rawRecipients: Array<any> = Array.isArray(body.recipients) && body.recipients.length > 0
      ? body.recipients
      : [
          {
            email: body.recipientEmail || body.recipient_email || '',
            name: body.recipientName || body.recipient_name || body.recipientCompany || '',
            companyId: body.companyId || body.company_id || null,
          },
        ];

    const validRecipients: Array<{ email: string; name?: string; companyId?: any }> = [];
    const seenEmails = new Set<string>();

    for (const item of rawRecipients) {
      const em = normalizeEmail(typeof item === 'string' ? item : item?.email);
      if (em && !seenEmails.has(em)) {
        seenEmails.add(em);
        validRecipients.push({
          email: em,
          name: typeof item === 'object' && item?.name ? String(item.name).trim() : undefined,
          companyId: typeof item === 'object' ? item?.companyId : undefined,
        });
      }
    }

    if (validRecipients.length === 0) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: lang === 'en'
            ? 'No valid recipient email addresses provided.'
            : 'No se proporcionó ninguna dirección de correo válida para los destinatarios.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = (process.env.RESEND_FROM_EMAIL || '').trim() || 'Chartering Desk · Charter Core PRO <chartering@chartercorepro.com>';

    let sentCount = 0;
    let failedCount = 0;
    const results: Array<{ recipient: string; email_sent: boolean; offer_url?: string; error?: string }> = [];

    // Safe DB pool resolution for circular_offers persistence (checks NETLIFY_DATABASE_URL, DATABASE_URL, NEON_DATABASE_URL, PGHOST)
    let pool: any = null;
    try {
      if (process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.PGHOST) {
        pool = getPool();
        await ensureCircularOffersTable(pool);
      } else {
        // Safe fallback attempt in case getPool() resolves connection string via internal config or test pool
        pool = getPool();
        await ensureCircularOffersTable(pool);
      }
    } catch (dbInitErr) {
      console.warn('[send-circular-email] Database pool initialization notice:', dbInitErr);
    }

    const brokerUserId = req.headers.get('x-user-id') || body.brokerUserId || body.broker_user_id || 'broker';

    // Individual multi-shipowner Zero-Leak dispatch
    for (const recipient of validRecipients) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const offerUrl = appendLangToUrl(`${baseUrl}/circular-offer?token=${rawToken}`, lang);

      if (pool) {
        try {
          await pool.query(
            `INSERT INTO circular_offers (
               token_hash,
               circular_ref,
               fixture_id,
               cargo_id,
               broker_user_id,
               broker_email,
               lang,
               shipowner_company_id,
               shipowner_name,
               shipowner_email,
               circular_snapshot_json,
               status,
               source,
               expires_at,
               created_at,
               updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'INVITED', 'MAGIC_LINK', NOW() + INTERVAL '15 days', NOW(), NOW())
             ON CONFLICT (token_hash) DO NOTHING;`,
            [
              tokenHash,
              ref,
              body.fixtureId || body.fixture_id || null,
              body.cargoId || body.cargo_id || null,
              brokerUserId,
              normalizedBrokerEmail || 'chartering@chartercorepro.com',
              lang,
              recipient.companyId ? String(recipient.companyId) : null,
              recipient.name || recipient.email.split('@')[0] || 'Shipowner',
              recipient.email,
              JSON.stringify(circularSnapshot),
            ]
          );
        } catch (dbErr) {
          console.warn('[send-circular-email] Could not persist circular_offer row:', dbErr);
        }
      }

      const recipientOpts: BuildCircularEmailOptions = {
        ...emailOpts,
        ctaUrl: offerUrl,
        recipientGreetingName: recipient.name,
      };
      const personalizedHtml = buildCircularEmailHtml(recipientOpts);
      const personalizedText = buildCircularEmailText(recipientOpts);

      let emailSent = false;
      let emailError: string | null = null;

      if (resendApiKey) {
        try {
          const emailPayload: any = {
            from: resendFromEmail,
            to: [recipient.email],
            subject: emailSubject,
            html: personalizedHtml,
            text: personalizedText,
          };

          if (normalizedBrokerEmail) {
            emailPayload.reply_to = normalizedBrokerEmail;
            if (shouldSendCopyToBroker && normalizedBrokerEmail !== recipient.email.toLowerCase()) {
              emailPayload.bcc = [normalizedBrokerEmail];
            }
          }

          const resendRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${resendApiKey}`,
            },
            body: JSON.stringify(emailPayload),
          });

          if (resendRes.ok) {
            emailSent = true;
            sentCount++;
          } else {
            failedCount++;
            const resendErrData = await resendRes.json().catch(() => ({}));
            emailError = resendErrData.message || `Error HTTP ${resendRes.status} al enviar correo con Resend.`;
            console.warn('[send-circular-email] Resend dispatch notice:', emailError);
          }
        } catch (e: any) {
          failedCount++;
          emailError = e.message || 'Excepción de red al conectar con la API de Resend.';
          console.warn('[send-circular-email] Resend network error:', e);
        }
      } else {
        failedCount++;
        emailError = 'RESEND_API_KEY no configurada en variables de entorno.';
      }

      results.push({
        recipient: recipient.email,
        email_sent: emailSent,
        offer_url: offerUrl,
        error: emailError || undefined,
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        sent_count: sentCount,
        failed_count: failedCount,
        total_count: validRecipients.length,
        results,
        email_sent: sentCount > 0,
        email_subject: emailSubject,
        email_html: emailHtml,
        email_text: emailText,
        broker_copy_sent: shouldSendCopyToBroker && sentCount > 0,
        broker_copy_email: shouldSendCopyToBroker ? normalizedBrokerEmail : null,
        lang,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[send-circular-email] Error processing request:', err);
    return new Response(
      JSON.stringify({
        ok: false,
        error: err.message || 'Error interno al procesar la circular marítima.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
