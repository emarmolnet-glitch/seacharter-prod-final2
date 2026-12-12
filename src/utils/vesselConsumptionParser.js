/**
 * Parser de consumos y velocidades reales de buques desde DataBridge / Neon DB.
 * Extrae valores numéricos de strings con unidades, anotaciones Eco e Idle,
 * y lee campos de la ficha técnica H15 como fuente o respaldo.
 */
function parseDataBridgeVesselConsumptions(vessel) {
  if (!vessel || typeof vessel !== 'object') return null;

  const h15 = vessel.h15_technical_sheet
    || vessel.h15TechnicalSheet
    || vessel.source_payload?.h15_technical_sheet
    || vessel.sourcePayload?.h15_technical_sheet
    || {};

  const parseLeadingNumber = (val) => {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (!val || typeof val !== 'string') return null;
    const beforeParen = val.split('(')[0];
    const match = beforeParen.match(/(\d+(?:[.,]\d+)?)/);
    return match ? parseFloat(match[1].replace(',', '.')) : null;
  };

  const parseTaggedNumber = (val, tag) => {
    if (!val) return null;
    const str = String(val);
    const regex = new RegExp(`${tag}\\s*[:=]?\\s*(\\d+(?:[.,]\\d+)?)`, 'i');
    const match = str.match(regex);
    return match ? parseFloat(match[1].replace(',', '.')) : null;
  };

  const rawLaden = vessel.fuel_consumption_laden
    ?? vessel.fuelConsumptionLaden
    ?? vessel.cons_sea
    ?? vessel.consSea
    ?? vessel.vlsfo_sea_design_mt_day
    ?? h15.vlsfo_sea_design_mt_day;

  const rawBallast = vessel.fuel_consumption_ballast
    ?? vessel.fuelConsumptionBallast
    ?? vessel.cons_ballast
    ?? vessel.consBallast
    ?? vessel.vlsfo_sea_ballast_mt_day
    ?? h15.vlsfo_sea_ballast_mt_day;

  const rawPort = vessel.port_consumption
    ?? vessel.portConsumption
    ?? vessel.fuel_consumption_port
    ?? vessel.fuelConsumptionPort
    ?? vessel.mgo_port_working_mt_day
    ?? h15.mgo_port_working_mt_day
    ?? vessel.cons_port
    ?? vessel.consPort;

  const rawSpeed = vessel.service_speed_knots
    ?? vessel.serviceSpeedKnots
    ?? h15.service_speed_knots
    ?? vessel.spd_laden
    ?? vessel.speed_knots
    ?? vessel.speedKnots;

  let ladenFullMt = parseLeadingNumber(rawLaden);
  if (ladenFullMt === null && Number.isFinite(Number(vessel.vlsfo_sea_design_mt_day ?? h15.vlsfo_sea_design_mt_day))) {
    ladenFullMt = Number(vessel.vlsfo_sea_design_mt_day ?? h15.vlsfo_sea_design_mt_day);
  }

  let ladenEcoMt = parseTaggedNumber(rawLaden, 'Eco');
  if (ladenEcoMt === null && Number.isFinite(Number(vessel.vlsfo_sea_eco_mt_day ?? h15.vlsfo_sea_eco_mt_day))) {
    ladenEcoMt = Number(vessel.vlsfo_sea_eco_mt_day ?? h15.vlsfo_sea_eco_mt_day);
  }

  let ballastFullMt = parseLeadingNumber(rawBallast);
  if (ballastFullMt === null && Number.isFinite(Number(vessel.vlsfo_sea_ballast_mt_day ?? h15.vlsfo_sea_ballast_mt_day))) {
    ballastFullMt = Number(vessel.vlsfo_sea_ballast_mt_day ?? h15.vlsfo_sea_ballast_mt_day);
  }

  let ballastEcoMt = parseTaggedNumber(rawBallast, 'Eco');
  if (ballastEcoMt === null && ballastFullMt !== null && ladenEcoMt !== null && ladenFullMt !== null && ladenFullMt > 0) {
    ballastEcoMt = parseFloat((ballastFullMt * (ladenEcoMt / ladenFullMt)).toFixed(2));
  }

  let portWorkingMt = parseLeadingNumber(rawPort);
  if (portWorkingMt === null && Number.isFinite(Number(vessel.mgo_port_working_mt_day ?? h15.mgo_port_working_mt_day))) {
    portWorkingMt = Number(vessel.mgo_port_working_mt_day ?? h15.mgo_port_working_mt_day);
  }

  let portIdleMt = parseTaggedNumber(rawPort, 'Idle');
  if (portIdleMt === null && Number.isFinite(Number(vessel.mgo_port_idle_mt_day ?? h15.mgo_port_idle_mt_day))) {
    portIdleMt = Number(vessel.mgo_port_idle_mt_day ?? h15.mgo_port_idle_mt_day);
  } else if (portIdleMt === null && Number.isFinite(Number(vessel.cons_anchorage))) {
    portIdleMt = Number(vessel.cons_anchorage);
  }

  let serviceSpeedKnots = null;
  if (typeof rawSpeed === 'number' && Number.isFinite(rawSpeed) && rawSpeed > 0) {
    serviceSpeedKnots = rawSpeed;
  } else if (rawSpeed) {
    const match = String(rawSpeed).match(/(\d+(?:[.,]\d+)?)/);
    if (match) serviceSpeedKnots = parseFloat(match[1].replace(',', '.'));
  }

  const hasAny = ladenFullMt !== null || ballastFullMt !== null || portWorkingMt !== null || serviceSpeedKnots !== null;
  if (!hasAny) return null;

  return {
    vesselName: vessel.vessel_name || vessel.vesselName || vessel.name || '',
    ladenFullMt,
    ladenEcoMt,
    ballastFullMt,
    ballastEcoMt,
    portWorkingMt,
    portIdleMt,
    serviceSpeedKnots
  };
}

function formatVesselConsumptionsText(vessel, parsed) {
  const p = parsed || parseDataBridgeVesselConsumptions(vessel);
  if (!p) {
    return {
      seaText: '-',
      ballastText: null,
      portText: '-',
      combinedSeaBallastText: '-',
      hasRealSpecs: false
    };
  }

  let seaText = '-';
  if (p.ladenFullMt != null) {
    seaText = p.ladenEcoMt != null
      ? `${p.ladenFullMt} MT/d (Eco: ${p.ladenEcoMt} MT/d)`
      : `${p.ladenFullMt} MT/d`;
  } else if (p.ladenEcoMt != null) {
    seaText = `${p.ladenEcoMt} MT/d (Eco)`;
  } else if (vessel?.fuel_consumption_laden) {
    seaText = String(vessel.fuel_consumption_laden).trim();
  }

  let ballastText = null;
  if (p.ballastFullMt != null) {
    ballastText = `${p.ballastFullMt} MT/d`;
  } else if (vessel?.fuel_consumption_ballast) {
    ballastText = String(vessel.fuel_consumption_ballast).trim();
  }

  let portText = '-';
  if (p.portWorkingMt != null) {
    portText = p.portIdleMt != null
      ? `${p.portWorkingMt} MT/d (Idle: ${p.portIdleMt} MT/d)`
      : `${p.portWorkingMt} MT/d`;
  } else if (p.portIdleMt != null) {
    portText = `${p.portIdleMt} MT/d (Idle)`;
  } else if (vessel?.port_consumption) {
    portText = String(vessel.port_consumption).trim();
  } else if (vessel?.fuel_consumption_port) {
    portText = String(vessel.fuel_consumption_port).trim();
  }

  const combinedSeaBallastText = ballastText
    ? (seaText !== '-' ? `${seaText} · Lastre: ${ballastText}` : `Lastre: ${ballastText}`)
    : seaText;

  return {
    seaText,
    ballastText,
    portText,
    combinedSeaBallastText,
    hasRealSpecs: true
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseDataBridgeVesselConsumptions, formatVesselConsumptionsText };
}
