import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ownerWorkspaceSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const shipperWorkspaceSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const brokerWorkspaceSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

test('1. OwnerPortalWorkspace (OWN): detail view is confined in-flow inside workspace and does not use fixed inset-0 behind sidebar', () => {
  // Ensure the old fixed inset-0 z-[9990] layout is gone
  assert.equal(
    ownerWorkspaceSource.includes('fixed inset-0 z-[9990]'),
    false,
    'OwnerPortalWorkspace must not use fixed inset-0 z-[9990] for inquiry detail'
  );

  // Ensure the detail view container uses relative in-flow layout
  assert.match(
    ownerWorkspaceSource,
    /relative w-full min-h-full min-w-0 overflow-x-hidden px-4 md:px-6 py-4/,
    'OwnerPortalWorkspace must render detail view in-flow with relative w-full min-h-full min-w-0 overflow-x-hidden and clean padding'
  );

  // Ensure clean padding for title and 1. Operativa y Buque
  assert.equal(
    ownerWorkspaceSource.includes('1. Operativa y Buque'),
    true,
    'OwnerPortalWorkspace must preserve Operativa y Buque section'
  );

  // Ensure scroll flows naturally without inner double scrollbars
  assert.match(
    ownerWorkspaceSource,
    /Cuerpo en 2 Columnas con Scroll Natural[\s\S]*?<div className="p-6 space-y-5">/,
    'OwnerPortalWorkspace must use natural scrolling without inner overflow-y-auto double scrollbar'
  );
});

test('2. ShipperPortalWorkspace (CHR): detail view is confined in-flow inside workspace and does not use fixed inset-0 behind sidebar', () => {
  // Ensure the old fixed inset-0 z-[9990] layout is gone
  assert.equal(
    shipperWorkspaceSource.includes('fixed inset-0 z-[9990]'),
    false,
    'ShipperPortalWorkspace must not use fixed inset-0 z-[9990] for inquiry detail'
  );

  // Ensure the detail view container uses relative in-flow layout
  assert.match(
    shipperWorkspaceSource,
    /relative w-full min-h-full min-w-0 overflow-x-hidden px-4 md:px-6 py-4/,
    'ShipperPortalWorkspace must render detail view in-flow with relative w-full min-h-full min-w-0 overflow-x-hidden and clean padding'
  );

  // Ensure scroll flows naturally without inner double scrollbars
  assert.match(
    shipperWorkspaceSource,
    /Cuerpo en 2 Columnas con Scroll Natural[\s\S]*?<div className="p-6 space-y-5">/,
    'ShipperPortalWorkspace must use natural scrolling without inner overflow-y-auto double scrollbar'
  );
});

test('3. BrokerDeskWorkspace (BRK): fixture drawer is confined in-flow inside workspace and secondary blocking modals use top z-index', () => {
  // Ensure the drawer fixture uses in-flow layout with relative w-full min-h-full min-w-0 overflow-x-hidden
  assert.match(
    brokerWorkspaceSource,
    /relative w-full min-h-full min-w-0 overflow-x-hidden flex-1 flex flex-col bg-white border border-slate-200 rounded-xl shadow-lg shrink-0 z-20/,
    'BrokerDeskWorkspace must render drawer fixture in-flow within active workspace'
  );

  // Ensure header and body have responsive padding px-4 md:px-6
  assert.match(
    brokerWorkspaceSource,
    /p-3 px-4 md:px-6 border-b border-slate-200 bg-slate-50\/90/,
    'BrokerDeskWorkspace drawer header must have px-4 md:px-6 padding'
  );
  assert.match(
    brokerWorkspaceSource,
    /flex-1 min-h-0 overflow-y-auto p-4 md:p-6/,
    'BrokerDeskWorkspace drawer body must have p-4 md:p-6 padding'
  );

  // Secondary blocking modals (dossier cargo modal) must have z-[100] or higher
  assert.match(
    brokerWorkspaceSource,
    /fixed inset-0 z-\[100\] flex items-center justify-center bg-slate-900\/60 backdrop-blur-xs/,
    'BrokerDeskWorkspace blocking dossier modal must use z-[100] above sidebar layout'
  );
});
