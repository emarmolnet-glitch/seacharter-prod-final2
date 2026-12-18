import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  createLinkedBlindOffer,
  identifyAndUnlockFixture,
  updateLinkedVessel,
  createBrokerFixture,
  updateBrokerFixture,
  getBrokerFixtures,
  getChartererBrokerOffers,
} from '../src/services/dataBridgeBrokerService.mjs';

test('1. DataBridge Broker Service exports double-blind, linked vessel and charterer broker offers functions', () => {
  assert.equal(typeof createLinkedBlindOffer, 'function');
  assert.equal(typeof identifyAndUnlockFixture, 'function');
  assert.equal(typeof updateLinkedVessel, 'function');
  assert.equal(typeof getChartererBrokerOffers, 'function');
});

test('2. createLinkedBlindOffer structures payload correctly with canonical DataBridge fields', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody = null;

  globalThis.fetch = async (url, options) => {
    capturedUrl = url;
    capturedBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({ success: true, fixture: { id: 'FX-9901', ...capturedBody } })
    };
  };

  try {
    const res = await createLinkedBlindOffer({
      broker_user_id: 'test-broker-123',
      cargo_inquiry_id: 'inq-7788',
      load_port: 'VALENCIA',
      discharge_port: 'CASABLANCA',
      cargo_type: 'Fertilizantes',
      quantity_mt: 8500,
      freight_rate_usd: 28.5,
      commission_pct: 1.25,
      owner_name: 'Naviera del Mediterráneo',
      vessel_name: 'MED PRIDE',
      vessel_imo: '9123456',
      is_tbn: false,
      shipper_plan_tier: 'pro',
    });

    assert.ok(res.success);
    assert.equal(capturedBody.is_blind_offer, true);
    assert.equal(capturedBody.blind_status, 'sent_blind');
    assert.equal(capturedBody.status, 'FIRM_OFFER');

    // Canonical DataBridge fields & compatibility
    assert.equal(capturedBody.charterer_cargo_id, 'inq-7788');
    assert.equal(capturedBody.cargo_inquiry_id, 'inq-7788');
    assert.equal(capturedBody.linked_vessel_name, 'MED PRIDE');
    assert.equal(capturedBody.vessel_name, 'MED PRIDE');
    assert.equal(capturedBody.linked_vessel_imo, '9123456');
    assert.equal(capturedBody.vessel_imo, '9123456');
    assert.equal(capturedBody.linked_owner_name, 'Naviera del Mediterráneo');
    assert.equal(capturedBody.owner_name, 'Naviera del Mediterráneo');
    assert.equal(capturedBody.freight_rate, 28.5);
    assert.equal(capturedBody.freight_rate_usd, 28.5);
    assert.equal(capturedBody.is_tbn, false);
    assert.equal(capturedBody.commission_pct, 1.25);
    assert.ok(capturedBody.commission_estimated_usd > 0);
    assert.equal(capturedBody.counterparty_name, 'CARGADOR PRO (Confidencial)');
    assert.ok(capturedBody.offer_expires_at);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('3. identifyAndUnlockFixture sends action: identify_unlock with NDA confirmation', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;

  globalThis.fetch = async (url, options) => {
    capturedBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        success: true,
        fixture: {
          id: capturedBody.id,
          blind_status: 'broker_identified_unlocked',
          status: 'ON_SUBS',
          counterparty_name: 'Marítima Levante S.A.',
          counterparty_email: 'operaciones@maritimalevante.com',
          nda_unlocked_at: '2026-12-18T13:00:00.000Z'
        },
        mutual_contacts: {
          charterer: {
            company_name: 'Marítima Levante S.A.',
            contact_email: 'operaciones@maritimalevante.com',
            contact_phone: '+34 961 234 567'
          }
        }
      })
    };
  };

  try {
    const res = await identifyAndUnlockFixture('FX-9901', {
      broker_user_id: 'test-broker-123',
    });

    assert.ok(res.success);
    assert.equal(capturedBody.id, 'FX-9901');
    assert.equal(capturedBody.action, 'identify_unlock');
    assert.equal(capturedBody.blind_status, 'broker_identified_unlocked');
    assert.equal(capturedBody.status, 'ON_SUBS');
    assert.equal(capturedBody.nda_confirmed, true);
    assert.ok(res.mutual_contacts?.charterer?.contact_phone);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('4. updateLinkedVessel sends action: update_linked_vessel and canonical fields', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;

  globalThis.fetch = async (url, options) => {
    capturedBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({ success: true, fixture: { id: capturedBody.id, ...capturedBody } })
    };
  };

  try {
    const res = await updateLinkedVessel('FX-9901', {
      broker_user_id: 'test-broker-123',
      owner_name: 'Naviera del Norte',
      linked_owner_name: 'Naviera del Norte',
      linked_owner_id: 42,
      is_tbn: true,
      freight_rate_usd: 29.0,
      commission_pct: 1.5,
    });

    assert.ok(res.success);
    assert.equal(capturedBody.id, 'FX-9901');
    assert.equal(capturedBody.action, 'update_linked_vessel');
    assert.equal(capturedBody.is_tbn, true);
    assert.equal(capturedBody.vessel_name, 'TBN');
    assert.equal(capturedBody.linked_vessel_name, 'TBN');
    assert.equal(capturedBody.vessel_imo, null);
    assert.equal(capturedBody.linked_vessel_imo, null);
    assert.equal(capturedBody.linked_owner_name, 'Naviera del Norte');
    assert.equal(capturedBody.linked_owner_id, 42);
    assert.equal(capturedBody.freight_rate_usd, 29.0);
    assert.equal(capturedBody.freight_rate, 29.0);
    assert.equal(capturedBody.commission_pct, 1.5);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('5. getChartererBrokerOffers queries DataBridge with viewer=charterer', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';

  globalThis.fetch = async (url) => {
    capturedUrl = url;
    return {
      ok: true,
      json: async () => ({
        success: true,
        fixtures: [
          {
            id: 'FX-101',
            charterer_cargo_id: 'inq-505',
            blind_status: 'sent_blind',
            freight_rate: 27.5
          }
        ]
      })
    };
  };

  try {
    const res = await getChartererBrokerOffers('inq-505');
    assert.ok(res.success);
    assert.match(capturedUrl, /chartererCargoId=inq-505/);
    assert.match(capturedUrl, /viewer=charterer/);
    assert.equal(res.fixtures.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('6. BrokerDeskWorkspace.jsx includes Left Column quick filter tabs, has_h18 detection, PRO priority and clean badges', async () => {
  const src = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Filter tabs
  assert.match(src, /Cargadores Directos/, 'Debe incluir pestaña Cargadores Directos');
  assert.match(src, /Mis Órdenes/, 'Debe incluir pestaña Mis Órdenes');
  assert.match(src, /setCargoQuickFilter/, 'Debe gestionar estado de filtro rápido de cargas');

  // Badges
  assert.match(src, /CARGADOR PRO · PRIORITARIA/, 'Debe mostrar chapa CARGADOR PRO · PRIORITARIA');
  assert.match(src, /CARGADOR DIRECTO · KYC OK/, 'Debe mostrar chapa CARGADOR DIRECTO · KYC OK');
  assert.match(src, /ORDEN PRIVADA/, 'Debe mostrar chapa ORDEN PRIVADA');

  // Mini-indicadores: Estiba H18 y has_h18
  assert.match(src, /cargo\.has_h18\s*\|\|\s*cargo\.hasH18/, 'Debe soportar has_h18 y hasH18 de DataBridge');
  assert.match(src, /Estiba H18/, 'Debe incluir mini-indicador Estiba H18');
  assert.match(src, /Fotos/, 'Debe incluir mini-indicador Fotos');

  // Strict zero-pricing leak rule
  assert.doesNotMatch(src, /60\s*€|350\s*€/, 'Queda prohibido mostrar tarifas en euros (60€ / 350€)');
});

test('7. BrokerDeskWorkspace.jsx includes Matching Banner double-blind notice and linked blind offer modal', async () => {
  const src = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Double-blind banner notice
  assert.match(
    src,
    /DOBLE CIEGO ACTIVO — Identidad del cargador confidencial hasta aceptación y confirmación mutua/,
    'Debe mostrar aviso de doble ciego en Carga Activa'
  );

  // Quick access to dossier
  assert.match(src, /handleOpenDossierModal/, 'Debe permitir abrir expediente técnico Fotos / Estiba H18');

  // Linked blind offer modal
  assert.match(src, /linkedBlindModalOpen/, 'Debe gestionar apertura del modal de oferta ciega vinculada');
  assert.match(src, /Enviar Oferta Ciega al Cargador/, 'Debe incluir botón principal Enviar Oferta Ciega al Cargador');
  assert.match(src, /TBN \(A Designar\)/, 'Debe incluir interruptor TBN');
  assert.match(src, /Comisión Bruta Estimada:/, 'Debe calcular automáticamente la comisión en USD');
});

test('8. BrokerDeskWorkspace.jsx renders Pipeline Fixtures with canonical linked fields, persistent unlocked state and connected KPIs', async () => {
  const src = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // sent_blind state
  assert.match(src, /OFERTA ENVIADA \(Pendiente de Cargador\)/, 'Debe mostrar cabecera ámbar de oferta enviada');

  // accepted_by_charterer state
  assert.match(src, /OFERTA ACEPTADA POR CARGADOR · Acción Requerida/, 'Debe mostrar cabecera verde de acción requerida');
  assert.match(src, /Identificarme y Desbloquear/, 'Debe incluir botón Identificarme y Desbloquear');
  assert.match(src, /Revisar Oferta \/ Buque/, 'Debe incluir botón Revisar Oferta / Buque');

  // broker_identified_unlocked state & persistent unlocked check
  assert.match(src, /DOBLE CIEGO DESBLOQUEADO · EN SUBS/, 'Debe mostrar cabecera En Subs desbloqueado');
  assert.match(src, /Confirmar Fixture/, 'Debe incluir botón Confirmar Fixture');
  assert.match(src, /f\.nda_unlocked_at/, 'isUnlocked debe verificar f.nda_unlocked_at para no volver a tapar');
  assert.match(src, /res\?\.mutual_contacts\?\.charterer/, 'handleIdentifyAndUnlock debe extraer contacto mutuo de DataBridge');

  // Canonical linked shipowner and vessel display
  assert.match(src, /linkedOwnerDisplay\s*=\s*f\.linked_owner_name\s*\|\|\s*f\.owner_name/, 'Debe leer linked_owner_name con fallback');
  assert.match(src, /linkedVesselDisplay\s*=\s*f\.is_tbn\s*\?\s*['"]TBN['"]\s*:\s*\(f\.linked_vessel_name\s*\|\|\s*f\.vessel_name/, 'Debe leer linked_vessel_name con fallback');
  assert.match(src, /M\/V \{linkedVesselDisplay\}/, 'Debe mostrar M/V {linkedVesselDisplay} en la tarjeta del pipeline');
  assert.match(src, /linkedImoDisplay\s*=\s*\(f\.linked_vessel_imo\s*\|\|\s*f\.vessel_imo\)/, 'Debe leer linked_vessel_imo con fallback');
  assert.match(src, /Armador:/, 'Debe mostrar Armador vinculado');
  assert.match(src, /Buque:/, 'Debe mostrar Buque vinculado');

  // Review modal preloads canonical fields
  assert.match(src, /fixture\.linked_owner_name/, 'handleOpenReviewVesselModal debe leer linked_owner_name');
  assert.match(src, /fixture\.linked_vessel_name/, 'handleOpenReviewVesselModal debe leer linked_vessel_name');
  assert.match(src, /fixture\.linked_vessel_imo/, 'handleOpenReviewVesselModal debe leer linked_vessel_imo');

  // Connected KPIs
  assert.match(src, /liveKpis\.activeCount/, 'KPI Operaciones Activas conectado a liveKpis');
  assert.match(src, /liveKpis\.expiringSoonCount/, 'KPI Por Caducar conectado a liveKpis');
  assert.match(src, /liveKpis\.pipelineCommUsd/, 'KPI Comisión en Pipeline conectado a liveKpis');
  assert.match(src, /liveKpis\.fixedCommUsd/, 'KPI Comisión Cerrada conectado a liveKpis');
});

test('9. charterer-portal.ts queries DataBridge broker-fixtures, protects blind offers and handles charterer_accept', async () => {
  const src = await readFile(new URL('../netlify/functions/charterer-portal.ts', import.meta.url), 'utf8');

  // Query DataBridge broker-fixtures with viewer=charterer
  assert.match(src, /api\/broker-fixtures\?chartererCargoId=/, 'Debe consultar broker-fixtures en DataBridge por chartererCargoId');
  assert.match(src, /viewer=charterer/, 'Debe solicitar vista viewer=charterer a DataBridge');

  // Broker verified display
  assert.match(src, /Bróker Verificado/, 'Debe asignar nombre Bróker Verificado para ofertas de brókers');
  assert.match(
    src,
    /Buque en Proceso de Nominación \(Doble Ciego\)/,
    'Debe ocultar el buque real del armador ante el cargador'
  );

  // Unlocked broker contact snapshot and agreed vessel nomination
  assert.match(src, /inq\.status\s*=\s*['"]CONTACT_UNLOCKED['"]/, 'Debe marcar CONTACT_UNLOCKED al desbloquearse');
  assert.match(src, /fix\.broker_contact\?\.broker_name/, 'Debe tomar el nombre del bróker para inq.ownerName');
  assert.match(src, /inq\.ownerContactSnapshot\s*=\s*brokerSnapshot/, 'Debe rellenar ownerContactSnapshot con datos del bróker');
  assert.match(src, /fix\.is_tbn\s*\?\s*['"]M\/V TBN \(Pendiente de nominación final por el bróker\)['"]\s*:\s*\(fix\.linked_vessel_name/, 'Debe mostrar el buque acordado tras desbloqueo con M/V TBN descriptivo');
  assert.match(src, /charterer_company_name:\s*(?:fallbackChartComp|chartererCompanyName)/, 'Debe enviar charterer_company_name real a DataBridge');
  assert.match(src, /charterer_contact_name:\s*(?:fallbackChartContact|chartererContactName)/, 'Debe enviar charterer_contact_name real a DataBridge');
  assert.match(src, /charterer_email:\s*(?:fallbackChartEmail|chartererEmail)/, 'Debe enviar charterer_email real a DataBridge');
  assert.match(src, /charterer_phone:\s*(?:fallbackChartPhone|chartererPhone)/, 'Debe enviar charterer_phone real a DataBridge');

  // charterer_accept action handling
  assert.match(src, /charterer_accept/, 'Debe soportar action charterer_accept');
  assert.match(
    src,
    /Oferta aceptada · Esperando confirmación e identificación del bróker/,
    'Debe devolver el mensaje específico de espera de identificación del bróker'
  );
  assert.match(src, /accepted_by_charterer/, 'Debe actualizar blind_status a accepted_by_charterer');
});

test('10. charterer-portal.ts allows accept_quote / charterer_accept when isBrokerOffer is true even if existing.status is PENDING', async () => {
  const src = await readFile(new URL('../netlify/functions/charterer-portal.ts', import.meta.url), 'utf8');

  // isBrokerOffer evaluation positioned before the status check
  const acceptBlockIdx = src.indexOf("if (action === 'accept_quote' || action === 'charterer_accept')");
  assert.ok(acceptBlockIdx !== -1, 'Debe existir el bloque 4A accept_quote / charterer_accept');

  const slice = src.slice(acceptBlockIdx, acceptBlockIdx + 5000);
  const isBrokerOfferIdx = slice.indexOf('const isBrokerOffer = Boolean(');
  const statusCheckIdx = slice.indexOf('existing.status !== \'QUOTED\'');

  assert.ok(isBrokerOfferIdx !== -1, 'Debe evaluar isBrokerOffer en el bloque 4A');
  assert.ok(statusCheckIdx !== -1, 'Debe contener la validación de estado');
  assert.ok(
    isBrokerOfferIdx < statusCheckIdx,
    'isBrokerOffer debe evaluarse antes de validar el estado del requerimiento'
  );

  // Status check allows PENDING for broker offers
  assert.match(
    slice,
    /!\(isBrokerOffer\s*&&\s*existing\.status\s*===\s*['"]PENDING['"]\)/,
    'Debe permitir aceptar la cotización cuando isBrokerOffer sea true y el estado sea PENDING'
  );

  // snapshot.isBrokerOffer persistence
  assert.match(
    slice,
    /snapshot\.isBrokerOffer\s*=\s*true/,
    'Debe persistir snapshot.isBrokerOffer = true al aceptar'
  );
});

test('11. ShipperPortalWorkspace.jsx renders broker-specific unlocked contact card and removes fake placeholders on broker offers', async () => {
  const src = await readFile(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');

  // Broker-specific unlocked labels
  assert.match(src, /Contacto Directo del Bróker/, 'Debe mostrar Contacto Directo del Bróker');
  assert.match(src, /CONFIRMADO POR BRÓKER/, 'Debe mostrar CONFIRMADO POR BRÓKER');
  assert.match(src, /BRÓKER \/ MESA VERIFICADA/, 'Debe mostrar BRÓKER / MESA VERIFICADA');
  assert.match(src, /Contactar Bróker \/ Enviar Detalles de Carga/, 'Debe mostrar botón Contactar Bróker / Enviar Detalles de Carga');

  // Verification that fake Morales / 942 11 00 99 placeholders are NOT injected for broker offers
  assert.match(src, /inq\.isBrokerOffer\s*\?\s*\(inq\.ownerContactSnapshot\?\.contactName\s*\|\|\s*tPortal\(['"]Mesa de Operaciones Verificada['"]/, 'Debe usar Mesa de Operaciones Verificada como fallback cuando isBrokerOffer es true');
  assert.match(src, /inq\.isBrokerOffer\s*\?\s*tPortal\(['"]Pendiente de confirmar por email['"]/, 'Debe usar Pendiente de confirmar por email para ofertas de bróker sin teléfono');
  assert.doesNotMatch(src, /\+34\s*942\s*11\s*00\s*99/, 'No debe existir el teléfono ficticio +34 942 11 00 99');

  // Vessel / reference must never fall back to dwtRangeLabel for broker offers
  assert.match(src, /inq\.isBrokerOffer\s*\?\s*\(inq\.ownerContactSnapshot\?\.vesselName\s*\|\|\s*inq\.vesselSummary\?\.vesselName/, 'Debe priorizar vesselName acordado sin caer en dwtRangeLabel para ofertas de bróker');
});

test('12. BrokerDeskWorkspace.jsx includes Fixture Recap modal, identify_unlock broker profile propagation and clean counterparty display', async () => {
  const src = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Broker session propagation in handleIdentifyAndUnlock
  assert.match(src, /broker_name:\s*activeBrokerName/, 'Debe enviar broker_name al identificar y desbloquear');
  assert.match(src, /broker_contact_name:\s*activeBrokerContactName/, 'Debe enviar broker_contact_name');
  assert.match(src, /broker_email:\s*activeBrokerEmail/, 'Debe enviar broker_email');
  assert.match(src, /broker_phone:\s*activeBrokerPhone/, 'Debe enviar broker_phone');
  assert.match(src, /Mesa Bróker SeaCharter/, 'Debe incluir fallback Mesa Bróker SeaCharter');

  // Clean counterparty display without Confidencial leak
  assert.match(src, /charterer_company_name\s*&&\s*!f\.charterer_company_name\.includes\(['"]Confidencial['"]\)/, 'Debe filtrar Confidencial para mostrar la razón social real');

  // Fixture Recap button and modal
  assert.match(src, /Fixture Recap/, 'Debe incluir botón Fixture Recap');
  assert.match(src, /handleOpenFixtureRecapModal/, 'Debe llamar a handleOpenFixtureRecapModal');
  assert.match(src, /Borrador Fixture Recap \(On Subs\)/, 'Debe renderizar título del modal Fixture Recap (On Subs)');
  assert.match(src, /Copiar Recap/, 'Debe incluir botón Copiar Recap');
  assert.match(src, /Enviar Recap por Email/, 'Debe incluir botón Enviar Recap por Email');
  assert.match(src, /Subject to Recap \/ Stem \/ Owners' & Charterers' Approval 24h/, 'Debe incluir cláusula canónica de subjects');
});
