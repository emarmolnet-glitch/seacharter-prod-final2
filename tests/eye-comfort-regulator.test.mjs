import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('1. Overlay element #seacharter-eye-comfort-overlay exists at end of body with aria-hidden', () => {
  assert.match(
    indexHtml,
    /<div id="seacharter-eye-comfort-overlay" aria-hidden="true"><\/div>/,
    'Overlay element must exist with exact id and aria-hidden="true"'
  );

  const overlayIndex = indexHtml.indexOf('id="seacharter-eye-comfort-overlay"');
  const bodyEndIndex = indexHtml.lastIndexOf('</body>');
  assert.ok(overlayIndex !== -1, 'Overlay must be present in index.html');
  assert.ok(bodyEndIndex !== -1, 'Body closing tag must be present in index.html');
  assert.ok(overlayIndex < bodyEndIndex, 'Overlay must be placed inside body before closing tag');
});

test('2. CSS rules for overlay enforce multiply blend mode, z-index 99990 and transparent default', () => {
  assert.match(
    indexHtml,
    /#seacharter-eye-comfort-overlay\s*\{[\s\S]*?position:\s*fixed;/,
    'Overlay must be position: fixed'
  );
  assert.match(
    indexHtml,
    /#seacharter-eye-comfort-overlay\s*\{[\s\S]*?inset:\s*0;/,
    'Overlay must have inset: 0'
  );
  assert.match(
    indexHtml,
    /#seacharter-eye-comfort-overlay\s*\{[\s\S]*?pointer-events:\s*none;/,
    'Overlay must have pointer-events: none'
  );
  assert.match(
    indexHtml,
    /#seacharter-eye-comfort-overlay\s*\{[\s\S]*?z-index:\s*99990;/,
    'Overlay must have z-index: 99990'
  );
  assert.match(
    indexHtml,
    /#seacharter-eye-comfort-overlay\s*\{[\s\S]*?mix-blend-mode:\s*multiply;/,
    'Overlay must have mix-blend-mode: multiply'
  );
  assert.match(
    indexHtml,
    /#seacharter-eye-comfort-overlay\s*\{[\s\S]*?background-color:\s*transparent;/,
    'Overlay default background-color must be transparent'
  );
});

test('3. Print isolation strictly hides overlay via @media print', () => {
  assert.match(
    indexHtml,
    /@media print\s*\{[\s\S]*?#seacharter-eye-comfort-overlay\s*\{[\s\S]*?display:\s*none\s*!important;/,
    '@media print must contain display: none !important for #seacharter-eye-comfort-overlay'
  );
});

test('4. Sidebar control button #btn-eye-comfort has data-allow-charterer-60="true" and correct tooltip', () => {
  assert.match(
    indexHtml,
    /id="btn-eye-comfort"[^>]*data-allow-charterer-60="true"/,
    'Button must include data-allow-charterer-60="true"'
  );
  assert.match(
    indexHtml,
    /id="btn-eye-comfort"[^>]*title="Confort visual \/ Atenuar blanco"/,
    'Button must have title="Confort visual / Atenuar blanco"'
  );
  assert.match(
    indexHtml,
    /id="sidebar-eye-comfort-container"[^>]*data-allow-charterer-60="true"/,
    'Container must include data-allow-charterer-60="true"'
  );
});

test('5. Popover #eye-comfort-popover contains range slider (0-100 step 5), tone selector, reset button and z-index 99995', () => {
  assert.match(
    indexHtml,
    /id="eye-comfort-popover"[\s\S]*?data-allow-charterer-60="true"/,
    'Popover must have data-allow-charterer-60="true"'
  );
  assert.match(
    indexHtml,
    /id="eye-comfort-popover"[\s\S]*?style="[^"]*z-index:\s*99995\s*!important;?[^"]*"/,
    'Popover must have z-index: 99995'
  );
  assert.match(
    indexHtml,
    /id="eye-comfort-slider"[^>]*type="range"[^>]*min="0"[^>]*max="100"[^>]*step="5"/,
    'Range slider must have min="0" max="100" step="5"'
  );
  assert.match(
    indexHtml,
    /id="eye-comfort-level-label"[^>]*>0% Claro<\/span>/,
    'Default level label must be 0% Claro'
  );
  assert.match(
    indexHtml,
    /id="btn-tone-neutral"/,
    'Neutral tone button must exist'
  );
  assert.match(
    indexHtml,
    /id="btn-tone-warm"/,
    'Warm tone button must exist'
  );
  assert.match(
    indexHtml,
    /id="btn-eye-comfort-reset"/,
    'Reset button must exist'
  );
});

function getEyeComfortScriptCode() {
  const marker = '// Función pura para interpolar color de confort visual';
  const markerIndex = indexHtml.indexOf(marker);
  assert.ok(markerIndex !== -1, 'Marker for eye comfort script should exist');
  const iifeStart = indexHtml.lastIndexOf('(function() {', markerIndex);
  assert.ok(iifeStart !== -1, 'IIFE start should exist');
  const iifeEnd = indexHtml.indexOf('})();', markerIndex);
  assert.ok(iifeEnd !== -1, 'IIFE end should exist');
  return indexHtml.substring(iifeStart, iifeEnd + 5);
}

test('6. Color interpolation math and defaults (Neutro: rgb(206, 214, 224), Cálido: rgb(232, 220, 198))', () => {
  const code = getEyeComfortScriptCode();

  const sandbox = { window: {} };
  vm.createContext(sandbox);

  const mockStorage = new Map();
  sandbox.localStorage = {
    getItem: (k) => mockStorage.get(k) || null,
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k),
  };
  sandbox.document = {
    getElementById: () => null,
    addEventListener: () => {},
    readyState: 'complete',
  };

  vm.runInContext(code, sandbox);

  const { computeEyeComfortColor } = sandbox.window;
  assert.equal(typeof computeEyeComfortColor, 'function', 'computeEyeComfortColor must be exported');

  // Default level 0 gives transparent
  assert.equal(computeEyeComfortColor(0, 'neutral'), 'transparent');
  assert.equal(computeEyeComfortColor(0, 'warm'), 'transparent');

  // Neutro 100% -> rgb(206, 214, 224)
  assert.equal(computeEyeComfortColor(100, 'neutral'), 'rgb(206, 214, 224)');

  // Cálido 100% -> rgb(232, 220, 198)
  assert.equal(computeEyeComfortColor(100, 'warm'), 'rgb(232, 220, 198)');

  // Interpolations at 50%
  // Neutro: 255 - 0.5 * 49 = 230.5 -> 231, 255 - 0.5 * 41 = 234.5 -> 235, 255 - 0.5 * 31 = 239.5 -> 240
  assert.equal(computeEyeComfortColor(50, 'neutral'), 'rgb(231, 235, 240)');

  // Cálido: 255 - 0.5 * 23 = 243.5 -> 244, 255 - 0.5 * 35 = 237.5 -> 238, 255 - 0.5 * 57 = 226.5 -> 227
  assert.equal(computeEyeComfortColor(50, 'warm'), 'rgb(244, 238, 227)');
});

test('7. LocalStorage persistence and reset functionality', () => {
  const code = getEyeComfortScriptCode();

  const sandbox = { window: {} };
  vm.createContext(sandbox);

  const mockStorage = new Map();
  sandbox.localStorage = {
    getItem: (k) => mockStorage.get(k) || null,
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k),
  };

  const elements = {
    'seacharter-eye-comfort-overlay': { style: { backgroundColor: '' } },
    'eye-comfort-slider': { value: 0 },
    'eye-comfort-level-label': { textContent: '' },
    'sidebar-eye-comfort-badge': { textContent: '' },
    'btn-tone-neutral': { className: '', classList: { toggle: () => {} }, setAttribute: () => {} },
    'btn-tone-warm': { className: '', classList: { toggle: () => {} }, setAttribute: () => {} },
    'eye-comfort-popover': { classList: { contains: () => false, add: () => {}, remove: () => {} } },
    'btn-eye-comfort': { setAttribute: () => {} },
  };

  sandbox.document = {
    getElementById: (id) => elements[id] || null,
    addEventListener: () => {},
    readyState: 'complete',
  };

  vm.runInContext(code, sandbox);

  // Set level to 60
  sandbox.window.setEyeComfortLevel(60);
  assert.equal(sandbox.localStorage.getItem('seacharter_eye_comfort_level'), '60');
  assert.equal(elements['seacharter-eye-comfort-overlay'].style.backgroundColor, 'rgb(226, 230, 236)');
  assert.equal(elements['eye-comfort-level-label'].textContent, '60%');

  // Change tone to warm
  sandbox.window.setEyeComfortTone('warm');
  assert.equal(sandbox.localStorage.getItem('seacharter_eye_comfort_tone'), 'warm');
  assert.equal(elements['seacharter-eye-comfort-overlay'].style.backgroundColor, 'rgb(241, 234, 221)');

  // Reset eye comfort
  sandbox.window.resetEyeComfort();
  assert.equal(sandbox.localStorage.getItem('seacharter_eye_comfort_level'), '0');
  assert.equal(sandbox.localStorage.getItem('seacharter_eye_comfort_tone'), 'neutral');
  assert.equal(elements['seacharter-eye-comfort-overlay'].style.backgroundColor, 'transparent');
  assert.equal(elements['eye-comfort-level-label'].textContent, '0% Claro');
});

test('8. Safe architecture: no filter on html/body and document.body.classList is not overwritten', () => {
  // Ensure no filter brightness applied to html or body
  assert.doesNotMatch(
    indexHtml,
    /(?:html|body)[^{}]*\{[^}]*filter:\s*brightness/i,
    'Must not use filter: brightness on html or body'
  );

  // Ensure body element has theme-light class
  assert.match(indexHtml, /<body\s+class="[^"]*theme-light[^"]*"/, 'Body element should keep theme-light class');
});

test('9. Micro-ajuste 1: Sidebar alignment rules include #btn-eye-comfort and no flex conflict in .sidebar-text', () => {
  assert.match(
    indexHtml,
    /#app-navigation-sidebar\s+#btn-eye-comfort:hover\b/,
    '#btn-eye-comfort:hover must be included in #app-navigation-sidebar hover rule'
  );
  assert.match(
    indexHtml,
    /#app-navigation-sidebar\s+#btn-eye-comfort:hover\s+svg\b/,
    '#btn-eye-comfort:hover svg must be included in svg hover rule'
  );
  assert.match(
    indexHtml,
    /#app-navigation-sidebar\.is-compact\s+#btn-eye-comfort\b/,
    '#btn-eye-comfort must be included in .is-compact rule'
  );
  assert.match(
    indexHtml,
    /#app-navigation-sidebar\.is-expanded\s+#btn-eye-comfort\b/,
    '#btn-eye-comfort must be included in .is-expanded rule'
  );

  // Ensure no hidden + flex conflict in #btn-eye-comfort's .sidebar-text
  const btnMatch = indexHtml.match(/<button[^>]*id="btn-eye-comfort"[\s\S]*?<\/button>/);
  assert.ok(btnMatch, '#btn-eye-comfort button must exist');
  const btnHtml = btnMatch[0];
  assert.match(btnHtml, /class="sidebar-text hidden ml-2 text-xs font-semibold text-slate-700 truncate"/);
  assert.doesNotMatch(
    btnHtml,
    /class="sidebar-text[^"]*\bhidden\b[^"]*\bflex\b/,
    '#btn-eye-comfort .sidebar-text must not combine hidden with flex'
  );
});

test('10. Micro-ajuste 2: Mode 60 € excludes data-allow-charterer-60="true" from lock icon pseudo-element', () => {
  assert.match(
    indexHtml,
    /body\.mode-charterer-60\s+\.sidebar-nav-item:not\(#tab-btn-shipper\):not\(\[data-allow-charterer-60="true"\]\)::after\s*\{[\s\S]*?content:\s*"🔒"/,
    'Lock icon rule must exclude elements with data-allow-charterer-60="true"'
  );
  assert.match(
    indexHtml,
    /id="btn-eye-comfort"[^>]*data-allow-charterer-60="true"/,
    '#btn-eye-comfort must have data-allow-charterer-60="true" to not show lock icon'
  );
});

test('11. Micro-ajuste 3: Popover tone buttons have high-contrast styling overriding .theme-light button', () => {
  assert.match(
    indexHtml,
    /#eye-comfort-popover\s+\.eye-comfort-tone-btn\.is-active\s*\{[\s\S]*?background-color:\s*#0f172a\s*!important;[\s\S]*?color:\s*#ffffff\s*!important;/,
    'Active tone button must have accent background #0f172a !important and text #ffffff !important'
  );
  assert.match(
    indexHtml,
    /#eye-comfort-popover\s+\.eye-comfort-tone-btn\s*\{[\s\S]*?background-color:\s*transparent\s*!important;[\s\S]*?border:\s*1px\s+solid\s+transparent\s*!important;/,
    'Inactive tone button must be transparent with transparent border'
  );
});
