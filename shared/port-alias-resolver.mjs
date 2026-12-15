/**
 * Shared Maritime Port Normalization and Alias Resolver
 *
 * Cleans road prefixes (e.g. "Évitement Nord De"), port prefixes ("Port de", "Puerto de", "Port of"),
 * removes diacritics/accents, handles common phonetic/orthographic variations (e.g. "Mostaghanem" -> "Mostaganem"),
 * and maps frequent maritime aliases to their canonical port name, country code, and UN/LOCODE.
 */

export const MARITIME_PORT_ALIASES = {
  // Mostaganem (Algeria - DZMOS)
  "mostaghanem": { name: "Mostaganem", unlocode: "DZMOS", country: "DZ" },
  "mostaganem": { name: "Mostaganem", unlocode: "DZMOS", country: "DZ" },
  "mestghanem": { name: "Mostaganem", unlocode: "DZMOS", country: "DZ" },
  "mustaghanim": { name: "Mostaganem", unlocode: "DZMOS", country: "DZ" },

  // Bejaia (Algeria - DZBJA)
  "bejaia": { name: "Bejaia", unlocode: "DZBJA", country: "DZ" },
  "bejaïa": { name: "Bejaia", unlocode: "DZBJA", country: "DZ" },
  "béjaïa": { name: "Bejaia", unlocode: "DZBJA", country: "DZ" },
  "bougie": { name: "Bejaia", unlocode: "DZBJA", country: "DZ" },
  "bgayet": { name: "Bejaia", unlocode: "DZBJA", country: "DZ" },
  "bugia": { name: "Bejaia", unlocode: "DZBJA", country: "DZ" },
  "dzbja": { name: "Bejaia", unlocode: "DZBJA", country: "DZ" },

  // Oran (Algeria - DZORN / DZ2ON)
  "oran": { name: "Oran", unlocode: "DZORN", country: "DZ" },
  "orán": { name: "Oran", unlocode: "DZORN", country: "DZ" },
  "wahran": { name: "Oran", unlocode: "DZORN", country: "DZ" },
  "waran": { name: "Oran", unlocode: "DZORN", country: "DZ" },

  // Algiers / Argel / Alger (Algeria - DZALG)
  "argel": { name: "Alger", unlocode: "DZALG", country: "DZ" },
  "algiers": { name: "Alger", unlocode: "DZALG", country: "DZ" },
  "alger": { name: "Alger", unlocode: "DZALG", country: "DZ" },
  "algers": { name: "Alger", unlocode: "DZALG", country: "DZ" },
  "el djazair": { name: "Alger", unlocode: "DZALG", country: "DZ" },
  "djazair": { name: "Alger", unlocode: "DZALG", country: "DZ" },

  // Skikda / Philippeville (Algeria - DZSKI)
  "skikda": { name: "Skikda", unlocode: "DZSKI", country: "DZ" },
  "philippeville": { name: "Skikda", unlocode: "DZSKI", country: "DZ" },

  // Annaba / Bône (Algeria - DZAAE)
  "annaba": { name: "Annaba", unlocode: "DZAAE", country: "DZ" },
  "bone": { name: "Annaba", unlocode: "DZAAE", country: "DZ" },
  "bône": { name: "Annaba", unlocode: "DZAAE", country: "DZ" },

  // Djen Djen / Jijel (Algeria - DZDJE / DZDJI)
  "djen djen": { name: "Djen-Djen", unlocode: "DZDJE", country: "DZ" },
  "djendjen": { name: "Djen-Djen", unlocode: "DZDJE", country: "DZ" },
  "djen-djen": { name: "Djen-Djen", unlocode: "DZDJE", country: "DZ" },
  "jijel": { name: "Jijel", unlocode: "DZDJI", country: "DZ" },

  // Ghazaouet / Nemours (Algeria - DZGHZ)
  "ghazaouet": { name: "Ghazaouet", unlocode: "DZGHZ", country: "DZ" },
  "gazaouet": { name: "Ghazaouet", unlocode: "DZGHZ", country: "DZ" },
  "nemours": { name: "Ghazaouet", unlocode: "DZGHZ", country: "DZ" },

  // Arzew (Algeria - DZAZW)
  "arzew": { name: "Arzew", unlocode: "DZAZW", country: "DZ" },
  "arziw": { name: "Arzew", unlocode: "DZAZW", country: "DZ" },

  // Tangier / Tanger (Morocco - MAPTM)
  "tanger": { name: "Tangier", unlocode: "MAPTM", country: "MA" },
  "tánger": { name: "Tangier", unlocode: "MAPTM", country: "MA" },
  "tangier": { name: "Tangier", unlocode: "MAPTM", country: "MA" },
  "tanger med": { name: "Tanger Med", unlocode: "MAPTM", country: "MA" },
  "tangier med": { name: "Tanger Med", unlocode: "MAPTM", country: "MA" },

  // European & Global ports
  "antwerp": { name: "Antwerp", unlocode: "BEANR", country: "BE" },
  "amberes": { name: "Antwerp", unlocode: "BEANR", country: "BE" },
  "anvers": { name: "Antwerp", unlocode: "BEANR", country: "BE" },
  "rotterdam": { name: "Rotterdam", unlocode: "NLRTM", country: "NL" },
  "kotka": { name: "Kotka", unlocode: "FIKTK", country: "FI" },
  "barcelona": { name: "Barcelona", unlocode: "ESBCN", country: "ES" },
  "valencia": { name: "Valencia", unlocode: "ESVLC", country: "ES" },
  "bilbao": { name: "Bilbao", unlocode: "ESBIO", country: "ES" },
  "sagunto": { name: "Sagunto", unlocode: "ESSAG", country: "ES" },
  "algeciras": { name: "Algeciras", unlocode: "ESALG", country: "ES" },
  "aveiro": { name: "Aveiro", unlocode: "PTAVE", country: "PT" },
  "casablanca": { name: "Casablanca", unlocode: "MACAS", country: "MA" },
  "houston": { name: "Houston", unlocode: "USHOU", country: "US" },
  "tampa": { name: "Tampa", unlocode: "USTPA", country: "US" },
  "port manatee": { name: "Port Manatee", unlocode: "USPME", country: "US" },
  "manatee": { name: "Port Manatee", unlocode: "USPME", country: "US" },
};

// Patterns to strip road prefixes (accents removed)
const ROAD_PREFIXES = [
  /^evitement\s+(?:nord|sud|est|ouest)?\s*(?:de\s+|del\s+|d['’])?/i,
  /^contournement\s+(?:nord|sud|est|ouest)?\s*(?:de\s+|del\s+|d['’])?/i,
  /^voie\s+(?:express|rapide)\s*(?:de\s+|d['’])?/i,
  /^bypass\s+(?:of\s+)?/i,
  /^carretera\s+(?:de\s+|del\s+|d['’])?/i,
  /^autovia\s+(?:de\s+|del\s+|d['’])?/i,
  /^autopista\s+(?:de\s+|del\s+|d['’])?/i,
  /^route\s+(?:nationale\s+|national\s+)?(?:de\s+|du\s+|des\s+|d['’])?/i,
  /^estrada\s+(?:de\s+|do\s+|da\s+)?/i,
];

// Patterns to strip maritime port prefixes (accents removed)
const MARITIME_PREFIXES = [
  /^port\s+of\s+/i,
  /^port\s+(?:de\s+|du\s+|des\s+|d['’])/i,
  /^puerto\s+(?:de\s+|del\s+)/i,
  /^porto\s+(?:di\s+|de\s+|do\s+)/i,
  /^harbour\s+of\s+/i,
  /^harbor\s+of\s+/i,
];

export function stripAccents(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function cleanRoadAndMaritimePrefixes(str) {
  let cleaned = stripAccents(str).trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of ROAD_PREFIXES) {
      if (prefix.test(cleaned)) {
        cleaned = cleaned.replace(prefix, "").trim();
        changed = true;
      }
    }
    for (const prefix of MARITIME_PREFIXES) {
      if (prefix.test(cleaned)) {
        cleaned = cleaned.replace(prefix, "").trim();
        changed = true;
      }
    }
  }
  return cleaned;
}

export function applyPhoneticPortRules(str) {
  return str
    .replace(/gh/g, "g") // Mostaghanem -> Mostaganem, Tighzirt -> Tigzirt
    .replace(/ph/g, "f");
}

export function normalizeMaritimePortQuery(input) {
  if (!input || typeof input !== "string") {
    return {
      raw: "",
      cleanName: "",
      normalizedName: "",
      countryCode: null,
      unlocode: null,
      searchTerms: [],
    };
  }

  const raw = input.trim();
  let countryCode = null;
  const parenMatch = raw.match(/\(([A-Za-z]{2,3})\)/);
  if (parenMatch) {
    countryCode = parenMatch[1].toUpperCase();
  }

  // Remove parenthesis content
  const withoutParens = raw.replace(/\s*\([^)]*\)/g, " ").trim();

  // Strip road and maritime prefixes
  const stripped = cleanRoadAndMaritimePrefixes(withoutParens);
  const lowerStripped = stripped.toLowerCase();

  // Is the stripped string directly a 5-char UNLOCODE?
  const isUnlocode = /^[A-Za-z]{2}[A-Za-z0-9]{3}$/.test(stripped);

  // Check alias dictionary
  const aliasMatch = MARITIME_PORT_ALIASES[lowerStripped] || MARITIME_PORT_ALIASES[stripAccents(lowerStripped)];
  let unlocode = aliasMatch?.unlocode || (isUnlocode ? stripped.toUpperCase() : null);

  // Apply phonetic rules
  const phonetic = applyPhoneticPortRules(stripAccents(lowerStripped));
  const phoneticAliasMatch = !aliasMatch ? MARITIME_PORT_ALIASES[phonetic] : null;

  // Unlocode fallback lookup
  let unlocodeMatch = null;
  if (!aliasMatch && !phoneticAliasMatch && unlocode) {
    unlocodeMatch = Object.values(MARITIME_PORT_ALIASES).find((entry) => entry.unlocode === unlocode) || null;
  }

  const effectiveMatch = aliasMatch || phoneticAliasMatch || unlocodeMatch;

  if (!unlocode && effectiveMatch?.unlocode) {
    unlocode = effectiveMatch.unlocode;
  }
  if (!countryCode && effectiveMatch?.country) {
    countryCode = effectiveMatch.country;
  }

  const cleanName = effectiveMatch?.name || stripped;
  const normalizedName = phonetic;

  // Build unique search terms
  const searchTerms = Array.from(new Set([
    normalizedName,
    lowerStripped,
    cleanName.toLowerCase(),
    ...(unlocode ? [unlocode.toLowerCase(), unlocode] : []),
  ])).filter(term => term && term.length >= 2);

  return {
    raw,
    cleanName,
    normalizedName,
    countryCode,
    unlocode,
    searchTerms,
  };
}
