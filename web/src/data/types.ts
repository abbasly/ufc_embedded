// TypeScript mirror of the JSON written by `ufc_embedded.export` (Python).
// Keep in sync with SCHEMA_VERSION there.

export const STYLE_MAP_SCHEMA_VERSION = 7;

export interface Feature {
  key: string;
  label: string;
  unit: string;
  group: string; // "Striking", "Shot selection" or "Grappling"
  weight: number; // how much the stat counts in the similarity embedding (0..1)
}

export interface Axis {
  label: string;
  low: string;
  high: string;
  weights: Record<string, number>; // feature key -> weight in this axis score
}

export type LayoutId = "axes" | "similarity";

export interface LayoutQuality {
  trustworthiness: number;
  knn_kept: number; // share of each fighter's true 10 nearest neighbours kept
}

export interface Layout {
  id: LayoutId;
  label: string;
  description: string;
  interpretable: boolean; // false: axes carry no meaning, only closeness does
  quality: Record<"2" | "3", LayoutQuality>;
}

export interface Cluster {
  id: number;
  name: string;
  description: string;
  size: number;
  median_stats: Record<string, number>;
}

export interface Neighbour {
  id: string;
  distance: number; // in the similarity embedding (vec @ metric)
  similarity: number; // style match 0-99: how close, ranked among all pairs (data/styleMap.ts)
}

/** How often the embedding recognises a fighter from the other half of their fights. */
export interface SelfMatch {
  n: number;
  top1: number;
  top10: number;
  median_rank: number;
}

export interface Photo {
  url: string;
  credit_url: string; // licence / attribution page
}

/** Professional MMA record (all promotions), from UFCStats. */
export interface FightRecord {
  wins: number;
  losses: number;
  draws: number;
}

/** A fighter as style_map.json sends it (schema 7): only what the browser can't work out. */
export interface FighterWire {
  id: string;
  name: string;
  weight_class: string;
  last_fight: string; // ISO date
  n_fights: number; // UFC fights
  record: FightRecord;
  cluster: number;
  rank: number | null; // current official divisional rank (0 = champion)
  champion: string | null; // division name if current champion
  image: Photo | null;
  country?: string; // flag code ("BR", "GB-ENG") of the country they fight for, where known
  similarity3: number[]; // t-SNE position, 3D
  similarity2: number[]; // and 2D
  stats: number[]; // in math.keys order
  vec: number[]; // the stats standardised, in math.keys order
}

// ---- Fighters off the style map (fighter_styles.json, written by ufc_embedded.export) ----

export const FIGHTER_STYLES_SCHEMA_VERSION = 1;

/** Every UFC fighter with fight statistics who isn't on the map (too few UFC fights, none in its
 * years, or retired long ago), for their fighter page. Stats are shrunk toward the average. */
export interface FighterStylesWire {
  schema_version: number;
  generated_at: string;
  keys: string[]; // the order of each fighter's stats (the map's math.keys)
  // How the map standardises stats: log1p where ``log``, then (x - mean) / scale. Gives "vec".
  scaler: { mean: number[]; scale: number[]; log: boolean[] };
  fighters: { id: string; name: string; weight_class: string; n_fights: number; stats: number[] }[];
}

/** An off-map fighter as the app uses it: percentiles ranked against the map's fighters, and the
 * style group most of their nearest map fighters are in. */
export interface OffMapFighter {
  id: string;
  name: string;
  weight_class: string;
  n_fights: number;
  cluster: number;
  stats: Record<string, number>;
  percentiles: Record<string, number>;
  vec: number[];
  emb: number[];
}

/** A fighter as the app uses it: the wire fields plus what data/styleMap.ts works out on load. */
export interface Fighter {
  id: string;
  name: string;
  weight_class: string;
  last_fight: string; // ISO date
  n_fights: number; // UFC fights
  record: FightRecord;
  cluster: number;
  rank: number | null; // current official divisional rank (0 = champion)
  champion: string | null; // division name if current champion
  image: Photo | null;
  country?: string; // flag code ("BR", "GB-ENG"), where known
  coords: Record<LayoutId, number[]>; // 3D position per layout
  coords_2d: Record<LayoutId, number[]>;
  stats: Record<string, number>;
  percentiles: Record<string, number>; // 0..1 within the map population
  vec: number[]; // standardised stats the map is fitted on, in math.keys order
  emb: number[]; // vec @ metric: the similarity embedding
}

export interface Champion {
  division: string;
  name: string;
  image: Photo | null;
  fighter_id: string | null; // null if not on the map (not enough data)
}

/** The embedding and Style axes as numbers (see ufc_embedded.export: "math"): fighter math,
 * the "most similar" lists and the Style axes positions are all worked out from these. */
export interface StyleMath {
  keys: string[]; // the stat behind each number of stats, vec and weights (not the features order)
  weights: number[]; // per stat: how much it counts in the similarity embedding (0..1)
  metric: number[][]; // the similarity embedding is vec @ metric (rows follow keys)
  typical_distance: number; // the median distance between two fighters (no longer used for the match score)
  // Style axes position of any vector v: (v @ matrix - mean) / std * scale3 (3D), or the
  // first two of those with scale2 (2D).
  projection: { matrix: number[][]; mean: number[]; std: number[]; scale3: number; scale2: number };
}

export interface StyleMapData {
  schema_version: number;
  generated_at: string;
  source: {
    fights_until: string;
    active_years: number;
    min_fights: number;
  };
  champions_as_of: string | null;
  champions: Champion[];
  features: Feature[];
  // Self-match test of the old 8-stat embedding and of the one on the map.
  embedding_check: { career_stats?: SelfMatch; style_stats?: SelfMatch };
  axes: Axis[];
  layouts: Layout[];
  clusters: Cluster[];
  math: StyleMath;
  fighters: Fighter[];
  countries?: Record<string, string>; // flag code -> country name, for the codes used
}

/** style_map.json itself, before data/styleMap.ts fills in the rest. */
export interface StyleMapWire extends Omit<StyleMapData, "fighters"> {
  fighters: FighterWire[];
}

// ---- MMA math (written by ufc_embedded.mma_math) ----

export const MMA_MATH_SCHEMA_VERSION = 3;

export interface MmaFighter {
  id: string; // same slug as the style map, when the fighter is on it
  name: string;
  record: FightRecord;
  champion: string | null;
  rank: number | null; // current divisional rank (0 = champion), null if unranked
  image: Photo | null;
  // Where UFCStats knows them (fighter pages of retired fighters use these):
  born?: string; // ISO date of birth
  height?: number; // cm
  reach?: number; // cm
  country?: string; // flag code ("BR", "GB-ENG") of the country they fight for, where known
  video?: { id: string; title: string }; // a highlight video on the UFC's YouTube channel
}

// Compact row: [winner, loser, date, method, round, title, winnerOdds, weightClass]
export type FightRow = [number, number, string, string, number | null, boolean, number | null, string];

export interface MmaMathData {
  schema_version: number;
  fights_until: string;
  giant_loop_size: number;
  fighters: MmaFighter[];
  fights: FightRow[];
  cycles: number[][]; // fight indices; each fight's loser is the next fight's winner
  countries?: Record<string, string>; // flag code -> country name, for the codes used
}

// ---- Fight predictor (written by ufc_embedded.train) ----

export const PREDICTOR_SCHEMA_VERSION = 2;

export interface PredictorFighter {
  id: string; // same public id as the style map / MMA math
  name: string;
  weight_class: string;
  last_fight: string;
  record: FightRecord;
  rank: number | null;
  champion: string | null;
  image: Photo | null;
  elo: number;
  elo_year_ago: number | null; // null if they hadn't fought in the UFC a year ago
  elo_peak: number;
  /** Their Elo over the next three fights (fighters active in the last 2 years), each as
   * [expected change, 10%, 25%, 75%, 90%] relative to today's rating; see elo_forecast.py. */
  elo_forecast?: number[][] | null;
  x: number[]; // feature values, in win_model.inputs order
}

export interface PredictorData {
  schema_version: number;
  generated_at: string;
  fights_until: string;
  trained_until: string;
  rankings_as_of: string;
  validation: Record<string, Record<string, number>>;
  feature_labels: Record<string, string>;
  // P(A wins) = sigmoid(sum_i weights[i] * (a.x[i] - b.x[i]) / scale[i])
  win_model: { inputs: string[]; weights: number[]; scale: number[] };
  // P(method | winner) = softmax(coef . standardise([winner feats, loser feats, extras]) + intercept)
  method_model: {
    classes: string[];
    winner_inputs: string[];
    loser_inputs: string[];
    extra_inputs: string[];
    mean: number[];
    scale: number[];
    coef: number[][];
    intercept: number[];
  };
  fighters: PredictorFighter[];
  // Upcoming UFC cards from bookmakers' listings (added after schema 2; absent in old files).
  upcoming?: UpcomingCard[];
}

export interface UpcomingFight {
  a: string | null; // public fighter id, null for fighters we have no data on (debutants)
  b: string | null;
  a_name: string;
  b_name: string;
  p_market: number | null; // bookmakers' vig-free P(A wins)
  main?: boolean; // the bout the event is named after
  segment?: "main" | "prelims" | "early"; // where on the card (from Wikipedia's card)
  title?: boolean; // a championship fight
}

export interface UpcomingCard {
  date: string; // yyyy-mm-dd
  name?: string | null; // "UFC 335: Oliveira vs. Lopes" (from Wikipedia), if known
  city?: string | null;
  fights: UpcomingFight[];
}
