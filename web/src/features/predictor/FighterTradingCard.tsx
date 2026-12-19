// The trading card for any fighter by id, usable on every page. Loads the predictor data
// (stats, Elo, photo), the style map (card type) and MMA math (recent form) on demand.
// Fighters outside the predictor's data (no fight in the last 5 years) render `fallback`, or with
// `legend` (their fighter page) a card from their UFC career alone, where their stats are known.

import type { ReactNode } from "react";

import { useMmaMath, useOffMap, usePredictor, useStyleMap } from "../../data/client";
import { countryOf } from "../../data/countries";
import { eloPointsOf } from "../seo/eloHistory";
import { recentResults } from "./model";
import { cardOf, legendCardOf, TradingCard } from "./TradingCard";

// The card's stats as the fighter's real career numbers (the style map's, the same as UFC
// Stats), where the map has the fighter (off the map, its shrunk numbers, as on their radar). The predictor's inputs are smoothed toward the
// average for the model (right for predicting, but not what a stat line should say).
const CAREER: Record<string, { key: string; scale: number }> = {
  slpm: { key: "significant_strikes_landed_per_minute", scale: 1 },
  sapm: { key: "significant_strikes_absorbed_per_minute", scale: 1 },
  kd15: { key: "knockdowns_per_15_minutes", scale: 1 },
  td15: { key: "average_takedowns_landed_per_15_minutes", scale: 1 },
  sub15: { key: "average_submissions_attempted_per_15_minutes", scale: 1 },
  str_acc: { key: "significant_striking_accuracy", scale: 0.01 },
  str_def: { key: "significant_strike_defence", scale: 0.01 },
  td_acc: { key: "takedown_accuracy", scale: 0.01 },
  td_def: { key: "takedown_defense", scale: 0.01 },
  ctrl_share: { key: "control_time", scale: 0.01 },
};

export function FighterTradingCard({ id, fallback = null, foil, still, gold, legend }: { id: string; fallback?: ReactNode; foil?: boolean; still?: boolean; gold?: boolean; legend?: boolean }) {
  const predictor = usePredictor().data;
  const styleMap = useStyleMap().data;
  const mma = useMmaMath().data;
  // Off the map (few fights): their numbers come from fighter_styles.json, asked for only then.
  const onMap = styleMap?.fighters.find((f) => f.id === id);
  const offMap = useOffMap(!!styleMap && !onMap);

  const fighter = predictor?.fighters.find((f) => f.id === id);
  if (predictor && !fighter && legend) return <LegendTradingCard id={id} fallback={fallback} foil={foil} still={still} gold={gold} />;
  if (!predictor || !fighter) return <>{fallback}</>;

  // On the map, or off it (few fights): either way their career numbers and style group.
  const style = onMap ?? offMap?.find((f) => f.id === id);
  const cluster = style && styleMap?.clusters.find((c) => c.id === style.cluster);
  const inputs = predictor.win_model.inputs;
  const country = onMap ? countryOf(onMap.country, styleMap?.countries) : countryOf(mma?.fighters.find((f) => f.id === id)?.country, mma?.countries);
  return (
    <TradingCard
      key={id} // a different fighter starts face up
      foil={foil}
      still={still}
      content={{
        ...cardOf({
          fighter,
          cluster,
          gold,
          stat: (k) => {
            const career = CAREER[k];
            const real = career ? style?.stats[career.key] : undefined;
            return career && real !== undefined ? real * career.scale : (fighter.x[inputs.indexOf(k)] ?? 0);
          },
          recent: mma ? recentResults(mma, id) : [],
        }),
        country,
      }}
    />
  );
}

const FINISHES = new Set(["KO/TKO", "SUB"]);

/** A retired fighter's card: their UFC career from the fights, their stats from
 * fighter_styles.json. Without those stats (no fight statistics), ``fallback``. ``gold``: as
 * the pack drew it (Legendary); otherwise gold for a former champion. */
function LegendTradingCard({ id, fallback, foil, still, gold }: { id: string; fallback: ReactNode; foil?: boolean; still?: boolean; gold?: boolean }) {
  const styleMap = useStyleMap().data;
  const mma = useMmaMath().data;
  const offMap = useOffMap();
  const me = mma?.fighters.findIndex((f) => f.id === id) ?? -1;
  const style = offMap?.find((f) => f.id === id);
  if (!mma || me < 0 || !style) return <>{fallback}</>;

  const f = mma.fighters[me]!;
  const fights = mma.fights.filter(([w, l]) => w === me || l === me);
  const titleWins = fights.filter(([w, , , , , title]) => title && w === me).length;
  const titleFights = fights.filter(([, , , , , title]) => title).length;
  const finished = fights.filter(([, l, , method]) => l === me && FINISHES.has(method)).length / Math.max(1, fights.length);
  const division = [...fights].reverse().find((r) => r[7] !== "Catch Weight")?.[7] ?? fights.at(-1)?.[7] ?? "";
  const elo = eloPointsOf(mma, id);
  const year = (i: number) => fights.at(i)?.[2].slice(0, 4) ?? "";
  const tagline = [f.height ? `Height ${f.height} cm` : "", f.reach ? `Reach ${f.reach} cm` : "", f.born ? `Born ${f.born.slice(0, 4)}` : ""].filter(Boolean).join(" · ");
  return (
    <TradingCard
      key={id}
      foil={foil}
      still={still}
      content={{
        ...legendCardOf({
          name: f.name,
          image: f.image?.url ?? null,
          record: f.record,
          division,
          peakElo: Math.max(1500, ...elo.map((e) => e.rating)),
          titleWins,
          gold,
          cluster: styleMap?.clusters.find((c) => c.id === style.cluster),
          stat: (k) => {
            const career = CAREER[k];
            const real = career ? style.stats[career.key] : undefined;
            return career && real !== undefined ? real * career.scale : 0;
          },
          finished,
          tagline: tagline || "Former UFC fighter",
          facts: [
            ["UFC fights", String(fights.length)],
            ["UFC years", year(0) === year(-1) ? year(0) : `${year(0)}–${year(-1)}`],
            ["Title fights", `${titleWins}-${titleFights - titleWins}`],
            ["Last fight", fights.at(-1)?.[2].slice(0, 7) ?? ""],
          ],
          recent: recentResults(mma, id),
        }),
        country: countryOf(f.country, mma.countries),
      }}
    />
  );
}
