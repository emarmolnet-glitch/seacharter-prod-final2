import { resolveReportVessel, reportOperationalClauses } from '../report-vessel.mjs';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import VisualStowagePlan, { resolveVesselProfile, MemoizedVisualStowagePlan } from './VisualStowagePlan.jsx';
import { buildVoyageStowagePlan } from '../voyage-stowage-builder.mjs';
import { getStipulatedClauses } from '../dry-bulk-clause-matrix.mjs';
import { classifyCargoAndVesselMode } from '../cargo-mode-classifier.mjs';
import { FLAG_ISO_MAP } from '../counter-offer-generator.mjs';
import {
  buildInitialClauseCatalog,
  evaluateContractShielding,
  sanitizePortConstraints,
} from '../dry-bulk-clause-matrix.mjs';
import { formatMadreStrategicReportEnglish } from '../madre-report-translator.mjs';
import { buildPortRestrictionReportModel, resolveReportPortRestrictions } from '../report-port-restrictions.mjs';
import {
  getCountryCompliancePreference,
  setCountryCompliancePreference,
  buildRouteCountryComplianceSectionHtml,
  buildRouteCountryComplianceTextSummary,
  resolveRouteCountryRisk
} from '../executive-country-compliance.mjs';

export { buildVoyageStowagePlan };

import ClauseConstructorPanel from './ClauseConstructorPanel.jsx';
export { ClauseConstructorPanel };

export const SHIELD_LABELS = {
  FIOSLSD: {
    en: 'FIOSLSD (Dunnage/Lashing & Cranes by Charterers)',
    es: 'FIOSLSD (Trincaje, Estiba y Grúas por Fletador)',
  },
  FIOS_LASHING_INCLUDED: {
    en: 'FIOS (Lashing/Dunnage Included by Owners)',
    es: 'FIOS (Trincaje Incluido por Armador)',
  },
  OAP: {
    en: 'OAP (Over-Age Insurance by Charterers)',
    es: 'OAP (Seguro Antigüedad por Fletador)',
  },
  CONWARTIME_AWRP: {
    en: 'BIMCO CONWARTIME 2013 / AWRP (War Risk by Charterers)',
    es: 'BIMCO CONWARTIME 2013 / AWRP (Riesgo Guerra por Fletador)',
  },
  WIBON_NON_REV_FD: {
    en: 'WIBON / Non-Reversible Laytime / Free Despatch',
    es: 'WIBON / Plancha No Reversible / Free Despatch',
  },
  PAYMENT_BBB_TAXES: {
    en: '100% Freight BBB / Local Taxes by Charterers',
    es: '100% Flete BBB / Impuestos Locales por Fletador',
  },
};

export function formatShieldLabel(shieldCode, lang = 'es') {
  const isEn = lang === 'en';
  if (SHIELD_LABELS[shieldCode]) {
    return isEn ? SHIELD_LABELS[shieldCode].en : SHIELD_LABELS[shieldCode].es;
  }
  return String(shieldCode || '').replace(/_/g, ' ');
}

/**
 * Resuelve la tasa de demoras activa consultando el estado del expediente o el DOM de la calculadora antes de caer al fallback de 12000.
 */
export function resolveDemurrageRate(stateData) {
  const d = stateData || {};
  const candidates = [
    d.demurrageRate,
    d.recommendedDemurrage,
    d.demurrageSuggested,
    d.demurrageUSDDay,
    d.demurrageUsdDay,
    d.demurrage,
    d.demurrage_rate,
    d.demurrageDailyRateUsd,
  ];

  for (const c of candidates) {
    if (c != null && c !== '') {
      const val = typeof c === 'string' ? parseFloat(c.replace(/[^0-9.]/g, '')) : Number(c);
      if (Number.isFinite(val) && val > 0) {
        return val;
      }
    }
  }

  if (typeof document !== 'undefined') {
    const el = document.querySelector('#demurrage-rate, #input-demurrage-rate');
    if (el) {
      const raw = el.value ?? el.textContent ?? '';
      const val = parseFloat(String(raw).replace(/[^0-9.]/g, ''));
      if (Number.isFinite(val) && val > 0) {
        return val;
      }
    }
  }

  if (typeof window !== 'undefined' && window.State) {
    const ws = window.State;
    const wsCandidates = [
      ws.demurrageRate,
      ws.recommendedDemurrage,
      ws.demurrageSuggested,
      ws.demurrageUSDDay,
      ws.demurrageUsdDay,
      ws.demurrage,
      ws.demurrage_rate,
      ws.demurrageDailyRateUsd,
    ];
    for (const c of wsCandidates) {
      if (c != null && c !== '') {
        const val = typeof c === 'string' ? parseFloat(c.replace(/[^0-9.]/g, '')) : Number(c);
        if (Number.isFinite(val) && val > 0) {
          return val;
        }
      }
    }
  }

  return 12000;
}

/**
 * VoyageExecutiveReportModal
 * Modal del Reporte Ejecutivo del Viaje con Croquis Naval, Constructor Interactivo de Cláusulas
 * y Semáforo de Riesgo en Tiempo Real (Capa 1 Determinista + Capa 2 Auditoría MADRE).
 * Versión Corporativa en Tema Claro (Light Theme) con 3 Páginas Equilibradas sin fugas internas.
 */
export default function VoyageExecutiveReportModal({
  isOpen = true,
  onClose = () => {},
  voyageData = null,
  data: dataProp = null,
  initialClientMode = false,
  isClientMode: isClientModeProp = null,
  textOnly = false,
  initialLanguage = 'es',
  currentLang: currentLangProp = null,
}) {
  const [isClientMode, setIsClientMode] = useState(isClientModeProp !== null ? isClientModeProp : initialClientMode);
  const [currentLang, setCurrentLang] = useState(
    currentLangProp || initialLanguage || (typeof window !== 'undefined' ? window.currentExecutiveReportLang : 'es') || 'es'
  );
  const [printPending, setPrintPending] = useState(false);
  const isPrintingRef = useRef(false);
  const [includeCompliance, setIncludeCompliance] = useState(() => {
    if (typeof getCountryCompliancePreference === 'function') {
      return getCountryCompliancePreference();
    }
    return true;
  });
  const [copiedOffer, setCopiedOffer] = useState(false);
  const [routeCountryRisk, setRouteCountryRisk] = useState(() => ({
    POL: (typeof window !== 'undefined' && window.currentRouteCountryRisk?.POL) || null,
    POD: (typeof window !== 'undefined' && window.currentRouteCountryRisk?.POD) || null
  }));

  // Extraer estado del viaje desde props o desde window.State
  const data = voyageData || dataProp || (typeof window !== 'undefined' ? window.State || {} : {});

  const [liveAcceptedFixture, setLiveAcceptedFixture] = useState(() => {
    return data.acceptedFixture || (typeof window !== 'undefined' ? window.State?.acceptedFixture : null) || null;
  });

  useEffect(() => {
    const updateFromState = () => {
      const current = data.acceptedFixture || (typeof window !== 'undefined' ? window.State?.acceptedFixture : null);
      if (current) {
        setLiveAcceptedFixture(current);
      }
    };
    updateFromState();
    const onFixtureAccepted = (e) => {
      if (e.detail) {
        setLiveAcceptedFixture(e.detail);
      } else {
        updateFromState();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('fixture-accepted', onFixtureAccepted);
      window.addEventListener('state-updated', updateFromState);
      return () => {
        window.removeEventListener('fixture-accepted', onFixtureAccepted);
        window.removeEventListener('state-updated', updateFromState);
      };
    }
  }, [data.acceptedFixture]);

  // Rol comercial activo
  const [activeRole, setActiveRole] = useState(() => {
    const raw = data.commercialRole || data.commercial_role || data.role || 'OWNER';
    const norm = String(raw).toUpperCase();
    return norm.includes('CHARTERER') || norm.includes('FLETADOR') ? 'CHARTERER' : 'OWNER';
  });

  const reportVessel = resolveReportVessel(data);
  const vesselName = reportVessel.name;
  const vesselClass = reportVessel.type;
  const resolvedVesselType = reportVessel.type;
  const vesselDescription = reportVessel.description;
  const operationalProfile = resolveVesselProfile(reportVessel.operationalType);
  const isBagged = Boolean(globalThis.FixtureOperatingProfile?.resolve && globalThis.FixtureOperatingProfile.resolve(data).isBagged);
  const operationalClauses = reportOperationalClauses(operationalProfile, isBagged);
  const shipProfile = data.shipProfile || data.ship_profile || data.designCategory || data.categoriaDiseno || '';
  const dwt = reportVessel.dwt;
  const cargoTons = Number(data.cargo || data.cargoQty || 25000);
  const pol = data.pol || 'Puerto de Carga (POL)';
  const pod = data.pod || 'Puerto de Descarga (POD)';
  const ballastPort = data.ballastPort || data.portBallast || 'N/A (Carga Directa)';
  const totalDays = Number(data.totalDays || 0);
  const distTotal = Number(data.distTotal || (Number(data.distBallast || 0) + Number(data.distLaden || 0)) || 0);

  // Sincronización con Acuerdo Aceptado (acceptedFixture) y Detección de Carga Visual
  const effectiveAcceptedFixture = liveAcceptedFixture || data.acceptedFixture || (typeof window !== 'undefined' ? window.State?.acceptedFixture : null) || null;
  const hasAcceptedFixture = Boolean(effectiveAcceptedFixture && Number(effectiveAcceptedFixture.agreedFreightUSDMT) > 0);
  const agreedFreight = hasAcceptedFixture ? Number(effectiveAcceptedFixture.agreedFreightUSDMT) : 0;

  const visualAnalysis = data.cargoVisualAnalysis || (typeof window !== 'undefined' ? window.cargoVisualAnalysis : null) || null;

  const isGenericLabel = (str) => !str || /maquinaria.*veh[ií]culos.*pesados|piezas\s*especiales\s*\/\s*maquinaria|carga\s*general|dry\s*bulk|general\s*cargo/i.test(String(str).trim());

  const isMarbleArchetype = Boolean(
    String(visualAnalysis?.visualArchetype3D || '').toLowerCase() === 'marble' ||
    /m[aá]rmol|marble/i.test(String(visualAnalysis?.specificProduct || visualAnalysis?.cargoName || visualAnalysis?.commodity || ''))
  );

  const localizedMarble = currentLang === 'en' ? 'Marble Blocks' : 'Bloques de Mármol';

  let resolvedVisualProduct = null;
  if (isMarbleArchetype) {
    resolvedVisualProduct = localizedMarble;
  } else if (visualAnalysis) {
    const rawVisual = visualAnalysis.specificProduct || visualAnalysis.cargoName || visualAnalysis.commodity || null;
    if (rawVisual && !isGenericLabel(rawVisual)) {
      resolvedVisualProduct = rawVisual;
    }
  }

  // Comprobar si effectiveAcceptedFixture.cargoName es genérico: si es genérico, ignorarlo y caer a visualAnalysis
  const rawFixtureCargoName = effectiveAcceptedFixture?.cargoName || null;
  const fixtureCargoNameClean = (rawFixtureCargoName && !isGenericLabel(rawFixtureCargoName))
    ? rawFixtureCargoName
    : null;

  const rawStateCommodity = (!isGenericLabel(data.cargoProduct) ? data.cargoProduct : null) ||
                            (!isGenericLabel(data.cargo_product) ? data.cargo_product : null) ||
                            (!isGenericLabel(data.commodity) ? data.commodity : null) ||
                            null;

  let detectedCargoName = fixtureCargoNameClean || resolvedVisualProduct || rawStateCommodity;

  // Si el texto resultante menciona mármol o el arquetipo es marble, adaptar al idioma actual
  if (isMarbleArchetype || /m[aá]rmol|marble/i.test(detectedCargoName || '')) {
    detectedCargoName = localizedMarble;
  }

  const rawCargoType = data.cargoType || 'Granel Sólido (Dry Bulk)';
  const displayCargoType = detectedCargoName || (!isGenericLabel(rawCargoType) ? rawCargoType : (resolvedVisualProduct || rawCargoType));

  const cargoType = displayCargoType;
  const rawCp = data.charterPartyStandard || (cargoType.includes('Líquido') ? 'ASBATANKVOY' : 'GENCON');
  const cpStandard = /^GENCON$/i.test(String(rawCp || '').trim()) ? 'GENCON 1994' : (rawCp || 'GENCON 1994');
  const estId = data.activeReference || data.estimationId || 'REFERENCE PENDING';

  const rawFlag = String(data.flag || data.vesselFlag || data.vessel_flag || '').trim();
  const flagUpper = rawFlag.toUpperCase();
  const vesselFlag = FLAG_ISO_MAP[flagUpper] || rawFlag;

  const isPartCargo = Boolean(cargoTons > 0 && dwt > 0 && (cargoTons / dwt) < 0.80);
  const isIndiaPol = Boolean(
    /\bIN\b|INDIA|CHENNAI|MADRAS|MUMBAI|KANDLA|MUNDRA|TUTICORIN|VISAKHAPATNAM|PARADIP|KOCHI|HALDIA|KOLKATA/i.test(
      `${pol} ${data.countryPol || ''} ${data.country || ''}`
    )
  );

  const loadRate = Number(
    data.loadRate ||
    data.loadingRate ||
    data.ritmoCarga ||
    data.load_rate ||
    (typeof document !== 'undefined' ? document.getElementById('rate-load')?.value || document.getElementById('ritmo_nominal_pol')?.value : 0) ||
    0
  );

  const rawDischargeRate = [
    data.dischargeRate,
    data.dischargingRate,
    data.ritmoDescarga,
    data.discharge_rate,
    data.dischRate,
    data.ratePOD,
    typeof document !== 'undefined' ? document.getElementById('rate-disch')?.value || document.getElementById('ritmo_nominal_pod')?.value : null
  ].map(Number).find(value => Number.isFinite(value) && value > 0) || 0;

  const loadRateStr = loadRate > 0 ? `${loadRate.toLocaleString('en-US')} MT PWWD` : '[TBA MT PWWD]';
  const dischRateStr = rawDischargeRate > 0 ? `${rawDischargeRate.toLocaleString('en-US')} MT PWWD` : '[TBA MT PWWD]';
  const unitWeightMT = Number(visualAnalysis?.unitWeightMT || visualAnalysis?.unitWeight || data.unitWeightMT || 0);

  const isAlgeriaPod = /\bDZ\b|ALGERIA|ARGELIA|BEJAIA|ORAN|SKIKDA|ANNABA|MOSTAGANEM|ARZEW|DJEN\s*DJEN/i.test(
    `${pod} ${data.country || ''} ${data.countryPod || ''}`
  );

  const activeShields = Array.isArray(effectiveAcceptedFixture?.activeShields) ? effectiveAcceptedFixture.activeShields : [];
  const hasFioslsd = Boolean(
    activeShields.includes('FIOSLSD') ||
    (effectiveAcceptedFixture?.terms && /FIOSLSD/i.test(effectiveAcceptedFixture.terms)) ||
    (visualAnalysis && (visualAnalysis.requiresDunnage || visualAnalysis.requiresLashing))
  );

  const isGearless = Boolean(
    data.has_gears === false ||
    data.is_gearless === true ||
    data.gearless === true ||
    /gearless/i.test(String(data.vesselType || data.shipClass || reportVessel.type || ''))
  );

  const rawGear = String(visualAnalysis?.gearSelection || visualAnalysis?.gear_selection || '').trim().toUpperCase();
  const rawGearWarning = String(visualAnalysis?.craneSwlWarning || visualAnalysis?.warning || visualAnalysis?.gearWarning || '').trim();

  const isShoreCraneActive = Boolean(
    isGearless ||
    rawGear === 'SHORE_CRANE' ||
    rawGear.includes('SHORE') ||
    rawGear.includes('PORTUARIA') ||
    /gr[uú]a portuaria|shore[ -]?crane|gearless/i.test(rawGearWarning)
  );

  const hasPaymentBbb = Boolean(activeShields.includes('PAYMENT_BBB_TAXES') || isAlgeriaPod);
  const hasWibonNonRev = Boolean(activeShields.includes('WIBON_NON_REV_FD') || isAlgeriaPod);

  const cargoClassification = useMemo(() => {
    const cargoNameForClassification = displayCargoType || data?.cargoProduct || data?.cargo_product || data?.commodity || '';
    const resolvedType = [
      data?.vesselType,
      data?.vessel_type,
      data?.shipClass,
      data?.shipType,
      reportVessel?.type,
      reportVessel?.description,
      operationalProfile,
    ].filter(Boolean).join(' ');

    const isCementVessel = Boolean(
      data?.isCementCarrier ||
      data?.is_cement_carrier ||
      data?.isPneumatic ||
      data?.is_pneumatic ||
      /cement|pneumatic|silo|cementero/i.test(`${vesselName} ${data?.vesselType || ''} ${data?.vessel_type || ''} ${data?.specialty || ''} ${data?.operationalProfile || ''} ${resolvedType}`)
    );

    return classifyCargoAndVesselMode({
      manualCargoMode: data?.manualCargoMode || data?.cargoMode || data?.cargoModeOverride || data?.userCargoMode,
      cargoProduct: cargoNameForClassification,
      commodity: cargoNameForClassification,
      cargoCategory: data?.cargoCategory || data?.cargoType,
      vesselName,
      vesselType: resolvedType,
      vessel_type: data?.vessel_type || data?.vesselType || resolvedType,
      specialty: data?.specialty || data?.vesselSpecialty,
      operationalProfile: data?.operationalProfile || data?.shipProfile || operationalProfile || '',
      has_gears: data?.has_gears,
      is_gearless: isGearless,
      hasDeckCranes: !isGearless && !isShoreCraneActive,
      isCementCarrier: isCementVessel,
      is_cement_carrier: isCementVessel,
      isPneumatic: isCementVessel,
      visualAnalysis,
      isBagged: data?.isBagged
    });
  }, [data, displayCargoType, vesselName, reportVessel, operationalProfile, isGearless, isShoreCraneActive, visualAnalysis]);

  const applyFixtureSynchronizedClauses = (clauseList) => {
    if (!Array.isArray(clauseList)) return clauseList;
    const mode = cargoClassification.mode;
    const isBulk = cargoClassification.isBulk;

    return clauseList.map((c) => {
      // 1. Base de Flete y Estiba (FIOSLSD / FIOS / FIOT / FIO Pneumatic)
      if (c.id === 'base_flete') {
        const partCargoTxt = isPartCargo
          ? (currentLang === 'en'
              ? " Part Cargo (P/C). Owners' liberty to complete vessel with other lawful/compatible cargoes and to call at any ports in any order (Completion Liberty)."
              : " Carga Parcial (P/C). Libertad del Armador para completar el buque con otras cargas lícitas/compatibles y hacer escala en cualquier puerto en cualquier orden (Completion Liberty).")
          : "";

        let synText = '';
        if (mode === 'cement_carrier') {
          synText = currentLang === 'en'
            ? `Freight terms: FIO pneumatic (Free In & Out via vessel's closed pneumatic system) BSS 1/1 (1 Safe Port / 1 Safe Berth each end, 1SP 1SB AAAA Always Accessible, Always Afloat, NAABSA excluded). Quantity: 5% MOLOO on intaken (B/L / Draft Survey) weight. Freight deemed fully earned upon shipment, discountless and non-returnable, vessel and/or cargo lost or not lost. Cargo loading and discharging exclusively conducted via vessel's closed pneumatic system and manifolds. Zero tolerance to moisture or rain.${partCargoTxt} Final cargo specification, pneumatic loading/discharging manifold compatibility & silo capacity confirmation before lifting subjects.`
            : `Base de flete y operativa neumática: FIO neumático (Free In & Out mediante sistema neumático cerrado) BSS 1/1 (1 puerto seguro / 1 muelle seguro cada extremo, 1SP 1SB AAAA Siempre Accesible, Siempre a Flote, NAABSA excluido). Cantidad: 5% MOLOO sobre peso conocimiento / Draft Survey intaken weight. Flete considerado totalmente devengado al embarque, sin descuento ni devolución, buque y/o carga perdidos o no perdidos. Operaciones de carga y descarga exclusivamente mediante sistema neumático cerrado y colectores del buque. Cero tolerancia a lluvia o humedad.${partCargoTxt} Especificación final de carga, compatibilidad de colectores neumáticos y confirmación de capacidad de silos antes de levantar sujetos.`;
        } else if (mode === 'bulk_fertilizer') {
          synText = currentLang === 'en'
            ? `Freight terms: FIOT (Free In & Out and Trimmed) BSS 1/1 (1 Safe Port / 1 Safe Berth each end, 1SP 1SB AAAA Always Accessible, Always Afloat, NAABSA excluded). Quantity: 5% MOLOO on intaken (B/L / Draft Survey) weight. Freight deemed fully earned upon shipment, discountless and non-returnable, vessel and/or cargo lost or not lost. Cargo loading, spout trimming and discharging by Charterers free of risk, expense and liability to Owners. IMSBC Code compliance: holds presented clean, dry, odor-free and hatch covers strictly weathertight (hose-tested). High hygroscopic sensitivity: loading strictly prohibited under rain. Final hold washing and disposal per MARPOL Annex V for Charterers' time and account.${partCargoTxt}`
            : `Base de flete y estiba fertilizantes: FIOT (Free In & Out and Trimmed) BSS 1/1 (1 puerto seguro / 1 muelle seguro cada extremo, 1SP 1SB AAAA Siempre Accesible, Siempre a Flote, NAABSA excluido). Cantidad: 5% MOLOO sobre peso conocimiento / Draft Survey intaken weight. Flete considerado totalmente devengado al embarque, sin descuento ni devolución, buque y/o carga perdidos o no perdidos. Carga, trimado (spout trimmed) y descarga por el fletador libres de riesgo, gasto y responsabilidad para el Armador. Cumplimiento Código IMSBC: bodegas limpias, secas, inodoras y escotillas estancas certificadas (hose-tested). Carga prohibida bajo lluvia. Lavado final y eliminación de residuos MARPOL Anexo V por cuenta y tiempo del fletador.${partCargoTxt}`;
        } else if (mode === 'timber_bulk') {
          synText = currentLang === 'en'
            ? `Freight terms: FIOT (Free In & Out and Trimmed) BSS 1/1 (1 Safe Port / 1 Safe Berth each end, 1SP 1SB AAAA Always Accessible, Always Afloat, NAABSA excluded). Quantity: 5% MOLOO on intaken (B/L / Draft Survey) weight. Freight deemed fully earned upon shipment, discountless and non-returnable, vessel and/or cargo lost or not lost. Cargo loading, spout trimming and discharging by Charterers free of risk, expense and liability to Owners. IMSBC solid biomass regulations apply: strict moisture control, continuous temperature monitoring, enclosed space entry safety precautions (oxygen depletion / CO emission) and ventilation per vessel manual.${partCargoTxt}`
            : `Base de flete y estiba biomasa / madera a granel: FIOT (Free In & Out and Trimmed) BSS 1/1 (1 puerto seguro / 1 muelle seguro cada extremo, 1SP 1SB AAAA Siempre Accesible, Siempre a Flote, NAABSA excluido). Cantidad: 5% MOLOO sobre peso conocimiento / Draft Survey intaken weight. Flete considerado totalmente devengado al embarque, sin descuento ni devolución, buque y/o carga perdidos o no perdidos. Carga, trimado (spout trimmed) y descarga por el fletador libres de riesgo, gasto y responsabilidad para el Armador. Normativa IMSBC biomasa sólida: control estricto de humedad, monitoreo continuo de temperatura, precauciones de seguridad en espacios confinados (asfixia por depleción de O2 / emisión de CO) y ventilación según manual del buque.${partCargoTxt}`;
        } else if (isBulk) {
          synText = currentLang === 'en'
            ? `Freight terms: FIOT (Free In & Out and Trimmed) BSS 1/1 (1 Safe Port / 1 Safe Berth each end, 1SP 1SB AAAA Always Accessible, Always Afloat, NAABSA excluded). Quantity: 5% MOLOO on intaken (B/L / Draft Survey) weight. Freight deemed fully earned upon shipment, discountless and non-returnable, vessel and/or cargo lost or not lost. Cargo loading, spout trimming and discharging by Charterers free of risk, expense and liability to Owners. Subject to IMSBC Code and joint Draft Survey at both ends.${partCargoTxt}`
            : `Base de flete y estiba a granel: FIOT (Free In & Out and Trimmed) BSS 1/1 (1 puerto seguro / 1 muelle seguro cada extremo, 1SP 1SB AAAA Siempre Accesible, Siempre a Flote, NAABSA excluido). Cantidad: 5% MOLOO sobre peso conocimiento / Draft Survey intaken weight. Flete considerado totalmente devengado al embarque, sin descuento ni devolución, buque y/o carga perdidos o no perdidos. Carga, trimado (spout trimmed) y descarga por el fletador libres de riesgo, gasto y responsabilidad para el Armador. Sujeto a Código IMSBC y Draft Survey conjunto en ambos extremos.${partCargoTxt}`;
        } else if (mode === 'timber_deck_breakbulk') {
          synText = currentLang === 'en'
            ? `Freight terms: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged) BSS 1/1 under IMO TDC Code (1 Safe Port / 1 Safe Berth each end, 1SP 1SB AAAA Always Accessible, Always Afloat, NAABSA excluded). Quantity: 5% MOLOO. Deck cargo loaded strictly at Charterers' risk and expense, Bills of Lading claused "On deck at Charterers' risk". Stanchions/uprights, chains, lashing, dunnage and unlashing strictly for Charterers' time, risk and expense.${partCargoTxt} Subject to timber deck stowage plan and GM stability calculations approved by Master.`
            : `Base de flete y estiba forestal: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged) BSS 1/1 según Código IMO TDC (1 puerto seguro / 1 muelle seguro cada extremo, 1SP 1SB AAAA Siempre Accesible, Siempre a Flote, NAABSA excluido). Cantidad: 5% MOLOO. Carga en cubierta estrictamente a riesgo y cuenta del fletador, B/L clausulado "On deck at Charterers' risk". Puntales/estacas (stanchions), cadenas, trincaje, maderas y destrincaje por cuenta, riesgo y tiempo del fletador.${partCargoTxt} Sujeto a plano de estiba en cubierta y estabilidad GM aprobados por el Capitán.`;
        } else {
          const heavyTimberTxt = (unitWeightMT >= 10 || isMarbleArchetype)
            ? (currentLang === 'en'
                ? " Sufficient load-spreading timber/dunnage to be supplied by Charterers to strictly respect tanktop strength. Removal and disposal of lashing/dunnage materials at discharge port strictly for Charterers' time and account."
                : " Suministro de maderas de reparto (load-spreading timber/dunnage) suficientes por cuenta del fletador para respetar estrictamente la resistencia de plancha (tanktop strength). La retirada y limpieza de materiales de trincaje/dunnage en descarga estrictamente por cuenta y tiempo del fletador.")
            : "";
          synText = currentLang === 'en'
            ? `Freight terms: ${hasFioslsd ? 'FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged)' : 'FIOS'} BSS 1/1 (1 Safe Port / 1 Safe Berth each end, 1SP 1SB AAAA Always Accessible, Always Afloat, NAABSA excluded). Quantity: 5% MOLOO on intaken (B/L) weight. Freight deemed fully earned upon shipment, discountless and non-returnable, vessel and/or cargo lost or not lost. Cargo loading, stowing, lashing, securing and discharging strictly for Charterers' risk, time and expense.${partCargoTxt}${heavyTimberTxt} Final Packing List and technical drawings subject to Owners' and Master's prior approval before lifting subjects.`
            : `Base de flete y estiba: ${hasFioslsd ? 'FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged)' : 'FIOS'} BSS 1/1 (1 puerto seguro / 1 muelle seguro cada extremo, 1SP 1SB AAAA Siempre Accesible, Siempre a Flote, NAABSA excluido). Cantidad: 5% MOLOO sobre peso conocimiento (B/L) intaken weight. Flete considerado totalmente devengado al embarque, sin descuento ni devolución, buque y/o carga perdidos o no perdidos. Carga, estiba, trincaje, aseguramiento y descarga estrictamente por cuenta, riesgo y tiempo del fletador.${partCargoTxt}${heavyTimberTxt} Packing list y planos técnicos finales sujetos a aprobación previa de Armador y Capitán antes de levantar sujetos.`;
        }
        return { ...c, text: synText, defaultText: synText };
      }

      // 2. Equipamiento del Buque y Manipulación (Shore Cranes vs Pneumatic vs Ship Cranes / Grabs)
      if (c.id === 'equipo_buque') {
        if (mode === 'cement_carrier') {
          const synText = currentLang === 'en'
            ? "Ship's Gear & Handling: Gearless cement carrier. Loading and discharging exclusively via vessel's closed pneumatic system, pipes and manifolds. Zero tolerance to rain/moisture. No shore cranes required."
            : "Medios del buque y manipulación: Cementero neumático gearless. Carga y descarga conducidas exclusivamente mediante el sistema neumático cerrado, tuberías y colectores del buque. Cero tolerancia a lluvia/humedad. Grúas portuarias no requeridas.";
          return {
            ...c,
            selectedOption: 'pneumatic',
            text: synText,
            defaultText: synText,
            options: [{ id: 'pneumatic', label: 'Pneumatic Closed System (Gearless)', text: synText }]
          };
        }

        if (mode === 'bulk_fertilizer') {
          const synText = currentLang === 'en'
            ? "Weathertight Holds & Fertilizer Care: Holds clean, dry, odor-free and hatch covers strictly weathertight (hose-tested). Operations strictly suspended under rain or high humidity. Post-discharge washing and disposal per MARPOL Annex V for Charterers' account."
            : "Bodegas estancas y cuidado de fertilizante: Bodegas limpias, secas, libres de olores y tapas de escotilla estrictamente estancas (hose-tested). Carga prohibida bajo lluvia o humedad. Lavado final y eliminación de residuos MARPOL Anexo V por el fletador.";
          return {
            ...c,
            selectedOption: 'fertilizer_clean',
            text: synText,
            defaultText: synText,
            options: [{ id: 'fertilizer_clean', label: 'Weathertight Holds & MARPOL Annex V', text: synText }]
          };
        }

        if (mode === 'timber_bulk') {
          const synText = currentLang === 'en'
            ? "Biomass & Timber Handling: Cargo temperature and gas emissions (CO/O2) monitored in accordance with IMSBC Code. Enclosed space safety procedures strictly observed. Ventilation compliant with vessel manual."
            : "Manipulación de biomasa y madera a granel: Monitoreo continuo de temperatura y emisiones gaseosas (CO/O2) conforme a Código IMSBC. Cumplimiento estricto de seguridad en espacios confinados y ventilación según manual.";
          return {
            ...c,
            selectedOption: 'timber_bulk_care',
            text: synText,
            defaultText: synText,
            options: [{ id: 'timber_bulk_care', label: 'Biomass IMSBC Safety & Gas Monitoring', text: synText }]
          };
        }

        if (isShoreCraneActive) {
          const synText = currentLang === 'en'
            ? "Ship's Gear & Handling: Vessel's gear not to be used or vessel is gearless. Shore cranes of sufficient SWL to be arranged, contracted, operated and paid strictly for Charterers' account, time and risk at both loading and discharging ports."
            : "Medios del buque y manipulación: Medios del buque no utilizables o buque gearless. Grúas portuarias de capacidad SWL suficiente a ser contratadas, operadas y pagadas estrictamente por cuenta, tiempo y riesgo del fletador en ambos puertos de carga y descarga.";
          return {
            ...c,
            selectedOption: 'shore_crane',
            text: synText,
            defaultText: synText,
            options: [
              {
                id: 'shore_crane',
                label: currentLang === 'en' ? 'Shore Cranes of Sufficient SWL (Contracted & Paid by Charterers)' : 'Grúas Portuarias de SWL Suficiente (por Fletador)',
                text: synText,
              }
            ],
          };
        }
      }

      // 3. Condiciones de Pago (100% BBB & Impuestos)
      if (c.id === 'condiciones_pago') {
        const indiaTax = isIndiaPol
          ? (currentLang === 'en' ? " Indian Freight Tax (Section 172), if any, strictly for Charterers' account." : " Impuesto sobre Fletes de la India (Indian Freight Tax Sección 172), si aplicase, estrictamente por cuenta del fletador.")
          : "";
        const synText = currentLang === 'en'
          ? `Freight Payment Terms: 100% freight payable within 3 banking days after B/L signing, always strictly Before Breaking Bulk (BBB). Bills of Lading to be marked "Freight Payable as per Charter Party". All local freight taxes, port dues on cargo, and statutory withholdings at both loading and discharging ports are strictly for Charterers' account.${indiaTax}`
          : `Condiciones de pago del flete: 100% del flete pagadero dentro de los 3 días hábiles bancarios tras la firma del B/L, siempre estrictamente Antes de Romper Carga (BBB). Conocimientos de embarque (B/Ls) marcados "Freight Payable as per Charter Party". Todos los impuestos locales sobre flete, tasas portuarias y retenciones fiscales en ambos puertos de carga y descarga son estrictamente por cuenta del fletador.${indiaTax}`;
        return {
          ...c,
          text: synText,
          defaultText: synText,
          selectedOption: '100% BBB',
          options: [
            {
              id: '100% BBB',
              label: currentLang === 'en' ? '100% BBB (3 banking days after B/L)' : '100% BBB (3 días bancarios tras B/L)',
              text: synText,
            }
          ]
        };
      }

      // 4. Cómputo de Plancha (Laytime Non-reversible, WIBON, Free Despatch, FSHEX UU / SHEX UU)
      if (c.id === 'laytime_base') {
        const termLabel = isAlgeriaPod ? 'FSHEX UU' : 'SHEX UU';
        const synText = currentLang === 'en'
          ? `Laytime & Notice: Loading rate: ${loadRateStr} SSHEX UU. Discharging rate: ${dischRateStr} ${termLabel}. Laytime non-reversible. Notice of Readiness (NOR) time to commence per GENCON 1994 Cl. 6(c) (at 13:00 hours if NOR tendered before noon, or at 06:00 hours next working day if tendered afternoon). Time lost waiting for berth to count as laytime whether in berth or not (WIBON, WCCON, WIFPON, WIPON). Free Despatch (FD) to apply at both ends. Demurrage payable within 15 banking days against Owners' invoice and Statement of Facts (SOF).`
          : `Cómputo de plancha: Ritmo de carga: ${loadRateStr} SSHEX UU. Ritmo de descarga: ${dischRateStr} ${termLabel}. Plancha no reversible. Cómputo de tiempo tras Aviso de Alistamiento (NOR) según GENCON 1994 Cl. 6(c) (a las 13:00 h si NOR antes del mediodía, o a las 06:00 h del siguiente día hábil si después). Tiempo de espera de muelle computará como plancha tanto dentro como fuera de muelle (WIBON, WCCON, WIFPON, WIPON). Despacho Libre (Free Despatch - FD) en ambos extremos. Demoras pagaderas dentro de los 15 días hábiles bancarios contra factura de Armadores y Estado de Hechos (SOF).`;
        return {
          ...c,
          text: synText,
          defaultText: synText,
          selectedOption: termLabel,
          options: [
            {
              id: termLabel,
              label: currentLang === 'en' ? `${termLabel} (Non-reversible Laytime / Free Despatch)` : `${termLabel} (Plancha no reversible / Free Despatch)`,
              text: synText,
            }
          ]
        };
      }

      // 5. Marco Contractual y Arbitraje (poliza_ley)
      if (c.id === 'poliza_ley') {
        const synText = currentLang === 'en'
          ? `Charter Party standard: ${cpStandard} form · English Law & LMAA Terms. Owners' Agents at both ends. BIMCO Sanctions Clause for Voyage Charter Parties and BIMCO ISPS/MTSA Clause deemed incorporated. All subjects to be lifted within 48 working hours.`
          : `Marco Contractual: Formulario estándar ${cpStandard} · Ley Inglesa y Arbitraje LMAA. Consignatarios del Armador en ambos puertos (Owners' Agents at both ends). Cláusulas BIMCO Sanctions & ISPS/MTSA incorporadas. Sujetos a levantar dentro de 48 horas laborables.`;
        return { ...c, text: synText, defaultText: synText };
      }

      // 6. Daños de Estibadores (danos_estibadores / Silo Contamination)
      if (c.id === 'danos_estibadores') {
        let synText = '';
        if (mode === 'cement_carrier') {
          synText = currentLang === 'en'
            ? "Equipment Damage & Silo Contamination: Any damage to vessel's pneumatic manifolds, discharge pipes, compressors, valves, or silo contamination resulting from wet/substandard cargo shall be notified in writing within 24 hours of occurrence. Any damage affecting seaworthiness, Class, or cargo discharging capability shall be repaired prior to sailing at Charterers' time and expense."
            : "Daños en equipos y contaminación de silos: Cualquier daño a colectores neumáticos, tuberías de descarga, compresores, válvulas o contaminación de silos provocada por producto húmedo/no conforme será notificado por escrito dentro de las 24 horas de ocurrido. Cualquier daño que afecte a la navegabilidad, Clase o capacidad de descarga será reparado antes del zarpe por cuenta y tiempo del fletador.";
        } else {
          synText = currentLang === 'en'
            ? "Stevedore Damage: Stevedores deemed Charterers' servants. Any stevedore damage to be notified in writing by Master within 24 hours of occurrence (or prior to sailing). Any damage affecting seaworthiness or class to be fully repaired prior to sailing at Charterers' time and expense."
            : "Daños por estibadores: Los estibadores se consideran dependientes del fletador. Cualquier daño causado por estibadores debe ser notificado por escrito dentro de las 24 horas de ocurrido (o antes del zarpe). Reparación previa al zarpe de cualquier daño que afecte a la navegabilidad o a la Clase por cuenta y tiempo del fletador.";
        }
        return { ...c, text: synText, defaultText: synText };
      }

      return c;
    });
  };

  const resolvedDemurrage = resolveDemurrageRate(data);

  useEffect(() => {
    const onToggle = (e) => {
      if (e.detail?.enabled !== undefined) {
        setIncludeCompliance(Boolean(e.detail.enabled));
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('executive-compliance-toggled', onToggle);
      return () => window.removeEventListener('executive-compliance-toggled', onToggle);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && typeof resolveRouteCountryRisk === 'function') {
      resolveRouteCountryRisk(pol, pod).then((resolved) => {
        if (resolved && (resolved.POL || resolved.POD)) {
          setRouteCountryRisk(resolved);
        }
      }).catch(() => {});
    }
  }, [pol, pod]);

  const handleCopyOffer = () => {
    const freightSellVal = (hasAcceptedFixture ? agreedFreight : Number(data.freightSell || 0)).toFixed(2);
    const cargoQtyVal = cargoTons.toLocaleString('en-US');

    const offerSummary = [
      `=== SEACHARTER CORE PRO — ${isClientMode ? 'PROPUESTA COMERCIAL' : 'REPORTE EJECUTIVO'} ===`,
      `ID Estimación / Ref: ${estId}`,
      `Buque: ${vesselName} (${vesselDescription})`,
      `Carga: ${cargoQtyVal} ${currentLang === 'en' ? 'MT' : 'TM'} - ${displayCargoType}`,
      `Ruta: ${pol} ➔ ${pod} (${distTotal.toLocaleString('en-US')} NM, ~${totalDays.toFixed(2)} ${currentLang === 'en' ? 'days' : 'días'})`,
      `Póliza: ${cpStandard}`,
      `Flete Venta Sugerido: $${freightSellVal} / ${currentLang === 'en' ? 'MT' : 'TM'}`,
      `Demoras: $${Number(resolvedDemurrage || 0).toLocaleString('en-US')} / ${currentLang === 'en' ? 'day' : 'día'}`,
      `Validez indicativa: 48h (Sujeto a confirmación final de fixture y póliza formal)`
    ];

    if (includeCompliance && typeof buildRouteCountryComplianceTextSummary === 'function') {
      const polRisk = routeCountryRisk.POL || (typeof window !== 'undefined' && window.currentRouteCountryRisk?.POL);
      const podRisk = routeCountryRisk.POD || (typeof window !== 'undefined' && window.currentRouteCountryRisk?.POD);
      const complianceText = buildRouteCountryComplianceTextSummary(polRisk, podRisk, { lang: currentLang, enabled: true });
      if (complianceText) {
        offerSummary.push('', complianceText);
      }
    }

    const fullOfferText = offerSummary.join('\n');
    if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(fullOfferText).then(() => {
        setCopiedOffer(true);
        setTimeout(() => setCopiedOffer(false), 2500);
      }).catch(() => {
        setCopiedOffer(true);
        setTimeout(() => setCopiedOffer(false), 2500);
      });
    } else {
      setCopiedOffer(true);
      setTimeout(() => setCopiedOffer(false), 2500);
    }
  };

  // Catálogo inicial de cláusulas modulares
  const [clauses, setClauses] = useState(() => {
    const base = buildInitialClauseCatalog({
      ...data,
      userRole: activeRole,
      demurrageRate: resolvedDemurrage,
      cargoType: displayCargoType,
      vesselType: reportVessel.type,
      operationalProfile: isShoreCraneActive ? 'GEARLESS' : operationalProfile,
      operationalClauses,
      isBagged,
      hasDraftRestriction: Boolean(data.hasDraftRestriction),
    });
    return applyFixtureSynchronizedClauses(base);
  });

  const [isAuditingMadre, setIsAuditingMadre] = useState(false);
  const [madreAuditResult, setMadreAuditResult] = useState(null);

  useEffect(() => {
    setIsClientMode(Boolean(initialClientMode));
  }, [initialClientMode]);

  const handleLanguageChange = (lang) => {
    const target = lang === 'en' ? 'en' : 'es';
    setCurrentLang(target);
    if (typeof window !== 'undefined') {
      window.currentExecutiveReportLang = target;
      if (typeof window.toggleExecutiveReportLanguage === 'function') {
        window.toggleExecutiveReportLanguage(target);
      }
    }
  };

  useEffect(() => {
    const handleGlobalLang = (e) => {
      const nextLang = e.detail?.lang;
      if (nextLang && nextLang !== currentLang) {
        setCurrentLang(nextLang);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('executive-report-language-changed', handleGlobalLang);
      return () => window.removeEventListener('executive-report-language-changed', handleGlobalLang);
    }
  }, [currentLang]);

  const audit = data.madreUltimaAuditoria || (typeof window !== 'undefined' ? window.madreUltimaAuditoria : null);
  const dss = data.dssFormState || (typeof window !== 'undefined' ? window.dssFormState : null);
  const dischargeRate = rawDischargeRate;
  const currentDss = typeof window !== 'undefined' && typeof window.getDSSCurrentState === 'function'
    ? window.getDSSCurrentState()
    : null;
  const optimalDischargeRate = [
    data.optimalDischargeRate,
    data.ritmoDescargaOptimizado,
    data.ritmo_descarga_optimizado,
    audit?.modificaciones_recap?.dischargeRate,
    dss?.optimalDischargeRate,
    dss?.ritmoDescargaOptimizado,
    dss?.ritmo_descarga_optimizado,
    currentDss?.optimalDischargeRate,
  ].map(Number).find(value => Number.isFinite(value) && value > 0) || 5200;

  const madreReporteEstrategico = [
    data.reporte_estrategico,
    data.reporteEstrategico,
    audit?.reporte_estrategico,
    audit?.reporteEstrategico,
    audit?.modificaciones_recap?.reporte_estrategico,
    audit?.modificaciones_recap?.reporteEstrategico,
    audit?.modificaciones_recap?.recap,
    audit?.modificaciones_recap?.recapTexto,
    data.modificaciones_recap?.reporte_estrategico,
    typeof audit?.modificaciones_recap === 'string' ? audit.modificaciones_recap : null,
    typeof data.modificaciones_recap === 'string' ? data.modificaciones_recap : null,
    audit?.respuesta,
    data.respuesta,
    typeof window !== 'undefined' ? window.madreUltimaAuditoria?.reporte_estrategico : null,
    typeof window !== 'undefined' ? window.madreUltimaAuditoria?.modificaciones_recap?.reporte_estrategico : null,
    typeof window !== 'undefined' ? window.madreUltimaAuditoria?.respuesta : null,
    typeof window !== 'undefined' ? window.State?.reporte_estrategico : null,
    typeof window !== 'undefined' ? window.State?.madreUltimaAuditoria?.reporte_estrategico : null,
  ].find(val => typeof val === 'string' && val.trim().length > 0) || null;

  const formattedMadreReport = useMemo(() => {
    if (!madreReporteEstrategico) return null;
    if (currentLang === 'en' || isClientMode) {
      if (typeof formatMadreStrategicReportEnglish === 'function') {
        return formatMadreStrategicReportEnglish(madreReporteEstrategico, data);
      }
      if (typeof window !== 'undefined' && typeof window.formatMadreStrategicReportEnglish === 'function') {
        return window.formatMadreStrategicReportEnglish(madreReporteEstrategico, data);
      }
    }
    return madreReporteEstrategico;
  }, [madreReporteEstrategico, currentLang, isClientMode, data]);

  // Restricciones portuarias H16
  const portRestrictionSnapshot = resolveReportPortRestrictions(
    data,
    typeof window !== 'undefined' && (!voyageData || voyageData === window.State) ? window.SeaCharterPortH16 : null,
  );
  const portRestrictionModel = buildPortRestrictionReportModel(portRestrictionSnapshot, {
    audience: isClientMode ? 'client' : 'internal',
    lang: currentLang === 'en' ? 'en' : 'es',
  });

  const baseDraft = Number(data.draftM || data.vesselDraft || data.draft || (dwt > 30000 ? 9.91 : 8.0));
  const podPortInfo = portRestrictionSnapshot?.routeRestrictions?.find(p => p.role === 'POD') ||
                      portRestrictionSnapshot?.ports?.find(p => p.role === 'POD') || {};
  const polPortInfo = portRestrictionSnapshot?.routeRestrictions?.find(p => p.role === 'POL') ||
                      portRestrictionSnapshot?.ports?.find(p => p.role === 'POL') || {};
  const podFitInfo = podPortInfo.fit || {};
  const podProfileInfo = podPortInfo.profile || {};

  const sanitizedPorts = useMemo(() => {
    return sanitizePortConstraints(
      polPortInfo,
      podPortInfo,
      { loadedDraftM: baseDraft, dwt }
    );
  }, [polPortInfo, podPortInfo, baseDraft, dwt]);

  const hasDraftRestriction = Boolean(data.hasDraftRestriction || sanitizedPorts.hasDraftRestriction);

  // Métricas financieras
  const rawFreightSell = Number(data.freightSell || 0);
  const freightSell = hasAcceptedFixture ? agreedFreight : rawFreightSell;
  const freightBuy = Number(data.freightRate || 0);
  const breakEven = Number(data.breakEven || 0);

  // Redondeo exacto de la tarifa y del precio total de venta: round2(rate) * quantityMt
  const roundedFreightSell = Math.round(freightSell * 100) / 100;
  const totalSaleAmount = Math.round(roundedFreightSell * cargoTons * 100) / 100;

  // Costes operativos
  const costBunkers = Number(data.costBunkers || data.totalBunkers || data.bunkerCost || 0);
  const costOpex = Number(data.costOpex || data.totalOpex || data.opexCost || (Number(data.opex || data.opexDaily || 0) * totalDays) || 0);
  const rawCostPda = Number(data.costPda || data.totalPda || data.portCosts || data.portExpenses || 0);
  const costEts = Number(data.costEts || data.etsCost || data.etsTotalCost || 0);
  const canalName = data.canal_efectivo || data.canal || data.selectedCanal || (typeof window !== 'undefined' ? (window.State?.canal_efectivo || window.State?.canal) : '');
  const canalTollUSD = Number(data.canalTollUSD || data.canalCost || data.pdaMisc || (typeof window !== 'undefined' ? (window.State?.canalTollUSD || window.State?.canalCost) : 0) || 0);
  const canalDays = Number(data.canalDays || (canalName && canalName !== 'Ninguno' ? 1.0 : 0.0));

  // Coherencia matemática entre PDAs, Peaje Canal y Total Gastos Estimados:
  // Si rawCostPda ya englobaba el peaje de canal (pda-misc), lo desagregamos para mostrar la fila de PDAs puras.
  // La suma de las filas mostradas (Bunkers + OPEX + PDAs + Peaje Canal + ETS) coincide con el Total Gastos Estimados sin duplicar ni omitir canalTollUSD.
  const costPda = (canalTollUSD > 0 && rawCostPda >= canalTollUSD)
    ? (rawCostPda - canalTollUSD)
    : rawCostPda;

  const costTotal = Number(data.costTotal || data.totalCosts || data.totalVoyageCost || data.totalExpenses || (costBunkers + costOpex + costPda + canalTollUSD + costEts));
  const opexDaily = Number(data.opexDaily || data.opex || (totalDays > 0 ? costOpex / totalDays : 0));

  const commPct = Number(data.commPct || 0);
  const commFactor = Math.max(0, 1 - (commPct / 100));

  let netCharterer = Number(data.netProfitCharterer || 0);
  let netOwner = Number(data.netProfitOwner || 0);
  let tce = Number(data.tceOwner || data.tceDaily || 0);

  if (hasAcceptedFixture) {
    const grossFreightRevenue = agreedFreight * cargoTons;
    const netFreightRevenue = grossFreightRevenue * commFactor;
    const voyageExpenses = (costBunkers + costPda + canalTollUSD + costEts) > 0
      ? (costBunkers + costPda + canalTollUSD + costEts)
      : Math.max(0, costTotal - costOpex);

    netOwner = Math.round(netFreightRevenue - costTotal);
    tce = totalDays > 0 ? Math.round((netFreightRevenue - voyageExpenses) / totalDays) : 0;

    if (rawFreightSell > 0) {
      netCharterer = Math.round((rawFreightSell - agreedFreight) * cargoTons - (grossFreightRevenue * (commPct / 100)));
    } else if (Number(effectiveAcceptedFixture.initialOfferUSDMT) > 0) {
      netCharterer = Math.round(Number(data.netProfitCharterer || 0) + ((Number(effectiveAcceptedFixture.initialOfferUSDMT) - agreedFreight) * cargoTons));
    }
  }

  // Memoizar el plan de estiba para evitar re-cálculos o desmontajes innecesarios
  const stowagePlan = useMemo(() => {
    return buildVoyageStowagePlan({
      ...data,
      vesselType: resolvedVesselType,
      shipProfile,
      class: vesselClass,
      dwt,
      cargo: cargoTons,
    });
  }, [data, resolvedVesselType, shipProfile, vesselClass, dwt, cargoTons]);

  const cargoIdentifier = detectedCargoName ||
                          data.cargoProduct ||
                          data.cargo_product ||
                          data.commodity ||
                          data.bulk_category ||
                          data.bulkCategory ||
                          data.cargo_type ||
                          data.cargoType ||
                          displayCargoType;

  // Cláusulas activadas para renderizar en el reporte (Página 3)
  const activeClauses = useMemo(() => {
    return clauses.filter((c) => c.active);
  }, [clauses]);

  const stipulatedClausesData = useMemo(() => {
    const defaultData = getStipulatedClauses(cargoIdentifier, activeRole);
    let dynamicTexts = activeClauses.map((c) => `${c.title}: ${c.text}`);
    let baseClauses = dynamicTexts.length > 0 ? dynamicTexts : defaultData.clauses;

    // Sanitizar contradicciones de grúas de a bordo o cucharas cuando se usan grúas portuarias (Shore Cranes)
    if (isShoreCraneActive) {
      baseClauses = baseClauses.map((text) => {
        if (/crane|derrick|grab/i.test(text) && !/shore\s*crane/i.test(text)) {
          return currentLang === 'en'
            ? "Ship's Gear & Handling: Vessel is gearless or operating with Shore Cranes. Loading and discharging operations shall be performed exclusively using shore cranes / terminal handling equipment, arranged and paid strictly for Charterers' account, time and risk."
            : "Medios del buque y manipulación: El buque es gearless u opera con grúas portuarias (Shore Cranes). La carga y descarga se realizarán exclusivamente mediante grúas de tierra o medios de terminal por cuenta, tiempo y riesgo del fletador.";
        }
        return text;
      });
    }

    const resolvedTitle = activeRole === 'CHARTERER'
      ? (currentLang === 'en'
          ? "STIPULATED COMMERCIAL & OPERATIONAL CLAUSES (CHARTERERS' TERMS)"
          : "CLÁUSULAS COMERCIALES Y OPERATIVAS ESTIPULADAS (TÉRMINOS FLETADOR)")
      : (currentLang === 'en'
          ? "STIPULATED COMMERCIAL & OPERATIONAL CLAUSES (OWNERS' TERMS)"
          : "CLÁUSULAS COMERCIALES Y OPERATIVAS ESTIPULADAS (TÉRMINOS ARMADOR)");

    return {
      title: resolvedTitle,
      clauses: baseClauses,
      category: defaultData.category,
      categoryLabel: defaultData.categoryLabel,
      role: activeRole,
    };
  }, [activeClauses, activeRole, currentLang, cargoIdentifier, isShoreCraneActive]);

  // Manejo de cambio de rol comercial
  const handleRoleChange = (newRole) => {
    setActiveRole(newRole);
    if (typeof window !== 'undefined' && window.State) {
      window.State.commercialRole = newRole;
    }
  };

  // Sincronizar window.activeExecutiveFreightTerms cada vez que cambien las cláusulas activas
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const activeList = Array.isArray(clauses) ? clauses.filter((c) => c.active) : [];
      const termsSummary = activeList
        .filter((c) => ['base_flete', 'wibon', 'laytime_base', 'condiciones_pago', 'demurrage_despatch', 'calado_alije'].includes(c.id))
        .map((c) => `${c.title}: ${c.text}`)
        .join(' | ');
      window.activeExecutiveFreightTerms = termsSummary || 'FIOST BSS 1/1';
    }
  }, [clauses]);

  // Reinicializar clauses cuando cambie el identificador del viaje o el perfil del buque
  useEffect(() => {
    setClauses(
      applyFixtureSynchronizedClauses(
        buildInitialClauseCatalog({
          ...data,
          userRole: activeRole,
          demurrageRate: resolveDemurrageRate(data),
          cargoType: displayCargoType,
          vesselType: reportVessel.type,
          operationalProfile: isShoreCraneActive ? 'GEARLESS' : operationalProfile,
          operationalClauses,
          isBagged,
          hasDraftRestriction: Boolean(hasDraftRestriction),
        })
      )
    );
  }, [estId, reportVessel.type, operationalProfile, displayCargoType, hasFioslsd, isShoreCraneActive, hasPaymentBbb, hasWibonNonRev, currentLang, isAlgeriaPod]);

  // Sincronizar cláusulas reactivamente cuando cambien escudos o condiciones fijadas
  useEffect(() => {
    setClauses((prev) => applyFixtureSynchronizedClauses(prev));
  }, [hasFioslsd, isShoreCraneActive, hasPaymentBbb, hasWibonNonRev, currentLang, isAlgeriaPod]);

  // Sincronizar cláusula demurrage_despatch si cambia el valor de demoras en el expediente
  useEffect(() => {
    const currentRate = resolveDemurrageRate(data);
    setClauses((prevClauses) => {
      if (!Array.isArray(prevClauses)) return prevClauses;
      const demClause = prevClauses.find((c) => c.id === 'demurrage_despatch');
      if (!demClause || demClause.rateUsdDay === currentRate) {
        return prevClauses;
      }
      const freeDespatchText = `Demurrage at loading and discharging ports shall be USD ${Math.round(currentRate).toLocaleString('en-US')}/day or pro rata. Free Despatch (FD) to apply at both ends.`;
      const dhdwtsText = `Demurrage at loading and discharging ports shall be USD ${Math.round(currentRate).toLocaleString('en-US')}/day or pro rata. Despatch on all working time saved to be paid at USD ${Math.round(currentRate / 2).toLocaleString('en-US')}/day (DHDWTS) at both ends.`;
      return prevClauses.map((c) => {
        if (c.id !== 'demurrage_despatch') return c;
        const isDhd = c.selectedOption === 'DHDWTS';
        const newText = isDhd ? dhdwtsText : freeDespatchText;
        return {
          ...c,
          rateUsdDay: currentRate,
          options: [
            {
              id: 'Free Despatch (FD)',
              label: 'Free Despatch (FD) - Sin bonificación',
              text: freeDespatchText,
            },
            {
              id: 'DHDWTS',
              label: 'DHDWTS (Despatch Half Demurrage Working Time Saved)',
              text: dhdwtsText,
            },
          ],
          text: c.custom ? c.text : newText,
          defaultText: isDhd ? dhdwtsText : freeDespatchText,
        };
      });
    });
  }, [
    data?.demurrageRate,
    data?.recommendedDemurrage,
    data?.demurrageSuggested,
    data?.demurrageUsdDay,
    data?.demurrage,
    data?.demurrage_rate,
    data?.demurrageDailyRateUsd,
  ]);

  // Auditoría Capa 2 con MADRE (DataBridge)
  const MADRE_API_ENDPOINT = "https://calm-shortbread-55bcfc.netlify.app/.netlify/functions/madre-chat";

  const handleMadreAudit = async () => {
    setIsAuditingMadre(true);
    setMadreAuditResult(null);
    try {
      const podEffectiveDraft = sanitizedPorts.pod.effectiveDraftM;
      const payload = {
        mode: 'audit_clauses',
        scanMode: 'audit_clauses',
        userRole: activeRole,
        language: currentLang,
        route: { pol, pod },
        cargo: { type: cargoType, quantityMt: cargoTons },
        vessel: {
          name: vesselName,
          type: resolvedVesselType,
          dwt,
          draft: baseDraft,
          loadedDraftM: baseDraft,
        },
        portConstraints: {
          ...sanitizedPorts,
          pod: {
            ...sanitizedPorts.pod,
            effectiveDraftM: podEffectiveDraft,
          },
        },
        clauses: clauses.map((c) => ({
          ...c,
          enabled: Boolean(c.active),
          active: Boolean(c.active),
          isCustom: Boolean(c.custom),
        })),
        ballastDays: Number(data.ballastDays || (data.distBallast && data.spdBallast ? data.distBallast / (data.spdBallast * 24) : 0)),
        minFreightUsdMt: Number(breakEven || freightSell || 0),
        recommendedDemurrageUsdDay: Number(resolveDemurrageRate(data)),
        tceUsdDay: (Number.isFinite(tce) && tce > -100000 && tce < 500000) ? Math.round(tce) : 0,
      };

      let res;
      try {
        res = await fetch(MADRE_API_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch {
        res = await fetch('/.netlify/functions/madre-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      if (res && res.ok) {
        const result = await res.json();
        setMadreAuditResult(result);
      } else {
        const status = res ? res.status : 500;
        setMadreAuditResult({
          error: true,
          message: currentLang === 'en'
            ? `MADRE DataBridge returned HTTP ${status}. Could not complete audit.`
            : `MADRE DataBridge respondió con HTTP ${status}. No se pudo completar la auditoría.`,
        });
      }
    } catch (err) {
      console.warn('Error al auditar cláusulas con MADRE:', err);
      setMadreAuditResult({
        error: true,
        message: currentLang === 'en'
          ? 'Network error reaching MADRE DataBridge. Please check connection and retry.'
          : 'Error de red al conectar con MADRE DataBridge. Verifique la conexión o intente nuevamente.',
      });
    } finally {
      setIsAuditingMadre(false);
    }
  };

  // Manejo de impresión reactivo sin setTimeout mágicos
  const handlePrint = (clientMode) => {
    if (typeof window !== 'undefined') {
      window.isExecutiveClientMode = clientMode;
      if (typeof window.toggleExecutiveReportLanguage === 'function') {
        window.toggleExecutiveReportLanguage(currentLang);
      }
    }
    setIsClientMode(clientMode);
    setPrintPending(true);
  };

  useEffect(() => {
    if (!printPending || isPrintingRef.current) return;
    isPrintingRef.current = true;

    document.body.classList.add('is-printing-modal');
    if (isClientMode) {
      document.body.classList.add('print-client-mode');
    } else {
      document.body.classList.remove('print-client-mode');
    }

    const cleanup = () => {
      document.body.classList.remove(
        'is-printing-modal',
        'print-report-mode',
        'print-client-mode',
        'printing-executive-report',
        'overflow-hidden'
      );
      document.body.style.overflow = '';
      isPrintingRef.current = false;
      window.isPrinting = false;
      setPrintPending(false);
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup);

    const animId = requestAnimationFrame(() => {
      window.print();
      setTimeout(cleanup, 1000);
    });

    return () => {
      cancelAnimationFrame(animId);
      cleanup();
    };
  }, [printPending, isClientMode]);

  if (!isOpen) return null;

  return (
    <div
      id="voyage-executive-report-modal"
      data-modal-backdrop="true"
      className="sc-modal-backdrop fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 pt-6 sm:p-5 sm:pt-10 backdrop-blur-sm print:p-0 print:bg-white print:static print:inset-auto print:overflow-visible"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
    >
      <div className="relative w-full max-w-7xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl print:border-none print:shadow-none print:bg-white print:max-w-none print:rounded-none">
        
        {/* Cabecera del Reporte (Tema Claro Corporativo) */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 p-5 sm:p-6 bg-slate-50 print:hidden no-print">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-3 w-3 rounded-full bg-emerald-500 print:hidden" />
              <h2
                id="report-modal-title"
                className="text-lg sm:text-xl font-black uppercase tracking-tight text-slate-800 flex items-center gap-2"
              >
                <i className="fa-solid fa-file-invoice-dollar text-blue-600 print:hidden"></i>
                {isClientMode
                  ? (currentLang === 'en'
                      ? `COMMERCIAL CHARTERING PROPOSAL · Ref. ${estId}`
                      : `PROPUESTA COMERCIAL DE FLETAMENTO · Ref. ${estId}`)
                  : (currentLang === 'en' ? 'OPERATIONAL AND FINANCIAL SUMMARY' : 'RESUMEN OPERATIVO Y FINANCIERO')}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              ID Estimación: <span className="font-mono font-bold text-slate-800">{estId}</span> · Póliza: <span className="font-bold text-blue-800">{cpStandard}</span>
              {isClientMode && (
                <span className="ml-2 inline-flex items-center rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-300">
                  {currentLang === 'en'
                    ? `COMMERCIAL CHARTERING PROPOSAL · Ref. ${estId} · Indicative validity: 48h`
                    : `PROPUESTA COMERCIAL DE FLETAMENTO · Ref. ${estId} · Validez indicativa: 48h`}
                </span>
              )}
            </p>
          </div>

          {/* Toggle de Idioma y Modo Cliente en cabecera */}
          <div className="flex flex-wrap items-center gap-2 no-print">
            {/* Selector de Idioma (ES / EN) */}
            <div
              id="report-language-toggle-group"
              role="radiogroup"
              aria-label="Selector de Idioma del Reporte"
              className="inline-flex rounded-lg p-1 bg-slate-100 border border-slate-200 gap-1"
            >
              <button
                type="button"
                id="btn-report-lang-es"
                data-lang-btn="es"
                aria-pressed={currentLang === 'es'}
                onClick={() => handleLanguageChange('es')}
                className={`px-2.5 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1 ${
                  currentLang === 'es'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                }`}
                title="Reporte en Español"
              >
                <span>🇪🇸 ES</span>
              </button>
              <button
                type="button"
                id="btn-report-lang-en"
                data-lang-btn="en"
                aria-pressed={currentLang === 'en'}
                onClick={() => handleLanguageChange('en')}
                className={`px-2.5 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1 ${
                  currentLang === 'en'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                }`}
                title="Report in English"
              >
                <span>🇬🇧 EN</span>
              </button>
            </div>

            <div
              id="report-mode-toggle-group"
              role="radiogroup"
              aria-label="Selector de Modo de Reporte"
              className="inline-flex rounded-lg p-1 bg-slate-100 border border-slate-200 gap-1"
            >
              <button
                type="button"
                id="btn-toggle-internal-mode"
                aria-pressed={!isClientMode}
                onClick={() => setIsClientMode(false)}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1.5 ${
                  !isClientMode
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                }`}
                title="Muestra la estructura completa de costes, márgenes y TCE"
              >
                <span>🏢 Reporte Interno</span>
              </button>
              <button
                type="button"
                id="btn-toggle-client-mode"
                aria-pressed={isClientMode}
                onClick={() => setIsClientMode(true)}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1.5 ${
                  isClientMode
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                }`}
                title="Oculta costes internos y márgenes confidenciales (Client-Facing)"
              >
                <span>👤 Reporte Cliente</span>
              </button>
            </div>

            {/* Selector de Inclusión de Ficha País */}
            <label
              htmlFor="toggle-exec-country-compliance-modal"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg cursor-pointer transition select-none"
              title={currentLang === 'en' ? 'Include Country Compliance (Sanctions, JWC & Payment Risk POL/POD)' : 'Incluir Ficha País (Sanciones, JWC y Riesgo de Pago POL/POD)'}
            >
              <input
                type="checkbox"
                id="toggle-exec-country-compliance-modal"
                checked={includeCompliance}
                onChange={(e) => {
                  const val = e.target.checked;
                  setIncludeCompliance(val);
                  if (typeof setCountryCompliancePreference === 'function') {
                    setCountryCompliancePreference(val);
                  }
                }}
                className="w-3.5 h-3.5 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
              />
              <span className="hidden sm:inline">
                {currentLang === 'en' ? 'Country Compliance (POL/POD)' : 'Ficha País (Sanciones & Pago)'}
              </span>
              <span className="sm:hidden">
                {currentLang === 'en' ? 'Compliance' : 'Ficha País'}
              </span>
            </label>

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200 border border-slate-200 transition"
              aria-label="Cerrar modal"
            >
              <i className="fa-solid fa-xmark text-base"></i>
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* LAYOUT DIVIDIDO (SPLIT VIEW): 60% REPORTE 3 PÁGINAS | 40% CONSTRUCTOR     */}
        {/* ========================================================================= */}
        <div className="flex flex-col lg:flex-row gap-6 p-4 sm:p-6 items-start">
          
          {/* PANEL IZQUIERDO (60% en Desktop, 100% en Impresión): REPORTE 3 PÁGINAS */}
          <div
            id="executive-report-document"
            className="w-full lg:w-[60%] flex-1 bg-white print:w-full print:max-w-none space-y-6 print:space-y-0"
          >

            {/* =================================================================== */}
            {/* PÁGINA 1: PROPUESTA COMERCIAL Y RESUMEN OPERATIVO                 */}
            {/* =================================================================== */}
            <div id="executive-page-1" className="space-y-5 print:space-y-2 text-slate-800 text-xs print:text-[10px]">
              
              {/* Encabezado formal de la Página 1 */}
              <div className="border-b border-slate-300 pb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black uppercase tracking-tight text-slate-900">
                    {isClientMode
                      ? (currentLang === 'en'
                          ? `COMMERCIAL CHARTERING PROPOSAL · Ref. ${estId}`
                          : `PROPUESTA COMERCIAL DE FLETAMENTO · Ref. ${estId}`)
                      : (currentLang === 'en' ? 'OPERATIONAL AND FINANCIAL SUMMARY' : 'RESUMEN OPERATIVO Y FINANCIERO')}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isClientMode
                      ? (currentLang === 'en' ? 'Indicative validity: 48h · Always Safely Afloat (NAABSA excluded)' : 'Validez indicativa: 48h · Buque siempre a flote (Always Safely Afloat)')
                      : (currentLang === 'en' ? `Internal Audit Model · Reference ${estId}` : `Modelo de Control Interno · Expediente ${estId}`)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-bold uppercase">
                    {currentLang === 'en' ? 'PAGE 1 / 3' : 'PÁGINA 1 / 3'}
                  </span>
                </div>
              </div>

              {/* BLOQUE DESTACADO: ACUERDO COMERCIAL ACEPTADO (FIXTURE CONFIRMADO) */}
              {hasAcceptedFixture && (
                <section
                  id="accepted-fixture-banner"
                  data-testid="accepted-fixture-banner"
                  className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 print:p-2.5 print:mb-2 text-emerald-950 shadow-sm break-inside-avoid"
                  aria-label="Acuerdo comercial aceptado"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-emerald-200 pb-2 mb-3">
                    <div className="flex items-center gap-2">
                      <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-600 animate-pulse"></span>
                      <h4 className="text-xs sm:text-sm font-black uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                        <i className="fa-solid fa-handshake-angle text-emerald-700"></i>
                        {currentLang === 'en'
                          ? 'ACCEPTED COMMERCIAL FIXTURE (CONFIRMED FIXTURE)'
                          : 'ACUERDO COMERCIAL ACEPTADO (FIXTURE CONFIRMADO)'}
                      </h4>
                    </div>
                    {effectiveAcceptedFixture.acceptedAt && (
                      <span className="text-[10px] font-mono font-bold text-emerald-700">
                        {new Date(effectiveAcceptedFixture.acceptedAt).toLocaleString(currentLang === 'en' ? 'en-US' : 'es-ES')}
                      </span>
                    )}
                  </div>

                  <div className={`grid grid-cols-2 ${!isClientMode ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3 text-xs mb-3`}>
                    <div className="rounded-lg bg-white p-2.5 border border-emerald-200 shadow-2xs">
                      <span className="block text-[9px] font-black uppercase text-emerald-700 tracking-wide">
                        {currentLang === 'en' ? 'Agreed Freight' : 'Tarifa Acordada'}
                      </span>
                      <strong className="mono text-sm sm:text-base font-black text-emerald-950">
                        ${agreedFreight.toFixed(2)} / {currentLang === 'en' ? 'MT' : 'TM'}
                      </strong>
                    </div>

                    {!isClientMode && (
                      <div className="rounded-lg bg-white p-2.5 border border-emerald-200 shadow-2xs">
                        <span className="block text-[9px] font-black uppercase text-slate-500 tracking-wide">
                          {currentLang === 'en' ? 'Delta vs Initial Offer' : 'Variación vs Oferta'}
                        </span>
                        <strong className={`mono text-sm sm:text-base font-black ${effectiveAcceptedFixture.deltaUSDMT < 0 ? 'text-blue-700' : 'text-emerald-700'}`}>
                          {effectiveAcceptedFixture.deltaUSDMT > 0 ? `+${effectiveAcceptedFixture.deltaUSDMT.toFixed(2)}` : (effectiveAcceptedFixture.deltaUSDMT !== undefined ? effectiveAcceptedFixture.deltaUSDMT.toFixed(2) : '0.00')} / {currentLang === 'en' ? 'MT' : 'TM'}
                        </strong>
                      </div>
                    )}

                    <div className="rounded-lg bg-white p-2.5 border border-emerald-200 shadow-2xs">
                      <span className="block text-[9px] font-black uppercase text-slate-500 tracking-wide">
                        {currentLang === 'en' ? 'Agreed Demurrage' : 'Demora Acordada'}
                      </span>
                      <strong className="mono text-sm sm:text-base font-black text-slate-900">
                        ${Math.round(Number(effectiveAcceptedFixture.agreedDemurrageUSDDay || resolvedDemurrage)).toLocaleString('en-US')} / {currentLang === 'en' ? 'day' : 'día'}
                      </strong>
                    </div>

                    <div className="rounded-lg bg-white p-2.5 border border-emerald-200 shadow-2xs">
                      <span className="block text-[9px] font-black uppercase text-slate-500 tracking-wide">
                        {currentLang === 'en' ? 'Agreed Terms' : 'Términos Acordados'}
                      </span>
                      <strong className="text-xs sm:text-sm font-black text-blue-900 truncate block" title={effectiveAcceptedFixture.terms}>
                        {effectiveAcceptedFixture.terms || 'FIOS'}
                      </strong>
                    </div>
                  </div>

                  {Array.isArray(effectiveAcceptedFixture.activeShields) && effectiveAcceptedFixture.activeShields.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-emerald-200/80">
                      <span className="text-[10px] font-black uppercase text-emerald-800 tracking-wide mr-1">
                        {currentLang === 'en' ? 'Accepted Shields:' : 'Escudos Aceptados:'}
                      </span>
                      {effectiveAcceptedFixture.activeShields.map((sh, idx) => (
                        <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-white text-emerald-900 border border-emerald-300 shadow-2xs">
                          🛡️ {formatShieldLabel(sh, currentLang)}
                        </span>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Fila 1: Resumen Operativo y Ruta */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Especificaciones Buque & Carga */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <h5 className="font-bold text-blue-900 uppercase mb-2 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-ship text-blue-600 print:hidden"></i> {currentLang === 'en' ? 'VESSEL & CARGO SPECIFICATIONS' : 'ESPECIFICACIONES BUQUE & CARGA'}
                  </h5>
                  <ul className="space-y-1.5">
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Vessel / Details:' : 'Buque / Detalles:'}</span> <span className="font-bold text-slate-900">{vesselName}</span></li>
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Capacity / Class:' : 'Capacidad / Clase:'}</span> <span className="font-bold text-slate-900">{vesselDescription}</span></li>
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Cargo to Transport:' : 'Carga a Transportar:'}</span> <span className="font-bold text-slate-900">{cargoTons.toLocaleString('en-US')} {currentLang === 'en' ? 'MT' : 'TM'}</span></li>
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Cargo Type:' : 'Tipo Carga:'}</span> <span className="font-bold text-slate-900">{displayCargoType}</span></li>
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Detected Profile:' : 'Perfil Detectado:'}</span> <span className="font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">{currentLang === 'en' ? cargoClassification.badgeLabelEn : cargoClassification.badgeLabel}</span></li>
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Terms & Conditions:' : 'Condiciones:'}</span> <span className="font-bold text-blue-800">{cpStandard}</span></li>
                    {vesselFlag ? (
                      <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Flag / Registry:' : 'Bandera / Registro:'}</span> <span className="font-bold text-slate-900">{vesselFlag}</span></li>
                    ) : null}
                  </ul>
                </div>

                {/* Ruta e Itinerario */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <h5 className="font-bold text-blue-900 uppercase mb-2 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-route text-blue-600 print:hidden"></i> {currentLang === 'en' ? 'ROUTE & ITINERARY' : 'RUTA E ITINERARIO'}
                  </h5>
                  <ul className="space-y-1.5">
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Ballast Port:' : 'Puerto Lastre:'}</span> <span className="font-bold text-slate-900">{ballastPort}</span></li>
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Load Port / Discharge Port:' : 'Puerto de Carga / Descarga:'}</span> <span className="font-bold text-slate-900">{pol} ➔ {pod}</span></li>
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Total Distance:' : 'Distancia Total:'}</span> <span className="font-bold text-slate-900">{distTotal.toLocaleString('en-US')} NM</span></li>
                    <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? 'Estimated Duration:' : 'Duración Estimada:'}</span> <span className="font-bold text-slate-900">{totalDays.toFixed(2)} {currentLang === 'en' ? 'Days' : 'Días'}</span></li>
                    <li className="flex justify-between">
                      <span className="text-slate-600">{currentLang === 'en' ? 'Canal / Transit:' : 'Canal / Tránsito:'}</span>
                      <span className="font-bold text-slate-900">
                        {canalName && canalName !== 'Ninguno'
                          ? (isClientMode
                              ? `${canalName} (${canalDays.toFixed(1)} ${currentLang === 'en' ? 'Days' : 'Días'})`
                              : `${canalName} (${canalDays.toFixed(1)} ${currentLang === 'en' ? 'Days' : 'Días'} · $${Math.round(canalTollUSD).toLocaleString('en-US')})`)
                          : (currentLang === 'en' ? 'None (0.0 Days · $0)' : 'Ninguno (0.0 Días · $0)')}
                      </span>
                    </li>
                  </ul>
                </div>
              </div>

              {/* Fila 2: Análisis Financiero / Oferta Comercial */}
              <div
                id="executive-financial-row"
                className={`grid grid-cols-1 ${!isClientMode ? 'md:grid-cols-2' : ''} gap-4 transition-all duration-300`}
              >
                {/* ESTRUCTURA DE COSTES (Oculta al 100% en Modo Cliente) */}
                {!isClientMode && (
                  <div
                    id="executive-cost-structure-column"
                    className="bg-slate-50 p-4 rounded-xl border border-slate-200"
                  >
                    <h5 className="font-bold text-amber-900 uppercase mb-2 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                      <i className="fa-solid fa-coins text-amber-600 print:hidden"></i> {currentLang === 'en' ? 'COST STRUCTURE' : 'ESTRUCTURA DE COSTES'}
                    </h5>
                    <ul className="space-y-2">
                      <li className="flex justify-between"><span className="text-slate-600">Combustible (Bunkers):</span> <span className="font-bold text-slate-900">${costBunkers.toLocaleString('en-US')}</span></li>
                      <li className="flex justify-between"><span className="text-slate-600">Costo Operativo (OPEX):</span> <span className="font-bold text-slate-900">${costOpex.toLocaleString('en-US')}</span></li>
                      <li className="flex justify-between"><span className="text-slate-600">Tasas / Gastos (PDAs):</span> <span className="font-bold text-slate-900">${costPda.toLocaleString('en-US')}</span></li>
                      {canalTollUSD > 0 && (
                        <li className="flex justify-between"><span className="text-slate-600">{currentLang === 'en' ? `Canal Toll (${canalName}):` : `Peaje Canal (${canalName}):`}</span> <span className="font-bold text-slate-900">${Math.round(canalTollUSD).toLocaleString('en-US')}</span></li>
                      )}
                      <li className="flex justify-between"><span className="text-slate-600">Costo ETS Estimado:</span> <span className="font-bold text-slate-900">${costEts.toLocaleString('en-US')}</span></li>
                      <li className="pt-2 mt-2 border-t border-slate-300 flex justify-between font-bold text-amber-900 text-sm">
                        <span>Total Gastos Estimados:</span>
                        <span>${costTotal.toLocaleString('en-US')}</span>
                      </li>
                    </ul>
                  </div>
                )}

                {/* RESULTADOS NETOS / OFERTA COMERCIAL */}
                <div
                  id="executive-net-results-column"
                  className={`bg-slate-50 p-4 rounded-xl border border-slate-200 ${
                    isClientMode ? 'w-full shadow-xs border-emerald-300 bg-emerald-50/20' : ''
                  }`}
                >
                  <h5 className="font-bold text-emerald-900 uppercase mb-2 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-briefcase text-emerald-600 print:hidden"></i> {isClientMode ? (currentLang === 'en' ? 'COMMERCIAL OFFER & FREIGHT RATE' : 'OFERTA Y FLETE DE VENTA') : (currentLang === 'en' ? 'FEASIBILITY & NET RESULTS' : 'VIABILIDAD & RESULTADOS NETOS')}
                  </h5>

                  <ul className="space-y-2">
                    {/* Tarifa de Venta */}
                    <li className="flex justify-between items-center text-emerald-950 bg-emerald-50 p-3 rounded-lg border border-emerald-200">
                      <span className="font-bold text-sm">
                        {currentLang === 'en' ? 'Suggested Freight (Sales Rate):' : 'Flete Sugerido (Tarifa de Venta):'}
                      </span>
                      <span className="font-mono text-base font-black text-emerald-700">
                        ${roundedFreightSell.toFixed(2)} / {currentLang === 'en' ? 'MT' : 'TM'}
                      </span>
                    </li>

                    {/* Precio Total de Venta: cálculo exacto round2(rate) * cargoTons */}
                    {cargoTons > 0 && (
                      <li className="flex justify-between items-center text-slate-900 bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
                        <span className="font-bold">
                          {currentLang === 'en' ? 'Total Sales Price:' : 'Precio Total de Venta:'}
                        </span>
                        <span className="font-mono text-base font-black text-blue-900">
                          ${totalSaleAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </li>
                    )}

                    {/* Desglose confidencial en Modo Interno */}
                    {!isClientMode && (
                      <>
                        <li className="flex justify-between text-indigo-900">
                          <span className="text-slate-600">Compra Armador:</span>
                          <span className="font-bold">${freightBuy.toFixed(2)} / TM</span>
                        </li>
                        <li className="flex justify-between text-slate-600">
                          <span>Punto de Equilibrio (Break-Even):</span>
                          <span className="font-mono font-bold text-slate-900 break-even-result">${breakEven.toFixed(2)} / TM</span>
                        </li>
                        <li className="pt-2 mt-2 border-t border-slate-300 flex justify-between font-bold text-emerald-800 text-sm net-profit-charterer">
                          <span>Beneficio Neto Fletador:</span>
                          <span>${netCharterer.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>
                        </li>
                        <li className="flex justify-between font-bold text-indigo-900 text-sm net-profit-owner">
                          <span>Beneficio Neto Armador:</span>
                          <span>${netOwner.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>
                        </li>
                        {tce > 0 && (
                          <li className="flex justify-between font-bold text-blue-900 text-sm">
                            <span>TCE Estimado Armador:</span>
                            <span>${tce.toLocaleString('en-US', { maximumFractionDigits: 0 })} / Día</span>
                          </li>
                        )}
                      </>
                    )}
                  </ul>

                  {/* Comparativa Orientada al Cliente: Optimización de Estancia y Demoras */}
                  {Number.isFinite(dischargeRate) && dischargeRate > 0 && dischargeRate < optimalDischargeRate && (
                    <section
                      className="mt-4 print:mt-2 p-4 print:p-2 rounded-xl border border-blue-200 bg-blue-50/60 text-slate-800 shadow-xs flex flex-col gap-2 break-inside-avoid print:break-inside-avoid"
                      aria-label="Port turnaround optimization"
                    >
                      <h5 className="font-black uppercase text-xs tracking-wider flex items-center gap-1.5 text-blue-950">
                        <i className="fa-solid fa-clock-rotate-left text-blue-700" aria-hidden="true"></i>
                        {currentLang === 'en'
                          ? 'PORT TURNAROUND OPTIMIZATION & DEMURRAGE RISK MITIGATION'
                          : 'OPTIMIZACIÓN DE ESTANCIA EN PUERTO Y REDUCCIÓN DE EXPOSICIÓN A DEMORAS'}
                      </h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                        <div className="bg-white p-3 border border-amber-200 rounded-lg shadow-xs">
                          <span className="block text-slate-500 font-sans font-bold text-[10px] uppercase">
                            {currentLang === 'en' ? 'Current Scenario (Requested Rate)' : 'Escenario Base (Ritmo Solicitado)'}
                          </span>
                          <span className="font-bold text-slate-900 text-sm">
                            {dischargeRate.toLocaleString('en-US')} {currentLang === 'en' ? 'MT/day' : 'TM/día'}
                          </span>
                          <span className="block text-amber-800 font-bold mt-1 text-[11px] font-sans">
                            {currentLang === 'en' ? 'Longer turnaround · Higher demurrage exposure' : 'Mayor estancia en puerto · Mayor exposición a demoras'}
                          </span>
                        </div>
                        <div className="bg-emerald-50 p-3 border border-emerald-300 rounded-lg shadow-xs text-emerald-950">
                          <span className="block text-emerald-800 font-sans font-bold text-[10px] uppercase">
                            {currentLang === 'en' ? 'Optimized Proposal (Recommended Target)' : 'Propuesta Optimizada (Ritmo Recomendado)'}
                          </span>
                          <span className="font-bold text-emerald-900 text-sm">
                            {optimalDischargeRate.toLocaleString('en-US')} {currentLang === 'en' ? 'MT/day' : 'TM/día'}
                          </span>
                          <span className="block text-emerald-800 font-bold mt-1 text-[11px] font-sans">
                            {currentLang === 'en'
                              ? `Est. turnaround saved: ${Math.max(0.1, (cargoTons / dischargeRate) - (cargoTons / optimalDischargeRate)).toFixed(1)} days · Minimized risk`
                              : `Ahorro estimado: ${Math.max(0.1, (cargoTons / dischargeRate) - (cargoTons / optimalDischargeRate)).toFixed(1)} días · Reducción de riesgo`}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] font-medium text-slate-600">
                        {currentLang === 'en'
                          ? 'Increasing discharge productivity reduces berth stay and substantially mitigates commercial exposure to demurrage claims.'
                          : 'Incrementar la productividad de descarga reduce la estancia en muelle y mitiga sustancialmente la exposición comercial a demoras.'}
                      </p>
                    </section>
                  )}
                </div>
              </div>
            </div>

            {/* =================================================================== */}
            {/* PÁGINA 2: VALIDACIÓN TÉCNICA E HIDRODINÁMICA & CROQUIS NAVAL      */}
            {/* =================================================================== */}
            <div
              id="executive-page-2"
              className="space-y-5 print:space-y-2 text-slate-800 text-xs print:text-[10px] print:break-before-page"
            >
              
              <div
                className="border-b border-slate-300 pb-2 flex items-center justify-between"
                style={{ breakAfter: 'avoid', pageBreakAfter: 'avoid' }}
              >
                <div>
                  <h3 className="text-sm font-black uppercase tracking-tight text-slate-900">
                    {currentLang === 'en'
                      ? 'TECHNICAL VALIDATION, HYDRODYNAMICS & NAVAL STOWAGE'
                      : 'VALIDACIÓN TÉCNICA, ESTABILIDAD HIDRODINÁMICA Y PLANO DE ESTIBA'}
                  </h3>
                  <p className="text-[10px] text-slate-500">
                    {currentLang === 'en' ? 'IMO CSS Code & Intact Stability Criteria' : 'Cumplimiento Código CSS OMI & Criterio de Estabilidad Intacta'}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-bold uppercase">
                    {currentLang === 'en' ? 'PAGE 2 / 3' : 'PÁGINA 2 / 3'}
                  </span>
                </div>
              </div>

              {/* CROQUIS DEL BUQUE (VisualStowagePlan) */}
              <section
                id="executive-visual-stowage-section"
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs print:p-2 break-inside-auto print:break-inside-auto"
              >
                <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-blue-600 text-sm">📐</span>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                      {textOnly
                        ? 'STOWAGE ALLOCATION AND TECHNICAL VALIDATION'
                        : (currentLang === 'en' ? 'NAVAL SCHEMATIC & MATRIX STOWAGE PLAN' : 'CROQUIS NAVAL Y PLANO DE ESTIBA MATRICIAL')}
                    </h4>
                  </div>
                  <span className="text-[10px] font-mono font-bold text-slate-600">
                    {vesselDescription}
                  </span>
                </div>

                <VisualStowagePlan
                  textOnly={textOnly}
                  stowagePlan={stowagePlan}
                  vesselType={resolvedVesselType}
                  projectRef={estId}
                  voyageData={data}
                  hasDraftRestriction={hasDraftRestriction}
                  lang={currentLang}
                />
              </section>

              {/* ACORDEONES DE DATOS Y DESGLOSE INTERNO (Visibles solo en modo interno) */}
              <section id="executive-data-accordions" className="space-y-3">
                {/* 1. Desglose Break-Even (OCULTO EN MODO CLIENTE) */}
                {!isClientMode && (
                  <details className="bg-slate-50 p-3 rounded-lg border border-slate-200 cursor-pointer group hover:bg-slate-100 transition">
                    <summary className="font-bold text-slate-800 select-none flex justify-between items-center text-xs uppercase tracking-wider">
                      <span><i className="fa-solid fa-calculator text-indigo-600 mr-1.5 print:hidden"></i> FÓRMULAS Y DESGLOSE DE CÁLCULO BREAK-EVEN</span>
                      <i className="fa-solid fa-chevron-down text-slate-500 group-open:rotate-180 transition-transform print:hidden"></i>
                    </summary>
                    <div className="mt-3 pt-3 border-t border-slate-200 text-xs text-slate-600 space-y-1.5">
                      <p><strong>Fórmula:</strong> Coste Total Operativo / TM = Break Even</p>
                      <p><strong>Cálculo:</strong> ${costTotal.toLocaleString('en-US')} / {cargoTons.toLocaleString('en-US')} MT = <strong className="text-slate-900">${breakEven.toFixed(2)} / TM</strong></p>
                    </div>
                  </details>
                )}

                {/* 2. Costes de Combustible (OCULTO EN MODO CLIENTE) */}
                {!isClientMode && (
                  <details className="bg-slate-50 p-3 rounded-lg border border-slate-200 cursor-pointer group hover:bg-slate-100 transition">
                    <summary className="font-bold text-slate-800 select-none flex justify-between items-center text-xs uppercase tracking-wider">
                      <span><i className="fa-solid fa-gas-pump text-amber-600 mr-1.5 print:hidden"></i> COSTOS DE COMBUSTIBLE</span>
                      <i className="fa-solid fa-chevron-down text-slate-500 group-open:rotate-180 transition-transform print:hidden"></i>
                    </summary>
                    <div className="mt-3 pt-3 border-t border-slate-200 text-xs text-slate-600 space-y-1.5">
                      <p><strong>Gasto Total en Bunkers:</strong> ${costBunkers.toLocaleString('en-US')}</p>
                      <p><strong>Gasto de Combustible en Mar y Puerto:</strong> ${costBunkers.toLocaleString('en-US')}</p>
                    </div>
                  </details>
                )}

                {/* 3. Cálculos OPEX y Buque (OCULTO EN MODO CLIENTE) */}
                {!isClientMode && (
                  <details className="bg-slate-50 p-3 rounded-lg border border-slate-200 cursor-pointer group hover:bg-slate-100 transition">
                    <summary className="font-bold text-slate-800 select-none flex justify-between items-center text-xs uppercase tracking-wider">
                      <span><i className="fa-solid fa-anchor text-orange-600 mr-1.5 print:hidden"></i> CÁLCULOS OPEX Y CARACTERÍSTICAS BUQUE</span>
                      <i className="fa-solid fa-chevron-down text-slate-500 group-open:rotate-180 transition-transform print:hidden"></i>
                    </summary>
                    <div className="mt-3 pt-3 border-t border-slate-200 text-xs text-slate-600 space-y-1.5">
                      <p><strong>OPEX Diario Total:</strong> ${Math.round(opexDaily).toLocaleString('en-US')} / día (Total Viaje: ${costOpex.toLocaleString('en-US')})</p>
                      <p><strong>Especificaciones:</strong> DWT {dwt.toLocaleString('en-US')} · Clase: {vesselClass}</p>
                    </div>
                  </details>
                )}
              </section>
            </div>

            {/* =================================================================== */}
            {/* PÁGINA 3: INTELIGENCIA PORTUARIA, MAIN TERMS & FIRMAS             */}
            {/* =================================================================== */}
            <div
              id="executive-page-3"
              className="space-y-5 text-slate-800 text-xs print:break-before-page print:space-y-2 print:text-[10px]"
            >
              
              <div
                className="border-b border-slate-300 pb-2 flex items-center justify-between"
                style={{ breakAfter: 'avoid', pageBreakAfter: 'avoid' }}
              >
                <div>
                  <h3 className="text-sm font-black uppercase tracking-tight text-slate-900">
                    {currentLang === 'en'
                      ? 'PORT INTELLIGENCE & STIPULATED MAIN TERMS'
                      : 'INTELIGENCIA PORTUARIA Y TÉRMINOS PRINCIPALES ESTIPULADOS'}
                  </h3>
                  <p className="text-[10px] text-slate-500">
                    {currentLang === 'en'
                      ? 'Nautical restrictions, contractual terms & legal validity'
                      : 'Restricciones náuticas, condiciones operativas y validez legal'}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-bold uppercase">
                    {currentLang === 'en' ? 'PAGE 3 / 3' : 'PÁGINA 3 / 3'}
                  </span>
                </div>
              </div>

              {/* 4. Restricciones Portuarias y Calado (RESTRICCIONES PORTUARIAS Y CONDICIONES OPERATIVAS) */}
              <details className="bg-slate-50 p-4 rounded-xl border border-slate-200 cursor-pointer group hover:bg-slate-100 transition" open>
                <summary className="font-bold text-slate-800 select-none flex justify-between items-center text-xs uppercase tracking-wider">
                  <span>
                    <i className="fa-solid fa-circle-exclamation text-emerald-600 mr-1.5 print:hidden"></i>{' '}
                    {currentLang === 'en' ? 'PORT RESTRICTIONS & OPERATING CONDITIONS' : 'RESTRICCIONES PORTUARIAS Y CONDICIONES OPERATIVAS'}
                  </span>
                  <i className="fa-solid fa-chevron-down text-slate-500 group-open:rotate-180 transition-transform print:hidden"></i>
                </summary>
                {portRestrictionModel ? (
                  <PortRestrictionReportSection model={portRestrictionModel} />
                ) : (
                  <div className="mt-3 pt-3 border-t border-slate-200 text-xs text-slate-600 space-y-1.5">
                    <p><strong>{currentLang === 'en' ? 'Load Port (POL):' : 'Puerto de Carga (POL):'}</strong> {pol} · {currentLang === 'en' ? 'Draft and LOA validated as per nautical chart.' : 'Calado y eslora validados conforme a carta náutica.'}</p>
                    <p><strong>{currentLang === 'en' ? 'Discharge Port (POD):' : 'Puerto de Descarga (POD):'}</strong> {pod} · {operationalProfile === 'PNEUMATIC' ? (currentLang === 'en' ? 'Pneumatic connections and terminal draft to confirm.' : 'Conexiones neumáticas, compatibilidad de terminal y calado a confirmar.') : operationalProfile === 'RORO' ? (currentLang === 'en' ? 'Ramp access, deck space and axle loads to confirm.' : 'Acceso por rampas, superficie de cubierta y límites por eje a confirmar.') : (currentLang === 'en' ? 'Handling equipment and operative draft to confirm.' : 'Medios de manipulación y calado operativo a confirmar.')}</p>
                  </div>
                )}
              </details>

              {/* 5. CUMPLIMIENTO REGULATORIO, SANCIONES Y CONDICIONES DE PAGO */}
              {includeCompliance && (
                <div
                  id="executive-country-compliance-section"
                  className="break-inside-auto print:break-inside-auto"
                  dangerouslySetInnerHTML={{
                    __html: typeof buildRouteCountryComplianceSectionHtml === 'function'
                      ? buildRouteCountryComplianceSectionHtml(
                          routeCountryRisk.POL || (typeof window !== 'undefined' && window.currentRouteCountryRisk?.POL),
                          routeCountryRisk.POD || (typeof window !== 'undefined' && window.currentRouteCountryRisk?.POD),
                          { lang: currentLang, enabled: true }
                        )
                      : ''
                  }}
                />
              )}

              {/* 5. CLÁUSULAS ESTIPULADAS DINÁMICAS (DEL CONSTRUCTOR DE CLÁUSULAS) */}
              <section id="executive-stipulated-clauses" className="bg-slate-50 p-4 print:p-2.5 rounded-xl border border-slate-200 break-inside-auto print:break-inside-auto">
                <div className="flex items-center gap-2 mb-3 print:mb-1.5 border-b border-slate-200 pb-2 print:pb-1">
                  <span className="w-1.5 h-3.5 bg-blue-900 rounded-xs inline-block"></span>
                  <h4 id="executive-clauses-title" className="font-bold text-slate-800 text-xs print:text-[11px] uppercase tracking-wider">
                    {stipulatedClausesData.title}
                  </h4>
                </div>
                <ul id="executive-clauses-list" className="list-disc pl-5 space-y-2 print:space-y-1 text-xs print:text-[10px] text-slate-700 leading-relaxed print:leading-snug">
                  {stipulatedClausesData.clauses.map((clause, idx) => (
                    <li key={idx} className="pl-1">
                      {clause}
                    </li>
                  ))}
                </ul>
              </section>

              {/* 6. MADRE STRATEGIC AUDIT & FIXTURE RECAP */}
              {formattedMadreReport && (
                <section id="executive-madre-recap" className="mt-4 bg-slate-50 p-5 rounded-xl border border-teal-200 shadow-xs break-inside-auto print:break-inside-auto">
                  <div className="flex items-center gap-2 mb-3 border-b border-teal-200 pb-2">
                    <span className="w-1.5 h-3.5 bg-teal-800 rounded-xs inline-block"></span>
                    <span className="text-teal-700 text-base">🛡️</span>
                    <h4 id="executive-madre-recap-title" className="font-black text-teal-900 text-xs uppercase tracking-wider">
                      MADRE STRATEGIC AUDIT &amp; FIXTURE RECAP
                    </h4>
                  </div>
                  <div id="executive-madre-recap-content" className="text-xs text-slate-800 leading-relaxed font-sans whitespace-pre-line bg-white p-4 rounded-lg border border-slate-200 shadow-inner">
                    {formattedMadreReport}
                  </div>
                </section>
              )}

              {/* Exención de responsabilidad y firmas */}
              <div className="mt-4 pt-4 border-t border-slate-300 break-inside-avoid">
                <h5 className="font-bold text-[10px] uppercase text-slate-700 mb-1">
                  {currentLang === 'en' ? 'DISCLAIMER & COMMERCIAL SIGNATURES' : 'EXENCIÓN DE RESPONSABILIDAD Y FIRMAS'}
                </h5>
                <p className="text-[9px] text-slate-500 leading-normal text-justify mb-4">
                  {currentLang === 'en'
                    ? 'Note: This commercial document is generated by SeaCharter Core PRO based on estimated navigational distances, theoretical fuel consumption, and currently applicable port tariffs. Subject to final contract confirmation (Fixture Recap) and formal charter party execution.'
                    : 'Nota legal: Este informe comercial es una estimación generada por SeaCharter Core PRO basada en distancias náuticas, consumos teóricos y tarifas portuarias vigentes. No constituye compromiso vinculante hasta la firma formal de la póliza de fletamento.'}
                </p>
                <div className="grid grid-cols-2 gap-8 text-center pt-2">
                  <div>
                    <div className="border-b border-slate-400 w-3/4 mx-auto mb-1.5 h-8"></div>
                    <p className="text-[10px] font-bold text-slate-800">
                      {currentLang === 'en' ? 'For and on behalf of Owners' : 'Por el Armador / For Owners'}
                    </p>
                    <p className="text-[8px] text-slate-500">
                      {currentLang === 'en' ? 'Authorized Signature & Stamp' : 'Firma autorizada y sello'}
                    </p>
                  </div>
                  <div>
                    <div className="border-b border-slate-400 w-3/4 mx-auto mb-1.5 h-8"></div>
                    <p className="text-[10px] font-bold text-slate-800">
                      {currentLang === 'en' ? 'For and on behalf of Charterers' : 'Por el Fletador / For Charterers'}
                    </p>
                    <p className="text-[8px] text-slate-500">
                      {currentLang === 'en' ? 'Authorized Signature & Stamp' : 'Firma autorizada y sello'}
                    </p>
                  </div>
                </div>
              </div>

            </div>

          </div>

          {/* PANEL DERECHO (40% en Desktop, oculto al imprimir): CONSTRUCTOR DE CLÁUSULAS & SEMÁFORO DE RIESGO */}
          <div className="w-full lg:w-[40%] shrink-0 no-print print:hidden">
            <ClauseConstructorPanel
              userRole={activeRole}
              onRoleChange={handleRoleChange}
              clauses={clauses}
              onClausesChange={setClauses}
              context={{
                cargoType,
                vesselType: reportVessel.type,
                demurrageRate: resolveDemurrageRate(data),
                hasDraftRestriction,
                portConstraints: sanitizedPorts,
                route: { pol, pod },
              }}
              madreAuditResult={madreAuditResult}
              onMadreAudit={handleMadreAudit}
              isAuditing={isAuditingMadre}
              lang={currentLang}
            />
          </div>

        </div>

        {/* Pie del modal: Controles de Acción */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-4 sm:p-5 bg-slate-50">
          <button
            id="btn-close-executive-report"
            type="button"
            onClick={onClose}
            className="rounded-lg bg-white hover:bg-slate-100 border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 transition"
          >
            {currentLang === 'en' ? 'Close' : 'Cerrar'}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {/* Selector de Idioma en pie de página */}
            <div className="inline-flex items-center rounded-lg p-1 bg-slate-100 border border-slate-200 gap-1">
              <button
                type="button"
                id="btn-footer-report-lang-es"
                data-lang-btn="es"
                onClick={() => handleLanguageChange('es')}
                className={`px-2.5 py-1.5 text-xs font-bold rounded-md transition-colors ${
                  currentLang === 'es' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Español"
              >
                <span>🇪🇸 ES</span>
              </button>
              <button
                type="button"
                id="btn-footer-report-lang-en"
                data-lang-btn="en"
                onClick={() => handleLanguageChange('en')}
                className={`px-2.5 py-1.5 text-xs font-bold rounded-md transition-colors ${
                  currentLang === 'en' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="English"
              >
                <span>🇬🇧 EN</span>
              </button>
            </div>

            <button
              id="btn-print-internal-report"
              type="button"
              onClick={() => handlePrint(false)}
              className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold transition shadow-sm ${
                !isClientMode
                  ? 'bg-blue-600 hover:bg-blue-500 text-white ring-2 ring-blue-400'
                  : 'bg-white hover:bg-slate-100 border border-slate-300 text-slate-700'
              }`}
              title="Genera e imprime el reporte interno completo con desglose financiero"
            >
              <i className="fa-solid fa-print"></i>
              <span>🏢 Imprimir Reporte Interno</span>
            </button>

            <button
              id="btn-print-client-report"
              type="button"
              onClick={() => handlePrint(true)}
              className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold transition shadow-sm ${
                isClientMode
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white ring-2 ring-emerald-400'
                  : 'bg-white hover:bg-slate-100 border border-slate-300 text-slate-700'
              }`}
              title="Genera e imprime el reporte cliente censurando costes internos y márgenes"
            >
              <i className="fa-solid fa-print"></i>
              <span>👤 Imprimir Reporte Cliente</span>
            </button>

            <button
              id="btn-copy-executive-offer"
              type="button"
              onClick={handleCopyOffer}
              className="flex items-center gap-1.5 rounded-lg px-3.5 py-2.5 text-xs font-bold bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 transition shadow-sm"
              title={currentLang === 'en' ? 'Copy offer summary to clipboard' : 'Copiar propuesta comercial al portapapeles'}
            >
              <i className={copiedOffer ? "fa-solid fa-check text-emerald-600" : "fa-solid fa-copy"}></i>
              <span>{copiedOffer ? (currentLang === 'en' ? 'Copied!' : '¡Copiado!') : (currentLang === 'en' ? '📋 Copy Offer' : '📋 Copiar Oferta')}</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}

function PortRestrictionReportSection({ model }) {
  const isInternal = model.audience === 'internal';
  return (
    <div
      id="executive-port-restrictions"
      data-report-audience={model.audience}
      className="mt-3 pt-3 border-t border-slate-200 text-xs text-slate-700 space-y-3"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 print:grid-cols-2">
        {model.ports.map((port) => (
          <div
            key={port.role}
            data-port-role={port.role}
            className={`rounded-lg border bg-white p-3 break-inside-avoid ${port.status?.critical ? 'border-red-300' : 'border-slate-200'}`}
          >
            <h5 className="font-black text-slate-900 text-[11px] uppercase tracking-wide mb-1.5">{port.role} · {port.name}</h5>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              {port.lines.map((line) => (
                <React.Fragment key={line.key}>
                  <dt className="text-slate-500 font-semibold">{line.label}</dt>
                  <dd className="font-bold text-slate-800">{line.value}</dd>
                </React.Fragment>
              ))}
            </dl>
            {isInternal && port.status && (
              <p className={`mt-2 rounded-md px-2 py-1 font-bold ${port.status.critical ? 'bg-red-50 text-red-800 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>
                {port.status.text}
              </p>
            )}
            {port.warnings.length > 0 && (
              <div className="mt-2">
                <span className="block text-[10px] font-black uppercase tracking-wider text-amber-700">{model.labels.warnings}</span>
                <ul className="list-disc pl-4 mt-0.5 space-y-0.5 text-slate-700">
                  {port.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              </div>
            )}
          </div>
        ))}
      </div>

      {isInternal && model.summary && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg border border-slate-200 bg-white px-3 py-2">
          <span><span className="text-slate-500 font-semibold">{model.summary.totalBufferLabel}:</span> <strong className="font-mono">{model.summary.totalBuffer}</strong></span>
          {model.summary.cargoCut && (
            <span><span className="text-slate-500 font-semibold">{model.summary.cargoCutLabel}:</span> <strong className="font-mono">{model.summary.cargoCut}</strong></span>
          )}
          {model.summary.breakEvenImpact && (
            <span><span className="text-slate-500 font-semibold">{model.summary.breakEvenImpactLabel}:</span> <strong className="font-mono text-red-700">{model.summary.breakEvenImpact}</strong></span>
          )}
        </div>
      )}

      {isInternal ? (
        model.clauses?.length > 0 && (
          <div>
            <span className="block text-[10px] font-black uppercase tracking-wider text-slate-500">{model.labels.clauses}</span>
            <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
              {model.clauses.map((clause, index) => <li key={index}>{clause}</li>)}
            </ul>
          </div>
        )
      ) : (
        model.ports.some((port) => port.conditions.length) && (
          <div>
            <span className="block text-[10px] font-black uppercase tracking-wider text-slate-500">{model.labels.conditions}</span>
            <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
              {model.ports.flatMap((port) => port.conditions).map((condition, index) => <li key={index}>{condition}</li>)}
            </ul>
          </div>
        )
      )}
      <p className="text-[10px] text-slate-400">{model.labels.source}</p>
    </div>
  );
}
