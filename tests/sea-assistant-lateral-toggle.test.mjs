import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const indexHtml = readFileSync(path.resolve("index.html"), "utf8");
const assistantCss = readFileSync(path.resolve("assets/css/sea-assistant.css"), "utf8");
const assistantJs = readFileSync(path.resolve("src/sea-assistant-entry.js"), "utf8");

test("1. HTML structure: #sea-assistant-toggle is lateral chevron tab above LAYCAN", () => {
  // Must preserve required ID, class and ARIA attributes
  assert.match(indexHtml, /id="sea-assistant-toggle"/, "Must retain id='sea-assistant-toggle'");
  assert.match(indexHtml, /class="sea-assistant-fab"/, "Must retain class='sea-assistant-fab'");
  assert.match(indexHtml, /aria-controls="sea-assistant-panel"/, "Must retain aria-controls='sea-assistant-panel'");
  assert.match(indexHtml, /aria-expanded="false"/, "Must initialize with aria-expanded='false'");

  // Must have chevron-left icon initially (< when closed)
  assert.match(
    indexHtml,
    /<i[^>]*class="[^"]*fa-chevron-left[^"]*sca-toggle-chevron[^"]*"[^>]*>/,
    "Must contain fa-chevron-left (<) icon when closed"
  );

  // Must retain alert badge
  assert.match(indexHtml, /class="sea-assistant-alert-badge" hidden/, "Must retain sea-assistant-alert-badge");
});

test("2. CSS specifications: lateral compact tab pegged to right border above LAYCAN", () => {
  // Position, geometry and placement
  assert.match(assistantCss, /position:\s*fixed;/);
  assert.match(assistantCss, /right:\s*0;/);
  assert.match(assistantCss, /bottom:\s*112px;/);
  assert.match(assistantCss, /z-index:\s*2147483400;/);
  assert.match(assistantCss, /width:\s*24px;/);
  assert.match(assistantCss, /height:\s*38px;/);

  // Border radii (curved on left edge, flat on right screen edge)
  assert.match(assistantCss, /border-top-left-radius:\s*8px;/);
  assert.match(assistantCss, /border-bottom-left-radius:\s*8px;/);
  assert.match(assistantCss, /border-right:\s*none;/);

  // Theme colors and shadow
  assert.match(assistantCss, /background:\s*#0B1F3A;/i);
  assert.match(assistantCss, /border:\s*1px solid #1E293B;/i);
  assert.match(assistantCss, /box-shadow:\s*0 2px 8px rgba\(15,\s*23,\s*42,\s*0\.16\);/);

  // Mobile layout keeps lateral tab above LAYCAN
  assert.match(assistantCss, /@media \(max-width:\s*560px\)/);
});

test("3. RTL styling: mirrored alignment in RTL mode", () => {
  assert.match(indexHtml, /html\[dir="rtl"\]\s+\.sea-assistant-fab/);
  assert.match(indexHtml, /left:\s*0\s*!important/);
});

test("4. JS behavior: click toggle (zero hover), footer pill integration, outside click close, and chevron swap", () => {
  // Strict zero hover: mouseenter/mouseover listeners removed
  assert.doesNotMatch(assistantJs, /toggleButton\.addEventListener\("mouseenter"/, "Must not have mouseenter listener");
  assert.doesNotMatch(assistantJs, /toggleButton\.addEventListener\("mouseover"/, "Must not have mouseover listener");
  assert.match(assistantJs, /toggleButton\.addEventListener\("click"/, "Must retain click toggle on toggleButton");
  assert.match(assistantJs, /footerToggle\.addEventListener\("click"/, "Must support click toggle on footerToggle");

  // Chevron swap between left (<) and right (>)
  assert.match(assistantJs, /chevron\.classList\.remove\("fa-chevron-left"\)/);
  assert.match(assistantJs, /chevron\.classList\.add\("fa-chevron-right"\)/);
  assert.match(assistantJs, /chevron\.classList\.remove\("fa-chevron-right"\)/);
  assert.match(assistantJs, /chevron\.classList\.add\("fa-chevron-left"\)/);

  // Click outside to close (without accidental closing while interacting inside panel)
  assert.match(assistantJs, /document\.addEventListener\("click",\s*\(event\)\s*=>/);
  assert.match(assistantJs, /panel\.contains\(target\)\s*\|\|\s*toggleButton\.contains\(target\)/);
});
