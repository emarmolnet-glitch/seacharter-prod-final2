/**
 * AIS Draft Intelligence & Kinematic Operational Classifier
 * Phase 3 — Module for vessel draught condition, operational state, destination normalization, and telemetry freshness.
 */

export type LoadCondition = 'LADEN' | 'PART_LADEN' | 'BALLAST' | 'UNKNOWN';
export type OperationalState = 'MOORED' | 'ANCHORED' | 'UNDERWAY' | 'UNKNOWN';

export interface VesselAisInput {
  currentDraught?: number | string | null;
  maxDraft?: number | string | null;
  sog?: number | string | null;
  speed?: number | string | null;
  navStatus?: number | string | null;
  navigationalStatus?: number | string | null;
  rawDestination?: string | null;
  destination?: string | null;
  eta?: string | null;
  aisUpdatedAt?: string | Date | null;
  lastSeenAt?: string | Date | null;
  portsByCode?: Record<string, string>;
}

export interface VesselAisIntelligence {
  currentDraught: number | null;
  maxDraft: number | null;
  draftPct: number | null;
  loadCondition: LoadCondition;
  operationalState: OperationalState;
  statusLabel: string;
  rawDestination: string;
  cleanDestination: string;
  isForOrders: boolean;
  sog: number | null;
  navStatus: string | number | null;
  eta: string | null;
  aisUpdatedAt: string | null;
  aisAgeMinutes: number | null;
  isStale: boolean;
}

export interface FleetAisSummary {
  total: number;
  laden: number;
  partLaden: number;
  ballast: number;
  anchored: number;
  moored: number;
  underway: number;
  unknown: number;
}

const COMMON_PORT_CODES: Record<string, string> = {
  ESBCN: 'Barcelona (ES)',
  ESALG: 'Algeciras (ES)',
  ESVLC: 'Valencia (ES)',
  ESBIO: 'Bilbao (ES)',
  ESCIN: 'Castellón (ES)',
  ESTAG: 'Tarragona (ES)',
  ESGIJ: 'Gijón (ES)',
  ESCAR: 'Cartagena (ES)',
  ESVGO: 'Vigo (ES)',
  ESPAS: 'Pasajes (ES)',
  PTAVE: 'Aveiro (PT)',
  PTLEI: 'Leixões (PT)',
  PTLIS: 'Lisboa (PT)',
  PTSET: 'Setúbal (PT)',
  PTSIN: 'Sines (PT)',
  DZBJA: 'Bejaia (DZ)',
  DZMOS: 'Mostaganem (DZ)',
  DZORN: 'Oran (DZ)',
  DZALG: 'Algiers (DZ)',
  DZSKI: 'Skikda (DZ)',
  DZGHA: 'Ghazaouet (DZ)',
  DZAZW: 'Arzew (DZ)',
  DZAAE: 'Annaba (DZ)',
  DZJEN: 'Djen-Djen (DZ)',
  NLRTM: 'Rotterdam (NL)',
  BEANR: 'Antwerp (BE)',
  MACAS: 'Casablanca (MA)',
  MATNG: 'Tangier (MA)',
  MAJOR: 'Jorf Lasfar (MA)',
  FRFOS: 'Fos-sur-Mer (FR)',
  FRMRS: 'Marseille (FR)',
  ITGOA: 'Genoa (IT)',
  ITTRS: 'Trieste (IT)',
  GRPIR: 'Piraeus (GR)',
  TRIST: 'Istanbul (TR)',
  GIBGI: 'Gibraltar (GI)',
};

/**
 * Parses numeric draught value from number or string (e.g. "8.1", "8,1 m")
 */
function parseNumeric(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/\s*m$/i, '').replace(',', '.').trim();
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

/**
 * Normalizes AIS destination string, resolves UN/LOCODE, detects for-orders patterns.
 */
export function normalizeAisDestination(
  rawDest?: string | null,
  portsByCode?: Record<string, string>
): { cleanDestination: string; rawDestination: string; isForOrders: boolean } {
  const rawDestination = rawDest ? String(rawDest) : '';
  if (!rawDestination.trim()) {
    return { cleanDestination: '', rawDestination: '', isForOrders: false };
  }

  // Remove null characters, collapse multiple spaces, remove leading punctuation junk
  let clean = rawDestination
    .replace(/\0/g, '')
    .trim()
    .replace(/^[\s>.:=~/_\\-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Detect for orders
  const isForOrders = /\b(FOR\s*ORDERS|AWAIT(ING)?\s*ORDERS|ORDERS|F\s*\/?\s*O|TBN)\b/i.test(clean);

  // If it's solely a for-orders designation
  if (/^(FOR\s*ORDERS|ORDERS|TBN|F\s*\/?\s*O|AWAIT(ING)?\s*ORDERS)$/i.test(clean)) {
    return {
      cleanDestination: 'FOR ORDERS',
      rawDestination,
      isForOrders: true,
    };
  }

  // Check UN/LOCODE match: 2 country letters + optional space + 3 alpha/numeric characters
  const unlocodeMatch = clean.match(/^([A-Za-z]{2})(\s*)([A-Za-z0-9]{3})(?:[\s/_-]+(.*))?$/);
  if (unlocodeMatch) {
    const code5 = (unlocodeMatch[1] + unlocodeMatch[3]).toUpperCase();
    const country2 = unlocodeMatch[1].toUpperCase();
    const hasSpace = Boolean(unlocodeMatch[2] && unlocodeMatch[2].length > 0);
    const hasDigit = /\d/.test(unlocodeMatch[3]);
    const rest = (unlocodeMatch[4] || '').trim();

    // Check DB ports map first, then common port codes
    const resolvedName = portsByCode?.[code5] || COMMON_PORT_CODES[code5];
    if (resolvedName) {
      const extra = rest ? ` (${rest})` : '';
      return {
        cleanDestination: `${resolvedName}${extra}`,
        rawDestination,
        isForOrders,
      };
    }

    // Only format as "XX YYY" if original text had space or code contains a digit
    if (hasSpace || hasDigit) {
      const formattedCode = `${country2} ${unlocodeMatch[3].toUpperCase()}`;
      const extra = rest ? ` - ${rest}` : '';
      return {
        cleanDestination: `${formattedCode}${extra}`,
        rawDestination,
        isForOrders,
      };
    }
    // Otherwise, 5 letters without space (e.g. "CADIZ", "GIJON", "GENOA") fall through to port name formatting
  }

  // General port name: title case if fully uppercase
  if (/^[A-Z\s,.-]+$/.test(clean) && clean.length > 2) {
    clean = clean
      .toLowerCase()
      .split(' ')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  return {
    cleanDestination: clean,
    rawDestination,
    isForOrders,
  };
}

/**
 * Classifies vessel AIS intelligence: draught load condition, operational state, combined status label, and freshness.
 */
export function classifyVesselAisIntelligence(input: VesselAisInput): VesselAisIntelligence {
  const currentDraught = parseNumeric(input.currentDraught);
  const maxDraft = parseNumeric(input.maxDraft);

  // a) Draught Condition
  let loadCondition: LoadCondition = 'UNKNOWN';
  let draftPct: number | null = null;
  let validCurrentDraught: number | null = null;

  if (
    currentDraught !== null &&
    maxDraft !== null &&
    currentDraught > 0 &&
    maxDraft > 0 &&
    currentDraught <= maxDraft * 1.15
  ) {
    validCurrentDraught = Math.round(currentDraught * 10) / 10;
    const draftRatio = currentDraught / maxDraft;
    draftPct = Math.min(100, Math.round(draftRatio * 100));

    if (draftPct >= 80) {
      loadCondition = 'LADEN';
    } else if (draftPct >= 68) {
      loadCondition = 'PART_LADEN';
    } else {
      loadCondition = 'BALLAST';
    }
  }

  // b) Operational State
  const rawNav = input.navStatus ?? input.navigationalStatus ?? null;
  const sog = parseNumeric(input.sog ?? input.speed);

  let operationalState: OperationalState = 'UNKNOWN';

  // Normalize navStatus text or number
  const navStr = rawNav !== null && rawNav !== undefined ? String(rawNav).trim().toLowerCase() : '';
  const navNum = navStr !== '' && !isNaN(Number(navStr)) ? Number(navStr) : null;

  const isMooredNav =
    navNum === 5 ||
    /\b(moored|atracad|tied\s*up|berthed)\b/i.test(navStr);

  const isAnchoredNav =
    navNum === 1 ||
    /\b(at\s*anchor|anchor|anchored|fondead|in\s*rada)\b/i.test(navStr);

  const isUnderwayNav =
    navNum === 0 ||
    navNum === 8 ||
    /\b(under\s*way|underway|sailing|motoring|navegando)\b/i.test(navStr);

  if (isMooredNav) {
    operationalState = 'MOORED';
  } else if (isAnchoredNav) {
    operationalState = 'ANCHORED';
  } else if (isUnderwayNav) {
    operationalState = 'UNDERWAY';
  } else if (sog !== null) {
    // Fallback by SOG
    if (sog >= 0.8) {
      operationalState = 'UNDERWAY';
    } else if (sog < 0.3 && (navStr.includes('port') || navStr.includes('dock') || navStr.includes('terminal') || navStr.includes('muelle'))) {
      operationalState = 'MOORED';
    } else {
      operationalState = 'ANCHORED';
    }
  } else {
    operationalState = 'UNKNOWN';
  }

  // c) Combined Executive Status Label
  let statusLabel = 'Sin telemetría AIS';

  if (operationalState === 'MOORED') {
    if (loadCondition === 'LADEN') statusLabel = 'Atracado · Cargado';
    else if (loadCondition === 'PART_LADEN') statusLabel = 'Atracado · Carga parcial';
    else if (loadCondition === 'BALLAST') statusLabel = 'Atracado · En lastre';
    else statusLabel = 'Atracado · En operativa';
  } else if (operationalState === 'ANCHORED') {
    if (loadCondition === 'LADEN') statusLabel = 'Fondeado · Cargado';
    else if (loadCondition === 'PART_LADEN') statusLabel = 'Fondeado · Carga parcial';
    else if (loadCondition === 'BALLAST') statusLabel = 'Fondeado · En lastre';
    else statusLabel = 'Fondeado';
  } else if (operationalState === 'UNDERWAY') {
    if (loadCondition === 'LADEN') statusLabel = 'Navegando · Cargado';
    else if (loadCondition === 'PART_LADEN') statusLabel = 'Navegando · Carga parcial';
    else if (loadCondition === 'BALLAST') statusLabel = 'Navegando · En lastre';
    else statusLabel = 'Navegando';
  } else {
    statusLabel = 'Sin telemetría AIS';
  }

  // d) Destination normalization
  const destInput = input.rawDestination ?? input.destination ?? null;
  const { cleanDestination, rawDestination, isForOrders } = normalizeAisDestination(
    destInput,
    input.portsByCode
  );

  // e) AIS Freshness
  const rawDate = input.aisUpdatedAt ?? input.lastSeenAt ?? null;
  let aisUpdatedAt: string | null = null;
  let aisAgeMinutes: number | null = null;
  let isStale = true;

  if (rawDate) {
    const d = new Date(rawDate);
    if (!isNaN(d.getTime())) {
      aisUpdatedAt = d.toISOString();
      const ageMs = Date.now() - d.getTime();
      aisAgeMinutes = Math.max(0, Math.round(ageMs / 60000));
      isStale = aisAgeMinutes > 1440; // > 24 hours
    }
  }

  return {
    currentDraught: validCurrentDraught,
    maxDraft: maxDraft !== null && maxDraft > 0 ? Math.round(maxDraft * 10) / 10 : null,
    draftPct,
    loadCondition,
    operationalState,
    statusLabel,
    rawDestination,
    cleanDestination,
    isForOrders,
    sog: sog !== null ? Math.round(sog * 10) / 10 : null,
    navStatus: rawNav !== null && rawNav !== undefined ? rawNav : null,
    eta: input.eta ? String(input.eta) : null,
    aisUpdatedAt,
    aisAgeMinutes,
    isStale,
  };
}

/**
 * Computes aggregated summary for a list of vessels with aisIntelligence
 */
export function computeFleetAisSummary(vessels: Array<{ aisIntelligence?: VesselAisIntelligence }>): FleetAisSummary {
  const summary: FleetAisSummary = {
    total: vessels.length,
    laden: 0,
    partLaden: 0,
    ballast: 0,
    anchored: 0,
    moored: 0,
    underway: 0,
    unknown: 0,
  };

  for (const v of vessels) {
    const intel = v.aisIntelligence;
    if (!intel || intel.operationalState === 'UNKNOWN') {
      summary.unknown++;
    } else {
      if (intel.operationalState === 'ANCHORED') summary.anchored++;
      if (intel.operationalState === 'MOORED') summary.moored++;
      if (intel.operationalState === 'UNDERWAY') summary.underway++;
    }

    if (intel) {
      if (intel.loadCondition === 'LADEN') summary.laden++;
      else if (intel.loadCondition === 'PART_LADEN') summary.partLaden++;
      else if (intel.loadCondition === 'BALLAST') summary.ballast++;
    }
  }

  return summary;
}

export interface VesselOpenSuggestionInput {
  aisIntelligence?: VesselAisIntelligence | null;
  commercialStatus?: string | null;
  openPort?: string | null;
  notes?: string | null;
  hasActiveVoyage?: boolean;
}

export interface VesselOpenSuggestion {
  suggestedPort: string | null;
  suggestedDate: string | null;
  reason: string;
  confidence: 'HIGH' | 'MEDIUM';
}

export type CommercialAvailability =
  | 'OPEN_CONFIRMED'
  | 'IN_VOYAGE_AIS'
  | 'CANDIDATE_OPEN_AIS'
  | 'EN_OPERATIVA'
  | 'UNCONFIRMED';

export interface VesselOpenSuggestionResult {
  isAutoSyncedUnconfirmed: boolean;
  commercialAvailability: CommercialAvailability;
  isOpenConfirmed: boolean;
  openSuggestion: VesselOpenSuggestion | null;
}

/**
 * Evaluates whether a vessel is auto-synced/unconfirmed and builds an AIS-based open port & date suggestion.
 */
export function buildVesselOpenSuggestion(input: VesselOpenSuggestionInput): VesselOpenSuggestionResult {
  const {
    aisIntelligence,
    commercialStatus,
    openPort,
    notes,
    hasActiveVoyage = false,
  } = input;

  const cleanPort = String(openPort || '').trim();
  const isOpenPortUnset = !cleanPort || /^(En Tr[aá]nsito \/ Open|TBN)$/i.test(cleanPort);
  const isAutoSyncNotes = Boolean(notes && /vinculada autom[aá]ticamente|DataBridge/i.test(notes));

  // Detect auto-synced unconfirmed position
  const isAutoSyncedUnconfirmed =
    commercialStatus === 'UNCONFIRMED' ||
    (isOpenPortUnset && isAutoSyncNotes) ||
    isOpenPortUnset;

  let commercialAvailability: CommercialAvailability = 'UNCONFIRMED';

  if (hasActiveVoyage || commercialStatus === 'EN_OPERATIVA' || commercialStatus === 'FIXED') {
    commercialAvailability = 'EN_OPERATIVA';
  } else if (commercialStatus === 'OPEN' && !isAutoSyncedUnconfirmed) {
    commercialAvailability = 'OPEN_CONFIRMED';
  } else if (isAutoSyncedUnconfirmed) {
    if (aisIntelligence?.loadCondition === 'LADEN' || aisIntelligence?.loadCondition === 'PART_LADEN') {
      commercialAvailability = 'IN_VOYAGE_AIS';
    } else if (aisIntelligence?.loadCondition === 'BALLAST' || aisIntelligence?.isForOrders) {
      commercialAvailability = 'CANDIDATE_OPEN_AIS';
    } else {
      commercialAvailability = 'UNCONFIRMED';
    }
  } else {
    commercialAvailability = 'UNCONFIRMED';
  }

  const isOpenConfirmed = commercialAvailability === 'OPEN_CONFIRMED';

  let openSuggestion: VesselOpenSuggestion | null = null;

  if (!isOpenConfirmed && (commercialAvailability === 'IN_VOYAGE_AIS' || commercialAvailability === 'CANDIDATE_OPEN_AIS')) {
    const rawDest = aisIntelligence?.cleanDestination ? String(aisIntelligence.cleanDestination).trim() : '';
    const suggestedPort = (rawDest && rawDest !== 'FOR ORDERS') ? rawDest : null;

    let suggestedDate: string | null = null;
    if (aisIntelligence?.eta) {
      const etaDate = new Date(aisIntelligence.eta);
      if (!isNaN(etaDate.getTime())) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const etaStr = etaDate.toISOString().slice(0, 10);
        if (etaStr >= todayStr) {
          if (aisIntelligence.loadCondition === 'LADEN' || aisIntelligence.loadCondition === 'PART_LADEN') {
            const dischargeDate = new Date(etaDate.getTime() + 2 * 24 * 60 * 60 * 1000);
            suggestedDate = dischargeDate.toISOString().slice(0, 10);
          } else {
            suggestedDate = etaStr;
          }
        }
      }
    }

    let reason = 'AIS: en lastre / sin destino comercial confirmado';
    if (
      (aisIntelligence?.loadCondition === 'LADEN' || aisIntelligence?.loadCondition === 'PART_LADEN') &&
      suggestedPort
    ) {
      reason = `AIS: cargado rumbo a ${suggestedPort} (apertura estimada tras descarga)`;
    }

    const hasRecentDraft = !aisIntelligence?.isStale && aisIntelligence?.currentDraught !== null && aisIntelligence?.currentDraught !== undefined;
    const confidence: 'HIGH' | 'MEDIUM' = (suggestedPort && hasRecentDraft) ? 'HIGH' : 'MEDIUM';

    openSuggestion = {
      suggestedPort,
      suggestedDate,
      reason,
      confidence,
    };
  }

  return {
    isAutoSyncedUnconfirmed,
    commercialAvailability,
    isOpenConfirmed,
    openSuggestion,
  };
}

