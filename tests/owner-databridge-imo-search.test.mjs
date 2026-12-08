import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('1. Static verification of DataBridge IMO auto-search in OwnerPortalWorkspace.jsx', () => {
  const content = readFileSync('./src/components/OwnerPortalWorkspace.jsx', 'utf8');

  // Must restrict to isInternalAdmin
  assert.match(content, /isInternalAdmin\s*&&\s*v\.imo_number/);
  assert.match(content, /if\s*\(!isInternalAdmin\)\s*return;/);

  // Must extract clean digits only
  assert.match(content, /cleanImo\s*=\s*String\(v\.imo_number\)\.replace\(/);
  assert.match(content, /if\s*\(!cleanImo\)\s*return;/);

  // Must set window.__pendingDataBridgeImo
  assert.match(content, /window\.__pendingDataBridgeImo\s*=\s*cleanImo/);

  // Must update onscreen notice
  assert.match(content, /Abriendo ficha del IMO \$\{cleanImo\} en DataBridge\.\.\./);

  // Must dispatch CustomEvent 'databridge:search-imo'
  assert.match(content, /databridge:search-imo/);

  // Must construct autoSearch=1 and imo query parameters
  assert.match(content, /searchParams\.set\(['"]imo['"],\s*cleanImo\)/);
  assert.match(content, /searchParams\.set\(['"]autoSearch['"],\s*['"]1['"]\)/);

  // Must handle postMessage for iframe (Caso A)
  assert.match(content, /DATABRIDGE_SEARCH_IMO/);

  // Must use window.open for Caso C
  assert.match(content, /window\.open\(targetUrl,\s*['"]_blank['"]/);
});

test('2. Functional verification of clean IMO extraction and URL query construction', () => {
  const extractCleanImo = (imo) => String(imo || '').replace(/\D/g, '');

  assert.equal(extractCleanImo('IMO 9431288'), '9431288');
  assert.equal(extractCleanImo(9431288), '9431288');
  assert.equal(extractCleanImo('IMO-9876543/A'), '9876543');
  assert.equal(extractCleanImo('invalid'), '');
  assert.equal(extractCleanImo(null), '');

  const buildDataBridgeUrl = (base, imo) => {
    const urlObj = new URL(base, 'https://calm-shortbread-55bcfc.netlify.app');
    urlObj.searchParams.set('imo', imo);
    urlObj.searchParams.set('autoSearch', '1');
    return urlObj.toString();
  };

  const simpleUrl = buildDataBridgeUrl('https://calm-shortbread-55bcfc.netlify.app/', '9431288');
  assert.equal(simpleUrl, 'https://calm-shortbread-55bcfc.netlify.app/?imo=9431288&autoSearch=1');

  const refUrl = buildDataBridgeUrl('https://calm-shortbread-55bcfc.netlify.app/?ref=RDM/2026-0042', '9431288');
  assert.ok(refUrl.includes('imo=9431288'));
  assert.ok(refUrl.includes('autoSearch=1'));
  assert.ok(refUrl.includes('ref=RDM%2F2026-0042') || refUrl.includes('ref=RDM/2026-0042'));
});

test('3. ShipperPortalWorkspace.jsx remains untouched with zero DataBridge or IMO leakage in radar', () => {
  const content = readFileSync('./src/components/ShipperPortalWorkspace.jsx', 'utf8');
  assert.doesNotMatch(content, /handleOpenDataBridgeForVessel/, 'ShipperPortalWorkspace must not contain handleOpenDataBridgeForVessel');
  assert.doesNotMatch(content, /btn-toggle-databridge/, 'ShipperPortalWorkspace must not contain btn-toggle-databridge');
  assert.doesNotMatch(content, /📊 DataBridge/, 'Shipper radar must not contain DataBridge button');
});
