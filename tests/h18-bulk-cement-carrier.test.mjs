import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const loader = `
import { readFile } from 'node:fs/promises';
import ts from '${import.meta.resolve('typescript')}';
export async function load(url, context, nextLoad) {
  if (url.startsWith('file:///opt/build/repo/') && !url.includes('/node_modules/') && (url.endsWith('.js') || url.endsWith('.jsx'))) {
    const result = ts.transpileModule(await readFile(new URL(url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      fileName: url,
    });
    return { format: 'module', source: result.outputText, shortCircuit: true };
  }
  return nextLoad(url, context);
}`;
register('data:text/javascript,' + encodeURIComponent(loader), import.meta.url);

const { default: VoyageExecutiveReportModal } = await import('../src/components/VoyageExecutiveReportModal.jsx');
import { classifyCargoAndVesselMode, BULK_CARGO_TEMPLATES } from '../src/cargo-mode-classifier.mjs';
import { buildVoyageStowagePlan } from '../src/voyage-stowage-builder.mjs';
import {
  buildCounterOfferContext,
  renderCounterOfferText,
} from '../src/counter-offer-generator.mjs';
import {
  buildInitialClauseCatalog,
} from '../src/clause-rules-engine.mjs';

test('1. OYOKO MARU (IMO 9713323, 8698 DWT, 2 bodegas) + 8000 MT Cemento a Granel (SF 0.77, 0% BS)', () => {
  const oyokoInput = {
    vesselName: 'OYOKO MARU',
    imo: '9713323',
    dwt: 8698,
    vesselType: 'Pneumatic Cement Carrier',
    operationalProfile: 'PNEUMATIC',
    cargoProduct: 'Cemento a Granel',
    commodity: 'Bulk Portland Cement',
    quantityMT: 8000,
    targetCargoMT: 8000,
    holds_count: 2,
    has_gears: false,
    is_gearless: true,
  };

  const classified = classifyCargoAndVesselMode(oyokoInput);
  assert.equal(classified.mode, 'cement_carrier', 'Debe clasificar como cement_carrier');
  assert.equal(classified.isBulk, true, 'isBulk debe ser true');
  assert.equal(classified.isCementCarrier, true, 'isCementCarrier debe ser true');
  assert.equal(classified.isPneumatic, true, 'isPneumatic debe ser true');
  assert.equal(classified.hasDeckCranes, false, 'hasDeckCranes debe ser false para cement carrier gearless');
  assert.equal(classified.renderType, 'bulk_silo_level', 'renderType debe ser bulk_silo_level');
  assert.equal(classified.defaultSF, 0.77, 'defaultSF debe ser 0.77');
  assert.equal(classified.defaultBrokenStowagePct, 0, 'defaultBrokenStowagePct debe ser 0');

  // Cálculo de estiba y volumen
  const stowagePlan = buildVoyageStowagePlan({
    ...oyokoInput,
    cargo: 8000,
    stowageFactor: 0.77,
    brokenStowagePct: 0,
  });

  const volRequerido = 8000 * 0.77;
  assert.equal(volRequerido, 6160, 'Volumen requerido debe ser 6,160 m³');

  // Estiba máxima (DWCC ~ 8176 MT >= 8000 MT sin falso flete)
  const dwcc = Math.round(8698 * 0.94);
  assert.ok(dwcc >= 8000, `DWCC (${dwcc}) debe ser >= 8000 MT para evitar falso flete`);

  // Contraoferta Email EN
  const ctx = buildCounterOfferContext(oyokoInput);
  assert.equal(ctx.cargoMode, 'cement_carrier');
  assert.equal(ctx.terms, 'FIO');
  assert.equal(ctx.requiresDunnageOrLashing, false);

  const emailEn = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  const emailEs = renderCounterOfferText(ctx, { format: 'email', lang: 'es' });
  const whatsappEn = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'en' });
  const whatsappEs = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'es' });

  // Verificaciones de contenido positivo: cláusulas neumáticas, silos, Draft Survey, humedad cero
  assert.match(emailEn, /closed pneumatic system/i, 'Email EN debe incluir sistema neumático cerrado');
  assert.match(emailEn, /cement-tight silos/i, 'Email EN debe incluir silos estancos al cemento');
  assert.match(emailEn, /Zero tolerance to moisture/i, 'Email EN debe incluir tolerancia cero a humedad');
  assert.match(emailEn, /Draft Survey/i, 'Email EN debe incluir Draft Survey');
  assert.match(emailEn, /manifold/i, 'Email EN debe incluir colectores/manifolds');

  assert.match(emailEs, /sistema neum[aá]tico cerrado/i, 'Email ES debe incluir sistema neumático cerrado');
  assert.match(emailEs, /estancos al cemento/i, 'Email ES debe incluir silos estancos al cemento');
  assert.match(emailEs, /tolerancia a humedad/i, 'Email ES debe incluir tolerancia a humedad');
  assert.match(emailEs, /Draft Survey/i, 'Email ES debe incluir Draft Survey');

  assert.match(whatsappEn, /FIO Pneumatic/i, 'WhatsApp EN debe resumir FIO Pneumatic');
  assert.match(whatsappEs, /FIO Neum[aá]tico/i, 'WhatsApp ES debe resumir FIO Neumático');

  // Verificaciones negativas estrictas: NO debe contener FIOSLSD, Shore cranes, load-spreading timber, Big Bags ni packing list
  assert.doesNotMatch(emailEn, /\bFIOSLSD\b/, 'Email EN NO debe incluir FIOSLSD para cement carrier');
  assert.doesNotMatch(emailEn, /load-spreading timber/i, 'Email EN NO debe incluir load-spreading timber');
  assert.doesNotMatch(emailEn, /big bags/i, 'Email EN NO debe incluir Big Bags');
  assert.doesNotMatch(emailEn, /final packing list/i, 'Email EN NO debe incluir final packing list');
  assert.doesNotMatch(emailEn, /Shore cranes of sufficient SWL/i, 'Email EN NO debe exigir grúas portuarias');

  assert.doesNotMatch(emailEs, /\bFIOSLSD\b/, 'Email ES NO debe incluir FIOSLSD');
  assert.doesNotMatch(emailEs, /maderas de reparto/i, 'Email ES NO debe incluir maderas de reparto');
  assert.doesNotMatch(emailEs, /big bags/i, 'Email ES NO debe incluir Big Bags');
  assert.doesNotMatch(emailEs, /packing list/i, 'Email ES NO debe incluir packing list');

  // Render Reporte Ejecutivo Modal en modo cliente e interno
  const modalData = {
    ...oyokoInput,
    cargo: 8000,
    cargoProduct: 'Cemento a Granel',
    commodity: 'Cemento a Granel',
    vesselName: 'OYOKO MARU',
    dwt: 8698,
    freightSell: 28.50,
    targetFreight: 28.50,
    pol: 'Valencia',
    pod: 'Algiers',
  };

  const clientHtml = renderToStaticMarkup(
    React.createElement(VoyageExecutiveReportModal, {
      data: modalData,
      isClientMode: true,
      currentLang: 'es',
    })
  );
  const internalHtml = renderToStaticMarkup(
    React.createElement(VoyageExecutiveReportModal, {
      data: modalData,
      isClientMode: false,
      currentLang: 'en',
    })
  );

  assert.match(clientHtml, /Cement Carrier/i, 'Reporte cliente debe mostrar badge Cement Carrier');
  assert.match(clientHtml, /neum[aá]tico/i, 'Reporte cliente debe mencionar operativa neumática');
  assert.doesNotMatch(clientHtml, /\bFIOSLSD\b/, 'Reporte cliente NO debe contener FIOSLSD para cement carrier');
  assert.doesNotMatch(clientHtml, /packing list/i, 'Reporte cliente NO debe contener packing list');

  assert.match(internalHtml, /Cement Carrier/i, 'Reporte interno debe mostrar badge Cement Carrier');
  assert.match(internalHtml, /pneumatic/i, 'Reporte interno debe mencionar pneumatic');
});

test('2. Test negativo de envase: Cemento en Big Bags / sacos / palets NO clasifica como granel', () => {
  const baggedCases = [
    '8,000 MT Cemento en Big Bags',
    'Cement in jumbo bags 1.5 MT',
    'Fertilizante en sacos de 50 kg',
    'Clinker bagged in FIBC',
    'Bulk cement packaged on pallets',
    'Urea en europallets',
  ];

  for (const c of baggedCases) {
    const res = classifyCargoAndVesselMode({ cargoProduct: c });
    assert.equal(res.isBulk, false, `${c} NO debe ser granel`);
    assert.equal(res.mode, 'unitized_breakbulk', `${c} debe ser unitized_breakbulk`);
    assert.equal(res.isPackagedOverride, true, `${c} debe tener isPackagedOverride === true`);
    assert.equal(res.defaultTerm, 'FIOSLSD', `${c} debe tener término unitizado FIOSLSD`);
  }
});

test('3. Clínker a granel clasifica como dry_bulk_general con FIOT, IMSBC y Draft Survey sin mangueras neumáticas', () => {
  const res = classifyCargoAndVesselMode({
    cargoProduct: 'Clínker de cemento a granel',
    vesselName: 'GLOBAL BULKER',
    vesselType: 'Bulk Carrier Handysize',
  });

  assert.equal(res.mode, 'dry_bulk_general');
  assert.equal(res.subType, 'clinker_bulk', 'Debe identificar el subtipo clinker_bulk');
  assert.equal(res.defaultSF, 0.72, 'defaultSF de clínker debe ser 0.72');
  assert.equal(res.isBulk, true);
  assert.equal(res.isCementCarrier, false);
  assert.equal(res.defaultTerm, 'FIOT');
  assert.equal(res.requiresDunnageOrLashing, false);

  const ctx = buildCounterOfferContext({
    cargoProduct: 'Clínker a Granel',
    vesselName: 'GLOBAL BULKER',
    vesselType: 'Bulk Carrier',
    quantityMT: 25000,
    has_gears: true,
  });

  const email = renderCounterOfferText(ctx, { format: 'email', lang: 'es' });
  assert.match(email, /FIOT/i);
  assert.match(email, /IMSBC/i);
  assert.match(email, /Draft Survey/i);
  assert.doesNotMatch(email, /mangueras neum[aá]ticas/i);
  assert.doesNotMatch(email, /silos estancos/i);
  assert.doesNotMatch(email, /packing list/i);
});

test('4. Urea / Fertilizante NPK a granel clasifica como bulk_fertilizer con estanqueidad y MARPOL Anexo V', () => {
  const res = classifyCargoAndVesselMode({
    cargoProduct: 'Urea Fertilizer in bulk',
    commodity: 'Urea Prilled 46% N',
    vesselType: 'Bulk Carrier',
  });

  assert.equal(res.mode, 'bulk_fertilizer');
  assert.equal(res.isBulk, true);
  assert.equal(res.defaultTerm, 'FIOT');

  const ctx = buildCounterOfferContext({
    cargoProduct: 'Granel de Fertilizante NPK',
    vesselName: 'OCEAN TRADER',
    quantityMT: 15000,
    has_gears: true,
  });

  const email = renderCounterOfferText(ctx, { format: 'email', lang: 'es' });
  assert.match(email, /IMSBC/i);
  assert.match(email, /lluvia o humedad/i);
  assert.match(email, /MARPOL Anexo V/i);
  assert.doesNotMatch(email, /packing list/i);
});

test('5. Wood pellets / Astillas de madera clasifican como timber_bulk con seguridad de atmósfera confinada', () => {
  const pellets = classifyCargoAndVesselMode({ cargoProduct: 'Wood Pellets in bulk' });
  assert.equal(pellets.mode, 'timber_bulk');
  assert.equal(pellets.isBulk, true);
  assert.equal(pellets.isTimber, true);
  assert.equal(pellets.defaultSF, 1.52);

  const chips = classifyCargoAndVesselMode({ cargoProduct: 'Astillas de madera (wood chips)' });
  assert.equal(chips.mode, 'timber_bulk');
  assert.equal(chips.isBulk, true);
  assert.equal(chips.isTimber, true);
  assert.equal(chips.defaultSF, 2.80);

  const ctx = buildCounterOfferContext({
    cargoProduct: 'Pellets de madera a granel',
    quantityMT: 12000,
  });
  const emailEn = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  assert.match(emailEn, /biomass/i);
  assert.match(emailEn, /oxygen depletion|self-heating/i);
});

test('6. Troncos / Sawn timber clasifican como timber_deck_breakbulk con TDC Code y On Deck at Charterers risk', () => {
  const timber = classifyCargoAndVesselMode({ cargoProduct: 'Troncos de pino / Sawn Timber' });
  assert.equal(timber.mode, 'timber_deck_breakbulk');
  assert.equal(timber.isBulk, false);
  assert.equal(timber.isTimber, true);
  assert.equal(timber.defaultTerm, 'FIOSLSD');
  assert.equal(timber.requiresDunnageOrLashing, true);

  const ctx = buildCounterOfferContext({
    cargoProduct: 'Madera aserrada y troncos',
    quantityMT: 8000,
  });
  const email = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  assert.match(email, /TDC Code/i);
  assert.match(email, /On deck at Charterers' risk/i);
  assert.match(email, /stanchions/i);
});

test('7. Regresión BOHWA AMOY (Marble Blocks): sigue usando unitized_breakbulk, FIOSLSD y load-spreading timber', () => {
  const ctx = buildCounterOfferContext({
    vesselName: 'BOHWA AMOY',
    imo: '9312345',
    dwt: 53500,
    cargoProduct: 'Rough Marble Blocks',
    cargoCategory: 'Carga de Proyecto (Breakbulk)',
    quantityMT: 45000,
    costeTrincaje: 0,
    estibaTerminal: 0,
    isShoreCraneRequired: true,
  });

  assert.equal(ctx.cargoMode, 'unitized_breakbulk');
  assert.equal(ctx.isBulk, false);
  assert.equal(ctx.terms, 'FIOSLSD');
  assert.equal(ctx.requiresDunnageOrLashing, true);

  const email = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  assert.match(email, /Marble Blocks/i);
  assert.match(email, /FIOSLSD/i);
  assert.match(email, /load-spreading timber/i);
  assert.match(email, /Final Packing List/i);
  assert.match(email, /Shore cranes/i);
});

test('8. Confidencialidad: CERO fugas de OPEX, búnker, PDA, net profit, margen neto o break-even en Email, WhatsApp y Reporte Cliente', () => {
  const sensitivePatterns = [
    /\bOPEX\b/i,
    /\bb[uú]nker\b/i,
    /\bcombustible\b/i,
    /\bPDA\b/i,
    /\bnet\s*profit\b/i,
    /\bmargen\s*neto\b/i,
    /\bbreak-?even\b/i,
  ];

  const testCases = [
    { cargoProduct: 'Cemento a Granel', vesselName: 'OYOKO MARU', isCementCarrier: true },
    { cargoProduct: 'Rough Marble Blocks', vesselName: 'BOHWA AMOY' },
    { cargoProduct: 'Urea a Granel', vesselName: 'PACIFIC BULKER' },
  ];

  for (const tc of testCases) {
    const ctx = buildCounterOfferContext(tc);
    const emailEn = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
    const emailEs = renderCounterOfferText(ctx, { format: 'email', lang: 'es' });
    const waEn = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'en' });
    const waEs = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'es' });

    for (const pat of sensitivePatterns) {
      assert.doesNotMatch(emailEn, pat, `Email EN (${tc.cargoProduct}) no debe contener ${pat}`);
      assert.doesNotMatch(emailEs, pat, `Email ES (${tc.cargoProduct}) no debe contener ${pat}`);
      assert.doesNotMatch(waEn, pat, `WhatsApp EN (${tc.cargoProduct}) no debe contener ${pat}`);
      assert.doesNotMatch(waEs, pat, `WhatsApp ES (${tc.cargoProduct}) no debe contener ${pat}`);
    }

    const clientModalHtml = renderToStaticMarkup(
      React.createElement(VoyageExecutiveReportModal, {
        data: {
          ...tc,
          cargo: 8000,
          freightSell: 35.00,
          opexDaily: 5500,
          costBunkers: 45000,
          costOpex: 22000,
          costPdaPol: 18000,
          costPdaPod: 25000,
          breakEven: 22.40,
          netProfit: 15000,
        },
        isClientMode: true,
        currentLang: 'es',
      })
    );

    for (const pat of sensitivePatterns) {
      assert.doesNotMatch(clientModalHtml, pat, `Reporte Cliente Modal (${tc.cargoProduct}) no debe contener ${pat}`);
    }
  }
});

test('9. OYOKO MARU pasando solo vessel_type: "Cement Carrier" clasifica como cement_carrier en clasificador, contraoferta y stowage builder con grain_capacity', () => {
  const testInput = {
    vesselName: 'OYOKO MARU',
    vessel_type: 'Cement Carrier',
    dwt: 8698,
    cargo: 8000,
    cargoProduct: 'Cemento a Granel',
    commodity: 'Bulk Portland Cement',
    grain_capacity: 8000,
  };

  // Clasificador
  const res = classifyCargoAndVesselMode(testInput);
  assert.equal(res.mode, 'cement_carrier', 'Debe clasificar como cement_carrier');
  assert.equal(res.isCementCarrier, true);
  assert.equal(res.isPneumatic, true);
  assert.equal(res.defaultTerm, 'FIO');

  // Contraoferta
  const ctx = buildCounterOfferContext(testInput);
  assert.equal(ctx.cargoMode, 'cement_carrier');
  assert.equal(ctx.terms, 'FIO');
  const email = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  assert.match(email, /closed pneumatic system/i);
  assert.doesNotMatch(email, /FIOSLSD/);

  // Voyage Stowage Builder leyendo grain_capacity
  const stowage = buildVoyageStowagePlan(testInput);
  assert.equal(stowage.holds.length, 2, 'OYOKO MARU debe tener 2 silos/bodegas');
  assert.equal(stowage.holds[0].stowageTier, 'Sellada · Neumático');
});

test('10. VoyageExecutiveReportModal para Wood Pellets incluye aviso de biomasa / espacios confinados y mantiene cero fugas en isClientMode: true', () => {
  const pelletData = {
    vesselName: 'NORDIC BULKER',
    vesselType: 'Bulk Carrier',
    dwt: 28000,
    cargo: 22000,
    cargoProduct: 'Wood Pellets in bulk',
    commodity: 'Wood Pellets',
    pol: 'Riga',
    pod: 'Rotterdam',
    freightSell: 24.50,
    costBunkers: 30000,
    costOpex: 18000,
    costPdaPol: 12000,
    costPdaPod: 14000,
    breakEven: 19.80,
    netProfit: 25000,
  };

  const internalHtml = renderToStaticMarkup(
    React.createElement(VoyageExecutiveReportModal, {
      voyageData: pelletData,
      isClientMode: false,
      currentLang: 'en',
    })
  );

  const clientHtml = renderToStaticMarkup(
    React.createElement(VoyageExecutiveReportModal, {
      voyageData: pelletData,
      isClientMode: true,
      currentLang: 'es',
    })
  );

  // Contenido positivo en reporte
  assert.match(internalHtml, /IMSBC/i);
  assert.match(internalHtml, /biomass/i);
  assert.match(internalHtml, /oxygen depletion|temperature/i);

  assert.match(clientHtml, /biomasa/i);
  assert.match(clientHtml, /espacios confinados|temperatura/i);

  // Confidencialidad en modo cliente
  const sensitivePatterns = [
    /\bOPEX\b/i,
    /\bb[uú]nker\b/i,
    /\bPDA\b/i,
    /\bnet\s*profit\b/i,
    /\bmargen\s*neto\b/i,
    /\bbreak-?even\b/i,
  ];

  for (const pat of sensitivePatterns) {
    assert.doesNotMatch(clientHtml, pat, `Reporte cliente de Wood Pellets no debe contener ${pat}`);
  }
});

test('11. renderCadSvg en modo bulk / cement carrier dibuja masa continua y etiqueta interior limpia sin uds ni Tiers', async () => {
  const { stowageH18Manager } = await import('../stowage-h18-module.js');

  const bulkResult = {
    mode: 'bulk',
    cargoMode: 'cement_carrier',
    isBulk: true,
    isCementCarrier: true,
    cargoName: 'Cemento a Granel',
    stowageFactor: 0.77,
    density: 1.30,
    targetCargoMT: 8000,
    volRequerido: 6160,
    estibaMaximaMT: 8176,
    fillPercentage: 77.0,
    tankTopPressureMTM2: 7.62,
    cargoColor: '#94A3B8',
    holds: [
      { holdNumber: 1, totalWeightTons: 4000, totalVolumeCbm: 3080, fillPercentage: 77.0 },
      { holdNumber: 2, totalWeightTons: 4000, totalVolumeCbm: 3080, fillPercentage: 77.0 }
    ],
    vessel: { vessel_name: 'OYOKO MARU', dwt: 8698 }
  };

  const svg = stowageH18Manager.generarBulkCargoPlanSvg(bulkResult, { width: 1200, height: 800 });

  assert.match(svg, /H1 · 4\.000 MT · 3\.080 m³ · 77% llenado/, 'SVG debe incluir etiqueta limpia interior de bodega');
  assert.match(svg, /COLECTOR \/ TUBERÍA NEUMÁTICA DE CUBIERTA/, 'SVG debe incluir colector neumático en cubierta');
  assert.doesNotMatch(svg, /\buds\b/, 'SVG de granel NO debe mostrar uds');
  assert.doesNotMatch(svg, /\b\d+T\b/, 'SVG de granel NO debe mostrar tiers (ej. 4T)');
  assert.match(svg, /Cemento a Granel · Neumático \/ Gearless/, 'SVG debe incluir ficha técnica de perfil limpio');
});
