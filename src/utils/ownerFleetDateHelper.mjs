/**
 * Formats vessel fleet open dates consistently in Spanish (or English if active)
 * E.g., '2026-12-06' or 'Sun Dec 06' -> 'Dom 06 Dic' (in ES) or 'Sun 06 Dec' (in EN)
 */
export function formatFleetOpenDate(dateStr, targetLang = 'es') {
  if (!dateStr) return '';
  const str = String(dateStr).trim();
  if (!str) return '';

  const l = String(targetLang || 'es').toLowerCase();
  const isEs = l === 'es' || l === 'auto';
  const isFr = l.startsWith('fr');
  const isEn = l.startsWith('en');
  const MONTHS_EN_TO_ES = {
    jan: { num: '01', es: 'Ene', en: 'Jan' },
    feb: { num: '02', es: 'Feb', en: 'Feb' },
    mar: { num: '03', es: 'Mar', en: 'Mar' },
    apr: { num: '04', es: 'Abr', en: 'Apr' },
    may: { num: '05', es: 'May', en: 'May' },
    jun: { num: '06', es: 'Jun', en: 'Jun' },
    jul: { num: '07', es: 'Jul', en: 'Jul' },
    aug: { num: '08', es: 'Ago', en: 'Aug' },
    sep: { num: '09', es: 'Sep', en: 'Sep' },
    oct: { num: '10', es: 'Oct', en: 'Oct' },
    nov: { num: '11', es: 'Nov', en: 'Nov' },
    dec: { num: '12', es: 'Dic', en: 'Dec' },
  };

  const DAYS_EN_TO_ES = {
    sun: { es: 'Dom', en: 'Sun' },
    mon: { es: 'Lun', en: 'Mon' },
    tue: { es: 'Mar', en: 'Tue' },
    wed: { es: 'Mié', en: 'Wed' },
    thu: { es: 'Jue', en: 'Thu' },
    fri: { es: 'Vie', en: 'Fri' },
    sat: { es: 'Sáb', en: 'Sat' },
  };

  // 1. Text pattern like "Sun Dec 06" or "Sun, Dec 06" or "Sun 06 Dec"
  const textMatch = str.match(/^([A-Za-z]{3})[,\s]+([A-Za-z]{3}|\d{1,2})[,\s]+([A-Za-z]{3}|\d{1,2})/);
  if (textMatch) {
    const p1 = textMatch[1].toLowerCase();
    const p2 = textMatch[2].toLowerCase();
    const p3 = textMatch[3].toLowerCase();

    const dayOfWeek = DAYS_EN_TO_ES[p1] ? (isEs ? DAYS_EN_TO_ES[p1].es : DAYS_EN_TO_ES[p1].en) : '';
    let month = '';
    let dayNum = '';

    if (MONTHS_EN_TO_ES[p2]) {
      month = isEs ? MONTHS_EN_TO_ES[p2].es : MONTHS_EN_TO_ES[p2].en;
      dayNum = String(parseInt(p3, 10)).padStart(2, '0');
    } else if (MONTHS_EN_TO_ES[p3]) {
      month = isEs ? MONTHS_EN_TO_ES[p3].es : MONTHS_EN_TO_ES[p3].en;
      dayNum = String(parseInt(p2, 10)).padStart(2, '0');
    }

    if (dayOfWeek && month && dayNum && dayNum !== 'NaN') {
      return `${dayOfWeek} ${dayNum} ${month}`;
    }
  }

  // 2. Standard ISO or parsable Date like "2026-12-06"
  let parsedDate = new Date(str);
  if (isNaN(parsedDate.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(str)) {
    parsedDate = new Date(str + 'T12:00:00Z');
  }
  if (!isNaN(parsedDate.getTime())) {
    const locale = isEs ? 'es-ES' : (isFr ? 'fr-FR' : 'en-US');
    try {
      const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(parsedDate);
      const day = new Intl.DateTimeFormat(locale, { day: '2-digit' }).format(parsedDate);
      const month = new Intl.DateTimeFormat(locale, { month: 'short' }).format(parsedDate);
      const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).replace('.', '');
      return `${cap(weekday)} ${day} ${cap(month)}`;
    } catch (_) {}
  }

  return str;
}

/**
 * Formats a laycan date range in Spanish (or English if active)
 * E.g., ('2026-12-06', '2026-12-15') -> 'Dom 06 Dic — Mar 15 Dic' (in ES)
 */
export function formatLaycanRange(startStr, endStr, targetLang = 'es') {
  const l = String(targetLang || 'es').toLowerCase();
  const isEs = l === 'es' || l === 'auto';
  const isFr = l.startsWith('fr');
  const startFmt = startStr ? formatFleetOpenDate(startStr, targetLang) : '';
  const endFmt = endStr ? formatFleetOpenDate(endStr, targetLang) : '';

  if (startFmt && endFmt) {
    return `${startFmt} — ${endFmt}`;
  }
  if (startFmt) {
    return `${startFmt} — ${isEs ? 'Abierto' : (isFr ? 'Ouvert' : 'Open')}`;
  }
  if (endFmt) {
    return `${isEs ? 'Inmediato' : (isFr ? 'Prompt' : 'Prompt')} — ${endFmt}`;
  }
  return isEs ? 'Inmediato — Abierto' : (isFr ? 'Prompt — Ouvert' : 'Prompt — Open');
}

