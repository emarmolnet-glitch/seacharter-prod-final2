import React from 'react';
import { createRoot } from 'react-dom/client';
import OwnerPortalWorkspace from './components/OwnerPortalWorkspace.jsx';
import { ensureGlobalFleetGlobeLoaded } from './map-cartography-loader.js';
import './components/AppNotificationHost.jsx';
import './utils/maritimeTranslateGuard.mjs';

let ownerPortalRoot = null;

export function mountOwnerPortalWorkspace(container) {
  const mountPoint = container?.querySelector?.('#owner-portal-root')
    || document.getElementById('owner-portal-root')
    || container;

  if (!mountPoint) return null;

  // Pre-load SeaCharter 3D globe runtime
  if (typeof ensureGlobalFleetGlobeLoaded === 'function') {
    ensureGlobalFleetGlobeLoaded().catch(() => {});
  }

  if (!ownerPortalRoot) {
    ownerPortalRoot = createRoot(mountPoint);
  }
  ownerPortalRoot.render(<OwnerPortalWorkspace />);
  return ownerPortalRoot;
}

if (typeof window !== 'undefined') {
  window.mountOwnerPortalWorkspace = mountOwnerPortalWorkspace;
}

const initialContainer = document.getElementById('owner-portal-root');
if (initialContainer) {
  mountOwnerPortalWorkspace(initialContainer);
}
