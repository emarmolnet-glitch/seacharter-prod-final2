/**
 * Helper for generating localized Zero-Leak PDA request messages
 * Supports ES (Español), FR (Français), and EN (English, Default).
 */

export function buildPdaRequestTemplateText(data = {}) {
  const isEs = String(data.lang || 'en').trim().toLowerCase() === 'es';
  const isFr = String(data.lang || 'en').trim().toLowerCase() === 'fr';
  const port = (data.portName || data.port || 'PORT').trim();
  const opRaw = String(data.operation || 'LOADING').trim().toUpperCase();
  const isLoad = opRaw === 'LOADING' || opRaw === 'LOAD' || opRaw === 'CARGA' || opRaw === 'CHARGEMENT';
  const operation = isEs ? (isLoad ? 'CARGA' : 'DESCARGA') : (isFr ? (isLoad ? 'CHARGEMENT' : 'DÉCHARGEMENT') : (isLoad ? 'LOADING' : 'DISCHARGING'));

  const qty = Number(data.quantityMt) || 0;
  const qtyStr = qty > 0 ? `${qty.toLocaleString(isFr ? 'fr-FR' : 'en-US')} MT` : 'TBN MT';
  const cargo = (data.cargoType || (isEs ? 'Granel Seco' : (isFr ? 'Vrac Sec' : 'Dry Bulk'))).trim();
  const vessel = (data.vesselName || 'M/V TBN').trim();
  const imo = data.vesselImo ? String(data.vesselImo).trim() : '';
  const vesselDisplay = imo ? `${vessel} (IMO: ${imo})` : vessel;
  const agent = (data.agentName || (isEs ? 'Equipo de Consignación' : (isFr ? 'Équipe de Consignation' : 'Port Agency Team'))).trim();

  const rate = Number(data.rateMtDay) || 0;
  const rateStr = rate > 0
    ? `${rate.toLocaleString(isFr ? 'fr-FR' : 'en-US')} ${isEs ? 'MT/día' : (isFr ? 'MT/j' : 'MT/day')}`
    : (isEs ? 'CQD / Ritmo habitual' : (isFr ? 'CQD / Cadence habituelle' : 'Customary Quick Despatch (CQD)'));

  const estDays = data.estimatedPortDays != null && data.estimatedPortDays !== ''
    ? data.estimatedPortDays
    : (qty > 0 && rate > 0 ? +(qty / rate).toFixed(1) : (isEs ? '2-3 días' : (isFr ? '2-3 jours' : '2-3 days')));

  const laycan = (data.laycan || (isEs ? 'Pronto / Prompt' : (isFr ? 'Prompt / PPT' : 'Prompt / PPT'))).trim();
  const currency = (data.currency || 'USD').toUpperCase();

  const parsedDwt = Number(data.vesselDwt);
  const dwt = (data.vesselDwt != null && data.vesselDwt !== '' && !isNaN(parsedDwt) && parsedDwt > 0)
    ? `${parsedDwt.toLocaleString(isFr ? 'fr-FR' : 'en-US')} MT`
    : 'TBN';
  const parsedGt = Number(data.vesselGt);
  const gt = (data.vesselGt != null && data.vesselGt !== '' && !isNaN(parsedGt) && parsedGt > 0)
    ? String(parsedGt)
    : (data.vesselGt && String(data.vesselGt).trim() && data.vesselGt !== '0' ? String(data.vesselGt).trim() : 'TBN');
  const parsedNrt = Number(data.vesselNrt);
  const nrt = (data.vesselNrt != null && data.vesselNrt !== '' && !isNaN(parsedNrt) && parsedNrt > 0)
    ? String(parsedNrt)
    : (data.vesselNrt && String(data.vesselNrt).trim() && data.vesselNrt !== '0' ? String(data.vesselNrt).trim() : 'TBN');
  const parsedLoa = Number(data.vesselLoa);
  const loa = (data.vesselLoa != null && data.vesselLoa !== '' && !isNaN(parsedLoa) && parsedLoa > 0)
    ? `${parsedLoa} m`
    : 'TBN';
  const parsedBeam = Number(data.vesselBeam);
  const beam = (data.vesselBeam != null && data.vesselBeam !== '' && !isNaN(parsedBeam) && parsedBeam > 0)
    ? `${parsedBeam} m`
    : '';
  const parsedDraft = Number(data.vesselDraft);
  const draft = (data.vesselDraft != null && data.vesselDraft !== '' && !isNaN(parsedDraft) && parsedDraft > 0)
    ? `${parsedDraft} m`
    : 'TBN';

  const isVesselNominated = Boolean(vessel && !/^TBN$/i.test(vessel) && !/^M\/V TBN$/i.test(vessel));
  const vesselHeaderEs = isVesselNominated ? '--- DATOS TÉCNICOS DEL BUQUE ---' : '--- DATOS TÉCNICOS ESTIMADOS DEL BUQUE (TBN) ---';
  const vesselHeaderFr = isVesselNominated ? '--- CARACTÉRISTIQUES DU NAVIRE ---' : '--- CARACTÉRISTIQUES DU NAVIRE (TBN / ESTIMÉES) ---';
  const vesselHeaderEn = isVesselNominated ? '--- VESSEL PARTICULARS ---' : '--- VESSEL PARTICULARS (APPROX / TBN) ---';

  const deskName = data.deskName || (data.role === 'OWNER' ? 'SeaCharter Owner Portal' : 'SeaCharter Broker Desk');

  if (isEs) {
    return [
      `ASUNTO: Solicitud de PDA - ${port} - ${qtyStr} ${cargo} - ${vesselDisplay}`,
      ``,
      `Estimado equipo de ${agent}:`,
      ``,
      `Agradeceremos nos faciliten su Proforma de Gastos Portuarios (PDA) e información operativa para la siguiente escala prevista:`,
      ``,
      `--- DATOS DE LA ESCALA ---`,
      `• Puerto de Escala: ${port}`,
      `• Operación: ${operation} (${qtyStr} ${cargo})`,
      `• Ritmo Previsto: ${rateStr}`,
      `• Estancia Estimada en Puerto: ${estDays} días`,
      `• Laycan / ETA Estimada: ${laycan}`,
      `• Moneda Solicitada: ${currency}`,
      ``,
      vesselHeaderEs,
      `• Buque: ${vesselDisplay}`,
      `• DWT / Calado Máx.: ${dwt} / ${draft}`,
      `• GT / NRT: ${gt} / ${nrt}`,
      `• Eslora (LOA): ${loa}${beam ? ` · Manga (Beam): ${beam}` : ''}`,
      ``,
      `--- DESGLOSE REQUERIDO DE COSTES (PDA) ---`,
      `Agradecemos desglose detallado de las siguientes partidas:`,
      `1. Pilotage (Practicaje de entrada, salida y enmiendas)`,
      `2. Towage (Remolque portuario y asistencia de remolcadores)`,
      `3. Mooring / Unmooring (Amarre y desamarre)`,
      `4. Port & Harbour Dues (Tasas portuarias T0, T1, T2, T3 o tasas de tonelaje)`,
      `5. Lighthouse / Channel Dues (Señalización marítima y tarifas de canal)`,
      `6. Agency Fee (Honorarios oficiales de agencia consignataria)`,
      `7. ISPS & Customs / Clearance Charges (Seguridad portuaria, aduana y despacho)`,
      `8. Tasas MARPOL y sanitarias obligatorias`,
      ``,
      `Asimismo, rogamos confirmen:`,
      `- Calado máximo admisible, eslora y manga autorizadas en muelle y canal.`,
      `- Horarios ordinarios de estiba, turnos y recargos por horas extraordinarias.`,
      `- Tiempo de espera medio o congestión actual en rada/muelle.`,
      ``,
      `Quedamos a la espera de su proforma.`,
      ``,
      `Atentamente,`,
      deskName
    ].join('\n');
  }

  if (isFr) {
    return [
      `OBJET : Demande de PDA - ${port} - ${qtyStr} ${cargo} - ${vesselDisplay}`,
      ``,
      `Chère équipe de ${agent},`,
      ``,
      `Bonjour.`,
      ``,
      `Nous vous saurions gré de bien vouloir nous transmettre votre Proforma de Débours Portuaires (PDA) officielle ainsi que les conseils opérationnels pour l'escale prévue suivante :`,
      ``,
      `--- PARAMÈTRES DE L'ESCALE ---`,
      `• Port d'Escale : ${port}`,
      `• Opération : ${operation} (${qtyStr} ${cargo})`,
      `• Cadence Prévue : ${rateStr}`,
      `• Séjour Estimé au Port : ${estDays} jours`,
      `• Laycan / ETA Estimée : ${laycan}`,
      `• Devise Demandée : ${currency}`,
      ``,
      vesselHeaderFr,
      `• Navire : ${vesselDisplay}`,
      `• DWT / Tirant d'eau Max. : ${dwt} / ${draft}`,
      `• GT / NRT : ${gt} / ${nrt}`,
      `• LOA : ${loa}${beam ? ` · Largeur (Beam) : ${beam}` : ''}`,
      ``,
      `--- DÉTAIL DES FRAIS REQUIS (PDA) ---`,
      `Merci de nous fournir un décompte détaillé couvrant les postes suivants :`,
      `1. Pilotage (Entrée, sortie et mouvements)`,
      `2. Remorquage (Assistance portuaire et remorqueurs)`,
      `3. Amarrage / Désamarrage`,
      `4. Droits de Port & Droits de Quai / Tonnage`,
      `5. Droits de Phare, Chenal & Balisage`,
      `6. Honoraires d'Agence (Frais d'agence officiels)`,
      `7. ISPS, Sûreté Portuaire, Douanes & Expédition`,
      `8. Redevances MARPOL (Déchets) et taxes sanitaires obligatoires`,
      ``,
      `De plus, merci de nous confirmer :`,
      `- Tirant d'eau maximal admissible, LOA et largeur (Beam) autorisées à quai et dans le chenal d'accès.`,
      `- Horaires normaux de travail, vacations et tarifs d'heures supplémentaires.`,
      `- Temps d'attente moyen, ordre de passage (lineup) ou congestion actuelle au mouillage.`,
      ``,
      `Dans l'attente de votre proforma.`,
      ``,
      `Cordialement,`,
      deskName
    ].join('\n');
  }

  return [
    `SUBJECT: PDA Request - ${port} - ${qtyStr} ${cargo} - ${vesselDisplay}`,
    ``,
    `Dear ${agent},`,
    ``,
    `Good day.`,
    ``,
    `Please provide your official Proforma Disbursement Account (PDA) and operational port advice for the following prospective call:`,
    ``,
    `--- CALL PARTICULARS ---`,
    `• Port of Call: ${port}`,
    `• Operation: ${operation} (${qtyStr} ${cargo})`,
    `• Expected Loading/Discharge Rate: ${rateStr}`,
    `• Estimated Laytime / Port Stay: ${estDays} days`,
    `• Laycan / Estimated ETA: ${laycan}`,
    `• Requested Currency: ${currency}`,
    ``,
    vesselHeaderEn,
    `• Vessel Name: ${vesselDisplay}`,
    `• DWT / Max Draft: ${dwt} / ${draft}`,
    `• GT / NRT: ${gt} / ${nrt}`,
    `• LOA: ${loa}${beam ? ` · Beam: ${beam}` : ''}`,
    ``,
    `--- REQUIRED COST BREAKDOWN (PDA) ---`,
    `Please provide an itemized breakdown covering the following items:`,
    `1. Pilotage (Inward, outward and shifting)`,
    `2. Towage (Tugboat assistance and standby)`,
    `3. Mooring and Unmooring services`,
    `4. Port / Harbour Dues & Tonnage Taxes`,
    `5. Lighthouse & Channel / Fairway Dues`,
    `6. Agency Fee (Standard Agency Fee)`,
    `7. ISPS, Security, Customs & Clearance Charges`,
    `8. Compulsory MARPOL waste disposal & sanitary dues`,
    ``,
    `Kindly also confirm:`,
    `- Maximum permissible draft, LOA and beam at berth and approach fairway.`,
    `- Normal working shifts, gang availability and overtime surcharges.`,
    `- Expected waiting time or current congestion at anchorage/berth.`,
    ``,
    `Looking forward to receiving your proforma.`,
    ``,
    `Best regards,`,
    deskName
  ].join('\n');
}
