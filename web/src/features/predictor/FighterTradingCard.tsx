// The trading card for any fighter by id, usable on every page. Loads the predictor data
// (stats, Elo, photo), the style map (card type) and MMA math (recent form) on demand.
// Fighters outside the predictor's data (no fight in the last 5 years) render `fallback`.

import type { ReactNode } from "react";

import { useMmaMath, usePredictor, useStyleMap } from "../../data/client";
import { recentResults } from "./model";
import { cardOf, TradingCard } from "./TradingCard";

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

export function FighterTradingCard({ id, fallback = null, foil, still, gold }: { id: string; fallback?: ReactNode; foil?: boolean; still?: boolean; gold?: boolean }) {
  const predictor = usePredictor().data;
  const styleMap = useStyleMap().data;
  const mma = useMmaMath().data;

  const fighter = predictor?.fighters.find((f) => f.id === id);
  if (!predictor || !fighter) return <>{fallback}</>;

  // On the map, or off it (few fights): either way their career numbers and style group.
  const style = styleMap?.fighters.find((f) => f.id === id) ?? styleMap?.extra.find((f) => f.id === id);
  const cluster = style && styleMap?.clusters.find((c) => c.id === style.cluster);
  const inputs = predictor.win_model.inputs;
  return (
    <TradingCard
      key={id} // a different fighter starts face up
      foil={foil}
      still={still}
      content={cardOf({
        fighter,
        cluster,
        gold,
        stat: (k) => {
          const career = CAREER[k];
          const real = career ? style?.stats[career.key] : undefined;
          return career && real !== undefined ? real * career.scale : (fighter.x[inputs.indexOf(k)] ?? 0);
        },
        recent: mma ? recentResults(mma, id) : [],
      })}
    />
  );
}
