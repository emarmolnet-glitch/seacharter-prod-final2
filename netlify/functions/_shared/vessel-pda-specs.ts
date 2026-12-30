export interface EnrichedVesselSpecs {
  vesselName: string;
  vesselImo: string | null;
  dwt: number | null;
  gt: number | null;
  nt: number | null;
  nrt: number | null;
  loa: number | null;
  beam: number | null;
  draft: number | null;
}

function toPositiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  const str = String(value).trim().replace(',', '.');
  const num = Number(str);
  if (Number.isFinite(num) && num > 0) return num;
  const match = str.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export async function enrichVesselSpecsFromMaster(
  pool: any,
  input: {
    vesselName?: string | null;
    vesselImo?: string | number | null;
    dwt?: number | string | null;
    gt?: number | string | null;
    nt?: number | string | null;
    nrt?: number | string | null;
    loa?: number | string | null;
    beam?: number | string | null;
    draft?: number | string | null;
  }
): Promise<EnrichedVesselSpecs> {
  let vesselName = String(input.vesselName || '').trim();
  let vesselImo = input.vesselImo ? String(input.vesselImo).trim() : null;
  let dwt = toPositiveNumber(input.dwt);
  let gt = toPositiveNumber(input.gt);
  let nt = toPositiveNumber(input.nt ?? input.nrt);
  let loa = toPositiveNumber(input.loa);
  let beam = toPositiveNumber(input.beam);
  let draft = toPositiveNumber(input.draft);

  const cleanImo = String(vesselImo || '').replace(/\D/g, '');
  const hasValidImo = cleanImo.length === 7;
  const isNominatedName = Boolean(
    vesselName &&
    !/^TBN$/i.test(vesselName) &&
    !/M\/V TBN/i.test(vesselName)
  );

  // Auto-enrich from vessels_master if any nautical dimension is missing and we have IMO or Name
  if (pool && (hasValidImo || isNominatedName) && (!dwt || !gt || !nt || !loa || !draft || !beam)) {
    try {
      const vmRes = await pool.query(
        `SELECT
           imo_number,
           vessel_name,
           dwt,
           gross_tonnage,
           net_tonnage,
           loa_meters,
           beam_meters,
           draft_meters,
           source_payload
         FROM vessels_master
         WHERE ($1 <> '' AND imo_number::text = $1)
            OR ($2 <> '' AND LOWER(vessel_name) = LOWER($2))
         ORDER BY CASE WHEN $1 <> '' AND imo_number::text = $1 THEN 0 ELSE 1 END
         LIMIT 1;`,
        [hasValidImo ? cleanImo : '', isNominatedName ? vesselName : '']
      );

      if (vmRes.rows && vmRes.rows.length > 0) {
        const row = vmRes.rows[0];
        const sp = (row.source_payload && typeof row.source_payload === 'object' && !Array.isArray(row.source_payload)) ? row.source_payload : {};
        const meta = ((sp.MetaData || sp.metadata) && typeof (sp.MetaData || sp.metadata) === 'object') ? (sp.MetaData || sp.metadata) : {};

        if (!dwt) {
          dwt = toPositiveNumber(row.dwt ?? sp.dwt ?? meta.DWT ?? sp.deadweight);
        }
        if (!gt) {
          gt = toPositiveNumber(row.gross_tonnage ?? sp.gross_tonnage ?? sp.gt ?? meta.GrossTonnage);
        }
        if (!nt) {
          nt = toPositiveNumber(row.net_tonnage ?? sp.net_tonnage ?? sp.nt ?? sp.nrt ?? meta.NetTonnage);
        }
        if (!loa) {
          loa = toPositiveNumber(row.loa_meters ?? sp.loa_meters ?? sp.loa ?? meta.LengthOverall ?? sp.length_overall);
        }
        if (!beam) {
          beam = toPositiveNumber(row.beam_meters ?? sp.beam_meters ?? sp.beam ?? meta.Breadth ?? sp.breadth);
        }
        if (!draft) {
          draft = toPositiveNumber(row.draft_meters ?? sp.draft_meters ?? sp.draft ?? meta.Draft ?? sp.max_draft ?? sp.summer_draft);
        }
        if (!vesselImo && row.imo_number) {
          vesselImo = String(row.imo_number);
        }
        if ((!vesselName || !isNominatedName) && row.vessel_name) {
          vesselName = String(row.vessel_name).trim();
        }
      }
    } catch (vmErr: any) {
      console.warn('[vessel-pda-specs] Non-blocking vessels_master lookup note:', vmErr?.message || vmErr);
    }
  }

  const isFinalNominated = Boolean(
    vesselName &&
    !/^TBN$/i.test(vesselName) &&
    !/M\/V TBN/i.test(vesselName)
  );

  return {
    vesselName: isFinalNominated ? vesselName : 'M/V TBN',
    vesselImo: isFinalNominated && vesselImo ? vesselImo : null,
    dwt,
    gt,
    nt,
    nrt: nt,
    loa,
    beam,
    draft,
  };
}
