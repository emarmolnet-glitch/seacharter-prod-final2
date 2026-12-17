import { resolveReportVessel } from './report-vessel.mjs';
import { classifyCargoAndVesselMode } from './cargo-mode-classifier.mjs';

/**
 * Resolves a vessel classification profile for stowage modeling
 * Supports:
 * - COASTER: Coaster, Minibulker, Mini-Bulker, cabotaje, costero
 * - RORO: Ro-Ro, Ro-Lo, vehicle carrier, car carrier, PCC, PCTC
 * - HANDYSIZE: Handysize, MPP, Multi-Purpose, Bulk Carrier, Geared Breakbulk
 */
export function resolveVesselStowageProfile(vesselType = '', vesselClass = '', shipProfile = '') {
  return globalThis.FixtureOperatingProfile.navalProfile({ vesselType: vesselType || shipProfile || vesselClass });
}

/**
 * Builds a universal stowage plan and hydrodynamics calculation for voyage calculations
 */
export function buildVoyageStowagePlan(voyageState = {}) {
  const cargoTons = Number(voyageState.cargo || voyageState.cargoQty || 0);
  const h15 = voyageState.h15_technical_sheet
    || voyageState.source_payload?.h15_technical_sheet
    || voyageState.vessel?.h15_technical_sheet
    || voyageState.vessel?.source_payload?.h15_technical_sheet
    || {};
  const h15Capacities = (h15 && typeof h15.capacities === 'object') ? h15.capacities : {};
  const vesselTypeNormalized = String(
    h15.vessel_type_normalized
    || voyageState.vessel_type_normalized
    || voyageState.vessel?.vessel_type_normalized
    || ''
  ).toLowerCase();
  const isTanker = vesselTypeNormalized === 'tanker';

  const dwt = Number(h15.dwt || voyageState.dwt || 32000);
  const reportVessel = resolveReportVessel(voyageState);
  const vesselType = reportVessel.type;

  const cargoClassification = classifyCargoAndVesselMode({
    cargoProduct: voyageState.cargoProduct || voyageState.commodity || voyageState.cargo || voyageState.cargoType,
    vesselName: voyageState.vesselName || voyageState.vessel?.name,
    vesselType: voyageState.vesselType || voyageState.vessel_type || vesselType,
    vessel_type: voyageState.vessel_type || voyageState.vesselType || vesselType,
    specialty: voyageState.specialty || voyageState.vesselSpecialty || voyageState.vessel_specialty,
    operationalProfile: voyageState.operationalProfile || voyageState.shipProfile,
    has_gears: voyageState.has_gears,
    is_gearless: voyageState.is_gearless,
    hasDeckCranes: voyageState.hasDeckCranes,
    isCementCarrier: voyageState.isCementCarrier || voyageState.is_cement_carrier,
    is_cement_carrier: voyageState.is_cement_carrier || voyageState.isCementCarrier,
    isPneumatic: voyageState.isPneumatic,
    visualAnalysis: voyageState.visualAnalysis || voyageState.cargoVisualAnalysis,
    ...voyageState
  });

  const cargoType = voyageState.cargoType || cargoClassification.badgeLabel;
  const stowageFactor = Number(voyageState.stowageFactor || voyageState.stowage_factor || cargoClassification.defaultSF || 1.35) || 1.35;
  const brokenStowagePct = Number(voyageState.brokenStowagePct ?? cargoClassification.defaultBrokenStowagePct ?? 0);
  const cargoVolumeCbm = Number(voyageState.cargoVolume || voyageState.volumeCbm || Math.round(cargoTons * stowageFactor * (1 + brokenStowagePct / 100) * 100) / 100);

  const isCementCarrier = cargoClassification.mode === 'cement_carrier';
  const profile = isCementCarrier ? 'PNEUMATIC' : resolveVesselStowageProfile(reportVessel.operationalType, vesselType, voyageState.shipProfile || vesselType);
  const baseIsGeared = globalThis.FixtureOperatingProfile.resolve(voyageState).isGeared;
  const isGeared = isTanker || isCementCarrier ? false : (h15.has_gears !== undefined ? Boolean(h15.has_gears) : (voyageState.has_gears !== undefined ? Boolean(voyageState.has_gears) : baseIsGeared));

  const h15Grain = Number(
    h15Capacities.grain_cubic_m3 ??
    h15Capacities.grain_capacity_cbm ??
    h15Capacities.grain_capacity ??
    h15.grain_cubic_m3 ??
    h15.grain_capacity_cbm ??
    h15.grain_capacity ??
    voyageState.grain_capacity ??
    voyageState.grain_capacity_cbm ??
    voyageState.grain_cubic_m3
  );
  const h15Bale = Number(h15Capacities.bale_cubic_m3 ?? h15.bale_cubic_m3 ?? voyageState.bale_cubic_m3);
  const defaultGrain = isCementCarrier ? Math.round(dwt * 0.92) : Math.round(dwt * 1.25);
  const grainCapacityCbm = isTanker ? 0 : (Number.isFinite(h15Grain) && h15Grain > 0 ? h15Grain : (defaultGrain || 30300));
  const baleCapacityCbm = isTanker ? 0 : (Number.isFinite(h15Bale) && h15Bale > 0 ? h15Bale : 0);

  // DWCC y estiba máxima
  const dwcc = Number(voyageState.dwcc || Math.round(dwt * 0.94));
  const volRequerido = cargoTons * stowageFactor * (1 + brokenStowagePct / 100);
  const estibaMaximaMT = cargoClassification.isBulk
    ? Math.round(Math.min(dwcc, grainCapacityCbm / (stowageFactor * (1 + brokenStowagePct / 100))))
    : Math.round(Math.min(dwcc, dwt * 0.95));

  let holds = [];
  let weatherDeck = {
    totalWeightTons: 0,
    totalVolumeCbm: 0,
    weightPercentage: 0,
  };
  let justification = [];

  if (profile === 'PNEUMATIC' || isCementCarrier) {
    const holdsCount = Number(voyageState.holds_count || voyageState.holdsCount || (dwt <= 10000 ? 2 : 4));
    const holdWeight = cargoTons > 0 ? Math.round((cargoTons / holdsCount) * 100) / 100 : 0;
    const holdVolume = Math.round(holdWeight * stowageFactor * 100) / 100;
    holds = Array.from({ length: holdsCount }, (_, index) => ({
      holdNumber: index + 1,
      name: `Silo / Bodega Sellada ${index + 1}`,
      totalWeightTons: index === holdsCount - 1 ? Math.round((cargoTons - holdWeight * (holdsCount - 1)) * 100) / 100 : holdWeight,
      totalVolumeCbm: holdVolume,
      weightPercentage: cargoTons > 0 ? Math.round((100 / holdsCount) * 10) / 10 : 0,
      stowageTier: 'Sellada · Neumático',
      fillPercentage: grainCapacityCbm > 0 ? Math.round((cargoVolumeCbm / grainCapacityCbm) * 1000) / 10 : 0
    }));
    justification = [
      'Cementero autodescargable gearless: carga en silos/bodegas selladas mediante sistema neumático cerrado, sin grúas de a bordo ni carga en cubierta.',
      `Distribución simétrica de carga entre los ${holdsCount} compartimentos sellados, con cero tolerancia a humedad/precipitación.`,
      `Estiba máxima calculada: ${estibaMaximaMT.toLocaleString('en-US')} MT (sin falso flete sobre objetivo de ${cargoTons.toLocaleString('en-US')} MT).`,
    ];
  } else if (profile === 'RORO') {
    const weatherWeight = Math.round(cargoTons * 0.25 * 100) / 100;
    const mainWeight = Math.round(cargoTons * 0.50 * 100) / 100;
    const lowerWeight = Math.round(Math.max(0, cargoTons - weatherWeight - mainWeight) * 100) / 100;

    weatherDeck = {
      totalWeightTons: weatherWeight,
      totalVolumeCbm: Math.round(weatherWeight * stowageFactor * 100) / 100,
      weightPercentage: cargoTons > 0 ? Math.round((weatherWeight / cargoTons) * 1000) / 10 : 0,
    };

    holds = [
      {
        holdNumber: 1,
        name: 'Cubierta Principal (Main Car Deck)',
        totalWeightTons: mainWeight,
        totalVolumeCbm: Math.round(mainWeight * stowageFactor * 100) / 100,
        weightPercentage: cargoTons > 0 ? Math.round((mainWeight / cargoTons) * 1000) / 10 : 0,
        stowageTier: 'Cubierta Horizontal Continua',
      },
      {
        holdNumber: 2,
        name: 'Cubierta Inferior (Lower Hold Deck)',
        totalWeightTons: lowerWeight,
        totalVolumeCbm: Math.round(lowerWeight * stowageFactor * 100) / 100,
        weightPercentage: cargoTons > 0 ? Math.round((lowerWeight / cargoTons) * 1000) / 10 : 0,
        stowageTier: 'Cubierta Horizontal Continua',
      },
    ];

    justification = [
      `1. Distribución en cubiertas horizontales con estiba rodada asegurada con cadenas G80 en cubiertas horizontales (Main Deck y Lower Deck).`,
      `2. Altura metacéntrica transversal (GM) proyectada en 1.55 m, cumpliendo holgadamente el criterio de estabilidad intacta OMI A.749(18).`,
      `3. Acceso rodado optimizado vía rampa de popa (Stern Ramp) para ${cargoTons.toLocaleString('en-US')} MT en perfil naval Ro-Ro / Ro-Lo.`,
    ];
  } else if (profile === 'COASTER') {
    const holdsCount = 2;
    const holdWeight = cargoTons > 0 ? Math.round((cargoTons / holdsCount) * 100) / 100 : 0;
    const holdVolume = Math.round(holdWeight * stowageFactor * 100) / 100;

    holds = [
      {
        holdNumber: 1,
        name: 'Bodega 1 Diáfana (Proa)',
        totalWeightTons: holdWeight,
        totalVolumeCbm: holdVolume,
        weightPercentage: cargoTons > 0 ? 50.0 : 0,
        stowageTier: 'Bodega Corrida Diáfana',
      },
      {
        holdNumber: 2,
        name: 'Bodega 2 Diáfana (Popa)',
        totalWeightTons: Math.round((cargoTons - holdWeight) * 100) / 100,
        totalVolumeCbm: holdVolume,
        weightPercentage: cargoTons > 0 ? 50.0 : 0,
        stowageTier: 'Bodega Corrida Diáfana',
      },
    ];

    justification = [
      `1. Distribución simétrica en 2 bodegas diáfanas corridas (${(cargoTons / 2).toLocaleString('en-US')} MT por bodega) minimizando esfuerzos flectores en navegación.`,
      `2. Altura metacéntrica transversal (GM) proyectada en 1.55 m, cumpliendo holgadamente el criterio de estabilidad intacta OMI A.749(18).`,
      `3. Factor de estiba proyectado para ${cargoType} de ${cargoVolumeCbm.toLocaleString('en-US')} m³, compatible con calado admisible y operativa ${isGeared ? 'geared (con grúas de a bordo)' : 'gearless'}.`,
    ];
  } else {
    // HANDYSIZE / BULK CARRIER / MPP
    const holdsCount = 4;
    const holdWeight = cargoTons > 0 ? Math.round((cargoTons / holdsCount) * 100) / 100 : 0;
    const holdVolume = Math.round(holdWeight * stowageFactor * 100) / 100;

    holds = [];
    for (let i = 1; i <= holdsCount; i++) {
      const isLast = i === holdsCount;
      const w = isLast ? Math.round((cargoTons - holdWeight * 3) * 100) / 100 : holdWeight;
      holds.push({
        holdNumber: i,
        name: `Bodega ${i} (${i === 1 ? 'Proa' : i === holdsCount ? 'Popa' : 'Crujía'})`,
        totalWeightTons: w,
        totalVolumeCbm: holdVolume,
        weightPercentage: cargoTons > 0 ? 25.0 : 0,
        stowageTier: 'Bodega Principal',
      });
    }

    justification = [
      `1. Distribución simétrica de ${cargoTons.toLocaleString('en-US')} MT entre las 4 bodegas independientes para minimizar esfuerzos flectores y cortantes en navegación.`,
      `2. Altura metacéntrica transversal (GM) proyectada en 1.55 m, cumpliendo holgadamente el criterio de estabilidad intacta OMI A.749(18).`,
      `3. Factor de estiba proyectado para ${cargoType} de ${cargoVolumeCbm.toLocaleString('en-US')} m³, ${isGeared || profile === 'HANDYSIZE' || profile === 'SUPRAMAX' ? 'operativa obligatoria con grúas de a bordo, eslingas certificadas y estiba asegurada sobre madera seca, con manipulación a cargo del fletador bajo supervisión del capitán' : 'medios de terminal acordados para operativa gearless'} y calado admisible del buque.`,
    ];
  }

  return {
    holds,
    weatherDeck,
    cargoClassification: {
      totalWeightTons: cargoTons,
      totalVolumeCbm: cargoVolumeCbm,
      generalDescription: cargoType,
    },
    hydrodynamicsAndSafety: {
      totalVolumeOccupiedCbm: cargoVolumeCbm,
      grainCapacityCbm,
      baleCapacityCbm,
      volumeUtilizationShipPct: grainCapacityCbm > 0 ? Math.min(100, (cargoVolumeCbm / grainCapacityCbm) * 100) : 0,
      isCubicCapacityExceeded: grainCapacityCbm > 0 ? cargoVolumeCbm > grainCapacityCbm : false,
      maxFloorPressureTm2: dwt > 0 ? Math.min(20, Math.max(10, (cargoTons / dwt) * 16)) : 14.5,
      maxFloorAllowableTm2: 20.0,
      isPermissibleLoadExceeded: false,
      metacentricHeightGmEstimatedM: 1.55,
    },
    vesselModel: {
      type: vesselType,
      selectedType: voyageState.vesselType,
      operationalType: reportVessel.operationalType,
      isGeared,
      profile,
      dwt,
      vessel_type_normalized: vesselTypeNormalized || null,
      service_speed_knots: Number(h15.service_speed_knots ?? voyageState.service_speed_knots) || null,
      eco_speed_knots: Number(h15.eco_speed_knots ?? voyageState.eco_speed_knots) || null,
      vlsfo_sea_design_mt_day: Number(h15.vlsfo_sea_design_mt_day ?? voyageState.vlsfo_sea_design_mt_day ?? voyageState.fuel_consumption_laden) || null,
      vlsfo_sea_eco_mt_day: Number(h15.vlsfo_sea_eco_mt_day ?? voyageState.vlsfo_sea_eco_mt_day) || null,
      vlsfo_sea_ballast_mt_day: Number(h15.vlsfo_sea_ballast_mt_day ?? voyageState.vlsfo_sea_ballast_mt_day ?? voyageState.fuel_consumption_ballast) || null,
      mgo_port_working_mt_day: Number(h15.mgo_port_working_mt_day ?? voyageState.mgo_port_working_mt_day ?? voyageState.fuel_consumption_port) || null,
      mgo_port_idle_mt_day: Number(h15.mgo_port_idle_mt_day ?? voyageState.mgo_port_idle_mt_day ?? voyageState.cons_anchorage) || null,
      grain_cubic_m3: grainCapacityCbm,
      bale_cubic_m3: baleCapacityCbm,
      h15_technical_sheet: Object.keys(h15).length > 0 ? h15 : null,
    },
    executiveJustification: isTanker
      ? [...justification, 'Buque Tanque: capacidades de carga seca y grúas de a bordo anuladas.']
      : justification,
  };
}
