import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';
import { emitReputationEvent } from './_shared/databridge-reputation.js';
import { normalizeLanguageCode, appendLangToUrl } from './_shared/email-templates.js';
import { enrichVesselSpecsFromMaster } from './_shared/vessel-pda-specs.js';
import { extractOwnerSession, checkTenantAccess } from './_shared/owner-auth-helper.js';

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

function formatSafeIsoDate(d: any): string | null {
  if (!d) return null;
  if (typeof d === 'string') {
    const trimmed = d.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
  }
  try {
    const dateObj = d instanceof Date ? d : new Date(d);
    if (isNaN(dateObj.getTime())) return null;
    return dateObj.toISOString().slice(0, 10);
  } catch (_) {
    return null;
  }
}

function appendLangIfEn(url: string, isEnOrLang: any): string {
  const targetLang = typeof isEnOrLang === 'string' ? isEnOrLang : (isEnOrLang ? 'en' : 'es');
  return appendLangToUrl(url, targetLang);
}

function isRoutableEmail(email: string): boolean {
  if (!email || !email.includes('@')) return false;
  const domain = email.split('@').pop()?.toLowerCase().trim() || '';
  if (!domain || domain.includes(' ')) return false;
  if (
    domain === 'localhost' ||
    domain.endsWith('.local') ||
    domain.endsWith('.test') ||
    domain.endsWith('.invalid') ||
    domain.endsWith('.example')
  ) {
    return false;
  }
  return true;
}

function sanitizeBccList(rawBcc: string[], toList: string[]): string[] {
  const toLowerSet = new Set(toList.map((e) => String(e).toLowerCase().trim()));
  const cleaned: string[] = [];
  for (const item of rawBcc) {
    const em = String(item || '').toLowerCase().trim();
    if (em && isRoutableEmail(em) && !toLowerSet.has(em) && !cleaned.includes(em)) {
      cleaned.push(em);
    }
  }
  return cleaned;
}

function formatLaycanRange(from: any, to: any, fallback?: string): string {
  const safeFrom = formatSafeIsoDate(from);
  const safeTo = formatSafeIsoDate(to);
  if (safeFrom && safeTo) {
    return `${safeFrom} - ${safeTo}`;
  }
  if (safeFrom) return safeFrom;
  if (safeTo) return safeTo;
  if (fallback && typeof fallback === 'string' && fallback.trim()) {
    return fallback.trim();
  }
  return 'A convenir';
}

function resolveEmailLogoUrl(_baseUrl?: string): string {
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

interface BuildEmailOptions {
  lang: 'en' | 'es' | 'fr';
  logoUrl: string;
  emailSubject: string;
  agencyGreetingName: string;
  resolvedPortName: string;
  operationNameEn: string;
  operationNameEs: string;
  normalizedPortRole: string;
  operationName: string;
  offerRef: string;
  commodity: string;
  quantityMt: number | null;
  effectiveLaycan: string;
  effectiveExpectedRate: string | number | null;
  effectiveEstimatedStayDays: string | number | null;
  effectiveCurrency: string;
  technicalSpecs: {
    vesselName: string;
    vesselImo: string | null;
    dwt: number | string | null;
    gt: number | string | null;
    nrt: number | string | null;
    loa: number | string | null;
    beam: number | string | null;
    draft: number | string | null;
  };
  notes: string;
  effectiveProtectAgencyNomination: boolean;
  ctaUrl: string;
}

function buildPdaEmailHtml(opts: BuildEmailOptions): string {
  const {
    lang,
    logoUrl,
    emailSubject,
    agencyGreetingName,
    resolvedPortName,
    operationNameEn,
    operationNameEs,
    normalizedPortRole,
    operationName,
    offerRef,
    commodity,
    quantityMt,
    effectiveLaycan,
    effectiveExpectedRate,
    effectiveEstimatedStayDays,
    effectiveCurrency,
    technicalSpecs,
    notes,
    effectiveProtectAgencyNomination,
    ctaUrl,
  } = opts;

  return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(emailSubject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <!-- PREHEADER OCULTO PARA BANDEJA DE ENTRADA (OUTLOOK / GMAIL) -->
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f1f5f9;">
    ${lang === 'en'
      ? `Port PDA Proforma Request · ${escapeHtml(resolvedPortName || 'Port')} (${escapeHtml(normalizedPortRole)}) · ${escapeHtml(commodity)} · Ref: ${escapeHtml(offerRef)}`
      : `Solicitud de Proforma PDA · ${escapeHtml(resolvedPortName || 'Puerto')} (${escapeHtml(normalizedPortRole)}) · ${escapeHtml(commodity)} · Ref: ${escapeHtml(offerRef)}`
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
                      PDA REQUEST · AGENCY
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 28px 32px 20px;">
              <p style="font-size: 15px; color: #0f172a; margin: 0 0 14px; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                ${lang === 'en' ? `Dear ${escapeHtml(agencyGreetingName)},` : (lang === 'fr' ? `Chers Messieurs, Chères Dames de ${escapeHtml(agencyGreetingName)},` : `Estimados/as Sres./Sras. de ${escapeHtml(agencyGreetingName)},`)}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                ${lang === 'en'
                  ? `We kindly request your official Port Disbursement Account (<strong style="color: #0f172a;">PDA</strong>) proforma quotation for the upcoming port call in <strong style="color: #0284c7;">${escapeHtml(resolvedPortName || 'Port of Call')}</strong> (${escapeHtml(operationNameEn)}):`
                  : `Se solicita su proforma de costes de escala (<strong style="color: #0f172a;">Port Disbursement Account - PDA</strong>) para la siguiente escala prevista en <strong style="color: #0284c7;">${escapeHtml(resolvedPortName || 'Puerto de escala')}</strong> (${escapeHtml(operationNameEs)}):`
                }
              </p>

              <!-- TABLA DE DATOS DE ESCALA Y BUQUE (ZERO-LEAK) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; margin-bottom: 24px;">
                <tr>
                  <td colspan="2" style="background-color: #0f172a; padding: 10px 14px; font-size: 13px; font-weight: 800; color: #ffffff; letter-spacing: 0.02em; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Port Call & Vessel Particulars' : (lang === 'fr' ? "Données de l'Escale et du Navire" : 'Datos de la Escala y Buque')}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Reference:' : (lang === 'fr' ? 'Référence :' : 'Referencia:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(offerRef)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Port / Role:' : (lang === 'fr' ? 'Port / Rôle :' : 'Puerto / Rol:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(resolvedPortName)} (${escapeHtml(normalizedPortRole)} · ${escapeHtml(operationName)})
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Operation:' : (lang === 'fr' ? 'Opération :' : 'Operación:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(lang === 'en' ? `${operationNameEn} of Cargo` : `${operationNameEs} de Mercancía`)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Commodity:' : (lang === 'fr' ? 'Marchandise :' : 'Mercancía:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(commodity)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Cargo Quantity:' : (lang === 'fr' ? 'Volume à traiter :' : 'Volumen a operar:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${quantityMt ? escapeHtml(Number(quantityMt).toLocaleString()) + ' MT' : (lang === 'en' ? 'TBN / As agreed' : (lang === 'fr' ? 'À convenir' : 'A convenir'))}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Laycan Window:' : (lang === 'fr' ? 'Fenêtre de Laycan :' : 'Ventana Laycan:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(effectiveLaycan)}
                  </td>
                </tr>
                ${effectiveExpectedRate ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Expected Rate:' : (lang === 'fr' ? 'Cadence prévue :' : 'Ritmo previsto:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(Number(effectiveExpectedRate).toLocaleString())} MT/${lang === 'en' ? 'day' : (lang === 'fr' ? 'jour' : 'día')}
                  </td>
                </tr>` : ''}
                ${effectiveEstimatedStayDays ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Estimated Port Stay:' : (lang === 'fr' ? 'Séjour estimé :' : 'Estancia estimada:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(effectiveEstimatedStayDays)} ${lang === 'en' ? 'days' : (lang === 'fr' ? 'jours' : 'días')}
                  </td>
                </tr>` : ''}
                ${effectiveCurrency ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Requested Currency:' : (lang === 'fr' ? 'Devise demandée :' : 'Moneda solicitada:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(effectiveCurrency)}
                  </td>
                </tr>` : ''}
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #1e293b; font-weight: 700; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Vessel / Type:' : (lang === 'fr' ? 'Navire / Type :' : 'Buque / Tipo:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(technicalSpecs.vesselName)}${technicalSpecs.vesselImo ? ' (IMO: ' + escapeHtml(technicalSpecs.vesselImo) + ')' : ''}
                  </td>
                </tr>
                ${technicalSpecs.dwt ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Summer DWT:' : (lang === 'fr' ? 'DWT :' : 'DWT:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(Number(technicalSpecs.dwt).toLocaleString())} MT
                  </td>
                </tr>` : ''}
                ${technicalSpecs.gt ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Gross Tonnage (GT):' : (lang === 'fr' ? 'GT :' : 'GT:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(Number(technicalSpecs.gt).toLocaleString())}
                  </td>
                </tr>` : ''}
                ${technicalSpecs.nrt ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Net Tonnage (NRT):' : (lang === 'fr' ? 'NRT :' : 'NRT:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(Number(technicalSpecs.nrt).toLocaleString())}
                  </td>
                </tr>` : ''}
                ${technicalSpecs.loa ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Length Overall (LOA):' : (lang === 'fr' ? 'Longueur hors-tout (LOA) :' : 'Eslora (LOA):')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(technicalSpecs.loa)} m
                  </td>
                </tr>` : ''}
                ${technicalSpecs.beam ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Beam:' : (lang === 'fr' ? 'Largeur (Beam) :' : 'Manga:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(technicalSpecs.beam)} m
                  </td>
                </tr>` : ''}
                ${technicalSpecs.draft ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Max Draft:' : (lang === 'fr' ? "Tirant d'eau maximal :" : 'Calado máximo:')}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(technicalSpecs.draft)} m
                  </td>
                </tr>` : ''}
                ${notes ? `
                <tr>
                  <td colspan="2" style="padding: 8px 14px; font-size: 12px; color: #475569; font-style: italic; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>${lang === 'en' ? 'Port Instructions:' : (lang === 'fr' ? "Instructions d'escale :" : 'Instrucciones de escala:')}</strong> ${escapeHtml(notes)}
                  </td>
                </tr>` : ''}
              </table>

              ${effectiveProtectAgencyNomination ? `
              <!-- AVISO DE PROTECCIÓN DE NOMINACIÓN -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f0fdf4; border: 1px solid #86efac; border-radius: 8px; margin: 0 auto 20px auto;">
                <tr>
                  <td style="padding: 12px 16px; font-size: 12px; line-height: 1.5; color: #166534; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>${lang === 'en' ? 'Agency Nomination Protection Active:' : (lang === 'fr' ? "Protection de Nomination d'Agence Active :" : 'Protección de Nominación de Agencia Activa:')}</strong>
                    ${lang === 'en'
                      ? 'Your agency is prioritized for contractual nomination in the Fixture Recap and Charter Party for this port call.'
                      : 'su agencia está priorizada para la nominación contractual en el Fixture Recap y Charter Party correspondiente a esta escala.'
                    }
                  </td>
                </tr>
              </table>` : ''}

              <!-- TABLA DE DESGLOSE DE COSTES PORTUARIOS REQUERIDO (PDA) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; margin-bottom: 24px;">
                <tr>
                  <td style="background-color: #0f172a; padding: 10px 14px; font-size: 13px; font-weight: 800; color: #ffffff; letter-spacing: 0.02em; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Required Cost Breakdown (PDA)' : (lang === 'fr' ? 'Ventilation des Coûts Portuaires Requise (PDA)' : 'Desglose de Costes Portuarios Requerido (PDA)')}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 14px 16px; font-size: 12px; line-height: 1.6; color: #334155; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <p style="margin: 0 0 10px; font-weight: 600; color: #0f172a;">
                      ${lang === 'en' ? 'Please provide an itemized quotation covering the following cost items:' : (lang === 'fr' ? 'Prière de fournir une cotation détaillée couvrant les postes de dépenses suivants :' : 'Rogamos faciliten cotización desglosada que contemple las siguientes partidas:')}
                    </p>
                    <ol style="margin: 0 0 12px; padding-left: 20px;">
                      <li style="margin-bottom: 4px;">${lang === 'en' ? 'Pilotage (Inward, outward and shifting)' : (lang === 'fr' ? 'Pilotage (entrée, sortie et déhalage)' : 'Practicaje (entrada, salida y enmendadas)')}</li>
                      <li style="margin-bottom: 4px;">${lang === 'en' ? 'Towage (Tugboat assistance and standby)' : (lang === 'fr' ? 'Remorquage (assistance et attente)' : 'Remolcadores (asistencia y espera)')}</li>
                      <li style="margin-bottom: 4px;">${lang === 'en' ? 'Mooring and Unmooring services' : (lang === 'fr' ? 'Lamanage (amarrage et désamarrage)' : 'Amarre y desamarre')}</li>
                      <li style="margin-bottom: 4px;">${lang === 'en' ? 'Port / Harbour Dues & Tonnage Taxes' : (lang === 'fr' ? 'Droits de port et taxes de jauge' : 'Tasas portuarias y de arqueo')}</li>
                      <li style="margin-bottom: 4px;">${lang === 'en' ? 'Lighthouse & Channel / Fairway Dues' : (lang === 'fr' ? 'Phares, balisage et chenal' : 'Faros, balizamiento y canal')}</li>
                      <li style="margin-bottom: 4px;">${lang === 'en' ? 'Agency Fee (Standard Agency Fee)' : (lang === 'fr' ? "Honoraires d'agence maritime" : 'Honorarios estándar de agencia')}</li>
                      <li style="margin-bottom: 4px;">${lang === 'en' ? 'ISPS, Security, Customs & Clearance Charges' : (lang === 'fr' ? 'Sûreté ISPS, douane et formalités de clairance' : 'ISPS, seguridad, aduanas y despacho')}</li>
                      <li style="margin-bottom: 4px;">${lang === 'en' ? 'Mandatory Port Waste/Garbage (MARPOL) and sanitary dues' : (lang === 'fr' ? 'Déchets obligatoires (MARPOL) et droits sanitaires' : 'Residuos obligatorios (MARPOL) y sanidad')}</li>
                    </ol>
                    <p style="margin: 0; font-size: 11px; line-height: 1.5; color: #475569; font-style: italic; border-top: 1px dashed #cbd5e1; padding-top: 8px;">
                      ${lang === 'en'
                        ? 'Note: Please also advise current draft, LOA and beam restrictions at berth and approach channel, normal working hours/shifts, overtime tariffs, and expected lineup or congestion at anchorage.'
                        : 'Nota: Rogamos confirmen asimismo restricciones actuales de calado, eslora y manga en muelle y canal de acceso, horarios ordinarios de turnos, recargos por overtime y previsión de line-up o congestión en fondeadero.'}
                    </p>
                  </td>
                </tr>
              </table>

              <!-- BOTÓN CTA COMPATIBLE CON OUTLOOK (bgcolor="#0284c7") -->
              <table border="0" cellspacing="0" cellpadding="0" align="center" role="presentation" style="margin: 0 auto;">
                <tr>
                  <td align="center" style="padding: 20px 0 12px 0;">
                    <table border="0" cellspacing="0" cellpadding="0" role="presentation">
                      <tr>
                        <td align="center" bgcolor="#0284c7" style="border-radius: 8px; background-color: #0284c7; padding: 12px 26px;">
                          <a href="${ctaUrl}" target="_blank" style="background-color: #0284c7; border: 12px solid #0284c7; border-radius: 8px; color: #ffffff !important; font-weight: 800; text-decoration: none; display: inline-block; font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; letter-spacing: 0.02em;">
                            ${lang === 'en' ? 'SUBMIT PORT PDA PROFORMA →' : (lang === 'fr' ? 'COTATION PROFORMA PDA →' : 'COTIZAR PROFORMA PDA →')}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- ENLACE CORTO DE RESPALDO (SIN TOKEN VISIBLE) -->
              <p style="font-size: 12px; line-height: 1.5; color: #64748b; margin: 0 0 16px; text-align: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                <a href="${ctaUrl}" style="color: #0284c7; font-weight: 600; text-decoration: underline;">
                  ${lang === 'en'
                    ? 'Or open the secure PDA desk link here — or reply directly to this email with your itemized proforma.'
                    : 'O acceda mediante este enlace seguro de mesa — o responda directamente a este correo con su proforma desglosada.'}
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
                      ? 'This communication contains purely nautical and operational vessel particulars for port proforma calculation purposes. Commercial counterparties, negotiations, and freight rates are strictly shielded under the Charter Core PRO Zero-Leak protocol.'
                      : 'Esta comunicación contiene exclusivamente especificaciones náuticas y operativas del buque para el cálculo de la proforma portuaria. Las contrapartes comerciales, negociaciones y tarifas de flete permanecen estrictamente blindadas bajo el protocolo Zero-Leak de Charter Core PRO.'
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
</html>
  `;
}

function buildPdaEmailText(opts: BuildEmailOptions): string {
  const {
    lang,
    agencyGreetingName,
    resolvedPortName,
    operationNameEn,
    operationNameEs,
    normalizedPortRole,
    offerRef,
    commodity,
    quantityMt,
    effectiveLaycan,
    effectiveExpectedRate,
    effectiveEstimatedStayDays,
    effectiveCurrency,
    technicalSpecs,
    notes,
    effectiveProtectAgencyNomination,
    ctaUrl,
  } = opts;

  if (lang === 'en') {
    return `Charter Core PRO — Port PDA Proforma Request
Ref: ${offerRef}

Dear ${agencyGreetingName},

We kindly request your official Port Disbursement Account (PDA) proforma quotation for the upcoming port call in ${resolvedPortName || 'Port'} (${normalizedPortRole} · ${operationNameEn}):

PORT CALL & VESSEL PARTICULARS:
- Reference: ${offerRef}
- Port / Role: ${resolvedPortName || 'Port'} (${normalizedPortRole} · ${operationNameEn})
- Operation: ${operationNameEn} of Cargo
- Commodity: ${commodity}
- Cargo Quantity: ${quantityMt ? Number(quantityMt).toLocaleString() + ' MT' : 'TBN / As agreed'}
- Laycan Window: ${effectiveLaycan}
${effectiveExpectedRate ? `- Expected Rate: ${Number(effectiveExpectedRate).toLocaleString()} MT/day\n` : ''}${effectiveEstimatedStayDays ? `- Estimated Port Stay: ${effectiveEstimatedStayDays} days\n` : ''}${effectiveCurrency ? `- Requested Currency: ${effectiveCurrency}\n` : ''}- Vessel / Type: ${technicalSpecs.vesselName}${technicalSpecs.vesselImo ? ` (IMO: ${technicalSpecs.vesselImo})` : ''}
${technicalSpecs.dwt ? `- Summer DWT: ${Number(technicalSpecs.dwt).toLocaleString()} MT\n` : ''}${technicalSpecs.gt ? `- Gross Tonnage (GT): ${Number(technicalSpecs.gt).toLocaleString()}\n` : ''}${technicalSpecs.nrt ? `- Net Tonnage (NRT): ${Number(technicalSpecs.nrt).toLocaleString()}\n` : ''}${technicalSpecs.loa ? `- Length Overall (LOA): ${technicalSpecs.loa} m\n` : ''}${technicalSpecs.beam ? `- Beam: ${technicalSpecs.beam} m\n` : ''}${technicalSpecs.draft ? `- Max Draft: ${technicalSpecs.draft} m\n` : ''}${notes ? `- Port Instructions: ${notes}\n` : ''}
${effectiveProtectAgencyNomination ? 'Agency Nomination Protection Active: Your agency is prioritized for contractual nomination in the Fixture Recap and Charter Party for this port call.\n\n' : ''}
REQUIRED COST BREAKDOWN (PDA):
Please provide an itemized proforma covering the following cost items:
1. Pilotage (Inward, outward and shifting)
2. Towage (Tugboat assistance and standby)
3. Mooring and Unmooring services
4. Port / Harbour Dues & Tonnage Taxes
5. Lighthouse & Channel / Fairway Dues
6. Agency Fee (Standard Agency Fee)
7. ISPS, Security, Customs & Clearance Charges
8. Mandatory Port Waste/Garbage (MARPOL) and sanitary dues
Note: Please also advise current draft, LOA and beam restrictions at berth and approach channel, normal working hours/shifts, overtime tariffs, and expected lineup or congestion at anchorage.

Submit Port PDA Proforma:
${ctaUrl}

Or open the secure PDA desk link here — or reply directly to this email with your itemized proforma:
${ctaUrl}

---
Chartering Desk · Charter Core PRO
SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO
Email: chartering@chartercorepro.com | Web: https://chartercorepro.com
Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)
Hours: Monday to Friday, 9:00 to 18:00 (CET)

Zero-Leak Confidentiality Notice: This communication contains purely nautical and operational vessel particulars for port proforma calculation purposes. Commercial counterparties, negotiations, and freight rates are strictly shielded under the Charter Core PRO Zero-Leak protocol.`;
  }

  return `Charter Core PRO — Solicitud de Proforma PDA
Ref: ${offerRef}

Estimados/as Sres./Sras. de ${agencyGreetingName},

Se solicita su proforma de costes de escala (Port Disbursement Account - PDA) para la siguiente escala prevista en ${resolvedPortName || 'Puerto'} (${normalizedPortRole} · ${operationNameEs}):

DATOS DE LA ESCALA Y BUQUE:
- Referencia: ${offerRef}
- Puerto / Rol: ${resolvedPortName || 'Puerto'} (${normalizedPortRole} · ${operationNameEs})
- Operación: ${operationNameEs} de Mercancía
- Mercancía: ${commodity}
- Volumen a operar: ${quantityMt ? Number(quantityMt).toLocaleString() + ' MT' : 'A convenir'}
- Ventana Laycan: ${effectiveLaycan}
${effectiveExpectedRate ? `- Ritmo previsto: ${Number(effectiveExpectedRate).toLocaleString()} MT/día\n` : ''}${effectiveEstimatedStayDays ? `- Estancia estimada: ${effectiveEstimatedStayDays} días\n` : ''}${effectiveCurrency ? `- Moneda solicitada: ${effectiveCurrency}\n` : ''}- Buque / Tipo: ${technicalSpecs.vesselName}${technicalSpecs.vesselImo ? ` (IMO: ${technicalSpecs.vesselImo})` : ''}
${technicalSpecs.dwt ? `- DWT: ${Number(technicalSpecs.dwt).toLocaleString()} MT\n` : ''}${technicalSpecs.gt ? `- GT: ${Number(technicalSpecs.gt).toLocaleString()}\n` : ''}${technicalSpecs.nrt ? `- NRT: ${Number(technicalSpecs.nrt).toLocaleString()}\n` : ''}${technicalSpecs.loa ? `- Eslora (LOA): ${technicalSpecs.loa} m\n` : ''}${technicalSpecs.beam ? `- Manga: ${technicalSpecs.beam} m\n` : ''}${technicalSpecs.draft ? `- Calado máximo: ${technicalSpecs.draft} m\n` : ''}${notes ? `- Instrucciones de escala: ${notes}\n` : ''}
${effectiveProtectAgencyNomination ? 'Protección de Nominación de Agencia Activa: su agencia está priorizada para la nominación contractual en el Fixture Recap y Charter Party correspondiente a esta escala.\n\n' : ''}
DESGLOSE DE COSTES PORTUARIOS REQUERIDO (PDA):
Rogamos faciliten proforma desglosada que contemple las siguientes partidas:
1. Practicaje (entrada, salida y enmendadas)
2. Remolcadores (asistencia y espera)
3. Amarre y desamarre
4. Tasas portuarias y de arqueo
5. Faros, balizamiento y canal
6. Honorarios estándar de agencia
7. ISPS, seguridad, aduanas y despacho
8. Residuos obligatorios (MARPOL) y sanidad
Nota: Rogamos confirmen asimismo restricciones actuales de calado, eslora y manga en muelle y canal de acceso, horarios ordinarios de turnos, recargos por overtime y previsión de line-up o congestión en fondeadero.

Cotizar Proforma PDA:
${ctaUrl}

O acceda mediante este enlace seguro de mesa — o responda directamente a este correo con su proforma desglosada:
${ctaUrl}

---
Chartering Desk · Charter Core PRO
SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO
Email: chartering@chartercorepro.com | Web: https://chartercorepro.com
Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)
Horario: Lunes a Viernes, 9:00 a 18:00 (CET)

Aviso breve de confidencialidad Zero-Leak: Esta comunicación contiene exclusivamente especificaciones náuticas y operativas del buque para el cálculo de la proforma portuaria. Las contrapartes comerciales, negociaciones y tarifas de flete permanecen estrictamente blindadas bajo el protocolo Zero-Leak de Charter Core PRO.`;
}

export default async (request: Request, _context: Context) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'POST') {
    return Response.json(
      { ok: false, error: 'Método no permitido. Utilice POST.' },
      { status: 405, headers: CORS_HEADERS }
    );
  }

  // Role authorization check: BROKER, OWNER, ADMIN, SUPER_ADMIN. Strictly block CHARTERER.
  const authSession = await extractOwnerSession(request).catch(() => null);
  const headerRole = (request.headers.get('x-role') || '').trim().toUpperCase();
  const effectiveRole = (authSession?.role || headerRole || 'BROKER').toUpperCase();

  if (authSession?.role === 'CHARTERER' || headerRole === 'CHARTERER') {
    return Response.json(
      { ok: false, error: 'Acceso denegado. Los fletadores (CHARTERER) no tienen permisos para solicitar o gestionar PDAs (HTTP 403 Forbidden).' },
      { status: 403, headers: CORS_HEADERS }
    );
  }
  if (!['BROKER', 'OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(effectiveRole)) {
    return Response.json(
      { ok: false, error: 'Acceso no autorizado. Se requiere rol de Bróker, Armador o Administrador.' },
      { status: 403, headers: CORS_HEADERS }
    );
  }

  const pool = getPool();

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: 'Cuerpo de petición JSON inválido.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const {
    fixtureId,
    fixture_id,
    inquiryId,
    inquiry_id,
    portRole,
    port_role,
    portName,
    port_name,
    agencyName,
    agency_name,
    agencyEmail,
    agency_email,
    agencies: inputAgencies,
    bccEmails: inputBccEmails,
    bcc_emails: inputBccEmailsUnderscore,
    companyId,
    company_id,
    protectAgencyNomination,
    protect_agency_nomination,
    notes = '',
    vesselSpecs = {},
    vessel_specs = {},
    expectedRate,
    expected_rate,
    rateMtDay,
    rate_mt_day,
    estimatedStayDays,
    estimated_stay_days,
    estimatedPortDays,
    estimated_port_days,
    currency: inputCurrency,
    lang: inputLang,
    language: inputLanguage,
    send_email: inputSendEmail,
    sendEmail: inputSendEmailCamel,
    brokerEmail,
    broker_email,
    copyEmail,
    copy_email,
    sendCopyToBroker,
    send_copy_to_broker,
  } = body;

  const rawBrokerEmail = String(
    brokerEmail ||
    broker_email ||
    copyEmail ||
    copy_email ||
    body.brokerEmail ||
    body.broker_email ||
    body.copyEmail ||
    body.copy_email ||
    ''
  ).trim();

  const isBrokerEmailValid = rawBrokerEmail.includes('@') && !rawBrokerEmail.includes(' ');
  const normalizedBrokerEmail = isBrokerEmailValid ? rawBrokerEmail.toLowerCase() : '';

  const rawSendCopy = sendCopyToBroker != null
    ? sendCopyToBroker
    : (send_copy_to_broker != null ? send_copy_to_broker : (body.sendCopyToBroker != null ? body.sendCopyToBroker : body.send_copy_to_broker));

  const shouldSendCopyToBroker = rawSendCopy !== undefined
    ? Boolean(rawSendCopy && isBrokerEmailValid)
    : isBrokerEmailValid;

  const rawLang = String(inputLang || inputLanguage || 'en').trim().toLowerCase();
  const lang = normalizeLanguageCode(rawLang);

  // Support draft mode for Outlook (.EML)
  const sendEmail = inputSendEmail !== false && inputSendEmailCamel !== false;

  // Multi-tenant check on inquiry ownership
  const rawInquiryId = String(inquiry_id || inquiryId || body.inquiry_id || body.inquiryId || '').trim();
  let inquiryRecord: any = null;
  if (rawInquiryId) {
    const inqRes = await pool.query(`SELECT * FROM cargo_inquiries WHERE id::text = $1 LIMIT 1;`, [rawInquiryId]);
    if (!inqRes.rows || inqRes.rows.length === 0) {
      return Response.json(
        { ok: false, error: 'Consulta de carga (inquiry) no encontrada.' },
        { status: 404, headers: CORS_HEADERS }
      );
    }
    inquiryRecord = inqRes.rows[0];

    if (effectiveRole === 'OWNER') {
      const callerOrgId = (authSession?.organizationId || request.headers.get('x-organization-id') || '').trim();
      const hasAccess = authSession
        ? checkTenantAccess(authSession, String(inquiryRecord.owner_org_id))
        : Boolean(callerOrgId && String(inquiryRecord.owner_org_id).toLowerCase() === callerOrgId.toLowerCase());

      if (!hasAccess || !callerOrgId) {
        return Response.json(
          { ok: false, error: 'Acceso denegado. No tiene permisos para gestionar PDAs de otra organización armadora (HTTP 403 Forbidden).' },
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }
  }

  const effectiveFixtureId = fixtureId || fixture_id;
  const normalizedPortRole = String(portRole || port_role || 'POL').trim().toUpperCase();
  if (!['POL', 'POD'].includes(normalizedPortRole)) {
    return Response.json(
      { ok: false, error: 'El campo portRole debe ser "POL" o "POD".' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const effectiveAgencyName = String(agencyName || agency_name || (lang === 'en' ? 'Port Agency' : 'Agencia Consignataria')).trim();
  const effectiveProtectAgencyNomination = Boolean(
    protectAgencyNomination != null ? protectAgencyNomination : protect_agency_nomination
  );
  const effectiveVesselSpecs = { ...vesselSpecs, ...vessel_specs };
  const effectiveCompanyId = companyId != null ? companyId : company_id;

  const effectiveExpectedRate = expectedRate || expected_rate || rateMtDay || rate_mt_day || null;
  const effectiveEstimatedStayDays = estimatedStayDays || estimated_stay_days || estimatedPortDays || estimated_port_days || null;
  const effectiveCurrency = String(inputCurrency || body.currency || 'USD').trim().toUpperCase() || 'USD';

  // ---------------------------------------------------------------------------
  // MODE 0: PREVIEW ONLY (No DB writes, no tokens, no email dispatch)
  // ---------------------------------------------------------------------------
  const isPreviewOnly = Boolean(body.preview_only || body.previewOnly);
  if (isPreviewOnly) {
    const draftPortName = String(portName || port_name || 'Port').trim();
    const operationNameEn = normalizedPortRole === 'POL' ? 'Loading' : 'Discharging';
    const operationNameEs = normalizedPortRole === 'POL' ? 'Carga' : 'Descarga';
    const operationName = lang === 'en' ? operationNameEn : operationNameEs;
    const offerRef = effectiveFixtureId ? `OFF-${effectiveFixtureId}` : 'OFF-PREVIEW';
    const commodity = body.cargo_type || body.cargoType || (lang === 'en' ? 'General Cargo' : 'Carga General');
    const quantityMt = Number(body.quantity_mt || body.quantityMt || 0) || null;
    const rawBodyLaycan = String(body.laycan || '').trim();
    const effectiveLaycan = rawBodyLaycan || (lang === 'en' ? 'TBN / Prompt' : 'A convenir');

    const effectiveVesselName = (
      effectiveVesselSpecs.vesselName ||
      effectiveVesselSpecs.vessel_name ||
      body.vessel_name ||
      body.vesselName ||
      'M/V TBN'
    ).trim();
    const isNominated = Boolean(
      effectiveVesselName &&
      !/^TBN$/i.test(effectiveVesselName) &&
      !/M\/V TBN/i.test(effectiveVesselName)
    );
    const effectiveImo = (
      effectiveVesselSpecs.vesselImo ||
      effectiveVesselSpecs.vessel_imo ||
      body.vessel_imo ||
      body.vesselImo ||
      ''
    ).trim();

    const rawDwt = effectiveVesselSpecs.dwt || effectiveVesselSpecs.vesselDwt || null;
    const rawGt = effectiveVesselSpecs.gt || effectiveVesselSpecs.vesselGt || null;
    const rawNrt = effectiveVesselSpecs.nrt || effectiveVesselSpecs.vesselNrt || effectiveVesselSpecs.nt || null;
    const rawLoa = effectiveVesselSpecs.loa || effectiveVesselSpecs.vesselLoa || null;
    const rawBeam = effectiveVesselSpecs.beam || effectiveVesselSpecs.vesselBeam || null;
    const rawDraft = effectiveVesselSpecs.draft || effectiveVesselSpecs.vesselDraft || null;

    const technicalSpecs = await enrichVesselSpecsFromMaster(pool, {
      vesselName: effectiveVesselName,
      vesselImo: effectiveImo,
      dwt: rawDwt,
      gt: rawGt,
      nt: rawNrt,
      nrt: rawNrt,
      loa: rawLoa,
      beam: rawBeam,
      draft: rawDraft,
    });

    let baseUrl = '';
    const magicLinkBase = (process.env.MAGIC_LINK_BASE_URL || '').trim();
    if (magicLinkBase.startsWith('https://')) {
      baseUrl = magicLinkBase.replace(/\/+$/, '');
    } else {
      const origin = request.headers.get('origin') || request.headers.get('referer');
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

    const ctaUrl = appendLangToUrl(`${baseUrl}/pda-invite?token=preview`, lang);
    const emailSubject = lang === 'en'
      ? `Charter Core PRO — Port PDA Proforma Request · ${draftPortName} (${normalizedPortRole}) · Ref: ${offerRef}`
      : (lang === 'fr'
        ? `Charter Core PRO — Demande de Proforma PDA · ${draftPortName} (${normalizedPortRole}) · Ref: ${offerRef}`
        : `Charter Core PRO — Solicitud de Proforma PDA · ${draftPortName} (${normalizedPortRole}) · Ref: ${offerRef}`);

    const logoUrl = resolveEmailLogoUrl(baseUrl);

    const emailHtml = buildPdaEmailHtml({
      lang,
      logoUrl,
      emailSubject,
      agencyGreetingName: effectiveAgencyName,
      resolvedPortName: draftPortName,
      operationNameEn,
      operationNameEs,
      normalizedPortRole,
      operationName,
      offerRef,
      commodity,
      quantityMt,
      effectiveLaycan,
      effectiveExpectedRate,
      effectiveEstimatedStayDays,
      effectiveCurrency,
      technicalSpecs,
      notes: '',
      effectiveProtectAgencyNomination,
      ctaUrl,
    });

    const emailText = buildPdaEmailText({
      lang,
      logoUrl,
      emailSubject,
      agencyGreetingName: effectiveAgencyName,
      resolvedPortName: draftPortName,
      operationNameEn,
      operationNameEs,
      normalizedPortRole,
      operationName,
      offerRef,
      commodity,
      quantityMt,
      effectiveLaycan,
      effectiveExpectedRate,
      effectiveEstimatedStayDays,
      effectiveCurrency,
      technicalSpecs,
      notes: '',
      effectiveProtectAgencyNomination,
      ctaUrl,
    });

    return Response.json(
      {
        ok: true,
        email_subject: emailSubject,
        email_html: emailHtml,
        email_text: emailText,
        email_sent: false,
        email_provider: 'preview',
        lang,
        pda_cta_url: ctaUrl,
        invite_url: ctaUrl,
        broker_copy_sent: false,
        broker_copy_email: normalizedBrokerEmail || null,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // Resolve agencies list (Single agency or multi-agency)
  let rawAgencies: any[] = [];
  if (Array.isArray(inputAgencies) && inputAgencies.length > 0) {
    rawAgencies = inputAgencies;
  } else if (Array.isArray(inputBccEmails) && inputBccEmails.length > 0) {
    rawAgencies = inputBccEmails.map((em: string) => ({
      agencyEmail: String(em).trim().toLowerCase(),
      agencyName: effectiveAgencyName,
      companyId: effectiveCompanyId,
    }));
  } else if (Array.isArray(inputBccEmailsUnderscore) && inputBccEmailsUnderscore.length > 0) {
    rawAgencies = inputBccEmailsUnderscore.map((em: string) => ({
      agencyEmail: String(em).trim().toLowerCase(),
      agencyName: effectiveAgencyName,
      companyId: effectiveCompanyId,
    }));
  } else {
    const singleEmail = String(agencyEmail || agency_email || '').trim().toLowerCase();
    if (singleEmail) {
      rawAgencies = [{
        agencyEmail: singleEmail,
        agencyName: effectiveAgencyName,
        companyId: effectiveCompanyId,
      }];
    }
  }

  const normalizedAgencies = rawAgencies
    .map((a: any) => ({
      agencyName: String(a.agencyName || a.agency_name || a.name || effectiveAgencyName).trim(),
      agencyEmail: String(a.agencyEmail || a.agency_email || a.email || '').trim().toLowerCase(),
      companyId: a.companyId != null ? a.companyId : (a.company_id != null ? a.company_id : effectiveCompanyId),
    }))
    .filter((a: any) => a.agencyEmail && a.agencyEmail.includes('@'));

  if (normalizedAgencies.length === 0) {
    return Response.json(
      { ok: false, error: 'Se requiere al menos un correo electrónico de agencia válido en agencyEmail o agencies.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const primaryAgency = normalizedAgencies[0];

  try {
    // 1. Resolve or Draft fixture in broker_fixtures
    let fixture: any = null;

    if (effectiveFixtureId) {
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE id::text = $1 LIMIT 1;`,
        [String(effectiveFixtureId)]
      );
      if (fixRes.rows && fixRes.rows.length > 0) {
        fixture = fixRes.rows[0];
      }
    }

    if (!fixture && inquiryRecord) {
      const fixInqRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE owner_inquiry_id::text = $1 OR id::text = $2 ORDER BY id DESC LIMIT 1;`,
        [String(inquiryRecord.id), String(inquiryRecord.broker_fixture_id || '')]
      );
      if (fixInqRes.rows && fixInqRes.rows.length > 0) {
        fixture = fixInqRes.rows[0];
      }
    }

    // If fixture not found or not provided, create lightweight draft
    if (!fixture) {
      const draftBrokerUserId = (request.headers.get('x-user-id') || 'broker').trim();
      const draftPortName = String(portName || port_name || '').trim();
      const draftLoadPort = (normalizedPortRole === 'POL' ? draftPortName : (body.load_port || body.loadPort || 'TBN')).trim() || 'TBN';
      const draftDischargePort = (normalizedPortRole === 'POD' ? draftPortName : (body.discharge_port || body.dischargePort || 'TBN')).trim() || 'TBN';
      const draftCargoType = (body.cargo_type || body.cargoType || 'Dry Bulk').trim() || 'Dry Bulk';
      const draftQuantityMt = Number(body.quantity_mt || body.quantityMt || 0) || null;

      const draftVesselName = (
        effectiveVesselSpecs.vesselName ||
        effectiveVesselSpecs.vessel_name ||
        'M/V TBN'
      ).trim();

      const draftVesselImo = (
        effectiveVesselSpecs.vesselImo ||
        effectiveVesselSpecs.vessel_imo ||
        ''
      ).trim() || null;

      let insertDraftRes;
      if (inquiryRecord?.id) {
        await pool.query('ALTER TABLE broker_fixtures ADD COLUMN IF NOT EXISTS owner_inquiry_id text;').catch(() => {});
        insertDraftRes = await pool.query(
          `INSERT INTO broker_fixtures (
             broker_user_id,
             owner_inquiry_id,
             company_id,
             counterparty_name,
             counterparty_email,
             load_port,
             discharge_port,
             cargo_type,
             quantity_mt,
             vessel_name,
             vessel_imo,
             status,
             timeline_events_json,
             created_at,
             updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'INDICATION', '[]'::jsonb, NOW(), NOW()
           ) RETURNING *;`,
          [
            draftBrokerUserId,
            String(inquiryRecord.id),
            effectiveCompanyId ? Number(effectiveCompanyId) : null,
            primaryAgency.agencyName,
            primaryAgency.agencyEmail,
            draftLoadPort,
            draftDischargePort,
            draftCargoType,
            draftQuantityMt,
            draftVesselName,
            draftVesselImo,
          ]
        );
      } else {
        insertDraftRes = await pool.query(
          `INSERT INTO broker_fixtures (
             broker_user_id,
             company_id,
             counterparty_name,
             counterparty_email,
             load_port,
             discharge_port,
             cargo_type,
             quantity_mt,
             vessel_name,
             vessel_imo,
             status,
             timeline_events_json,
             created_at,
             updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'INDICATION', '[]'::jsonb, NOW(), NOW()
           ) RETURNING *;`,
          [
            draftBrokerUserId,
            effectiveCompanyId ? Number(effectiveCompanyId) : null,
            primaryAgency.agencyName,
            primaryAgency.agencyEmail,
            draftLoadPort,
            draftDischargePort,
            draftCargoType,
            draftQuantityMt,
            draftVesselName,
            draftVesselImo,
          ]
        );
      }
      fixture = insertDraftRes.rows[0];
    }

    // 2. Resolve Port Name & Operation
    const resolvedPortName = String(
      portName || port_name || (normalizedPortRole === 'POL' ? fixture.load_port : fixture.discharge_port) || ''
    ).trim();
    const operationNameEn = normalizedPortRole === 'POL' ? 'Loading' : 'Discharging';
    const operationNameEs = normalizedPortRole === 'POL' ? 'Carga' : 'Descarga';
    const operationName = lang === 'en' ? operationNameEn : operationNameEs;

    // 3. Resolve Vessel Technical Specs (ZERO-LEAK: Only technical characteristics)
    const effectiveVesselName = (
      effectiveVesselSpecs.vesselName ||
      effectiveVesselSpecs.vessel_name ||
      body.vessel_name ||
      body.vesselName ||
      fixture.vessel_name ||
      fixture.linked_vessel_name ||
      ''
    ).trim();

    const effectiveImo = (
      effectiveVesselSpecs.vesselImo ||
      effectiveVesselSpecs.vessel_imo ||
      body.vessel_imo ||
      body.vesselImo ||
      fixture.vessel_imo ||
      fixture.linked_vessel_imo ||
      ''
    ).trim();

    const rawDwt = effectiveVesselSpecs.dwt || effectiveVesselSpecs.vesselDwt || fixture.vessel_dwt || fixture.dwt || null;
    const rawGt = effectiveVesselSpecs.gt || effectiveVesselSpecs.vesselGt || fixture.vessel_gt || fixture.gt || null;
    const rawNrt = effectiveVesselSpecs.nrt || effectiveVesselSpecs.vesselNrt || effectiveVesselSpecs.nt || fixture.vessel_nrt || fixture.nrt || null;
    const rawLoa = effectiveVesselSpecs.loa || effectiveVesselSpecs.vesselLoa || fixture.vessel_loa || fixture.loa || null;
    const rawBeam = effectiveVesselSpecs.beam || effectiveVesselSpecs.vesselBeam || fixture.vessel_beam || fixture.beam || null;
    const rawDraft = effectiveVesselSpecs.draft || effectiveVesselSpecs.vesselDraft || fixture.vessel_draft || fixture.draft || null;

    const technicalSpecs = await enrichVesselSpecsFromMaster(pool, {
      vesselName: effectiveVesselName,
      vesselImo: effectiveImo,
      dwt: rawDwt,
      gt: rawGt,
      nt: rawNrt,
      nrt: rawNrt,
      loa: rawLoa,
      beam: rawBeam,
      draft: rawDraft,
    });

    // 4. Base URL Resolution (Prioritize MAGIC_LINK_BASE_URL if starting with https://)
    let baseUrl = '';
    const magicLinkBase = (process.env.MAGIC_LINK_BASE_URL || '').trim();
    if (magicLinkBase.startsWith('https://')) {
      baseUrl = magicLinkBase.replace(/\/+$/, '');
    } else {
      const origin = request.headers.get('origin') || request.headers.get('referer');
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

    const offerRef = `OFF-${fixture.id}`;
    const commodity = fixture.cargo_type || (lang === 'en' ? 'General Cargo' : 'Carga General');
    const quantityMt = fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null;
    const rawBodyLaycan = String(body.laycan || '').trim();
    const effectiveLaycan = rawBodyLaycan || formatLaycanRange(fixture.laycan_start, fixture.laycan_end, lang === 'en' ? 'TBN / Prompt' : 'A convenir');

    const emailSubject = lang === 'en'
      ? `Charter Core PRO — Port PDA Proforma Request · ${resolvedPortName || 'Port'} (${normalizedPortRole}) · Ref: ${offerRef}`
      : (lang === 'fr'
        ? `Charter Core PRO — Demande de Proforma PDA · ${resolvedPortName || 'Port'} (${normalizedPortRole}) · Ref: ${offerRef}`
        : `Charter Core PRO — Solicitud de Proforma PDA · ${resolvedPortName || 'Puerto'} (${normalizedPortRole}) · Ref: ${offerRef}`);

    const logoUrl = resolveEmailLogoUrl(baseUrl);
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL || 'Chartering Desk · Charter Core PRO <chartering@chartercorepro.com>';

    const realFixtureRef =
      String(
        fixture.reference ||
        fixture.fixture_reference ||
        fixture.expediente_ref ||
        fixture.expediente_id ||
        ''
      ).trim() || `FIX-${fixture.id}`;

    // ---------------------------------------------------------------------------
    // MODE 1: DRAFT MODE FOR OUTLOOK (.EML) -> sendEmail === false
    // ---------------------------------------------------------------------------
    if (!sendEmail) {
      // Create a single multi-use token in guest_invites for the draft
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const maxUses = Math.max(20, normalizedAgencies.length * 5);

      const draftCompanyName = normalizedAgencies.length > 1
        ? (lang === 'en' ? 'Port Agents' : 'Agencias Consignatarias')
        : primaryAgency.agencyName;

      const insertInvRes = await pool.query(
        `INSERT INTO guest_invites (
           token_hash,
           invite_type,
           expediente_id,
           company_id,
           company_name,
           invited_email,
           invited_role,
           protect_agency_nomination,
           max_uses,
           use_count,
           status,
           expires_at,
           created_at
         ) VALUES ($1, 'PDA_REQUEST', $2, $3, $4, $5, 'AGENT', $6, $7, 0, 'SENT', NOW() + INTERVAL '15 days', NOW())
         RETURNING id;`,
        [
          tokenHash,
          String(fixture.id),
          effectiveCompanyId ? Number(effectiveCompanyId) : (fixture.company_id || null),
          draftCompanyName,
          primaryAgency.agencyEmail,
          effectiveProtectAgencyNomination,
          maxUses,
        ]
      );

      const inviteId = insertInvRes.rows?.[0]?.id || null;
      const ctaUrl = appendLangToUrl(`${baseUrl}/pda-invite?token=${rawToken}`, lang);

      const emailHtml = buildPdaEmailHtml({
        lang,
        logoUrl,
        emailSubject,
        agencyGreetingName: draftCompanyName,
        resolvedPortName,
        operationNameEn,
        operationNameEs,
        normalizedPortRole,
        operationName,
        offerRef,
        commodity,
        quantityMt,
        effectiveLaycan,
        effectiveExpectedRate,
        effectiveEstimatedStayDays,
        effectiveCurrency,
        technicalSpecs,
        notes,
        effectiveProtectAgencyNomination,
        ctaUrl,
      });

      const emailText = buildPdaEmailText({
        lang,
        logoUrl,
        emailSubject,
        agencyGreetingName: draftCompanyName,
        resolvedPortName,
        operationNameEn,
        operationNameEs,
        normalizedPortRole,
        operationName,
        offerRef,
        commodity,
        quantityMt,
        effectiveLaycan,
        effectiveExpectedRate,
        effectiveEstimatedStayDays,
        effectiveCurrency,
        technicalSpecs,
        notes,
        effectiveProtectAgencyNomination,
        ctaUrl,
      });

      // Record timeline event
      const timelineEvent = {
        type: 'PDA_INVITE_DRAFT_CREATED',
        at: new Date().toISOString(),
        port: resolvedPortName,
        port_role: normalizedPortRole,
        agency_name: draftCompanyName,
        agency_email: primaryAgency.agencyEmail,
        agencies_count: normalizedAgencies.length,
        invite_id: inviteId,
        protect_agency_nomination: effectiveProtectAgencyNomination,
        notes: notes || null,
        vessel_specs: technicalSpecs,
      };

      await pool.query(
        `UPDATE broker_fixtures
         SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
             updated_at = NOW()
         WHERE id = $2;`,
        [JSON.stringify([timelineEvent]), fixture.id]
      );

      return Response.json(
        {
          ok: true,
          invite_id: inviteId,
          pda_cta_url: ctaUrl,
          invite_url: ctaUrl,
          email_subject: emailSubject,
          email_html: emailHtml,
          email_text: emailText,
          email_sent: false,
          email_provider: 'draft',
          lang,
          to_email: normalizedAgencies.length === 1 ? primaryAgency.agencyEmail : undefined,
          bcc_emails: normalizedAgencies.map((a) => a.agencyEmail),
          agencies_count: normalizedAgencies.length,
          fixture_id: fixture.id,
          broker_copy_sent: false,
          broker_copy_email: normalizedBrokerEmail || null,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // ---------------------------------------------------------------------------
    // MODE 2: MULTI-AGENCY SEND VIA RESEND (Zero-Leak individual dispatch)
    // ---------------------------------------------------------------------------
    if (normalizedAgencies.length > 1) {
      let sentCount = 0;
      let failedCount = 0;
      const agencyResults: any[] = [];
      const timelineEvents: any[] = [];

      for (const agency of normalizedAgencies) {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

        const insertInvRes = await pool.query(
          `INSERT INTO guest_invites (
             token_hash,
             invite_type,
             expediente_id,
             company_id,
             company_name,
             invited_email,
             invited_role,
             protect_agency_nomination,
             max_uses,
             use_count,
             status,
             expires_at,
             created_at
           ) VALUES ($1, 'PDA_REQUEST', $2, $3, $4, $5, 'AGENT', $6, 20, 0, 'SENT', NOW() + INTERVAL '15 days', NOW())
           RETURNING id;`,
          [
            tokenHash,
            String(fixture.id),
            agency.companyId ? Number(agency.companyId) : (effectiveCompanyId ? Number(effectiveCompanyId) : (fixture.company_id || null)),
            agency.agencyName,
            agency.agencyEmail,
            effectiveProtectAgencyNomination,
          ]
        );

        const inviteId = insertInvRes.rows?.[0]?.id || null;
        const ctaUrl = appendLangIfEn(`${baseUrl}/pda-invite?token=${rawToken}`, lang === 'en');

        const emailHtml = buildPdaEmailHtml({
          lang,
          logoUrl,
          emailSubject,
          agencyGreetingName: agency.agencyName,
          resolvedPortName,
          operationNameEn,
          operationNameEs,
          normalizedPortRole,
          operationName,
          offerRef,
          commodity,
          quantityMt,
          effectiveLaycan,
          effectiveExpectedRate,
          effectiveEstimatedStayDays,
          effectiveCurrency,
          technicalSpecs,
          notes,
          effectiveProtectAgencyNomination,
          ctaUrl,
        });

        const emailText = buildPdaEmailText({
          lang,
          logoUrl,
          emailSubject,
          agencyGreetingName: agency.agencyName,
          resolvedPortName,
          operationNameEn,
          operationNameEs,
          normalizedPortRole,
          operationName,
          offerRef,
          commodity,
          quantityMt,
          effectiveLaycan,
          effectiveExpectedRate,
          effectiveEstimatedStayDays,
          effectiveCurrency,
          technicalSpecs,
          notes,
          effectiveProtectAgencyNomination,
          ctaUrl,
        });

        // Emit reputation event per agency
        try {
          await emitReputationEvent({
            source_app: 'SEACHARTER',
            event_type: 'PDA_REQUESTED',
            company_id: agency.companyId ? Number(agency.companyId) : (effectiveCompanyId ? Number(effectiveCompanyId) : undefined),
            email: agency.agencyEmail,
            company_name: agency.agencyName,
            port_base: resolvedPortName,
            expediente_ref: realFixtureRef,
            metadata: {
              port: resolvedPortName,
              port_name: resolvedPortName,
              port_role: normalizedPortRole,
              fixture_id: fixture.id,
              invite_id: inviteId,
              protect_agency_nomination: effectiveProtectAgencyNomination,
            },
          });
        } catch (repErr) {
          console.warn('[send-pda-invite] Non-blocking reputation sync notice:', repErr);
        }

        // Dispatch via Resend to single recipient (Zero-Leak)
        let emailSent = false;
        let emailError: string | null = null;
        let bccSkippedReason: string | null = null;

        if (resendApiKey) {
          try {
            const agencyTo = agency.agencyEmail.trim();
            const bccCandidates: string[] = [];
            if (shouldSendCopyToBroker && normalizedBrokerEmail) {
              bccCandidates.push(normalizedBrokerEmail);
            }
            if (Array.isArray(inputBccEmails)) bccCandidates.push(...inputBccEmails);
            if (Array.isArray(inputBccEmailsUnderscore)) bccCandidates.push(...inputBccEmailsUnderscore);

            const sanitizedBcc = sanitizeBccList(bccCandidates, [agencyTo]);
            if (bccCandidates.length > 0 && sanitizedBcc.length === 0) {
              bccSkippedReason = 'BCC omitido: contiene dominio de prueba (.local, .test) o coincide con el destinatario.';
            }

            const emailPayload: any = {
              from: resendFromEmail,
              to: [agencyTo],
              subject: emailSubject,
              html: emailHtml,
              text: emailText,
            };

            if (sanitizedBcc.length > 0) {
              emailPayload.bcc = sanitizedBcc;
            }
            if (normalizedBrokerEmail && isRoutableEmail(normalizedBrokerEmail)) {
              emailPayload.reply_to = normalizedBrokerEmail;
            }

            let resendRes = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${resendApiKey}`,
              },
              body: JSON.stringify(emailPayload),
            });

            // Reintento automático sin BCC si Resend rechaza la llamada con BCC
            if (!resendRes.ok && emailPayload.bcc && emailPayload.bcc.length > 0) {
              const firstErr = await resendRes.json().catch(() => ({}));
              console.warn('[send-pda-invite] Initial Resend dispatch with BCC failed, retrying without BCC:', firstErr);
              bccSkippedReason = `Copia BCC omitida tras rechazo de Resend: ${firstErr.message || resendRes.statusText}`;

              delete emailPayload.bcc;
              resendRes = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${resendApiKey}`,
                },
                body: JSON.stringify(emailPayload),
              });
            }

            if (resendRes.ok) {
              emailSent = true;
              sentCount++;
            } else {
              failedCount++;
              const resendErrData = await resendRes.json().catch(() => ({}));
              emailError = resendErrData.message || `Error HTTP ${resendRes.status} al enviar correo con Resend.`;
              console.warn('[send-pda-invite] Resend dispatch notice:', emailError);
            }
          } catch (e: any) {
            failedCount++;
            emailError = e.message || 'Excepción de red al conectar con la API de Resend.';
            console.warn('[send-pda-invite] Resend network error:', e);
          }
        } else {
          failedCount++;
          emailError = 'RESEND_API_KEY no configurada en variables de entorno.';
        }

        agencyResults.push({
          agencyEmail: agency.agencyEmail,
          agencyName: agency.agencyName,
          inviteId,
          ctaUrl,
          emailSent,
          emailError,
          emailHtml,
          emailText,
        });

        timelineEvents.push({
          type: 'PDA_INVITE_SENT',
          at: new Date().toISOString(),
          sent_at: new Date().toISOString(),
          port: resolvedPortName,
          port_role: normalizedPortRole,
          agency_name: agency.agencyName,
          agency_email: agency.agencyEmail,
          invite_id: inviteId,
          protect_agency_nomination: effectiveProtectAgencyNomination,
          notes: notes || null,
          vessel_specs: technicalSpecs,
        });
      }

      await pool.query(
        `UPDATE broker_fixtures
         SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
             updated_at = NOW()
         WHERE id = $2;`,
        [JSON.stringify(timelineEvents), fixture.id]
      );

      const brokerCopySent = Boolean(sentCount > 0 && shouldSendCopyToBroker && normalizedBrokerEmail);
      return Response.json(
        {
          ok: true,
          sent_count: sentCount,
          sentCount,
          failed_count: failedCount,
          failedCount,
          total_count: normalizedAgencies.length,
          totalCount: normalizedAgencies.length,
          results: agencyResults,
          invite_id: agencyResults[0]?.inviteId,
          pda_cta_url: agencyResults[0]?.ctaUrl,
          invite_url: agencyResults[0]?.ctaUrl,
          email_sent: sentCount > 0,
          email_subject: emailSubject,
          email_html: agencyResults[0]?.emailHtml,
          email_text: agencyResults[0]?.emailText,
          lang,
          fixture_id: fixture.id,
          broker_copy_sent: brokerCopySent,
          broker_copy_email: normalizedBrokerEmail || null,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // ---------------------------------------------------------------------------
    // MODE 3: SINGLE AGENCY SEND VIA RESEND
    // ---------------------------------------------------------------------------
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const insertInvRes = await pool.query(
      `INSERT INTO guest_invites (
         token_hash,
         invite_type,
         expediente_id,
         company_id,
         company_name,
         invited_email,
         invited_role,
         protect_agency_nomination,
         max_uses,
         use_count,
         status,
         expires_at,
         created_at
       ) VALUES ($1, 'PDA_REQUEST', $2, $3, $4, $5, 'AGENT', $6, 20, 0, 'SENT', NOW() + INTERVAL '15 days', NOW())
       RETURNING id;`,
      [
        tokenHash,
        String(fixture.id),
        primaryAgency.companyId ? Number(primaryAgency.companyId) : (effectiveCompanyId ? Number(effectiveCompanyId) : (fixture.company_id || null)),
        primaryAgency.agencyName,
        primaryAgency.agencyEmail,
        effectiveProtectAgencyNomination,
      ]
    );

    const inviteId = insertInvRes.rows?.[0]?.id || null;
    const ctaUrl = appendLangIfEn(`${baseUrl}/pda-invite?token=${rawToken}`, lang === 'en');

    // Emit reputation event
    try {
      await emitReputationEvent({
        source_app: 'SEACHARTER',
        event_type: 'PDA_REQUESTED',
        company_id: primaryAgency.companyId ? Number(primaryAgency.companyId) : (effectiveCompanyId ? Number(effectiveCompanyId) : undefined),
        email: primaryAgency.agencyEmail,
        company_name: primaryAgency.agencyName,
        port_base: resolvedPortName,
        expediente_ref: realFixtureRef,
        metadata: {
          port: resolvedPortName,
          port_name: resolvedPortName,
          port_role: normalizedPortRole,
          fixture_id: fixture.id,
          invite_id: inviteId,
          protect_agency_nomination: effectiveProtectAgencyNomination,
        },
      });
    } catch (repErr) {
      console.warn('[send-pda-invite] Non-blocking reputation sync notice:', repErr);
    }

    const timelineEvent = {
      type: 'PDA_INVITE_SENT',
      at: new Date().toISOString(),
      sent_at: new Date().toISOString(),
      port: resolvedPortName,
      port_role: normalizedPortRole,
      agency_name: primaryAgency.agencyName,
      agency_email: primaryAgency.agencyEmail,
      invite_id: inviteId,
      protect_agency_nomination: effectiveProtectAgencyNomination,
      notes: notes || null,
      vessel_specs: technicalSpecs,
    };

    await pool.query(
      `UPDATE broker_fixtures
       SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
           updated_at = NOW()
       WHERE id = $2;`,
      [JSON.stringify([timelineEvent]), fixture.id]
    );

    const emailHtml = buildPdaEmailHtml({
      lang,
      logoUrl,
      emailSubject,
      agencyGreetingName: primaryAgency.agencyName,
      resolvedPortName,
      operationNameEn,
      operationNameEs,
      normalizedPortRole,
      operationName,
      offerRef,
      commodity,
      quantityMt,
      effectiveLaycan,
      effectiveExpectedRate,
      effectiveEstimatedStayDays,
      effectiveCurrency,
      technicalSpecs,
      notes,
      effectiveProtectAgencyNomination,
      ctaUrl,
    });

    const emailText = buildPdaEmailText({
      lang,
      logoUrl,
      emailSubject,
      agencyGreetingName: primaryAgency.agencyName,
      resolvedPortName,
      operationNameEn,
      operationNameEs,
      normalizedPortRole,
      operationName,
      offerRef,
      commodity,
      quantityMt,
      effectiveLaycan,
      effectiveExpectedRate,
      effectiveEstimatedStayDays,
      effectiveCurrency,
      technicalSpecs,
      notes,
      effectiveProtectAgencyNomination,
      ctaUrl,
    });

    let emailSent = false;
    let emailError: string | null = null;
    let bccSkippedReason: string | null = null;

    if (resendApiKey) {
      try {
        const primaryTo = primaryAgency.agencyEmail.trim();
        const bccCandidates: string[] = [];
        if (shouldSendCopyToBroker && normalizedBrokerEmail) {
          bccCandidates.push(normalizedBrokerEmail);
        }
        if (Array.isArray(inputBccEmails)) bccCandidates.push(...inputBccEmails);
        if (Array.isArray(inputBccEmailsUnderscore)) bccCandidates.push(...inputBccEmailsUnderscore);

        const sanitizedBcc = sanitizeBccList(bccCandidates, [primaryTo]);
        if (bccCandidates.length > 0 && sanitizedBcc.length === 0) {
          bccSkippedReason = 'BCC omitido: contiene dominio de prueba (.local, .test) o coincide con el destinatario.';
        }

        const emailPayload: any = {
          from: resendFromEmail,
          to: [primaryTo],
          subject: emailSubject,
          html: emailHtml,
          text: emailText,
        };

        if (sanitizedBcc.length > 0) {
          emailPayload.bcc = sanitizedBcc;
        }
        if (normalizedBrokerEmail && isRoutableEmail(normalizedBrokerEmail)) {
          emailPayload.reply_to = normalizedBrokerEmail;
        }

        let resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resendApiKey}`,
          },
          body: JSON.stringify(emailPayload),
        });

        // Reintento automático sin BCC si Resend rechaza la llamada con BCC
        if (!resendRes.ok && emailPayload.bcc && emailPayload.bcc.length > 0) {
          const firstErr = await resendRes.json().catch(() => ({}));
          console.warn('[send-pda-invite] Initial Resend dispatch with BCC failed, retrying without BCC:', firstErr);
          bccSkippedReason = `Copia BCC omitida tras rechazo de Resend: ${firstErr.message || resendRes.statusText}`;

          delete emailPayload.bcc;
          resendRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${resendApiKey}`,
            },
            body: JSON.stringify(emailPayload),
          });
        }

        if (resendRes.ok) {
          emailSent = true;
        } else {
          const resendErrData = await resendRes.json().catch(() => ({}));
          emailError = resendErrData.message || `Error HTTP ${resendRes.status} al enviar correo con Resend.`;
          console.warn('[send-pda-invite] Resend dispatch notice:', emailError);
        }
      } catch (e: any) {
        emailError = e.message || 'Excepción de red al conectar con la API de Resend.';
        console.warn('[send-pda-invite] Resend network error:', e);
      }
    } else {
      emailError = 'RESEND_API_KEY no configurada en variables de entorno.';
    }

    const brokerCopySent = Boolean(emailSent && shouldSendCopyToBroker && normalizedBrokerEmail);
    return Response.json(
      {
        ok: true,
        invite_url: ctaUrl,
        pda_cta_url: ctaUrl,
        email_sent: emailSent,
        warning: emailError || undefined,
        email_error: emailError,
        invite_id: inviteId,
        fixture_id: fixture.id,
        email_subject: emailSubject,
        email_html: emailHtml,
        email_text: emailText,
        lang,
        sent_count: emailSent ? 1 : 0,
        sentCount: emailSent ? 1 : 0,
        failed_count: emailSent ? 0 : 1,
        failedCount: emailSent ? 0 : 1,
        broker_copy_sent: brokerCopySent,
        broker_copy_email: normalizedBrokerEmail || null,
        bcc_skipped_reason: bccSkippedReason || undefined,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[send-pda-invite] Unexpected error:', err);
    return Response.json(
      { ok: false, error: err.message || 'Error interno al generar solicitud de PDA.' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
