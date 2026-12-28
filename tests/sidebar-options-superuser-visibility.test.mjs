import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf-8');

test('1. isSuperUserActive and window.isSuperUser are defined in index.html', () => {
  assert.match(indexHtml, /function isSuperUserActive\(\)/, 'isSuperUserActive function is defined');
  assert.match(indexHtml, /window\.isSuperUserActive\s*=\s*isSuperUserActive/, 'window.isSuperUserActive is exported');
  assert.match(indexHtml, /window\.isSuperUser\s*=\s*isSuperUserActive/, 'window.isSuperUser is exported');
});

test('2. ROLE_SIDEBAR_CONFIG hides Options for OWN, CHR, and BRK, and allows it for SUP', () => {
  // Extract ROLE_SIDEBAR_CONFIG block
  const configMatch = indexHtml.match(/const ROLE_SIDEBAR_CONFIG\s*=\s*Object\.freeze\(\{([\s\S]*?)\n\s*\}\);/);
  assert.ok(configMatch, 'ROLE_SIDEBAR_CONFIG is defined');
  const configBlock = configMatch[1];

  // Verify OWN
  const ownMatch = configBlock.match(/OWN:\s*Object\.freeze\(\{([\s\S]*?)\n\s*\}\)/);
  assert.ok(ownMatch, 'OWN role config exists');
  assert.match(ownMatch[1], /hideOpciones:\s*true/, 'OWN hides Options');

  // Verify CHR
  const chrMatch = configBlock.match(/CHR:\s*Object\.freeze\(\{([\s\S]*?)\n\s*\}\)/);
  assert.ok(chrMatch, 'CHR role config exists');
  assert.match(chrMatch[1], /hideOpciones:\s*true/, 'CHR hides Options');

  // Verify BRK
  const brkMatch = configBlock.match(/BRK:\s*Object\.freeze\(\{([\s\S]*?)\n\s*\}\)/);
  assert.ok(brkMatch, 'BRK role config exists');
  assert.match(brkMatch[1], /hideOpciones:\s*true/, 'BRK hides Options');

  // Verify SUP
  const supMatch = configBlock.match(/SUP:\s*Object\.freeze\(\{([\s\S]*?)\n\s*\}\)/);
  assert.ok(supMatch, 'SUP role config exists');
  assert.match(supMatch[1], /hideOpciones:\s*false/, 'SUP shows Options');
});

test('3. renderPrimaryNavigation conditions Options button visibility to isSuperUser', () => {
  assert.match(
    indexHtml,
    /const optionsContainer = document\.getElementById\('advanced-modules-btn'\)\?\.closest\('\.tools-dropdown-container'\);[\s\S]*?optionsContainer\.style\.display = isSuperUser \? '' : 'none';/,
    'optionsContainer display is set to empty string for isSuperUser and none otherwise'
  );
  assert.match(
    indexHtml,
    /if \(!isSuperUser && typeof closeAdvancedModulesMenu === 'function'\) \{\s*closeAdvancedModulesMenu\(\);\s*\}/,
    'closeAdvancedModulesMenu is called if not isSuperUser'
  );
});

test('4. renderAdvancedModulesMenu clears menu and closes when not Super User', () => {
  assert.match(
    indexHtml,
    /function renderAdvancedModulesMenu\(\) \{[\s\S]*?if \(!isSuperUser\) \{\s*menu\.innerHTML = '';[\s\S]*?closeAdvancedModulesMenu\(\);[\s\S]*?return;\s*\}/,
    'renderAdvancedModulesMenu guards against rendering for non-superusers'
  );
});

test('5. toggleAdvancedModulesMenu blocks opening dropdown when not Super User', () => {
  assert.match(
    indexHtml,
    /function toggleAdvancedModulesMenu\(event\) \{[\s\S]*?if \(!isSuperUser\) \{\s*(?:if \(typeof closeAdvancedModulesMenu === 'function'\) \{\s*)?closeAdvancedModulesMenu\(\);[\s\S]*?return;\s*\}/,
    'toggleAdvancedModulesMenu does not toggle open for non-superusers'
  );
});

test('6. setAccountRoleLock refreshes primary navigation and advanced modules menu', () => {
  assert.match(
    indexHtml,
    /window\.setAccountRoleLock = function\(role\) \{[\s\S]*?if \(typeof renderPrimaryNavigation === 'function'\) \{\s*renderPrimaryNavigation\(\);\s*\}[\s\S]*?if \(typeof renderAdvancedModulesMenu === 'function'\) \{\s*renderAdvancedModulesMenu\(\);\s*\}/,
    'setAccountRoleLock refreshes navigation and menu'
  );
});
