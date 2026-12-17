/**
 * SeaCharter Core PRO — Motor de Reglas Deterministas de Cláusulas y Semáforo de Riesgo (Capa 1)
 *
 * Catálogo modular de cláusulas marítimas con evaluación bidireccional inmediata (0 ms):
 * - Perspectiva simétrica: Armador (OWNER) vs Fletador (CHARTERER).
 * - Disparadores automáticos por restricciones de puerto (Calado / FWA) y compatibilidad buque/carga.
 * - Sin llamadas de red externas en Capa 1.
 */

import { classifyCargoAndVesselMode } from './cargo-mode-classifier.mjs';

export const CLAUSE_CATALOG_IDS = Object.freeze([
  'poliza_ley',
  'base_flete',
  'wibon',
  'laytime_base',
  'demurrage_despatch',
  'condiciones_pago',
  'calado_alije',
  'equipo_buque',
]);

/**
 * Normaliza si la carga es clínker o granel mineral no neumático.
 */
export function isClinkerCargo(cargoName = '') {
  const norm = String(cargoName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /\b(clinker|clinker\s*de\s*cemento|cement\s*clinker|klinker|arido|grava|mineral|chatarra|scrap)\b/i.test(norm);
}

/**
 * Normaliza si el buque o cláusula indica cementero neumático.
 */
export function isPneumaticVesselOrClause(vesselType = '', clauseText = '') {
  const combined = `${vesselType} ${clauseText}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /\b(pneumatic|neumatico|neumatica|cement\s*carrier|cementero|sealed\s*holds|bodegas?\s*selladas?)\b/i.test(combined);
}

/**
 * Resuelve la tasa de demoras activa consultando el estado del expediente o el DOM de la calculadora antes de caer al fallback de 12000.
 */
export function resolveDemurrageRate(context = {}) {
  const d = context || {};
  const candidates = [
    d.demurrageRate,
    d.recommendedDemurrage,
    d.demurrageSuggested,
    d.demurrageUSDDay,
    d.demurrageUsdDay,
    d.demurrage,
    d.demurrage_rate,
    d.demurrageDailyRateUsd,
    d.recommendedDemurrageUsdDay,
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
      ws.recommendedDemurrageUsdDay,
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
 * Crea el catálogo inicial de cláusulas modulares a partir del contexto del viaje.
 */
export function buildInitialClauseCatalog(context = {}) {
  const demurrageRate = resolveDemurrageRate(context);

  const cargoClassification = classifyCargoAndVesselMode(context);
  const cargoName = String(context.cargoType || context.cargoProduct || context.commodity || 'Granel Sólido (Dry Bulk)');
  const clinker = isClinkerCargo(cargoName);
  const vesselType = String(context.vesselType || context.shipClass || context.vesselClass || '');
  const operationalProfile = String(context.operationalProfile || '').toUpperCase();
  const isBagged = Boolean(context.isBagged) || cargoClassification.isPackagedOverride;
  const isCementCarrierMode = cargoClassification.mode === 'cement_carrier';
  const isFertilizerMode = cargoClassification.mode === 'bulk_fertilizer';
  const isTimberBulkMode = cargoClassification.mode === 'timber_bulk';
  const isTimberDeckMode = cargoClassification.mode === 'timber_deck_breakbulk';
  const isBulkMode = cargoClassification.isBulk;

  // Determinar perfil operacional exacto si no viene explícito
  let profile = operationalProfile;
  if (!profile) {
    if (isCementCarrierMode || isPneumaticVesselOrClause(vesselType)) profile = 'PNEUMATIC';
    else if (/\b(roro|ro-ro|roll-on)\b/i.test(vesselType)) profile = 'RORO';
    else if (/\b(gearless|open\s*holds|bulk\s*carrier)\b/i.test(vesselType) && !/\bgeared\b/i.test(vesselType)) profile = 'GEARLESS';
    else profile = 'HANDYSIZE';
  }

  // Configuración de opciones y texto de equipo_buque según perfil operacional y modo de carga
  let defaultEquipoBuqueOption = 'geared';
  let defaultEquipoBuqueText = '';
  let equipoBuqueOptions = [];

  if (isCementCarrierMode || profile === 'PNEUMATIC' || isPneumaticVesselOrClause(vesselType)) {
    defaultEquipoBuqueOption = 'pneumatic';
    defaultEquipoBuqueText = 'Pneumatic Equipment & Sealed Holds: gearless cement carrier; loading and discharging exclusively through airtight hoses and pneumatic equipment into sealed, dry holds. No shore cranes required. Operations strictly suspended during precipitation.';
    equipoBuqueOptions = [
      {
        id: 'pneumatic',
        label: 'Pneumatic Cement Carrier (Sealed Holds)',
        text: 'Pneumatic Equipment & Sealed Holds: gearless cement carrier; loading and discharging exclusively through airtight hoses and pneumatic equipment into sealed, dry holds. No shore cranes required. Operations strictly suspended during precipitation.',
      },
    ];
  } else if (isFertilizerMode) {
    defaultEquipoBuqueOption = 'fertilizer_clean';
    defaultEquipoBuqueText = 'Holds clean, dry, odor-free and hatch covers strictly weathertight (hose-tested). Operations suspended under rain or high humidity. Post-discharge washing and disposal per MARPOL Annex V for Charterers\' account.';
    equipoBuqueOptions = [
      {
        id: 'fertilizer_clean',
        label: 'Weathertight Holds & Fertilizer Care (MARPOL Annex V)',
        text: 'Holds clean, dry, odor-free and hatch covers strictly weathertight (hose-tested). Operations suspended under rain or high humidity. Post-discharge washing and disposal per MARPOL Annex V for Charterers\' account.',
      },
    ];
  } else if (isTimberDeckMode) {
    defaultEquipoBuqueOption = 'timber_deck';
    defaultEquipoBuqueText = 'Timber Deck Cargo Gear: stanchions, uprights, chains and lashing materials provided and fitted by Charterers under Master\'s supervision complying with IMO TDC Code.';
    equipoBuqueOptions = [
      {
        id: 'timber_deck',
        label: 'Timber Deck Securing (IMO TDC Code)',
        text: 'Timber Deck Cargo Gear: stanchions, uprights, chains and lashing materials provided and fitted by Charterers under Master\'s supervision complying with IMO TDC Code.',
      },
    ];
  } else if (profile === 'GEARLESS') {
    defaultEquipoBuqueOption = 'gearless';
    defaultEquipoBuqueText = 'Gearless operations: terminal handling equipment and stowage arrangements shall be agreed before fixing.';
    equipoBuqueOptions = [
      {
        id: 'gearless',
        label: 'Gearless Bulker (Terminal Handling Equipment)',
        text: 'Gearless operations: terminal handling equipment and stowage arrangements shall be agreed before fixing.',
      },
    ];
  } else if (profile === 'RORO') {
    defaultEquipoBuqueOption = 'roro';
    defaultEquipoBuqueText = 'Roll-on / roll-off operations via vessel ramps, subject to certified ramp SWL, axle loads, deck clearance and securing requirements. Stowage capacity shall be assessed by deck surface (m²) and lane metres using declared unit dimensions and weights. Charterers shall provide stevedores and lashing under Master’s supervision.';
    equipoBuqueOptions = [
      {
        id: 'roro',
        label: 'Ro-Ro Operations (Stern Ramp & Decks)',
        text: 'Roll-on / roll-off operations via vessel ramps, subject to certified ramp SWL, axle loads, deck clearance and securing requirements. Stowage capacity shall be assessed by deck surface (m²) and lane metres using declared unit dimensions and weights. Charterers shall provide stevedores and lashing under Master’s supervision.',
      },
    ];
  } else if (isBagged) {
    defaultEquipoBuqueOption = 'geared_bagged';
    defaultEquipoBuqueText = 'Geared operations: use of certified onboard cranes is mandatory within SWL. Sacks / big bags shall be handled with certified slings; grabs shall not be used on bagged cargo.';
    equipoBuqueOptions = [
      {
        id: 'geared_bagged',
        label: 'Geared Vessel (Certified Cranes & Slings)',
        text: 'Geared operations: use of certified onboard cranes is mandatory within SWL. Sacks / big bags shall be handled with certified slings; grabs shall not be used on bagged cargo.',
      },
    ];
  } else {
    // Bulker estándar / Handysize / Supramax
    defaultEquipoBuqueOption = 'geared';
    defaultEquipoBuqueText = "Vessel equipped with ship's cranes/derricks with minimum SWL 30 MT and cargo grabs in good working order. Breakdown time of vessel's gear not to count as laytime.";
    equipoBuqueOptions = [
      {
        id: 'geared',
        label: 'Geared Bulk Carrier + Grabs (Grúas y Cucharas)',
        text: "Vessel equipped with ship's cranes/derricks with minimum SWL 30 MT and cargo grabs in good working order. Breakdown time of vessel's gear not to count as laytime.",
      },
    ];
  }

  // Base de flete según modo
  let baseFleteText = 'Freight terms: FIOST (Free In and Out, Spout Trimmed) BSS 1/1 (1 Safe Port / 1 Safe Berth each end). Cargo to be loaded, stowed, spout trimmed and discharged by Charterers free of any risk, liability and expense to Owners.';
  let baseFleteTitle = 'Base de Flete y Estiba (FIOST BSS 1/1)';
  if (isCementCarrierMode) {
    baseFleteTitle = 'Base de Flete y Operativa Neumática (FIO BSS 1/1)';
    baseFleteText = 'Freight terms: FIO Pneumatic (Free In and Out via vessel\'s closed pneumatic system) BSS 1/1 (1 Safe Port / 1 Safe Berth each end). Cargo to be loaded and discharged through airtight hoses and vessel manifolds by Charterers free of expense and risk to Owners. Zero tolerance to moisture.';
  } else if (isTimberDeckMode) {
    baseFleteTitle = 'Base de Flete y Estiba Forestal (FIOSLSD TDC Code)';
    baseFleteText = 'Freight terms: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged) BSS 1/1 under IMO TDC Code. Deck cargo loaded strictly at Charterers\' risk and expense. Uprights and lashings for Charterers\' account.';
  } else if (isBulkMode) {
    baseFleteTitle = 'Base de Flete y Estiba a Granel (FIOT BSS 1/1)';
    baseFleteText = 'Freight terms: FIOT (Free In and Out and Trimmed) BSS 1/1 (1 Safe Port / 1 Safe Berth each end). Cargo to be loaded, spout trimmed and discharged by Charterers free of risk, expense and liability to Owners.';
  }

  // Cláusula de daños / contaminación según modo
  let danosTitle = 'Daños de Estibadores (Stevedore Damage)';
  let danosText = "Stevedores deemed Charterers' servants. Any stevedore damage to be notified in writing by Master to stevedores/Charterers within 24 hours of occurrence (or prior to sailing). Any damage affecting seaworthiness or class to be fully repaired prior to sailing at Charterers' time and expense.";
  if (isCementCarrierMode) {
    danosTitle = 'Daños en Equipos y Contaminación de Silos (Equipment Damage & Contamination)';
    danosText = "Any damage to vessel's pneumatic manifolds, discharge pipes, compressors, valves, or silo contamination resulting from wet/substandard cargo or terminal operation shall be notified in writing within 24 hours of occurrence. Any damage affecting vessel's seaworthiness, Class, or cargo discharging capability shall be repaired prior to sailing strictly at Charterers' time and expense.";
  }

  return [
    {
      id: 'poliza_ley',
      number: 1,
      title: 'Marco Contractual y Arbitraje (Charter Party & Law)',
      category: 'legal',
      active: true,
      text: "Charter Party standard: GENCON 1994 form · English Law & LMAA Terms. Owners' Agents at both ends. BIMCO Sanctions Clause for Voyage Charter Parties and BIMCO ISPS/MTSA Clause deemed incorporated. All subjects to be lifted within 48 working hours.",
      defaultText: "Charter Party standard: GENCON 1994 form · English Law & LMAA Terms. Owners' Agents at both ends. BIMCO Sanctions Clause for Voyage Charter Parties and BIMCO ISPS/MTSA Clause deemed incorporated. All subjects to be lifted within 48 working hours.",
      options: null,
      selectedOption: null,
      custom: false,
    },
    {
      id: 'base_flete',
      number: 2,
      title: baseFleteTitle,
      category: 'freight',
      active: true,
      text: baseFleteText,
      defaultText: baseFleteText,
      options: null,
      selectedOption: null,
      custom: false,
    },
    {
      id: 'wibon',
      number: 3,
      title: 'Presentación NOR y Congestión (WIBON / WIFPON / WCCON / WIPON)',
      category: 'laytime',
      active: true,
      text: 'Notice of Readiness (NOR) may be tendered whether in berth or not (WIBON), whether in free pratique or not (WIFPON), whether customs cleared or not (WCCON), whether in port or not (WIPON), day or night, Sundays and holidays included (SHINC).',
      defaultText: 'Notice of Readiness (NOR) may be tendered whether in berth or not (WIBON), whether in free pratique or not (WIFPON), whether customs cleared or not (WCCON), whether in port or not (WIPON), day or night, Sundays and holidays included (SHINC).',
      options: null,
      selectedOption: null,
      custom: false,
    },
    {
      id: 'laytime_base',
      number: 4,
      title: 'Cómputo de Plancha (Laytime Calculation)',
      category: 'laytime',
      active: true,
      selectedOption: 'PWWD SHINC',
      options: [
        {
          id: 'PWWD SHINC',
          label: 'PWWD SHINC (Sundays & Holidays Included)',
          text: 'Laytime for loading and discharging shall be computed on the basis of Weather Working Days of 24 consecutive hours, Sundays and Holidays Included (PWWD SHINC).',
        },
        {
          id: 'PWWD SHEX',
          label: 'PWWD SHEX (Sundays & Holidays Excluded)',
          text: 'Laytime for loading and discharging shall be computed on the basis of Weather Working Days of 24 consecutive hours, Sundays and Holidays Excluded (PWWD SHEX).',
        },
      ],
      text: 'Laytime for loading and discharging shall be computed on the basis of Weather Working Days of 24 consecutive hours, Sundays and Holidays Included (PWWD SHINC).',
      defaultText: 'Laytime for loading and discharging shall be computed on the basis of Weather Working Days of 24 consecutive hours, Sundays and Holidays Included (PWWD SHINC).',
      custom: false,
    },
    {
      id: 'demurrage_despatch',
      number: 5,
      title: 'Tasa Diaria de Demoras y Despacho (Demurrage & Despatch)',
      category: 'demurrage',
      active: true,
      selectedOption: 'Free Despatch (FD)',
      rateUsdDay: demurrageRate,
      options: [
        {
          id: 'Free Despatch (FD)',
          label: 'Free Despatch (FD) - Sin bonificación',
          text: `Demurrage at loading and discharging ports shall be USD ${Math.round(demurrageRate).toLocaleString('en-US')}/day or pro rata. Free Despatch (FD) to apply at both ends.`,
        },
        {
          id: 'DHDWTS',
          label: 'DHDWTS (Despatch Half Demurrage Working Time Saved)',
          text: `Demurrage at loading and discharging ports shall be USD ${Math.round(demurrageRate).toLocaleString('en-US')}/day or pro rata. Despatch on all working time saved to be paid at USD ${Math.round(demurrageRate / 2).toLocaleString('en-US')}/day (DHDWTS) at both ends.`,
        },
      ],
      text: `Demurrage at loading and discharging ports shall be USD ${Math.round(demurrageRate).toLocaleString('en-US')}/day or pro rata. Free Despatch (FD) to apply at both ends.`,
      defaultText: `Demurrage at loading and discharging ports shall be USD ${Math.round(demurrageRate).toLocaleString('en-US')}/day or pro rata. Free Despatch (FD) to apply at both ends.`,
      custom: false,
    },
    {
      id: 'condiciones_pago',
      number: 6,
      title: 'Condiciones de Pago del Flete (Payment Terms)',
      category: 'payment',
      active: true,
      selectedOption: '100% BBB',
      options: [
        {
          id: '100% BBB',
          label: '100% BBB (3 días bancarios tras B/L)',
          text: 'Freight to be paid 100% Before Breaking Bulk (BBB), within 3 banking days after completion of loading and signing/releasing Bills of Lading, free of discount and non-returnable cargo and/or vessel lost or not lost.',
        },
        {
          id: '95% BBB / 5% saldo',
          label: '95% BBB / 5% saldo tras descarga final',
          text: 'Freight to be paid 95% Before Breaking Bulk (BBB) within 3 banking days after B/L issuance; balance 5% to be settled upon final discharge and mutual agreement of laytime/demurrage calculations.',
        },
      ],
      text: 'Freight to be paid 100% Before Breaking Bulk (BBB), within 3 banking days after completion of loading and signing/releasing Bills of Lading, free of discount and non-returnable cargo and/or vessel lost or not lost.',
      defaultText: 'Freight to be paid 100% Before Breaking Bulk (BBB), within 3 banking days after completion of loading and signing/releasing Bills of Lading, free of discount and non-returnable cargo and/or vessel lost or not lost.',
      custom: false,
    },
    {
      id: 'calado_alije',
      number: 7,
      title: 'Calado Seguro, Agua Dulce (FWA) y Alije (Always Safely Afloat & Lightering)',
      category: 'nautical',
      active: true,
      text: "Vessel to arrive and depart always safely afloat (Always Safely Afloat - NAABSA excluded). Cargo quantity to be adjusted +/- 5% at Owners' option (MOLOO) to respect effective port and freshwater arrival draft limits. If lightering is required at POD, all time and expenses shall be for Charterers' account.",
      defaultText: "Vessel to arrive and depart always safely afloat (Always Safely Afloat - NAABSA excluded). Cargo quantity to be adjusted +/- 5% at Owners' option (MOLOO) to respect effective port and freshwater arrival draft limits. If lightering is required at POD, all time and expenses shall be for Charterers' account.",
      options: null,
      selectedOption: null,
      custom: false,
    },
    {
      id: 'equipo_buque',
      number: 8,
      title: 'Equipamiento del Buque y Manipulación de Carga (Ship Equipment & Handling)',
      category: 'operational',
      active: true,
      selectedOption: defaultEquipoBuqueOption,
      options: equipoBuqueOptions,
      equipoBuqueOptions,
      text: defaultEquipoBuqueText,
      defaultText: defaultEquipoBuqueText,
      custom: false,
    },
    {
      id: 'danos_estibadores',
      number: 9,
      title: danosTitle,
      category: 'operational',
      active: true,
      text: danosText,
      defaultText: danosText,
      options: null,
      selectedOption: null,
      custom: false,
    },
  ];
}

/**
 * Evalúa determinísticamente el riesgo de una cláusula individual (Capa 1).
 *
 * @param {object} clause Cláusula a evaluar
 * @param {object} context Contexto de la operación
 * @returns {{ level: 'verde'|'ambar'|'rojo', label: string, impact: string, blocking?: boolean }}
 */
export function evaluateClauseRisk(clause, context = {}) {
  const role = String(context.userRole || context.role || 'OWNER').toUpperCase();
  const isOwner = role === 'OWNER';
  const isActive = Boolean(clause?.active);
  const selected = clause?.selectedOption;
  const cargoName = String(context.cargoType || context.cargoProduct || context.commodity || '');
  const isClinker = isClinkerCargo(cargoName);
  const hasDraftRestriction = Boolean(context.hasDraftRestriction || context.portConstraints?.hasDraftRestriction);

  switch (clause.id) {
    case 'danos_estibadores': {
      if (isOwner) {
        return {
          level: 'verde',
          label: 'Te protege',
          impact: 'Te protege: exige notificación en 24h y reparación previa al zarpe de cualquier daño que afecte navegabilidad o Clase.',
        };
      }
      return {
        level: 'ambar',
        label: 'Aceptable',
        impact: 'Condición estándar: asumes responsabilidad por daños de estiba con notificación en 24h y reparación de daños críticos.',
      };
    }
    case 'wibon': {
      if (isOwner) {
        if (isActive) {
          return {
            level: 'verde',
            label: 'Te protege',
            impact: 'Te protege: te faculta para emitir NOR desde el fondeadero y devengar demoras aunque el muelle esté ocupado por congestión portuaria.',
          };
        }
        return {
          level: 'rojo',
          label: 'Riesgo alto',
          impact: 'Riesgo alto: sin WIBON absorbes toda la espera por congestión portuaria sin poder cobrar demoras.',
        };
      } else {
        // CHARTERER
        if (isActive) {
          return {
            level: 'rojo',
            label: 'Riesgo alto',
            impact: 'Cuidado: activar WIBON permite presentar NOR en fondeadero y empieza a consumir tus días de plancha antes de atracar (alto riesgo de demoras en puertos congestionados).',
          };
        }
        return {
          level: 'verde',
          label: 'Te protege',
          impact: 'Te protege: la plancha no empezará a correr hasta que el buque esté efectivamente atracado en muelle operativo (Berth Charter Party).',
        };
      }
    }

    case 'base_flete': {
      if (isOwner) {
        if (isActive) {
          return {
            level: 'verde',
            label: 'Te protege',
            impact: 'Te protege: la carga, estiba, trimado y descarga son por cuenta, riesgo y gasto exclusivo del fletador (FIOST BSS 1/1).',
          };
        }
        return {
          level: 'rojo',
          label: 'Riesgo alto',
          impact: 'Riesgo alto: sin FIOST, el armador corre el riesgo de asumir costes de estiba y manipulación en muelle (Liner Terms).',
        };
      } else {
        // CHARTERER
        if (isActive) {
          return {
            level: 'ambar',
            label: 'Coste asumido',
            impact: 'Coste asumido: el fletador debe contratar y asumir los costes de estibadores tanto en puerto de carga como de descarga.',
          };
        }
        return {
          level: 'verde',
          label: 'Favorable al fletador',
          impact: 'Favorable: sin FIOST o bajo términos Gross/Liner, los gastos portuarios de estiba corresponden al armador.',
        };
      }
    }

    case 'laytime_base': {
      if (!isActive) {
        return {
          level: 'rojo',
          label: 'Riesgo crítico',
          impact: 'Riesgo crítico: omitir la cláusula de plancha deja sin base legal el cómputo de tiempo en puerto y el devengo de demoras.',
        };
      }
      const isShinc = selected ? selected === 'PWWD SHINC' : (clause.text ? /SHINC/i.test(clause.text) : true);
      if (isShinc) {
        if (isOwner) {
          return {
            level: 'verde',
            label: 'Te protege',
            impact: 'Te protege: domingos y festivos cuentan como plancha (SHINC), acelerando el cobro o penalizando la inactividad en festivos.',
          };
        }
        return {
          level: 'ambar',
          label: 'Desventaja para Fletador',
          impact: 'Cuidado: con SHINC los domingos y festivos consumen tus días de plancha, incluso si la terminal o aduana permanecen cerradas.',
        };
      } else {
        // SHEX
        if (isOwner) {
          return {
            level: 'ambar',
            label: 'Negociable',
            impact: 'Negociable: la plancha se detiene los fines de semana y festivos (SHEX), asumiendo el buque la paralización sin compensación.',
          };
        }
        return {
          level: 'verde',
          label: 'Te protege',
          impact: 'Te protege: domingos y festivos quedan excluidos del cómputo de plancha (SHEX), evitando demoras durante descansos portuarios.',
        };
      }
    }

    case 'demurrage_despatch': {
      if (!isActive) {
        return {
          level: 'rojo',
          label: 'Riesgo alto',
          impact: 'Riesgo alto: sin tasa pactada de demoras, cualquier exceso de tiempo en muelle queda sujeto a liquidación judicial.',
        };
      }
      const isFreeDespatch = selected ? selected === 'Free Despatch (FD)' : (clause.text ? /Free\s*Despatch/i.test(clause.text) : true);
      if (isFreeDespatch) {
        if (isOwner) {
          return {
            level: 'verde',
            label: 'Te protege',
            impact: 'Te protege: si el fletador agiliza la operativa, el armador no debe abonar ninguna bonificación por pronto despacho.',
          };
        }
        return {
          level: 'ambar',
          label: 'Desventaja fletador',
          impact: 'Desventaja: con Free Despatch no recibes premio económico alguno aunque agilices la operativa y ahorres días al buque.',
        };
      } else {
        // DHDWTS
        if (isOwner) {
          return {
            level: 'ambar',
            label: 'Coste potencial',
            impact: 'Coste potencial: deberás abonar la mitad de la tasa de demoras por cada día de tiempo útil ahorrado por el fletador.',
          };
        }
        return {
          level: 'verde',
          label: 'Te protege / Incentivo',
          impact: 'Te protege / incentivo: cobras el 50% de la tasa de demoras por cada día laborable de plancha ahorrado al buque (DHDWTS).',
        };
      }
    }

    case 'condiciones_pago': {
      if (!isActive) {
        return {
          level: 'rojo',
          label: 'Riesgo contractual',
          impact: 'Riesgo crítico: omite el momento y medio de pago del flete pactado.',
        };
      }
      const is100BBB = selected ? selected === '100% BBB' : (clause.text ? /100%\s*BBB/i.test(clause.text) : true);
      if (is100BBB) {
        if (isOwner) {
          return {
            level: 'verde',
            label: 'Te protege',
            impact: 'Te protege: cobro del 100% del flete asegurado antes de comenzar la descarga (Before Breaking Bulk).',
          };
        }
        return {
          level: 'ambar',
          label: 'Desembolso anticipado',
          impact: 'Desembolso anticipado: debes abonar el 100% del flete antes de comprobar la descarga y entrega de la mercancía.',
        };
      } else {
        // 95% BBB / 5% saldo
        if (isOwner) {
          return {
            level: 'ambar',
            label: 'Riesgo financiero',
            impact: 'Riesgo financiero: retención del 5% del flete pendiente de liquidación final, con posible dilatación del cobro.',
          };
        }
        return {
          level: 'verde',
          label: 'Te protege',
          impact: 'Te protege: retienes el 5% del flete como garantía para liquidar demoras o faltantes tras la descarga.',
        };
      }
    }

    case 'calado_alije': {
      if (hasDraftRestriction) {
        if (!isActive) {
          return {
            level: 'rojo',
            label: 'Riesgo crítico bloqueante',
            impact: 'Restricción de calado detectada en destino: desactivar esta cláusula te expone a flete muerto o costes de alije.',
            blocking: true,
          };
        }
        return {
          level: 'verde',
          label: 'Te protege',
          impact: 'Te protege: estipula expresamente Always Safely Afloat, margen MOLOO de ajuste y que el alije corre por cuenta del fletador ante calado restringido.',
        };
      }
      // Sin restricción detectada
      if (isActive) {
        return {
          level: 'verde',
          label: 'Te protege',
          impact: 'Estándar náutico: buque siempre a flote (Always Safely Afloat) y protección ante variaciones imprevistas de marea y calado.',
        };
      }
      return {
        level: 'ambar',
        label: 'Precaución',
        impact: 'Precaución: omite la garantía expresa de buque siempre a flote y regulación de alije.',
      };
    }

    case 'equipo_buque': {
      const isPneumatic = selected === 'pneumatic' || isPneumaticVesselOrClause('', clause.text);
      if (isClinker && isPneumatic) {
        return {
          level: 'rojo',
          label: 'Incompatibilidad Técnica Crítica',
          impact: 'Incompatibilidad técnica crítica: El clínker es un material rocoso/granular abrasivo que no puede transportarse ni descargarse mediante sistemas neumáticos de cemento en polvo.',
          blocking: true,
        };
      }
      if (!isActive) {
        return {
          level: 'ambar',
          label: 'Omisión operativa',
          impact: 'Precaución: omite la especificación expresa de grúas/cucharas o medios de descarga.',
        };
      }
      return {
        level: 'verde',
        label: 'Técnicamente Compatible',
        impact: 'Compatible: equipamiento de manipulación adecuado para las características físicas y operativas de la carga.',
      };
    }

    case 'poliza_ley': {
      if (isActive) {
        return {
          level: 'verde',
          label: 'Marco Seguro',
          impact: 'Marco contractual estándar GENCON 1994 bajo Ley Inglesa y arbitraje LMAA Londres (jurisdicción marítima de referencia).',
        };
      }
      return {
        level: 'ambar',
        label: 'Indeterminación legal',
        impact: 'Indeterminación de ley aplicable y fuero arbitral para resolución de litigios de fletamento.',
      };
    }

    default: {
      // Cláusulas Rider personalizadas
      if (isActive) {
        return {
          level: 'verde',
          label: 'Rider Activo',
          impact: 'Cláusula Rider personalizada incorporada al Fixture Recap.',
        };
      }
      return {
        level: 'ambar',
        label: 'Rider Inactivo',
        impact: 'Cláusula Rider excluida de la proforma final.',
      };
    }
  }
}

/**
 * Evalúa el blindaje contractual completo (puntuación 0-100% y contadores de alerta).
 */
export function evaluateContractShielding(clauses = [], context = {}) {
  let criticalCount = 0;
  let warningCount = 0;
  let protectiveCount = 0;

  const evaluatedClauses = clauses.map((clause) => {
    const risk = evaluateClauseRisk(clause, context);
    if (risk.level === 'rojo') criticalCount++;
    else if (risk.level === 'ambar') warningCount++;
    else if (risk.level === 'verde') protectiveCount++;
    return { ...clause, risk };
  });

  // Cálculo de blindaje contractual:
  // Base 100%. Cada crítico resta 25%, cada advertencia resta 10%.
  let score = 100 - (criticalCount * 25) - (warningCount * 10);
  if (score < 0) score = 0;
  if (score > 100) score = 100;

  return {
    score,
    criticalCount,
    warningCount,
    protectiveCount,
    evaluatedClauses,
  };
}

/**
 * Calcula el calado efectivo real de un puerto como el menor valor válido
 * entre effectiveDraftM, channelDraftHighM y berthDraftM (sin inventar datos).
 */
export function calculateEffectiveDraft(portData = {}) {
  const parseNum = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const profile = portData?.profile || portData || {};
  const candidates = [
    parseNum(profile.effectiveDraftM ?? profile.effective_draft_m ?? profile.effectiveDraft ?? profile.effective_draft),
    parseNum(profile.channelDraftHighM ?? profile.channel_draft_high_m ?? profile.channelDraftHigh ?? profile.channel_draft_high),
    parseNum(profile.berthDraftM ?? profile.berth_draft_m ?? profile.berthDraft ?? profile.berth_draft ?? profile.max_draft_m ?? profile.max_draft ?? profile.draft),
  ].filter((n) => n !== null);

  return candidates.length > 0 ? Math.min(...candidates) : null;
}

/**
 * Sanitiza las restricciones de puerto para el contexto de MADRE y del reporte.
 * Marca hasDraftRestriction = true ÚNICAMENTE cuando:
 * 1. Exista flag explícito de restricción crítica (fit.isCritical / has_restriction).
 * 2. El calado de llegada del buque (con corrección FWA si waterDensity < 1.025)
 *    supere el calado efectivo real del POL o POD (arrivalDraft > effectiveDraft).
 */
export function sanitizePortConstraints(polData = {}, podData = {}, vesselContext = {}) {
  const parseNum = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const polProfile = polData?.profile || polData || {};
  const podProfile = podData?.profile || podData || {};

  const polEffectiveDraft = calculateEffectiveDraft(polData);
  const podEffectiveDraft = calculateEffectiveDraft(podData);

  const podDensity = parseNum(podProfile.water_density ?? podProfile.density ?? podProfile.waterDensity) ?? 1.025;
  const isFresh = podDensity < 1.025;

  // Calado base del buque informado o estimado por DWT
  const shipBaseDraft = parseNum(
    vesselContext.loadedDraftM ??
    vesselContext.vesselDraft ??
    vesselContext.draftM ??
    vesselContext.draft ??
    vesselContext.vessel?.loadedDraftM ??
    vesselContext.vessel?.draft ??
    (vesselContext.dwt > 30000 ? 9.91 : 8.0)
  ) ?? 8.0;

  // Corrección FWA en POD si es agua dulce
  const explicitFwaMm = parseNum(podProfile.fwa_mm ?? polProfile.fwa_mm ?? podProfile.fwa ?? polProfile.fwa);
  const calculatedFwaM = isFresh ? (shipBaseDraft * (1.025 - podDensity)) / 1.025 : 0;
  const fwaM = explicitFwaMm ? explicitFwaMm / 1000 : calculatedFwaM;
  const arrivalDraft = Number((shipBaseDraft + fwaM).toFixed(2));

  // Flags explícitos de restricción crítica
  const explicitRestriction = Boolean(
    polData?.fit?.isCritical ||
    podData?.fit?.isCritical ||
    polData?.has_restriction ||
    podData?.has_restriction ||
    polData?.hasDraftRestriction ||
    podData?.hasDraftRestriction ||
    polProfile?.has_restriction ||
    podProfile?.has_restriction
  );

  // Superación del calado efectivo real
  const polExceeded = polEffectiveDraft !== null && shipBaseDraft > polEffectiveDraft;
  const podExceeded = podEffectiveDraft !== null && arrivalDraft > podEffectiveDraft;

  const hasDraftRestriction = explicitRestriction || polExceeded || podExceeded;

  return {
    pol: {
      name: polProfile?.name || polData?.name || 'POL',
      maxDraftM: polEffectiveDraft,
      effectiveDraftM: polEffectiveDraft,
      maxLoaM: parseNum(polProfile?.max_loa_m ?? polProfile?.loa),
      maxBeamM: parseNum(polProfile?.max_beam_m ?? polProfile?.beam),
      tidalWindowRequired: Boolean(polProfile?.tidal_window_required),
      fwaMm: parseNum(polProfile?.fwa_mm ?? polProfile?.fwa),
    },
    pod: {
      name: podProfile?.name || podData?.name || 'POD',
      maxDraftM: podEffectiveDraft,
      effectiveDraftM: podEffectiveDraft,
      maxArrivalDraftM: podEffectiveDraft,
      maxLoaM: parseNum(podProfile?.max_loa_m ?? podProfile?.loa),
      maxBeamM: parseNum(podProfile?.max_beam_m ?? podProfile?.beam),
      waterDensity: podDensity,
      isFreshWater: isFresh,
      tidalWindowRequired: Boolean(podProfile?.tidal_window_required),
      nightNavigationAllowed: podProfile?.night_navigation_allowed ?? null,
      fwaMm: parseNum(podProfile?.fwa_mm ?? podProfile?.fwa ?? (fwaM > 0 ? fwaM * 1000 : null)),
    },
    maxArrivalDraftM: podEffectiveDraft,
    effectiveDraftM: podEffectiveDraft,
    arrivalDraftM: arrivalDraft,
    fwaMm: parseNum(podProfile?.fwa_mm ?? polProfile?.fwa_mm ?? (fwaM > 0 ? fwaM * 1000 : null)),
    hasDraftRestriction,
  };
}
