// A fighter's country flag: the country they fight for (ufc_embedded/countries.py: the UFC's own
// broadcast flags for current fighters, Wikidata for the rest). The SVGs are country-flag-icons'
// (see the "flags" plugin in vite.config.ts), downloaded only when shown.

import "./Flag.css";

import type { Country } from "../data/countries";

/** The flag, sized to the text around it; the country's name on hover and for screen readers. */
export function Flag({ country }: { country: Country | null }) {
  if (!country) return null;
  return <img className="flag" src={`${import.meta.env.BASE_URL}flags/${country.code}.svg`} alt={country.name} title={country.name} width={18} height={12} loading="lazy" decoding="async" />;
}
