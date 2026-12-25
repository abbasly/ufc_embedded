// Behind the photo on a trading card: the UFC's headshots have no background, so the card draws
// one, the fighter's country flag (blurred and darkened, as the UFC shows fighters with their
// flag). Without a known country: a dark backdrop with a glow in the card type's colour (gold for
// a champion). Pure CSS (TradingCard.css), so the share images capture it too.

import type { Country } from "../../data/countries";

export function CardBackdrop({ light, golden, country }: { light: string; golden: boolean; country?: Country | null }) {
  const glow = { "--bd-l": golden ? "#ffe8a3" : light } as React.CSSProperties;
  return (
    <div className={country ? "card-bd card-bd-flag" : "card-bd card-bd-plain"} style={glow} aria-hidden>
      {country && <img className="card-bd-flagimg" src={`${import.meta.env.BASE_URL}flags/${country.code}.svg`} alt="" />}
    </div>
  );
}
