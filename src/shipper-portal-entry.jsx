import React from 'react';
import { createRoot } from 'react-dom/client';
import ShipperPortalWorkspace from './components/ShipperPortalWorkspace.jsx';
import './components/AppNotificationHost.jsx';
import './utils/maritimeTranslateGuard.mjs';

let shipperPortalRoot = null;

export function mountShipperPortalWorkspace(container) {
  const mountPoint = container?.querySelector?.('#shipper-portal-root')
    || document.getElementById('shipper-portal-root')
    || container;

  if (!mountPoint) return null;

  if (!shipperPortalRoot) {
    shipperPortalRoot = createRoot(mountPoint);
  }
  shipperPortalRoot.render(<ShipperPortalWorkspace />);
  return shipperPortalRoot;
}

if (typeof window !== 'undefined') {
  window.mountShipperPortalWorkspace = mountShipperPortalWorkspace;
}

const initialContainer = document.getElementById('shipper-portal-root');
if (initialContainer) {
  mountShipperPortalWorkspace(initialContainer);
}
