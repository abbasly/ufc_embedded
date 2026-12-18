// style_map.json sends only what the browser can't work out itself (schema 7): per fighter, the
// t-SNE position and the stats, raw and standardised ("vec"). Everything else is a few
// milliseconds of arithmetic here, and costs nothing to download:
// - the Style axes position: a linear function of vec (math.projection), exact;
// - the similarity embedding, vec @ math.metric, and from it the "most similar" lists;
// - the percentiles, by ranking every stat across the map.
// The fighters off the map (fighter_styles.json) are worked out against it in hydrateOffMap.
// Worked out once when the data loads (hydrateStyleMap), except the "most similar" lists, which
// are worked out for the fighter being looked at (neighboursOf).

import type { Fighter, FighterStylesWire, Neighbour, OffMapFighter, StyleMapData, StyleMapWire, StyleMath } from "./types";

export type Vec3 = [number, number, number];

/** The linear part of placing a vector on Style axes (no centring): also an arrow's direction. */
export function axesLinear(math: StyleMath, v: number[], dims: 2 | 3): Vec3 {
  const p = math.projection;
  const scale = dims === 3 ? p.scale3 : p.scale2;
  const out: Vec3 = [0, 0, 0];
  for (let a = 0; a < dims; a++) {
    let s = 0;
    v.forEach((x, i) => (s += x * p.matrix[i]![a]!));
    out[a] = (s / p.std[a]!) * scale;
  }
  return out;
}

/** Where a vector sits on the Style axes layout, exactly as the Python pipeline places it. */
export function axesPlace(math: StyleMath, v: number[], dims: 2 | 3): Vec3 {
  const p = math.projection;
  const scale = dims === 3 ? p.scale3 : p.scale2;
  const out = axesLinear(math, v, dims);
  for (let a = 0; a < dims; a++) out[a] = out[a]! - (p.mean[a]! / p.std[a]!) * scale;
  return out;
}

/** A vector in the similarity embedding: v @ metric. */
export function embed(math: StyleMath, v: number[]): number[] {
  const dims = math.metric[0]!.length;
  const out = new Array<number>(dims).fill(0);
  v.forEach((x, i) => {
    const row = math.metric[i]!;
    for (let j = 0; j < dims; j++) out[j]! += x * row[j]!;
  });
  return out;
}

export const embDistance = (a: number[], b: number[]) => {
  let d = 0;
  for (let j = 0; j < a.length; j++) d += (a[j]! - b[j]!) ** 2;
  return Math.sqrt(d);
};

// The style match, 0-99: how a distance ranks among every pair of fighters on the map (men with
// men, women with women). With c the share of pairs that are closer, it's 100 × (1 − √(c / 0.25)):
// 0 for a pair outside the closest quarter, 50 for closer than 94% of pairs, 90 for closer than
// 99.75%. A typical closest match scores about 88, the 3rd about 82, the 10th about 70; an
// unusual fighter's (Khabib's, Islam's) about 40-50. (Even a closest match is about half as far
// as a typical pair, so a score against the typical distance put good matches near 50; a plain
// percentile put every match at 99-something; a straight line over the closest 10% put unusual
// fighters' matches at 0.)
const MATCH_SHARE = 0.25; // pairs outside the closest quarter score 0

const pairCache = new WeakMap<StyleMapData, { men: Float64Array; women: Float64Array }>();
const isWomen = (f: { weight_class: string }) => f.weight_class.startsWith("Women");

/** Every same-gender pair's distance on the map, sorted, for men and women (worked out once). */
export function pairDistances(data: StyleMapData, women: boolean): Float64Array {
  let pairs = pairCache.get(data);
  if (!pairs) {
    const men: number[] = [];
    const wom: number[] = [];
    const f = data.fighters;
    for (let i = 0; i < f.length; i++)
      for (let j = i + 1; j < f.length; j++) {
        if (isWomen(f[i]!) !== isWomen(f[j]!)) continue;
        (isWomen(f[i]!) ? wom : men).push(embDistance(f[i]!.emb, f[j]!.emb));
      }
    pairs = { men: Float64Array.from(men).sort(), women: Float64Array.from(wom).sort() };
    pairCache.set(data, pairs);
  }
  return women && pairs.women.length ? pairs.women : pairs.men;
}

/** The share of ``sorted`` distances further apart than ``d`` (binary search). */
export function closerThan(sorted: Float64Array, d: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! <= d) lo = mid + 1;
    else hi = mid;
  }
  return 1 - lo / sorted.length;
}

/** A distance as the style match, 0-99 (99 at most: no two fighters are the same). */
export const similarityScore = (data: StyleMapData, distance: number, women: boolean) => {
  const closer = 1 - closerThan(pairDistances(data, women), distance);
  return Math.min(99, Math.max(0, Math.floor(100 * (1 - Math.sqrt(closer / MATCH_SHARE)))));
};

/** How long a match's bar is drawn, in % (a sliver at least, so a 0 still shows a bar). */
export const matchBar = (similarity: number) => Math.max(3, similarity);

/** Each value's percentile among all of them, ties sharing their average rank (as pandas'
 * rank(pct=True), which the pipeline used before). */
export function percentiles(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  for (let start = 0; start < order.length; ) {
    let end = start;
    while (end + 1 < order.length && order[end + 1]![0] === order[start]![0]) end++;
    const rank = (start + end) / 2 + 1; // 1-based, averaged over the tie
    for (let k = start; k <= end; k++) out[order[k]![1]] = rank / values.length;
    start = end + 1;
  }
  return out;
}

/** The data as the app uses it: style_map.json plus what's worked out from it. */
export function hydrateStyleMap(wire: StyleMapWire): StyleMapData {
  const { math } = wire;
  const pct = math.keys.map((_, i) => percentiles(wire.fighters.map((f) => f.stats[i]!)));
  const fighters: Fighter[] = wire.fighters.map((f, n) => {
    const { similarity3, similarity2, stats, vec, ...rest } = f;
    return {
      ...rest,
      coords: { axes: axesPlace(math, vec, 3), similarity: similarity3 },
      coords_2d: { axes: axesPlace(math, vec, 2).slice(0, 2), similarity: similarity2 },
      stats: Object.fromEntries(math.keys.map((k, i) => [k, stats[i]!])),
      percentiles: Object.fromEntries(math.keys.map((k, i) => [k, pct[i]![n]!])),
      vec,
      emb: embed(math, vec),
    };
  });
  return { ...wire, fighters };
}

/** The fighters off the map, as the fighter pages use them: their "vec" (standardised as the
 * map's are), each stat placed among the map's values (the same scale as everyone's radar), and
 * the style group of the map fighters nearest them. */
export function hydrateOffMap(styles: StyleMapData, wire: FighterStylesWire): OffMapFighter[] {
  const { math } = styles;
  const { mean, scale, log } = wire.scaler;
  const sorted = math.keys.map((k) => styles.fighters.map((f) => f.stats[k]!).sort((a, b) => a - b));
  return wire.fighters.map((f) => {
    const vec = f.stats.map((x, i) => ((log[i] ? Math.log1p(x) : x) - mean[i]!) / scale[i]!);
    const emb = embed(math, vec);
    const near = styles.fighters
      .map((o) => ({ cluster: o.cluster, d: embDistance(emb, o.emb) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, NEAREST_FOR_GROUP);
    const votes = new Map<number, number>();
    near.forEach((o) => votes.set(o.cluster, (votes.get(o.cluster) ?? 0) + 1));
    return {
      id: f.id,
      name: f.name,
      weight_class: f.weight_class,
      n_fights: f.n_fights,
      cluster: [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0,
      stats: Object.fromEntries(math.keys.map((k, i) => [k, f.stats[i]!])),
      percentiles: Object.fromEntries(math.keys.map((k, i) => [k, percentileAmong(sorted[i]!, f.stats[i]!)])),
      vec,
      emb,
    };
  });
}

/** How many of the nearest map fighters vote on an off-map fighter's style group. */
const NEAREST_FOR_GROUP = 7;

/** Where ``v`` falls among ``sorted`` (ascending), as ``percentiles`` would rank it: the share
 * below it, with ties counting half. */
export function percentileAmong(sorted: number[], v: number): number {
  let below = 0;
  let equal = 0;
  for (const x of sorted) {
    if (x < v) below++;
    else if (x === v) equal++;
    else break;
  }
  return Math.min(1, Math.max(0, (below + equal / 2 + 0.5) / sorted.length));
}

/** A fighter's k most similar fighters: across the map (either gender), or in their own weight
 * class. The match is ranked among pairs of the fighter's own gender either way. */
export function neighboursOf(data: StyleMapData, f: Pick<Fighter, "id" | "emb" | "weight_class">, scope: "all" | "division", k = 5): Neighbour[] {
  return data.fighters
    .filter((o) => o.id !== f.id && (scope === "all" || o.weight_class === f.weight_class))
    .map((o) => ({ id: o.id, distance: embDistance(f.emb, o.emb) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, k)
    .map((n) => ({ ...n, similarity: similarityScore(data, n.distance, isWomen(f)) }));
}
