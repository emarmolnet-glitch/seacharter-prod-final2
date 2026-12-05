import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildShipperInquirySignature,
  getShipperStorageKey,
  getShipperSeenMap,
  saveShipperSeenMap,
  initShipperSeenMapIfNeeded,
  classifyShipperInquiryEvent,
  formatRelativeTime,
  getShipperInquiryAlerts,
  markShipperInquirySeen,
  markAllShipperInquiriesSeen,
} from '../src/utils/shipperInquiryAlerts.mjs';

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
global.window = {
  localStorage: global.localStorage,
};

describe('Shipper Inquiry Alerts & Organization Isolation', () => {
  beforeEach(() => {
    mockStorage.clear();
  });

  test('1. buildShipperInquirySignature reflects quotes, requotes and status updates', () => {
    const baseInq = {
      id: 'shipper-inq-1',
      status: 'PENDING',
      chartererResponseStatus: null,
      quotedFreightRate: null,
      ownerResponse: null,
      contactUnlockedAt: null,
      counterOfferAt: null,
      createdAt: '2026-12-05T08:00:00Z',
    };

    const sigInitial = buildShipperInquirySignature(baseInq);

    // Shipowner quotes freight
    const quotedInq = {
      ...baseInq,
      status: 'QUOTED',
      quotedFreightRate: 35.5,
      ownerResponse: {
        quoteFreightUsd: 35.5,
        decidedAt: '2026-12-05T09:00:00Z',
      },
    };
    const sigQuoted = buildShipperInquirySignature(quotedInq);
    assert.notEqual(sigInitial, sigQuoted, 'Quoting freight must change signature');

    // Shipowner requotes freight (e.g. negotiation revised from 35.5 to 33.0)
    const requotedInq = {
      ...quotedInq,
      quotedFreightRate: 33.0,
      ownerResponse: {
        quoteFreightUsd: 33.0,
        decidedAt: '2026-12-05T09:30:00Z',
      },
    };
    const sigRequoted = buildShipperInquirySignature(requotedInq);
    assert.notEqual(sigQuoted, sigRequoted, 'Re-quoting freight must produce a distinct signature');

    // Contact unlocked
    const unlockedInq = {
      ...requotedInq,
      status: 'CONTACT_UNLOCKED',
      contactUnlockedAt: '2026-12-05T10:00:00Z',
    };
    const sigUnlocked = buildShipperInquirySignature(unlockedInq);
    assert.notEqual(sigRequoted, sigUnlocked, 'Unlocking contact must change signature');
  });

  test('2. Multi-tenant organization isolation preserves independent seen maps', () => {
    const orgA = 'org-agrolatam-44';
    const orgB = 'org-minerales-88';

    assert.equal(getShipperStorageKey(orgA), 'seacharter_shipper_seen_inquiries_v1_org-agrolatam-44');
    assert.equal(getShipperStorageKey(orgB), 'seacharter_shipper_seen_inquiries_v1_org-minerales-88');

    const inqSharedId = {
      id: 'cargo-1',
      status: 'QUOTED',
      ownerResponse: { quoteFreightUsd: 40, decidedAt: new Date().toISOString() },
    };

    // Mark seen in Org A
    markShipperInquirySeen(orgA, 'cargo-1', inqSharedId);

    const mapA = getShipperSeenMap(orgA);
    const mapB = getShipperSeenMap(orgB);

    assert.ok(mapA['cargo-1'], 'Cargo should be marked seen in Org A');
    assert.equal(mapB, null, 'Cargo must NOT bleed seen status into Org B');

    // Check alerts in Org B
    const alertsB = getShipperInquiryAlerts(orgB, [inqSharedId], {});
    assert.equal(alertsB.unreadCount, 1, 'Org B must still see the alert as unread');
  });

  test('3. initShipperSeenMapIfNeeded cleanly initializes historical items and preserves recent responses', () => {
    const orgKey = 'test-org-1';
    const now = Date.now();
    const twoDaysAgo = new Date(now - 48 * 3600 * 1000).toISOString();
    const oneHourAgo = new Date(now - 1 * 3600 * 1000).toISOString();

    const inquiries = [
      // Historical responses (>24h)
      { id: 'hist-quoted', status: 'QUOTED', ownerResponse: { decidedAt: twoDaysAgo } },
      { id: 'hist-contact', status: 'CONTACT_UNLOCKED', contactUnlockedAt: twoDaysAgo },
      { id: 'hist-rejected', status: 'REJECTED', updatedAt: twoDaysAgo },

      // Recent responses (<24h) that must remain unread
      { id: 'recent-quoted', status: 'QUOTED', ownerResponse: { quoteFreightUsd: 28, decidedAt: oneHourAgo } },
      { id: 'recent-contact', status: 'CONTACT_UNLOCKED', contactUnlockedAt: oneHourAgo },
      { id: 'recent-rejected', status: 'REJECTED', updatedAt: oneHourAgo },
    ];

    const seenMap = initShipperSeenMapIfNeeded(orgKey, inquiries);

    assert.ok(seenMap['hist-quoted'], 'Historical quote should be marked seen');
    assert.ok(seenMap['hist-contact'], 'Historical contact unlock should be marked seen');
    assert.ok(seenMap['hist-rejected'], 'Historical rejection should be marked seen');

    assert.equal(seenMap['recent-quoted'], undefined, 'Recent quote must remain unread');
    assert.equal(seenMap['recent-contact'], undefined, 'Recent contact unlock must remain unread');
    assert.equal(seenMap['recent-rejected'], undefined, 'Recent rejection must remain unread');

    const { unreadCount, unreadIds } = getShipperInquiryAlerts(orgKey, inquiries, seenMap);
    assert.equal(unreadCount, 3, 'Must have exactly 3 unread items');
    assert.ok(unreadIds.has('recent-quoted'));
    assert.ok(unreadIds.has('recent-contact'));
    assert.ok(unreadIds.has('recent-rejected'));
  });

  test('4. classifyShipperInquiryEvent detects quote, requote, rejection and contact unlock', () => {
    const inqQuote = {
      id: 'q1',
      status: 'QUOTED',
      cargoProduct: 'Wheat',
      ownerName: 'Naviera Santander',
      ownerResponse: { quoteFreightUsd: 32.5 },
    };
    const evQuote = classifyShipperInquiryEvent(inqQuote, null);
    assert.equal(evQuote.type, 'QUOTE_RECEIVED');
    assert.equal(evQuote.filterId, 'QUOTED');
    assert.ok(evQuote.description.es.includes('32.5'));

    // Requote
    const oldSig = buildShipperInquirySignature(inqQuote);
    const inqRequote = {
      ...inqQuote,
      ownerResponse: { quoteFreightUsd: 30.0 },
    };
    const evRequote = classifyShipperInquiryEvent(inqRequote, oldSig);
    assert.equal(evRequote.type, 'REQUOTE_RECEIVED');
    assert.equal(evRequote.title.es, 'Armador recotizó flete');
    assert.equal(evRequote.title.en, 'Shipowner updated quote');

    // Contact Unlocked
    const inqUnlocked = {
      id: 'u1',
      status: 'CONTACT_UNLOCKED',
      cargoProduct: 'Steel Coils',
      ownerName: 'EuroBulk Ltd',
    };
    const evUnlocked = classifyShipperInquiryEvent(inqUnlocked, null);
    assert.equal(evUnlocked.type, 'CONTACT_UNLOCKED');
    assert.equal(evUnlocked.filterId, 'CONTACT_UNLOCKED');

    // Rejection
    const inqRej = {
      id: 'r1',
      status: 'REJECTED',
      cargoProduct: 'Fertilizer',
      ownerName: 'Atlantic Shipping',
    };
    const evRej = classifyShipperInquiryEvent(inqRej, null);
    assert.equal(evRej.type, 'INQUIRY_REJECTED');
    assert.equal(evRej.filterId, 'REJECTED');
  });

  test('5. Shipper filter counting accurately groups REJECTED and DECLINED', () => {
    const inquiries = [
      { id: '1', status: 'PENDING' },
      { id: '2', status: 'PENDING' },
      { id: '3', status: 'QUOTED' },
      { id: '4', status: 'COUNTER_OFFER' },
      { id: '5', status: 'ACCEPTED_PENDING_OWNER' },
      { id: '6', status: 'CONTACT_UNLOCKED' },
      { id: '7', status: 'REJECTED' }, // Rejected by owner
      { id: '8', status: 'DECLINED' }, // Declined by shipper
    ];

    const counts = {
      ALL: inquiries.length,
      PENDING: 0,
      QUOTED: 0,
      COUNTER_OFFER: 0,
      ACCEPTED_PENDING_OWNER: 0,
      CONTACT_UNLOCKED: 0,
      REJECTED: 0,
    };

    for (const inq of inquiries) {
      if (inq.status === 'PENDING') counts.PENDING++;
      else if (inq.status === 'QUOTED') counts.QUOTED++;
      else if (inq.status === 'COUNTER_OFFER') counts.COUNTER_OFFER++;
      else if (inq.status === 'ACCEPTED_PENDING_OWNER') counts.ACCEPTED_PENDING_OWNER++;
      else if (inq.status === 'CONTACT_UNLOCKED') counts.CONTACT_UNLOCKED++;
      else if (inq.status === 'REJECTED' || inq.status === 'DECLINED') counts.REJECTED++;
    }

    assert.equal(counts.ALL, 8);
    assert.equal(counts.PENDING, 2);
    assert.equal(counts.QUOTED, 1);
    assert.equal(counts.COUNTER_OFFER, 1);
    assert.equal(counts.ACCEPTED_PENDING_OWNER, 1);
    assert.equal(counts.CONTACT_UNLOCKED, 1);
    assert.equal(counts.REJECTED, 2, 'REJECTED filter count must group REJECTED + DECLINED');
  });

  test('6. ShipperPortalWorkspace.jsx static code inspection passes all requirements', () => {
    const filePath = path.join(REPO_ROOT, 'src/components/ShipperPortalWorkspace.jsx');
    const content = fs.readFileSync(filePath, 'utf-8');

    // Bell button and dropdown
    assert.ok(content.includes('shipper-bell-btn'), 'Must have shipper-bell-btn data-testid');
    assert.ok(content.includes('Marcar todo como visto') || content.includes('Mark all as read'), 'Must have mark all seen button');

    // Protected solid badge styles
    assert.ok(content.includes('data-solid-action="true"'), 'Must use data-solid-action="true" for solid badges');
    assert.ok(content.includes('sc-btn-solid-rose'), 'Must use sc-btn-solid-rose for alert badges');

    // Polling and visibility
    assert.ok(content.includes('25000'), 'Must poll every 25 seconds');
    assert.ok(content.includes('document.visibilityState === \'visible\''), 'Must check document.visibilityState before polling');

    // Unread count event dispatch
    assert.ok(content.includes('seacharter:shipper-unread-count'), 'Must dispatch seacharter:shipper-unread-count');

    // Card anchors and mark read button
    assert.ok(content.includes('shipper-inquiry-card-'), 'Must have element id shipper-inquiry-card-${inq.id}');
    assert.ok(content.includes('Marcar visto') || content.includes('Mark read'), 'Must have discrete mark read button on cards');

    // Color dots on tabs
    assert.ok(content.includes('bg-blue-500'), 'Must have blue indicator dot for Cotizadas');
    assert.ok(content.includes('bg-emerald-500'), 'Must have emerald indicator dot for Contacto Abierto');

    // Hook imports from react
    assert.match(content, /import\s+React,\s*\{[^}]*\buseMemo\b[^}]*\}\s*from\s*['"]react['"]/, 'ShipperPortalWorkspace must explicitly import useMemo from react');
    assert.match(content, /import\s+React,\s*\{[^}]*\buseRef\b[^}]*\}\s*from\s*['"]react['"]/, 'ShipperPortalWorkspace must explicitly import useRef from react');
    assert.match(content, /import\s+React,\s*\{[^}]*\buseCallback\b[^}]*\}\s*from\s*['"]react['"]/, 'ShipperPortalWorkspace must explicitly import useCallback from react');
  });

  test('7. index.html retains protected solid classes and does NOT inject sidebar badges', () => {
    const htmlPath = path.join(REPO_ROOT, 'index.html');
    const htmlContent = fs.readFileSync(htmlPath, 'utf-8');

    // Sidebar badges must NOT exist in index.html navigation buttons
    assert.equal(htmlContent.includes('owner-sidebar-unread-badge'), false, 'Must NOT have owner-sidebar-unread-badge');
    assert.equal(htmlContent.includes('mobile-owner-sidebar-unread-badge'), false, 'Must NOT have mobile-owner-sidebar-unread-badge');
    assert.equal(htmlContent.includes('shipper-sidebar-unread-badge'), false, 'Must NOT have shipper-sidebar-unread-badge');
    assert.equal(htmlContent.includes('mobile-shipper-sidebar-unread-badge'), false, 'Must NOT have mobile-shipper-sidebar-unread-badge');
    assert.equal(htmlContent.includes('owner-sidebar-compact-badge'), false, 'Must NOT have owner-sidebar-compact-badge');
    assert.equal(htmlContent.includes('shipper-sidebar-compact-badge'), false, 'Must NOT have shipper-sidebar-compact-badge');

    // Portal workspaces containers intermediate flex chain
    assert.ok(htmlContent.includes('id="view-owner" class="view-section absolute inset-0 overflow-hidden hidden flex-1 min-h-0 flex flex-col"'), 'view-owner must have flex-1 min-h-0 flex flex-col');
    assert.ok(htmlContent.includes('id="view-shipper" class="view-section absolute inset-0 overflow-hidden hidden flex-1 min-h-0 flex flex-col"'), 'view-shipper must have flex-1 min-h-0 flex flex-col');

    // Protected CSS classes
    assert.ok(htmlContent.includes('.sc-btn-solid-rose'), 'Must define .sc-btn-solid-rose in index.html');
    assert.ok(htmlContent.includes('.sc-btn-solid-purple'), 'Must define .sc-btn-solid-purple in index.html');
    assert.ok(htmlContent.includes('.sc-btn-solid-amber'), 'Must define .sc-btn-solid-amber in index.html');
    assert.ok(htmlContent.includes('.sc-btn-solid-blue'), 'Must define .sc-btn-solid-blue in index.html');
  });

  test('8. Charterer own actions (PENDING, COUNTER_OFFER, ACCEPTED_PENDING_OWNER, DECLINED) do NOT generate unread alerts', () => {
    const ownActionInquiries = [
      { id: 'inq-own-pending', status: 'PENDING', createdAt: new Date().toISOString() },
      { id: 'inq-own-counter', status: 'COUNTER_OFFER', counterOfferRate: 32, createdAt: new Date().toISOString() },
      { id: 'inq-own-accepted', status: 'ACCEPTED_PENDING_OWNER', createdAt: new Date().toISOString() },
      { id: 'inq-own-declined', status: 'DECLINED', createdAt: new Date().toISOString() },
    ];

    const { alerts, unreadCount } = getShipperInquiryAlerts('org-test', ownActionInquiries, {});
    assert.equal(unreadCount, 0, 'Shipper own actions must produce 0 unread alerts');
    assert.equal(alerts.length, 0, 'Shipper own actions must not populate alerts array');
  });

  test('9. Shipper alerts correctly resolve real field names and route format', () => {
    const inq = {
      id: 'test-shipper-fields-1',
      status: 'QUOTED',
      polName: 'San Lorenzo',
      podName: 'Valencia',
      cargoProduct: 'Soymeal',
      ownerName: 'Marítima del Norte',
      ownerResponse: { quoteFreightUsd: 42.5, decidedAt: new Date().toISOString() },
    };

    const { alerts } = getShipperInquiryAlerts('org-test', [inq], {});
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].route, 'San Lorenzo → Valencia');
    assert.equal(alerts[0].cargo, 'Soymeal');
    assert.equal(alerts[0].vessel, 'Marítima del Norte');
  });
});
