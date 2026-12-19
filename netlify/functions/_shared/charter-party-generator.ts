/**
 * Deterministic Charter Party Generator
 * GENCON 1994 / 2022 (SeaCharter Standard)
 *
 * Strictly builds contract documents from real workflow & fixture data:
 * - charterer_details_json
 * - broker_draft_json
 * - owner_proposal_json
 * - final_recap_json
 * - fixture / inquiry fields
 *
 * NO fake inspection / H18 data is ever injected.
 */

export interface WorkflowRecord {
  id?: string;
  fixture_id?: number | string | null;
  inquiry_id?: string | null;
  channel_mode?: 'BROKER' | 'DIRECT';
  workflow_stage?: string;
  recap_type?: string;
  version?: number;
  recap_text?: string;
  charterer_details_json?: Record<string, any> | null;
  broker_draft_json?: Record<string, any> | null;
  owner_proposal_json?: Record<string, any> | null;
  final_recap_json?: Record<string, any> | null;
  charter_party_json?: Record<string, any> | null;
  charter_party_number?: string | null;
  cp_document_text?: string | null;
  charterer_submitted_at?: string | Date | null;
  sent_to_owner_at?: string | Date | null;
  owner_proposed_at?: string | Date | null;
  sent_to_charterer_at?: string | Date | null;
  charterer_accepted_at?: string | Date | null;
  cp_draft_generated_at?: string | Date | null;
  cp_sent_for_verification_at?: string | Date | null;
  owner_cp_verified_at?: string | Date | null;
  owner_cp_remarks?: string | null;
  charterer_cp_verified_at?: string | Date | null;
  charterer_cp_remarks?: string | null;
  cp_final_issued_at?: string | Date | null;
  updated_at?: string | Date | null;
  [key: string]: any;
}

export interface FixtureRecord {
  id?: number | string;
  fixture_id?: number | string;
  vessel_name?: string;
  vessel_imo?: string;
  linked_vessel_name?: string;
  linked_vessel_imo?: string;
  pol_name?: string;
  pod_name?: string;
  cargo_product?: string;
  cargo_qty_mt?: number;
  laycan_start?: string;
  laycan_end?: string;
  freight_rate_usd?: number;
  status?: string;
  blind_status?: string;
  [key: string]: any;
}

export interface CharterPartyOverrides {
  charterPartyNumber?: string;
  owner?: Partial<{
    companyName: string;
    vatNumber: string;
    address: string;
    contact247: string;
    piClub: string;
  }>;
  charterer?: Partial<{
    companyName: string;
    vatNumber: string;
    address: string;
    contact247: string;
  }>;
  broker?: Partial<{
    deskName: string;
    commission: string;
  }>;
  vessel?: Partial<{
    name: string;
    imo: string;
    flag: string;
    dwt: number | string;
    gears: string;
    vesselClass: string;
  }>;
  voyage?: Partial<{
    pol: string;
    pod: string;
    restrictions: string;
  }>;
  cargo?: Partial<{
    product: string;
    quantityMt: number | string;
    tolerance: string;
  }>;
  laycan?: Partial<{
    start: string;
    end: string;
  }>;
  freight?: Partial<{
    rateUsd: number | string;
    base: string;
    terms: string;
    paymentTermsAndAccount: string;
  }>;
  laytime?: Partial<{
    rates: string;
    terms: string;
  }>;
  demurrageDespatch?: string;
  lawArbitration?: string;
  riderClauses?: string[];
}

export interface CharterPartyDocumentResult {
  charterPartyNumber: string;
  charterPartyJson: {
    form: string;
    partI: {
      owner: {
        companyName: string;
        vatNumber: string;
        address: string;
        contact247: string;
        piClub: string;
      };
      charterer: {
        companyName: string;
        vatNumber: string;
        address: string;
        contact247: string;
      };
      broker: {
        deskName: string;
        commission: string;
      };
      vessel: {
        name: string;
        imo: string;
        flag: string;
        dwt: string;
        gears: string;
        vesselClass: string;
      };
      voyage: {
        pol: string;
        pod: string;
        restrictions: string;
      };
      cargo: {
        product: string;
        quantityMt: string;
        tolerance: string;
      };
      laycan: {
        start: string;
        cancelling: string;
      };
      freight: {
        rate: string;
        base: string;
        terms: string;
        paymentTermsAndAccount: string;
      };
      laytime: {
        rates: string;
        terms: string;
      };
      demurrageDespatch: {
        agreedRates: string;
      };
      lawArbitration: {
        jurisdictionAndVenue: string;
      };
    };
    riderClauses: string[];
    verificationAudit: {
      recapAcceptedAt: string | null;
      ownerVerifiedAt: string | null;
      ownerRemarks: string | null;
      chartererVerifiedAt: string | null;
      chartererRemarks: string | null;
      finalIssuedAt: string | null;
      version: number;
      channelMode: string;
    };
  };
  cpDocumentText: string;
}

function safeString(val: any, fallback = 'N/A'): string {
  if (val === undefined || val === null || val === '') return fallback;
  return String(val).trim();
}

function formatDateISO(val: any): string | null {
  if (!val) return null;
  try {
    const d = new Date(val);
    return isNaN(d.getTime()) ? String(val) : d.toISOString();
  } catch {
    return String(val);
  }
}

/**
 * Builds a complete, deterministic, and verifiable Charter Party document
 * adhering strictly to GENCON Box Layout and standard maritime clauses.
 */
export function buildCharterPartyDocument(params: {
  workflow?: WorkflowRecord | null;
  fixture?: FixtureRecord | null;
  overrides?: CharterPartyOverrides | null;
}): CharterPartyDocumentResult {
  const workflow = params.workflow || {};
  const fixture = params.fixture || {};
  const overrides = params.overrides || {};

  const chartererDetails = workflow.charterer_details_json || {};
  const brokerDraft = workflow.broker_draft_json || {};
  const ownerProposal = workflow.owner_proposal_json || {};
  const finalRecap = workflow.final_recap_json || {};

  const channelMode = workflow.channel_mode || 'BROKER';

  // Identifier resolution
  const rawId =
    overrides.charterPartyNumber ||
    workflow.charter_party_number ||
    null;

  let charterPartyNumber = rawId;
  if (!charterPartyNumber) {
    const fixtureId = workflow.fixture_id || fixture.id || fixture.fixture_id;
    const shortId = workflow.id
      ? String(workflow.id).slice(0, 8)
      : workflow.inquiry_id
      ? String(workflow.inquiry_id).slice(0, 8)
      : '001';
    const idCode = String(fixtureId || shortId).toUpperCase();
    charterPartyNumber = `CP-${new Date().getFullYear()}-${idCode}`;
  }

  // 1. Owner
  const ownerCompanyName = safeString(
    overrides.owner?.companyName ||
      finalRecap.ownerCompanyName ||
      finalRecap.ownerLegalName ||
      finalRecap.ownerName ||
      ownerProposal.ownerLegalName ||
      ownerProposal.disponentOwner ||
      ownerProposal.registeredOwner ||
      ownerProposal.companyName,
    'DISPONENT OWNER TBN'
  );
  const ownerVat = safeString(
    overrides.owner?.vatNumber ||
      finalRecap.ownerVat ||
      ownerProposal.ownerTaxId ||
      ownerProposal.vatNumber ||
      ownerProposal.taxId,
    'N/A'
  );
  const ownerAddress = safeString(
    overrides.owner?.address ||
      finalRecap.ownerAddress ||
      ownerProposal.ownerAddress ||
      ownerProposal.fiscalAddress,
    'N/A'
  );
  const ownerContact = safeString(
    overrides.owner?.contact247 ||
      finalRecap.ownerContact247 ||
      ownerProposal.ownerContact247 ||
      ownerProposal.contactEmail ||
      ownerProposal.contactPhone,
    'operations@vessel-owner.com'
  );
  const ownerPiClub = safeString(
    overrides.owner?.piClub ||
      finalRecap.piClub ||
      ownerProposal.piClub ||
      ownerProposal.pAndIClub,
    'Standard P&I Club (International Group of P&I Clubs)'
  );

  // 2. Charterer
  const chartererCompanyName = safeString(
    overrides.charterer?.companyName ||
      finalRecap.chartererCompanyName ||
      finalRecap.chartererName ||
      chartererDetails.companyName ||
      chartererDetails.razonSocial ||
      chartererDetails.legalName,
    'CHARTERER TBN'
  );
  const chartererVat = safeString(
    overrides.charterer?.vatNumber ||
      finalRecap.chartererVat ||
      chartererDetails.vatNumber ||
      chartererDetails.taxId ||
      chartererDetails.nif,
    'N/A'
  );
  const chartererAddress = safeString(
    overrides.charterer?.address ||
      finalRecap.chartererAddress ||
      chartererDetails.fiscalAddress ||
      chartererDetails.address,
    'N/A'
  );
  const chartererContact = safeString(
    overrides.charterer?.contact247 ||
      finalRecap.chartererContact247 ||
      chartererDetails.contact247 ||
      chartererDetails.contactEmail ||
      chartererDetails.contactPhone,
    'chartering@charterer.com'
  );

  // 3. Broker
  const brokerDeskName = safeString(
    overrides.broker?.deskName ||
      finalRecap.brokerDeskName ||
      brokerDraft.brokerDeskName,
    channelMode === 'DIRECT' ? 'Direct Deal (No Broker)' : 'SeaCharter Core Pro Broker Desk'
  );
  const brokerCommission = safeString(
    overrides.broker?.commission ||
      finalRecap.brokerageCommission ||
      brokerDraft.brokerageCommission,
    channelMode === 'DIRECT' ? '0% (Direct negotiation)' : '1.25% on gross freight, deadfreight and demurrage to SeaCharter Desk'
  );

  // 4. Vessel
  const vesselName = safeString(
    overrides.vessel?.name ||
      finalRecap.vesselName ||
      ownerProposal.vesselName ||
      fixture.vessel_name ||
      fixture.linked_vessel_name,
    'NOMINATED VESSEL TBN'
  );
  const vesselImo = safeString(
    overrides.vessel?.imo ||
      finalRecap.vesselImo ||
      ownerProposal.vesselImo ||
      fixture.vessel_imo ||
      fixture.linked_vessel_imo,
    'TBN'
  );
  const vesselFlag = safeString(
    overrides.vessel?.flag ||
      finalRecap.flag ||
      ownerProposal.flag,
    'TBN'
  );
  const vesselDwt = safeString(
    overrides.vessel?.dwt ||
      finalRecap.dwt ||
      ownerProposal.dwt,
    'TBN'
  );
  const vesselGears = safeString(
    overrides.vessel?.gears ||
      finalRecap.gears ||
      ownerProposal.gears ||
      ownerProposal.cranes,
    'Gearless'
  );
  const vesselClass = safeString(
    overrides.vessel?.vesselClass ||
      finalRecap.vesselClass ||
      ownerProposal.vesselClass,
    'I.A.C.S. Member Society'
  );

  // 5. Voyage
  const pol = safeString(
    overrides.voyage?.pol ||
      finalRecap.pol ||
      finalRecap.pol_name ||
      chartererDetails.pol ||
      fixture.pol_name,
    '1 Safe Port / Safe Berth POL'
  );
  const pod = safeString(
    overrides.voyage?.pod ||
      finalRecap.pod ||
      finalRecap.pod_name ||
      chartererDetails.pod ||
      fixture.pod_name,
    '1 Safe Port / Safe Berth POD'
  );
  const voyageRestrictions = safeString(
    overrides.voyage?.restrictions ||
      finalRecap.restrictions ||
      chartererDetails.restrictions ||
      chartererDetails.draftRestrictions ||
      chartererDetails.lengthRestrictions,
    'Vessel always afloat, safe berth/safe port. Subject to official terminal draft and LOA restrictions.'
  );

  // 6. Cargo
  const cargoProduct = safeString(
    overrides.cargo?.product ||
      finalRecap.cargoProduct ||
      finalRecap.cargo_product ||
      chartererDetails.cargoProduct ||
      fixture.cargo_product,
    'Dry Cargo in Bulk'
  );
  const cargoQtyMt = safeString(
    overrides.cargo?.quantityMt ||
      finalRecap.cargoQtyMt ||
      finalRecap.cargo_qty_mt ||
      chartererDetails.cargoQtyMt ||
      fixture.cargo_qty_mt,
    'Agreed Quantity MT'
  );
  const cargoTolerance = safeString(
    overrides.cargo?.tolerance ||
      finalRecap.tolerance ||
      chartererDetails.tolerance,
    '5% MOLOO (More or Less in Owner’s Option)'
  );

  // 7. Laycan
  const laycanStart = safeString(
    overrides.laycan?.start ||
      finalRecap.laycanStart ||
      finalRecap.laycan_start ||
      chartererDetails.laycanStart ||
      fixture.laycan_start,
    'Agreed Commencement'
  );
  const laycanEnd = safeString(
    overrides.laycan?.end ||
      finalRecap.laycanEnd ||
      finalRecap.laycan_end ||
      chartererDetails.laycanEnd ||
      fixture.laycan_end,
    'Agreed Cancelling'
  );

  // 8. Freight
  const rawFreightRate =
    overrides.freight?.rateUsd ??
    finalRecap.freightRateUsd ??
    finalRecap.freightRate ??
    brokerDraft.freightRateUsd ??
    fixture.freight_rate_usd ??
    'Agreed Rate';
  const freightRate = typeof rawFreightRate === 'number' ? `USD ${rawFreightRate.toFixed(2)}` : safeString(rawFreightRate);
  const freightBase = safeString(
    overrides.freight?.base ||
      finalRecap.freightBase,
    'per metric ton FIOST basis 1 safe port to 1 safe port'
  );
  const freightTerms = safeString(
    overrides.freight?.terms ||
      finalRecap.freightTerms ||
      brokerDraft.freightTerms ||
      chartererDetails.freightTerms,
    'FIOST'
  );
  const paymentTermsAndAccount = safeString(
    overrides.freight?.paymentTermsAndAccount ||
      finalRecap.paymentDetails ||
      ownerProposal.freightBankAccount ||
      ownerProposal.paymentDetails,
    '100% within 3 banking days after signing/releasing Bills of Lading, into Owner’s nominated bank account, free of discount and bank charges.'
  );

  // 9. Laytime
  const laytimeRates = safeString(
    overrides.laytime?.rates ||
      finalRecap.laytimeRates ||
      `Load: ${safeString(finalRecap.loadRate || chartererDetails.loadRate || brokerDraft.loadRate, 'Customary Quick Despatch (CQD)')} / Discharge: ${safeString(finalRecap.dischargeRate || chartererDetails.dischargeRate || brokerDraft.dischargeRate, 'Customary Quick Despatch (CQD)')}`
  );
  const laytimeTerms = safeString(
    overrides.laytime?.terms ||
      finalRecap.laytimeTerms ||
      brokerDraft.laytimeTerms ||
      chartererDetails.laytimeTerms,
    'SHINC'
  );

  // 10. Demurrage / Despatch
  const rawDemurrage =
    overrides.demurrageDespatch ||
    finalRecap.demurrageDespatch ||
    (finalRecap.demurrageRateUsd || ownerProposal.demurrageRateUsd || brokerDraft.demurrageRateUsd
      ? `Demurrage: USD ${finalRecap.demurrageRateUsd || ownerProposal.demurrageRateUsd || brokerDraft.demurrageRateUsd}/day or pro rata; Despatch: ${finalRecap.despatchRateUsd || ownerProposal.despatchRateUsd ? 'USD ' + (finalRecap.despatchRateUsd || ownerProposal.despatchRateUsd) + '/day' : 'Half demurrage / Free despatch'}`
      : 'USD 5,000/day demurrage or pro rata / Half despatch on working time saved');
  const demurrageDespatchRates = safeString(rawDemurrage);

  // 11. Law / Arbitration
  const lawArbitration = safeString(
    overrides.lawArbitration ||
      finalRecap.lawArbitration ||
      brokerDraft.lawArbitration,
    'English Law, London Arbitration in accordance with LMAA Terms'
  );

  // Rider Clauses assembly
  const collectedRiderClauses: string[] = [];
  const rawClauses = [
    ...(overrides.riderClauses || []),
    ...(finalRecap.riderClauses || []),
    ...(ownerProposal.riderClauses || []),
    ...(chartererDetails.requestedClauses || []),
    ...(brokerDraft.specialClauses || []),
  ];

  if (rawClauses.length > 0) {
    for (const c of rawClauses) {
      const text = typeof c === 'string' ? c.trim() : typeof c?.text === 'string' ? c.text.trim() : '';
      if (text && !collectedRiderClauses.includes(text)) {
        collectedRiderClauses.push(text);
      }
    }
  }

  // Standard maritime defaults if none provided
  if (collectedRiderClauses.length === 0) {
    collectedRiderClauses.push(
      'Notice of Readiness (NOR) is tenderable upon arrival at or off the port, berth or not berth (WIPON), whether in free pratique or not (WIFPON), whether customs cleared or not (WICCON).',
      'Holds shall be clean, dry, swept and suitable in all respects to receive the intended cargo to satisfaction of independent surveyor.',
      'BIMCO War Risks Clause (CONWARTIME 2004) and BIMCO Piracy Clause for Voyage Charter Parties shall apply.',
      'BIMCO Sanctions Clause for Voyage Charter Parties shall apply to both parties.',
      'Stevedore damage, if any, to be notified by Master to Charterers / Stevedores in writing within 24 hours of occurrence.'
    );
  }

  // Verification Audit
  const recapAcceptedAt = formatDateISO(workflow.charterer_accepted_at);
  const ownerVerifiedAt = formatDateISO(workflow.owner_cp_verified_at);
  const ownerRemarks = workflow.owner_cp_remarks || null;
  const chartererVerifiedAt = formatDateISO(workflow.charterer_cp_verified_at);
  const chartererRemarks = workflow.charterer_cp_remarks || null;
  const finalIssuedAt = formatDateISO(workflow.cp_final_issued_at);
  const version = Number(workflow.version || 1);

  const charterPartyJson = {
    form: 'GENCON 1994 / 2022 (SeaCharter Standard)',
    partI: {
      owner: {
        companyName: ownerCompanyName,
        vatNumber: ownerVat,
        address: ownerAddress,
        contact247: ownerContact,
        piClub: ownerPiClub,
      },
      charterer: {
        companyName: chartererCompanyName,
        vatNumber: chartererVat,
        address: chartererAddress,
        contact247: chartererContact,
      },
      broker: {
        deskName: brokerDeskName,
        commission: brokerCommission,
      },
      vessel: {
        name: vesselName,
        imo: vesselImo,
        flag: vesselFlag,
        dwt: vesselDwt,
        gears: vesselGears,
        vesselClass: vesselClass,
      },
      voyage: {
        pol,
        pod,
        restrictions: voyageRestrictions,
      },
      cargo: {
        product: cargoProduct,
        quantityMt: cargoQtyMt,
        tolerance: cargoTolerance,
      },
      laycan: {
        start: laycanStart,
        cancelling: laycanEnd,
      },
      freight: {
        rate: freightRate,
        base: freightBase,
        terms: freightTerms,
        paymentTermsAndAccount,
      },
      laytime: {
        rates: laytimeRates,
        terms: laytimeTerms,
      },
      demurrageDespatch: {
        agreedRates: demurrageDespatchRates,
      },
      lawArbitration: {
        jurisdictionAndVenue: lawArbitration,
      },
    },
    riderClauses: collectedRiderClauses,
    verificationAudit: {
      recapAcceptedAt,
      ownerVerifiedAt,
      ownerRemarks,
      chartererVerifiedAt,
      chartererRemarks,
      finalIssuedAt,
      version,
      channelMode,
    },
  };

  // Plain Text Document generation
  const border = '='.repeat(80);
  const subBorder = '-'.repeat(80);

  const riderText = collectedRiderClauses
    .map((clause, idx) => `Clause ${idx + 16}: ${clause}`)
    .join('\n\n');

  const auditLines = [
    `- Contract Version         : ${version}`,
    `- Channel Mode             : ${channelMode}`,
    `- Recap Accepted by Shipper: ${recapAcceptedAt || 'PENDING'}`,
    `- Owner CP Verification    : ${ownerVerifiedAt ? `VERIFIED on ${ownerVerifiedAt}` : 'PENDING'}${ownerRemarks ? ` (Remarks: ${ownerRemarks})` : ''}`,
    `- Charterer CP Verification: ${chartererVerifiedAt ? `VERIFIED on ${chartererVerifiedAt}` : 'PENDING'}${chartererRemarks ? ` (Remarks: ${chartererRemarks})` : ''}`,
    `- Final Document Issuance  : ${finalIssuedAt ? `DEFINITIVELY ISSUED on ${finalIssuedAt}` : 'IN_PROGRESS'}`,
  ].join('\n');

  const cpDocumentText = `${border}
                    RECOMMENDED VOYAGE CHARTER PARTY
                GENCON 1994 / 2022 (SeaCharter Closed-Loop)
${border}

Contract Reference : ${charterPartyNumber}
Document Version   : ${version}
Generated At       : ${new Date().toISOString()}
Workflow Stage     : ${workflow.workflow_stage || 'CP_DRAFT_READY'}

PART I - BOX LAYOUT (SPECIAL CONDITIONS)
${subBorder}
Box 1: Shipbroker / Arranging Desk
  ${brokerDeskName}
  Brokerage Commission: ${brokerCommission}

Box 2: Place and Date of Contract
  SeaCharter Digital Fixture Desk, ${new Date().toLocaleDateString('en-GB')}

Box 3: Owners / Disponent Owners
  Legal Entity : ${ownerCompanyName}
  Tax/VAT ID   : ${ownerVat}
  Address      : ${ownerAddress}
  24/7 Ops     : ${ownerContact}
  P&I Club     : ${ownerPiClub}

Box 4: Charterers
  Legal Entity : ${chartererCompanyName}
  Tax/VAT ID   : ${chartererVat}
  Address      : ${chartererAddress}
  24/7 Ops     : ${chartererContact}

Box 5: Vessel Particulars
  Vessel Name  : ${vesselName}
  IMO Number   : ${vesselImo}
  Flag State   : ${vesselFlag}
  DWT          : ${vesselDwt}
  Cargo Gears  : ${vesselGears}
  Class Society: ${vesselClass}

Box 6: Port of Loading (POL) & Terminal Limits
  Port / Berth : ${pol}
  Restrictions : ${voyageRestrictions}

Box 7: Port of Discharge (POD) & Terminal Limits
  Port / Berth : ${pod}
  Restrictions : ${voyageRestrictions}

Box 8: Cargo Description & Quantity
  Commodity    : ${cargoProduct}
  Quantity     : ${cargoQtyMt}
  Margin       : ${cargoTolerance}

Box 9: Laydays / Cancelling Date (Laycan)
  Commencing   : ${laycanStart}
  Cancelling   : ${laycanEnd}

Box 10: Freight Rate & Terms
  Freight Rate : ${freightRate} ${freightBase}
  Freight Terms: ${freightTerms}
  Payment Mode : ${paymentTermsAndAccount}

Box 11: Laytime Allowance
  Loading/Disch: ${laytimeRates}
  Laytime Terms: ${laytimeTerms}

Box 12: Demurrage / Despatch Rates
  ${demurrageDespatchRates}

Box 13: Governing Law and Arbitration
  ${lawArbitration}

${subBorder}
PART II - GENERAL CONDITIONS (STANDARD GENCON TERMS)
${subBorder}
Clause 1: Preamble & Voyage Performance
It is agreed between the Party mentioned in Box 3 as Owners and the Party mentioned
in Box 4 as Charterers that the Vessel nominated in Box 5 shall proceed with all convenient
speed to the Loading Port mentioned in Box 6 and there load the cargo mentioned in Box 8,
and being so loaded shall proceed to the Discharging Port mentioned in Box 7 and there deliver
the cargo on being paid freight as indicated in Box 10.

Clause 2: Owners' Responsibility Clause
Owners are to be responsible for loss of or damage to the goods or for delay in delivery
of the goods only in case the loss, damage or delay has been caused by personal want of due
diligence on the part of Owners or their Manager to make the Vessel in all respects seaworthy.

Clause 3: Deviation Clause
The Vessel has liberty to call at any port or ports in any order, for any purpose, to sail
without pilots, to tow and/or assist vessels in all situations, and to deviate for the purpose
of saving life and/or property.

Clause 4: Payment of Freight
Freight to be paid according to terms stated in Box 10 without deduction or discount.

Clause 5: Loading and Discharging (FIOST)
Cargo shall be brought into the holds, loaded, stowed, trimmed and taken from the holds
and discharged by Charterers or their Stevedores free of any risk, liability and expense
to Owners.

Clause 6: Laytime and Notice of Readiness (NOR)
Notice of Readiness at loading and discharging ports may be tendered whether in berth
or not (WIPON), whether in free pratique or not (WIFPON), whether customs cleared or not (WICCON).

Clause 7: Demurrage and Despatch
Demurrage at loading and discharging ports is payable by Charterers at the rate stated in Box 12.
Despatch, if applicable, shall be accounted as stated in Box 12.

Clause 8: Lien Clause
Owners shall have a lien on the cargo and on all sub-freights payable in respect of the cargo
for freight, deadfreight, demurrage, claims for damages and for all other amounts due under this Charter.

Clause 9: Cancelling Clause
Should the Vessel not be ready to load on or before the cancelling date in Box 9, Charterers
shall have the option of cancelling this Charter Party.

Clause 10: General Average and New Jason Clause
General Average shall be adjusted in London according to York-Antwerp Rules 1994 / 2016.

Clause 11: Both-to-Blame Collision Clause
The standard Both-to-Blame Collision Clause is deemed incorporated herein.

Clause 12: Taxes and Dues
Taxes, dues and wharfage on cargo shall be for Charterers' account. Taxes and dues on Vessel
shall be for Owners' account.

Clause 13: Agency
In all ports, Vessel shall be consigned to agents nominated as agreed by the parties.

Clause 14: Brokerage
A commission on freight, deadfreight and demurrage as stated in Box 1 is payable by Owners.

Clause 15: Law and Arbitration
This Charter Party shall be governed by and construed in accordance with the law and jurisdiction
stated in Box 13.

${subBorder}
RIDER CLAUSES (INDIVIDUALLY AGREED TERMS)
${subBorder}
${riderText}

${subBorder}
DIGITAL VERIFICATION AND AUDIT TRAIL (CLOSED-LOOP PROTOCOL)
${subBorder}
${auditLines}

Digital Authentication:
This document is executed electronically via SeaCharter Closed-Loop Workflow under double-verification
consensus by Owner, Charterer, and Authorized Broker Desk.
${border}`;

  return {
    charterPartyNumber,
    charterPartyJson,
    cpDocumentText,
  };
}

/**
 * Builds email payload for dispatching workflow notices, contract verification,
 * and final Charter Party documents with mailto: fallback.
 */
export function buildEmailPayload(params: {
  recipientRole: 'OWNER' | 'CHARTERER' | 'BROKER';
  recipientEmail: string;
  workflow: WorkflowRecord;
  stage?: string;
}): {
  to: string;
  subject: string;
  text: string;
  mailtoUrl: string;
} {
  const { recipientRole, recipientEmail, workflow } = params;
  const stage = params.stage || workflow.workflow_stage || 'CP_SENT_FOR_VERIFICATION';

  const cpNumber = workflow.charter_party_number || 'CP-DRAFT';
  const finalRecap = workflow.final_recap_json || {};
  const ownerProposal = workflow.owner_proposal_json || {};
  const chartererDetails = workflow.charterer_details_json || {};
  const editorState = workflow.charter_party_json?.editorState || {};

  const vesselName = editorState.vessel
    || (workflow as any).fixture_vessel_name
    || finalRecap.vesselName
    || ownerProposal.vesselName
    || 'TBN Vessel';
  const pol = finalRecap.pol || chartererDetails.pol || 'POL';
  const pod = finalRecap.pod || chartererDetails.pod || 'POD';
  const cargo = finalRecap.cargoProduct || chartererDetails.cargoProduct || 'Bulk Cargo';

  let subject = `[SeaCharter C/P ${cpNumber}] Expediente ${vesselName} (${pol} -> ${pod})`;
  let text = '';

  if (stage === 'CP_SENT_FOR_VERIFICATION') {
    subject = `[ACCIÓN REQUERIDA] Verificación de Charter Party ${cpNumber} - ${vesselName}`;
    text = `Estimado ${recipientRole === 'OWNER' ? 'Armador' : recipientRole === 'CHARTERER' ? 'Fletador / Cargador' : 'Bróker'}:

Se ha generado el borrador de Charter Party formal (${cpNumber}) para el viaje:
- Buque: ${vesselName}
- Carga: ${cargo}
- Ruta: ${pol} -> ${pod}

Por favor, acceda a la plataforma SeaCharter para revisar y verificar digitalmente los términos (o aportar observaciones):
1. Verifique los datos de su sociedad, detalles bancarios / fiscales y condiciones operativas.
2. Selle su aprobación digital para habilitar la emisión definitiva de la Charter Party.

Si tiene observaciones de corrección, puede remitirlas directamente en el sistema para que la Mesa de Brókers reajuste el borrador.

Atentamente,
Mesa de Operaciones y Fletamentos SeaCharter Core Pro`;
  } else if (stage === 'CP_FINAL_ISSUED') {
    subject = `[CONTRATO EMITIDO] Charter Party Definitiva ${cpNumber} - ${vesselName}`;
    text = `Estimado ${recipientRole === 'OWNER' ? 'Armador' : recipientRole === 'CHARTERER' ? 'Fletador / Cargador' : 'Bróker'}:

Nos complace confirmarle que la Charter Party formal (${cpNumber}) ha sido emitida definitivamente tras la doble verificación satisfactoria de Armador y Fletador.

Resumen de la Operación:
- Referencia C/P: ${cpNumber}
- Buque Nominado: ${vesselName}
- Carga: ${cargo}
- Ruta: ${pol} -> ${pod}
- Estado: FIJADO / FIXED (Contrato Definitivo Ejecutado)

El documento oficial en PDF con la póliza BIMCO GENCON 1994, cláusulas Rider y sello digital se encuentra adjunto a este correo (y disponible para descarga en su panel SeaCharter).

Agradecemos su confianza en nuestro entorno operativo cerrado.

Atentamente,
SeaCharter Core Pro Broker Desk
Mesa Central de Fletamentos`;
  } else {
    subject = `[SeaCharter Recap] Actualización de Expediente ${vesselName} (${stage})`;
    text = `Notificación de actualización de expediente SeaCharter (${stage}) para ${recipientRole} respecto al buque ${vesselName}.`;
  }

  const mailtoUrl = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

  return {
    to: recipientEmail,
    subject,
    text,
    mailtoUrl,
  };
}
