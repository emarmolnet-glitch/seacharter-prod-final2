/**
 * Backend Maritime i18n & Request Language Resolver
 * SeaCharter Core PRO - Phase 4 i18n
 * Supports charterer-portal.ts, owner-inquiries.ts, charterer-kyc-onboarding.ts,
 * cerebro-ia.js, madre-chat.ts, and chat-assistant.js.
 */

export type NativeSupportedLang = 'es' | 'en' | 'fr';

export function normalizeLanguageCode(code: unknown): NativeSupportedLang {
  if (typeof code === 'string') {
    const clean = code.trim().toLowerCase();
    if (clean.startsWith('fr')) {
      return 'fr';
    }
    if (clean.startsWith('en')) {
      return 'en';
    }
  }
  return 'es';
}

/**
 * Resolves request language in strict order of precedence:
 * 1. body?.lang
 * 2. body?.uiLanguage
 * 3. url.searchParams.get('lang')
 * 4. header x-lang
 * 5. header accept-language
 * Fallback to 'es'
 */
export function resolveRequestLang(request?: Request | null, body?: any): NativeSupportedLang {
  // 1. body?.lang
  if (body?.lang !== undefined && body?.lang !== null) {
    return normalizeLanguageCode(body.lang);
  }

  // 2. body?.uiLanguage
  if (body?.uiLanguage !== undefined && body?.uiLanguage !== null) {
    return normalizeLanguageCode(body.uiLanguage);
  }

  // 3. url.searchParams.get('lang')
  if (request && typeof request.url === 'string') {
    try {
      const url = new URL(request.url);
      const urlLang = url.searchParams.get('lang');
      if (urlLang !== null) {
        return normalizeLanguageCode(urlLang);
      }
    } catch (_) {}
  }

  // 4. Header x-lang
  if (request?.headers) {
    const xLang = request.headers.get('x-lang');
    if (xLang !== null && xLang !== undefined) {
      return normalizeLanguageCode(xLang);
    }

    // 5. Header accept-language
    const acceptLang = request.headers.get('accept-language');
    if (acceptLang !== null && acceptLang !== undefined) {
      return normalizeLanguageCode(acceptLang);
    }
  }

  return 'es';
}

export const BACKEND_MESSAGES_EN: Record<string, string> = {
  // Auth & Tenant Isolation
  'No se proporcionó token de sesión (HTTP 401).': 'No session token provided (HTTP 401).',
  'Token de sesión inválido (HTTP 401).': 'Invalid session token (HTTP 401).',
  'Usuario no encontrado (HTTP 401).': 'User not found (HTTP 401).',
  'Sesión inactiva o expirada (HTTP 401).': 'Inactive or expired session (HTTP 401).',
  'Organización asociada no encontrada (HTTP 401).': 'Associated organization not found (HTTP 401).',
  'Acceso denegado: Se requiere rol de Armador o Administrador (HTTP 403 Forbidden).': 'Access denied: Shipowner or Administrator role required (HTTP 403 Forbidden).',
  'Acceso denegado: Se requiere rol de Fletador o Administrador (HTTP 403 Forbidden).': 'Access denied: Charterer or Administrator role required (HTTP 403 Forbidden).',
  'Acceso denegado (HTTP 403 Forbidden).': 'Access denied (HTTP 403 Forbidden).',
  'Acceso denegado: Un usuario fletador/cargador solo puede acceder a su propia organización (HTTP 403 Forbidden).': 'Access denied: A charterer user can only access their own organization (HTTP 403 Forbidden).',
  'Acceso denegado: No tiene permisos sobre organizaciones ajenas (HTTP 403 Forbidden).': 'Access denied: You do not have permissions for other organizations (HTTP 403 Forbidden).',
  'Acceso denegado: No tiene permisos para publicar cargas en nombre de otra organización (HTTP 403 Forbidden).': 'Access denied: You do not have permissions to post cargoes on behalf of another organization (HTTP 403 Forbidden).',
  'Acceso denegado: No tiene permisos sobre requerimientos de otra organización (HTTP 403 Forbidden).': 'Access denied: You do not have permissions for requirements of another organization (HTTP 403 Forbidden).',
  'Acceso denegado: No tiene permisos sobre consultas de otra organización (HTTP 403 Forbidden).': 'Access denied: You do not have permissions for inquiries from another organization (HTTP 403 Forbidden).',

  // JSON & Routing errors
  'Cuerpo de solicitud JSON no válido (HTTP 400)': 'Invalid JSON request body (HTTP 400)',
  'JSON no válido (HTTP 400)': 'Invalid JSON (HTTP 400)',
  'Método no permitido (HTTP 405)': 'Method not allowed (HTTP 405)',
  'Ruta no encontrada o método no permitido (HTTP 404/405)': 'Route not found or method not allowed (HTTP 404/405)',
  'La solicitud excede el límite máximo permitido de 4.5 MB (HTTP 413 Payload Too Large).': 'Request exceeds maximum allowed limit of 4.5 MB (HTTP 413 Payload Too Large).',

  // Charterer Portal: Profile & Cargo Inquiries
  'Organización cargadora no encontrada.': 'Charterer organization not found.',
  'El tipo o nombre de mercancía es obligatorio.': 'Commodity type or name is required.',
  'El volumen de carga debe ser mayor a 0 MT.': 'Cargo volume must be greater than 0 MT.',
  'El puerto de carga (POL) es obligatorio.': 'Port of loading (POL) is required.',
  'El puerto de descarga (POD) es obligatorio.': 'Port of discharge (POD) is required.',
  'El ritmo de carga en POL (MT/día) es obligatorio.': 'Loading rate at POL (MT/day) is required.',
  'El ritmo de carga en POL debe ser un número entero mayor a 0 MT/día.': 'Loading rate at POL must be a number greater than 0 MT/day.',
  'El ritmo de descarga en POD (MT/día) es obligatorio.': 'Discharge rate at POD (MT/day) is required.',
  'El ritmo de descarga en POD debe ser un número entero mayor a 0 MT/día.': 'Discharge rate at POD must be a number greater than 0 MT/day.',
  'No hay posiciones de buque disponibles en la plataforma para asignar esta solicitud comercial.': 'No vessel positions available on the platform to assign this commercial inquiry.',
  'Requerimiento de carga publicado con éxito en la bolsa de armadores.': 'Cargo requirement posted successfully to the shipowners board.',
  'Requerimiento de carga no encontrado (HTTP 404).': 'Cargo requirement not found (HTTP 404).',
  'Requerimiento de carga actualizado correctamente.': 'Cargo requirement updated successfully.',

  // Owner Inquiries & Decision
  'Debe especificar el ID de la consulta.': 'Must specify the inquiry ID.',
  'Consulta de carga no encontrada.': 'Cargo inquiry not found.',
  'Consulta de carga no encontrada (HTTP 404).': 'Cargo inquiry not found (HTTP 404).',
  'Consulta de carga marcada como COTIZADA (QUOTED) exitosamente.': 'Cargo inquiry successfully marked as QUOTED.',
  'Consulta de carga RECHAZADA (REJECTED) exitosamente.': 'Cargo inquiry REJECTED successfully.',

  // Charterer KYC Onboarding
  'El nombre o razón social es obligatorio.': 'Company legal name is required.',
  'El NIF / CIF / VAT es obligatorio.': 'Tax ID / VAT is required.',
  'El código de país debe ser un código ISO-2 válido (ej. ES, NL, GB).': 'Country code must be a valid ISO-2 code (e.g., ES, NL, GB).',
  'El correo electrónico corporativo no es válido.': 'Corporate email is invalid.',
  'El conjunto total de documentos supera el límite de 4.5 MB. Suba los documentos en dos bloques.': 'Total set of documents exceeds 4.5 MB limit. Please upload documents in two batches.',
  'No se pudo registrar el expediente en la Bóveda KYC de DataBridge. Compruebe la conectividad o los datos aportados.': 'Could not register file in DataBridge KYC Vault. Please check connectivity or provided data.',
  'No se pudo registrar el expediente en la Bóveda KYC de DataBridge. Error de red o servicio no disponible.': 'Could not register file in DataBridge KYC Vault. Network error or service unavailable.',
  'No se pudo registrar el expediente en la Bóveda KYC de DataBridge. Respuesta vacía o inválida del servidor upstream.': 'Could not register file in DataBridge KYC Vault. Empty or invalid upstream server response.',
  'Alta de cargador y documentación KYC procesada en Bóveda DataBridge.': 'Charterer onboarding and KYC documentation processed in DataBridge Vault.',

  // Commercial Closing & Double Opt-in Contact
  'Acceso denegado: El desbloqueo de contacto requiere autorización explícita del armador (HTTP 403 Forbidden).': 'Access denied: Contact unlock requires explicit shipowner authorization (HTTP 403 Forbidden).',
  'Acceso denegado: El desbloqueo de contacto solo puede ser autorizado por el armador (HTTP 403 Forbidden).': 'Access denied: Contact unlock can only be authorized by the shipowner (HTTP 403 Forbidden).',
  'Solo se pueden aceptar ofertas en estado COTIZADA o CONTRAOFERTA.': 'Only quotations in QUOTED or COUNTER_OFFER status can be accepted.',
  'La oferta está bloqueada o rechazada por el armador.': 'The quotation is blocked or rejected by the shipowner.',
  'Oferta aceptada con éxito. Pendiente de confirmación del armador para desbloquear contacto directo.': 'Offer successfully accepted. Awaiting shipowner confirmation to unlock direct contact.',
  'Oferta aceptada. Pendiente de confirmación del armador para desbloquear contacto directo.': 'Offer accepted. Awaiting shipowner confirmation to unlock direct contact.',
  'El flete target de la contraoferta debe ser un número finito mayor a 0 USD/MT.': 'The target freight of the counter-offer must be a finite number greater than 0 USD/MT.',
  'Solo se pueden realizar contraofertas sobre cotizaciones activas.': 'Counter-offers can only be made on active quotations.',
  'Contraoferta registrada y enviada al armador.': 'Counter-offer registered and sent to the shipowner.',
  'Oferta descartada por el cargador.': 'Quotation declined by charterer.',
  'Solo se puede desbloquear contacto si la oferta fue aceptada por el cargador o se acepta una contraoferta.': 'Contact can only be unlocked if the offer was accepted by the charterer or a counter-offer is accepted.',
  'Contacto directo desbloqueado exitosamente. Datos de contacto mutuos habilitados.': 'Direct contact successfully unlocked. Mutual contact details enabled.',
  'Solo se puede recotizar sobre solicitudes en estado CONTRAOFERTA (COUNTER_OFFER).': 'Re-quotation is only allowed on inquiries in COUNTER_OFFER status.',
  'El flete de la nueva cotización debe ser un número mayor a 0 USD.': 'The new quotation freight must be a number greater than 0 USD.',
  'Nueva cotización enviada al cargador con éxito.': 'New quotation successfully sent to the charterer.',
  'Solicitud rechazada sin revelar datos de contacto.': 'Inquiry rejected without revealing contact details.',

  // Mandate Proof & Protected Viewer
  'Acceso denegado: Rol no autorizado (HTTP 403 Forbidden).': 'Access denied: Unauthorized role (HTTP 403 Forbidden).',
  'Acceso denegado: El cargador asociado a esta solicitud se encuentra bloqueado (HTTP 403 Forbidden).': 'Access denied: The charterer associated with this inquiry is blocked (HTTP 403 Forbidden).',
  'No existe documento de mandato adjunto a esta solicitud.': 'No mandate document attached to this inquiry.',
  'Formato de archivo inválido. Se requiere Data URL Base64.': 'Invalid file format. Base64 Data URL is required.',
  'Codificación base64 no válida.': 'Invalid base64 encoding.',
  'El archivo excede el tamaño máximo permitido de 3 MB.': 'File exceeds maximum allowed size of 3 MB.',

  // Generic errors
  'Error interno de servidor: Error desconocido': 'Internal server error: Unknown error',
  'Error de servidor: Error desconocido': 'Server error: Unknown error',
};

export const BACKEND_DYNAMIC_PATTERNS = [
  {
    regex: /^Base de plancha en POL no válida:\s*"(.*?)".\s*Valores admitidos:\s*(.*?)$/,
    formatEn: (_m: RegExpMatchArray, p1: string, p2: string) => `Invalid laytime basis at POL: "${p1}". Allowed values: ${p2}`,
  },
  {
    regex: /^Base de plancha en POD no válida:\s*"(.*?)".\s*Valores admitidos:\s*(.*?)$/,
    formatEn: (_m: RegExpMatchArray, p1: string, p2: string) => `Invalid laytime basis at POD: "${p1}". Allowed values: ${p2}`,
  },
  {
    regex: /^Condiciones de flete \/ estiba no válidas:\s*"(.*?)".\s*Valores admitidos:\s*(.*?)$/,
    formatEn: (_m: RegExpMatchArray, p1: string, p2: string) => `Invalid freight / stowage terms: "${p1}". Allowed values: ${p2}`,
  },
  {
    regex: /^Decisión no válida:\s*"(.*?)".\s*Se requiere "QUOTED" o "REJECTED"\.$/,
    formatEn: (_m: RegExpMatchArray, p1: string) => `Invalid decision: "${p1}". Required "QUOTED" or "REJECTED".`,
  },
  {
    regex: /^Tipo de documento no válido:\s*"(.*?)".\s*Tipos admitidos:\s*(.*?)$/,
    formatEn: (_m: RegExpMatchArray, p1: string, p2: string) => `Invalid document type: "${p1}". Allowed types: ${p2}`,
  },
  {
    regex: /^Formato de archivo no permitido \((.*?)\) para (.*?)\.\s*Se admite PDF, JPEG y PNG\.$/,
    formatEn: (_m: RegExpMatchArray, p1: string, p2: string) => `File format not allowed (${p1}) for ${p2}. PDF, JPEG and PNG are supported.`,
  },
  {
    regex: /^El archivo (.*?) supera el límite de 1\.5 MB \((.*?) MB\)\.$/,
    formatEn: (_m: RegExpMatchArray, p1: string, p2: string) => `File ${p1} exceeds 1.5 MB limit (${p2} MB).`,
  },
  {
    regex: /^Tipo de archivo no permitido \("(.*?)"\)\. Solo se admiten PDF, JPG y PNG\.$/,
    formatEn: (_m: RegExpMatchArray, p1: string) => `File type not allowed ("${p1}"). Only PDF, JPG and PNG are supported.`,
  },
  {
    regex: /^Error interno de servidor:\s*(.*?)$/,
    formatEn: (_m: RegExpMatchArray, p1: string) => `Internal server error: ${p1}`,
  },
  {
    regex: /^Error de servidor:\s*(.*?)$/,
    formatEn: (_m: RegExpMatchArray, p1: string) => `Server error: ${p1}`,
  },
  {
    regex: /^Error al persistir la organización:\s*(.*?)$/,
    formatEn: (_m: RegExpMatchArray, p1: string) => `Error persisting organization: ${p1}`,
  },
];

export function tBackend(message: string, lang: NativeSupportedLang = 'es'): string {
  if (!message || typeof message !== 'string') return message;
  if (lang !== 'en') return message;

  if (BACKEND_MESSAGES_EN[message]) {
    return BACKEND_MESSAGES_EN[message];
  }

  for (const { regex, formatEn } of BACKEND_DYNAMIC_PATTERNS) {
    const match = message.match(regex);
    if (match) {
      return formatEn(match, match[1], match[2]);
    }
  }

  return message;
}
