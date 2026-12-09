import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleJs = readFileSync(new URL('../src/compatibilidad-module.js', import.meta.url), 'utf8');
const compatCss = readFileSync(new URL('../compatibilidad.css', import.meta.url), 'utf8');
const dossierFunctionSource = readFileSync(new URL('../netlify/functions/databridge-vessel-dossier.ts', import.meta.url), 'utf8');

test('Compatibilidad module transfers vessel object (Nombre, IMO, Propietario, DWT, Calado) on handleTriggerDueDiligence', () => {
  assert.match(moduleJs, /handleTriggerDueDiligence\(imo\)/, 'Must define handleTriggerDueDiligence');
  assert.match(moduleJs, /candidateVessel\s*=\s*\{/, 'Must build candidateVessel state payload');
  assert.match(moduleJs, /ownerManager|propietario|owner:/, 'Must map vessel owner/propietario');
  assert.match(moduleJs, /dwt:/, 'Must map vessel DWT');
  assert.match(moduleJs, /draft|draftMeters:/, 'Must map vessel draft/calado');
  assert.match(moduleJs, /window\.SeaCharterStore\.set/, 'Must persist to SeaCharterStore');
  assert.match(moduleJs, /window\.GlobalStore\.activeVessel\s*=/, 'Must update GlobalStore.activeVessel');
  assert.match(moduleJs, /window\.GlobalStore\.auditVessel\s*=/, 'Must update GlobalStore.auditVessel');
  assert.match(moduleJs, /window\.activeAuditVessel\s*=/, 'Must update activeAuditVessel');
  assert.match(moduleJs, /audit-vessel-inherited/, 'Must dispatch audit-vessel-inherited event');
  assert.match(moduleJs, /window\.switchTab\('auditor'\)/, 'Must navigate to auditor tab');
});

test('index.html contains audit-active-vessel-panel to display inherited vessel dossier instead of empty state', () => {
  assert.match(indexHtml, /id="audit-active-vessel-panel"/, 'Must contain audit-active-vessel-panel');
  assert.match(indexHtml, /id="audit-vessel-name-heading"/, 'Must contain vessel name heading');
  assert.match(indexHtml, /id="audit-vessel-owner"/, 'Must contain owner/propietario field');
  assert.match(indexHtml, /id="audit-vessel-dwt"/, 'Must contain DWT field');
  assert.match(indexHtml, /id="audit-vessel-draft"/, 'Must contain draft/calado field');
  assert.match(indexHtml, /id="audit-vessel-flag-year"/, 'Must contain flag and year field');
  assert.match(indexHtml, /id="audit-vessel-compat-score"/, 'Must contain compatibility score');
  assert.match(indexHtml, /function renderAuditorVesselDossier\(vessel\)/, 'Must implement renderAuditorVesselDossier');
  assert.match(indexHtml, /emptyState\.classList\.add\('hidden'\)/, 'Must hide empty state when vessel dossier is rendered');
});

test('Correct button hierarchy: Abrir en DataBridge is primary and points to real DataBridge app with ?imo= (never ./public/databridge.html or Equasis)', () => {
  // Primary button: Abrir en DataBridge
  assert.match(indexHtml, /id="btn-abrir-databridge"/, 'Must have btn-abrir-databridge button');
  assert.match(indexHtml, /Abrir en DataBridge/, 'Button must be labeled Abrir en DataBridge');
  assert.match(indexHtml, /function openDataBridgeLookup\(imo\)/, 'Must implement openDataBridgeLookup');
  
  // Verify openDataBridgeLookup builds real DataBridge production URL with ?imo= and autoSearch=1
  const openDataBridgeStart = indexHtml.indexOf('function openDataBridgeLookup(imo)');
  const openDataBridgeEnd = indexHtml.indexOf('function openEquasisLookup(imo)', openDataBridgeStart);
  const openDataBridgeFn = indexHtml.slice(openDataBridgeStart, openDataBridgeEnd);

  assert.match(openDataBridgeFn, /calm-shortbread-55bcfc\.netlify\.app/, 'Must target real production DataBridge URL');
  assert.doesNotMatch(openDataBridgeFn, /\.\/public\/databridge\.html/, 'openDataBridgeLookup must NOT fall back to ./public/databridge.html');
  assert.match(openDataBridgeFn, /\?imo=\$\{encodeURIComponent\(cleanImo\)\}&autoSearch=1/, 'Must preload IMO in DataBridge search parameters');
  
  // Verify that Abrir en DataBridge does NOT call or open Equasis
  assert.doesNotMatch(openDataBridgeFn, /equasis\.org/, 'openDataBridgeLookup must NEVER target equasis.org');
});

test('Secondary button: Verificar en Equasis opens Equasis and copies IMO to clipboard with discrete toast', () => {
  // Secondary button: Verificar en Equasis
  assert.match(indexHtml, /id="btn-verificar-equasis"/, 'Must have btn-verificar-equasis button');
  assert.match(indexHtml, /Verificar en Equasis/, 'Button must be labeled Verificar en Equasis');
  assert.match(indexHtml, /function openEquasisLookup\(imo\)/, 'Must implement openEquasisLookup');
  assert.match(indexHtml, /https:\/\/www\.equasis\.org\/EquasisWeb\/public\/HomePage\?fs=CompanyInfo/, 'Must reference Equasis search URL');
  assert.match(indexHtml, /P_IMO=/, 'Must include IMO parameter in Equasis URL lookup');
  
  // Verify clipboard copy and discrete toast on Equasis click
  const openEquasisStart = indexHtml.indexOf('function openEquasisLookup(imo)');
  const openEquasisEnd = indexHtml.indexOf('function copyAuditVesselImo(imo)', openEquasisStart);
  const openEquasisFn = indexHtml.slice(openEquasisStart, openEquasisEnd);
  assert.match(openEquasisFn, /copyTextToClipboard\(cleanImo\)/, 'Must copy clean IMO to clipboard on Equasis click');
  assert.match(openEquasisFn, /copiado al portapapeles para buscar tras iniciar sesión en Equasis/, 'Must display discrete toast for Equasis login workaround');
});

test('Quick copy button next to IMO number in Due Diligence card header', () => {
  assert.match(indexHtml, /id="btn-copy-audit-imo"/, 'Must have btn-copy-audit-imo button in header');
  assert.match(indexHtml, /function copyAuditVesselImo/, 'Must implement copyAuditVesselImo function');
  assert.match(indexHtml, /IMO \$\{cleanImo\} copiado al portapapeles/, 'Must display toast when copying IMO');
});

test('Embedded DataBridge dossier (0 clicks) displays all 7 required fields with fallback to "Sin dato en DataBridge"', () => {
  // Card container and real-time status
  assert.match(indexHtml, /id="audit-databridge-dossier-card"/, 'Must have audit-databridge-dossier-card');
  assert.match(indexHtml, /id="audit-databridge-sync-status"/, 'Must have audit-databridge-sync-status indicator');
  
  // 1. Armador / Manager
  assert.match(indexHtml, /id="databridge-dossier-owner"/, 'Must have Armador / Manager element');
  
  // 2. País
  assert.match(indexHtml, /id="databridge-dossier-country"/, 'Must have País element');
  
  // 3. Correo de fletamento (desk_email / fallback_email)
  assert.match(indexHtml, /id="databridge-dossier-email"/, 'Must have Correo de fletamento element');
  
  // 4. Web oficial
  assert.match(indexHtml, /id="databridge-dossier-website"/, 'Must have Web oficial element');
  
  // 5. Clase / IACS
  assert.match(indexHtml, /id="databridge-dossier-class"/, 'Must have Clase / IACS element');
  
  // 6. Año / Edad
  assert.match(indexHtml, /id="databridge-dossier-year-age"/, 'Must have Año / Edad element');
  
  // 7. Estado de Vetting
  assert.match(indexHtml, /id="databridge-dossier-vetting"/, 'Must have Estado de Vetting element');

  // Verify clean fallback text across dossier rendering
  assert.match(indexHtml, /Sin dato en DataBridge/, 'Must include clean "Sin dato en DataBridge" fallback');
  assert.match(indexHtml, /function applyDataBridgeDossierToUi/, 'Must implement applyDataBridgeDossierToUi');
  assert.match(indexHtml, /function fetchDataBridgeVesselDossier/, 'Must implement fetchDataBridgeVesselDossier');
});

test('switchTab renders inherited vessel dossier when switching to auditor tab', () => {
  const switchStart = indexHtml.indexOf('function switchTab(tabId)');
  const switchEnd = indexHtml.indexOf('function closeMobileSessionMenu()', switchStart);
  const switchSource = indexHtml.slice(switchStart, switchEnd);

  assert.match(switchSource, /tabId === 'auditor'/, 'switchTab must handle auditor tab');
  assert.match(switchSource, /renderAuditorVesselDossier\(inheritedVessel\)/, 'switchTab must trigger renderAuditorVesselDossier for inherited vessel');
});

test('Visual unification: Card header has light background consistent with Compatibilidad (no dark navy)', () => {
  // Ensure header has light classes in HTML
  assert.match(indexHtml, /class="[^"]*audit-vessel-header bg-white border-b border-slate-200[^"]*"/, 'Header in index.html must be light (bg-white border-b border-slate-200)');
  assert.doesNotMatch(indexHtml, /audit-vessel-header bg-slate-900/, 'Header in index.html must NOT have bg-slate-900');

  // Verify light CSS rules in index.html and compatibilidad.css
  assert.match(compatCss, /#audit-active-vessel-panel \.audit-vessel-header\s*\{[\s\S]*background:\s*#ffffff\s*!important/, 'Header background in compatibilidad.css must be #ffffff !important');
  assert.match(compatCss, /#audit-active-vessel-panel \.audit-vessel-title[\s\S]*color:\s*#0f172a\s*!important/, 'Title in compatibilidad.css must be dark legible #0f172a !important');
  assert.match(compatCss, /#audit-active-vessel-panel \.audit-vessel-badge[\s\S]*background:\s*#ecfdf5\s*!important/, 'Badge in compatibilidad.css must be soft emerald #ecfdf5 !important');

  assert.match(indexHtml, /#view-auditor #audit-active-vessel-panel \.audit-vessel-header h3[\s\S]*color:\s*#0f172a\s*!important/, 'Title in index.html must be dark legible #0f172a !important');
});

test('Visual unification: Left panel contract audit buttons and due diligence secondary buttons are softened for Confort Visual', () => {
  assert.match(compatCss, /#view-auditor #uploadBtn\s*\{[\s\S]*background:\s*#f8fafc\s*!important/, 'Upload button must be light slate (#f8fafc)');
  assert.match(compatCss, /#view-auditor button\[onclick="loadFromGencon\(\)"\]\s*\{[\s\S]*background:\s*#eef2ff\s*!important/, 'GENCON button must be light indigo (#eef2ff)');
  assert.match(compatCss, /#view-auditor button\[onclick="loadFromAsbatankvoy\(\)"\]\s*\{[\s\S]*background:\s*#fffbeb\s*!important/, 'ASBATANKVOY button must be light amber (#fffbeb)');
  assert.match(compatCss, /#view-auditor #analyzeBtn\s*\{[\s\S]*background:\s*#2563eb\s*!important/, 'Analyze button must use corporate blue (#2563eb)');

  // Secondary buttons in due diligence panel must explicitly stay light
  assert.match(compatCss, /#audit-active-vessel-panel #btn-copy-audit-imo[\s\S]*background:\s*#f8fafc\s*!important/, 'btn-copy-audit-imo must be light (#f8fafc)');
  assert.match(compatCss, /#audit-active-vessel-panel #btn-verificar-equasis[\s\S]*background:\s*#f8fafc\s*!important/, 'btn-verificar-equasis must be light (#f8fafc)');
  assert.match(compatCss, /#audit-active-vessel-panel #btn-abrir-databridge[\s\S]*background:\s*#2563eb\s*!important/, 'btn-abrir-databridge must be corporate blue (#2563eb)');
});

test('Backend: databridge-vessel-dossier endpoint joins vessels_master with maritime_companies by imo_number with REGEXP_REPLACE and safe MMSI cast', () => {
  assert.match(dossierFunctionSource, /FROM vessels_master vm/);
  assert.match(dossierFunctionSource, /LEFT JOIN maritime_companies mc/);
  assert.match(dossierFunctionSource, /REGEXP_REPLACE/);
  assert.match(dossierFunctionSource, /COALESCE\(vm\.mmsi::text,\s*''\)/, 'Main query must cast mmsi safely to text');
  assert.match(dossierFunctionSource, /COALESCE\(mmsi::text,\s*''\)/, 'Fallback query must cast mmsi safely to text');
  assert.match(dossierFunctionSource, /fallback_email:\s*fallbackEmailVal\s*\|\|\s*null/, 'Must expose fallbackEmailVal in dossier');
  assert.match(dossierFunctionSource, /mc\.desk_email/);
  assert.match(dossierFunctionSource, /mc\.fallback_email/);
  assert.match(dossierFunctionSource, /mc\.website_url/);
  assert.match(dossierFunctionSource, /armador_manager/);
  assert.match(dossierFunctionSource, /correo_fletamento/);
  assert.match(dossierFunctionSource, /Sin dato en DataBridge/);
  assert.match(dossierFunctionSource, /path:\s*["']\/api\/databridge-vessel-dossier["']/);
});

test('Frontend: fetchDataBridgeVesselDossier synchronizes verified master IMO onto Abrir en DataBridge and Copy buttons', () => {
  assert.match(indexHtml, /const verifiedImo = String\(data\?\.vessel\?\.imo_number/, 'Must extract verified master IMO');
  assert.match(indexHtml, /databridgeBtn\.setAttribute\('data-imo',\s*verifiedImo\)/, 'Must update data-imo on databridgeBtn');
  assert.match(indexHtml, /databridgeBtn\.onclick = \(\) => window\.openDataBridgeLookup\(verifiedImo\)/, 'Must update onclick handler on databridgeBtn with verified IMO');
  assert.match(indexHtml, /copyImoBtn\.setAttribute\('data-imo',\s*verifiedImo\)/, 'Must update data-imo on copyImoBtn');
  assert.match(indexHtml, /copyImoBtn\.onclick = \(\) => window\.copyAuditVesselImo\(verifiedImo\)/, 'Must update onclick handler on copyImoBtn with verified IMO');
});
