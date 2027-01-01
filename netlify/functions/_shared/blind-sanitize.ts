// Sanitizado Zero-Leak sin dependencias: lo comparten blind-alerts-helper y blind-email-helper
// para que ninguno de los dos tenga que importar al otro en círculo.

export interface SanitizeOptions {
  targetRole?: string;
  eventType?: string;
  vesselName?: string;
  imo?: string;
  mmsi?: string;
  ownerName?: string;
}

export function sanitizeBlindText(text: string, options: SanitizeOptions = {}): string {
  if (!text || typeof text !== 'string') return '';
  let out = text;

  // Zero-Leak entity masking for Charterers prior to ON_SUBS / CLEAN_FIXED
  const isChartererPreFix =
    options.targetRole === 'CHARTERER' &&
    !['ON_SUBS', 'CLEAN_FIXED', 'LIFT_SUBS'].includes(options.eventType || '');

  if (isChartererPreFix) {
    if (options.vesselName && options.vesselName.trim().length >= 2) {
      const esc = options.vesselName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '[buque protegido]');
    }
    if (options.imo && options.imo.trim().length >= 4) {
      const esc = options.imo.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '[IMO protegido]');
    }
    if (options.mmsi && options.mmsi.trim().length >= 4) {
      const esc = options.mmsi.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '[MMSI protegido]');
    }
    if (options.ownerName && options.ownerName.trim().length >= 2) {
      const esc = options.ownerName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '[armador protegido]');
    }
  }

  // Sanitize Emails
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '[email protegido]');

  // Sanitize Phone numbers
  // Never match reference codes like RDM/2027-1369, CP-2026-26, PF-..., nor dates 2027-01-01 or 2027-1369
  out = out.replace(/(?:(?:\+|00)\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{3,5}\b/g, (match, offset, fullStr) => {
    if (match.includes('protegido')) return match;

    const prefixContext = fullStr.substring(Math.max(0, offset - 10), offset + match.length + 5);
    if (/(?:RDM|CCP|CP|PF)[\/-]\d{4}-\d{2,5}/i.test(prefixContext)) {
      return match;
    }
    if (/20\d{2}-\d{2}-\d{2}/.test(prefixContext)) {
      return match;
    }
    if (/20\d{2}-\d{4}/.test(prefixContext)) {
      return match;
    }

    const digits = match.replace(/\D/g, '');
    const hasIntlPrefix = match.startsWith('+') || match.startsWith('00');

    // Must have intl prefix (+ or 00) with >= 8 digits, OR >= 9 total digits
    if ((hasIntlPrefix && digits.length >= 8 && digits.length <= 15) || (digits.length >= 9 && digits.length <= 15)) {
      return '[teléfono protegido]';
    }

    return match;
  });

  return out;
}
