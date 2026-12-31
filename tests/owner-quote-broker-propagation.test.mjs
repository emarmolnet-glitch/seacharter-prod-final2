import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('1. OwnerPortalWorkspace: Botón "Ver Resultado y Ofertar" tiene alto contraste con fondo sólido esmeralda y texto blanco', () => {
  const workspaceSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');

  // Must have solid background and white text
  assert.ok(
    workspaceSource.includes("Ver Resultado y Ofertar"),
    'Debe existir el botón "Ver Resultado y Ofertar"'
  );
  assert.ok(
    workspaceSource.includes("data-solid-action=\"true\""),
    'El botón "Ver Resultado y Ofertar" debe incluir data-solid-action="true"'
  );
  assert.ok(
    workspaceSource.includes("style={{ backgroundColor: '#059669', color: '#ffffff', borderColor: '#047857' }}"),
    'El botón "Ver Resultado y Ofertar" debe tener alto contraste con fondo esmeralda sólido #059669'
  );
  assert.ok(
    !workspaceSource.includes('bg-white !text-white'),
    'No debe existir combinación de fondo blanco con texto blanco en el botón de estimación'
  );
});

test('2. owner-inquiries.ts: Sincroniza QUOTED_TO_BROKER con broker_fixtures y DataBridge respetando cargo_inquiries_status_check', () => {
  const funcSource = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');

  // Synchronized write in quote_to_broker / QUOTED_TO_BROKER (respetando CHECK constraint)
  assert.match(
    funcSource,
    /UPDATE cargo_inquiries[\s\S]*?SET[\s\S]*?status\s*=\s*'QUOTED'/,
    'owner-inquiries.ts debe actualizar cargo_inquiries con status = QUOTED para respetar cargo_inquiries_status_check'
  );
  assert.match(
    funcSource,
    /decision:\s*'QUOTED_TO_BROKER'/,
    'owner-inquiries.ts debe registrar ownerDecision.decision = QUOTED_TO_BROKER en vetting_snapshot_json'
  );
  assert.match(
    funcSource,
    /UPDATE broker_fixtures[\s\S]*?SET[\s\S]*?owner_quoted_rate_usd\s*=\s*\$1/,
    'owner-inquiries.ts debe actualizar broker_fixtures con owner_quoted_rate_usd'
  );
  assert.match(
    funcSource,
    /status\s*=\s*'QUOTED_TO_BROKER'/,
    'owner-inquiries.ts debe fijar status = QUOTED_TO_BROKER en broker_fixtures'
  );
});

test('3. broker-fixtures.ts: Resuelve y enriquece ownerQuote con tarifa y buque desde cargo_inquiries para fixtures existentes', () => {
  const bfSource = readFileSync(new URL('../netlify/functions/broker-fixtures.ts', import.meta.url), 'utf8');

  // Check reconciliation query and ownerQuote enrichment
  assert.match(
    bfSource,
    /SELECT[\s\S]*?FROM cargo_inquiries ci[\s\S]*?WHERE[\s\S]*?broker_fixture_id::text\s*=\s*\$1/,
    'broker-fixtures.ts debe consultar cargo_inquiries por broker_fixture_id'
  );
  assert.match(
    bfSource,
    /ownerQuote:\s*\{[\s\S]*?status:\s*'QUOTED_TO_BROKER'/,
    'broker-fixtures.ts debe enriquecer el fixture con el bloque ownerQuote conteniendo status QUOTED_TO_BROKER'
  );
  assert.match(
    bfSource,
    /blind_status:\s*'owner_quoted'/,
    'broker-fixtures.ts debe asegurar blind_status: owner_quoted cuando el armador cotizó'
  );
});

test('4. BrokerDeskWorkspace: Gestionar Fixture sustituye aviso amarillo por tarjeta "OFERTA RECIBIDA DEL ARMADOR" con tarifa y buque', () => {
  const deskSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // High-visibility card for owner quote
  assert.ok(
    deskSource.includes('OFERTA RECIBIDA DEL ARMADOR'),
    'BrokerDeskWorkspace debe renderizar la tarjeta destacada "OFERTA RECIBIDA DEL ARMADOR"'
  );
  assert.ok(
    deskSource.includes('ownerQuotedRate'),
    'BrokerDeskWorkspace debe exponer ownerQuotedRate'
  );
  assert.ok(
    deskSource.includes('ownerQuotedVessel'),
    'BrokerDeskWorkspace debe exponer ownerQuotedVessel'
  );
  assert.ok(
    deskSource.includes('Aplicar Tarifa'),
    'BrokerDeskWorkspace debe proveer botón para aplicar la tarifa cotizada por el armador'
  );
  assert.ok(
    deskSource.includes('Enviar Oferta Ciega al Cargador'),
    'BrokerDeskWorkspace debe proveer botón para Enviar Oferta Ciega al Cargador'
  );
});
