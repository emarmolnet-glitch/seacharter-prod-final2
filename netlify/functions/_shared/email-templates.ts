/**
 * Centralized Trilingual Maritime Email Templates Helper (ES / EN / FR)
 * SeaCharter Core PRO · Phase 3 Trilingual Magic Links & Transactional Emails
 * Strictly adheres to professional maritime French and preserves international standards.
 */

export type MaritimeLang = 'es' | 'en' | 'fr';

export function normalizeLanguageCode(code: unknown): MaritimeLang {
  if (typeof code === 'string') {
    const clean = code.trim().toLowerCase();
    if (clean.startsWith('fr')) return 'fr';
    if (clean.startsWith('en')) return 'en';
  }
  return 'es';
}

export function appendLangToUrl(rawUrl: string, lang: MaritimeLang | string = 'es'): string {
  const cleanLang = normalizeLanguageCode(lang);
  if (!rawUrl) return rawUrl;
  try {
    const isAbsolute = rawUrl.startsWith('http://') || rawUrl.startsWith('https://');
    const urlObj = new URL(rawUrl, 'https://seacharter.app');
    urlObj.searchParams.set('lang', cleanLang);
    return isAbsolute
      ? urlObj.toString()
      : `${urlObj.pathname}${urlObj.search}${urlObj.hash}`;
  } catch {
    const cleanUrl = rawUrl.replace(/([?&])lang=[^&#]*/gi, '$1').replace(/[?&]$/, '');
    const separator = cleanUrl.includes('?') ? '&' : '?';
    return `${cleanUrl}${separator}lang=${cleanLang}`;
  }
}

export function escapeHtml(str: unknown): string {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmailTemplateResult {
  subject: string;
  html: string;
  text: string;
  ctaText: string;
  ctaUrl: string;
}

export interface BrokerContactInfo {
  companyName?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
}

function renderBrokerCardHtml(broker: BrokerContactInfo = {}, lang: MaritimeLang): string {
  if (!broker.companyName && !broker.contactName && !broker.email && !broker.phone) {
    return '';
  }

  const titles = {
    es: { header: 'Bróker Marítimo Asignado', company: 'Compañía:', contact: 'Contacto:', email: 'Email:', phone: 'Teléfono:' },
    en: { header: 'Assigned Maritime Broker', company: 'Company:', contact: 'Contact:', email: 'Email:', phone: 'Phone:' },
    fr: { header: 'Courtier Maritime Assigné', company: 'Société :', contact: 'Contact :', email: 'Courriel :', phone: 'Téléphone :' },
  };
  const t = titles[lang] || titles.es;

  return `
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px 18px; margin-bottom: 20px;">
    <tr>
      <td colspan="2" style="font-size: 11px; font-weight: 700; color: #1E40AF; text-transform: uppercase; padding-bottom: 6px;">
        ${escapeHtml(t.header)}
      </td>
    </tr>
    ${broker.companyName ? `
    <tr>
      <td style="font-size: 12px; color: #64748B; width: 35%; padding: 2px 0;">${escapeHtml(t.company)}</td>
      <td style="font-size: 12px; color: #0F172A; font-weight: 600; padding: 2px 0;">${escapeHtml(broker.companyName)}</td>
    </tr>` : ''}
    ${broker.contactName ? `
    <tr>
      <td style="font-size: 12px; color: #64748B; width: 35%; padding: 2px 0;">${escapeHtml(t.contact)}</td>
      <td style="font-size: 12px; color: #0F172A; font-weight: 600; padding: 2px 0;">${escapeHtml(broker.contactName)}</td>
    </tr>` : ''}
    ${broker.email ? `
    <tr>
      <td style="font-size: 12px; color: #64748B; width: 35%; padding: 2px 0;">${escapeHtml(t.email)}</td>
      <td style="font-size: 12px; color: #0F172A; font-weight: 600; padding: 2px 0;"><a href="mailto:${escapeHtml(broker.email)}" style="color: #1E40AF; text-decoration: underline;">${escapeHtml(broker.email)}</a></td>
    </tr>` : ''}
    ${broker.phone ? `
    <tr>
      <td style="font-size: 12px; color: #64748B; width: 35%; padding: 2px 0;">${escapeHtml(t.phone)}</td>
      <td style="font-size: 12px; color: #0F172A; font-weight: 600; padding: 2px 0;">${escapeHtml(broker.phone)}</td>
    </tr>` : ''}
  </table>`.trim();
}

function renderCorporateFooterHtml(lang: MaritimeLang): string {
  const footers = {
    es: '© SeaCharter Core PRO · Sistema de Inteligencia y Fletamento Marítimo',
    en: '© SeaCharter Core PRO · Maritime Intelligence & Chartering System',
    fr: '© SeaCharter Core PRO · Système d\'Intelligence et d\'Affrètement Maritime',
  };
  return `
  <tr>
    <td style="background-color: #0B1F3A; padding: 16px 32px; text-align: center; border-top: 1px solid #1E293B;">
      <p style="color: #64748B; font-size: 11px; margin: 0;">
        ${escapeHtml(footers[lang] || footers.es)}
      </p>
    </td>
  </tr>`.trim();
}

// -----------------------------------------------------------------------------
// 1. OWNER_RECAP_DRAFT
// -----------------------------------------------------------------------------
export interface OwnerRecapEmailParams {
  ownerName?: string | null;
  offerRef: string;
  loadPort: string;
  dischargePort: string;
  commodity: string;
  quantityMt?: number | null;
  effectiveLaycan: string;
  effectiveTerms: string;
  agreedRateUsd?: number | null;
  effectiveRateBasis?: string;
  effectiveVesselName?: string | null;
  effectiveVesselImo?: string | null;
  recapNotes?: string | null;
  mandateVerified?: boolean;
  ctaUrl: string;
  brokerContact?: BrokerContactInfo;
  lang?: MaritimeLang;
}

export function buildOwnerRecapEmail(params: OwnerRecapEmailParams): EmailTemplateResult {
  const lang = normalizeLanguageCode(params.lang);
  const ownerName = (params.ownerName || '').trim() || (lang === 'en' ? 'Shipowner / Operator' : (lang === 'fr' ? 'Armateur / Opérateur' : 'Armador / Operador'));
  const offerRef = params.offerRef;
  const loadPort = params.loadPort;
  const dischargePort = params.dischargePort;
  const commodity = params.commodity;
  const quantityMt = params.quantityMt != null ? Number(params.quantityMt) : null;
  const effectiveLaycan = params.effectiveLaycan;
  const effectiveTerms = params.effectiveTerms;
  const agreedRateUsd = params.agreedRateUsd != null ? Number(params.agreedRateUsd) : null;
  const ctaUrl = appendLangToUrl(params.ctaUrl, lang);
  const mandateVerified = params.mandateVerified !== false;

  const rateBasisLabels = {
    LUMPSUM: 'Lumpsum',
    TCE_DAY: lang === 'en' ? 'Day' : (lang === 'fr' ? 'Jour' : 'Día'),
    PER_MT: 'MT',
  };
  const rateBasis = (rateBasisLabels as any)[params.effectiveRateBasis || 'PER_MT'] || 'MT';

  const t = {
    es: {
      subject: `Borrador de Fixture Recap: ${offerRef} (${loadPort} ➔ ${dischargePort}) · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Borrador de Fixture Recap para Armador',
      salutation: `Estimado/a ${ownerName},`,
      intro: `Le transmitimos a continuación los términos acordados del borrador de <strong style="color: #0B1F3A;">Fixture Recap (${escapeHtml(offerRef)})</strong> para su revisión formal y nominación del buque designado para la operación:`,
      lblRef: 'Referencia:',
      lblRoute: 'Ruta:',
      lblCommodity: 'Mercancía:',
      lblVolume: 'Volumen:',
      lblLaycan: 'Laycan:',
      lblTerms: 'Términos:',
      lblRate: 'Tarifa Acordada:',
      lblVessel: 'Buque Actual / IMO:',
      lblNotes: 'Notas del Bróker:',
      asAgreed: 'A convenir',
      mandateNotice: '<strong>Aviso — Operación sin mandato adjunto verificado:</strong> la cotización se tramita sin mandato documental acreditado por decisión del solicitante. Como armador, conserva plena facultad para exigir respaldo adicional o rechazar la operativa o el acuerdo incluso en el último momento.',
      cta: 'Revisar Borrador de Recap y Nominar Buque ➔',
      zeroLeak: '<strong>Seguridad y Confidencialidad (Zero-Leak):</strong> Los datos del fletador y las condiciones operativas se gestionan bajo estricto protocolo de doble ciego. Todas las comunicaciones y nominaciones se canalizan a través de su Bróker asignado.',
    },
    en: {
      subject: `Draft Fixture Recap: ${offerRef} (${loadPort} ➔ ${dischargePort}) · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Draft Fixture Recap for Shipowner',
      salutation: `Dear ${ownerName},`,
      intro: `We hereby transmit the agreed terms of the draft <strong style="color: #0B1F3A;">Fixture Recap (${escapeHtml(offerRef)})</strong> for your formal review and nomination of the designated vessel for this operation:`,
      lblRef: 'Reference:',
      lblRoute: 'Route:',
      lblCommodity: 'Commodity:',
      lblVolume: 'Volume:',
      lblLaycan: 'Laycan:',
      lblTerms: 'Terms:',
      lblRate: 'Agreed Rate:',
      lblVessel: 'Current Vessel / IMO:',
      lblNotes: 'Broker Notes:',
      asAgreed: 'TBN / As agreed',
      mandateNotice: '<strong>Notice — Operation without verified attached mandate:</strong> the quotation is processed without accredited documentary mandate at the applicant\'s election. As a shipowner, you retain full discretion to request additional backing or decline the operation or agreement even at the last moment.',
      cta: 'Review Draft Recap & Nominate Vessel ➔',
      zeroLeak: '<strong>Security & Confidentiality (Zero-Leak):</strong> Charterer details and operational terms are governed by strict double-blind protocol. All communications and nominations are routed via your assigned Broker.',
    },
    fr: {
      subject: `Projet de Fixture Recap: ${offerRef} (${loadPort} ➔ ${dischargePort}) · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Projet de Fixture Recap pour Armateur',
      salutation: `Cher/Chère ${ownerName},`,
      intro: `Nous vous transmettons ci-après les termes convenus du projet de <strong style="color: #0B1F3A;">Fixture Recap (${escapeHtml(offerRef)})</strong> pour votre examen formel et la nomination du navire désigné pour l'opération :`,
      lblRef: 'Référence :',
      lblRoute: 'Route :',
      lblCommodity: 'Marchandise :',
      lblVolume: 'Volume :',
      lblLaycan: 'Laycan :',
      lblTerms: 'Conditions :',
      lblRate: 'Taux Convenu :',
      lblVessel: 'Navire Actuel / IMO :',
      lblNotes: 'Notes du Courtier :',
      asAgreed: 'À convenir',
      mandateNotice: '<strong>Avis — Opération sans mandat documentaire vérifié :</strong> la cotation est traitée sans mandat documentaire accrédité par décision du demandeur. En tant qu\'armateur, vous conservez la pleine faculté d\'exiger des garanties complémentaires ou de refuser l\'opération ou l\'accord même au dernier moment.',
      cta: 'Examiner le Projet de Recap et Nommer le Navire ➔',
      zeroLeak: '<strong>Sécurité et Confidentialité (Zero-Leak) :</strong> Les données de l\'affréteur et les conditions opérationnelles sont gérées sous un strict protocole en double aveugle. Toutes les communications et nominations sont canalisées par votre Courtier assigné.',
    },
  }[lang];

  const volumeDisplay = quantityMt ? `${quantityMt.toLocaleString()} MT` : t.asAgreed;
  const vesselDisplay = `${params.effectiveVesselName || 'TBN'}${params.effectiveVesselImo ? ' (IMO ' + params.effectiveVesselImo + ')' : ''}`;

  const html = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                ${escapeHtml(t.eyebrow)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                ${escapeHtml(t.salutation)}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                ${t.intro}
              </p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblRef)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(offerRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblRoute)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(loadPort)} ➔ ${escapeHtml(dischargePort)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblCommodity)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(commodity)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblVolume)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(volumeDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblLaycan)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveLaycan)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblTerms)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveTerms)}</td>
                </tr>
                ${agreedRateUsd != null ? `
                <tr>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #1E293B; font-weight: 700; text-transform: uppercase;">${escapeHtml(t.lblRate)}</td>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 18px; color: #047857; font-weight: 800; text-align: right; font-family: monospace;">
                    $${escapeHtml(agreedRateUsd.toFixed(2))} <span style="font-size: 11px; color: #475569; font-weight: 700;">/ ${escapeHtml(rateBasis)}</span>
                  </td>
                </tr>` : ''}
                ${(params.effectiveVesselName || params.effectiveVesselImo) ? `
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblVessel)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(vesselDisplay)}</td>
                </tr>` : ''}
                ${params.recapNotes ? `
                <tr>
                  <td colspan="2" style="padding-top: 12px; border-top: 1px dashed #CBD5E1; font-size: 12px; color: #475569; font-style: italic;">
                    <strong>${escapeHtml(t.lblNotes)}</strong> ${escapeHtml(params.recapNotes)}
                  </td>
                </tr>` : ''}
              </table>

              ${!mandateVerified ? `
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #FFFBEB; border: 1px solid #F59E0B; border-radius: 8px; margin: 0 auto 20px auto;">
                <tr>
                  <td style="padding: 14px 18px; font-size: 13px; line-height: 1.5; color: #92400E;">
                    ${t.mandateNotice}
                  </td>
                </tr>
              </table>` : ''}

              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 24px auto;">
                <tr>
                  <td align="center" bgcolor="#1E40AF" style="background-color:#1E40AF; border-radius:8px; padding:14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px;">
                      ${escapeHtml(t.cta)}
                    </a>
                  </td>
                </tr>
              </table>

              ${renderBrokerCardHtml(params.brokerContact, lang)}

              <div style="border-top: 1px solid #E2E8F0; padding-top: 18px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  ${t.zeroLeak}
                </p>
              </div>
            </td>
          </tr>
          ${renderCorporateFooterHtml(lang)}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = `
${t.subject}
------------------------------------------------------------
${t.salutation}

${t.intro.replace(/<[^>]+>/g, '')}

- ${t.lblRef} ${offerRef}
- ${t.lblRoute} ${loadPort} -> ${dischargePort}
- ${t.lblCommodity} ${commodity}
- ${t.lblVolume} ${volumeDisplay}
- ${t.lblLaycan} ${effectiveLaycan}
- ${t.lblTerms} ${effectiveTerms}
${agreedRateUsd != null ? `- ${t.lblRate} $${agreedRateUsd.toFixed(2)} / ${rateBasis}` : ''}
${params.effectiveVesselName ? `- ${t.lblVessel} ${vesselDisplay}` : ''}
${params.recapNotes ? `- ${t.lblNotes} ${params.recapNotes}` : ''}

${t.cta}:
${ctaUrl}

${!mandateVerified ? t.mandateNotice.replace(/<[^>]+>/g, '') + '\n' : ''}
${t.zeroLeak.replace(/<[^>]+>/g, '')}
`.trim();

  return { subject: t.subject, html, text, ctaText: t.cta, ctaUrl };
}

// -----------------------------------------------------------------------------
// 2. CLIENT_OFFER
// -----------------------------------------------------------------------------
export interface ClientOfferEmailParams {
  clientName?: string | null;
  cargoRef: string;
  loadPort: string;
  dischargePort: string;
  commodity: string;
  quantityMt?: number | null;
  effectiveLaycan: string;
  effectiveTerms: string;
  offerRateUsd?: number | null;
  effectiveRateBasis?: string;
  validityHours?: number;
  notes?: string | null;
  ctaUrl: string;
  brokerContact?: BrokerContactInfo;
  lang?: MaritimeLang;
}

export function buildClientOfferEmail(params: ClientOfferEmailParams): EmailTemplateResult {
  const lang = normalizeLanguageCode(params.lang);
  const clientName = (params.clientName || '').trim() || (lang === 'en' ? 'Charterer / Shipper' : (lang === 'fr' ? 'Affréteur / Chargeur' : 'Fletador / Cargador'));
  const cargoRef = params.cargoRef;
  const loadPort = params.loadPort;
  const dischargePort = params.dischargePort;
  const commodity = params.commodity;
  const quantityMt = params.quantityMt != null ? Number(params.quantityMt) : null;
  const effectiveLaycan = params.effectiveLaycan;
  const effectiveTerms = params.effectiveTerms;
  const offerRateUsd = params.offerRateUsd != null ? Number(params.offerRateUsd) : null;
  const ctaUrl = appendLangToUrl(params.ctaUrl, lang);
  const validityHours = params.validityHours || 48;

  const rateBasis = params.effectiveRateBasis === 'LUMPSUM' ? 'Lumpsum' : 'MT';

  const t = {
    es: {
      subject: `Oferta de Flete Marítimo: ${cargoRef} (${loadPort} ➔ ${dischargePort}) · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Oferta Comercial Ciega para Cargador',
      salutation: `Estimado/a ${clientName},`,
      intro: `Hemos cotizado y reservado una propuesta de flete marítimo competitiva para su requerimiento de carga (<strong style="color: #0B1F3A;">${escapeHtml(cargoRef)}</strong>). A continuación detallamos las condiciones comerciales clave:`,
      lblRef: 'Referencia de Carga:',
      lblRoute: 'Ruta:',
      lblCommodity: 'Mercancía:',
      lblVolume: 'Volumen:',
      lblLaycan: 'Ventana Laycan:',
      lblTerms: 'Términos:',
      lblRate: 'Flete Ofertado:',
      lblValidity: 'Validez:',
      lblNotes: 'Comentarios del Bróker:',
      asAgreed: 'A convenir',
      validityText: `${validityHours} horas / Sujeto a confirmación del armador`,
      cta: 'Acceder a la Bóveda NDA y Responder a la Oferta ➔',
      zeroLeak: '<strong>Garantía Zero-Leak:</strong> La identidad del armador y los datos del buque se mantienen estrictamente confidenciales bajo protocolo de doble ciego hasta el cierre formal (Clean Fixture).',
    },
    en: {
      subject: `Maritime Freight Offer: ${cargoRef} (${loadPort} ➔ ${dischargePort}) · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Blind Commercial Offer for Charterer',
      salutation: `Dear ${clientName},`,
      intro: `We have quoted and secured a competitive ocean freight proposal for your cargo requirement (<strong style="color: #0B1F3A;">${escapeHtml(cargoRef)}</strong>). Key commercial terms are detailed below:`,
      lblRef: 'Cargo Reference:',
      lblRoute: 'Route:',
      lblCommodity: 'Commodity:',
      lblVolume: 'Volume:',
      lblLaycan: 'Laycan Window:',
      lblTerms: 'Terms:',
      lblRate: 'Quoted Freight:',
      lblValidity: 'Validity:',
      lblNotes: 'Broker Comments:',
      asAgreed: 'TBN / As agreed',
      validityText: `${validityHours} hours / Subject to shipowner confirmation`,
      cta: 'Access NDA Vault & Respond to Offer ➔',
      zeroLeak: '<strong>Zero-Leak Guarantee:</strong> Shipowner identity and vessel particulars are kept strictly confidential under double-blind protocol until clean fixture.',
    },
    fr: {
      subject: `Offre de Fret Maritime : ${cargoRef} (${loadPort} ➔ ${dischargePort}) · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Offre Commerciale à l\'Aveugle pour Affréteur',
      salutation: `Cher/Chère ${clientName},`,
      intro: `Nous avons coté et réservé une proposition de fret maritime compétitive pour votre besoin de cargaison (<strong style="color: #0B1F3A;">${escapeHtml(cargoRef)}</strong>). Voici le détail des conditions commerciales clés :`,
      lblRef: 'Référence Cargaison :',
      lblRoute: 'Route :',
      lblCommodity: 'Marchandise :',
      lblVolume: 'Volume :',
      lblLaycan: 'Fenêtre de Laycan :',
      lblTerms: 'Conditions :',
      lblRate: 'Fret Offert :',
      lblValidity: 'Validité :',
      lblNotes: 'Commentaires du Courtier :',
      asAgreed: 'À convenir',
      validityText: `${validityHours} heures / Sous réserve de confirmation de l'armateur`,
      cta: 'Accéder au Dossier NDA et Répondre à l\'Offre ➔',
      zeroLeak: '<strong>Garantie Zero-Leak :</strong> L\'identité de l\'armateur et les détails du navire restent strictement confidentiels sous protocole en double aveugle jusqu\'à la conclusion formelle (Clean Fixture).',
    },
  }[lang];

  const volumeDisplay = quantityMt ? `${quantityMt.toLocaleString()} MT` : t.asAgreed;

  const html = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                ${escapeHtml(t.eyebrow)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                ${escapeHtml(t.salutation)}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                ${t.intro}
              </p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblRef)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(cargoRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblRoute)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(loadPort)} ➔ ${escapeHtml(dischargePort)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblCommodity)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(commodity)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblVolume)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(volumeDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblLaycan)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveLaycan)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblTerms)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveTerms)}</td>
                </tr>
                ${offerRateUsd != null ? `
                <tr>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #1E293B; font-weight: 700; text-transform: uppercase;">${escapeHtml(t.lblRate)}</td>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 18px; color: #047857; font-weight: 800; text-align: right; font-family: monospace;">
                    $${escapeHtml(offerRateUsd.toFixed(2))} <span style="font-size: 11px; color: #475569; font-weight: 700;">/ ${escapeHtml(rateBasis)}</span>
                  </td>
                </tr>` : ''}
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblValidity)}</td>
                  <td style="padding: 6px 0; font-size: 12px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(t.validityText)}</td>
                </tr>
                ${params.notes ? `
                <tr>
                  <td colspan="2" style="padding-top: 12px; border-top: 1px dashed #CBD5E1; font-size: 12px; color: #475569; font-style: italic;">
                    <strong>${escapeHtml(t.lblNotes)}</strong> ${escapeHtml(params.notes)}
                  </td>
                </tr>` : ''}
              </table>

              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 24px auto;">
                <tr>
                  <td align="center" bgcolor="#1E40AF" style="background-color:#1E40AF; border-radius:8px; padding:14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px;">
                      ${escapeHtml(t.cta)}
                    </a>
                  </td>
                </tr>
              </table>

              ${renderBrokerCardHtml(params.brokerContact, lang)}

              <div style="border-top: 1px solid #E2E8F0; padding-top: 18px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  ${t.zeroLeak}
                </p>
              </div>
            </td>
          </tr>
          ${renderCorporateFooterHtml(lang)}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = `
${t.subject}
------------------------------------------------------------
${t.salutation}

${t.intro.replace(/<[^>]+>/g, '')}

- ${t.lblRef} ${cargoRef}
- ${t.lblRoute} ${loadPort} -> ${dischargePort}
- ${t.lblCommodity} ${commodity}
- ${t.lblVolume} ${volumeDisplay}
- ${t.lblLaycan} ${effectiveLaycan}
- ${t.lblTerms} ${effectiveTerms}
${offerRateUsd != null ? `- ${t.lblRate} $${offerRateUsd.toFixed(2)} / ${rateBasis}` : ''}
- ${t.lblValidity} ${t.validityText}
${params.notes ? `- ${t.lblNotes} ${params.notes}` : ''}

${t.cta}:
${ctaUrl}

${t.zeroLeak.replace(/<[^>]+>/g, '')}
`.trim();

  return { subject: t.subject, html, text, ctaText: t.cta, ctaUrl };
}

// -----------------------------------------------------------------------------
// 3. FINAL_RECAP
// -----------------------------------------------------------------------------
export interface FinalRecapEmailParams {
  clientName?: string | null;
  offerRef: string;
  loadPort: string;
  dischargePort: string;
  commodity: string;
  quantityMt?: number | null;
  effectiveLaycan: string;
  effectiveTerms: string;
  agreedRateUsd?: number | null;
  effectiveRateBasis?: string;
  effectiveVesselName: string;
  effectiveVesselImo?: string | null;
  vesselDwt?: number | null;
  vesselFlag?: string | null;
  vesselYearBuilt?: number | null;
  recapNotes?: string | null;
  ctaUrl: string;
  brokerContact?: BrokerContactInfo;
  lang?: MaritimeLang;
}

export function buildFinalRecapEmail(params: FinalRecapEmailParams): EmailTemplateResult {
  const lang = normalizeLanguageCode(params.lang);
  const clientName = (params.clientName || '').trim() || (lang === 'en' ? 'Charterer / Client' : (lang === 'fr' ? 'Affréteur / Client' : 'Fletador / Cliente'));
  const offerRef = params.offerRef;
  const loadPort = params.loadPort;
  const dischargePort = params.dischargePort;
  const commodity = params.commodity;
  const quantityMt = params.quantityMt != null ? Number(params.quantityMt) : null;
  const effectiveLaycan = params.effectiveLaycan;
  const effectiveTerms = params.effectiveTerms;
  const agreedRateUsd = params.agreedRateUsd != null ? Number(params.agreedRateUsd) : null;
  const vesselName = params.effectiveVesselName || 'TBN';
  const ctaUrl = appendLangToUrl(params.ctaUrl, lang);

  const rateBasis = params.effectiveRateBasis === 'LUMPSUM' ? 'Lumpsum' : 'MT';

  const t = {
    es: {
      subject: `Fixture Recap Definitivo · Buque Nominado: ${vesselName} · ${offerRef} · ${loadPort} ➔ ${dischargePort}`,
      eyebrow: 'Chartering Desk · Fixture Recap Definitivo y Nominación de Buque',
      salutation: `Estimado/a ${clientName},`,
      intro: `Nos complace confirmarle que el armador ha revisado y aceptado formalmente los términos del fletamento, procediendo a la nominación formal del buque designado para la operación:`,
      lblRef: 'Referencia:',
      lblVessel: 'Buque Nominado:',
      lblDwtFlag: 'DWT / Bandera:',
      lblBuiltImo: 'Año Construcción / IMO:',
      lblRoute: 'Ruta:',
      lblCommodity: 'Mercancía:',
      lblVolume: 'Volumen:',
      lblLaycan: 'Laycan Acordado:',
      lblTerms: 'Términos:',
      lblRate: 'Tarifa Acordada:',
      lblNotes: 'Notas Operativas:',
      asAgreed: 'A convenir',
      cta: 'Abrir Deal Room y Ver Fixture Recap Completo ➔',
      zeroLeak: '<strong>Operativa Zero-Leak en curso:</strong> La nominación del buque y los datos técnicos quedan formalmente confirmados en su expediente. Contacte con su Bróker para coordinar la emisión de la Charte-partie (C/P BIMCO GENCON).',
    },
    en: {
      subject: `Definitive Fixture Recap · Nominated Vessel: ${vesselName} · ${offerRef} · ${loadPort} ➔ ${dischargePort}`,
      eyebrow: 'Chartering Desk · Definitive Fixture Recap & Vessel Nomination',
      salutation: `Dear ${clientName},`,
      intro: `We are pleased to confirm that the shipowner has formally reviewed and accepted the chartering terms, proceeding with the formal nomination of the designated vessel for this operation:`,
      lblRef: 'Reference:',
      lblVessel: 'Nominated Vessel:',
      lblDwtFlag: 'DWT / Flag:',
      lblBuiltImo: 'Built / IMO:',
      lblRoute: 'Route:',
      lblCommodity: 'Commodity:',
      lblVolume: 'Volume:',
      lblLaycan: 'Agreed Laycan:',
      lblTerms: 'Terms:',
      lblRate: 'Agreed Rate:',
      lblNotes: 'Operational Notes:',
      asAgreed: 'TBN / As agreed',
      cta: 'Open Deal Room & View Full Fixture Recap ➔',
      zeroLeak: '<strong>Live Zero-Leak Operation:</strong> Vessel nomination and technical particulars are formally confirmed in your file. Please liaise with your assigned Broker to coordinate issuance of the Charter Party (C/P BIMCO GENCON).',
    },
    fr: {
      subject: `Fixture Recap Définitif · Navire Nommé : ${vesselName} · ${offerRef} · ${loadPort} ➔ ${dischargePort}`,
      eyebrow: 'Chartering Desk · Fixture Recap Définitif et Nomination de Navire',
      salutation: `Cher/Chère ${clientName},`,
      intro: `Nous avons le plaisir de vous confirmer que l'armateur a formellement examiné et accepté les conditions d'affrètement, en procédant à la nomination formelle du navire désigné pour l'opération :`,
      lblRef: 'Référence :',
      lblVessel: 'Navire Nommé :',
      lblDwtFlag: 'DWT / Pavillon :',
      lblBuiltImo: 'Année de Construction / IMO :',
      lblRoute: 'Route :',
      lblCommodity: 'Marchandise :',
      lblVolume: 'Volume :',
      lblLaycan: 'Laycan Convenu :',
      lblTerms: 'Conditions :',
      lblRate: 'Taux Convenu :',
      lblNotes: 'Notes Opérationnelles :',
      asAgreed: 'À convenir',
      cta: 'Ouvrir la Deal Room et Voir le Fixture Recap Complet ➔',
      zeroLeak: '<strong>Opération Zero-Leak en cours :</strong> La nomination du navire et les détails techniques sont formellement confirmés dans votre dossier. Contactez votre Courtier pour coordonner l\'émission de la Charte-partie (C/P BIMCO GENCON).',
    },
  }[lang];

  const volumeDisplay = quantityMt ? `${quantityMt.toLocaleString()} MT` : t.asAgreed;
  const dwtFlagDisplay = `${params.vesselDwt ? params.vesselDwt.toLocaleString() + ' DWT' : 'DWT TBN'}${params.vesselFlag ? ' · ' + params.vesselFlag : ''}`;
  const builtImoDisplay = `${params.vesselYearBuilt || 'TBN'}${params.effectiveVesselImo ? ' · IMO ' + params.effectiveVesselImo : ''}`;

  const html = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                ${escapeHtml(t.eyebrow)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                ${escapeHtml(t.salutation)}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                ${t.intro}
              </p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblRef)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(offerRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #1E40AF; font-weight: 700; text-transform: uppercase;">${escapeHtml(t.lblVessel)}</td>
                  <td style="padding: 6px 0; font-size: 15px; color: #1E40AF; font-weight: 800; text-align: right;">${escapeHtml(vesselName)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblDwtFlag)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(dwtFlagDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblBuiltImo)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(builtImoDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblRoute)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(loadPort)} ➔ ${escapeHtml(dischargePort)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblCommodity)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(commodity)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblVolume)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(volumeDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblLaycan)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveLaycan)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">${escapeHtml(t.lblTerms)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveTerms)}</td>
                </tr>
                ${agreedRateUsd != null ? `
                <tr>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #1E293B; font-weight: 700; text-transform: uppercase;">${escapeHtml(t.lblRate)}</td>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 18px; color: #047857; font-weight: 800; text-align: right; font-family: monospace;">
                    $${escapeHtml(agreedRateUsd.toFixed(2))} <span style="font-size: 11px; color: #475569; font-weight: 700;">/ ${escapeHtml(rateBasis)}</span>
                  </td>
                </tr>` : ''}
                ${params.recapNotes ? `
                <tr>
                  <td colspan="2" style="padding-top: 12px; border-top: 1px dashed #CBD5E1; font-size: 12px; color: #475569; font-style: italic;">
                    <strong>${escapeHtml(t.lblNotes)}</strong> ${escapeHtml(params.recapNotes)}
                  </td>
                </tr>` : ''}
              </table>

              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 24px auto;">
                <tr>
                  <td align="center" bgcolor="#1E40AF" style="background-color:#1E40AF; border-radius:8px; padding:14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px;">
                      ${escapeHtml(t.cta)}
                    </a>
                  </td>
                </tr>
              </table>

              ${renderBrokerCardHtml(params.brokerContact, lang)}

              <div style="border-top: 1px solid #E2E8F0; padding-top: 18px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  ${t.zeroLeak}
                </p>
              </div>
            </td>
          </tr>
          ${renderCorporateFooterHtml(lang)}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = `
${t.subject}
------------------------------------------------------------
${t.salutation}

${t.intro.replace(/<[^>]+>/g, '')}

- ${t.lblRef} ${offerRef}
- ${t.lblVessel} ${vesselName} (${dwtFlagDisplay}, ${builtImoDisplay})
- ${t.lblRoute} ${loadPort} -> ${dischargePort}
- ${t.lblCommodity} ${commodity}
- ${t.lblVolume} ${volumeDisplay}
- ${t.lblLaycan} ${effectiveLaycan}
- ${t.lblTerms} ${effectiveTerms}
${agreedRateUsd != null ? `- ${t.lblRate} $${agreedRateUsd.toFixed(2)} / ${rateBasis}` : ''}
${params.recapNotes ? `- ${t.lblNotes} ${params.recapNotes}` : ''}

${t.cta}:
${ctaUrl}

${t.zeroLeak.replace(/<[^>]+>/g, '')}
`.trim();

  return { subject: t.subject, html, text, ctaText: t.cta, ctaUrl };
}

// -----------------------------------------------------------------------------
// 4. PDA_INVITE
// -----------------------------------------------------------------------------
export interface PdaInviteEmailParams {
  agencyGreetingName?: string | null;
  fixtureRef: string;
  portRole: string;
  portName: string;
  operationName?: string;
  isDischarge?: boolean;
  commodity: string;
  quantityMt?: number | null;
  effectiveLaycan: string;
  effectiveExpectedRate?: number;
  effectiveEstimatedStayDays?: number;
  requestedCurrency?: string;
  vesselName?: string;
  vesselType?: string;
  vesselImo?: string;
  vesselDwt?: number | null;
  vesselGt?: number | null;
  vesselNrt?: number | null;
  vesselLoa?: number | null;
  vesselBeam?: number | null;
  vesselDraft?: number | null;
  notes?: string | null;
  protectAgencyNomination?: boolean;
  ctaUrl: string;
  lang?: MaritimeLang;
}

export function buildPdaInviteEmail(params: PdaInviteEmailParams): EmailTemplateResult {
  const lang = normalizeLanguageCode(params.lang);
  const agencyName = (params.agencyGreetingName || '').trim() || (lang === 'en' ? 'Port Agency' : (lang === 'fr' ? 'Agence Consignataire' : 'Agencia Consignataria'));
  const portName = params.portName || 'Port';
  const portRole = params.portRole || 'POL';
  const fixtureRef = params.fixtureRef || 'SC-REF';
  const ctaUrl = appendLangToUrl(params.ctaUrl, lang);
  const currency = params.requestedCurrency || 'USD';

  const t = {
    es: {
      subject: `Solicitud de Cotización Proforma PDA · ${portName} (${portRole}) · Escala: ${fixtureRef} · SeaCharter Core PRO`,
      eyebrow: `Chartering Desk · Solicitud Proforma de Costes Portuarios (PDA) · ${portName}`,
      salutation: `Estimados/as Sres./Sras. de ${agencyName},`,
      intro: `En nombre del fletador y armador de la operación de referencia, les solicitamos tengan a bien facilitarnos su mejor <strong>Proforma de Gastos Portuarios (PDA)</strong> para la escala planificada con los siguientes detalles:`,
      lblSecVessel: 'Datos de la Escala y Buque',
      lblRef: 'Referencia:',
      lblPortRole: 'Puerto / Rol:',
      lblOperation: 'Operación:',
      opLoad: 'Carga de Mercancía',
      opDisch: 'Descarga de Mercancía',
      lblCommodity: 'Mercancía:',
      lblVolume: 'Volumen a operar:',
      lblLaycan: 'Ventana Laycan:',
      lblExpectedRate: 'Ritmo previsto:',
      lblEstimatedStay: 'Estancia estimada:',
      lblCurrency: 'Moneda solicitada:',
      lblVesselType: 'Buque / Tipo:',
      lblDwt: 'DWT:',
      lblGt: 'GT:',
      lblNrt: 'NRT:',
      lblLoa: 'Eslora (LOA):',
      lblBeam: 'Manga:',
      lblDraft: 'Calado máximo:',
      lblInstructions: 'Instrucciones de escala:',
      agencyProtTitle: 'Protección de Nominación de Agencia Activa:',
      agencyProtBody: 'Esta solicitud garantiza que su agencia será considerada prioritariamente para la designación formal de agente en caso de cierre de la operación.',
      lblBreakdown: 'Desglose de Costes Portuarios Requerido (PDA)',
      breakdownIntro: 'Rogamos faciliten cotización desglosada que contemple las siguientes partidas:',
      itemPilotage: 'Practicaje (entrada, salida y enmendadas)',
      itemTowage: 'Remolcadores (asistencia y espera)',
      itemMooring: 'Amarre y desamarre',
      itemHarbourDues: 'Tasas portuarias y de arqueo',
      itemFairway: 'Faros, balizamiento y canal',
      itemAgencyFee: 'Honorarios estándar de agencia',
      itemIsps: 'ISPS, seguridad, aduanas y despacho',
      itemMarpol: 'Residuos obligatorios (MARPOL) y sanidad',
      cta: 'COTIZAR PROFORMA PDA →',
      altLink: 'Si tiene dificultades con el botón, copie y pegue el enlace en su navegador:',
      zeroLeakNotice: 'Aviso breve de confidencialidad Zero-Leak: La información operacional y técnica facilitada se transmite bajo confidencialidad estricta y uso exclusivo para la cotización de esta escala.',
      perDay: 'MT/día',
      days: 'días',
      asAgreed: 'A convenir',
    },
    en: {
      subject: `Port Cost Proforma (PDA) Request · ${portName} (${portRole}) · Call: ${fixtureRef} · SeaCharter Core PRO`,
      eyebrow: `Chartering Desk · Port Disbursement Account (PDA) Request · ${portName}`,
      salutation: `Dear ${agencyName},`,
      intro: `On behalf of the chartering principals for the referenced operation, we kindly request your competitive itemized <strong>Proforma Disbursement Account (PDA)</strong> for the planned port call detailed below:`,
      lblSecVessel: 'Port Call & Vessel Particulars',
      lblRef: 'Reference:',
      lblPortRole: 'Port / Role:',
      lblOperation: 'Operation:',
      opLoad: 'Loading of Cargo',
      opDisch: 'Discharge of Cargo',
      lblCommodity: 'Commodity:',
      lblVolume: 'Cargo Quantity:',
      lblLaycan: 'Laycan Window:',
      lblExpectedRate: 'Expected Rate:',
      lblEstimatedStay: 'Estimated Port Stay:',
      lblCurrency: 'Requested Currency:',
      lblVesselType: 'Vessel / Type:',
      lblDwt: 'Summer DWT:',
      lblGt: 'Gross Tonnage (GT):',
      lblNrt: 'Net Tonnage (NRT):',
      lblLoa: 'Length Overall (LOA):',
      lblBeam: 'Beam:',
      lblDraft: 'Max Draft:',
      lblInstructions: 'Port Instructions:',
      agencyProtTitle: 'Agency Nomination Protection Active:',
      agencyProtBody: 'This inquiry ensures your agency is prioritized for the official port appointment upon commercial fixture of this voyage.',
      lblBreakdown: 'Required Cost Breakdown (PDA)',
      breakdownIntro: 'Please provide an itemized quotation covering the following cost items:',
      itemPilotage: 'Pilotage (Inward, outward and shifting)',
      itemTowage: 'Towage (Tugboat assistance and standby)',
      itemMooring: 'Mooring and Unmooring services',
      itemHarbourDues: 'Port / Harbour Dues & Tonnage Taxes',
      itemFairway: 'Lighthouse & Channel / Fairway Dues',
      itemAgencyFee: 'Agency Fee (Standard Agency Fee)',
      itemIsps: 'ISPS, Security, Customs & Clearance Charges',
      itemMarpol: 'Mandatory Port Waste/Garbage (MARPOL) and sanitary dues',
      cta: 'SUBMIT PORT PDA PROFORMA →',
      altLink: 'If you experience issues with the button, copy and paste this direct link into your browser:',
      zeroLeakNotice: 'Zero-Leak Confidentiality Notice: Operational and technical particulars provided are strictly confidential and restricted solely for quoting this port call.',
      perDay: 'MT/day',
      days: 'days',
      asAgreed: 'TBN / As agreed',
    },
    fr: {
      subject: `Demande de Proforma PDA · ${portName} (${portRole}) · Escale : ${fixtureRef} · SeaCharter Core PRO`,
      eyebrow: `Chartering Desk · Demande de Proforma de Débours Portuaires (PDA) · ${portName}`,
      salutation: `Chers Messieurs, Chères Dames de ${agencyName},`,
      intro: `Au nom des commettants de l'opération en référence, nous vous prions de bien vouloir nous transmettre votre meilleure <strong>Proforma de Débours Portuaires (PDA)</strong> détaillée pour l'escale prévue selon les éléments suivants :`,
      lblSecVessel: 'Données de l\'Escale et du Navire',
      lblRef: 'Référence :',
      lblPortRole: 'Port / Rôle :',
      lblOperation: 'Opération :',
      opLoad: 'Chargement de Marchandise',
      opDisch: 'Déchargement de Marchandise',
      lblCommodity: 'Marchandise :',
      lblVolume: 'Volume à traiter :',
      lblLaycan: 'Fenêtre de Laycan :',
      lblExpectedRate: 'Cadence prévue :',
      lblEstimatedStay: 'Séjour estimé :',
      lblCurrency: 'Devise demandée :',
      lblVesselType: 'Navire / Type :',
      lblDwt: 'DWT :',
      lblGt: 'GT :',
      lblNrt: 'NRT :',
      lblLoa: 'Longueur hors-tout (LOA) :',
      lblBeam: 'Largeur (Beam) :',
      lblDraft: 'Tirant d\'eau maximal :',
      lblInstructions: 'Instructions d\'escale :',
      agencyProtTitle: 'Protection de Nomination d\'Agence Active :',
      agencyProtBody: 'Cette demande garantit que votre agence sera considérée en priorité pour la nomination formelle de consignataire lors de la conclusion de l\'opération.',
      lblBreakdown: 'Ventilation des Coûts Portuaires Requise (PDA)',
      breakdownIntro: 'Prière de fournir une cotation détaillée couvrant les postes de dépenses suivants :',
      itemPilotage: 'Pilotage (entrée, sortie et déhalage)',
      itemTowage: 'Remorquage (assistance et attente)',
      itemMooring: 'Lamanage (amarrage et désamarrage)',
      itemHarbourDues: 'Droits de port et taxes de jauge',
      itemFairway: 'Phares, balisage et chenal',
      itemAgencyFee: 'Honoraires d\'agence maritime',
      itemIsps: 'Sûreté ISPS, douane et formalités de clairance',
      itemMarpol: 'Déchets obligatoires (MARPOL) et droits sanitaires',
      cta: 'COTATION PROFORMA PDA →',
      altLink: 'Si le bouton ne s\'affiche pas correctement, copiez et collez ce lien direct dans votre navigateur :',
      zeroLeakNotice: 'Avis de confidentialité Zero-Leak : Les données opérationnelles et techniques transmises relèvent d\'une stricte confidentialité à l\'usage exclusif de la cotation de cette escale.',
      perDay: 'MT/jour',
      days: 'jours',
      asAgreed: 'À convenir',
    },
  }[lang];

  const opLabel = params.isDischarge || params.portRole === 'POD' ? t.opDisch : t.opLoad;
  const quantityDisplay = params.quantityMt ? `${params.quantityMt.toLocaleString()} MT` : t.asAgreed;
  const expectedRateDisplay = params.effectiveExpectedRate ? `${params.effectiveExpectedRate.toLocaleString()} ${t.perDay}` : t.asAgreed;
  const stayDaysDisplay = params.effectiveEstimatedStayDays ? `${params.effectiveEstimatedStayDays} ${t.days}` : t.asAgreed;

  const html = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                ${escapeHtml(t.eyebrow)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                ${escapeHtml(t.salutation)}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                ${t.intro}
              </p>

              <div style="font-size: 11px; font-weight: 700; color: #1E40AF; text-transform: uppercase; margin-bottom: 8px;">
                ${escapeHtml(t.lblSecVessel)}
              </div>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblRef)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(fixtureRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblPortRole)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(portName)} (${escapeHtml(portRole)})</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblOperation)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(opLabel)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblCommodity)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.commodity)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblVolume)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(quantityDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblLaycan)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.effectiveLaycan)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblExpectedRate)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(expectedRateDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblEstimatedStay)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(stayDaysDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblCurrency)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(currency)}</td>
                </tr>
                ${params.vesselName ? `
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblVesselType)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(params.vesselName)} ${params.vesselType ? '· ' + escapeHtml(params.vesselType) : ''}</td>
                </tr>` : ''}
                ${params.vesselDwt ? `
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblDwt)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${Number(params.vesselDwt).toLocaleString()} DWT</td>
                </tr>` : ''}
                ${params.vesselGt ? `
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblGt)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${Number(params.vesselGt).toLocaleString()} GT</td>
                </tr>` : ''}
                ${params.vesselLoa ? `
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblLoa)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${Number(params.vesselLoa).toFixed(1)} m</td>
                </tr>` : ''}
                ${params.vesselDraft ? `
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblDraft)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${Number(params.vesselDraft).toFixed(2)} m</td>
                </tr>` : ''}
                ${params.notes ? `
                <tr>
                  <td colspan="2" style="padding-top: 10px; border-top: 1px dashed #CBD5E1; font-size: 12px; color: #475569;">
                    <strong>${escapeHtml(t.lblInstructions)}</strong> ${escapeHtml(params.notes)}
                  </td>
                </tr>` : ''}
              </table>

              ${params.protectAgencyNomination ? `
              <div style="background-color: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 8px; padding: 12px 16px; margin-bottom: 20px; font-size: 12px; color: #1E40AF;">
                <strong>${escapeHtml(t.agencyProtTitle)}</strong> ${escapeHtml(t.agencyProtBody)}
              </div>` : ''}

              <div style="font-size: 11px; font-weight: 700; color: #1E40AF; text-transform: uppercase; margin-bottom: 8px;">
                ${escapeHtml(t.lblBreakdown)}
              </div>
              <p style="font-size: 12px; color: #475569; margin: 0 0 10px;">${escapeHtml(t.breakdownIntro)}</p>
              <ul style="font-size: 12px; color: #334155; margin: 0 0 24px; padding-left: 20px; line-height: 1.6;">
                <li>${escapeHtml(t.itemPilotage)}</li>
                <li>${escapeHtml(t.itemTowage)}</li>
                <li>${escapeHtml(t.itemMooring)}</li>
                <li>${escapeHtml(t.itemHarbourDues)}</li>
                <li>${escapeHtml(t.itemFairway)}</li>
                <li>${escapeHtml(t.itemAgencyFee)}</li>
                <li>${escapeHtml(t.itemIsps)}</li>
                <li>${escapeHtml(t.itemMarpol)}</li>
              </ul>

              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 20px auto;">
                <tr>
                  <td align="center" bgcolor="#0284C7" style="background-color:#0284C7; border-radius:8px; padding:14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px;">
                      ${escapeHtml(t.cta)}
                    </a>
                  </td>
                </tr>
              </table>

              <div style="border-top: 1px solid #E2E8F0; padding-top: 16px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  ${escapeHtml(t.zeroLeakNotice)}
                </p>
              </div>
            </td>
          </tr>
          ${renderCorporateFooterHtml(lang)}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = `
${t.subject}
------------------------------------------------------------
${t.salutation}

${t.intro.replace(/<[^>]+>/g, '')}

- ${t.lblRef} ${fixtureRef}
- ${t.lblPortRole} ${portName} (${portRole})
- ${t.lblOperation} ${opLabel}
- ${t.lblCommodity} ${params.commodity}
- ${t.lblVolume} ${quantityDisplay}
- ${t.lblLaycan} ${params.effectiveLaycan}
- ${t.lblExpectedRate} ${expectedRateDisplay}
- ${t.lblEstimatedStay} ${stayDaysDisplay}
- ${t.lblCurrency} ${currency}
${params.vesselName ? `- ${t.lblVesselType} ${params.vesselName}` : ''}
${params.notes ? `- ${t.lblInstructions} ${params.notes}` : ''}

${t.cta}:
${ctaUrl}

${params.protectAgencyNomination ? t.agencyProtTitle + ' ' + t.agencyProtBody + '\n' : ''}
${t.zeroLeakNotice}
`.trim();

  return { subject: t.subject, html, text, ctaText: t.cta, ctaUrl };
}

// -----------------------------------------------------------------------------
// 5. CIRCULAR_EMAIL
// -----------------------------------------------------------------------------
export interface CircularEmailParams {
  recipientGreetingName?: string | null;
  reference: string;
  pol: string;
  pod: string;
  cargo: string;
  quantity: string;
  laycan: string;
  loadingTerms: string;
  loadRateDisplay: string;
  dischargeRateDisplay: string;
  freightDisplay: string;
  commissionPct: string | number;
  chartererDisplay: string;
  notes?: string | null;
  ctaUrl: string;
  replyToEmail?: string | null;
  lang?: MaritimeLang;
}

export function buildCircularEmail(params: CircularEmailParams): EmailTemplateResult {
  const lang = normalizeLanguageCode(params.lang);
  const ctaUrl = appendLangToUrl(params.ctaUrl, lang);
  const commPct = params.commissionPct != null ? String(params.commissionPct) : '1.25';

  const t = {
    es: {
      subject: `Orden de Carga Firme: ${params.cargo} (${params.quantity}) · ${params.pol} ➔ ${params.pod} · ${params.laycan} · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Circular Marítima de Carga Firme · SeaCharter Core PRO',
      salutation: params.recipientGreetingName
        ? `Estimados/as Sres./Sras. de ${params.recipientGreetingName},`
        : 'Estimados Armadores y Fletadores de Buques,',
      intro: 'Les remitimos a continuación nuestra orden de carga firme disponible para fijación inmediata en el mercado. Rogamos propongan buques aptos y su mejor cotización de flete:',
      lblTermsCard: 'Orden de Carga Firme / Términos Comerciales',
      lblRef: 'Referencia / Expediente:',
      lblRoute: 'Ruta (POL → POD):',
      lblCargo: 'Mercancía y Embalaje:',
      lblVolume: 'Volumen de Carga:',
      lblLaycan: 'Ventana Laycan:',
      lblTerms: 'Términos de Carga / Descarga:',
      lblLoadRate: 'Ritmo Carga y Plancha POL:',
      lblDischRate: 'Ritmo Descarga y Plancha POD:',
      lblFreight: 'Indicación de Flete:',
      lblComm: 'Comisión:',
      commText: `${commPct}% Comisión Bróker`,
      lblAccount: 'Fletador / Cargador:',
      lblNotes: 'Instrucciones Adicionales:',
      cta: 'ENVIAR BUQUE Y MEJOR FLETE →',
      altLink: 'Si tiene dificultades con el botón, abra este enlace directo en su navegador:',
      zeroLeakNotice: 'Aviso breve de confidencialidad Zero-Leak: Esta orden de carga se transmite de forma confidencial a armadores y operadores verificados. Queda prohibida su recirculación.',
    },
    en: {
      subject: `Firm Cargo Order: ${params.cargo} (${params.quantity}) · ${params.pol} ➔ ${params.pod} · ${params.laycan} · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Firm Cargo Circular · SeaCharter Core PRO',
      salutation: params.recipientGreetingName
        ? `Dear ${params.recipientGreetingName},`
        : 'Dear Shipowners & Tonnage Providers,',
      intro: 'Please find below our firm cargo order available for immediate fixture. We invite your rated vessel proposals and best freight rate ideas:',
      lblTermsCard: 'Firm Cargo Order / Commercial Terms',
      lblRef: 'Reference / Expediente:',
      lblRoute: 'Route (POL → POD):',
      lblCargo: 'Commodity & Packing:',
      lblVolume: 'Cargo Quantity:',
      lblLaycan: 'Laycan Window:',
      lblTerms: 'Loading / Discharge Terms:',
      lblLoadRate: 'Load Rate & Laytime POL:',
      lblDischRate: 'Discharge Rate & Laytime POD:',
      lblFreight: 'Freight Indication:',
      lblComm: 'Commission:',
      commText: `${commPct}% Brokerage Commission`,
      lblAccount: 'Charterer Account:',
      lblNotes: 'Additional Instructions:',
      cta: 'SUBMIT VESSEL & BEST FREIGHT RATE →',
      altLink: 'If you experience issues with the button, open this direct link in your browser:',
      zeroLeakNotice: 'Zero-Leak Confidentiality Notice: This cargo circular is strictly confidential for verified shipowners and tonnage providers. Unauthorized re-circulation is strictly prohibited.',
    },
    fr: {
      subject: `Ordre de Cargaison Ferme : ${params.cargo} (${params.quantity}) · ${params.pol} ➔ ${params.pod} · ${params.laycan} · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Circulaire Maritime de Cargaison Ferme · SeaCharter Core PRO',
      salutation: params.recipientGreetingName
        ? `Chers Messieurs, Chères Dames de ${params.recipientGreetingName},`
        : 'Chers Armateurs et Opérateurs Maritimes,',
      intro: 'Veuillez trouver ci-dessous notre ordre de cargaison ferme disponible pour fixation immédiate sur le marché. Nous vous invitons à proposer vos navires adaptés et votre meilleure offre de fret :',
      lblTermsCard: 'Ordre de Cargaison Ferme / Conditions Commerciales',
      lblRef: 'Référence / Dossier :',
      lblRoute: 'Route (POL → POD) :',
      lblCargo: 'Marchandise et Emballage :',
      lblVolume: 'Volume de Cargaison :',
      lblLaycan: 'Fenêtre de Laycan :',
      lblTerms: 'Conditions de Chargement / Déchargement :',
      lblLoadRate: 'Cadence Chargement et Staries POL :',
      lblDischRate: 'Cadence Déchargement et Staries POD :',
      lblFreight: 'Indication de Fret :',
      lblComm: 'Commission :',
      commText: `${commPct}% Commission Courtage`,
      lblAccount: 'Compte Affréteur :',
      lblNotes: 'Instructions Complémentaires :',
      cta: 'PROPOSER NAVIRE ET MEILLEUR FRET →',
      altLink: 'Si vous rencontrez des difficultés avec le bouton, ouvrez ce lien direct dans votre navigateur :',
      zeroLeakNotice: 'Avis de confidentialité Zero-Leak : Cette circulaire de cargaison est strictement confidentielle et réservée aux armateurs et opérateurs vérifiés. Toute recirculation est interdite.',
    },
  }[lang];

  const html = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                ${escapeHtml(t.eyebrow)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                ${escapeHtml(t.salutation)}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                ${escapeHtml(t.intro)}
              </p>

              <div style="font-size: 11px; font-weight: 700; color: #1E40AF; text-transform: uppercase; margin-bottom: 8px;">
                ${escapeHtml(t.lblTermsCard)}
              </div>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblRef)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(params.reference)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblRoute)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(params.pol)} ➔ ${escapeHtml(params.pod)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblCargo)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.cargo)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblVolume)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.quantity)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblLaycan)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.laycan)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblTerms)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.loadingTerms)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblLoadRate)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.loadRateDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblDischRate)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.dischargeRateDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblFreight)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #047857; font-weight: 800; text-align: right;">${escapeHtml(params.freightDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblComm)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(t.commText)}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblAccount)}</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.chartererDisplay)}</td>
                </tr>
                ${params.notes ? `
                <tr>
                  <td colspan="2" style="padding-top: 10px; border-top: 1px dashed #CBD5E1; font-size: 12px; color: #475569;">
                    <strong>${escapeHtml(t.lblNotes)}</strong> ${escapeHtml(params.notes)}
                  </td>
                </tr>` : ''}
              </table>

              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 20px auto;">
                <tr>
                  <td align="center" bgcolor="#0D9488" style="background-color:#0D9488; border-radius:8px; padding:14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px;">
                      ${escapeHtml(t.cta)}
                    </a>
                  </td>
                </tr>
              </table>

              <div style="border-top: 1px solid #E2E8F0; padding-top: 16px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  ${escapeHtml(t.zeroLeakNotice)}
                </p>
              </div>
            </td>
          </tr>
          ${renderCorporateFooterHtml(lang)}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = `
${t.subject}
------------------------------------------------------------
${t.salutation}

${t.intro}

- ${t.lblRef} ${params.reference}
- ${t.lblRoute} ${params.pol} -> ${params.pod}
- ${t.lblCargo} ${params.cargo}
- ${t.lblVolume} ${params.quantity}
- ${t.lblLaycan} ${params.laycan}
- ${t.lblTerms} ${params.loadingTerms}
- ${t.lblLoadRate} ${params.loadRateDisplay}
- ${t.lblDischRate} ${params.dischargeRateDisplay}
- ${t.lblFreight} ${params.freightDisplay}
- ${t.lblComm} ${t.commText}
- ${t.lblAccount} ${params.chartererDisplay}
${params.notes ? `- ${t.lblNotes} ${params.notes}` : ''}

${t.cta}:
${ctaUrl}

${t.zeroLeakNotice}
`.trim();

  return { subject: t.subject, html, text, ctaText: t.cta, ctaUrl };
}

// -----------------------------------------------------------------------------
// 6. CP_VERIFICATION
// -----------------------------------------------------------------------------
export interface CpVerificationEmailParams {
  recipientRole: 'OWNER' | 'CHARTERER';
  recipientName?: string | null;
  contractRef: string;
  vesselName: string;
  loadPort: string;
  dischargePort: string;
  commodity: string;
  quantityMt?: number | null;
  agreedRateUsd?: number | null;
  rateBasis?: string;
  ctaUrl: string;
  brokerContact?: BrokerContactInfo;
  lang?: MaritimeLang;
}

export function buildCpVerificationEmail(params: CpVerificationEmailParams): EmailTemplateResult {
  const lang = normalizeLanguageCode(params.lang);
  const isOwner = params.recipientRole === 'OWNER';
  const ctaUrl = appendLangToUrl(params.ctaUrl, lang);
  const contractRef = params.contractRef;
  const vesselName = params.vesselName || 'TBN';
  const defaultName = isOwner
    ? (lang === 'en' ? 'Shipowner' : (lang === 'fr' ? 'Armateur' : 'Armador'))
    : (lang === 'en' ? 'Charterer' : (lang === 'fr' ? 'Affréteur' : 'Fletador'));
  const recipientName = (params.recipientName || '').trim() || defaultName;

  const t = {
    es: {
      subject: `Verificación Borrador C/P GENCON 94 · ${contractRef} · ${vesselName}`,
      eyebrow: 'Chartering Desk · Verificación de Borrador de Charte-partie (C/P GENCON 94)',
      salutation: `Estimado/a ${recipientName},`,
      intro: isOwner
        ? `Le transmitimos a continuación el borrador de <strong>Charte-partie (C/P BIMCO GENCON 94)</strong> (${escapeHtml(contractRef)}) para su revisión y verificación formal como Armador:`
        : `Le transmitimos a continuación el borrador de <strong>Charte-partie (C/P BIMCO GENCON 94)</strong> (${escapeHtml(contractRef)}) para su revisión y verificación formal como Fletador:`,
      lblRef: 'Referencia Contrato:',
      lblVessel: 'Buque Designado:',
      lblRoute: 'Ruta:',
      lblCargo: 'Mercancía:',
      lblVolume: 'Volumen:',
      lblRate: 'Flete Acordado:',
      cta: 'Revisar y Verificar Borrador C/P ➔',
      zeroLeak: '<strong>Protocolo de emisión de póliza:</strong> Una vez verificado el clausulado por ambas partes, el documento quedará sellado formalmente para su firma digital en Bóveda Zero-Leak.',
    },
    en: {
      subject: `Verification Draft C/P GENCON 94 · ${contractRef} · ${vesselName}`,
      eyebrow: 'Chartering Desk · Verification of Draft Charter Party (C/P GENCON 94)',
      salutation: `Dear ${recipientName},`,
      intro: isOwner
        ? `We hereby transmit the draft <strong>Charter Party (C/P BIMCO GENCON 94)</strong> (${escapeHtml(contractRef)}) for your formal review and verification as Shipowner:`
        : `We hereby transmit the draft <strong>Charter Party (C/P BIMCO GENCON 94)</strong> (${escapeHtml(contractRef)}) for your formal review and verification as Charterer:`,
      lblRef: 'Contract Reference:',
      lblVessel: 'Designated Vessel:',
      lblRoute: 'Route:',
      lblCargo: 'Commodity:',
      lblVolume: 'Volume:',
      lblRate: 'Agreed Freight:',
      cta: 'Review & Verify Draft C/P ➔',
      zeroLeak: '<strong>Charter Party Issuance Protocol:</strong> Once clauses are verified by both principals, the document will be formally sealed for digital execution in the Zero-Leak Vault.',
    },
    fr: {
      subject: `Vérification Projet C/P GENCON 94 · ${contractRef} · ${vesselName}`,
      eyebrow: 'Chartering Desk · Vérification du Projet de Charte-partie (C/P GENCON 94)',
      salutation: `Cher/Chère ${recipientName},`,
      intro: isOwner
        ? `Nous vous transmettons ci-après le projet de <strong>Charte-partie (C/P BIMCO GENCON 94)</strong> (${escapeHtml(contractRef)}) pour votre examen et vérification formelle en qualité d'Armateur :`
        : `Nous vous transmettons ci-après le projet de <strong>Charte-partie (C/P BIMCO GENCON 94)</strong> (${escapeHtml(contractRef)}) pour votre examen et vérification formelle en qualité d'Affréteur :`,
      lblRef: 'Référence Contrat :',
      lblVessel: 'Navire Désigné :',
      lblRoute: 'Route :',
      lblCargo: 'Marchandise :',
      lblVolume: 'Volume :',
      lblRate: 'Fret Convenu :',
      cta: 'Examiner et Vérifier le Projet de C/P ➔',
      zeroLeak: '<strong>Protocole d\'émission de la charte :</strong> Dès que le clausier aura été vérifié par les deux parties, le document sera formellement scellé pour signature numérique dans le Dossier Zero-Leak.',
    },
  }[lang];

  const volumeDisplay = params.quantityMt ? `${params.quantityMt.toLocaleString()} MT` : 'TBN';
  const rateDisplay = params.agreedRateUsd != null ? `$${params.agreedRateUsd.toFixed(2)} / ${params.rateBasis || 'MT'}` : 'As agreed';

  const html = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                ${escapeHtml(t.eyebrow)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                ${escapeHtml(t.salutation)}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                ${t.intro}
              </p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblRef)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(contractRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblVessel)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #1E40AF; font-weight: 800; text-align: right;">${escapeHtml(vesselName)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblRoute)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.loadPort)} ➔ ${escapeHtml(params.dischargePort)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblCargo)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.commodity)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblVolume)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(volumeDisplay)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblRate)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #047857; font-weight: 700; text-align: right;">${escapeHtml(rateDisplay)}</td>
                </tr>
              </table>

              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 24px auto;">
                <tr>
                  <td align="center" bgcolor="#1E40AF" style="background-color:#1E40AF; border-radius:8px; padding:14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px;">
                      ${escapeHtml(t.cta)}
                    </a>
                  </td>
                </tr>
              </table>

              ${renderBrokerCardHtml(params.brokerContact, lang)}

              <div style="border-top: 1px solid #E2E8F0; padding-top: 18px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  ${t.zeroLeak}
                </p>
              </div>
            </td>
          </tr>
          ${renderCorporateFooterHtml(lang)}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = `
${t.subject}
------------------------------------------------------------
${t.salutation}

${t.intro.replace(/<[^>]+>/g, '')}

- ${t.lblRef} ${contractRef}
- ${t.lblVessel} ${vesselName}
- ${t.lblRoute} ${params.loadPort} -> ${params.dischargePort}
- ${t.lblCargo} ${params.commodity}
- ${t.lblVolume} ${volumeDisplay}
- ${t.lblRate} ${rateDisplay}

${t.cta}:
${ctaUrl}

${t.zeroLeak.replace(/<[^>]+>/g, '')}
`.trim();

  return { subject: t.subject, html, text, ctaText: t.cta, ctaUrl };
}

// -----------------------------------------------------------------------------
// 7. SHARE_PDA_OWNER
// -----------------------------------------------------------------------------
export interface SharePdaOwnerEmailParams {
  ownerName?: string | null;
  fixtureRef: string;
  portRole: string;
  portName: string;
  totalUsd: number;
  currency: string;
  estimatedTurnaroundDays?: number | null;
  visibilityMode: 'BLIND_ZERO_LEAK' | 'FULL_OFFICIAL' | string;
  breakdown?: any;
  notes?: string | null;
  agencyName?: string | null;
  agencyEmail?: string | null;
  contactPhone?: string | null;
  hasPdf?: boolean;
  ctaUrl?: string | null;
  lang?: MaritimeLang;
}

export function buildSharePdaOwnerEmail(params: SharePdaOwnerEmailParams): EmailTemplateResult {
  const lang = normalizeLanguageCode(params.lang);
  const isOfficial = params.visibilityMode === 'FULL_OFFICIAL';
  const totalFormatted = `$${Number(params.totalUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${params.currency}`;
  const ctaUrl = params.ctaUrl ? appendLangToUrl(params.ctaUrl, lang) : '';

  const t = {
    es: {
      subject: `Proforma de Costes Portuarios (PDA) · ${params.portName} (${params.portRole}) · Expediente ${params.fixtureRef} · SeaCharter Core PRO`,
      eyebrow: 'SeaCharter Core PRO · Brokerage Desk',
      title: 'Proforma de Costes Portuarios (PDA)',
      fileRef: `Expediente: ${params.fixtureRef} · Escala ${params.portRole}`,
      badgeOfficial: 'PROFORMA OFICIAL DE AGENCIA CONSIGNATARIA (PDF ADJUNTO)',
      badgeBlind: 'MODO CIEGO ZERO-LEAK · ESTIMACIÓN PROTEGIDA',
      salutation: `Estimado/a ${params.ownerName || 'Armador'},`,
      intro: isOfficial
        ? `Le facilitamos a continuación el desglose de costes portuarios proforma (PDA) oficial (se adjunta en formato PDF) para la escala de su buque en <strong>${escapeHtml(params.portName)}</strong> (${escapeHtml(params.portRole)}):`
        : `Le facilitamos a continuación el desglose de costes portuarios proforma (PDA) estimado en Modo Ciego Zero-Leak para la escala de su buque en <strong>${escapeHtml(params.portName)}</strong> (${escapeHtml(params.portRole)}):`,
      totalLabel: 'Total Proforma PDA Estimado:',
      breakdownTitle: 'Desglose de Partidas Principales',
      lblPortDues: 'Tasas Portuarias / Port Dues',
      lblPilotage: 'Practicaje / Pilotage',
      lblTowage: 'Remolque / Towage',
      lblMooring: 'Amarre y Desamarre / Mooring',
      lblAgencyFee: 'Honorarios de Agencia / Agency Fee',
      lblOther: 'Otros Gastos de Escala',
      lblStay: 'Estancia prevista en puerto:',
      lblDays: 'días',
      lblNotes: 'Notas Operativas:',
      agencyHeader: 'Agencia Consignataria Cotizante',
      agencyEmailLbl: 'Email:',
      agencyPhoneLbl: 'Teléfono:',
      cta: 'Ver Proforma PDA en Portal Armador ➔',
      footerZeroLeak: 'Aviso Zero-Leak: Proforma facilitada en Modo Ciego Zero-Leak bajo protocolo de fletamento marítimo confidencial para optimización de costes y análisis de rentabilidad (TCE).',
    },
    en: {
      subject: `Port Disbursement Account (PDA) Proforma · ${params.portName} (${params.portRole}) · File ${params.fixtureRef} · SeaCharter Core PRO`,
      eyebrow: 'SeaCharter Core PRO · Brokerage Desk',
      title: 'Port Disbursement Account (PDA) Proforma',
      fileRef: `File: ${params.fixtureRef} · Call ${params.portRole}`,
      badgeOfficial: 'OFFICIAL PORT AGENCY PROFORMA',
      badgeBlind: 'PROTECTED ZERO-LEAK ESTIMATE',
      salutation: `Dear ${params.ownerName || 'Shipowner'},`,
      intro: `Please find below the itemized Port Disbursement Account (PDA) proforma cost estimate for your vessel's call at <strong>${escapeHtml(params.portName)}</strong> (${escapeHtml(params.portRole)}):`,
      totalLabel: 'Total Estimated Port PDA:',
      breakdownTitle: 'Major Port Cost Items Breakdown',
      lblPortDues: 'Port / Harbour Dues',
      lblPilotage: 'Pilotage (Inward, Outward, Shifting)',
      lblTowage: 'Towage / Tug Assistance',
      lblMooring: 'Mooring & Unmooring',
      lblAgencyFee: 'Agency Fee',
      lblOther: 'Other Port Expenses',
      lblStay: 'Expected Port Stay:',
      lblDays: 'days',
      lblNotes: 'Operational Notes:',
      agencyHeader: 'Quoting Port Agency',
      agencyEmailLbl: 'Email:',
      agencyPhoneLbl: 'Phone:',
      cta: 'View Port PDA in Shipowner Portal ➔',
      footerZeroLeak: 'Zero-Leak Notice: Proforma provided under confidential maritime chartering protocol for voyage cost optimization and TCE return analysis.',
    },
    fr: {
      subject: `Proforma de Débours Portuaires (PDA) · ${params.portName} (${params.portRole}) · Dossier ${params.fixtureRef} · SeaCharter Core PRO`,
      eyebrow: 'SeaCharter Core PRO · Brokerage Desk',
      title: 'Proforma de Débours Portuaires (PDA)',
      fileRef: `Dossier : ${params.fixtureRef} · Escale ${params.portRole}`,
      badgeOfficial: 'PROFORMA OFFICIELLE D\'AGENCE MARITIME',
      badgeBlind: 'ESTIMATION PROTÉGÉE ZERO-LEAK',
      salutation: `Cher/Chère ${params.ownerName || 'Armateur'},`,
      intro: `Nous vous transmettons ci-après la ventilation estimée de la Proforma de Débours Portuaires (PDA) pour l'escale de votre navire à <strong>${escapeHtml(params.portName)}</strong> (${escapeHtml(params.portRole)}) :`,
      totalLabel: 'Total Proforma PDA Estimé :',
      breakdownTitle: 'Ventilation des Postes de Coûts Principaux',
      lblPortDues: 'Droits de Port et Taxes',
      lblPilotage: 'Pilotage (Entrée, Sortie, Déhalage)',
      lblTowage: 'Remorquage / Assistance Remorqueurs',
      lblMooring: 'Lamanage (Amarrage et Désamarrage)',
      lblAgencyFee: 'Honoraires d\'Agence Maritime',
      lblOther: 'Autres Dépenses d\'Escale',
      lblStay: 'Séjour prévu en port :',
      lblDays: 'jours',
      lblNotes: 'Notes Opérationnelles :',
      agencyHeader: 'Agence Consignataire Cotisante',
      agencyEmailLbl: 'Courriel :',
      agencyPhoneLbl: 'Téléphone :',
      cta: 'Consulter la Proforma PDA sur le Portail Armateur ➔',
      footerZeroLeak: 'Avis Zero-Leak : Proforma fournie sous protocole d\'affrètement maritime confidentiel pour l\'optimisation des coûts et le calcul du rendement (TCE).',
    },
  }[lang];

  const rows: { label: string; amount: number | null }[] = [
    { label: t.lblPortDues, amount: params.breakdown?.port_dues_usd },
    { label: t.lblPilotage, amount: params.breakdown?.pilotage_usd },
    { label: t.lblTowage, amount: params.breakdown?.towage_usd },
    { label: t.lblMooring, amount: params.breakdown?.mooring_usd },
    { label: t.lblAgencyFee, amount: params.breakdown?.agency_fee_usd },
    { label: t.lblOther, amount: params.breakdown?.other_usd },
  ];

  const breakdownRowsHtml = rows
    .filter((r) => r.amount != null && r.amount > 0)
    .map(
      (r) => `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 10px 12px; font-size: 13px; color: #334155;">${escapeHtml(r.label)}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #0f172a; font-weight: bold; text-align: right; font-family: 'Courier New', monospace;">$${Number(r.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>`
    )
    .join('');

  const html = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; color: #0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
    <tr>
      <td style="background-color: #0B1F3A; padding: 24px; text-align: left;">
        <span style="display: inline-block; font-size: 11px; font-weight: 800; color: #38bdf8; text-transform: uppercase; letter-spacing: 0.1em;">${escapeHtml(t.eyebrow)}</span>
        <h1 style="margin: 8px 0 0 0; font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: -0.02em;">
          ${escapeHtml(t.title)}
        </h1>
        <p style="margin: 4px 0 0 0; font-size: 12px; color: #94a3b8; font-family: 'Courier New', monospace;">
          ${escapeHtml(t.fileRef)}
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding: 16px 24px 0 24px;">
        <span style="display: inline-block; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; ${
          isOfficial
            ? 'background-color: #f3e8ff; color: #7e22ce; border: 1px solid #d8b4fe;'
            : 'background-color: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd;'
        }">
          ${escapeHtml(isOfficial ? t.badgeOfficial : t.badgeBlind)}
        </span>
      </td>
    </tr>
    <tr>
      <td style="padding: 20px 24px 8px 24px;">
        <p style="margin: 0 0 12px 0; font-size: 14px; line-height: 1.5; color: #334155;">
          ${escapeHtml(t.salutation)}
        </p>
        <p style="margin: 0 0 20px 0; font-size: 13px; line-height: 1.5; color: #475569;">
          ${t.intro}
        </p>
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 24px; text-align: center;">
          <span style="display: block; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em;">
            ${escapeHtml(t.totalLabel)}
          </span>
          <span style="display: block; font-size: 28px; font-weight: 900; color: #0f172a; margin-top: 4px; font-family: 'Courier New', monospace;">
            ${escapeHtml(totalFormatted)}
          </span>
          ${params.estimatedTurnaroundDays != null ? `
          <span style="display: block; font-size: 12px; color: #64748b; margin-top: 4px;">
            ${escapeHtml(t.lblStay)} <strong>${escapeHtml(params.estimatedTurnaroundDays)} ${escapeHtml(t.lblDays)}</strong>
          </span>` : ''}
        </div>
        ${breakdownRowsHtml ? `
        <h3 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 800; color: #1e293b; text-transform: uppercase; letter-spacing: 0.05em;">
          ${escapeHtml(t.breakdownTitle)}
        </h3>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; margin-bottom: 24px;">
          ${breakdownRowsHtml}
        </table>` : ''}
        ${isOfficial && params.agencyName ? `
        <div style="background-color: #faf5ff; border: 1px solid #f3e8ff; border-radius: 8px; padding: 14px 16px; margin-bottom: 24px;">
          <span style="display: block; font-size: 11px; font-weight: 800; color: #6b21a8; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 6px;">
            ${escapeHtml(t.agencyHeader)}
          </span>
          <p style="margin: 0; font-size: 13px; font-weight: 700; color: #0f172a;">${escapeHtml(params.agencyName)}</p>
          ${params.agencyEmail ? `<p style="margin: 2px 0 0 0; font-size: 12px; color: #475569;">${escapeHtml(t.agencyEmailLbl)} ${escapeHtml(params.agencyEmail)}</p>` : ''}
          ${params.contactPhone ? `<p style="margin: 2px 0 0 0; font-size: 12px; color: #475569;">${escapeHtml(t.agencyPhoneLbl)} ${escapeHtml(params.contactPhone)}</p>` : ''}
        </div>` : ''}
        ${params.notes ? `
        <div style="background-color: #f1f5f9; border-radius: 8px; padding: 12px 16px; margin-bottom: 20px;">
          <span style="display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 4px;">${escapeHtml(t.lblNotes)}</span>
          <p style="margin: 0; font-size: 12px; color: #334155; line-height: 1.4;">${escapeHtml(params.notes)}</p>
        </div>` : ''}
        ${ctaUrl ? `
        <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 24px auto;">
          <tr>
            <td align="center" bgcolor="#1E40AF" style="background-color:#1E40AF; border-radius:8px; padding:12px 24px;">
              <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 13px;">
                ${escapeHtml(t.cta)}
              </a>
            </td>
          </tr>
        </table>` : ''}
      </td>
    </tr>
    <tr>
      <td style="background-color: #f8fafc; padding: 16px 24px; border-top: 1px solid #e2e8f0; text-align: center;">
        <p style="margin: 0; font-size: 11px; color: #64748b; line-height: 1.4;">
          ${escapeHtml(t.footerZeroLeak)}
        </p>
      </td>
    </tr>
    ${renderCorporateFooterHtml(lang)}
  </table>
</body>
</html>`.trim();

  const text = `
${t.subject}
------------------------------------------------------------
${t.salutation}

${t.intro.replace(/<[^>]+>/g, '')}

${t.totalLabel} ${totalFormatted}
${params.estimatedTurnaroundDays != null ? `${t.lblStay} ${params.estimatedTurnaroundDays} ${t.lblDays}` : ''}

${rows.filter((r) => r.amount != null && r.amount > 0).map((r) => `- ${r.label}: $${Number(r.amount).toFixed(2)}`).join('\n')}

${isOfficial && params.agencyName ? `${t.agencyHeader}: ${params.agencyName} (${params.agencyEmail || ''})\n` : ''}
${params.notes ? `${t.lblNotes} ${params.notes}\n` : ''}
${ctaUrl ? `${t.cta}: ${ctaUrl}\n` : ''}
${t.footerZeroLeak}
`.trim();

  return { subject: t.subject, html, text, ctaText: t.cta, ctaUrl };
}

// -----------------------------------------------------------------------------
// 8. ON_SUBS_CONFIRMATION
// -----------------------------------------------------------------------------
export interface OnSubsConfirmationEmailParams {
  clientName?: string | null;
  fixtureRef: string;
  loadPort: string;
  dischargePort: string;
  commodity: string;
  quantityMt?: number | null;
  agreedRate?: number | null;
  rateBasisLabel?: string;
  isClientRegistered?: boolean;
  ctaUrl: string;
  brokerContact?: BrokerContactInfo;
  lang?: MaritimeLang;
}

export function buildOnSubsConfirmationEmail(params: OnSubsConfirmationEmailParams): EmailTemplateResult {
  const lang = normalizeLanguageCode(params.lang);
  const clientName = (params.clientName || '').trim() || (lang === 'en' ? 'Charterer / Client' : (lang === 'fr' ? 'Affréteur / Client' : 'Fletador / Cliente'));
  const ctaUrl = appendLangToUrl(params.ctaUrl, lang);
  const fixtureRef = params.fixtureRef;
  const agreedRate = params.agreedRate != null ? Number(params.agreedRate) : 0;
  const rateBasis = params.rateBasisLabel || 'MT';

  const t = {
    es: {
      subject: `Confirmación On Subs · Bóveda NDA Desbloqueada: OFF-${fixtureRef} · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Confirmación de Cierre On Subs',
      salutation: `Estimado/a ${clientName},`,
      intro: `Nos complace confirmarle que la negociación para el expediente <strong style="color: #0B1F3A;">OFF-${escapeHtml(fixtureRef)}</strong> ha alcanzado el estado <strong>On Subs (Sujeto a Detalles / C/P)</strong>.`,
      lblRef: 'Expediente:',
      lblRoute: 'Ruta:',
      lblCommodity: 'Mercancía:',
      lblVolume: 'Volumen:',
      lblRate: 'Tarifa Acordada:',
      statusBanner: 'ESTADO: ON SUBS · CONDICIONES PRINCIPALES ACORDADAS',
      cta: params.isClientRegistered ? 'Abrir Operación en SeaCharter Core PRO ➔' : 'Ver Bóveda NDA y Estado de la Operación ➔',
      zeroLeak: '<strong>Garantía de Confidencialidad Zero-Leak:</strong> Los datos del armador y buque se mantienen protegidos hasta la firma formal de la Charte-partie (C/P).',
    },
    en: {
      subject: `On Subs Confirmation · NDA Vault Unlocked: OFF-${fixtureRef} · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · On Subs Fixture Confirmation',
      salutation: `Dear ${clientName},`,
      intro: `We are pleased to confirm that negotiations for file <strong style="color: #0B1F3A;">OFF-${escapeHtml(fixtureRef)}</strong> have reached <strong>On Subs (Subject to Details / C/P)</strong> status.`,
      lblRef: 'File Reference:',
      lblRoute: 'Route:',
      lblCommodity: 'Commodity:',
      lblVolume: 'Volume:',
      lblRate: 'Agreed Rate:',
      statusBanner: 'STATUS: ON SUBS · MAIN TERMS AGREED',
      cta: params.isClientRegistered ? 'Open Operation in SeaCharter Core PRO ➔' : 'View NDA Vault & Operation Status ➔',
      zeroLeak: '<strong>Zero-Leak Confidentiality Guarantee:</strong> Shipowner and vessel identity remain protected until formal execution of the Charter Party (C/P).',
    },
    fr: {
      subject: `Confirmation On Subs · Dossier NDA Déverrouillé : OFF-${fixtureRef} · SeaCharter Core PRO`,
      eyebrow: 'Chartering Desk · Confirmation de Conclusion On Subs',
      salutation: `Cher/Chère ${clientName},`,
      intro: `Nous avons le plaisir de vous confirmer que la négociation pour le dossier <strong style="color: #0B1F3A;">OFF-${escapeHtml(fixtureRef)}</strong> a atteint le statut <strong>On Subs (Sous réserve de détails / C/P)</strong>.`,
      lblRef: 'Dossier :',
      lblRoute: 'Route :',
      lblCommodity: 'Marchandise :',
      lblVolume: 'Volume :',
      lblRate: 'Taux Convenu :',
      statusBanner: 'STATUT : ON SUBS · TERMES PRINCIPAUX CONVENUS',
      cta: params.isClientRegistered ? 'Ouvrir l\'Opération dans SeaCharter Core PRO ➔' : 'Voir le Dossier NDA et l\'État de l\'Opération ➔',
      zeroLeak: '<strong>Garantie de Confidentialité Zero-Leak :</strong> L\'identité de l\'armateur et du navire reste protégée jusqu\'à la signature formelle de la Charte-partie (C/P).',
    },
  }[lang];

  const volumeDisplay = params.quantityMt ? `${params.quantityMt.toLocaleString()} MT` : 'TBN';

  const html = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                ${escapeHtml(t.eyebrow)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                ${escapeHtml(t.salutation)}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                ${t.intro}
              </p>

              <div style="background-color: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 8px; padding: 12px 16px; margin-bottom: 20px; text-align: center;">
                <span style="font-size: 12px; font-weight: 800; color: #065F46;">
                  ${escapeHtml(t.statusBanner)}
                </span>
              </div>

              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblRef)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">OFF-${escapeHtml(fixtureRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblRoute)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(params.loadPort)} ➔ ${escapeHtml(params.dischargePort)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblCommodity)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(params.commodity)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600;">${escapeHtml(t.lblVolume)}</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(volumeDisplay)}</td>
                </tr>
                ${agreedRate > 0 ? `
                <tr>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #1E293B; font-weight: 700;">${escapeHtml(t.lblRate)}</td>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 18px; color: #047857; font-weight: 800; text-align: right; font-family: monospace;">
                    $${escapeHtml(agreedRate.toFixed(2))} <span style="font-size: 11px; color: #475569; font-weight: 700;">/ ${escapeHtml(rateBasis)}</span>
                  </td>
                </tr>` : ''}
              </table>

              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 24px auto;">
                <tr>
                  <td align="center" bgcolor="#1E40AF" style="background-color:#1E40AF; border-radius:8px; padding:14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px;">
                      ${escapeHtml(t.cta)}
                    </a>
                  </td>
                </tr>
              </table>

              ${renderBrokerCardHtml(params.brokerContact, lang)}

              <div style="border-top: 1px solid #E2E8F0; padding-top: 18px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  ${t.zeroLeak}
                </p>
              </div>
            </td>
          </tr>
          ${renderCorporateFooterHtml(lang)}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = `
${t.subject}
------------------------------------------------------------
${t.salutation}

${t.intro.replace(/<[^>]+>/g, '')}

${t.statusBanner}

- ${t.lblRef} OFF-${fixtureRef}
- ${t.lblRoute} ${params.loadPort} -> ${params.dischargePort}
- ${t.lblCommodity} ${params.commodity}
- ${t.lblVolume} ${volumeDisplay}
${agreedRate > 0 ? `- ${t.lblRate} $${agreedRate.toFixed(2)} / ${rateBasis}` : ''}

${t.cta}:
${ctaUrl}

${t.zeroLeak.replace(/<[^>]+>/g, '')}
`.trim();

  return { subject: t.subject, html, text, ctaText: t.cta, ctaUrl };
}
