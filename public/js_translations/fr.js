/**
 * SeaCharter Core PRO - Native Static French Dictionary
 * Phase 1 Structural Support
 */
(function (root) {
  var dict = {
    'ejemplo@empresa.com': 'exemple@entreprise.com',
    'nombre@empresa.com': 'exemple@entreprise.com',
    'example@company.com': 'exemple@entreprise.com',
    'Tu contraseña de acceso': "Votre mot de passe d'accès",
    'Your access password': "Votre mot de passe d'accès",
    'Mínimo 6 caracteres': 'Minimum 6 caractères',
    'Minimum 6 characters': 'Minimum 6 caractères',
    'Tu nombre o razón social': 'Votre nom ou raison sociale',
    'Your name or company': 'Votre nom ou raison sociale'
  };

  if (typeof window !== 'undefined') {
    window.SEACHARTER_FR_DICT = dict;
    window.__SEACHARTER_FR_DICT__ = dict;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.SEACHARTER_FR_DICT = dict;
    globalThis.__SEACHARTER_FR_DICT__ = dict;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = dict;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
