/**
 * SeaCharter Core PRO - Owner Inquiry Alerts Helper
 * Real-time inquiry signatures, unread tracking, and notifications for Owner Portal
 */

export const OWNER_SEEN_STORAGE_KEY = 'seacharter_owner_seen_inquiries_v1';

/**
 * Builds a deterministic signature for an inquiry representing its commercial and vetting state.
 * Combines: status, chartererResponseStatus, acceptedByChartererAt, counterOfferAt, contactUnlockedAt, hasMandateProof, createdAt
 */
export function buildInquiryEventSignature(inq) {
  if (!inq) return '';
  const status = inq.status || '';
  const chartererResponseStatus = inq.chartererResponseStatus || inq.charterer_response_status || '';
  const acceptedByChartererAt = inq.acceptedByChartererAt || inq.accepted_by_charterer_at || '';
  const counterOfferAt = inq.counterOfferAt || inq.counter_offer_at || '';
  const contactUnlockedAt = inq.contactUnlockedAt || inq.contact_unlocked_at || '';
  const hasMandate = Boolean(
    inq.hasMandateProof ||
    inq.has_mandate_proof ||
    inq.mandateProofName ||
    inq.verificationStatus === 'PROOF_ATTACHED' ||
    inq.verification_status === 'PROOF_ATTACHED' ||
    inq.verificationStatus === 'VERIFIED_PENDING_REVIEW' ||
    inq.verification_status === 'VERIFIED_PENDING_REVIEW'
  );
  const createdAt = inq.createdAt || inq.created_at || '';
  return `${status}|${chartererResponseStatus}|${acceptedByChartererAt}|${counterOfferAt}|${contactUnlockedAt}|${hasMandate ? '1' : '0'}|${createdAt}`;
}

/**
 * Reads the seen map from localStorage. Returns null if not yet initialized.
 */
export function getOwnerSeenMap() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(OWNER_SEEN_STORAGE_KEY);
    if (raw === null) return null;
    return JSON.parse(raw) || {};
  } catch (err) {
    console.warn('[ownerInquiryAlerts] Error parsing seen map:', err);
    return {};
  }
}

/**
 * Persists the seen map to localStorage.
 */
export function saveOwnerSeenMap(map) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(OWNER_SEEN_STORAGE_KEY, JSON.stringify(map || {}));
  } catch (err) {
    console.warn('[ownerInquiryAlerts] Error saving seen map:', err);
  }
}

/**
 * Initializes the seen map if key does not exist.
 * Clean initialization: marks historical inquiries (QUOTED, REJECTED, DECLINED, CONTACT_UNLOCKED, and PENDING > 24h) as seen.
 * Leaves active updates as unseen: ACCEPTED_PENDING_OWNER, COUNTER_OFFER, and PENDING < 24h.
 */
export function initOwnerSeenMapIfNeeded(inquiries = []) {
  const existing = getOwnerSeenMap();
  if (existing !== null) {
    return existing;
  }

  const initialMap = {};
  const now = Date.now();
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  for (const inq of inquiries) {
    if (!inq || !inq.id) continue;
    const sig = buildInquiryEventSignature(inq);
    const createdTime = inq.createdAt || inq.created_at ? new Date(inq.createdAt || inq.created_at).getTime() : now;
    const isOlderThan24h = (now - createdTime) > ONE_DAY_MS;

    const st = inq.status || '';
    const cr = inq.chartererResponseStatus || inq.charterer_response_status || '';

    // Active notifications that remain UNSEEN on clean install
    const isUnseenCandidate = (
      st === 'ACCEPTED_PENDING_OWNER' ||
      cr === 'ACCEPTED_PENDING_OWNER' ||
      st === 'COUNTER_OFFER' ||
      cr === 'COUNTER_OFFER' ||
      ((st === 'PENDING' || cr === 'PENDING') && !isOlderThan24h)
    );

    if (!isUnseenCandidate) {
      initialMap[inq.id] = sig;
    }
  }

  saveOwnerSeenMap(initialMap);
  return initialMap;
}

/**
 * Classifies the event type and provides bilingual summaries.
 * Event types: NEW_INQUIRY, OFFER_ACCEPTED, COUNTER_OFFER, OFFER_DECLINED, CONTACT_UNLOCKED, MANDATE_ATTACHED, STATUS_UPDATED
 */
export function classifyOwnerInquiryEvent(inq, prevSig = null) {
  const st = inq.status || '';
  const cr = inq.chartererResponseStatus || inq.charterer_response_status || '';
  const hasMandate = Boolean(
    inq.hasMandateProof ||
    inq.has_mandate_proof ||
    inq.mandateProofName ||
    inq.verificationStatus === 'PROOF_ATTACHED' ||
    inq.verification_status === 'PROOF_ATTACHED'
  );

  let prevHadMandate = false;
  if (prevSig) {
    const parts = prevSig.split('|');
    prevHadMandate = parts[5] === '1';
  }

  if (prevSig && !prevHadMandate && hasMandate) {
    return {
      type: 'MANDATE_ATTACHED',
      title: { es: 'Mandato adjuntado', en: 'Mandate proof attached' },
      description: {
        es: 'El cargador adjuntó comprobante de mandato de fletamento',
        en: 'Charterer attached verifiable chartering mandate proof'
      },
      filterId: inq.status === 'BLOCKED' ? 'BLOCKED' : (inq.status || 'ALL')
    };
  }

  if (st === 'ACCEPTED_PENDING_OWNER' || cr === 'ACCEPTED_PENDING_OWNER') {
    return {
      type: 'OFFER_ACCEPTED',
      title: { es: 'Oferta aceptada por cargador', en: 'Offer accepted by charterer' },
      description: {
        es: 'El cargador aceptó las condiciones de cotización. Cierre pendiente de tu confirmación',
        en: 'Charterer accepted quotation terms. Closing awaits your confirmation'
      },
      filterId: 'ACCEPTED_PENDING_OWNER'
    };
  }

  if (st === 'COUNTER_OFFER' || cr === 'COUNTER_OFFER') {
    return {
      type: 'COUNTER_OFFER',
      title: { es: 'Contraoferta recibida', en: 'Counter-offer received' },
      description: {
        es: 'El cargador ha propuesto una tarifa de flete alternativa',
        en: 'Charterer proposed an alternative freight rate'
      },
      filterId: 'COUNTER_OFFER'
    };
  }

  if (st === 'CONTACT_UNLOCKED' || cr === 'CONTACT_UNLOCKED') {
    return {
      type: 'CONTACT_UNLOCKED',
      title: { es: 'Contacto comercial abierto', en: 'Commercial contact unlocked' },
      description: {
        es: 'Se han desbloqueado los datos de contacto directo de la contraparte',
        en: 'Direct counterpart commercial contact details are now unlocked'
      },
      filterId: 'CONTACT_UNLOCKED'
    };
  }

  if (st === 'DECLINED' || cr === 'DECLINED') {
    return {
      type: 'OFFER_DECLINED',
      title: { es: 'Oferta descartada', en: 'Offer declined' },
      description: {
        es: 'El cargador declinó la cotización de flete enviada',
        en: 'Charterer declined the submitted freight quotation'
      },
      filterId: 'DECLINED'
    };
  }

  if (!prevSig && st === 'PENDING') {
    return {
      type: 'NEW_INQUIRY',
      title: { es: 'Nueva consulta de carga', en: 'New cargo inquiry' },
      description: {
        es: 'Nueva solicitud pendiente de cotización y vetting operativo',
        en: 'New cargo inquiry pending quote and operational vetting'
      },
      filterId: 'PENDING'
    };
  }

  return {
    type: 'STATUS_UPDATED',
    title: { es: 'Estado actualizado', en: 'Status updated' },
    description: {
      es: `Consulta actualizada a estado ${st || 'actual'}`,
      en: `Inquiry status updated to ${st || 'current'}`
    },
    filterId: inq.status || 'ALL'
  };
}

/**
 * Returns formatted relative time (e.g. "Hace 5 min" or "5 min ago")
 */
export function formatRelativeTime(dateStringOrTimestamp, lang = 'es') {
  if (!dateStringOrTimestamp) return lang === 'en' ? 'Recently' : 'Recientemente';
  const time = new Date(dateStringOrTimestamp).getTime();
  if (isNaN(time)) return lang === 'en' ? 'Recently' : 'Recientemente';
  const diffSec = Math.floor((Date.now() - time) / 1000);

  if (diffSec < 45) return lang === 'en' ? 'Just now' : 'Ahora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'en' ? `${diffMin}m ago` : `Hace ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return lang === 'en' ? `${diffHours}h ago` : `Hace ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  return lang === 'en' ? `${diffDays}d ago` : `Hace ${diffDays} d`;
}

/**
 * Processes inquiries and returns active alerts, unread counts and per-filter unread status.
 */
export function getOwnerInquiryAlerts(inquiries = [], seenMap = null) {
  const effectiveSeenMap = seenMap !== null ? seenMap : (getOwnerSeenMap() || {});
  const alerts = [];
  const unreadIds = new Set();
  const filterUnreadCounts = {
    ALL: 0,
    PENDING: 0,
    QUOTED: 0,
    ACCEPTED_PENDING_OWNER: 0,
    COUNTER_OFFER: 0,
    CONTACT_UNLOCKED: 0,
    DECLINED: 0,
    REJECTED: 0,
    BLOCKED: 0
  };

  for (const inq of inquiries) {
    if (!inq || !inq.id) continue;
    const currentSig = buildInquiryEventSignature(inq);
    const prevSig = effectiveSeenMap[inq.id];

    // If never seen or signature changed, it is an active unread alert
    if (!prevSig || prevSig !== currentSig) {
      unreadIds.add(inq.id);
      const isNew = !prevSig;
      const classification = classifyOwnerInquiryEvent(inq, prevSig);

      const timestamp = inq.updatedAt || inq.counterOfferAt || inq.acceptedByChartererAt || inq.createdAt || inq.created_at || Date.now();
      const route = `${inq.polName || inq.pol_name || inq.loadPort || inq.load_port || 'POL'} → ${inq.podName || inq.pod_name || inq.dischargePort || inq.discharge_port || 'POD'}`;
      const cargo = inq.cargoProduct || inq.cargo_product || inq.cargoName || inq.cargo_name || 'Carga';
      const company = inq.chartererName || inq.charterer_name || inq.chartererCompanyName || inq.charterer_company_name || inq.chartererCompany || 'Charterer';

      alerts.push({
        inquiryId: inq.id,
        eventType: classification.type,
        title: classification.title,
        description: classification.description,
        filterId: classification.filterId,
        timestamp,
        route,
        cargo,
        company,
        isNew,
        currentSignature: currentSig
      });

      // Increment count for target filter
      if (filterUnreadCounts[classification.filterId] !== undefined) {
        filterUnreadCounts[classification.filterId] += 1;
      }
      filterUnreadCounts.ALL += 1;
    }
  }

  // Sort alerts newest first
  alerts.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return {
    alerts,
    unreadCount: unreadIds.size,
    unreadIds,
    filterUnreadCounts
  };
}

/**
 * Marks a single inquiry as seen in localStorage.
 */
export function markOwnerInquirySeen(inquiryId, inqOrSig) {
  if (!inquiryId) return;
  const currentMap = getOwnerSeenMap() || {};
  const sig = typeof inqOrSig === 'string' ? inqOrSig : buildInquiryEventSignature(inqOrSig);
  currentMap[inquiryId] = sig;
  saveOwnerSeenMap(currentMap);
  return currentMap;
}

/**
 * Marks all given inquiries as seen in localStorage.
 */
export function markAllOwnerInquiriesSeen(inquiries = []) {
  const currentMap = getOwnerSeenMap() || {};
  for (const inq of inquiries) {
    if (inq && inq.id) {
      currentMap[inq.id] = buildInquiryEventSignature(inq);
    }
  }
  saveOwnerSeenMap(currentMap);
  return currentMap;
}
