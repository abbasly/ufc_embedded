// The country each fighter fights for, as the data sends it: a flag code on the fighter ("BR",
// "GB-ENG"; ufc_embedded/countries.py) and a code -> name table next to the fighters.

export interface Country {
  code: string; // "BR", "GB-ENG"
  name: string; // "Brazil", "England"
}

/** A country from a flag code and the code -> name table, or null. */
export function countryOf(code: string | undefined, names: Record<string, string> | undefined): Country | null {
  return code ? { code, name: names?.[code] ?? code } : null;
}

/** Fighter id -> country, over data whose fighters carry "country" codes (style map, MMA math). */
export function countryLookup(data: { fighters: { id: string; country?: string }[]; countries?: Record<string, string> } | undefined) {
  const byId = new Map((data?.fighters ?? []).flatMap((f) => (f.country ? [[f.id, f.country] as const] : [])));
  return (id: string): Country | null => countryOf(byId.get(id), data?.countries);
}
