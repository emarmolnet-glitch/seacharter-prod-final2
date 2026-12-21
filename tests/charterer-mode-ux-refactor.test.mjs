import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { formatFleetOpenDate, formatLaycanRange } from '../src/utils/ownerFleetDateHelper.mjs';

const [indexHtml, shipperPortalSource, ownerPortalSource, brokerDeskSource] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8'),
]);

test('1. Absence of right panel column in ShipperPortalWorkspace.jsx and relocation of controls to compact top header', () => {
  // Absence of right aside column
  assert.doesNotMatch(shipperPortalSource, /<aside className="w-72/, 'Right panel aside must be removed');
  assert.doesNotMatch(shipperPortalSource, /<aside className="w-12/, 'Collapsed right panel placeholder must be removed');
  assert.doesNotMatch(shipperPortalSource, /isRightPanelCollapsed/, 'isRightPanelCollapsed state must be removed');

  // Relocated header elements
  assert.match(shipperPortalSource, /data-testid="shipper-new-cargo-btn"/, 'New cargo button relocated to header');
  assert.match(shipperPortalSource, /\+ Publicar Nueva Carga/, 'Publicar Carga button text with single +');
  assert.match(shipperPortalSource, /data-testid="shipper-checklist-decision-btn"/, 'Checklist button relocated to header');
  assert.match(shipperPortalSource, /data-testid="shipper-zero-leak-btn"/, 'Zero-Leak protection dropdown relocated to header');
  assert.match(shipperPortalSource, /data-testid="shipper-bell-btn"/, 'Bell button relocated to header');
  assert.match(shipperPortalSource, /data-testid="shipper-refresh-btn"/, 'Refresh button relocated to header');
});

test('2. TDZ safety: useEffect for badges sync is placed immediately before return ( and after stats, unreadCount, company, recapsList', () => {
  const statsIndex = shipperPortalSource.indexOf('const [stats, setStats]');
  const recapsIndex = shipperPortalSource.indexOf('const [recapsList, setRecapsList]');
  const unreadIndex = shipperPortalSource.indexOf('const { alerts, unreadCount');
  const companyIndex = shipperPortalSource.indexOf('const company = profile?.company');
  const badgeEffectIndex = shipperPortalSource.indexOf('window.ShipperPortalBridge.updateBadges(badgesData)');
  const returnIndex = shipperPortalSource.indexOf('return (\n    <div\n      className="w-full h-full flex-1 min-h-0 flex flex-col');

  assert.ok(statsIndex !== -1, 'stats declaration must exist');
  assert.ok(recapsIndex !== -1, 'recapsList declaration must exist');
  assert.ok(unreadIndex !== -1, 'unreadCount declaration must exist');
  assert.ok(companyIndex !== -1, 'company declaration must exist');
  assert.ok(badgeEffectIndex !== -1, 'badge sync effect must exist');
  assert.ok(returnIndex !== -1, 'return ( must exist');

  assert.ok(statsIndex < badgeEffectIndex, 'stats declared before badge effect');
  assert.ok(recapsIndex < badgeEffectIndex, 'recapsList declared before badge effect');
  assert.ok(unreadIndex < badgeEffectIndex, 'unreadCount declared before badge effect');
  assert.ok(companyIndex < badgeEffectIndex, 'company declared before badge effect');
  assert.ok(badgeEffectIndex < returnIndex, 'badge effect placed immediately before return (');
});

test('3. Laycan dates formatted in Spanish using formatLaycanRange and formatFleetOpenDate from ownerFleetDateHelper.mjs', () => {
  assert.match(shipperPortalSource, /formatLaycanRange/);
  assert.equal(formatLaycanRange('2026-12-06', '2026-12-15', 'es'), 'Dom 06 Dic — Mar 15 Dic');
  assert.equal(formatLaycanRange('2026-12-06', '', 'es'), 'Dom 06 Dic — Abierto');
  assert.equal(formatLaycanRange('', '2026-12-15', 'es'), 'Inmediato — Mar 15 Dic');
  assert.equal(formatLaycanRange('', '', 'es'), 'Inmediato — Abierto');
});

test('4. Reactive navigation bridge (window.ShipperPortalBridge and CustomEvents) is fully implemented in index.html', () => {
  assert.match(indexHtml, /window\.ShipperPortalBridge\s*=\s*\{/);
  assert.match(indexHtml, /setSection:\s*function/);
  assert.match(indexHtml, /updateBadges:\s*function/);
  assert.match(indexHtml, /updateActiveItem:\s*function/);
  assert.match(indexHtml, /renderBadges:\s*function/);
  assert.match(indexHtml, /seacharter:shipper-section-change/);
  assert.match(indexHtml, /seacharter:shipper-badges-sync/);

  // ShipperPortalWorkspace connects to bridge
  assert.match(shipperPortalSource, /seacharter:shipper-section-change/);
  assert.match(shipperPortalSource, /window\.ShipperPortalBridge\.updateBadges/);
  assert.match(shipperPortalSource, /seacharter:shipper-badges-sync/);
});

test('5. ROLE_SIDEBAR_CONFIG.CHR declares 2 blocks with 4 operational items and core/market modules', () => {
  assert.match(indexHtml, /CHR:\s*Object\.freeze\(\{/);
  assert.match(indexHtml, /OPERATIVA CARGADOR/);
  assert.match(indexHtml, /Mis Cargas & Respuestas/);
  assert.match(indexHtml, /Mi Expediente KYC/);
  assert.match(indexHtml, /Radar de Tonelaje \(POL\)/);
  assert.match(indexHtml, /Historial de Recaps/);
  assert.match(indexHtml, /MÓDULOS CORE & MERCADO/);
});

test('6. renderPrimaryNavigation() declares isChartererRole once at top and renders Bloque 1 and Bloque 2 for CHR', () => {
  // Declared once at top
  const chartererRoleMatches = indexHtml.match(/const\s+isChartererRole\s*=\s*activeRoleMode\s*===\s*['"]charterer['"];/g);
  assert.equal(chartererRoleMatches?.length, 1, 'isChartererRole must be declared exactly once');

  // Operativa Cargador buttons
  assert.match(indexHtml, /shipper-nav-btn-\$\{item\.id\}/);
  assert.match(indexHtml, /btn\.setAttribute\(['"]data-allow-charterer-60['"],\s*['"]true['"]\)/);

  // Badges exist
  assert.match(indexHtml, /shipper-badge-inquiries/);
  assert.match(indexHtml, /shipper-badge-kyc/);
  assert.match(indexHtml, /shipper-badge-radar/);
  assert.match(indexHtml, /shipper-badge-recaps/);

  // Storage key for plan 60 accordion starts collapsed by default
  assert.match(indexHtml, /seacharter_core_grid_collapsed_chr60/);
});

test('7. switchTab and setGlobalViewMode synchronize ShipperPortalBridge and expand sidebar in desktop (>= 1024px)', () => {
  assert.match(indexHtml, /window\.ShipperPortalBridge\?\.updateActiveItem\(\)/);
  assert.match(indexHtml, /\(next === 'owner' \|\| next === 'charterer'\) && typeof toggleSidebarExpandCollapse === 'function'/);
});

test('8. Lista negra absoluta: OwnerPortalWorkspace, BrokerDeskWorkspace and role OWN/BRK configs remain protected', () => {
  // OwnerPortalWorkspace intact
  assert.match(ownerPortalSource, /data-testid="owner-checklist-decision-btn"/);
  assert.match(ownerPortalSource, /window\.OwnerPortalBridge/);

  // BrokerDeskWorkspace intact
  assert.match(brokerDeskSource, /BrokerDeskWorkspace/);

  // ROLE_SIDEBAR_CONFIG.OWN and BRK intact
  assert.match(indexHtml, /OWN:\s*Object\.freeze\(\{/);
  assert.match(indexHtml, /BRK:\s*Object\.freeze\(\{/);
});
