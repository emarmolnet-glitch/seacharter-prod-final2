import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shipperWorkspaceSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const brokerWorkspaceSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
const ownerWorkspaceSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const chartererPortalFunc = readFileSync(new URL('../netlify/functions/charterer-portal.ts', import.meta.url), 'utf8');
const ownerInquiriesFunc = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');
const dataBridgeBrokerService = readFileSync(new URL('../src/services/dataBridgeBrokerService.mjs', import.meta.url), 'utf8');

test('1. ShipperPortalWorkspace modal includes targetChannel selector with DIRECT_OWNERS, BROKERS_ONLY and BOTH', () => {
  assert.match(shipperWorkspaceSource, /targetChannel:\s*['"]BOTH['"]/);
  assert.match(shipperWorkspaceSource, /value=['"]BOTH['"]/);
  assert.match(shipperWorkspaceSource, /value=['"]DIRECT_OWNERS['"]/);
  assert.match(shipperWorkspaceSource, /value=['"]BROKERS_ONLY['"]/);
  assert.match(shipperWorkspaceSource, /Mercado Completo: Armadores y Brókers/);
  assert.match(shipperWorkspaceSource, /Solo Armadores Directos/);
  assert.match(shipperWorkspaceSource, /Solo Brókers Verificados/);
  assert.match(shipperWorkspaceSource, /target_channel:\s*newCargoForm\.targetChannel/);
});

test('2. charterer-portal.ts persists target_channel in table and vettingSnapshot and returns it', () => {
  assert.match(chartererPortalFunc, /rawTargetChannel/);
  assert.match(chartererPortalFunc, /targetChannel/);
  assert.match(chartererPortalFunc, /DIRECT_OWNERS/);
  assert.match(chartererPortalFunc, /BROKERS_ONLY/);
  assert.match(chartererPortalFunc, /target_channel:\s*targetChannel/);
  assert.match(chartererPortalFunc, /targetChannel:\s*snapshot\.targetChannel/);
  assert.match(chartererPortalFunc, /target_channel\s*\)\s*VALUES/);
});

test('3. Una carga BROKERS_ONLY no se muestra directa al Armador (filtrada en backend y frontend)', () => {
  // En backend owner-inquiries.ts:
  assert.match(ownerInquiriesFunc, /targetChannel\s*===\s*['"]BROKERS_ONLY['"]\s*&&\s*!isBrokerRfq/);

  // En frontend OwnerPortalWorkspace.jsx:
  assert.match(ownerWorkspaceSource, /targetCh\s*===\s*['"]BROKERS_ONLY['"]\s*&&\s*!isBrokerRfq/);
});

test('4. BrokerDeskWorkspace crea fixture inicial en awaiting_owner_quote sin enviar al cargador prematuramente', () => {
  assert.match(brokerWorkspaceSource, /blind_status:\s*['"]awaiting_owner_quote['"]/);
  assert.match(brokerWorkspaceSource, /owner_confirmation_status:\s*['"]PENDING_OWNER_QUOTE['"]/);
  assert.match(brokerWorkspaceSource, /sourceType:\s*['"]BROKER_RFQ['"]/);
  assert.match(brokerWorkspaceSource, /link_broker_rfq/);
  assert.match(brokerWorkspaceSource, /brokerFixtureId:\s*createdFixture\.id/);
});

test('5. BrokerDeskWorkspace declara hasOwnerQuoted en .map, muestra badge compacto en tabla y controles en Drawer', () => {
  // Declaración en .map sin crash
  assert.match(brokerWorkspaceSource, /const\s+hasOwnerQuoted\s*=\s*f\.blind_status\s*===\s*['"]owner_quoted['"]/);
  // Badge compacto en tabla
  assert.match(brokerWorkspaceSource, /🟢 Armador Cotizó · \$\{f\.owner_quoted_rate_usd/);
  assert.match(brokerWorkspaceSource, /⏳ Esperando Cotización Armador/);
  // Drawer soporta tanto awaiting_owner_quote como owner_quoted y lee columnas Neon
  assert.match(brokerWorkspaceSource, /\['awaiting_owner_quote',\s*'owner_quoted'\]\.includes\(f\.blind_status\)/);
  assert.match(brokerWorkspaceSource, /Enviar Oferta Ciega al Cargador/);
  assert.match(brokerWorkspaceSource, /ownerQuotedRate/);
  assert.match(brokerWorkspaceSource, /ownerQuotedVessel/);
});

test('6. isFixtureOwnerConfirmed(f) acepta confirmación y cotizaciones previas del armador', () => {
  assert.match(brokerWorkspaceSource, /f\.owner_confirmation_at\s*\|\|\s*f\.owner_confirmed_at\s*\|\|\s*f\.owner_quoted_at/);
  assert.match(brokerWorkspaceSource, /f\.blind_status\s*===\s*['"]owner_quoted['"]/);
  assert.match(brokerWorkspaceSource, /Boolean\(f\.owner_quoted_rate_usd\s*\|\|\s*f\.owner_quoted_freight\)/);
});

test('7. OwnerPortalWorkspace detecta BROKER_RFQ, muestra badge y oculta la identidad real del cargador', () => {
  assert.match(ownerWorkspaceSource, /isBrokerRfq/);
  assert.match(ownerWorkspaceSource, /Solicitud de Bróker · Doble Ciego/);
  assert.match(ownerWorkspaceSource, /Cargador Verificado · Doble Ciego/);
});

test('8. OwnerPortalWorkspace envía columnas exactas de Neon y blind_status: owner_quoted', () => {
  assert.match(ownerWorkspaceSource, /owner_quoted_rate_usd:\s*numericRate/);
  assert.match(ownerWorkspaceSource, /owner_quote_notes:\s*quoteNotes/);
  assert.match(ownerWorkspaceSource, /owner_quoted_at:\s*nowIso/);
  assert.match(ownerWorkspaceSource, /owner_confirmed_at:\s*nowIso/);
  assert.match(ownerWorkspaceSource, /linked_vessel_name:\s*nominatedVesselName/);
  assert.match(ownerWorkspaceSource, /linked_vessel_imo:\s*nominatedVesselImo/);
  assert.match(ownerWorkspaceSource, /blind_status:\s*['"]owner_quoted['"]/);
  assert.match(ownerWorkspaceSource, /📤 Enviar Cotización al Bróker/);
  assert.match(ownerWorkspaceSource, /QUOTED_TO_BROKER/);
});

test('9. dataBridgeBrokerService propaga columnas Neon y alias de cotización del armador', () => {
  assert.match(dataBridgeBrokerService, /payload\.owner_quoted_rate_usd\s*=\s*Number\(updateData\.owner_quoted_rate_usd\)/);
  assert.match(dataBridgeBrokerService, /payload\.owner_quote_notes\s*=\s*updateData\.owner_quote_notes/);
  assert.match(dataBridgeBrokerService, /payload\.owner_quoted_at\s*=\s*updateData\.owner_quoted_at/);
  assert.match(dataBridgeBrokerService, /payload\.owner_confirmed_at\s*=\s*updateData\.owner_confirmed_at/);
  assert.match(dataBridgeBrokerService, /payload\.linked_vessel_name\s*=\s*updateData\.linked_vessel_name/);
  assert.match(dataBridgeBrokerService, /payload\.linked_vessel_imo\s*=\s*updateData\.linked_vessel_imo/);
  assert.match(dataBridgeBrokerService, /payload\.broker_display_name\s*=\s*fixtureData\.broker_display_name/);
});

test('10. owner-inquiries.ts clona datos e inserta nueva fila independiente en link_broker_rfq y actualiza broker_fixtures', () => {
  assert.match(ownerInquiriesFunc, /INSERT INTO cargo_inquiries/);
  assert.match(ownerInquiriesFunc, /'BROKER_RFQ'/);
  assert.match(ownerInquiriesFunc, /broker_fixture_id/);
  assert.match(ownerInquiriesFunc, /UPDATE broker_fixtures/);
  assert.match(ownerInquiriesFunc, /brokerFixtureUpdated/);
});

test('11. charterer-portal.ts excluye BROKER_RFQ y QUOTED_TO_BROKER de la lista del Cargador', () => {
  assert.match(chartererPortalFunc, /ci\.source_type\s*<>\s*'BROKER_RFQ'/);
  assert.match(chartererPortalFunc, /ci\.status\s*<>\s*'QUOTED_TO_BROKER'/);
});

test('12. owner-inquiries.ts usa broker_fixture_id::text para bigint, status: QUOTED con constraint y actualiza vessel_name/imo', () => {
  assert.match(ownerInquiriesFunc, /broker_fixture_id::text\s*=\s*\$1/);
  assert.match(ownerInquiriesFunc, /status\s*=\s*'QUOTED'/);
  assert.match(ownerInquiriesFunc, /vessel_name\s*=\s*COALESCE\(\$3,\s*vessel_name\)/);
  assert.match(ownerInquiriesFunc, /vessel_imo\s*=\s*COALESCE\(\$4,\s*vessel_imo\)/);
  assert.match(ownerInquiriesFunc, /WHERE\s+id::text\s*=\s*\$5::text\s+OR\s+owner_inquiry_id::text\s*=\s*\$6::text/);
});

test('13. OwnerPortalWorkspace propaga buque y tarifa en decision, y BrokerDesk no duplica RFQ si owner_inquiry_id existe', () => {
  assert.match(ownerWorkspaceSource, /vessel_name:\s*quoteData\.vesselName/);
  assert.match(ownerWorkspaceSource, /linked_vessel_name:\s*quoteData\.vesselName/);
  assert.match(ownerWorkspaceSource, /linked_vessel_imo:\s*chosenImo/);
  assert.match(ownerWorkspaceSource, /owner_quoted_rate_usd:\s*quoteData\.owner_quoted_rate_usd/);
  assert.match(brokerWorkspaceSource, /broker_display_name:\s*brokerName/);
  assert.match(brokerWorkspaceSource, /!createdFixture\?\.owner_inquiry_id/);
});

test('14. Cargas BROKERS_ONLY y BOTH quedan disponibles para Mesa Bróker y DIRECT_OWNERS queda estrictamente excluida', () => {
  // 1. Detección de viewer broker
  assert.match(ownerInquiriesFunc, /isBrokerViewer/);
  assert.match(ownerInquiriesFunc, /get\(['"]viewer['"]\)\s*===\s*['"]broker['"]/);

  // 2. Query de base de datos para el bróker incluye DIRECT_SHIPPER, PENDING y BROKERS_ONLY / BOTH
  assert.match(ownerInquiriesFunc, /COALESCE\(ci\.source_type,\s*['"]DIRECT_SHIPPER['"]\)\s*=\s*['"]DIRECT_SHIPPER['"]/);
  assert.match(ownerInquiriesFunc, /COALESCE\(ci\.target_channel,\s*['"]BOTH['"]\)\s*IN\s*\(\s*['"]BROKERS_ONLY['"],\s*['"]BOTH['"]\s*\)/);
  assert.match(ownerInquiriesFunc, /ci\.status\s*=\s*['"]PENDING['"]/);

  // 3. Aislamiento estricto: DIRECT_OWNERS se excluye en Mesa Bróker
  assert.match(ownerInquiriesFunc, /if\s*\(isBrokerViewer\)\s*\{[\s\S]*?targetChannel\s*===\s*['"]DIRECT_OWNERS['"][\s\S]*?return\s+null/);

  // 4. Aislamiento intacto: BROKERS_ONLY se excluye en Portal Armador
  assert.match(ownerInquiriesFunc, /targetChannel\s*===\s*['"]BROKERS_ONLY['"]\s*&&\s*!isBrokerRfq/);

  // 5. Mesa Bróker loader invoca con viewer=broker y x-role: BROKER
  assert.match(brokerWorkspaceSource, /\/api\/v1\/owner\/inquiries\?viewer=broker/);
  assert.match(brokerWorkspaceSource, /['"]x-role['"]:\s*['"]BROKER['"]/);

  // 6. charterer-portal sincroniza a open_cargoes para BROKERS_ONLY y BOTH pero nunca para DIRECT_OWNERS
  assert.match(chartererPortalFunc, /targetChannel\s*===\s*['"]BROKERS_ONLY['"]\s*\|\|\s*targetChannel\s*===\s*['"]BOTH['"]/);
  assert.match(chartererPortalFunc, /INSERT INTO open_cargoes/);
});

test('15. ShipperPortalWorkspace muestra etiquetas coherentes por canal para cargas pendientes', () => {
  assert.match(shipperWorkspaceSource, /targetCh\s*===\s*['"]BROKERS_ONLY['"]/);
  assert.match(shipperWorkspaceSource, /Activa en la mesa de brókers verificados/);
  assert.match(shipperWorkspaceSource, /Activa en bolsa de armadores y mesa de brókers/);
  assert.match(shipperWorkspaceSource, /Activa en la bolsa de armadores/);
});

test('16. Trazabilidad crítica de charterer_cargo_id y exportación en dataBridgeBrokerService', () => {
  // 1. owner-inquiries retorna charterer_cargo_id mapeado exactamente a row.id (UUID de cargo_inquiries)
  assert.match(ownerInquiriesFunc, /charterer_cargo_id:\s*row\.id/);
  assert.match(ownerInquiriesFunc, /chartererCargoId:\s*row\.id/);

  // 2. dataBridgeBrokerService exporta fetchBrokerMarketCargoes con canal y x-role
  assert.match(dataBridgeBrokerService, /export\s+async\s+function\s+fetchBrokerMarketCargoes/);
  assert.match(dataBridgeBrokerService, /\/api\/v1\/owner\/inquiries\?viewer=broker&channel=broker/);

  // 3. BrokerDeskWorkspace vincula cargo_inquiry_id desde c?.id al crear la oferta ciega
  assert.match(brokerWorkspaceSource, /cargo_inquiry_id:\s*c\?\.id/);
});


