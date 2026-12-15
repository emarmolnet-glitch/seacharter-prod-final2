export interface MaritimePortAlias {
  name: string;
  unlocode: string;
  country: string;
}

export interface NormalizedMaritimePortQuery {
  raw: string;
  cleanName: string;
  normalizedName: string;
  countryCode: string | null;
  unlocode: string | null;
  searchTerms: string[];
}

export declare const MARITIME_PORT_ALIASES: Record<string, MaritimePortAlias>;
export declare function stripAccents(str: string): string;
export declare function cleanRoadAndMaritimePrefixes(str: string): string;
export declare function applyPhoneticPortRules(str: string): string;
export declare function normalizeMaritimePortQuery(input: string | null | undefined): NormalizedMaritimePortQuery;
