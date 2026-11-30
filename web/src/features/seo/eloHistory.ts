// Every fighter's Elo after each of their UFC fights, replayed from MMA Math's fight list with the
// pipeline's rule (src/ufc_embedded/ratings.py): everyone starts at 1500, K = 80, fights in date
// order. It matches the exported ratings to within a point (the list has no draws). Pure.

import type { MmaMathData } from "../../data/types";

export const ELO_START = 1500;
const K = 80;

export interface EloStep {
  date: string;
  rating: number; // after this fight
  change: number;
  result: "W" | "L";
  opponent: number; // index into MmaMathData.fighters
}

const cache = new WeakMap<MmaMathData, Map<number, EloStep[]>>();

/** Each fighter's Elo history (by MMA Math index), worked out once per data set. */
export function eloHistories(mma: MmaMathData): Map<number, EloStep[]> {
  const known = cache.get(mma);
  if (known) return known;
  const order = mma.fights.map((f, i) => ({ w: f[0], l: f[1], date: f[2], i })).sort((a, b) => a.date.localeCompare(b.date) || a.i - b.i);
  const rating = new Map<number, number>();
  const out = new Map<number, EloStep[]>();
  const push = (who: number, step: EloStep) => {
    const list = out.get(who) ?? [];
    list.push(step);
    out.set(who, list);
  };
  for (const f of order) {
    const a = rating.get(f.w) ?? ELO_START;
    const b = rating.get(f.l) ?? ELO_START;
    const delta = K * (1 - 1 / (1 + 10 ** ((b - a) / 400)));
    rating.set(f.w, a + delta);
    rating.set(f.l, b - delta);
    push(f.w, { date: f.date, rating: Math.round(a + delta), change: Math.round(delta), result: "W", opponent: f.l });
    push(f.l, { date: f.date, rating: Math.round(b - delta), change: -Math.round(delta), result: "L", opponent: f.w });
  }
  cache.set(mma, out);
  return out;
}

/** A fighter's Elo after one of their UFC fights, ready to draw. */
export interface EloPoint {
  date: string;
  rating: number;
  change: number;
  result: "W" | "L";
  opponent: string;
}

/** A fighter's Elo after each of their UFC fights, oldest first (empty if they have none). */
export function eloPointsOf(mma: MmaMathData, id: string): EloPoint[] {
  const index = indexOf(mma).get(id);
  if (index === undefined) return [];
  return (eloHistories(mma).get(index) ?? []).map((s) => ({
    date: s.date,
    rating: s.rating,
    change: s.change,
    result: s.result,
    opponent: mma.fighters[s.opponent]!.name,
  }));
}

const indexes = new WeakMap<MmaMathData, Map<string, number>>();
function indexOf(mma: MmaMathData): Map<string, number> {
  let map = indexes.get(mma);
  if (!map) {
    map = new Map(mma.fighters.map((f, i) => [f.id, i]));
    indexes.set(mma, map);
  }
  return map;
}
