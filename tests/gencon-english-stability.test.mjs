import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { stabilizeGenconHtml, formatMaritimeDate } from '../src/utils/genconPrintHelper.mjs';

const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const recapEditorBridgeSource = await readFile(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');

test('GENCON document standardizes place of contract to London (UK) in English by default', () => {
  const sampleHtml = `
    <div class="gencon-grid">
      <td class="gencon-box"><span class="lbl-place">Madrid (España)</span>, <span class="lbl-date">04 June 2026</span></td>
    </div>
  `;

  const stabilized = stabilizeGenconHtml(sampleHtml, {}, {});
  assert.match(stabilized, /London \(UK\)/);
  assert.doesNotMatch(stabilized, /Madrid \(España\)/);
  assert.doesNotMatch(stabilized, /Madrid \(Spain\)/);
});

test('Real operation charterer data is never overwritten by Charterers TBA placeholder', () => {
  const sampleHtml = `
    <div class="gencon-grid">
      <td class="gencon-box"><div class="lbl-chr-name">Charterers TBA</div></td>
      <td class="gencon-box"><div class="lbl-own-name">Owners TBA</div></td>
    </div>
  `;

  const workflow = {
    charterer_details_json: {
      companyName: 'AGROBULK TRADING S.A.',
      vatNumber: 'ESA12345678',
    },
    owner_proposal_json: {
      ownerLegalName: 'ATLANTIC SHIPPING CORP',
    },
  };

  const stabilized = stabilizeGenconHtml(sampleHtml, workflow, {});
  assert.match(stabilized, /AGROBULK TRADING S\.A\./);
  assert.doesNotMatch(stabilized, /Charterers TBA/);
  assert.match(stabilized, /ATLANTIC SHIPPING CORP/);
  assert.doesNotMatch(stabilized, /Owners TBA/);
});

test('Repeated silent refreshes preserve stable English contract without flipping language or data', () => {
  const initialHtml = `
    <div class="gencon-grid">
      <span class="lbl-place">London (UK)</span>
      <span class="lbl-date">22 December 2026</span>
      <div class="lbl-chr-name">GLOBAL GRAIN EXPORTERS LTD</div>
      <div class="lbl-own-name">SEAFARER BULK LTD</div>
    </div>
  `;

  const workflow = {
    final_recap_json: {
      chartererCompanyName: 'GLOBAL GRAIN EXPORTERS LTD',
      ownerCompanyName: 'SEAFARER BULK LTD',
    },
  };

  // Simulate multiple silent background polling cycles
  let current = initialHtml;
  for (let i = 0; i < 10; i++) {
    current = stabilizeGenconHtml(current, workflow, {});
    assert.match(current, /London \(UK\)/);
    assert.match(current, /GLOBAL GRAIN EXPORTERS LTD/);
    assert.match(current, /SEAFARER BULK LTD/);
    assert.doesNotMatch(current, /Madrid/);
    assert.doesNotMatch(current, /Charterers TBA/);
    assert.doesNotMatch(current, /Owners TBA/);
  }
});

test('index.html syncGencon is strictly scoped to #gc-print-view to avoid corrupting active viewers', () => {
  assert.match(indexSource, /const printView = document\.getElementById\('gc-print-view'\);/);
  assert.match(indexSource, /if \(!printView\) return;/);
  assert.match(indexSource, /const u = \(cls, val\) => printView\.querySelectorAll\(cls\)\.forEach/);
  // Default place in index.html form is London (UK)
  assert.match(indexSource, /id="gc-place"[^>]*value="London \(UK\)"/);
});

test('recapEditorBridge resolves real charterer and owner from all workflow layers and defaults to London (UK)', () => {
  // Default place in recapEditorBridge defaults to London (UK)
  assert.match(recapEditorBridgeSource, /London \(UK\)/);
  // Box 4 resolution inspects all layers before fallback
  assert.match(recapEditorBridgeSource, /chDetails\.companyName \|\|\s*chDetails\.charterer_company_name \|\|\s*finalRecap\.chartererCompanyName/);
  // Signature block resolution inspects all layers before fallback
  assert.match(recapEditorBridgeSource, /ch\.companyName \|\|\s*ch\.charterer_company_name \|\|\s*fn\.chartererCompanyName/);
});
