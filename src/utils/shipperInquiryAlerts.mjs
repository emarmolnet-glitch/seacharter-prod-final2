/**
 * SeaCharter Core PRO - Shipper Inquiry Alerts Helper
 * Real-time inquiry signatures, organization-isolated unread tracking, and notifications for Charterer/Shipper Portal
 */

export const SHIPPER_SEEN_STORAGE_PREFIX = 'seacharter_shipper_seen_inquiries_v1';

export function getShipperStorageKey(orgKey = 'default') {
  const cleanKey = String(orgKey || 'default').trim() || 'default';
  return `${SHIPPER_SEEN_STORAGE_PREFIX}_${cleanKey}`;
}

/**
 * Builds a deterministic signature for a shipper inquiry representing the owner response and workflow state.
 * Combines: status, chartererResponseStatus, quotedFreightRate (or ownerResponse?.quoteFreightUsd), ownerResponse?.decidedAt, contactUnlockedAt, acceptedByChartererAt, counterOfferAt
 */
export function buildShipperInquirySignature(inq) {
  if (!inq) return '';
  const status = inq.status || '';
  const chartererResponseStatus = inq.chartererResponseStatus || inq.charterer_response_status || '';
  const quotedRate = (
    inq.quotedFreightRate ??
    inq.quoted_freight_rate ??
    inq.ownerResponse?.quoteFreightUsd ??
    inq.owner_response?.quoteFreightUsd ??
    inq.quotedFreightUsd ??
    ''
  );
  const decidedAt = (
    inq.ownerResponse?.decidedAt ??
    inq.owner_response?.decidedAt ??
    inq.ownerDecidedAt ??
    inq.owner_decided_at ??
    ''
  );
  const contactUnlockedAt = inq.contactUnlockedAt || inq.contact_unlocked_at || '';
  const acceptedByChartererAt = inq.acceptedByChartererAt || inq.accepted_by_charterer_at || '';
  const counterOfferAt = inq.counterOfferAt || inq.counter_offer_at || '';

  return `${status}|${chartererResponseStatus}|${quotedRate}|${decidedAt}|${contactUnlockedAt}|${acceptedByChartererAt}|${counterOfferAt}`;
}

/**
 * Reads the seen map from localStorage for a specific organization. Returns null if not yet initialized.
 */
export function getShipperSeenMap(orgKey = 'default') {
  const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!storage) return null;
  const key = getShipperStorageKey(orgKey);
  try {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    return JSON.parse(raw) || {};
  } catch (err) {
    console.warn('[shipperInquiryAlerts] Error parsing seen map:', err);
    return {};
  }
}

/**
 * Persists the seen map to localStorage for a specific organization.
 */
export function saveShipperSeenMap(orgKey = 'default', map = {}) {
  const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!storage) return;
  const key = getShipperStorageKey(orgKey);
  try {
    storage.setItem(key, JSON.stringify(map || {}));
  } catch (err) {
    console.warn('[shipperInquiryAlerts] Error saving seen map:', err);
  }
}

/**
 * Clean initialization: marks historical inquiries (> 24h) as seen.
 * Leaves active recent responses (< 24h) in QUOTED, CONTACT_UNLOCKED, or REJECTED (or DECLINED) as unread.
 */
export function initShipperSeenMapIfNeeded(orgKey = 'default', inquiries = []) {
  const existing = getShipperSeenMap(orgKey);
  if (existing !== null) {
    return existing;
  }

  const initialMap = {};
  const now = Date.now();
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  for (const inq of inquiries) {
    if (!inq || !inq.id) continue;
    const sig = buildShipperInquirySignature(inq);
    const createdTime = inq.ownerResponse?.decidedAt || inq.contactUnlockedAt || inq.updatedAt || inq.createdAt || inq.created_at
      ? new Date(inq.ownerResponse?.decidedAt || inq.contactUnlockedAt || inq.updatedAt || inq.createdAt || inq.created_at).getTime()
      : now;
    const isOlderThan24h = (now - createdTime) > ONE_DAY_MS;

    const st = inq.status || '';

    // Active unread responses: recent (< 24h) in QUOTED, CONTACT_UNLOCKED, or REJECTED
    const isRecentActiveResponse = (
      !isOlderThan24h &&
      (st === 'QUOTED' || st === 'CONTACT_UNLOCKED' || st === 'REJECTED')
    );

    if (!isRecentActiveResponse) {
      initialMap[inq.id] = sig;
    }
  }

  saveShipperSeenMap(orgKey, initialMap);
  return initialMap;
}

/**
 * Classifies owner response event for charterer:
 * QUOTE_RECEIVED, REQUOTE_RECEIVED, CONTACT_UNLOCKED, INQUIRY_REJECTED, STATUS_UPDATED
 */
export function classifyShipperInquiryEvent(inq, prevSig = null) {
  const st = inq.status || '';
  const currentRate = (
    inq.quotedFreightRate ??
    inq.quoted_freight_rate ??
    inq.ownerResponse?.quoteFreightUsd ??
    inq.owner_response?.quoteFreightUsd ??
    inq.quotedFreightUsd ??
    ''
  );

  let prevRate = '';
  let prevStatus = '';
  if (prevSig) {
    const parts = prevSig.split('|');
    prevStatus = parts[0] || '';
    prevRate = parts[2] || '';
  }

  // Check requote in QUOTED status
  if (st === 'QUOTED') {
    const isRequote = prevSig && (prevStatus === 'QUOTED' || prevStatus === 'COUNTER_OFFER') && prevRate !== '' && String(prevRate) !== String(currentRate);
    if (isRequote) {
      return {
        type: 'REQUOTE_RECEIVED',
        title: { es: 'Armador recotizó flete', en: 'Shipowner updated quote' },
        description: {
          es: currentRate ? `Nueva cotización: $${currentRate}/MT. Revisa las condiciones actualizadas` : 'El armador ha actualizado la tarifa de flete',
          en: currentRate ? `Updated quote: $${currentRate}/MT. Review updated terms` : 'Shipowner updated the freight quotation'
        },
        filterId: 'QUOTED'
      };
    }

    return {
      type: 'QUOTE_RECEIVED',
      title: { es: 'Cotización recibida', en: 'Quote received' },
      description: {
        es: currentRate ? `Oferta en firme recibida: $${currentRate}/MT` : 'El armador ha enviado una cotización en firme para tu carga',
        en: currentRate ? `Firm offer received: $${currentRate}/MT` : 'Shipowner has submitted a firm quote for your cargo'
      },
      filterId: 'QUOTED'
    };
  }

  if (st === 'CONTACT_UNLOCKED') {
    return {
      type: 'CONTACT_UNLOCKED',
      title: { es: 'Contacto comercial abierto', en: 'Commercial contact unlocked' },
      description: {
        es: 'El armador confirmó el cierre de fixture. Datos de contacto directo disponibles',
        en: 'Shipowner confirmed fixture closing. Direct commercial contact details are available'
      },
      filterId: 'CONTACT_UNLOCKED'
    };
  }

  if (st === 'REJECTED' || st === 'DECLINED') {
    return {
      type: 'INQUIRY_REJECTED',
      title: { es: 'Cotización rechazada', en: 'Inquiry rejected' },
      description: {
        es: 'El armador declinó o no tiene disponibilidad para esta consulta de carga',
        en: 'Shipowner declined or has no availability for this cargo inquiry'
      },
      filterId: 'REJECTED'
    };
  }

  return {
    type: 'STATUS_UPDATED',
    title: { es: 'Estado actualizado', en: 'Status updated' },
    description: {
      es: `Actualización de estado en tu requerimiento (${st || 'actualizado'})`,
      en: `Status update on your cargo inquiry (${st || 'updated'})`
    },
    filterId: inq.status || 'ALL'
  };
}

/**
 * Returns formatted relative time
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
 * Processes inquiries for charterer and returns active alerts, unread counts and per-filter unread status.
 */
export function getShipperInquiryAlerts(orgKey = 'default', inquiries = [], seenMap = null) {
  const effectiveSeenMap = seenMap !== null ? seenMap : (getShipperSeenMap(orgKey) || {});
  const alerts = [];
  const unreadIds = new Set();
  const filterUnreadCounts = {
    ALL: 0,
    PENDING: 0,
    QUOTED: 0,
    COUNTER_OFFER: 0,
    ACCEPTED_PENDING_OWNER: 0,
    CONTACT_UNLOCKED: 0,
    REJECTED: 0
  };

  for (const inq of inquiries) {
    if (!inq || !inq.id) continue;
    const st = inq.status || '';
    // Unread alerts ONLY for shipowner responses (QUOTED, CONTACT_UNLOCKED, REJECTED)
    // Ignore charterer's own states (PENDING, COUNTER_OFFER, ACCEPTED_PENDING_OWNER, DECLINED)
    if (st !== 'QUOTED' && st !== 'CONTACT_UNLOCKED' && st !== 'REJECTED') {
      continue;
    }

    const currentSig = buildShipperInquirySignature(inq);
    const prevSig = effectiveSeenMap[inq.id];

    // If never seen or signature changed, it is an active unread alert
    if (!prevSig || prevSig !== currentSig) {
      unreadIds.add(inq.id);
      const isNew = !prevSig;
      const classification = classifyShipperInquiryEvent(inq, prevSig);

      const timestamp = (
        inq.ownerResponse?.decidedAt ||
        inq.contactUnlockedAt ||
        inq.updatedAt ||
        inq.createdAt ||
        inq.created_at ||
        Date.now()
      );
      const route = `${inq.polName || inq.pol_name || inq.loadPort || inq.load_port || 'POL'} → ${inq.podName || inq.pod_name || inq.dischargePort || inq.discharge_port || 'POD'}`;
      const cargo = inq.cargoProduct || inq.cargo_product || inq.cargoName || inq.cargo_name || 'Carga';
      const vessel = inq.ownerName || inq.owner_name || inq.vessel?.vesselName || inq.vesselSummary?.dwtRangeLabel || inq.vesselName || (inq.imoNumber ? `IMO ${inq.imoNumber}` : 'Armador Verificado');

      alerts.push({
        inquiryId: inq.id,
        eventType: classification.type,
        title: classification.title,
        description: classification.description,
        filterId: classification.filterId,
        timestamp,
        route,
        cargo,
        vessel,
        isNew,
        currentSignature: currentSig
      });

      // Target filter
      let targetFilter = classification.filterId;
      if (targetFilter === 'DECLINED') targetFilter = 'REJECTED';
      if (filterUnreadCounts[targetFilter] !== undefined) {
        filterUnreadCounts[targetFilter] += 1;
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
 * Marks a single inquiry as seen in localStorage for the specified organization.
 */
export function markShipperInquirySeen(orgKey = 'default', inquiryId, inqOrSig) {
  if (!inquiryId) return;
  const currentMap = getShipperSeenMap(orgKey) || {};
  const sig = typeof inqOrSig === 'string' ? inqOrSig : buildShipperInquirySignature(inqOrSig);
  currentMap[inquiryId] = sig;
  saveShipperSeenMap(orgKey, currentMap);
  return currentMap;
}

/**
 * Marks all given inquiries as seen in localStorage for the specified organization.
 */
export function markAllShipperInquiriesSeen(orgKey = 'default', inquiries = []) {
  const currentMap = getShipperSeenMap(orgKey) || {};
  for (const inq of inquiries) {
    if (inq && inq.id) {
      currentMap[inq.id] = buildShipperInquirySignature(inq);
    }
  }
  saveShipperSeenMap(orgKey, currentMap);
  return currentMap;
}
