/**
 * Executive Country Compliance, Sanctions, JWC War Risk & Payment Risk Module
 * SeaCharter Core PRO
 */

import { normalizeMaritimePortQuery } from "../shared/port-alias-resolver.mjs";

export const countryRiskCache = (typeof window !== "undefined" && window.countryRiskCache) || new Map();
if (typeof window !== "undefined") window.countryRiskCache = countryRiskCache;

export const currentRouteCountryRisk = (typeof window !== "undefined" && window.currentRouteCountryRisk) || {};
if (typeof window !== "undefined") window.currentRouteCountryRisk = currentRouteCountryRisk;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Conjunto de códigos de país (ISO-2) con divisa de libre convertibilidad internacional
export const FREELY_CONVERTIBLE_COUNTRY_CODES = new Set([
  // Eurozona (20 Estados miembros + microestados de facto)
  "AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR",
  "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK",
  "AD", "MC", "SM", "VA", "ME", "XK",
  // Divisas globales plenamente convertibles y cotizadas en mercados de divisas
  "US", "GB", "CH", "JP", "CA", "AU", "NZ", "SE", "NO", "DK", "SG", "HK"
]);

export function isFreelyConvertibleCurrency(countryCode) {
  if (!countryCode) return false;
  return FREELY_CONVERTIBLE_COUNTRY_CODES.has(String(countryCode).toUpperCase().trim());
}

export function hasExchangeControlOrPaymentDelays(risk) {
  if (!risk) return false;
  const combined = `${risk.banking_pi_impact || ""} ${risk.maritime_restrictions || ""} ${risk.summary_es || ""}`;
  const pattern = /banco central|central bank|domiciliaci[oó]n|control cambiario|exchange control|demoras? de pago|payment delay|retrasos? en transferencias?|transfer delay|restricci[oó]n de divisas|currency restrict|carta de cr[eé]dito|letter of credit/i;
  return pattern.test(combined);
}

export const COUNTRY_DISPLAY_NAMES = {
  ES: { es: "España", en: "Spain" },
  PT: { es: "Portugal", en: "Portugal" },
  CU: { es: "Cuba", en: "Cuba" },
  LY: { es: "Libia", en: "Libya" },
  DZ: { es: "Argelia", en: "Algeria" },
  GM: { es: "Gambia", en: "The Gambia" },
  AR: { es: "Argentina", en: "Argentina" },
  US: { es: "Estados Unidos", en: "United States" },
  GB: { es: "Reino Unido", en: "United Kingdom" },
  FR: { es: "Francia", en: "France" },
  IT: { es: "Italia", en: "Italy" },
  DE: { es: "Alemania", en: "Germany" },
  NL: { es: "Países Bajos", en: "Netherlands" },
  BE: { es: "Bélgica", en: "Belgium" },
  TR: { es: "Turquía", en: "Turkey" },
  MA: { es: "Marruecos", en: "Morocco" },
  EG: { es: "Egipto", en: "Egypt" },
  BR: { es: "Brasil", en: "Brazil" },
  CN: { es: "China", en: "China" },
  RU: { es: "Rusia", en: "Russia" },
  UA: { es: "Ucrania", en: "Ukraine" },
  IR: { es: "Irán", en: "Iran" },
  SY: { es: "Siria", en: "Syria" },
  VE: { es: "Venezuela", en: "Venezuela" },
  KP: { es: "Corea del Norte", en: "North Korea" },
  YE: { es: "Yemen", en: "Yemen" },
  SO: { es: "Somalia", en: "Somalia" },
  SD: { es: "Sudán", en: "Sudan" }
};

export function getCountryDisplayName(countryCode, lang = "es") {
  const code = String(countryCode || "").toUpperCase().trim();
  const entry = COUNTRY_DISPLAY_NAMES[code];
  if (entry) return lang === "en" ? entry.en : entry.es;
  return code;
}

export function extractCountryCode(portName, portRecord = null) {
  if (portRecord?.country_code && String(portRecord.country_code).trim().length === 2) {
    return String(portRecord.country_code).toUpperCase().trim();
  }
  if (portRecord?.countryCode && String(portRecord.countryCode).trim().length === 2) {
    return String(portRecord.countryCode).toUpperCase().trim();
  }
  if (!portName) return "";
  const trimmed = String(portName).trim();
  if (trimmed.length === 2 && /^[A-Za-z]{2}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  const parenMatch = String(portName).match(/\(([A-Za-z]{2})\)/);
  if (parenMatch) return parenMatch[1].toUpperCase();

  if (typeof window !== "undefined" && window.PORT_DB?.[portName]?.country_code) {
    return String(window.PORT_DB[portName].country_code).toUpperCase();
  }
  if (typeof window !== "undefined" && window.PORT_DB?.[portName]?.countryCode) {
    return String(window.PORT_DB[portName].countryCode).toUpperCase();
  }
  const norm = normalizeMaritimePortQuery(portName);
  if (norm?.countryCode && norm.countryCode.length === 2) {
    return norm.countryCode.toUpperCase();
  }
  return "";
}

export async function fetchCountryRisk(countryCode) {
  if (!countryCode) return null;
  const code = String(countryCode).toUpperCase().trim();
  if (countryRiskCache.has(code)) {
    return countryRiskCache.get(code);
  }
  try {
    const res = await fetch(`/api/country-risk?code=${encodeURIComponent(code)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && !data.error) {
        countryRiskCache.set(code, data);
        return data;
      }
    }
  } catch (err) {
    console.warn(`[CountryRisk] Error consultando /api/country-risk?code=${code}:`, err);
  }
  return null;
}

export async function fetchCountryRisks(countryCodes) {
  const codes = (Array.isArray(countryCodes) ? countryCodes : [countryCodes])
    .map((c) => String(c || "").toUpperCase().trim())
    .filter((c) => c && c.length === 2);

  if (codes.length === 0) return {};
  const missing = codes.filter((c) => !countryRiskCache.has(c));
  if (missing.length > 0) {
    try {
      const res = await fetch(`/api/country-risk?codes=${encodeURIComponent(missing.join(","))}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.countries)) {
          data.countries.forEach((c) => {
            if (c?.country_code) countryRiskCache.set(c.country_code.toUpperCase(), c);
          });
        }
      }
    } catch (err) {
      console.warn(`[CountryRisk] Error consultando /api/country-risk?codes=${missing.join(",")}:`, err);
    }
  }
  const result = {};
  for (const c of codes) {
    if (countryRiskCache.has(c)) {
      result[c] = countryRiskCache.get(c);
    } else {
      result[c] = await fetchCountryRisk(c);
    }
  }
  return result;
}

export async function resolveRouteCountryRisk(polInput, podInput) {
  const polName = typeof polInput === "string" ? polInput : (polInput?.name || (typeof document !== "undefined" ? document.getElementById("port-pol")?.value : ""));
  const podName = typeof podInput === "string" ? podInput : (podInput?.name || (typeof document !== "undefined" ? document.getElementById("port-pod")?.value : ""));

  const polCode = extractCountryCode(polName) || (currentRouteCountryRisk.POL?.country_code);
  const podCode = extractCountryCode(podName) || (currentRouteCountryRisk.POD?.country_code);

  const needed = [];
  if (polCode && (!currentRouteCountryRisk.POL || currentRouteCountryRisk.POL.country_code !== polCode)) {
    if (countryRiskCache.has(polCode)) {
      currentRouteCountryRisk.POL = countryRiskCache.get(polCode);
    } else {
      needed.push(polCode);
    }
  }
  if (podCode && (!currentRouteCountryRisk.POD || currentRouteCountryRisk.POD.country_code !== podCode)) {
    if (countryRiskCache.has(podCode)) {
      currentRouteCountryRisk.POD = countryRiskCache.get(podCode);
    } else {
      needed.push(podCode);
    }
  }

  if (needed.length > 0) {
    const fetched = await fetchCountryRisks(needed);
    if (polCode && fetched[polCode]) currentRouteCountryRisk.POL = fetched[polCode];
    if (podCode && fetched[podCode]) currentRouteCountryRisk.POD = fetched[podCode];
  }

  return {
    POL: currentRouteCountryRisk.POL || (polCode ? countryRiskCache.get(polCode) : null) || null,
    POD: currentRouteCountryRisk.POD || (podCode ? countryRiskCache.get(podCode) : null) || null,
  };
}

const COMPLIANCE_STORAGE_KEY = "exec_country_compliance_enabled";

export function getCountryCompliancePreference() {
  if (typeof window === "undefined" || typeof document === "undefined") return true;
  const el = document.getElementById("toggle-exec-country-compliance");
  if (el) return Boolean(el.checked);
  try {
    const saved = localStorage.getItem(COMPLIANCE_STORAGE_KEY);
    if (saved !== null) return saved === "true";
  } catch {}
  return true;
}

export function setCountryCompliancePreference(enabled) {
  const isEnabled = Boolean(enabled);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(COMPLIANCE_STORAGE_KEY, isEnabled ? "true" : "false");
    } catch {}
    const el = document.getElementById("toggle-exec-country-compliance");
    if (el && el.checked !== isEnabled) el.checked = isEnabled;
    const modalEl = document.getElementById("toggle-exec-country-compliance-modal");
    if (modalEl && modalEl.checked !== isEnabled) modalEl.checked = isEnabled;
    window.dispatchEvent(new CustomEvent("executive-compliance-toggled", { detail: { enabled: isEnabled } }));
  }
}

export function buildCountryComplianceCardHtml(risk, role = "POD", options = {}) {
  if (!risk) return "";
  const lang = options.lang || (typeof window !== "undefined" ? window.currentExecutiveReportLang : "es") || "es";
  const isEn = lang === "en";

  const code = String(risk.country_code || "").toUpperCase().trim();
  const rawLevel = String(risk.risk_level || "LOW").toUpperCase().trim();
  const isJwc = Boolean(risk.jwc_war_risk);
  const isConvertible = isFreelyConvertibleCurrency(code);
  const hasPaymentFriction = hasExchangeControlOrPaymentDelays(risk) || !isConvertible;

  const countryName = isEn
    ? (risk.country_name_en || getCountryDisplayName(code, "en"))
    : (risk.country_name_es || getCountryDisplayName(code, "es"));

  const roleLabel = role === "CABOTAGE" || role === "POL_POD"
    ? (isEn ? "POL / POD (Cabotage)" : "POL / POD (Cabotaje)")
    : (role || "POD");

  // CASO 1: LOW + divisa libremente convertible + sin zona JWC + sin fricción de pago
  if (rawLevel === "LOW" && isConvertible && !isJwc && !hasExchangeControlOrPaymentDelays(risk)) {
    const compactText = isEn
      ? `${countryName} (${code}) [${roleLabel}] — OFAC/EU/UN/UK OFSI Compliance: No active restrictions · No JWC War Risk zone · Standard operations and convertible currency`
      : `${countryName} (${code}) [${roleLabel}] — Cumplimiento OFAC/UE/ONU/UK OFSI: Sin restricciones activas · Sin zona JWC War Risk · Operativa y divisa estándar`;

    return `
      <div class="country-compliance-compact" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; padding: 7px 12px; margin-bottom: 8px; break-inside: avoid; page-break-inside: avoid; color: #166534; font-size: 7.5pt; display: flex; align-items: center; justify-content: space-between; gap: 8px;">
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background-color: #22c55e;"></span>
          <span style="font-weight: 600;">${escapeHtml(compactText)}</span>
        </div>
        <span style="font-size: 6.8pt; color: #15803d; font-weight: 700; text-transform: uppercase;">VERIFIED</span>
      </div>
    `.trim();
  }

  // CASO 2: Ficha Ejecutiva Detallada (Sanciones, JWC, o Divisa No Convertible / Control Cambiario)
  let riskBadgeText = rawLevel;
  let riskBadgeStyle = "background: #fef2f2; color: #991b1b; border: 1px solid #f87171;";

  if (rawLevel === "EMBARGO") {
    riskBadgeText = "EMBARGO";
    riskBadgeStyle = "background: #fef2f2; color: #991b1b; border: 1px solid #f87171;";
  } else if (rawLevel === "CRITICAL") {
    riskBadgeText = isEn ? "CRITICAL" : "CRÍTICO";
    riskBadgeStyle = "background: #fff1f2; color: #be123c; border: 1px solid #fda4af;";
  } else if (rawLevel === "HIGH") {
    riskBadgeText = isEn ? "HIGH" : "ALTO";
    riskBadgeStyle = "background: #fff7ed; color: #c2410c; border: 1px solid #fdba74;";
  } else if (rawLevel === "MEDIUM") {
    riskBadgeText = isEn ? "MEDIUM" : "MEDIO";
    riskBadgeStyle = "background: #fefce8; color: #a16207; border: 1px solid #fde047;";
  } else {
    // LOW o estándar, pero divisa local no convertible o fricción bancaria
    riskBadgeText = isEn ? "NON-CONVERTIBLE CURRENCY" : "DIVISA NO CONVERTIBLE";
    riskBadgeStyle = "background: #eff6ff; color: #1d4ed8; border: 1px solid #93c5fd;";
  }

  const jwcBadge = isJwc
    ? `<span style="display: inline-block; background: #fff1f2; color: #be123c; border: 1px solid #fda4af; border-radius: 4px; padding: 2px 7px; font-size: 7pt; font-weight: 800; letter-spacing: 0.3px; margin-left: 4px;">⚠️ JWC WAR RISK</span>`
    : "";

  // Matriz de 4 regímenes
  const regimes = [
    { label: isEn ? "OFAC (US)" : "OFAC (EE. UU.)", value: risk.ofac_regime },
    { label: isEn ? "European Union" : "Unión Europea", value: risk.eu_regime },
    { label: isEn ? "United Nations" : "ONU", value: risk.un_regime },
    { label: "UK OFSI", value: risk.uk_ofsi_regime },
  ];

  const regimeBoxesHtml = regimes.map((r) => {
    const isRestricted = r.value && String(r.value).toUpperCase() !== "NONE";
    const statusText = isRestricted
      ? String(r.value)
      : (isEn ? "No active restrictions" : "Sin restricciones activas");
    const statusColor = isRestricted ? "#991b1b" : "#166534";
    const bgColor = isRestricted ? "#fef2f2" : "#f0fdf4";
    const borderColor = isRestricted ? "#fca5a5" : "#bbf7d0";

    return `
      <div style="background: ${bgColor}; border: 1px solid ${borderColor}; border-radius: 4px; padding: 5px 7px;">
        <div style="font-weight: 700; font-size: 6.8pt; color: #475569; text-transform: uppercase;">${escapeHtml(r.label)}</div>
        <div style="font-size: 7.2pt; font-weight: 700; color: ${statusColor}; margin-top: 1px; word-break: break-word;">${escapeHtml(statusText)}</div>
      </div>
    `.trim();
  }).join("");

  // Normativa Marítima & Operativa
  let maritimeText = risk.maritime_restrictions || (isEn ? "No maritime restrictions currently in force." : "Sin restricciones marítimas en vigor.");
  if (isJwc && risk.jwc_notes) {
    maritimeText += ` [JWC JWLA: ${risk.jwc_notes}]`;
  }

  // Condiciones Financieras, Divisa y Riesgo de Pago
  let bankingText = risk.banking_pi_impact || (isEn ? "Standard banking operations." : "Operativa bancaria estándar.");
  if (hasPaymentFriction) {
    const recommendation = isEn
      ? "Contractual settlement recommended in freely convertible currency (USD or EUR) into an offshore international bank account to mitigate convertibility and transfer delay risks."
      : "Liquidación contractual recomendada en divisa libremente convertible (USD o EUR) en cuenta bancaria fuera de la jurisdicción local para mitigar riesgo de convertibilidad y demoras de transferencia.";
    bankingText += ` ${recommendation}`;
  }

  // Cláusulas BIMCO / Contractuales Aplicables
  const clauses = Array.isArray(risk.recommended_bimco_clauses)
    ? [...risk.recommended_bimco_clauses]
    : [];

  if (hasPaymentFriction) {
    const currencyClause = "BIMCO Freight Payment & Currency Clause (USD/EUR Settlement)";
    if (!clauses.some((c) => /currency|divisa|freight payment/i.test(c))) {
      clauses.push(currencyClause);
    }
  }

  const clausesChipsHtml = clauses.length > 0
    ? clauses.map((c) => `
        <span style="display: inline-block; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 4px; padding: 2px 7px; font-size: 7pt; font-weight: 600; color: #1e293b; margin-right: 4px; margin-bottom: 4px;">
          ⚖️ ${escapeHtml(c)}
        </span>
      `.trim()).join("")
    : `<span style="font-size: 7pt; color: #64748b; font-style: italic;">${isEn ? "Standard charter party clauses applicable." : "Cláusulas estándar de póliza aplicables."}</span>`;

  // Pie con fecha de verificación
  const verifiedDate = risk.last_verified_at
    ? new Date(risk.last_verified_at).toLocaleDateString(isEn ? "en-US" : "es-ES", { day: "2-digit", month: "2-digit", year: "numeric" })
    : new Date().toLocaleDateString(isEn ? "en-US" : "es-ES");

  const footerNotice = isEn
    ? `Regulatory check: ${verifiedDate} · Informational validity subject to final pre-fixture confirmation (Fixture Recap).`
    : `Verificación regulatoria: ${verifiedDate} · Validez informativa sujeta a confirmación final pre-fixture (Fixture Recap).`;

  return `
    <div class="country-compliance-card" style="background-color: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; break-inside: avoid; page-break-inside: avoid; box-shadow: 0 1px 3px rgba(0,0,0,0.05); font-size: 8pt; color: #334155;">
      <!-- 1. Cabecera -->
      <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px; margin-bottom: 10px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="font-weight: 800; font-size: 9.5pt; color: #0f172a;">${escapeHtml(countryName)} (${escapeHtml(code)})</span>
          <span style="background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 4px; padding: 1px 6px; font-size: 7pt; font-weight: 700; color: #475569;">${escapeHtml(roleLabel)}</span>
        </div>
        <div style="display: flex; align-items: center; gap: 4px;">
          <span style="display: inline-block; border-radius: 4px; padding: 2px 7px; font-size: 7pt; font-weight: 800; letter-spacing: 0.3px; ${riskBadgeStyle}">${escapeHtml(riskBadgeText)}</span>
          ${jwcBadge}
        </div>
      </div>

      <!-- 2. Matriz de 4 Regímenes -->
      <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 10px;">
        ${regimeBoxesHtml}
      </div>

      <!-- 3. Normativa Marítima & Operativa -->
      <div style="margin-bottom: 8px; line-height: 1.4;">
        <div style="font-weight: 700; font-size: 7pt; color: #1e3a8a; text-transform: uppercase; margin-bottom: 2px;">
          ⚓ ${isEn ? "Maritime & Operational Regulations:" : "Normativa Marítima & Operativa:"}
        </div>
        <div style="font-size: 7.5pt; color: #334155;">${escapeHtml(maritimeText)}</div>
      </div>

      <!-- 4. Condiciones Financieras, Divisa y Riesgo de Pago -->
      <div style="margin-bottom: 8px; line-height: 1.4;">
        <div style="font-weight: 700; font-size: 7pt; color: #0e7490; text-transform: uppercase; margin-bottom: 2px;">
          💳 ${isEn ? "Financial, Currency & Payment Conditions:" : "Condiciones Financieras, Divisa y Riesgo de Pago:"}
        </div>
        <div style="font-size: 7.5pt; color: #334155;">${escapeHtml(bankingText)}</div>
      </div>

      <!-- 5. Cláusulas BIMCO / Contractuales -->
      <div style="margin-bottom: 8px;">
        <div style="font-weight: 700; font-size: 7pt; color: #475569; text-transform: uppercase; margin-bottom: 4px;">
          📜 ${isEn ? "Applicable BIMCO / Contractual Clauses:" : "Cláusulas BIMCO / Contractuales Aplicables:"}
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 4px;">
          ${clausesChipsHtml}
        </div>
      </div>

      <!-- 6. Pie Discreto -->
      <div style="margin-top: 8px; font-size: 6.8pt; color: #94a3b8; border-top: 1px dashed #e2e8f0; padding-top: 4px;">
        ${escapeHtml(footerNotice)}
      </div>
    </div>
  `.trim();
}

export function buildRouteCountryComplianceSectionHtml(polRisk, podRisk, options = {}) {
  const isEnabled = options.enabled !== undefined ? Boolean(options.enabled) : getCountryCompliancePreference();
  if (!isEnabled) return "";

  const lang = options.lang || (typeof window !== "undefined" ? window.currentExecutiveReportLang : "es") || "es";
  const isEn = lang === "en";

  const polCode = String(polRisk?.country_code || "").toUpperCase().trim();
  const podCode = String(podRisk?.country_code || "").toUpperCase().trim();

  if (!polCode && !podCode) return "";

  let cardsHtml = "";

  // Cabotaje: POL y POD pertenecen al mismo país
  if (polCode && podCode && polCode === podCode) {
    const mergedRisk = {
      ...(polRisk || podRisk),
      maritime_restrictions: Array.from(new Set([polRisk?.maritime_restrictions, podRisk?.maritime_restrictions].filter(Boolean))).join(" "),
      banking_pi_impact: Array.from(new Set([polRisk?.banking_pi_impact, podRisk?.banking_pi_impact].filter(Boolean))).join(" "),
    };
    cardsHtml = buildCountryComplianceCardHtml(mergedRisk, "CABOTAGE", { lang });
  } else {
    // Internacional: POL y POD por separado
    const polCard = polRisk ? buildCountryComplianceCardHtml(polRisk, "POL", { lang }) : "";
    const podCard = podRisk ? buildCountryComplianceCardHtml(podRisk, "POD", { lang }) : "";
    cardsHtml = `${polCard}${podCard}`.trim();
  }

  if (!cardsHtml) return "";

  const sectionTitle = isEn
    ? "REGULATORY COMPLIANCE, SANCTIONS & PAYMENT TERMS (POL / POD)"
    : "CUMPLIMIENTO REGULATORIO, SANCIONES Y CONDICIONES DE PAGO (POL / POD)";
  const sectionSubtitle = isEn
    ? "Country profiles, OFAC / EU / UN / UK OFSI sanctions, JWC War Risk and currency convertibility"
    : "Ficha país, sanciones OFAC / UE / ONU / UK OFSI, War Risk (JWC) y convertibilidad de divisas";

  return `
    <section id="executive-country-compliance" class="executive-compliance-section" style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin-top: 18px; margin-bottom: 18px; break-inside: avoid; page-break-inside: avoid;">
      <div style="border-bottom: 2px solid #1e3a8a; padding-bottom: 6px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="background-color: #1e3a8a; color: white; display: inline-block; width: 6px; height: 14px; border-radius: 1px;"></span>
          <h3 style="font-size: 10pt; font-weight: 800; color: #1e3a8a; text-transform: uppercase; margin: 0; letter-spacing: 0.3px;">
            ${escapeHtml(sectionTitle)}
          </h3>
        </div>
        <span style="font-size: 7pt; color: #64748b; font-weight: 600;">
          ${escapeHtml(sectionSubtitle)}
        </span>
      </div>
      <div class="compliance-cards-container">
        ${cardsHtml}
      </div>
    </section>
  `.trim();
}

export function buildRouteCountryComplianceTextSummary(polRisk, podRisk, options = {}) {
  const isEnabled = options.enabled !== undefined ? Boolean(options.enabled) : getCountryCompliancePreference();
  if (!isEnabled) return "";

  const lang = options.lang || (typeof window !== "undefined" ? window.currentExecutiveReportLang : "es") || "es";
  const isEn = lang === "en";

  const polCode = String(polRisk?.country_code || "").toUpperCase().trim();
  const podCode = String(podRisk?.country_code || "").toUpperCase().trim();

  if (!polCode && !podCode) return "";

  const header = isEn
    ? "--- REGULATORY COMPLIANCE, SANCTIONS & PAYMENT TERMS ---"
    : "--- CUMPLIMIENTO REGULATORIO, SANCIONES Y CONDICIONES DE PAGO ---";

  const items = [];

  const formatItem = (risk, role) => {
    if (!risk) return "";
    const code = String(risk.country_code || "").toUpperCase().trim();
    const rawLevel = String(risk.risk_level || "LOW").toUpperCase().trim();
    const isJwc = Boolean(risk.jwc_war_risk);
    const isConvertible = isFreelyConvertibleCurrency(code);
    const hasFriction = hasExchangeControlOrPaymentDelays(risk) || !isConvertible;

    const countryName = isEn
      ? (risk.country_name_en || getCountryDisplayName(code, "en"))
      : (risk.country_name_es || getCountryDisplayName(code, "es"));

    if (rawLevel === "LOW" && isConvertible && !isJwc && !hasExchangeControlOrPaymentDelays(risk)) {
      return isEn
        ? `• ${countryName} (${code}) [${role}] — OFAC/EU/UN/UK OFSI: No active restrictions · No JWC War Risk · Standard operations and currency`
        : `• ${countryName} (${code}) [${role}] — Cumplimiento OFAC/UE/ONU/UK OFSI: Sin restricciones activas · Sin zona JWC War Risk · Operativa y divisa estándar`;
    }

    const badgeLabel = rawLevel !== "LOW"
      ? rawLevel
      : (isEn ? "NON-CONVERTIBLE CURRENCY" : "DIVISA NO CONVERTIBLE");

    const lines = [
      `• ${countryName} (${code}) [${role}] — ${badgeLabel}${isJwc ? " | JWC WAR RISK" : ""}`,
      `  - Regímenes: OFAC (${risk.ofac_regime || "NONE"}) | UE (${risk.eu_regime || "NONE"}) | ONU (${risk.un_regime || "NONE"}) | UK OFSI (${risk.uk_ofsi_regime || "NONE"})`,
      `  - Normativa Marítima: ${risk.maritime_restrictions || "Sin restricciones marítimas."}${isJwc && risk.jwc_notes ? ` [JWC: ${risk.jwc_notes}]` : ""}`,
      `  - Condiciones de Pago: ${risk.banking_pi_impact || "Operativa bancaria estándar."}${hasFriction ? ` ${isEn ? "Recommended settlement in freely convertible currency (USD/EUR) in international account." : "Liquidación contractual recomendada en divisa libremente convertible (USD o EUR) en cuenta bancaria fuera de la jurisdicción local."}` : ""}`
    ];

    const clauses = Array.isArray(risk.recommended_bimco_clauses) ? [...risk.recommended_bimco_clauses] : [];
    if (hasFriction && !clauses.some((c) => /currency|divisa|payment/i.test(c))) {
      clauses.push("BIMCO Freight Payment & Currency Clause (USD/EUR Settlement)");
    }
    if (clauses.length > 0) {
      lines.push(`  - Cláusulas BIMCO: ${clauses.join(", ")}`);
    }

    return lines.join("\n");
  };

  if (polCode && podCode && polCode === podCode) {
    const merged = {
      ...(polRisk || podRisk),
      maritime_restrictions: Array.from(new Set([polRisk?.maritime_restrictions, podRisk?.maritime_restrictions].filter(Boolean))).join(" "),
      banking_pi_impact: Array.from(new Set([polRisk?.banking_pi_impact, podRisk?.banking_pi_impact].filter(Boolean))).join(" "),
    };
    items.push(formatItem(merged, isEn ? "POL / POD (Cabotage)" : "POL / POD (Cabotaje)"));
  } else {
    if (polRisk) items.push(formatItem(polRisk, "POL"));
    if (podRisk) items.push(formatItem(podRisk, "POD"));
  }

  return `${header}\n${items.filter(Boolean).join("\n\n")}`.trim();
}
