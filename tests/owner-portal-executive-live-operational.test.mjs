import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [ownerPortalSource, executiveDashboardSource, trackingLiveSource, ownerVoyageActiveSource] = await Promise.all([
  readFile(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/DashboardExecutive.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../tracking-live.js', import.meta.url), 'utf8'),
  readFile(new URL('../netlify/functions/owner-voyage-active.ts', import.meta.url), 'utf8'),
]);

test('1. OwnerPortalWorkspace renders "Ver Operativa" button only for vessels EN_OPERATIVA', () => {
  // Check that "Ver Operativa" button is conditionally rendered only when statusCategory === 'EN_OPERATIVA'
  assert.match(ownerPortalSource, /v\.statusCategory === 'EN_OPERATIVA'/);
  assert.match(ownerPortalSource, /Ver Operativa/);
  assert.match(ownerPortalSource, /bg-amber-600/);

  // Check that handleOpenOperativa is defined and packages full vessel identity
  assert.match(ownerPortalSource, /const handleOpenOperativa = \(vessel\) => \{/);
  assert.match(ownerPortalSource, /imo:\s*vessel\.imoNumber \|\| vessel\.imo/);
  assert.match(ownerPortalSource, /mmsi:\s*vessel\.mmsi/);
  assert.match(ownerPortalSource, /name:\s*vessel\.vesselName \|\| vessel\.name/);
  assert.match(ownerPortalSource, /vesselType:\s*vessel\.vesselType/);
  assert.match(ownerPortalSource, /dwt:\s*vessel\.dwt/);
  assert.match(ownerPortalSource, /latitude:\s*vessel\.latitude/);
  assert.match(ownerPortalSource, /longitude:\s*vessel\.longitude/);
  assert.match(ownerPortalSource, /openTrackingVesselOperativa\(vesselIdentity\)/);
});

test('2. tracking-live.js provides openTrackingVesselOperativa and loads Neon voyage by IMO', () => {
  assert.match(trackingLiveSource, /async function openTrackingVesselOperativa\(vesselIdentity\)/);
  assert.match(trackingLiveSource, /window\.openTrackingVesselOperativa = openTrackingVesselOperativa/);
  assert.match(trackingLiveSource, /setTrackingActiveTab\('executive'\)/);
  assert.match(trackingLiveSource, /trackingState\.selectedVessel =/);
  assert.match(trackingLiveSource, /\/api\/v1\/owner\/voyage-active\?imo=/);
  assert.match(trackingLiveSource, /window\.notifyOperationalDataUpdated = notifyOperationalDataUpdated/);
  assert.match(trackingLiveSource, /selectedVessel/);
});

test('3. DashboardExecutive removes empty state blocker and displays live vessel telemetry and editable operational panel', () => {
  // Bypasses blocker when selectedVessel or rawVoyage exists
  assert.match(executiveDashboardSource, /if \(!rawVoyage && !selectedVessel\)/);
  
  // Displays vessel header with telemetry
  assert.match(executiveDashboardSource, /Telemetría AIS Activa/);
  assert.match(executiveDashboardSource, /Coordenadas AIS/);
  assert.match(executiveDashboardSource, /Velocidad/);
  assert.match(executiveDashboardSource, /Última Señal AIS/);

  // Displays editable operational panel
  assert.match(executiveDashboardSource, /Parámetros Operativos del Viaje \(Edición en Vivo\)/);
  assert.match(executiveDashboardSource, /POL \(Carga\)/);
  assert.match(executiveDashboardSource, /POD \(Descarga\)/);
  assert.match(executiveDashboardSource, /Laycan Inicio/);
  assert.match(executiveDashboardSource, /Laycan Fin \(Canc\.\)/);
  assert.match(executiveDashboardSource, /Carga \(MT\)/);
  assert.match(executiveDashboardSource, /Ritmo Carga \(MT\/d\)/);
  assert.match(executiveDashboardSource, /Ritmo Desc\. \(MT\/d\)/);
  assert.match(executiveDashboardSource, /Demurrage \(\$\/d\)/);

  // "Actualizar datos" button with upsert
  assert.match(executiveDashboardSource, /Actualizar datos/);
  assert.match(executiveDashboardSource, /handleUpdateData/);
  assert.match(executiveDashboardSource, /\/api\/v1\/owner\/voyage-active/);
});

test('4. netlify/functions/owner-voyage-active.ts implements GET and POST upsert into Neon without schema modifications', () => {
  assert.match(ownerVoyageActiveSource, /path: "\/api\/v1\/owner\/voyage-active"/);
  assert.match(ownerVoyageActiveSource, /request\.method === "GET"/);
  assert.match(ownerVoyageActiveSource, /request\.method === "POST"/);
  assert.match(ownerVoyageActiveSource, /FROM voyages_tracking/);
  assert.match(ownerVoyageActiveSource, /INSERT INTO voyages_tracking/);
  assert.match(ownerVoyageActiveSource, /UPDATE voyages_tracking SET/);
  assert.match(ownerVoyageActiveSource, /INSERT INTO laytime_statements/);
});
