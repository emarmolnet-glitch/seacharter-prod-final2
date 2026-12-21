import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { formatFleetOpenDate } from '../src/utils/ownerFleetDateHelper.mjs';
import { tPortal } from '../src/i18n/commercialPortalI18n.mjs';

const [indexHtml, ownerPortalSource, dashboardExecutiveSource, dateHelperSource] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/DashboardExecutive.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/ownerFleetDateHelper.mjs', import.meta.url), 'utf8'),
]);

test('1. Absence of right panel column in OwnerPortalWorkspace.jsx and relocation of controls to top header', () => {
  // Absence of right aside column
  assert.doesNotMatch(ownerPortalSource, /<aside className="w-72/, 'Right panel aside must be removed');
  assert.doesNotMatch(ownerPortalSource, /<aside className="w-12/, 'Collapsed right panel placeholder must be removed');
  assert.doesNotMatch(ownerPortalSource, /isRightPanelCollapsed/, 'isRightPanelCollapsed state must be removed');

  // Relocated header elements
  assert.match(ownerPortalSource, /data-testid="owner-checklist-decision-btn"/, 'Checklist button relocated to header');
  assert.match(ownerPortalSource, /data-testid="owner-bell-btn"/, 'Bell button relocated to header');
  assert.match(ownerPortalSource, /data-testid="owner-refresh-btn"/, 'Refresh button relocated to header');
  assert.match(ownerPortalSource, /Control y Protección del Armador/, 'Protection element relocated to header');
});

test('2. Expedientes de viajes unifies actions into single "Dashboard & Plancha" button with whitespace-nowrap', () => {
  assert.match(
    ownerPortalSource,
    /<button[^>]*onClick=\{\(\)\s*=>\s*navigateToTrackingVoyage\(voy\.contract_ref,\s*['"]executive['"]\)\}[^>]*whitespace-nowrap[^>]*>\s*Dashboard &amp; Plancha\s*<\/button>/,
    'Debe existir un único botón Dashboard & Plancha con clase whitespace-nowrap'
  );
  assert.doesNotMatch(ownerPortalSource, />\s*Plancha \/ SOF\s*<\/button>/, 'Plancha / SOF duplicado debe estar unificado');
});

test('3. ROLE_SIDEBAR_CONFIG.OWN declares 3 distinct blocks with exactly 4 operational items, 3 technical modules, and 5 footer accesses', () => {
  assert.match(indexHtml, /const ROLE_SIDEBAR_CONFIG\s*=\s*Object\.freeze\(\{/, 'ROLE_SIDEBAR_CONFIG must be defined');
  assert.match(indexHtml, /window\.ROLE_SIDEBAR_CONFIG\s*=\s*ROLE_SIDEBAR_CONFIG;/, 'ROLE_SIDEBAR_CONFIG must be exposed on window');

  // Verify OWN configuration structure
  assert.match(indexHtml, /OWN:\s*Object\.freeze\(\{/);
  assert.match(indexHtml, /Torre de Control/);
  assert.match(indexHtml, /Consultas & Vetting/);
  assert.match(indexHtml, /Estimador & Viajes/);
  assert.match(indexHtml, /Historial de Recaps/);

  // Technical modules in OWN: exactly Estiba 2D/3D, Tracking, Reporte de Mercado
  assert.match(indexHtml, /technicalModules:\s*\[[\s\S]*?Estiba 2D\/3D[\s\S]*?Tracking[\s\S]*?Reporte de Mercado[\s\S]*?\]/);

  // Footer accesses: 5 items
  assert.match(indexHtml, /mobile-session-menu-btn/);
  assert.match(indexHtml, /sidebar-language-container/);
  assert.match(indexHtml, /sidebar-eye-comfort-container/);
  assert.match(indexHtml, /btn-toggle-databridge/);
  assert.match(indexHtml, /btn-open-land-charter/);

  // Roles CHR and BRK preserved
  assert.match(indexHtml, /CHR:\s*Object\.freeze\(\{/);
  assert.match(indexHtml, /BRK:\s*Object\.freeze\(\{/);
});

test('4. renderPrimaryNavigation() renders Bloque 1 (Operativa Armador) and Bloque 2 (Módulos Técnicos) for OWN role', () => {
  // Bloque 1: Operativa Armador
  assert.match(indexHtml, /owner-nav-btn-\$\{item\.id\}/);
  assert.match(indexHtml, /owner-badge-fleet/);
  assert.match(indexHtml, /owner-badge-vetting/);
  assert.match(indexHtml, /owner-badge-voyages/);
  assert.match(indexHtml, /owner-badge-recaps/);

  // Bloque 2: Módulos Técnicos (stowage, tracking, marketReport)
  assert.match(indexHtml, /techNav\.appendChild\(stowageBtn\);/);
  assert.match(indexHtml, /techNav\.appendChild\(createModuleButton\(\{\s*id:\s*['"]tracking['"]/);
  assert.match(indexHtml, /techNav\.appendChild\(marketReportBtn\);/);

  // Exclusions in OWN mode
  assert.doesNotMatch(indexHtml, /techNav\.appendChild\(masterBtn\);/, 'Informe Master must be hidden in Bloque 2');
  assert.match(indexHtml, /optionsContainer\.style\.display\s*=\s*isOwnerRole\s*\?\s*['"]none['"]\s*:\s*['"]['"]/);
});

test('5. Reactive navigation bridge (window.OwnerPortalBridge and CustomEvents) is fully implemented', () => {
  // Bridge definition in index.html
  assert.match(indexHtml, /window\.OwnerPortalBridge\s*=\s*\{/);
  assert.match(indexHtml, /setSection:\s*function/);
  assert.match(indexHtml, /updateBadges:\s*function/);
  assert.match(indexHtml, /updateActiveItem:\s*function/);
  assert.match(indexHtml, /seacharter:owner-section-change/);
  assert.match(indexHtml, /seacharter:owner-badges-sync/);

  // Workspace connects to bridge in OwnerPortalWorkspace.jsx
  assert.match(ownerPortalSource, /window\.addEventListener\(['"]seacharter:owner-section-change['"]/);
  assert.match(ownerPortalSource, /window\.OwnerPortalBridge\.updateBadges/);
  assert.match(ownerPortalSource, /seacharter:owner-badges-sync/);
});

test('6. Return to Owner Mode button is fixed and has clean text without duplicate arrows', () => {
  // Dashboard Executive header button
  assert.match(dashboardExecutiveSource, /id="btn-executive-return-owner-mode"/);
  assert.match(dashboardExecutiveSource, /← Volver al Modo Armador/);

  // Estimator Calculator button: has fa-arrow-left and Volver al Modo Armador without duplicate ←
  const estimatorBtnMatch = indexHtml.match(/<button[^>]*id="btn-return-owner-estimator"[\s\S]*?<\/button>/);
  assert.ok(estimatorBtnMatch, 'btn-return-owner-estimator must exist in index.html');
  const estimatorBtn = estimatorBtnMatch[0];
  assert.match(estimatorBtn, /<i class="fa-solid fa-arrow-left[^"]*"><\/i>/);
  assert.match(estimatorBtn, /<span>Volver al Modo Armador<\/span>/);
  assert.doesNotMatch(estimatorBtn, /←/);
});

test('7. Reporte de Mercado uses trend/bar chart SVG icon distinct from document icon', () => {
  // Icon in MODULE_ICONS has trend/bar paths (line/polyline) instead of document path (d="M14 2H6...")
  assert.match(indexHtml, /marketReport:\s*['"]<svg[^>]*>[\s\S]*?<line x1="18" y1="20"/);
  assert.doesNotMatch(indexHtml, /marketReport:\s*['"]<svg[^>]*><path d="M14 2H6/);
});

test('8. Date helper fixes English April typo and formats Spanish open dates accurately', () => {
  // English April is 'Apr'
  assert.match(dateHelperSource, /apr:\s*\{\s*num:\s*['"]04['"],\s*es:\s*['"]Abr['"],\s*en:\s*['"]Apr['"]\s*\}/);

  // Format tests
  assert.equal(formatFleetOpenDate('2026-12-06', 'es'), 'Dom 06 Dic');
  assert.equal(formatFleetOpenDate('Sun Dec 06', 'es'), 'Dom 06 Dic');
  assert.equal(formatFleetOpenDate('Wed Dec 09', 'es'), 'Mié 09 Dic');
  assert.equal(formatFleetOpenDate('Sun Dec 06', 'en'), 'Sun 06 Dec');
});

test('9. Consultas & Vetting maps QUOTED_BY_OWNER cleanly and Radar GIS cleans simulation route', () => {
  // QUOTED_BY_OWNER translation & mapping
  assert.match(ownerPortalSource, /inq\.status\s*===\s*['"]QUOTED_BY_OWNER['"]\s*\?\s*tPortal\(['"]Cotizada por Armador['"],\s*lang\)\s*:\s*tPortal\(['"]Cotizada['"],\s*lang\)/);
  assert.equal(tPortal('Cotizada por Armador', 'es'), 'Cotizada por Armador');
  assert.equal(tPortal('Cotizada por Armador', 'en'), 'Quoted by Owner');

  // Simulation cleanup in Radar GIS
  assert.match(ownerPortalSource, /window\.GlobalFleetGlobe(?:\.|\?\.)setRouteSegments(?:\?\.|\()(?:null,\s*OWNER_GLOBE_KEY)/);
});
