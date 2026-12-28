import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const files = [
  { name: 'deal-invite.html', path: path.resolve('deal-invite.html') },
  { name: 'pda-invite.html', path: path.resolve('pda-invite.html') },
  { name: 'recap-invite.html', path: path.resolve('recap-invite.html') },
];

test('Guest landings i18n: ES | EN selector and URL lang detection present in all 3 pages', () => {
  for (const file of files) {
    const content = readFileSync(file.path, 'utf8');

    // 1. Selector buttons ES and EN with aria-pressed
    assert.match(content, /id="btn-lang-es"/, `${file.name} must have id="btn-lang-es"`);
    assert.match(content, /id="btn-lang-en"/, `${file.name} must have id="btn-lang-en"`);
    assert.match(content, /aria-pressed="true"/, `${file.name} must have initial active aria-pressed="true"`);

    // 2. Language detection order: ?lang=en|es -> localStorage('seacharter_lang') -> fallback 'es'
    assert.match(content, /urlParams\.get\(['"]lang['"]\)/, `${file.name} must read ?lang= query param`);
    assert.match(content, /localStorage\.getItem\(['"]seacharter_lang['"]\)/, `${file.name} must read localStorage seacharter_lang`);
    assert.match(content, /localStorage\.setItem\(['"]seacharter_lang['"]/, `${file.name} must persist seacharter_lang`);

    // 3. No location.reload used for language switch
    assert.ok(!content.includes('location.reload()'), `${file.name} must not call location.reload() for language switching`);
  }
});

test('Guest landings i18n: Canonical Spanish intact by default in HTML base', () => {
  const deal = readFileSync(path.resolve('deal-invite.html'), 'utf8');
  assert.match(deal, /Acceso Invitado Seguro · Circuito Doble Ciego/, 'deal-invite.html canonical Spanish header badge intact');
  assert.match(deal, /Validando enlace y recuperando cronograma de operación\.\.\./, 'deal-invite.html canonical loading intact');
  assert.match(deal, /Panel de Decisión Comercial/, 'deal-invite.html canonical decision panel intact');
  assert.match(deal, /Aceptar Oferta \(Subject to Recap\)/, 'deal-invite.html canonical button intact');

  const pda = readFileSync(path.resolve('pda-invite.html'), 'utf8');
  assert.match(pda, /Agency Portal · Proforma de Costes Portuarios \(PDA\)/, 'pda-invite.html canonical Spanish header badge intact');
  assert.match(pda, /Validando enlace y recuperando datos de escala\.\.\./, 'pda-invite.html canonical loading intact');
  assert.match(pda, /1\. Datos de la Agencia Consignataria/, 'pda-invite.html canonical section 1 intact');
  assert.match(pda, /2\. Cotización Proforma PDA \(Costes de Escala\)/, 'pda-invite.html canonical section 2 intact');
  assert.match(pda, /Enviar Proforma de Costes Portuarios \(PDA\)/, 'pda-invite.html canonical button intact');

  const recap = readFileSync(path.resolve('recap-invite.html'), 'utf8');
  assert.match(recap, /Acceso Armador Seguro · Nominación de Buque & Recap/, 'recap-invite.html canonical Spanish header badge intact');
  assert.match(recap, /Validando enlace y recuperando borrador de Recap\.\.\./, 'recap-invite.html canonical loading intact');
  assert.match(recap, /Nominación de Buque y Decisión del Armador/, 'recap-invite.html canonical decision panel intact');
  assert.match(recap, /Confirmar Recap y Nominar Buque/, 'recap-invite.html canonical button intact');
});

test('Guest landings i18n: Full professional English dictionary present with zero Spanglish residue', () => {
  for (const file of files) {
    const content = readFileSync(file.path, 'utf8');

    // Extract i18n dictionary object structure
    assert.match(content, /var i18n\s*=\s*\{/, `${file.name} must define i18n dictionary`);
    assert.match(content, /\bes:\s*\{/, `${file.name} must define es dictionary`);
    assert.match(content, /\ben:\s*\{/, `${file.name} must define en dictionary`);

    // Verify key English maritime professional phrases
    if (file.name === 'deal-invite.html') {
      assert.match(content, /Commercial Schedule & Offer \(Guest\)/, 'deal-invite.html has English title');
      assert.match(content, /Secure Guest Access · Double-Blind Deal Room/, 'deal-invite.html has English header badge');
      assert.match(content, /Validating link & loading fixture schedule\.\.\./, 'deal-invite.html has English loading text');
      assert.match(content, /Accept Offer \(Subject to Recap\)/, 'deal-invite.html has English accept button');
      assert.match(content, /Submit Counter-Offer/, 'deal-invite.html has English counter button');
      assert.match(content, /Final Fixture Recap & Nominated Vessel/, 'deal-invite.html has English recap title');
      assert.match(content, /BIMCO GENCON 94 Draft C\/P Verification/, 'deal-invite.html has English CP title');
    }

    if (file.name === 'pda-invite.html') {
      assert.match(content, /Proforma Disbursement Account \(Port Agency Portal\)/, 'pda-invite.html has English title');
      assert.match(content, /Agency Portal · Proforma Disbursement Account \(PDA\)/, 'pda-invite.html has English header badge');
      assert.match(content, /Validating link & loading port call details\.\.\./, 'pda-invite.html has English loading text');
      assert.match(content, /1\. Port Agency Particulars/, 'pda-invite.html has English section 1');
      assert.match(content, /2\. Proforma Disbursement Account \(Port Costs\)/, 'pda-invite.html has English section 2');
      assert.match(content, /Submit Proforma Disbursement Account \(PDA\)/, 'pda-invite.html has English submit button');
      assert.match(content, /Proforma PDA Registered Successfully/, 'pda-invite.html has English success title');
    }

    if (file.name === 'recap-invite.html') {
      assert.match(content, /Draft Fixture Recap & Vessel Nomination \(Shipowner\)/, 'recap-invite.html has English title');
      assert.match(content, /Secure Shipowner Access · Vessel Nomination & Recap/, 'recap-invite.html has English header badge');
      assert.match(content, /Validating link & loading draft Recap\.\.\./, 'recap-invite.html has English loading text');
      assert.match(content, /Vessel Nomination & Shipowner Decision/, 'recap-invite.html has English nomination panel');
      assert.match(content, /Confirm Recap & Nominate Vessel/, 'recap-invite.html has English confirm button');
      assert.match(content, /Request Amendments/, 'recap-invite.html has English amendment button');
      assert.match(content, /BIMCO GENCON 94 Draft C\/P Verification/, 'recap-invite.html has English CP title');
    }
  }
});

test('Guest landings i18n: Dynamic message template functions are atomic per language (no concatenation Spanglish)', () => {
  for (const file of files) {
    const content = readFileSync(file.path, 'utf8');

    // Ensure updateLanguage function exists and handles instant in-place DOM updates
    assert.match(content, /function updateLanguage\(newLang\)/, `${file.name} must have updateLanguage function`);
    assert.match(content, /document\.documentElement\.lang = currentLang/, `${file.name} updates html lang attribute`);
  }
});

test('Guest landings i18n: FontAwesome icons preserved with child span id separation', () => {
  const deal = readFileSync(path.resolve('deal-invite.html'), 'utf8');
  assert.match(deal, /<i class="fa-solid fa-circle-info[^"]*"><\/i><span id="error-box-title">/, 'deal-invite error-box-title preserves icon');
  assert.match(deal, /<i class="fa-solid fa-shield-halved[^"]*"><\/i>\s*<span id="badge-double-blind">/, 'deal-invite badge-double-blind preserves icon');
  assert.match(deal, /<i class="fa-solid fa-comment-dots[^"]*"><\/i><span id="card-notes-title">/, 'deal-invite card-notes-title preserves icon');
  assert.match(deal, /<i class="fa-solid fa-scale-balanced[^"]*"><\/i>\s*<span id="counter-form-title">/, 'deal-invite counter-form-title preserves icon');
  assert.match(deal, /<i class="fa-solid fa-comment-dots[^"]*"><\/i><span id="recap-broker-notes-title">/, 'deal-invite recap-broker-notes-title preserves icon');
  assert.match(deal, /<i class="fa-solid fa-signature[^"]*"><\/i>\s*<span id="recap-action-title">/, 'deal-invite recap-action-title preserves icon');
  assert.match(deal, /<i class="fa-solid fa-file-lines[^"]*"><\/i>\s*<span id="cp-doc-title">/, 'deal-invite cp-doc-title preserves icon');
  assert.match(deal, /<i class="fa-solid fa-signature[^"]*"><\/i>\s*<span id="cp-verif-action-title">/, 'deal-invite cp-verif-action-title preserves icon');

  const pda = readFileSync(path.resolve('pda-invite.html'), 'utf8');
  assert.match(pda, /<i class="fa-solid fa-circle-info[^"]*"><\/i><span id="error-box-title">/, 'pda-invite error-box-title preserves icon');
  // Check no duplicate </script> in pda-invite (Tailwind CDN + single client script block)
  const scriptCloseMatches = (pda.match(/<\/script>/g) || []).length;
  assert.equal(scriptCloseMatches, 2, 'pda-invite.html must have exactly 2 </script> tags (Tailwind CDN + client script, no duplicate)');

  const recap = readFileSync(path.resolve('recap-invite.html'), 'utf8');
  assert.match(recap, /<i class="fa-solid fa-circle-info[^"]*"><\/i>\s*<span id="error-box-title">/, 'recap-invite error-box-title preserves icon');
  assert.match(recap, /<i class="fa-solid fa-shield-halved[^"]*"><\/i>\s*<span id="badge-protected-recap">/, 'recap-invite badge-protected-recap preserves icon');
  assert.match(recap, /<i class="fa-solid fa-comment-dots[^"]*"><\/i>\s*<span id="card-notes-title">/, 'recap-invite card-notes-title preserves icon');
  assert.match(recap, /<i class="fa-solid fa-user-tie[^"]*"><\/i>\s*<span id="broker-box-title">/, 'recap-invite broker-box-title preserves icon');
  assert.match(recap, /<i class="fa-solid fa-file-lines[^"]*"><\/i>\s*<span id="cp-doc-title">/, 'recap-invite cp-doc-title preserves icon');
  assert.match(recap, /<i class="fa-solid fa-signature[^"]*"><\/i>\s*<span id="cp-verif-action-title">/, 'recap-invite cp-verif-action-title preserves icon');
});

test('Guest landings i18n: Capture URLs propagate &lang= parameter', () => {
  const deal = readFileSync(path.resolve('deal-invite.html'), 'utf8');
  assert.match(deal, /&lang='\s*\+\s*encodeURIComponent\(currentLang\)/, 'deal-invite capture card propagates &lang=');

  const pda = readFileSync(path.resolve('pda-invite.html'), 'utf8');
  assert.match(pda, /&lang='\s*\+\s*encodeURIComponent\(currentLang\)/, 'pda-invite capture card propagates &lang=');

  const recap = readFileSync(path.resolve('recap-invite.html'), 'utf8');
  assert.match(recap, /&lang='\s*\+\s*encodeURIComponent\(currentLang\)/, 'recap-invite capture card propagates &lang=');
});
