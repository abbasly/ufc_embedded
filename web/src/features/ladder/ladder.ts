// Pure helpers for the Elo ladder.

import type { FightRecord, MmaMathData, Photo, PredictorFighter } from "../../data/types";
import { eloHistories } from "../seo/eloHistory";

export const ACTIVE_YEARS = 2;

/** Fighters who fought within `years` of `asOf` (ISO date). */
export function isActive(f: PredictorFighter, asOf: string, years = ACTIVE_YEARS): boolean {
  const cutoff = new Date(asOf);
  cutoff.setFullYear(cutoff.getFullYear() - years);
  return new Date(f.last_fight) >= cutoff;
}

/** Elo change over the last 12 months, or null for fighters who debuted since. */
export const yearChange = (f: PredictorFighter) => (f.elo_year_ago === null ? null : f.elo - f.elo_year_ago);

/** Biggest risers (sign 1) or fallers (sign -1) over the last year, ignoring tiny moves. */
export function movers(fighters: PredictorFighter[], sign: 1 | -1, n = 5): PredictorFighter[] {
  return fighters
    .filter((f) => (yearChange(f) ?? 0) * sign > 0)
    .sort((a, b) => (yearChange(b)! - yearChange(a)!) * sign)
    .slice(0, n);
}

/** One fighter in the all-time view: their best Elo ever, and where they ended. */
export interface AllTimeRow {
  id: string;
  name: string;
  image: Photo | null;
  champion: string | null;
  record: FightRecord;
  weight_class: string; // the division of their last UFC fight
  peak: number;
  peakDate: string;
  final: number;
  first: string; // first and last UFC fight (yyyy-mm-dd)
  last: string;
}

const allTimeCache = new WeakMap<MmaMathData, AllTimeRow[]>();

/** Every UFC fighter ever, best peak Elo first. Fighters with fewer than ``minFights`` UFC fights
 * are left out (a debut win alone says little). */
export function allTimeRanking(mma: MmaMathData, minFights = 3): AllTimeRow[] {
  const known = allTimeCache.get(mma);
  if (known) return known;
  const histories = eloHistories(mma);
  // The division each fighter last fought in.
  const division = new Map<number, string>();
  for (const [w, l, , , , , , wc] of mma.fights) {
    division.set(w, wc);
    division.set(l, wc);
  }
  const rows: AllTimeRow[] = [];
  histories.forEach((steps, i) => {
    if (steps.length < minFights) return;
    const f = mma.fighters[i]!;
    const best = steps.reduce((a, b) => (b.rating > a.rating ? b : a));
    rows.push({
      id: f.id,
      name: f.name,
      image: f.image,
      champion: f.champion,
      record: f.record,
      weight_class: division.get(i) ?? "",
      peak: best.rating,
      peakDate: best.date,
      final: steps.at(-1)!.rating,
      first: steps[0]!.date,
      last: steps.at(-1)!.date,
    });
  });
  rows.sort((a, b) => b.peak - a.peak || a.name.localeCompare(b.name));
  allTimeCache.set(mma, rows);
  return rows;
}
