export const ALLOWED_LAYTIME_TERMS = [
  'SHINC',
  'SHEX',
  'SHEX UU',
  'SHEX EIU',
  'FHEX',
  'FHEX UU',
  'WWD SHINC',
  'WWD SHEX',
] as const;

export const ALLOWED_FREIGHT_TERMS = [
  'FIOS',
  'FIOST',
  'FIO',
  'FILO',
  'LIFO',
  'LINER',
] as const;

export type LaytimeTerm = typeof ALLOWED_LAYTIME_TERMS[number];
export type FreightTerm = typeof ALLOWED_FREIGHT_TERMS[number];

export function isValidLaytimeTerms(terms: any): boolean {
  if (!terms || typeof terms !== 'string') return false;
  return (ALLOWED_LAYTIME_TERMS as readonly string[]).includes(terms.trim().toUpperCase());
}

export function normalizeLaytimeTerms(terms: any, defaultTerms: LaytimeTerm = 'SHINC'): LaytimeTerm {
  if (!terms || typeof terms !== 'string') return defaultTerms;
  const upper = terms.trim().toUpperCase() as LaytimeTerm;
  return (ALLOWED_LAYTIME_TERMS as readonly string[]).includes(upper) ? upper : defaultTerms;
}

export function isValidFreightTerms(terms: any): boolean {
  if (!terms || typeof terms !== 'string') return false;
  return (ALLOWED_FREIGHT_TERMS as readonly string[]).includes(terms.trim().toUpperCase());
}

export function normalizeFreightTerms(terms: any, defaultTerms: FreightTerm = 'FIOST'): FreightTerm {
  if (!terms || typeof terms !== 'string') return defaultTerms;
  const upper = terms.trim().toUpperCase() as FreightTerm;
  return (ALLOWED_FREIGHT_TERMS as readonly string[]).includes(upper) ? upper : defaultTerms;
}
