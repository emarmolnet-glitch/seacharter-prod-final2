import React from 'react';
import { createRoot } from 'react-dom/client';
import BrokerDeskWorkspace from './components/BrokerDeskWorkspace.jsx';
import './components/AppNotificationHost.jsx';
import './utils/maritimeTranslateGuard.mjs';
import './services/recapEditorBridge.js';

let brokerDeskRoot = null;

export function mountBrokerDeskWorkspace(container) {
  const mountPoint = container?.querySelector?.('#broker-desk-root')
    || document.getElementById('broker-desk-root')
    || container;

  if (!mountPoint) return null;

  if (!brokerDeskRoot) {
    brokerDeskRoot = createRoot(mountPoint);
  }
  brokerDeskRoot.render(<BrokerDeskWorkspace />);
  return brokerDeskRoot;
}

if (typeof window !== 'undefined') {
  window.mountBrokerDeskWorkspace = mountBrokerDeskWorkspace;
}

const initialContainer = document.getElementById('broker-desk-root');
if (initialContainer) {
  mountBrokerDeskWorkspace(initialContainer);
}
