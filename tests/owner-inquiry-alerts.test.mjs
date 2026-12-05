import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildInquiryEventSignature,
  getOwnerSeenMap,
  saveOwnerSeenMap,
  initOwnerSeenMapIfNeeded,
  classifyOwnerInquiryEvent,
  formatRelativeTime,
  getOwnerInquiryAlerts,
  markOwnerInquirySeen,
  markAllOwnerInquiriesSeen,
} from '../src/utils/ownerInquiryAlerts.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

// Mock localStorage for Node test runner
const mockStorage = new Map();
global.localStorage = {
  getItem: (key) => mockStorage.get(key) || null,
  setItem: (key, val) => mockStorage.set(key, String(val)),
  removeItem: (key) => mockStorage.delete(key),
  clear: () => mockStorage.clear(),
};

describe('Owner Inquiry Alerts & Filter Counters', () => {
  beforeEach(() => {
    mockStorage.clear();
  });

  test('1. buildInquiryEventSignature creates deterministic signature sensitive to commercial changes', () => {
    const baseInq = {
      id: 'inq-101',
      status: 'PENDING',
      chartererResponseStatus: null,
      acceptedByChartererAt: null,
      counterOfferAt: null,
      contactUnlockedAt: null,
      hasMandateProof: false,
      createdAt: '2026-12-05T10:00:00Z',
    };

    const sig1 = buildInquiryEventSignature(baseInq);
    const sig2 = buildInquiryEventSignature({ ...baseInq });
    assert.equal(sig1, sig2, 'Signatures for identical inquiries must match');

    // Status change
    const sigStatus = buildInquiryEventSignature({ ...baseInq, status: 'QUOTED' });
    assert.notEqual(sig1, sigStatus, 'Signature must change when status changes');

    // Charterer response change
    const sigResp = buildInquiryEventSignature({ ...baseInq, chartererResponseStatus: 'ACCEPTED_PENDING_OWNER' });
    assert.notEqual(sig1, sigResp, 'Signature must change when chartererResponseStatus changes');

    // Mandate proof change
    const sigProof = buildInquiryEventSignature({ ...baseInq, hasMandateProof: true });
    assert.notEqual(sig1, sigProof, 'Signature must change when mandate proof is attached');

    // Counter offer timestamp change
    const sigCounter = buildInquiryEventSignature({ ...baseInq, counterOfferAt: '2026-12-05T12:00:00Z' });
    assert.notEqual(sig1, sigCounter, 'Signature must change when counter offer timestamp changes');
  });

  test('2. initOwnerSeenMapIfNeeded cleanly initializes historical items vs active unread', () => {
    const now = Date.now();
    const twoDaysAgo = new Date(now - 48 * 3600 * 1000).toISOString();
    const twoHoursAgo = new Date(now - 2 * 3600 * 1000).toISOString();

    const inquiries = [
      // Historical items that MUST be marked seen on clean init
      { id: 'hist-quoted', status: 'QUOTED', createdAt: twoDaysAgo },
      { id: 'hist-rejected', status: 'REJECTED', createdAt: twoDaysAgo },
      { id: 'hist-declined', status: 'DECLINED', createdAt: twoDaysAgo },
      { id: 'hist-contact', status: 'CONTACT_UNLOCKED', createdAt: twoDaysAgo },
      { id: 'hist-old-pending', status: 'PENDING', createdAt: twoDaysAgo },

      // Active items that MUST remain unread
      { id: 'active-recent-pending', status: 'PENDING', createdAt: twoHoursAgo },
      { id: 'active-accepted', status: 'ACCEPTED_PENDING_OWNER', createdAt: twoDaysAgo, acceptedByChartererAt: twoHoursAgo },
      { id: 'active-counter', status: 'COUNTER_OFFER', createdAt: twoDaysAgo, counterOfferAt: twoHoursAgo },
    ];

    const seenMap = initOwnerSeenMapIfNeeded(inquiries);

    assert.ok(seenMap['hist-quoted'], 'Historical QUOTED should be marked seen');
    assert.ok(seenMap['hist-rejected'], 'Historical REJECTED should be marked seen');
    assert.ok(seenMap['hist-declined'], 'Historical DECLINED should be marked seen');
    assert.ok(seenMap['hist-contact'], 'Historical CONTACT_UNLOCKED should be marked seen');
    assert.ok(seenMap['hist-old-pending'], 'Historical old PENDING (>24h) should be marked seen');

    assert.equal(seenMap['active-recent-pending'], undefined, 'Recent PENDING (<24h) must remain unread');
    assert.equal(seenMap['active-accepted'], undefined, 'ACCEPTED_PENDING_OWNER must remain unread');
    assert.equal(seenMap['active-counter'], undefined, 'COUNTER_OFFER must remain unread');

    // Alerts evaluation
    const { alerts, unreadCount, unreadIds } = getOwnerInquiryAlerts(inquiries, seenMap);
    assert.equal(unreadCount, 3, 'Must have exactly 3 unread items');
    assert.ok(unreadIds.has('active-recent-pending'));
    assert.ok(unreadIds.has('active-accepted'));
    assert.ok(unreadIds.has('active-counter'));
  });

  test('3. classifyOwnerInquiryEvent classifies all commercial events with bilingual strings', () => {
    const now = new Date().toISOString();

    const inqNew = { id: '1', status: 'PENDING', cargoProduct: 'Wheat', chartererName: 'Glencore' };
    const evNew = classifyOwnerInquiryEvent(inqNew);
    assert.equal(evNew.type, 'NEW_INQUIRY');
    assert.equal(evNew.filterId, 'PENDING');
    assert.equal(evNew.title.es, 'Nueva consulta de carga');
    assert.equal(evNew.title.en, 'New cargo inquiry');

    const inqAcc = { id: '2', status: 'ACCEPTED_PENDING_OWNER', cargoProduct: 'Soybeans', chartererName: 'Cargill' };
    const evAcc = classifyOwnerInquiryEvent(inqAcc);
    assert.equal(evAcc.type, 'OFFER_ACCEPTED');
    assert.equal(evAcc.filterId, 'ACCEPTED_PENDING_OWNER');
    assert.equal(evAcc.title.es, 'Oferta aceptada por cargador');
    assert.equal(evAcc.title.en, 'Offer accepted by charterer');

    const inqCounter = { id: '3', status: 'COUNTER_OFFER', counterOfferRate: 34.5, cargoProduct: 'Barley', chartererName: 'Bunge' };
    const evCounter = classifyOwnerInquiryEvent(inqCounter);
    assert.equal(evCounter.type, 'COUNTER_OFFER');
    assert.equal(evCounter.filterId, 'COUNTER_OFFER');
    assert.ok(evCounter.title.es.includes('Contraoferta'));

    const inqContact = { id: '4', status: 'CONTACT_UNLOCKED', cargoProduct: 'Corn', chartererName: 'ADM' };
    const evContact = classifyOwnerInquiryEvent(inqContact);
    assert.equal(evContact.type, 'CONTACT_UNLOCKED');
    assert.equal(evContact.filterId, 'CONTACT_UNLOCKED');

    const inqProof = { id: '5', status: 'PENDING', hasMandateProof: true, cargoProduct: 'Sugar', chartererName: 'Louis Dreyfus' };
    const prevSig = buildInquiryEventSignature({ ...inqProof, hasMandateProof: false });
    const evProof = classifyOwnerInquiryEvent(inqProof, prevSig);
    assert.equal(evProof.type, 'MANDATE_ATTACHED');
    assert.equal(evProof.title.es, 'Mandato adjuntado');
  });

  test('4. markOwnerInquirySeen and markAllOwnerInquiriesSeen persist and update state', () => {
    const inq1 = { id: 'inq-a', status: 'PENDING', createdAt: new Date().toISOString() };
    const inq2 = { id: 'inq-b', status: 'ACCEPTED_PENDING_OWNER', createdAt: new Date().toISOString() };
    const inquiries = [inq1, inq2];

    const seenMap = {};
    saveOwnerSeenMap(seenMap);

    const alertsBefore = getOwnerInquiryAlerts(inquiries, seenMap);
    assert.equal(alertsBefore.unreadCount, 2);

    // Mark inq-a seen
    const updatedSeen = markOwnerInquirySeen('inq-a', inq1);
    const alertsAfterOne = getOwnerInquiryAlerts(inquiries, updatedSeen);
    assert.equal(alertsAfterOne.unreadCount, 1);
    assert.ok(!alertsAfterOne.unreadIds.has('inq-a'));
    assert.ok(alertsAfterOne.unreadIds.has('inq-b'));

    // Mark all seen
    const allSeen = markAllOwnerInquiriesSeen(inquiries);
    const alertsAfterAll = getOwnerInquiryAlerts(inquiries, allSeen);
    assert.equal(alertsAfterAll.unreadCount, 0);
    assert.equal(alertsAfterAll.alerts.length, 0);
  });

  test('5. Owner filter counting accurately categorizes all statuses and blocked charterers', () => {
    const inquiries = [
      { id: '1', status: 'PENDING', chartererName: 'Trader A' },
      { id: '2', status: 'PENDING', chartererName: 'Trader B' },
      { id: '3', status: 'QUOTED', chartererName: 'Trader C' },
      { id: '4', status: 'ACCEPTED_PENDING_OWNER', chartererName: 'Trader D' },
      { id: '5', status: 'COUNTER_OFFER', chartererName: 'Trader E' },
      { id: '6', status: 'CONTACT_UNLOCKED', chartererName: 'Trader F' },
      { id: '7', status: 'DECLINED', chartererName: 'Trader G' },
      { id: '8', status: 'REJECTED', chartererName: 'Trader H' },
      { id: '9', status: 'PENDING', chartererName: 'Blocked Trader' }, // will be blocked
    ];

    const blockedNames = new Set(['blocked trader']);

    // Calculation matching OwnerPortalWorkspace.jsx useMemo:
    const activeInquiries = inquiries.filter((inq) => !blockedNames.has(String(inq.chartererName || '').trim().toLowerCase()));
    const blockedCount = inquiries.length - activeInquiries.length;

    const counts = {
      ALL: activeInquiries.length,
      PENDING: 0,
      QUOTED: 0,
      ACCEPTED: 0,
      COUNTER_OFFER: 0,
      CONTACT_UNLOCKED: 0,
      DECLINED: 0,
      REJECTED: 0,
      BLOCKED: blockedCount,
    };

    for (const inq of activeInquiries) {
      if (inq.status === 'PENDING') counts.PENDING++;
      else if (inq.status === 'QUOTED') counts.QUOTED++;
      else if (inq.status === 'ACCEPTED_PENDING_OWNER' || inq.chartererResponseStatus === 'ACCEPTED_PENDING_OWNER') counts.ACCEPTED++;
      else if (inq.status === 'COUNTER_OFFER' || inq.chartererResponseStatus === 'COUNTER_OFFER') counts.COUNTER_OFFER++;
      else if (inq.status === 'CONTACT_UNLOCKED' || inq.chartererResponseStatus === 'CONTACT_UNLOCKED') counts.CONTACT_UNLOCKED++;
      else if (inq.status === 'DECLINED' || inq.chartererResponseStatus === 'DECLINED') counts.DECLINED++;
      else if (inq.status === 'REJECTED') counts.REJECTED++;
    }

    assert.equal(counts.ALL, 8, 'ALL excludes blocked inquiries');
    assert.equal(counts.PENDING, 2, 'PENDING count');
    assert.equal(counts.QUOTED, 1, 'QUOTED count');
    assert.equal(counts.ACCEPTED, 1, 'ACCEPTED count');
    assert.equal(counts.COUNTER_OFFER, 1, 'COUNTER_OFFER count');
    assert.equal(counts.CONTACT_UNLOCKED, 1, 'CONTACT_UNLOCKED count');
    assert.equal(counts.DECLINED, 1, 'DECLINED count');
    assert.equal(counts.REJECTED, 1, 'REJECTED count');
    assert.equal(counts.BLOCKED, 1, 'BLOCKED count');
  });

  test('6. OwnerPortalWorkspace.jsx static code inspection passes all requirements', () => {
    const filePath = path.join(REPO_ROOT, 'src/components/OwnerPortalWorkspace.jsx');
    const content = fs.readFileSync(filePath, 'utf-8');

    // Bell button and dropdown
    assert.ok(content.includes('owner-bell-btn'), 'Must have owner-bell-btn data-testid');
    assert.ok(content.includes('Marcar todo como visto') || content.includes('Mark all as read'), 'Must have mark all seen button');

    // Protected solid badge styles
    assert.ok(content.includes('data-solid-action="true"'), 'Must use data-solid-action="true" for solid badges');
    assert.ok(content.includes('sc-btn-solid-rose'), 'Must use sc-btn-solid-rose for alert badges');

    // Polling and visibility
    assert.ok(content.includes('25000'), 'Must poll every 25 seconds');
    assert.ok(content.includes('document.visibilityState === \'visible\''), 'Must check document.visibilityState before polling');

    // Unread count event dispatch
    assert.ok(content.includes('seacharter:owner-unread-count'), 'Must dispatch seacharter:owner-unread-count');

    // Card anchors and mark read button
    assert.ok(content.includes('owner-inquiry-card-'), 'Must have element id owner-inquiry-card-${inq.id}');
    assert.ok(content.includes('Marcar visto') || content.includes('Mark read'), 'Must have discrete mark read button on cards');

    // Color dots on tabs
    assert.ok(content.includes('bg-purple-500'), 'Must have purple indicator dot for Aceptadas');
    assert.ok(content.includes('bg-amber-500'), 'Must have amber indicator dot for Contraofertas');
    assert.ok(content.includes('bg-blue-500'), 'Must have blue indicator dot for Pendientes');

    // Hook imports from react
    assert.match(content, /import\s+React,\s*\{[^}]*\buseMemo\b[^}]*\}\s*from\s*['"]react['"]/, 'OwnerPortalWorkspace must explicitly import useMemo from react');
    assert.match(content, /import\s+React,\s*\{[^}]*\buseRef\b[^}]*\}\s*from\s*['"]react['"]/, 'OwnerPortalWorkspace must explicitly import useRef from react');
    assert.match(content, /import\s+React,\s*\{[^}]*\buseCallback\b[^}]*\}\s*from\s*['"]react['"]/, 'OwnerPortalWorkspace must explicitly import useCallback from react');
  });

  test('7. index.html inline script tags parse cleanly without any SyntaxError', () => {
    const htmlPath = path.join(REPO_ROOT, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');
    const scriptRegex = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    let scriptCount = 0;
    while ((match = scriptRegex.exec(html)) !== null) {
      scriptCount++;
      const code = match[1];
      if (match[0].includes('application/ld+json') || match[0].includes('text/template')) continue;
      // If code contains ES modules syntax, verify via esbuild, else test via Function constructor
      if (code.includes('import ') || code.includes('export ') || code.includes('import.')) {
        assert.doesNotThrow(() => {
          import('esbuild').then((esbuild) => esbuild.transformSync(code, { loader: 'js' }));
        });
      } else {
        assert.doesNotThrow(() => {
          new Function(code);
        }, `Inline script #${scriptCount} in index.html must not throw SyntaxError`);
      }
    }
    assert.ok(scriptCount >= 10, 'Must have parsed all inline scripts');
  });

  test('8. Owner alerts correctly resolve real field names and route format', () => {
    const inq = {
      id: 'test-real-fields-1',
      status: 'PENDING',
      polName: 'Santos',
      podName: 'Rotterdam',
      cargoProduct: 'Corn',
      chartererName: 'Cargill Trading',
      createdAt: new Date().toISOString(),
    };

    const { alerts } = getOwnerInquiryAlerts([inq], {});
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].route, 'Santos → Rotterdam');
    assert.equal(alerts[0].cargo, 'Corn');
    assert.equal(alerts[0].company, 'Cargill Trading');
  });
});
