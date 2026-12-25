import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);

const moduleCache = new Map();

function loadTs(relPath) {
  let fullPath = path.resolve(relPath);
  if (path.extname(fullPath) === '') {
    fullPath += '.ts';
  } else if (fullPath.endsWith('.js')) {
    fullPath = fullPath.replace(/\.js$/, '.ts');
  }
  if (moduleCache.has(fullPath)) {
    return moduleCache.get(fullPath);
  }
  const code = readFileSync(fullPath, 'utf8');
  const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
  const mod = { exports: {} };
  moduleCache.set(fullPath, mod.exports);
  const customRequire = (p) => {
    if (p.startsWith('.')) {
      const resolved = path.resolve(path.dirname(fullPath), p);
      return loadTs(resolved);
    }
    return require(p);
  };
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, customRequire);
  moduleCache.set(fullPath, mod.exports);
  return mod.exports;
}

const sendCircularEmailModule = loadTs('./netlify/functions/send-circular-email.ts');
const sendCircularHandler = sendCircularEmailModule.default;
const { buildCircularEmailHtml, buildCircularEmailText } = sendCircularEmailModule;

test('a) en por defecto y es opcional, logo único width="175" height="44", preheader mso-hide:all, wrapper condicional MSO de 600px y botón bulletproof #0284c7', async () => {
  // 1. English (default)
  const reqEn = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_only: true,
      pol: 'BARCELONA',
      pod: 'ALEXANDRIA',
      cargo: 'Steel Coils',
      quantityMt: 8500,
      laycan: '10-15 Feb 2026',
      terms: 'FLT BSS 1/1',
      loadRate: 2000,
      dischRate: 2500,
      freightIndication: '32.50',
      freightMode: 'WITH_INDICATION',
      commissionPct: 1.25,
      chartererName: 'Global Commodities Ltd',
    }),
  });

  const resEn = await sendCircularHandler(reqEn, {});
  assert.equal(resEn.status, 200);
  const dataEn = await resEn.json();

  assert.equal(dataEn.ok, true);
  assert.equal(dataEn.lang, 'en');
  assert.match(dataEn.email_subject, /Charter Core PRO — Firm Cargo Circular · BARCELONA → ALEXANDRIA/);
  assert.match(dataEn.email_html, /lang="en"/);

  // Logo: exactly 1 img tag with width="175" and height="44"
  const imgMatches = dataEn.email_html.match(/<img\b[^>]*>/gi) || [];
  assert.equal(imgMatches.length, 1, 'Debe haber exactamente 1 imagen (el logo de cabecera)');
  assert.match(imgMatches[0], /width="175"/);
  assert.match(imgMatches[0], /height="44"/);

  // Preheader with mso-hide:all
  assert.match(dataEn.email_html, /mso-hide:all/);
  assert.match(dataEn.email_html, /Firm Cargo Order · BARCELONA → ALEXANDRIA/);

  // Conditional MSO wrapper 600px
  assert.match(dataEn.email_html, /<!--\[if mso\]><table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" width="600"><tr><td width="600"><!\[endif\]-->/);
  assert.match(dataEn.email_html, /<\/table><!--\[if mso\]><\/td><\/tr><\/table><!\[endif\]-->/);

  // Bulletproof CTA button #0284c7
  assert.match(dataEn.email_html, /bgcolor="#0284c7"/);
  assert.match(dataEn.email_html, /border:\s*12px\s*solid\s*#0284c7/);
  assert.match(dataEn.email_html, /SUBMIT VESSEL &amp; BEST FREIGHT RATE/);

  // Header badge and Zero-leak notice
  assert.match(dataEn.email_html, /CARGO CIRCULAR · FIRM INQUIRY/);
  assert.match(dataEn.email_html, /Zero-Leak Confidentiality Notice:/);

  // 2. Spanish (lang: 'es')
  const reqEs = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_only: true,
      lang: 'es',
      pol: 'CASTELLÓN',
      pod: 'CASABLANCA',
      cargo: 'Fertilizante a granel',
      quantityMt: 6000,
      laycan: '01-05 Mar 2026',
    }),
  });

  const resEs = await sendCircularHandler(reqEs, {});
  const dataEs = await resEs.json();

  assert.equal(dataEs.ok, true);
  assert.equal(dataEs.lang, 'es');
  assert.match(dataEs.email_subject, /Charter Core PRO — Circular Marítima Firme · CASTELLÓN → CASABLANCA/);
  assert.match(dataEs.email_html, /lang="es"/);
  assert.match(dataEs.email_html, /Orden de Carga Firme · CASTELLÓN → CASABLANCA/);
  assert.match(dataEs.email_html, /ENVIAR BUQUE Y MEJOR FLETE/);
  assert.match(dataEs.email_html, /Aviso breve de confidencialidad Zero-Leak:/);
  assert.match(dataEs.email_html, /Estimados Armadores y Fletadores de Buques/);
  assert.match(dataEs.email_html, /Términos de Carga \/ Descarga:/);
});

test('b) Zero-Leak estricto: CHARTERER real oculto por defecto (y visible únicamente con revealCharterer: true), y ausencia total de Break-Even, Margen o TCE tanto en HTML como en texto', async () => {
  // 1. Default (revealCharterer: false / omitido) -> Nombre real oculto
  const reqShielded = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_only: true,
      chartererName: 'Top Secret Swiss Trading S.A.',
      breakEven: 24.50,
      ownerMargin: 3.20,
      tce: 14500,
      internalOpex: 5000,
      privateNotes: 'Target rate is 27.00, do not go below 24.50',
    }),
  });

  const resShielded = await sendCircularHandler(reqShielded, {});
  const dataShielded = await resShielded.json();

  // Charterer must be shielded
  assert.doesNotMatch(dataShielded.email_html, /Top Secret Swiss Trading/);
  assert.doesNotMatch(dataShielded.email_text, /Top Secret Swiss Trading/);
  assert.match(dataShielded.email_html, /Verified Direct Charterer \(Zero-Leak Protected\)/);
  assert.match(dataShielded.email_text, /Verified Direct Charterer \(Zero-Leak Protected\)/);

  // Private negotiation metrics must NEVER appear
  assert.doesNotMatch(dataShielded.email_html, /Break-Even/i);
  assert.doesNotMatch(dataShielded.email_text, /Break-Even/i);
  assert.doesNotMatch(dataShielded.email_html, /ownerMargin/i);
  assert.doesNotMatch(dataShielded.email_text, /ownerMargin/i);
  assert.doesNotMatch(dataShielded.email_html, /\bTCE\b/);
  assert.doesNotMatch(dataShielded.email_text, /\bTCE\b/);
  assert.doesNotMatch(dataShielded.email_html, /internalOpex/i);
  assert.doesNotMatch(dataShielded.email_text, /internalOpex/i);
  assert.doesNotMatch(dataShielded.email_html, /Target rate is 27\.00/);
  assert.doesNotMatch(dataShielded.email_text, /Target rate is 27\.00/);

  // 2. Explicit revealCharterer: true -> Charterer visible
  const reqRevealed = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_only: true,
      chartererName: 'Direct Disclosed Charterer Corp',
      revealCharterer: true,
    }),
  });

  const resRevealed = await sendCircularHandler(reqRevealed, {});
  const dataRevealed = await resRevealed.json();

  assert.match(dataRevealed.email_html, /Direct Disclosed Charterer Corp/);
  assert.match(dataRevealed.email_text, /Direct Disclosed Charterer Corp/);

  // 3. Spanish zero-leak default charterer label
  const reqEsShielded = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_only: true,
      lang: 'es',
      chartererName: 'Naviera Privada Import Export',
      revealCharterer: false,
    }),
  });

  const resEsShielded = await sendCircularHandler(reqEsShielded, {});
  const dataEsShielded = await resEsShielded.json();

  assert.doesNotMatch(dataEsShielded.email_html, /Naviera Privada Import Export/);
  assert.match(dataEsShielded.email_html, /Fletador Directo Verificado \(Protegido Zero-Leak\)/);
  assert.match(dataEsShielded.email_text, /Fletador Directo Verificado \(Protegido Zero-Leak\)/);
});

test('c) preview_only: true devuelve HTML y texto completos SIN invocar Resend', async () => {
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    fetchCalled = true;
    return originalFetch(...args);
  };

  try {
    const req = new Request('https://seacharter.com/api/send-circular-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preview_only: true,
        recipients: [{ email: 'shipowner@fleet.com' }],
        pol: 'VALENCIA',
        pod: 'TANGIER',
      }),
    });

    const res = await sendCircularHandler(req, {});
    assert.equal(res.status, 200);
    const data = await res.json();

    assert.equal(data.ok, true);
    assert.equal(data.email_sent, false);
    assert.equal(data.email_provider, 'preview');
    assert.ok(data.email_html && data.email_html.includes('<!DOCTYPE html>'));
    assert.ok(data.email_text && data.email_text.includes('VALENCIA → TANGIER'));
    assert.equal(fetchCalled, false, 'fetch NO debe ser invocado en modo preview_only');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('d) Envío multi-armador despacha correos individuales (1 destinatario en to), envía bcc + reply_to cuando sendCopyToBroker: true, omite bcc cuando sendCopyToBroker: false y deduplica si brokerEmail === recipient.email', async () => {
  const dispatchedCalls = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com/emails')) {
      const payload = JSON.parse(options.body);
      dispatchedCalls.push(payload);
      return new Response(JSON.stringify({ id: `mock-resend-${Date.now()}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(url, options);
  };

  const oldResendKey = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 're_test_mock_123456';

  try {
    // 1. Envío a 2 armadores distintos con copia al bróker
    const reqMulti = new Request('https://seacharter.com/api/send-circular-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipients: [
          { email: 'armador1@medfleet.com', name: 'Med Fleet S.A.' },
          { email: 'armador2@bulkcarrier.com', name: 'Bulk Carrier Ltd' },
        ],
        brokerEmail: 'broker@chartercorepro.com',
        sendCopyToBroker: true,
        pol: 'TARRAGONA',
        pod: 'SFAX',
        cargo: 'Clay in bulk',
      }),
    });

    const resMulti = await sendCircularHandler(reqMulti, {});
    const dataMulti = await resMulti.json();

    assert.equal(dataMulti.ok, true);
    assert.equal(dataMulti.total_count, 2);
    assert.equal(dataMulti.sent_count, 2);
    assert.equal(dataMulti.broker_copy_sent, true);
    assert.equal(dataMulti.broker_copy_email, 'broker@chartercorepro.com');
    assert.equal(dispatchedCalls.length, 2, 'Debe despachar exactamente 2 llamadas individuales a Resend');

    // Cada llamada debe tener exactamente 1 destinatario en to (Zero-Leak entre armadores)
    assert.deepEqual(dispatchedCalls[0].to, ['armador1@medfleet.com']);
    assert.equal(dispatchedCalls[0].reply_to, 'broker@chartercorepro.com');
    assert.deepEqual(dispatchedCalls[0].bcc, ['broker@chartercorepro.com']);

    assert.deepEqual(dispatchedCalls[1].to, ['armador2@bulkcarrier.com']);
    assert.equal(dispatchedCalls[1].reply_to, 'broker@chartercorepro.com');
    assert.deepEqual(dispatchedCalls[1].bcc, ['broker@chartercorepro.com']);

    // 2. sendCopyToBroker: false -> NO debe incluir BCC
    dispatchedCalls.length = 0;
    const reqNoBcc = new Request('https://seacharter.com/api/send-circular-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipientEmail: 'armador3@shipping.com',
        brokerEmail: 'broker@chartercorepro.com',
        sendCopyToBroker: false,
      }),
    });

    const resNoBcc = await sendCircularHandler(reqNoBcc, {});
    const dataNoBcc = await resNoBcc.json();

    assert.equal(dataNoBcc.sent_count, 1);
    assert.equal(dispatchedCalls.length, 1);
    assert.equal(dispatchedCalls[0].reply_to, 'broker@chartercorepro.com');
    assert.equal(dispatchedCalls[0].bcc, undefined, 'BCC debe ser omitido cuando sendCopyToBroker sea false');

    // 3. Deduplicación si brokerEmail === recipient.email
    dispatchedCalls.length = 0;
    const reqDedupe = new Request('https://seacharter.com/api/send-circular-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipientEmail: 'samebroker@desk.com',
        brokerEmail: 'samebroker@desk.com',
        sendCopyToBroker: true,
      }),
    });

    const resDedupe = await sendCircularHandler(reqDedupe, {});
    const dataDedupe = await resDedupe.json();

    assert.equal(dataDedupe.sent_count, 1);
    assert.equal(dispatchedCalls.length, 1);
    assert.deepEqual(dispatchedCalls[0].to, ['samebroker@desk.com']);
    assert.equal(dispatchedCalls[0].reply_to, 'samebroker@desk.com');
    assert.equal(dispatchedCalls[0].bcc, undefined, 'No debe duplicar destinatario en BCC si es igual al TO');
  } finally {
    globalThis.fetch = originalFetch;
    if (oldResendKey !== undefined) {
      process.env.RESEND_API_KEY = oldResendKey;
    } else {
      delete process.env.RESEND_API_KEY;
    }
  }
});

test('e) netlify/functions/send-circular-email.ts NO exporta config.path conflictivo con netlify.toml', () => {
  const source = readFileSync(path.resolve('./netlify/functions/send-circular-email.ts'), 'utf8');

  assert.doesNotMatch(
    source,
    /export\s+const\s+config\b/,
    'send-circular-email.ts NO debe exportar config ni config.path para evitar conflictos con netlify.toml'
  );

  const netlifyToml = readFileSync(path.resolve('./netlify.toml'), 'utf8');
  assert.match(
    netlifyToml,
    /from\s*=\s*"\/api\/send-circular-email"/,
    'netlify.toml debe incluir rewrite hacia /.netlify/functions/send-circular-email'
  );
});

test('f) Verificación en BrokerDeskWorkspace.jsx de eliminación de mailto / Copiar Outlook, presencia de Vista Previa HTML, Enviar por Resend y persistencia de seacharter_broker_copy_email', () => {
  const brokerDeskSource = readFileSync(path.resolve('./src/components/BrokerDeskWorkspace.jsx'), 'utf8');

  // Eliminación de botones antiguos mailto y Copiar Outlook
  assert.doesNotMatch(
    brokerDeskSource,
    /Abrir en Correo \(mailto:\)/,
    'BrokerDeskWorkspace NO debe contener el botón antiguo "Abrir en Correo (mailto:)"'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /Copiar Outlook/,
    'BrokerDeskWorkspace NO debe contener el botón antiguo "Copiar Outlook"'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /handleMailtoCircular/,
    'BrokerDeskWorkspace NO debe contener la función handleMailtoCircular'
  );

  // Presencia de controles nuevos
  assert.match(
    brokerDeskSource,
    /Mostrar Vista Previa HTML/,
    'Debe contener botón "Mostrar Vista Previa HTML"'
  );
  assert.match(
    brokerDeskSource,
    /Enviar Circular por Email \(Resend\)/,
    'Debe contener botón "Enviar Circular por Email (Resend)"'
  );
  assert.match(
    brokerDeskSource,
    /Copiar WhatsApp/,
    'Debe mantener botón "Copiar WhatsApp"'
  );
  assert.match(
    brokerDeskSource,
    /Copiar Circular/,
    'Debe mantener botón "Copiar Circular"'
  );

  // Persistencia de email de copia en localStorage bajo seacharter_broker_copy_email
  assert.match(
    brokerDeskSource,
    /seacharter_broker_copy_email/,
    'Debe persistir y recuperar el email de copia en localStorage bajo seacharter_broker_copy_email'
  );

  // Selector de idioma en el modal
  assert.match(
    brokerDeskSource,
    /English \(Default\)/,
    'Debe incluir selector English (Default)'
  );
  assert.match(
    brokerDeskSource,
    /Español/,
    'Debe incluir selector Español'
  );

  // Checkbox de blindaje del Fletador
  assert.match(
    brokerDeskSource,
    /Mostrar nombre del Fletador en la circular \(desactivar blindaje Zero-Leak\)/,
    'Debe incluir checkbox para mostrar fletador con blindaje Zero-Leak desactivable'
  );

  // Iframe con sandbox allow-same-origin
  assert.match(
    brokerDeskSource,
    /<iframe[\s\S]*?sandbox="allow-same-origin"/,
    'Vista previa HTML debe renderizarse en un iframe con sandbox="allow-same-origin"'
  );
});
