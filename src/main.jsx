/**
 * SeaCharter Core PRO - Global Application Main Entry
 */
import './components/AppNotificationHost.jsx';
import './utils/registerCaptureHook.js';
import {
  initMaritimeTranslateGuard,
  applyEnglishMaritimeGlossary,
  EN_MARITIME_GLOSSARY_FIXES
} from './utils/maritimeTranslateGuard.mjs';

// Auto-initialize maritime translate guard for English DOM correction
if (typeof window !== 'undefined') {
  initMaritimeTranslateGuard();
}

export {
  initMaritimeTranslateGuard,
  applyEnglishMaritimeGlossary,
  EN_MARITIME_GLOSSARY_FIXES
};

export default {
  initMaritimeTranslateGuard,
  applyEnglishMaritimeGlossary,
  EN_MARITIME_GLOSSARY_FIXES
};
