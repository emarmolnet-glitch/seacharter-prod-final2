/**
 * SeaCharter Core PRO - Mandate Proof Zero-Leak Helper (Netlify Functions Lib)
 * Pure, isolated utility for sanitized commercial mandate verification.
 */

// Helper to determine if a workflow stage or fixture status qualifies as definitive recap
export function isDefinitiveRecapFinalized(stageOrStatus) {
  if (!stageOrStatus || typeof stageOrStatus !== 'string') return false;
  const normalized = stageOrStatus.trim().toUpperCase();
  return normalized === 'CP_FINAL_ISSUED' || normalized === 'FIXED' || normalized === 'CP_ISSUED_FINAL';
}

// Compute a deterministic short hash (first 12 characters)
export function computeStableCustodyHash(input, explicitHash) {
  if (explicitHash && typeof explicitHash === 'string') {
    const clean = explicitHash.trim().replace(/^sha256:/i, '');
    if (clean.length > 0) return clean.slice(0, 12);
  }

  if (!input) return null;

  const str = String(input);
  // FNV-1a 32-bit hash implementation for deterministic pure execution in all environments
  let h1 = 0x811c9dc5;
  let h2 = 0x12345678;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch;
    h2 = Math.imul(h2, 0x05f15d23) >>> 0;
  }
  const hex1 = h1.toString(16).padStart(8, '0');
  const hex2 = h2.toString(16).padStart(8, '0');
  return (hex1 + hex2).slice(0, 12);
}

/**
 * Builds a sanitized mandate proof object respecting Zero-Leak policy.
 *
 * @param {Object} params
 * @param {Object|null} params.cargoMandate - Mandate data from DB/state
 * @param {string} [params.viewerRole] - Role of current viewer ('BROKER' | 'OWNER' | 'SHIPPER' | 'CHARTERER' | 'SUPER_ADMIN')
 * @param {string|null} [params.workflowStage] - Current workflow or recap stage
 * @param {Object|string|null} [params.routeScope] - Route scope info ({ polName, podName, cargoQtyMt })
 * @returns {Object} mandateProof
 */
export function buildSanitizedMandateProof({
  cargoMandate,
  viewerRole = 'OWNER',
  workflowStage = null,
  routeScope = null,
} = {}) {
  // Safe default for records without mandate
  if (!cargoMandate || typeof cargoMandate !== 'object') {
    return {
      hasMandate: false,
      status: null,
      documentType: 'Mandato de Carga / Prueba Documental',
      uploadedAt: null,
      custodyHash: null,
      verifiedScope: null,
      fileNameRedacted: 'Mandato_Custodiado_ZeroLeak.pdf',
      unlockPolicy: 'DEFINITIVE_RECAP_ONLY',
      isOriginalUnlocked: false,
    };
  }

  // Detect whether mandate proof exists
  const hasProofData = Boolean(
    cargoMandate.mandate_proof_data ||
    cargoMandate.mandateProofData ||
    cargoMandate.mandate_doc_data ||
    cargoMandate.mandateDocData ||
    cargoMandate.fileData ||
    cargoMandate.dataUrl ||
    cargoMandate.has_mandate_proof ||
    cargoMandate.hasMandateProof
  );

  const hasProofName = Boolean(
    cargoMandate.mandate_proof_name ||
    cargoMandate.mandateProofName ||
    cargoMandate.mandate_doc_name ||
    cargoMandate.mandateDocName ||
    cargoMandate.fileName ||
    cargoMandate.originalFileName
  );

  const hasSha = Boolean(
    cargoMandate.mandate_doc_sha256 ||
    cargoMandate.mandateDocSha256 ||
    cargoMandate.custodyHash
  );

  const hasMandate = hasProofData || hasProofName || hasSha;

  if (!hasMandate) {
    return {
      hasMandate: false,
      status: null,
      documentType: 'Mandato de Carga / Prueba Documental',
      uploadedAt: null,
      custodyHash: null,
      verifiedScope: null,
      fileNameRedacted: 'Mandato_Custodiado_ZeroLeak.pdf',
      unlockPolicy: 'DEFINITIVE_RECAP_ONLY',
      isOriginalUnlocked: false,
    };
  }

  // Formulate verifiedScope
  let verifiedScope = null;
  if (typeof routeScope === 'string' && routeScope.trim()) {
    verifiedScope = routeScope.trim();
  } else if (routeScope && typeof routeScope === 'object') {
    const pol = routeScope.polName || routeScope.pol_name || routeScope.loadPort || 'POL';
    const pod = routeScope.podName || routeScope.pod_name || routeScope.dischargePort || 'POD';
    const qty = routeScope.cargoQtyMt ?? routeScope.cargo_qty_mt ?? routeScope.quantityMt ?? routeScope.quantity_mt ?? '';
    const formattedQty = Number(qty) > 0 ? `${Number(qty).toLocaleString()} MT` : (qty ? `${qty} MT` : 'MT');
    verifiedScope = `${pol} → ${pod} · ${formattedQty}`;
  } else {
    const pol = cargoMandate.polName || cargoMandate.pol_name || 'POL';
    const pod = cargoMandate.podName || cargoMandate.pod_name || 'POD';
    const qty = cargoMandate.cargoQtyMt ?? cargoMandate.cargo_qty_mt ?? '';
    const formattedQty = Number(qty) > 0 ? `${Number(qty).toLocaleString()} MT` : (qty ? `${qty} MT` : 'MT');
    verifiedScope = `${pol} → ${pod} · ${formattedQty}`;
  }

  // Verification status resolution
  const rawStatus = String(
    cargoMandate.mandate_status ||
    cargoMandate.mandateStatus ||
    cargoMandate.status ||
    ''
  ).toUpperCase();

  const isVerifiedByBroker =
    rawStatus === 'VERIFIED_BY_BROKER' ||
    rawStatus === 'VALIDATED_BY_BROKER' ||
    Boolean(cargoMandate.mandateValidatedByBroker || cargoMandate.mandate_validated_by_broker);

  const status = isVerifiedByBroker ? 'VERIFIED_BY_BROKER' : 'UPLOADED';

  // Uploaded date timestamp
  const uploadedAt = cargoMandate.uploadedAt ||
    cargoMandate.mandateUploadedAt ||
    cargoMandate.created_at ||
    cargoMandate.createdAt ||
    null;

  // Stable short custody hash
  const rawSha = cargoMandate.mandate_doc_sha256 ||
    cargoMandate.mandateDocSha256 ||
    cargoMandate.custodyHash ||
    null;

  const hashSeed = rawSha ||
    cargoMandate.mandate_proof_data ||
    cargoMandate.mandateProofData ||
    cargoMandate.mandate_proof_name ||
    cargoMandate.mandateProofName ||
    cargoMandate.id ||
    'seacharter-mandate';

  const custodyHash = computeStableCustodyHash(hashSeed, rawSha);

  // Role normalization
  const normalizedRole = String(viewerRole || 'OWNER').trim().toUpperCase();
  const normalizedStage = String(
    workflowStage ||
    cargoMandate.workflow_stage ||
    cargoMandate.workflowStage ||
    cargoMandate.recap_status ||
    cargoMandate.recapStatus ||
    ''
  ).trim().toUpperCase();

  const isBrokerOrAdmin = normalizedRole === 'BROKER' || normalizedRole === 'SUPER_ADMIN' || normalizedRole === 'SUPERUSER';
  const isShipper = normalizedRole === 'SHIPPER' || normalizedRole === 'CHARTERER';
  const isOwner = normalizedRole === 'OWNER';

  let isOriginalUnlocked = false;
  if (isBrokerOrAdmin || isShipper) {
    isOriginalUnlocked = true;
  } else if (isOwner) {
    isOriginalUnlocked = isDefinitiveRecapFinalized(normalizedStage);
  }

  const baseResult = {
    hasMandate: true,
    status,
    documentType: 'Mandato de Carga / Prueba Documental',
    uploadedAt: uploadedAt ? String(uploadedAt) : null,
    custodyHash,
    verifiedScope,
    fileNameRedacted: 'Mandato_Custodiado_ZeroLeak.pdf',
    unlockPolicy: 'DEFINITIVE_RECAP_ONLY',
    isOriginalUnlocked,
  };

  // If locked, strictly redact all original files, identifiers, URLs, and confidential references
  if (!isOriginalUnlocked) {
    return baseResult;
  }

  // If unlocked, attach safe original file metadata and download path
  const inquiryId = cargoMandate.id || cargoMandate.inquiryId || cargoMandate.inquiry_id;
  const originalFileName = cargoMandate.mandate_proof_name ||
    cargoMandate.mandateProofName ||
    cargoMandate.mandate_doc_name ||
    cargoMandate.mandateDocName ||
    cargoMandate.fileName ||
    'Mandato_Verificado.pdf';

  const mimeType = cargoMandate.mandate_proof_mime ||
    cargoMandate.mandateProofMime ||
    cargoMandate.mandate_doc_mime ||
    cargoMandate.mandateDocMime ||
    'application/pdf';

  const fileSize = cargoMandate.mandate_proof_size ??
    cargoMandate.mandateProofSize ??
    cargoMandate.mandate_doc_size ??
    cargoMandate.mandateDocSize ??
    null;

  const downloadUrl = inquiryId ? `/api/v1/owner/inquiries/${inquiryId}/proof` : null;

  return {
    ...baseResult,
    downloadUrl,
    originalUrl: downloadUrl,
    originalFileName,
    mimeType,
    fileSize: fileSize !== null ? Number(fileSize) : null,
  };
}

export default {
  buildSanitizedMandateProof,
  isDefinitiveRecapFinalized,
  computeStableCustodyHash,
};
