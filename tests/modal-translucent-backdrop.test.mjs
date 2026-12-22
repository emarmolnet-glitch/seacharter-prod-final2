import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const shipperWorkspace = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const brokerWorkspace = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
const ownerWorkspace = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const kycModal = readFileSync(new URL('../src/components/ShipperKycOnboardingModal.jsx', import.meta.url), 'utf8');
const appNotificationHost = readFileSync(new URL('../src/components/AppNotificationHost.jsx', import.meta.url), 'utf8');

test('1. index.html defines translucent backdrop with blur, padding margins, and shields sc-modal-header from grid', () => {
  // Translucent navy color rgba(11, 31, 58, 0.48) and blur(3px)
  assert.match(
    indexHtml,
    /\.sc-modal-backdrop[\s\S]*?background-color:\s*rgba\(11,\s*31,\s*58,\s*0\.48\)\s*!important;/,
    'sc-modal-backdrop must define background-color: rgba(11, 31, 58, 0.48) !important'
  );

  assert.match(
    indexHtml,
    /\.sc-modal-backdrop[\s\S]*?backdrop-filter:\s*blur\(3px\)\s*!important;/,
    'sc-modal-backdrop must define backdrop-filter: blur(3px) !important'
  );

  assert.match(
    indexHtml,
    /\.sc-modal-backdrop[\s\S]*?-webkit-backdrop-filter:\s*blur\(3px\)\s*!important;/,
    'sc-modal-backdrop must define -webkit-backdrop-filter: blur(3px) !important'
  );

  // Clean padding margins
  assert.match(
    indexHtml,
    /\.sc-modal-backdrop[\s\S]*?padding-top:\s*4rem\s*!important;/,
    'sc-modal-backdrop must define top padding margin'
  );

  // Exclusion from theme-light opaque overrides
  assert.match(
    indexHtml,
    /\.theme-light \.bg-slate-900\\\/60:not\(\.sc-modal-backdrop\):not\(\[data-modal-backdrop="true"\]\)/,
    '.theme-light .bg-slate-900/60 must explicitly exclude .sc-modal-backdrop and [data-modal-backdrop="true"]'
  );

  assert.match(
    indexHtml,
    /\.theme-light \.bg-slate-950:not\(\.sc-modal-backdrop\):not\(\[data-modal-backdrop="true"\]\)/,
    '.theme-light .bg-slate-950 must explicitly exclude .sc-modal-backdrop and [data-modal-backdrop="true"]'
  );

  // Shield header global rule from sc-modal-header
  assert.match(
    indexHtml,
    /header:not\(\.sc-modal-header\):not\(\[data-modal-header="true"\]\)/,
    'global header rule in index.html must exclude .sc-modal-header'
  );

  // sc-modal-header flex definition and sc-modal-close-btn ml-auto
  assert.match(
    indexHtml,
    /header\.sc-modal-header[\s\S]*?display:\s*flex\s*!important;[\s\S]*?justify-content:\s*space-between\s*!important;/,
    'sc-modal-header must enforce flex and justify-content: space-between !important'
  );

  assert.match(
    indexHtml,
    /\.sc-modal-close-btn\s*\{[\s\S]*?margin-left:\s*auto\s*!important;[\s\S]*?flex-shrink:\s*0\s*!important;/,
    'sc-modal-close-btn must enforce margin-left: auto !important and flex-shrink: 0 !important'
  );
});

test('2. ShipperPortalWorkspace modal forms use max-w-4xl, flex column layout, scrollable body and pinned close button', () => {
  // Modal Publicar Nueva Carga ("PUBLICAR REQUERIMIENTO DE CARGA")
  assert.match(
    shipperWorkspace,
    /isNewCargoModalOpen && \(\s*<div[\s\S]*?data-modal-backdrop="true"[\s\S]*?sc-modal-backdrop[\s\S]*?max-w-4xl[\s\S]*?max-h-\[calc\(100vh-116px\)\][\s\S]*?flex flex-col overflow-hidden[\s\S]*?sc-modal-header[\s\S]*?PUBLICAR REQUERIMIENTO DE CARGA[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?overflow-y-auto flex-1 min-h-0[\s\S]*?shrink-0/,
    'isNewCargoModalOpen must have max-w-4xl, max-h-[calc(100vh-116px)], flex-1 min-h-0 scroll and pinned right close button'
  );

  // Modal Ciego de Ficha Técnica
  assert.match(
    shipperWorkspace,
    /activeBlindSpecVessel[\s\S]*?max-w-4xl[\s\S]*?max-h-\[calc\(100vh-116px\)\][\s\S]*?sc-modal-header[\s\S]*?sc-modal-close-btn ml-auto/,
    'activeBlindSpecVessel must use max-w-4xl, sc-modal-header and sc-modal-close-btn ml-auto'
  );

  // Modal Enviar Detalles Operativos y CP
  assert.match(
    shipperWorkspace,
    /chartererDetailsModalOpen[\s\S]*?sc-modal-header[\s\S]*?sc-modal-close-btn ml-auto/,
    'chartererDetailsModalOpen header must carry sc-modal-header and sc-modal-close-btn ml-auto'
  );
});

test('3. BrokerDeskWorkspace: Nueva Orden Privada, Cotización Doble Ciego, Fixture y Barco Open usan max-w-4xl y scroll completo', () => {
  // Modal Nueva Orden Privada de Carga
  assert.match(
    brokerWorkspace,
    /brokerOrderModalOpen && \(\s*<div[\s\S]*?max-w-4xl[\s\S]*?max-h-\[calc\(100vh-116px\)\][\s\S]*?sc-modal-header[\s\S]*?Nueva Orden Privada de Carga[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?flex-1 min-h-0 overflow-y-auto[\s\S]*?shrink-0 border-t/,
    'brokerOrderModalOpen must feature max-w-4xl, max-h-[calc(100vh-116px)], sc-modal-header, ml-auto close button, and pinned footer'
  );

  // Modal Solicitar Cotización al Armador (Doble Ciego)
  assert.match(
    brokerWorkspace,
    /linkedBlindModalOpen && \(\s*<div[\s\S]*?max-w-4xl[\s\S]*?max-h-\[calc\(100vh-116px\)\][\s\S]*?sc-modal-header[\s\S]*?Solicitar Cotización al Armador \(Doble Ciego\)[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?overflow-y-auto space-y-4 flex-1 min-h-0[\s\S]*?shrink-0 border-t/,
    'linkedBlindModalOpen must feature max-w-4xl, sc-modal-header, pinned right close button, and pinned footer'
  );

  // Modal Expediente Técnico de Carga
  assert.match(
    brokerWorkspace,
    /dossierCargo[\s\S]*?max-w-4xl[\s\S]*?max-h-\[calc\(100vh-116px\)\][\s\S]*?sc-modal-header[\s\S]*?Expediente Técnico de Carga[\s\S]*?sc-modal-close-btn ml-auto/,
    'dossierModal overlay must feature max-w-4xl, sc-modal-header, and sc-modal-close-btn ml-auto'
  );

  // Modal Edición Rápida de Fixture
  assert.match(
    brokerWorkspace,
    /editFixtureModalOpen && editingFixture && \(\s*<div[\s\S]*?max-w-4xl[\s\S]*?max-h-\[calc\(100vh-116px\)\][\s\S]*?sc-modal-header[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?overflow-y-auto space-y-4 flex-1 min-h-0[\s\S]*?shrink-0 border-t/,
    'editFixtureModalOpen must feature max-w-4xl, sc-modal-header, ml-auto close button, and pinned footer'
  );

  // Modal Alta de Barco Open / Position List
  assert.match(
    brokerWorkspace,
    /openPositionModalOpen && \(\s*<div[\s\S]*?max-w-4xl[\s\S]*?max-h-\[calc\(100vh-116px\)\][\s\S]*?sc-modal-header[\s\S]*?Alta de Barco Open[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?flex-1 min-h-0 overflow-y-auto[\s\S]*?shrink-0 border-t/,
    'openPositionModalOpen must feature max-w-4xl, sc-modal-header, ml-auto close button, and pinned footer'
  );

  // Modal Añadir Fixture a Pipeline
  assert.match(
    brokerWorkspace,
    /pipelineModalOpen && \(\s*<div[\s\S]*?max-w-4xl[\s\S]*?sc-modal-header[\s\S]*?Añadir Operación a Pipeline[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?shrink-0 border-t/,
    'pipelineModalOpen must feature max-w-4xl, sc-modal-header, and ml-auto close button'
  );

  // Preserves existing layout and pt-20 pb-4 px-3 confinement on existing modals
  assert.match(
    brokerWorkspace,
    /fixed inset-0 z-\[9999\] flex items-center justify-center bg-slate-900\/60 backdrop-blur-xs pt-20 pb-4 px-3/,
    'BrokerDeskWorkspace must preserve the exact substring for modal layout constraints'
  );
});

test('4. OwnerPortalWorkspace and ShipperKycOnboardingModal use max-w-4xl, sc-modal-header and ml-auto close buttons', () => {
  // Owner modal add vessel
  assert.match(
    ownerWorkspace,
    /showAddVesselModal[\s\S]*?max-w-4xl[\s\S]*?sc-modal-header[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?flex-1 min-h-0 overflow-y-auto/,
    'Owner showAddVesselModal overlay must carry max-w-4xl, sc-modal-header and sc-modal-close-btn ml-auto'
  );

  // Owner modal estimation with Cerebro.ia
  assert.match(
    ownerWorkspace,
    /activeEstimationModal[\s\S]*?max-w-4xl[\s\S]*?sc-modal-header[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?flex-1 min-h-0/,
    'Owner activeEstimationModal must carry max-w-4xl, sc-modal-header and sc-modal-close-btn ml-auto'
  );

  // Owner modal contact broker
  assert.match(
    ownerWorkspace,
    /activeContactVessel[\s\S]*?max-w-4xl[\s\S]*?sc-modal-header[\s\S]*?sc-modal-close-btn ml-auto/,
    'Owner activeContactVessel must carry max-w-4xl, sc-modal-header and sc-modal-close-btn ml-auto'
  );

  // KYC modal
  assert.match(
    kycModal,
    /max-w-4xl[\s\S]*?max-h-\[calc\(100vh-116px\)\][\s\S]*?sc-modal-header[\s\S]*?sc-modal-close-btn ml-auto[\s\S]*?flex-1 min-h-0[\s\S]*?shrink-0[\s\S]*?border-t/,
    'ShipperKycOnboardingModal must carry max-w-4xl, sc-modal-header and sc-modal-close-btn ml-auto'
  );
});

test('5. Global alert & confirmation overlays use translucent sc-modal-backdrop and data-modal-backdrop without solid white background', () => {
  // AppNotificationHost global modal overlay must carry data-modal-backdrop="true" and sc-modal-backdrop
  assert.match(
    appNotificationHost,
    /id="seacharter-modal-overlay"[\s\S]*?data-modal-backdrop="true"[\s\S]*?sc-modal-backdrop/,
    'AppNotificationHost overlay must carry data-modal-backdrop="true" and sc-modal-backdrop'
  );

  // Overlay container must not have solid white background
  assert.doesNotMatch(
    appNotificationHost,
    /id="seacharter-modal-overlay"[^>]*\bbg-white\b/,
    'AppNotificationHost overlay container must not have bg-white'
  );

  // Inner card preserves crisp white background, corporate header, and Aceptar button
  assert.match(
    appNotificationHost,
    /id="seacharter-modal-card"[\s\S]*?bg-white[\s\S]*?SEACHARTER CORE PRO[\s\S]*?Aceptar/,
    'AppNotificationHost card must preserve bg-white, SEACHARTER CORE PRO header, and Aceptar button'
  );

  // index.html explicitly shields #seacharter-modal-overlay and sc-modal-backdrop from opaque white theme-light overrides
  assert.match(
    indexHtml,
    /\.theme-light \.bg-slate-900\\\/40:not\(\.sc-modal-backdrop\):not\(\[data-modal-backdrop="true"\]\)/,
    '.theme-light .bg-slate-900/40 must explicitly exclude .sc-modal-backdrop and [data-modal-backdrop="true"]'
  );

  assert.match(
    indexHtml,
    /#seacharter-modal-overlay[\s\S]*?background-color:\s*rgba\(11,\s*31,\s*58,\s*0\.48\)\s*!important;/,
    '#seacharter-modal-overlay must be protected with rgba(11, 31, 58, 0.48) !important backdrop'
  );
});
