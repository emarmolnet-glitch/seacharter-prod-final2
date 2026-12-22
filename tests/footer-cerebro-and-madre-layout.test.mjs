import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const indexHtml = readFileSync(path.resolve('index.html'), 'utf8');
const assistantJs = readFileSync(path.resolve('src/sea-assistant-entry.js'), 'utf8');
const assistantCss = readFileSync(path.resolve('assets/css/sea-assistant.css'), 'utf8');
const madreDrawerSource = readFileSync(path.resolve('src/components/GlobalMadreDrawer.jsx'), 'utf8');

test('1. Footer layout: 3 balanced zones with dark refined pill for Cerebro.ia / Asistente Core', () => {
  // Footer must use 3-column grid layout
  assert.match(indexHtml, /class="app-footer[^"]*grid-cols-\[1fr_auto_1fr\]/, 'Footer must use grid-cols-[1fr_auto_1fr] for 3 balanced zones');

  // Must contain copyright on the left
  assert.match(indexHtml, /class="footer-left[^"]*"[\s\S]*?SeaCharter Core PRO/, 'Footer left must contain copyright');

  // Must contain centered trigger pill #footer-cerebro-toggle
  assert.match(indexHtml, /id="footer-cerebro-toggle"/, 'Must contain #footer-cerebro-toggle in footer center');
  assert.match(indexHtml, /class="footer-cerebro-pill/, 'Must have class footer-cerebro-pill');
  assert.match(indexHtml, /Cerebro\.ia/, 'Must display Cerebro.ia label');
  assert.match(indexHtml, /aria-controls="sea-assistant-panel"/, 'Must target sea-assistant-panel');

  // Global theme-light button overrides must explicitly exclude #footer-cerebro-toggle and .footer-cerebro-pill
  assert.match(indexHtml, /:not\(#footer-cerebro-toggle\):not\(\.footer-cerebro-pill\)/, 'theme-light button rules must exclude footer cerebro pill');

  // Must contain suite text and version on the right
  assert.match(indexHtml, /class="footer-right[^"]*"[\s\S]*?Enterprise Logistics & Voyage Estimation Suite[\s\S]*?v1\.0\.1/, 'Footer right must contain suite text and v1.0.1');

  // CSS must style footer-cerebro-pill with dark/translucent aesthetic matching header capsules (no white background)
  assert.match(assistantCss, /html body footer\.app-footer #footer-cerebro-toggle\.footer-cerebro-pill[\s\S]*?background-color:\s*rgba\(255,\s*255,\s*255,\s*0\.06\)\s*!important;/, 'Pill must have dark translucent resting background');
  assert.doesNotMatch(assistantCss, /\.footer-cerebro-pill\s*\{[^}]*background:\s*(?:#ffffff|#fff|white|rgb\(255,\s*255,\s*255\))/i, 'Pill must not have white resting background');

  // Active state styling: translucent sky/indigo tint with border #38BDF8 / #818CF8
  assert.match(assistantCss, /\.footer-cerebro-pill\[aria-expanded="true"\][\s\S]*?background(?:-color)?:\s*rgba\(56,\s*189,\s*248,\s*0\.16\)\s*!important;/, 'Active pill must have translucent sky tint');
  assert.match(assistantCss, /\.footer-cerebro-pill\[aria-expanded="true"\][\s\S]*?border-color:\s*rgba\(56,\s*189,\s*248,\s*0\.65\)\s*!important;/, 'Active pill must have border');
});

test('2. Cerebro.ia trigger: Click-only activation, zero hover/mouseenter, and clean bottom margin over footer', () => {
  // No mouseenter or mouseover listener on toggle button in JS
  assert.doesNotMatch(assistantJs, /toggleButton\.addEventListener\("mouseenter"/, 'Must not have mouseenter listener');
  assert.doesNotMatch(assistantJs, /toggleButton\.addEventListener\("mouseover"/, 'Must not have mouseover listener');
  assert.doesNotMatch(assistantJs, /footerToggle\.addEventListener\("mouseenter"/, 'Must not have mouseenter on footerToggle');

  // Click listener on footerToggle
  assert.match(assistantJs, /footerToggle\.addEventListener\("click"/, 'footerToggle must toggle panel on click');

  // Panel must respect clean bottom margin over footer (>= 44px)
  assert.match(assistantCss, /\.sca-panel[\s\S]*?bottom:\s*max\(48px/, 'Panel must dock with clean bottom margin over footer');
  assert.match(assistantJs, /FOOTER_CLEARANCE\s*=\s*48/, 'clampPosition must enforce footer clearance');

  // Old floating lateral button is visually retired
  assert.match(assistantCss, /#sea-assistant-toggle[\s\S]*?display:\s*none\s*!important;/, 'Lateral tab must be hidden with display: none');
});

test('3. MADRE panel layout: balanced header with overflow-visible, scan button in left group, controls on right', () => {
  // Header must use flex justify-between items-center with gap-2, overflow-visible, and inline style isolation
  assert.match(madreDrawerSource, /className="drag-handle cursor-move bg-white border-b border-gray-100 p-3 flex justify-between items-center select-none w-full overflow-visible gap-2"/, 'Header must be overflow-visible and justify-between');
  assert.match(madreDrawerSource, /style=\{\{\s*display:\s*['"]flex['"],\s*justifyContent:\s*['"]space-between['"],\s*alignItems:\s*['"]center['"],\s*width:\s*['"]100%['"],\s*maxWidth:\s*['"]none['"],\s*position:\s*['"]static['"],\s*boxSizing:\s*['"]border-box['"]\s*\}\}/, 'Header must have strict flex inline style isolation');

  // Left group must contain avatar, MADRE title without aggressive truncation (whitespace-nowrap shrink-0), and scan button
  assert.match(madreDrawerSource, /<img src="\/MADRE\.png"/, 'Left group must contain MADRE avatar');
  assert.match(madreDrawerSource, />MADRE<\/span>/, 'Left group must contain MADRE title');
  assert.match(madreDrawerSource, /id="btn-madre-scan-screen"/, 'Left group must contain Scan button');

  // Right group (madre-header-controls) must contain controls: mute, expand, reset, close and push to right margin
  assert.match(madreDrawerSource, /className="madre-header-controls flex flex-row items-center justify-end gap-1\.5 shrink-0"/);
  assert.match(madreDrawerSource, /style=\{\{\s*marginLeft:\s*['"]auto['"]\s*\}\}/, 'Right controls must have marginLeft auto to dock to right edge');
  assert.match(madreDrawerSource, /onClick=\{toggleMute\}/, 'Right controls must contain mute toggle');
  assert.match(madreDrawerSource, /setIsExpanded\(!isExpanded\)/, 'Right controls must contain expand toggle');
  assert.match(madreDrawerSource, /onClick=\{handleReset\}/, 'Right controls must contain reset button');
  assert.match(madreDrawerSource, /onClick=\{handleClose\}/, 'Right controls must contain close button');

  // Global header CSS must exclude MADRE drag-handle
  assert.match(indexHtml, /header:not\(\.drag-handle\):not\(\.madre-header\)/, 'Bare header rules must exclude .drag-handle');
});

test('4. MADRE panel generous initial dimensions & footer clearance: generous initial width/height without needing expand', () => {
  // Aside docked above footer at bottom: 44px
  assert.match(madreDrawerSource, /bottom:\s*['"]44px['"]/, 'MADRE aside must have bottom: 44px');

  // Generous initial width min(620px, calc(100vw - 120px))
  assert.match(madreDrawerSource, /min\(620px,\s*calc\(100vw\s*-\s*120px\)\)/, 'MADRE aside must have generous initial width ~620px');

  // Generous initial height min(74vh, 680px) and minHeight 520px
  assert.match(madreDrawerSource, /min\(74vh,\s*680px\)/, 'MADRE aside must have generous initial height ~74vh');
  assert.match(madreDrawerSource, /minHeight:\s*['"]520px['"]/, 'MADRE aside must have minHeight 520px');

  // Chat body uses flex-1 min-h-0 and overflow-y-auto to prevent collapsed layout
  assert.match(madreDrawerSource, /className="flex-1 min-h-0 overflow-y-auto max-h-\[60vh\] bg-gray-50 p-4 flex flex-col gap-3"/, 'Chat body must be flex-1 min-h-0 overflow-y-auto');

  // Input placeholder matches Comenta a MADRE...
  assert.match(madreDrawerSource, /Comenta a MADRE\.\.\./, 'Input placeholder must match Comenta a MADRE...');
});
