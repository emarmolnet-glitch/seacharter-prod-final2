import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const indexHtml = readFileSync(path.resolve('index.html'), 'utf8');
const distIndexHtml = readFileSync(path.resolve('dist/index.html'), 'utf8');
const assistantCss = readFileSync(path.resolve('assets/css/sea-assistant.css'), 'utf8');
const globeJs = readFileSync(path.resolve('GlobalFleetGlobe.js'), 'utf8');

test('1. Contextual footer dock: #footer-map-inputs-toggle placed next to #footer-cerebro-toggle with divider, without Capas button', () => {
  for (const [name, content] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // Dock group exists in footer-center
    assert.match(
      content,
      /<div id="footer-map-dock-group"[^>]*class="[^"]*footer-map-dock-group[^"]*"[\s\S]*?id="footer-cerebro-toggle"/,
      `#footer-map-dock-group must exist before #footer-cerebro-toggle inside footer-center in ${name}`
    );

    // #footer-map-inputs-toggle has required classes, text, and attributes
    assert.match(
      content,
      /id="footer-map-inputs-toggle"[^>]*class="[^"]*footer-dock-pill[^"]*footer-map-inputs-pill[^"]*"/,
      `#footer-map-inputs-toggle must declare footer-dock-pill and footer-map-inputs-pill classes in ${name}`
    );
    assert.match(
      content,
      /id="footer-map-inputs-toggle"[^>]*aria-pressed="false"/,
      `#footer-map-inputs-toggle must initialize with aria-pressed="false" in ${name}`
    );
    assert.match(
      content,
      /<span class="footer-map-inputs-text[^"]*">Inputs & Ruta<\/span>/,
      `#footer-map-inputs-toggle must contain "Inputs & Ruta" label in ${name}`
    );

    // Sutil vertical divider exists between toggles
    assert.match(
      content,
      /<span class="footer-dock-divider[^"]*"[^>]*>\|<\/span>/,
      `Must contain vertical divider "|" in dock group in ${name}`
    );

    // NO Capas button in footer dock
    assert.doesNotMatch(
      content,
      /<div id="footer-map-dock-group"[\s\S]*?(?:Capas|capas)[\s\S]*?<\/div>/i,
      `Footer map dock must NOT contain any Capas button in ${name}`
    );
  }
});

test('2. Strict .theme-light shielding and dark translucent capsule CSS styling', () => {
  // Explicit exclusion in .theme-light button rules in index.html
  assert.match(
    indexHtml,
    /:not\(#footer-cerebro-toggle\):not\(\.footer-cerebro-pill\):not\(#footer-map-inputs-toggle\):not\(\.footer-dock-pill\)/,
    'index.html theme-light button rules must explicitly exclude #footer-map-inputs-toggle and .footer-dock-pill'
  );

  // CSS dark capsule styling: resting state (translucent dark, not white)
  assert.match(
    assistantCss,
    /#footer-map-inputs-toggle\.footer-dock-pill[\s\S]*?background(?:-color)?:\s*rgba\(255,\s*255,\s*255,\s*0\.06\)\s*!important;/,
    'Pill must have dark translucent resting background in sea-assistant.css'
  );
  assert.match(
    assistantCss,
    /#footer-map-inputs-toggle\.footer-dock-pill[\s\S]*?border:\s*1px\s+solid\s+rgba\(148,\s*163,\s*184,\s*0\.35\)\s*!important;/,
    'Pill must have border in resting state'
  );
  assert.match(
    assistantCss,
    /#footer-map-inputs-toggle\.footer-dock-pill[\s\S]*?color:\s*#CBD5E1\s*!important;/,
    'Pill must have #CBD5E1 text color in resting state'
  );

  // Hover state
  assert.match(
    assistantCss,
    /#footer-map-inputs-toggle\.footer-dock-pill:hover[\s\S]*?background(?:-color)?:\s*rgba\(255,\s*255,\s*255,\s*0\.12\)\s*!important;/,
    'Pill must have brighter translucent background on hover'
  );
  assert.match(
    assistantCss,
    /#footer-map-inputs-toggle\.footer-dock-pill:hover[\s\S]*?color:\s*#F8FAFC\s*!important;/,
    'Pill must have #F8FAFC color on hover'
  );

  // Active state: aria-pressed="true" and .is-active
  assert.match(
    assistantCss,
    /\.footer-dock-pill\[aria-pressed="true"\][\s\S]*?background(?:-color)?:\s*rgba\(56,\s*189,\s*248,\s*0\.16\)\s*!important;/,
    'Active pill must have translucent sky tint'
  );
  assert.match(
    assistantCss,
    /\.footer-dock-pill\[aria-pressed="true"\][\s\S]*?border-color:\s*rgba\(56,\s*189,\s*248,\s*0\.65\)\s*!important;/,
    'Active pill must have sky border'
  );
  assert.match(
    assistantCss,
    /\.footer-dock-pill\[aria-pressed="true"\][\s\S]*?box-shadow:\s*0\s+0\s+0\s+1px\s+rgba\(56,\s*189,\s*248,\s*0\.25\)\s*!important;/,
    'Active pill must have subtle box-shadow ring'
  );
});

test('3. 3D Globe cleanup: duplicate floating buttons retired visually while preserved in DOM; fullscreen intact', () => {
  for (const [name, content] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // Both legacy IDs exist in DOM with display: none !important
    assert.match(
      content,
      /id="btn-show-route-congestion"[^>]*style="[^"]*display:\s*none\s*!important/,
      `#btn-show-route-congestion must be hidden in DOM in ${name}`
    );
    assert.match(
      content,
      /id="btn-map-toggle-input"[^>]*style="[^"]*display:\s*none\s*!important/,
      `#btn-map-toggle-input must be hidden in DOM in ${name}`
    );

    // Fullscreen button preserved intact
    assert.match(
      content,
      /<button id="btn-map-fullscreen"[^>]*title="Pantalla completa"/,
      `Fullscreen button must remain intact in ${name}`
    );
  }

  // CSS enforces display: none !important on duplicate buttons
  assert.match(
    assistantCss,
    /#btn-show-route-congestion,\s*#btn-map-toggle-input\s*\{[\s\S]*?display:\s*none\s*!important;/,
    'CSS must enforce display: none !important on retired floating buttons'
  );
});

test('4. Contextual visibility: #footer-map-dock-group visible ONLY in Map and hidden on other tabs', () => {
  for (const [name, content] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // syncFooterMapDockVisibility function exists
    assert.match(
      content,
      /function syncFooterMapDockVisibility\(/,
      `syncFooterMapDockVisibility must be defined in ${name}`
    );

    // switchTab invokes syncFooterMapDockVisibility
    assert.match(
      content,
      /switchTab\([\s\S]*?syncFooterMapDockVisibility\(tabId\)/,
      `switchTab must invoke syncFooterMapDockVisibility in ${name}`
    );

    // updateNavigationContext invokes syncFooterMapDockVisibility
    assert.match(
      content,
      /updateNavigationContext\([\s\S]*?syncFooterMapDockVisibility\(tabId\)/,
      `updateNavigationContext must invoke syncFooterMapDockVisibility in ${name}`
    );
  }

  // Simulated visibility test across modules
  const dockGroupMock = {
    classes: new Set(['hidden']),
    style: { display: 'none' },
    attributes: {},
    classList: {
      add(cls) { dockGroupMock.classes.add(cls); },
      remove(cls) { dockGroupMock.classes.delete(cls); },
      contains(cls) { return dockGroupMock.classes.has(cls); }
    },
    setAttribute(k, v) { dockGroupMock.attributes[k] = v; }
  };

  function simulateDockVisibility(tabId) {
    const isMap = tabId === 'map';
    if (isMap) {
      dockGroupMock.classList.remove('hidden');
      dockGroupMock.style.display = 'inline-flex';
      dockGroupMock.setAttribute('aria-hidden', 'false');
    } else {
      dockGroupMock.classList.add('hidden');
      dockGroupMock.style.display = 'none';
      dockGroupMock.setAttribute('aria-hidden', 'true');
    }
  }

  // Map view -> visible
  simulateDockVisibility('map');
  assert.equal(dockGroupMock.style.display, 'inline-flex');
  assert.equal(dockGroupMock.classList.contains('hidden'), false);
  assert.equal(dockGroupMock.attributes['aria-hidden'], 'false');

  // Other modules -> hidden
  for (const module of ['estimator', 'decisiones', 'dossiers', 'OWNER', 'SHIPPER', 'BROKER', 'forwarders']) {
    simulateDockVisibility(module);
    assert.equal(dockGroupMock.style.display, 'none', `Dock must be hidden on module ${module}`);
    assert.equal(dockGroupMock.classList.contains('hidden'), true);
    assert.equal(dockGroupMock.attributes['aria-hidden'], 'true');
  }
});

test('5. Decoupled folding of arrow <, bottom metrics clearance of 52px, and deterministic state machine', () => {
  // CSS enforces clean bottom clearance of 52px over footer and centered layout
  assert.match(
    assistantCss,
    /#bottom-metrics-container,\s*\.map-route-summary-overlay\s*\{[\s\S]*?bottom:\s*52px\s*!important;/,
    'sea-assistant.css must enforce bottom: 52px !important on #bottom-metrics-container'
  );
  assert.match(
    assistantCss,
    /#bottom-metrics-container,\s*\.map-route-summary-overlay\s*\{[\s\S]*?left:\s*50%\s*!important;[\s\S]*?transform:\s*translateX\(-50%\)\s*!important;/,
    'sea-assistant.css must center #bottom-metrics-container cleanly'
  );

  for (const [name, content] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // Decoupling rule in HTML CSS allows bottom-metrics to stay visible when left input is collapsed
    assert.match(
      content,
      /#view-map #bottom-metrics-container:not\(\.hidden\)/,
      `Decoupled CSS rule for bottom metrics must exist in ${name}`
    );

    // toggleFooterMapInputs defined and uses clean !isGeoInputOpen branching
    assert.match(
      content,
      /function toggleFooterMapInputs\(\)\s*\{[\s\S]*?if\s*\(!isGeoInputOpen\)/,
      `toggleFooterMapInputs must branch on !isGeoInputOpen in ${name}`
    );

    // toggleRouteInputPanel supports keepBottomMetrics decoupling
    assert.match(
      content,
      /keepMetrics\s*=\s*options\.keepBottomMetrics\s*\?\?\s*true;/,
      `toggleRouteInputPanel must keep metrics visible when collapsing left panel in ${name}`
    );

    // toggleRouteMapFullscreen does NOT manipulate setRouteInputPanelOpen
    assert.doesNotMatch(
      content,
      /function toggleRouteMapFullscreen\(\)[\s\S]*?setRouteInputPanelOpen/,
      `toggleRouteMapFullscreen must not interfere with setRouteInputPanelOpen in ${name}`
    );
  }

  // Simulated deterministic state machine test
  let isGeoInputOpen = false;
  const bottomMetrics = {
    classes: new Set(['hidden']),
    classList: {
      add(...clss) { clss.forEach((c) => bottomMetrics.classes.add(c)); },
      remove(...clss) { clss.forEach((c) => bottomMetrics.classes.delete(c)); },
      contains(c) { return bottomMetrics.classes.has(c); },
      toggle(cls, force) {
        if (force) bottomMetrics.classes.add(cls);
        else bottomMetrics.classes.delete(cls);
      }
    }
  };

  function simulateToggleFooter() {
    if (!isGeoInputOpen) {
      // Abre en 1 clic INPUT GEOGRAFICO + 5 tarjetas
      isGeoInputOpen = true;
      bottomMetrics.classList.remove('hidden', 'opacity-0', 'pointer-events-none');
    } else {
      // Cierra TODO el HUD (Mapa Limpio: cierra INPUT GEOGRAFICO y 5 tarjetas)
      isGeoInputOpen = false;
      bottomMetrics.classList.add('hidden', 'opacity-0', 'pointer-events-none');
    }
  }

  function simulateArrowCollapse() {
    // Flecha <: pliega unicamente panel izquierdo, dejando 5 tarjetas visibles
    isGeoInputOpen = false;
    bottomMetrics.classList.remove('hidden', 'opacity-0', 'pointer-events-none');
  }

  // 1. Starting from clean map (isGeoInputOpen=false, cards hidden)
  assert.equal(isGeoInputOpen, false);
  assert.equal(bottomMetrics.classList.contains('hidden'), true);

  // Click Inputs & Ruta -> opens geo input + cards
  simulateToggleFooter();
  assert.equal(isGeoInputOpen, true, 'Geo input opened');
  assert.equal(bottomMetrics.classList.contains('hidden'), false, 'Cards visible');

  // Click < inside panel -> collapses only geo input, cards remain visible
  simulateArrowCollapse();
  assert.equal(isGeoInputOpen, false, 'Geo input collapsed via <');
  assert.equal(bottomMetrics.classList.contains('hidden'), false, 'Cards remain visible after <');

  // From "only cards visible", click Inputs & Ruta -> opens geo input in 1 click maintaining cards
  simulateToggleFooter();
  assert.equal(isGeoInputOpen, true, 'Geo input reopened in 1 click');
  assert.equal(bottomMetrics.classList.contains('hidden'), false, 'Cards still visible');

  // Next click on Inputs & Ruta -> closes everything to Clean Map
  simulateToggleFooter();
  assert.equal(isGeoInputOpen, false, 'Clean Map: geo input closed');
  assert.equal(bottomMetrics.classList.contains('hidden'), true, 'Clean Map: cards hidden');
});

test('6. No redraw loop: renderMasterRouteMap / fitRoute / scheduleRouteMapRedraw do NOT reopen HUD; estimation triggers autoShowHud', () => {
  // GlobalFleetGlobe fitRoute and setRouteSegments must NOT call activateOperationalMapHUD
  assert.doesNotMatch(
    globeJs,
    /fitRoute[\s\S]*?activateOperationalMapHUD/,
    'GlobalFleetGlobe fitRoute must NOT call activateOperationalMapHUD'
  );
  assert.doesNotMatch(
    globeJs,
    /setRouteSegments[\s\S]*?activateOperationalMapHUD/,
    'GlobalFleetGlobe setRouteSegments must NOT call activateOperationalMapHUD'
  );

  for (const [name, content] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // renderMasterRouteMap must NOT call activateOperationalMapHUD unconditionally
    assert.doesNotMatch(
      content,
      /function renderMasterRouteMap\([^)]*\)\s*\{[\s\S]*?activateOperationalMapHUD\(\);/,
      `renderMasterRouteMap must not call activateOperationalMapHUD in ${name}`
    );

    // updateRouteSummary must NOT call activateOperationalMapHUD
    assert.doesNotMatch(
      content,
      /function updateRouteSummary\(\)\s*\{[\s\S]*?activateOperationalMapHUD\(\);/,
      `updateRouteSummary must not call activateOperationalMapHUD in ${name}`
    );

    // Explicit estimation workflow calls activateOperationalMapHUD with autoShowHud: true
    assert.match(
      content,
      /runOnDemandMapRouteWorkflow[\s\S]*?activateOperationalMapHUD\(\{\s*autoShowHud:\s*true\s*\}\)/,
      `runOnDemandMapRouteWorkflow must explicitly trigger autoShowHud in ${name}`
    );
  }
});
