import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf-8');

test('1. Sidebar expanded state is set to 350px with flex: 0 0 350px and overflow visible', () => {
  // CSS rules for sidebar
  assert.match(indexHtml, /#app-navigation-sidebar\s*\{[\s\S]*?position:\s*relative\s*!important/);
  assert.match(indexHtml, /#app-navigation-sidebar\s*\{[\s\S]*?overflow:\s*visible\s*!important/);
  assert.match(indexHtml, /#app-navigation-sidebar\.is-expanded\s*\{[\s\S]*?width:\s*350px\s*!important/);
  assert.match(indexHtml, /#app-navigation-sidebar\.is-expanded\s*\{[\s\S]*?flex:\s*0\s+0\s+350px\s*!important/);

  // JS sets 350px when expanded
  assert.match(indexHtml, /sidebar\.style\.width\s*=\s*isSidebarExpanded\s*\?\s*['"]350px['"]\s*:\s*['"]56px['"]/);
  assert.match(indexHtml, /sidebar\.style\.flex\s*=\s*isSidebarExpanded\s*\?\s*['"]0\s+0\s+350px['"]/);
});

test('2. Original COLAPSAR button is visually hidden with display: none !important but preserved in DOM', () => {
  // Node exists in HTML
  assert.match(indexHtml, /id="btn-toggle-sidebar"/);
  assert.match(indexHtml, /onclick="toggleSidebarExpandCollapse\(\)"/);
  assert.match(indexHtml, /<span class="sidebar-text[^"]*">Colapsar<\/span>/);

  // CSS hides it
  assert.match(indexHtml, /#btn-toggle-sidebar,\s*\.sidebar-toggle-btn\s*\{[\s\S]*?display:\s*none\s*!important/);
});

test('3. Circular floating edge button of 26px x 26px is present with exact styles and arrow polyline', () => {
  // Edge button element exists
  assert.match(indexHtml, /id="btn-sidebar-edge-toggle"/);
  assert.match(indexHtml, /class="sidebar-collapse-edge-btn"/);
  assert.match(indexHtml, /onclick="toggleSidebarExpandCollapse\(\)"/);

  // Button styles
  assert.match(indexHtml, /\.sidebar-collapse-edge-btn\s*\{[\s\S]*?position:\s*absolute/);
  assert.match(indexHtml, /\.sidebar-collapse-edge-btn\s*\{[\s\S]*?top:\s*14px/);
  assert.match(indexHtml, /\.sidebar-collapse-edge-btn\s*\{[\s\S]*?right:\s*-13px/);
  assert.match(indexHtml, /\.sidebar-collapse-edge-btn\s*\{[\s\S]*?width:\s*26px/);
  assert.match(indexHtml, /\.sidebar-collapse-edge-btn\s*\{[\s\S]*?height:\s*26px/);
  assert.match(indexHtml, /\.sidebar-collapse-edge-btn\s*\{[\s\S]*?border-radius:\s*9999px/);

  // SVG icon attributes
  assert.match(indexHtml, /id="sidebar-edge-toggle-icon"[^>]*stroke-width="2\.2"/);
  assert.match(indexHtml, /polyline points="9 18 15 12 9 6"/); // collapsed >
});

test('4. toggleSidebarExpandCollapse toggles edge button arrow between < and >', () => {
  assert.match(indexHtml, /edgeToggleIcon\.innerHTML\s*=\s*isSidebarExpanded[\s\S]*?15 18 9 12 15 6[\s\S]*?9 18 15 12 9 6/);
});

test('5. Sidebar internal container has scroll styling', () => {
  assert.match(indexHtml, /overflow-y:\s*auto;\s*flex:\s*1\s+1\s+auto;\s*min-height:\s*0;/);
});
