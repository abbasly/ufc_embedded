// What search engines should find: a page per fighter, per upcoming card and per upcoming fight,
// plus an index of each. Pure functions over the site's data, used twice: at build time
// (scripts/route-previews.mjs writes each page as real HTML) and in the browser (SeoPage.tsx
// shows the same page inside the app).

import { type Country, countryLookup } from "../../data/countries";
import { neighboursOf } from "../../data/styleMap";
import type { MmaFighter, MmaMathData, OffMapFighter, PredictorData, PredictorFighter, StyleMapData, UpcomingCard, UpcomingFight } from "../../data/types";
import { shortestChain, toFight, winsByFighter } from "../mma-math/graph";
import { ELO_START, type EloPoint, eloHistories, eloPointsOf } from "./eloHistory";
import { OWNER_ID, OWNER_NAME, type OwnerRow, ownerPage } from "./owner";

export type { EloPoint } from "./eloHistory";
import { headToHead, outcomes, winProb } from "../predictor/model";
import { styleBlurb } from "../style-map/copy";
import { STYLE_COLORS } from "../style-map/model";

export interface SeoData {
  predictor: PredictorData;
  mma: MmaMathData;
  styles: StyleMapData;
  offMap: OffMapFighter[]; // fighters off the style map (fighter_styles.json; empty without it)
}

export interface Meta {
  path: string; // no slashes around it, e.g. "fighters/johnny-walker"
  title: string;
  description: string;
  jsonLd: Record<string, unknown>[];
  /** When the page's content last changed (YYYY-MM-DD), for the sitemap; without it, the data's
   * date (route-previews.mjs). */
  lastmod?: string;
  /** Kept out of search results (but reachable, and its links followed): pages too thin to be
   * worth a search result, which would only lower how the rest of the site is judged. */
  noindex?: boolean;
}

export interface Link {
  path: string | null; // null: no page of ours to link to
  name: string;
}

export interface FightSummary {
  path: string;
  a: Link;
  b: Link;
  aImage: string | null;
  bImage: string | null;
  aCountry: Country | null;
  bCountry: Country | null;
  main: boolean;
  segment: "main" | "prelims" | "early";
  title: boolean;
  pick: { name: string; pct: number; source: "model" | "bookies"; method: string | null } | null;
  favourite: "a" | "b" | null; // whose side the pick is on
}

export interface RecentRow {
  result: "W" | "L";
  opponent: Link & { image: string | null };
  method: string;
  date: string;
  round: number | null;
  title: boolean;
  division: string;
  underdog: number | null; // the winner's American odds, when they won as the underdog
}

/** One of a fighter's career stats, like UFC Stats shows them, with where they rank. */
export interface StatRow {
  label: string;
  short: string; // the radar's spoke
  value: string;
  pct: number; // percentile among the fighters on the style map, 0-100
}

export interface FighterPage {
  kind: "fighter";
  meta: Meta;
  name: string;
  intro: string;
  image: { url: string; creditUrl: string } | null;
  facts: { label: string; value: string }[];
  stats: { record: string; elo: number; rank: string | null; division: string };
  recent: RecentRow[];
  style: { name: string; color: string; description: string; traits: string[]; groups: { name: string; rows: StatRow[] }[]; fewFights?: number | null } | null;
  history: RecentRow[]; // every UFC fight, latest first
  elo: EloPoint[]; // their Elo after each UFC fight, oldest first
  forecast: number[][] | null; // the next three fights (see PredictorFighter.elo_forecast)
  similar: (Link & { similarity: number; image: string | null })[];
  similarPath: string | null; // the "fighters like X" page
  explore: { href: string; title: string; text: string }[]; // the site's tools, about this fighter (href: no leading slash)
  next: { fight: string; opponent: string; card: string; date: string; chance: number | null } | null;
  country: Country | null; // the country they fight for, where known
  video: { id: string; title: string } | null; // a highlight video (YouTube, the UFC's channel)
  id: string;
  owner?: { record: OwnerRow[]; site: string }; // the site's author (owner.ts), not a fighter
}

/** One fighter on a "fighters like X" page. */
export interface SimilarRow extends Link {
  similarity: number; // style match, 0-99
  image: string | null;
  division: string;
  record: string;
  style: { name: string; color: string } | null;
  shared: string[]; // stats both stand out in (top quarter), strongest first
  stats: StatRow[]; // their career stats, in the radar's spoke order (for the overlay)
}

export interface SimilarPage {
  kind: "similar";
  meta: Meta;
  id: string;
  name: string;
  intro: string;
  fighterPath: string;
  style: { name: string; color: string; description: string; traits: string[]; groups: { name: string; rows: StatRow[] }[]; fewFights?: number | null } | null;
  matches: SimilarRow[]; // any division
  division: { name: string; rows: SimilarRow[] }; // their own division
}

export interface CardPage {
  kind: "card";
  meta: Meta;
  name: string;
  date: string;
  city: string | null;
  intro: string;
  fights: FightSummary[];
  pickemEvent: string; // its card in Pick'em
}

export interface FightPage {
  kind: "fight";
  meta: Meta;
  title: string;
  intro: string;
  card: Link;
  date: string;
  a: Link;
  b: Link;
  model: { aPct: number; bPct: number; outcomes: { text: string; pct: number }[] } | null;
  market: { aPct: number; bPct: number } | null;
  tape: { label: string; a: string; b: string }[];
  history: { winner: string; method: string; date: string }[];
  predictorHref: string | null;
  pickemEvent: string; // its card in Pick'em
  bout: FightSummary; // the two of them face to face, with the pick (as on the card's page)
  /** "How the fight looks": a few sentences written from the data (form, styles, ratings, MMA
   * math, model against bookmakers), so each fight's page says something of its own. */
  breakdown: string[];
}

export interface IndexPage {
  kind: "index";
  meta: Meta;
  heading: string;
  intro: string;
  groups: { heading: string; links: { path: string; name: string; note?: string; image?: string | null }[]; bout?: FightSummary }[];
  counts?: { items: number; groups: number }; // the whole list's size (it stays put while a search narrows the groups)
}

export type SeoPageModel = FighterPage | SimilarPage | CardPage | FightPage | IndexPage;

const SITE = "UFC Embedded";
const NOT_ADVICE = "Predictions are for fun, not betting advice.";

export const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Whether a name contains every word of a search, ignoring accents and case ("prochazka jiri"
 * finds Jiří Procházka). An empty search matches everyone. */
export function nameMatches(name: string, query: string): boolean {
  const target = slug(name);
  return slug(query)
    .split("-")
    .every((word) => target.includes(word));
}

const lastName = (name: string) => name.split(" ").at(-1)!;
const pct = (p: number) => Math.round(p * 100);
const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const recordText = (r: { wins: number; losses: number; draws: number }) => `${r.wins}-${r.losses}-${r.draws}`;
const METHOD_WORDS: Record<string, string> = { "KO/TKO": "KO/TKO", SUB: "submission", DEC: "decision" };
const methodWord = (m: string) => METHOD_WORDS[m] ?? m;

export const fighterPath = (id: string) => `fighters/${id}`;
export const similarPath = (id: string) => `fighters/${id}/similar`;
const SIMILAR = 10; // fighters on a "fighters like X" page
const SIMILAR_IN_DIVISION = 5;
const cardName = (card: UpcomingCard) => card.name ?? `UFC card, ${longDate(card.date)}`;
/** "UFC 334" out of "UFC 334: Gane vs. Hokit"; the whole name when there's no colon. */
const shortCard = (name: string) => name.split(":")[0]!;
export const cardPath = (card: UpcomingCard) => `cards/${slug(card.name ?? `ufc-card-${card.date}`)}`;
const fightKey = (f: UpcomingFight) => `${f.a ?? slug(f.a_name)}-vs-${f.b ?? slug(f.b_name)}`;
export const fightPath = (f: UpcomingFight) => `fights/${fightKey(f)}`;

const breadcrumbs = (siteUrl: string, trail: { name: string; path: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [{ name: SITE, path: "" }, ...trail].map((t, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: t.name,
    item: t.path ? `${siteUrl}${t.path}/` : siteUrl,
  })),
});

interface Prediction {
  a: PredictorFighter | undefined;
  b: PredictorFighter | undefined;
  pA: number | null; // the model's P(A wins), when it knows both fighters
  method: string | null; // the likeliest way the likelier winner wins
}

function predict(d: SeoData, byId: Map<string, PredictorFighter>, f: UpcomingFight): Prediction {
  const a = f.a ? byId.get(f.a) : undefined;
  const b = f.b ? byId.get(f.b) : undefined;
  if (!a || !b) return { a, b, pA: null, method: null };
  const pA = winProb(d.predictor.win_model, a, b);
  const winner = pA >= 0.5 ? a : b;
  const top = outcomes(d.predictor, a, b).find((o) => o.winner.id === winner.id);
  return { a, b, pA, method: top?.method ?? null };
}

/** Photos and flags for a card's fighters (they may be on the map, the predictor or MMA math). */
interface Faces {
  photo: (id: string) => string | null;
  country: (id: string) => Country | null;
}

function summarise(d: SeoData, byId: Map<string, PredictorFighter>, f: UpcomingFight, faces: Faces): FightSummary {
  const { pA, method } = predict(d, byId, f);
  const a: Link = { path: f.a && byId.has(f.a) ? fighterPath(f.a) : null, name: f.a_name };
  const b: Link = { path: f.b && byId.has(f.b) ? fighterPath(f.b) : null, name: f.b_name };
  let pick: FightSummary["pick"] = null;
  let p: number | null = null;
  if (pA !== null) {
    p = pA;
    pick = { name: pA >= 0.5 ? f.a_name : f.b_name, pct: pct(Math.max(pA, 1 - pA)), source: "model", method };
  } else if (f.p_market !== null) {
    p = f.p_market;
    pick = { name: f.p_market >= 0.5 ? f.a_name : f.b_name, pct: pct(Math.max(f.p_market, 1 - f.p_market)), source: "bookies", method: null };
  }
  return {
    path: fightPath(f),
    a,
    b,
    aImage: f.a ? faces.photo(f.a) : null,
    bImage: f.b ? faces.photo(f.b) : null,
    aCountry: f.a ? faces.country(f.a) : null,
    bCountry: f.b ? faces.country(f.b) : null,
    main: !!f.main,
    segment: f.segment ?? "main",
    title: !!f.title,
    pick,
    favourite: p === null ? null : p >= 0.5 ? "a" : "b",
  };
}

/** The card's id in Pick'em (ufc_embedded/pickem_sync.py's event_id): "2027-01-30-ufc-336". */
const pickemEvent = (card: UpcomingCard) => `${card.date}-${slug(card.name ? card.name.split(":")[0]! : "ufc")}`;

function rankText(f: PredictorFighter): string | null {
  if (f.champion) return `${f.champion} champion`;
  if (f.rank) return `#${f.rank} ${f.weight_class}`;
  return null;
}

/** The radar's spoke names: a word or two each. */
const SHORT: Record<string, string> = {
  "Strikes landed / min": "Landed",
  "Striking accuracy": "Accuracy",
  "Knockdowns / 15 min": "Knockdowns",
  "Strikes absorbed / min": "Absorbed",
  "Strike defence": "Str. defence",
  "Body strikes": "Body",
  "Leg strikes": "Legs",
  "Strikes in the clinch": "Clinch",
  "Strikes on the ground": "Ground",
  "Takedowns / 15 min": "Takedowns",
  "Takedown accuracy": "TD accuracy",
  "Control time": "Control",
  "Sub attempts / 15 min": "Subs",
  "Takedown defence": "TD defence",
};

/** A stat as UFC Stats would print it: "5.61", "56%". */
function statValue(value: number, unit: string): string {
  if (unit.startsWith("%")) return `${Math.round(value)}%`;
  return value.toFixed(2);
}

/** All of a fighter's career stats, grouped (striking, shot selection, grappling). */
function statGroups(d: SeoData, f: { stats: Record<string, number>; percentiles: Record<string, number> }): { name: string; rows: StatRow[] }[] {
  return styleStatGroups(d.styles, f);
}

/** The same, from the style map alone (Fighter Lab draws the radar with it). */
export function styleStatGroups(styles: StyleMapData, f: { stats: Record<string, number>; percentiles: Record<string, number> }): { name: string; rows: StatRow[] }[] {
  const groups = new Map<string, StatRow[]>();
  for (const feature of styles.features) {
    const rows = groups.get(feature.group) ?? [];
    rows.push({
      label: feature.label,
      short: SHORT[feature.label] ?? feature.label,
      value: statValue(f.stats[feature.key] ?? 0, feature.unit),
      pct: Math.round((f.percentiles[feature.key] ?? 0) * 100),
    });
    groups.set(feature.group, rows);
  }
  return [...groups.entries()].map(([name, rows]) => ({ name, rows }));
}

/** Every page, keyed by path. With ``only`` (a path), just that page: what the app shows, without
 * working out all 1,900 (half a second on a laptop, seconds on a phone). */
/** A fight's breakdown (FightPage.breakdown): sentences from the data, each only when there's
 * something to say. */
function breakdown(
  d: SeoData,
  wins: ReturnType<typeof winsByFighter>,
  a: PredictorFighter,
  b: PredictorFighter,
  pA: number | null,
  pMarket: number | null,
): string[] {
  const mmaIndex = new Map(d.mma.fighters.map((f, i) => [f.id, i]));
  const [la, lb] = [lastName(a.name), lastName(b.name)];
  const out: string[] = [];

  // Form: the last five UFC fights, and a streak of three or more.
  const form = (f: PredictorFighter) => {
    const me = mmaIndex.get(f.id);
    if (me === undefined) return null;
    const results = d.mma.fights.filter(([w, l]) => w === me || l === me).map(([w]) => (w === me ? "W" : "L")).reverse();
    const last5 = results.slice(0, 5);
    let streak = 0;
    while (streak < results.length && results[streak] === results[0]) streak++;
    return { won: last5.filter((r) => r === "W").length, of: last5.length, streak: streak >= 3 ? { n: streak, won: results[0] === "W" } : null };
  };
  const [fa, fb] = [form(a), form(b)];
  if (fa && fb && fa.of && fb.of) {
    const line = (name: string, f: NonNullable<typeof fa>, again: boolean) =>
      `${name} ${f.won}-${f.of - f.won}${again ? "" : f.of === 1 ? " in a single UFC fight" : ` in the last ${f.of} UFC fights`}` +
      (f.streak ? `, on a ${f.streak.n}-fight ${f.streak.won ? "winning" : "losing"} streak` : "");
    out.push(`Form: ${line(la, fa, false)}; ${line(lb, fb, fa.of === fb.of)}.`);
  }

  // Styles: each one's style group and what they stand out in.
  const styleById = new Map(d.styles.fighters.map((f) => [f.id, f]));
  const offMapById = new Map(d.offMap.map((f) => [f.id, f]));
  const style = (f: PredictorFighter) => {
    const s = styleById.get(f.id) ?? offMapById.get(f.id);
    if (!s) return null;
    const cluster = d.styles.clusters.find((c) => c.id === s.cluster);
    const best = d.styles.features
      // In a sentence, without the rate's units: "knockdowns", not "knockdowns / 15 min".
      .map((feature) => ({ label: feature.label.toLowerCase().replace(/\s*\/\s*(15 )?min$/, ""), p: s.percentiles[feature.key] ?? 0 }))
      .filter((t) => t.p >= 0.85)
      .sort((x, y) => y.p - x.p)
      .slice(0, 2)
      .map((t) => t.label);
    return cluster ? { group: cluster.name.toLowerCase(), best } : null;
  };
  const [sa, sb] = [style(a), style(b)];
  if (sa && sb) {
    const strengths = (name: string, s: NonNullable<typeof sa>) =>
      s.best.length ? `${name} is near the top of the UFC in ${s.best.join(" and ")}` : "";
    const both = [strengths(la, sa), strengths(lb, sb)].filter(Boolean).join("; ");
    out.push(
      sa.group === sb.group
        ? `Both are ${sa.group}${both ? `: ${both}` : ""}.`
        : `A clash of styles: ${la} is one of the ${sa.group}, ${lb} one of the ${sb.group}${both ? `. ${both.replace(/^./, (c) => c.toUpperCase())}` : ""}.`,
    );
  }

  // Ratings: the Elo gap, and how each has moved over the year.
  const gap = a.elo - b.elo;
  const trend = (f: PredictorFighter) => (f.elo_year_ago === null ? 0 : f.elo - f.elo_year_ago);
  const [ta, tb] = [trend(a), trend(b)];
  const moving = [
    Math.abs(ta) >= 40 ? `${la} ${ta > 0 ? "up" : "down"} ${Math.abs(ta)} over the past year` : "",
    Math.abs(tb) >= 40 ? `${lb} ${tb > 0 ? "up" : "down"} ${Math.abs(tb)} over the past year` : "",
  ].filter(Boolean);
  out.push(
    `${Math.abs(gap) < 15 ? `By Elo it's close to even: ${a.elo} against ${b.elo}` : `By Elo, ${gap > 0 ? la : lb} is ahead, ${Math.max(a.elo, b.elo)} to ${Math.min(a.elo, b.elo)}`}${moving.length ? ` (${moving.join(", ")})` : ""}.`,
  );

  // MMA math: a chain of wins from one to the other, if a short one exists.
  const [ia, ib] = [mmaIndex.get(a.id), mmaIndex.get(b.id)];
  if (ia !== undefined && ib !== undefined) {
    const chains = [shortestChain(wins, ia, ib), shortestChain(wins, ib, ia)].filter((c): c is NonNullable<typeof c> => !!c && c.length >= 2 && c.length <= 3);
    const name = (i: number) => lastName(d.mma.fighters[i]!.name);
    const say = (chain: NonNullable<(typeof chains)[number]>) =>
      `${name(chain[0]!.winner)} beat ${chain.map((f, k) => (k === 0 ? name(f.loser) : `who beat ${name(f.loser)}`)).join(", ")}`;
    if (chains.length === 2) out.push(`MMA math works both ways here: ${say(chains[0]!)}; but ${say(chains[1]!)}.`);
    else if (chains.length === 1) out.push(`By MMA math, ${say(chains[0]!)}.`);
  }

  // The model against the bookmakers.
  if (pA !== null && pMarket !== null) {
    const modelFav = pA >= 0.5 ? la : lb;
    const marketFav = pMarket >= 0.5 ? la : lb;
    const diff = Math.round(Math.abs(pA - pMarket) * 100);
    out.push(
      modelFav === marketFav
        ? `Our model and the bookmakers agree on ${modelFav}${diff >= 8 ? `, though the model is ${pA > pMarket === (modelFav === la) ? "more" : "less"} sure (${diff} points apart)` : ""}.`
        : `Our model goes against the bookmakers here: it picks ${modelFav}, the underdog in the betting.`,
    );
  }
  return out;
}

/** A fighter's age, height and reach from the predictor's inputs (their values at their last
 * fight), as people search for them: age now (as of the data), height and reach in feet and
 * inches as well as centimetres. Null where the data has no sensible value. */
function bodyFacts(d: SeoData, f: PredictorFighter) {
  const inputs = d.predictor.win_model.inputs;
  const value = (key: string) => {
    const v = f.x[inputs.indexOf(key)];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const age = value("age");
  // Whole centimetres first, so the feet and inches match the count-up's (Articles.tsx).
  const round = (v: number | null) => (v === null ? null : Math.round(v));
  const height = round(value("height"));
  const reach = round(value("reach"));
  const feetInches = (cm: number) => {
    const inches = Math.round(cm / 2.54);
    return `${Math.floor(inches / 12)}'${inches % 12}"`;
  };
  return {
    age: age !== null && age > 16 && age < 60 ? Math.floor(age + yearsBetween(f.last_fight, d.predictor.fights_until)) : null,
    height: height !== null && height > 140 && height < 220 ? `${feetInches(height)} (${height} cm)` : null,
    reach: reach !== null && reach > 140 && reach < 230 ? `${Math.round(reach / 2.54)}" (${reach} cm)` : null,
  };
}

/** Years from one date (YYYY-MM-DD) to another. */
const yearsBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / (365.25 * 86400e3);

export function buildPages(d: SeoData, siteUrl: string, only?: string): Map<string, SeoPageModel> {
  const wanted = (...paths: string[]) => !only || paths.includes(only);
  const pages = new Map<string, SeoPageModel>();
  const add = (p: SeoPageModel) => pages.set(p.meta.path, p);
  const byId = new Map(d.predictor.fighters.map((f) => [f.id, f]));
  const styleById = new Map(d.styles.fighters.map((f) => [f.id, f]));
  // Fighters off the style map: their page still gets the radar and the fighters most like
  // them, but no Fighter Lab links or "fighters like X" page (they aren't on the map).
  const offMapById = new Map(d.offMap.map((f) => [f.id, f]));
  const cards = d.predictor.upcoming ?? [];
  const mmaIndex = new Map(d.mma.fighters.map((f, i) => [f.id, i]));
  const countryOfId = countryLookup(d.mma);
  // Every UFC fighter has a page: those of the last few years from the predictor's data, the
  // rest (all retired from the UFC) from their fights alone (legendPage).
  const legends = d.mma.fighters.filter((f) => !byId.has(f.id) && f.id !== OWNER_ID);
  const paged = new Set([...byId.keys(), ...legends.map((f) => f.id)]);
  const namesakes = new Map<string, number>();
  for (const f of [...d.predictor.fighters, ...legends]) namesakes.set(f.name, (namesakes.get(f.name) ?? 0) + 1);
  const photoOf = (id: string) => byId.get(id)?.image?.url ?? styleById.get(id)?.image?.url ?? d.mma.fighters[mmaIndex.get(id) ?? -1]?.image?.url ?? null;

  /** Every UFC fight of the fighter at MMA Math index ``me``, latest first. */
  const historyOf = (me: number | undefined): RecentRow[] =>
    me === undefined
      ? []
      : d.mma.fights
          .filter(([w, l]) => w === me || l === me)
          .reverse()
          .map(([w, l, date, method, round, title, odds, division]) => {
            const other = d.mma.fighters[w === me ? l : w]!;
            return {
              result: w === me ? "W" : "L",
              opponent: { path: paged.has(other.id) ? fighterPath(other.id) : null, name: other.name, image: photoOf(other.id) },
              method,
              date,
              round,
              title,
              division,
              underdog: odds !== null && odds > 0 ? odds : null,
            };
          });
  /** The five map fighters most like them: men with men and women with women, as on the
   * "fighters like X" page. */
  const similarOf = (style: { id: string; emb: number[]; weight_class: string } | undefined, women: boolean): FighterPage["similar"] =>
    (style ? neighboursOf(d.styles, style, "all", 60).filter((n) => (styleById.get(n.id)?.weight_class.startsWith("Women") ?? false) === women).slice(0, 5) : []).flatMap((n) => {
      const other = styleById.get(n.id);
      return other ? [{ path: paged.has(n.id) ? fighterPath(n.id) : null, name: other.name, similarity: n.similarity, image: other.image?.url ?? null }] : [];
    });

  // For "Explore": MMA Math's chains of wins, the Elo order and each division's champion.
  const wins = winsByFighter(d.mma.fights.map(toFight));
  const byElo = [...d.predictor.fighters].sort((x, y) => y.elo - x.elo);
  const eloPlace = new Map(byElo.map((f, i) => [f.id, i + 1]));
  const championOf = new Map(d.predictor.fighters.filter((f) => f.champion).map((f) => [f.weight_class, f]));
  const contenderOf = new Map(d.predictor.fighters.filter((f) => f.rank === 1).map((f) => [f.weight_class, f]));

  // The next scheduled fight of each fighter.
  const nextFight = new Map<string, { card: UpcomingCard; fight: UpcomingFight; opponent: string; me: "a" | "b" }>();
  for (const card of cards) {
    for (const fight of card.fights) {
      if (fight.a && !nextFight.has(fight.a)) nextFight.set(fight.a, { card, fight, opponent: fight.b_name, me: "a" });
      if (fight.b && !nextFight.has(fight.b)) nextFight.set(fight.b, { card, fight, opponent: fight.a_name, me: "b" });
    }
  }

  for (const f of d.predictor.fighters) {
    if (!wanted(fighterPath(f.id), similarPath(f.id))) continue;
    const path = fighterPath(f.id);
    const onMap = styleById.get(f.id);
    const style = onMap ?? offMapById.get(f.id);
    const cluster = style ? d.styles.clusters.find((c) => c.id === style.cluster) : undefined;
    const standouts = style
      ? d.styles.features
          .map((feature) => ({ label: feature.label, p: style.percentiles[feature.key] ?? 0 }))
          .filter((t) => t.p >= 0.8)
          .sort((x, y) => y.p - x.p)
          .slice(0, 4)
      : [];
    const traits = standouts.map((t) => t.label);
    const history = historyOf(mmaIndex.get(f.id));
    const recent = history.slice(0, 5);
    const elo: EloPoint[] = eloPointsOf(d.mma, f.id); // a replay of every fight, done once and cached
    const upcoming = nextFight.get(f.id);
    let next: FighterPage["next"] = null;
    if (upcoming) {
      const { pA } = predict(d, byId, upcoming.fight);
      next = {
        fight: fightPath(upcoming.fight),
        opponent: upcoming.opponent,
        card: cardName(upcoming.card),
        date: upcoming.card.date,
        chance: pA === null ? null : pct(upcoming.me === "a" ? pA : 1 - pA),
      };
    }
    const record = recordText(f.record);
    const rank = rankText(f);
    const last = lastName(f.name);
    const explore: FighterPage["explore"] = [];
    if (onMap && cluster) {
      explore.push({ href: `fighter-lab?fighter=${f.id}`, title: "Fighter Lab", text: `${last} on the 3D style map, with the 3 fighters closest in style` });
      const other = d.styles.clusters.find((c) => c.id !== cluster.id && c.name !== "Low-volume all-rounders") ?? d.styles.clusters.find((c) => c.id !== cluster.id);
      if (other)
        explore.push({
          href: `fighter-lab?math=${encodeURIComponent(`${f.id},-s:${cluster.id},+s:${other.id}`)}`,
          title: "Fighter math",
          text: `${last} − ${cluster.name} + ${other.name} = ?`,
        });
      explore.push({ href: `${similarPath(f.id)}/`, title: `Fighters like ${last}`, text: "The 10 most similar fighters, in any division and in theirs" });
    }
    // MMA Math: a chain of wins from them to their champion (or, for a champion, to the #1).
    const target = f.champion ? contenderOf.get(f.weight_class) : championOf.get(f.weight_class);
    const from = mmaIndex.get(f.id);
    const to = target ? mmaIndex.get(target.id) : undefined;
    const chain = from !== undefined && to !== undefined ? shortestChain(wins, from, to) : null;
    if (target && chain)
      explore.push({
        href: `mma-math?winner=${f.id}&loser=${target.id}`,
        title: "MMA Math",
        text: `How ${last} "beats" ${lastName(target.name)} in ${chain.length} ${chain.length === 1 ? "step" : "steps"}`,
      });
    const opponent = nextFight.get(f.id);
    const rival = opponent ? (opponent.me === "a" ? opponent.fight.b : opponent.fight.a) : (target?.id ?? null);
    const rivalF = rival ? byId.get(rival) : undefined;
    explore.push({
      href: rivalF ? `predictor?a=${f.id}&b=${rivalF.id}` : `predictor?a=${f.id}`,
      title: "Predictor",
      text: rivalF ? `${last} vs ${lastName(rivalF.name)}: who wins, and how` : `${last} against anyone: who wins, and how`,
    });
    explore.push({ href: "ladder", title: "Elo", text: `#${eloPlace.get(f.id)} of ${byElo.length} by Elo (${f.elo}), all divisions` });
    const body = bodyFacts(d, f);
    const country = countryOfId(f.id);
    const bodyText = [body.age !== null ? `${body.age} years old` : "", body.height ? `${body.height} tall` : "", body.reach ? `with a ${body.reach} reach` : ""]
      .filter(Boolean)
      .join(", ");
    const intro = [
      `${f.name} is a ${f.weight_class} UFC fighter with a professional record of ${record}${rank ? `, currently ${f.champion ? "the" : "ranked"} ${rank}` : ""}.`,
      bodyText ? `${lastName(f.name)} is ${bodyText}.` : "",
      `Elo rating ${f.elo}, replayed from every UFC fight since 1994.`,
      cluster ? `By fighting style, ${lastName(f.name)} is one of the ${cluster.name.toLowerCase()}.` : "",
      next ? `Next up: ${next.opponent} at ${shortCard(next.card)} on ${longDate(next.date)}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    // Retired (3+ years since their last fight), unranked and not booked: who still searches for
    // them? With fewer than 4 UFC fights their page is mostly empty too.
    const retired = yearsBetween(f.last_fight, d.predictor.fights_until) > 3 && !rank && !upcoming;
    // Namesakes (there are a few in UFC history) get their division, so titles stay unique.
    const label = namesakes.get(f.name)! > 1 ? `${f.name} (${f.weight_class})` : f.name;
    // The facts people search for with a fighter's name: record, age, height, reach, next fight.
    const title = `${label}: UFC record, age, height, reach and next fight | ${SITE}`;
    const description = `${f.name}: ${record} record, ${rank ?? f.weight_class}${body.age !== null ? `, age ${body.age}` : ""}${body.height ? `, ${body.height}` : ""}${body.reach ? `, reach ${body.reach}` : ""}, Elo ${f.elo}.${next ? ` Next fight: ${next.opponent}, ${shortCard(next.card)}.` : ""} Recent results, fighting style and similar fighters.`;
    add({
      kind: "fighter",
      id: f.id,
      name: f.name,
      intro,
      image: f.image ? { url: f.image.url, creditUrl: f.image.credit_url } : null,
      facts: [
        { label: "Record", value: record },
        { label: "Division", value: f.weight_class },
        ...(body.age !== null ? [{ label: "Age", value: String(body.age) }] : []),
        ...(body.height ? [{ label: "Height", value: body.height }] : []),
        ...(body.reach ? [{ label: "Reach", value: body.reach }] : []),
        { label: "Elo rating", value: String(f.elo) },
        { label: "Peak Elo", value: String(f.elo_peak) },
        { label: "Last fight", value: new Date(`${f.last_fight}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) },
      ],
      stats: { record, elo: f.elo, rank, division: f.weight_class },
      recent,
      style: style && cluster
        ? {
            name: cluster.name,
            color: STYLE_COLORS[cluster.name] ?? "#999",
            description: styleBlurb(cluster),
            traits,
            groups: statGroups(d, style),
            fewFights: onMap ? null : style.n_fights,
          }
        : null,
      history,
      elo,
      forecast: f.elo_forecast ?? null,
      similar: similarOf(style, f.weight_class.startsWith("Women")),
      similarPath: onMap && cluster ? similarPath(f.id) : null,
      explore,
      next,
      country,
      video: d.mma.fighters[mmaIndex.get(f.id) ?? -1]?.video ?? null,
      meta: {
        path,
        title,
        description,
        lastmod: f.last_fight,
        noindex: retired && history.length < 4,
        jsonLd: [
          {
            "@context": "https://schema.org",
            "@type": "Person",
            name: f.name,
            url: `${siteUrl}${path}/`,
            description: intro,
            jobTitle: "Mixed martial artist",
            ...(country ? { nationality: { "@type": "Country", name: country.name } } : {}),
            ...(f.image ? { image: f.image.url } : {}),
            // Their official UFC.com profile (where their photo comes from): the same person.
            ...(f.image?.credit_url.includes("ufc.com/athlete") ? { sameAs: [f.image.credit_url] } : {}),
          },
          breadcrumbs(siteUrl, [
            { name: "Fighters", path: "fighters" },
            { name: f.name, path },
          ]),
        ],
      },
    });

    // "Fighters like X": who fights most like them, in any division and in their own.
    if (onMap && cluster) {
      const row = (n: { id: string; similarity: number }): SimilarRow[] => {
        const other = styleById.get(n.id);
        if (!other) return [];
        const otherCluster = d.styles.clusters.find((c) => c.id === other.cluster);
        const shared = d.styles.features
          .map((feature) => ({ label: feature.label, p: Math.min(onMap.percentiles[feature.key] ?? 0, other.percentiles[feature.key] ?? 0) }))
          .filter((t) => t.p >= 0.75)
          .sort((x, y) => y.p - x.p)
          .slice(0, 2)
          .map((t) => t.label.toLowerCase());
        return [
          {
            path: byId.has(n.id) ? fighterPath(n.id) : null,
            name: other.name,
            similarity: n.similarity,
            image: other.image?.url ?? null,
            division: other.weight_class,
            record: recordText(other.record),
            style: otherCluster ? { name: otherCluster.name, color: STYLE_COLORS[otherCluster.name] ?? "#999" } : null,
            shared,
            stats: statGroups(d, other).flatMap((g) => g.rows),
          },
        ];
      };
      // Any division, but men with men and women with women.
      const women = (id: string) => styleById.get(id)?.weight_class.startsWith("Women") ?? false;
      const matches = neighboursOf(d.styles, onMap, "all", 60)
        .filter((n) => women(n.id) === women(f.id))
        .slice(0, SIMILAR)
        .flatMap(row);
      const inDivision = neighboursOf(d.styles, onMap, "division", SIMILAR_IN_DIVISION).flatMap(row);
      const top = matches[0];
      const sPath = similarPath(f.id);
      const sIntro = [
        `The ${matches.length} UFC fighters whose fighting style is closest to ${f.name}'s, measured on 14 fight statistics (striking, grappling and defence) by a machine-learned style fingerprint.`,
        top ? `The closest is ${top.name} (style match ${top.similarity}).` : "",
        `A score of 100 would be an identical onMap.`,
      ]
        .filter(Boolean)
        .join(" ");
      add({
        kind: "similar",
        id: f.id,
        name: f.name,
        intro: sIntro,
        fighterPath: path,
        style: { name: cluster.name, color: STYLE_COLORS[cluster.name] ?? "#999", description: styleBlurb(cluster), traits, groups: statGroups(d, onMap) },
        matches,
        division: { name: f.weight_class, rows: inDivision },
        meta: {
          path: sPath,
          lastmod: f.last_fight,
          // "Fighters like X" is searched for current fighters, not retired ones.
          noindex: retired,
          title: `Fighters like ${label}: the most similar UFC fighters by style | ${SITE}`,
          description: `Who fights like ${f.name}? The ${matches.length} most similar UFC fighters by fighting style${top ? `, led by ${top.name}` : ""}, and the closest in the ${f.weight_class} division.`,
          jsonLd: [
            {
              "@context": "https://schema.org",
              "@type": "ItemList",
              name: `Fighters like ${f.name}`,
              url: `${siteUrl}${sPath}/`,
              itemListElement: matches.map((m, i) => ({ "@type": "ListItem", position: i + 1, name: m.name, ...(m.path ? { url: `${siteUrl}${m.path}/` } : {}) })),
            },
            breadcrumbs(siteUrl, [
              { name: "Fighters", path: "fighters" },
              { name: f.name, path },
              { name: "Similar fighters", path: sPath },
            ]),
          ],
        },
      });
    }
  }


  // Everyone else: fighters whose last UFC fight was more than PAGE_YEARS ago (export.py), so
  // without predictor data. Their page is their UFC career: record, every fight, Elo, title
  // fights, style (when UFCStats has their numbers) and the fighters on the map most like them.
  for (const f of legends) {
    const path = fighterPath(f.id);
    if (!wanted(path)) continue;
    add(legendPage(f));
  }

  function legendPage(f: MmaFighter): FighterPage {
    const path = fighterPath(f.id);
    const history = historyOf(mmaIndex.get(f.id));
    const first = history.at(-1)?.date ?? "";
    const lastDate = history[0]?.date ?? "";
    // Their division: the latest fight's, unless that was at a catch weight.
    const division = history.find((h) => h.division !== "Catch Weight")?.division ?? history[0]?.division ?? "";
    const style = offMapById.get(f.id);
    const cluster = style ? d.styles.clusters.find((c) => c.id === style.cluster) : undefined;
    const traits = style
      ? d.styles.features
          .map((feature) => ({ label: feature.label, p: style.percentiles[feature.key] ?? 0 }))
          .filter((t) => t.p >= 0.8)
          .sort((x, y) => y.p - x.p)
          .slice(0, 4)
          .map((t) => t.label)
      : [];
    const elo = eloPointsOf(d.mma, f.id);
    const finalElo = elo.at(-1)?.rating ?? ELO_START;
    const peakElo = Math.max(ELO_START, ...elo.map((e) => e.rating));
    const record = recordText(f.record);
    const ufcWins = history.filter((h) => h.result === "W").length;
    const ufc = `${ufcWins}-${history.length - ufcWins}`;
    const titleFights = history.filter((h) => h.title);
    const titleWins = titleFights.filter((h) => h.result === "W").length;
    const last = lastName(f.name);
    const year = (date: string) => date.slice(0, 4);
    const span = year(first) === year(lastDate) ? year(first) : `${year(first)} to ${year(lastDate)}`;
    const feetInches = (cm: number) => {
      const inches = Math.round(cm / 2.54);
      return `${Math.floor(inches / 12)}'${inches % 12}"`;
    };
    const height = f.height ? `${feetInches(f.height)} (${f.height} cm)` : null;
    const reach = f.reach ? `${Math.round(f.reach / 2.54)}" (${f.reach} cm)` : null;
    const born = f.born ? longDate(f.born) : null;
    // A chain of wins from them to today's champion of their old division, if there is one.
    const explore: FighterPage["explore"] = [];
    const champion = championOf.get(division);
    const from = mmaIndex.get(f.id);
    const to = champion ? mmaIndex.get(champion.id) : undefined;
    const chain = from !== undefined && to !== undefined ? shortestChain(wins, from, to) : null;
    if (champion && chain)
      explore.push({
        href: `mma-math?winner=${f.id}&loser=${champion.id}`,
        title: "MMA Math",
        text: `How ${last} "beats" today's ${division} champion ${lastName(champion.name)} in ${chain.length} ${chain.length === 1 ? "step" : "steps"}`,
      });
    const titleText =
      titleWins > 0
        ? `${last} won ${titleWins} UFC title ${titleWins === 1 ? "fight" : "fights"}${titleFights.length > titleWins ? ` of ${titleFights.length}` : ""}.`
        : titleFights.length > 0
          ? `${last} fought for a UFC title ${titleFights.length === 1 ? "once" : `${titleFights.length} times`}.`
          : "";
    const bodyText = [height ? `${height} tall` : "", reach ? `with a ${reach} reach` : ""].filter(Boolean).join(", ");
    const country = countryOfId(f.id);
    const intro = [
      `${f.name} is a former UFC ${division} fighter with a professional record of ${record}, ${ufc} in ${history.length} UFC ${history.length === 1 ? "fight" : "fights"} (${span}).`,
      titleText,
      bodyText || born ? `${last}${born ? ` was born on ${born}` : ""}${born && bodyText ? " and is " : bodyText ? " is " : ""}${bodyText}.` : "",
      `Peak Elo rating ${peakElo}, replayed from every UFC fight since 1994.`,
      cluster ? `By fighting style, ${last} was one of the ${cluster.name.toLowerCase()}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const label = namesakes.get(f.name)! > 1 ? `${f.name} (${division})` : f.name;
    const title = `${label}: UFC record, fights, height and reach | ${SITE}`;
    const description = `${f.name}: ${record} record, ${ufc} in the UFC (${span}), ${division}${titleWins > 0 ? `, ${titleWins}× UFC title fight winner` : ""}${height ? `, ${height}` : ""}${reach ? `, reach ${reach}` : ""}, peak Elo ${peakElo}. Every UFC fight, fighting style and similar fighters.`;
    const short = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    return {
      kind: "fighter",
      id: f.id,
      name: f.name,
      intro,
      image: f.image ? { url: f.image.url, creditUrl: f.image.credit_url } : null,
      facts: [
        { label: "Record", value: record },
        { label: "UFC record", value: ufc },
        ...(titleFights.length ? [{ label: "UFC title fights", value: `${titleWins}-${titleFights.length - titleWins}` }] : []),
        { label: "Division", value: division },
        ...(born ? [{ label: "Born", value: short(f.born!) }] : []),
        ...(height ? [{ label: "Height", value: height }] : []),
        ...(reach ? [{ label: "Reach", value: reach }] : []),
        { label: "Final Elo", value: String(finalElo) },
        { label: "Peak Elo", value: String(peakElo) },
        ...(first ? [{ label: "First UFC fight", value: short(first) }] : []),
        ...(lastDate ? [{ label: "Last UFC fight", value: short(lastDate) }] : []),
      ],
      stats: { record, elo: finalElo, rank: null, division },
      recent: history.slice(0, 5),
      style:
        style && cluster
          ? { name: cluster.name, color: STYLE_COLORS[cluster.name] ?? "#999", description: styleBlurb(cluster), traits, groups: statGroups(d, style), fewFights: style.n_fights }
          : null,
      history,
      elo,
      forecast: null,
      similar: similarOf(style, division.startsWith("Women")),
      similarPath: null,
      explore,
      next: null,
      country,
      video: f.video ?? null,
      meta: {
        path,
        title,
        description,
        lastmod: lastDate || undefined,
        // A few fights long ago: little to show, and few search for them.
        noindex: history.length < 4,
        jsonLd: [
          {
            "@context": "https://schema.org",
            "@type": "Person",
            name: f.name,
            url: `${siteUrl}${path}/`,
            description: intro,
            jobTitle: "Mixed martial artist",
            ...(f.born ? { birthDate: f.born } : {}),
            ...(country ? { nationality: { "@type": "Country", name: country.name } } : {}),
            ...(f.image ? { image: f.image.url } : {}),
            // Their official UFC.com profile (where their photo comes from): the same person.
            ...(f.image?.credit_url.includes("ufc.com/athlete") ? { sameAs: [f.image.credit_url] } : {}),
          },
          breadcrumbs(siteUrl, [
            { name: "Fighters", path: "fighters" },
            { name: f.name, path },
          ]),
        ],
      },
    };
  }
  for (const card of cards) {
    if (!wanted(cardPath(card), ...card.fights.map(fightPath))) continue;
    const name = cardName(card);
    const short = shortCard(name);
    const path = cardPath(card);
    const fights = card.fights.map((f) => summarise(d, byId, f, { photo: photoOf, country: countryOfId }));
    const headline = fights.find((f) => f.main) ?? fights[0];
    const intro = [
      `Predictions for every announced fight at ${name}, on ${longDate(card.date)}${card.city ? ` in ${card.city}` : ""}.`,
      headline?.pick ? `In the main event our ${headline.pick.source === "model" ? "model" : "bookmakers' line"} favours ${headline.pick.name} at ${headline.pick.pct}%.` : "",
      NOT_ADVICE,
    ]
      .filter(Boolean)
      .join(" ");
    add({
      kind: "card",
      name,
      date: card.date,
      city: card.city ?? null,
      intro,
      fights,
      pickemEvent: pickemEvent(card),
      meta: {
        path,
        title: `${short} predictions and picks: ${name.includes(":") ? `${name.split(": ")[1]}, ` : ""}full card | ${SITE}`,
        description: `${short} predictions for all ${fights.length} announced fights on ${longDate(card.date)}: who our model picks, the win chance and the likeliest method.`,
        jsonLd: [
          {
            "@context": "https://schema.org",
            "@type": "SportsEvent",
            name,
            startDate: card.date,
            sport: "Mixed martial arts",
            eventStatus: "https://schema.org/EventScheduled",
            url: `${siteUrl}${path}/`,
            description: intro,
            ...(card.city ? { location: { "@type": "Place", name: card.city, address: card.city } } : {}),
          },
          breadcrumbs(siteUrl, [
            { name: "UFC cards", path: "cards" },
            { name: short, path },
          ]),
        ],
      },
    });

    for (const f of card.fights) {
      if (!wanted(fightPath(f))) continue;
      const fPath = fightPath(f);
      const { a, b, pA } = predict(d, byId, f);
      const titleText = `${f.a_name} vs ${f.b_name}`;
      const allOutcomes = a && b ? outcomes(d.predictor, a, b) : [];
      const market = f.p_market !== null ? { aPct: pct(f.p_market), bPct: 100 - pct(f.p_market) } : null;
      const history = a && b ? headToHead(d.mma, a.id, b.id) : [];
      const favourite = pA === null ? null : { name: pA >= 0.5 ? f.a_name : f.b_name, pct: pct(Math.max(pA, 1 - pA)) };
      const topOutcome = allOutcomes[0];
      const fIntro = [
        `${titleText} is ${f.main ? "the main event of" : "scheduled for"} ${name} on ${longDate(card.date)}${card.city ? ` in ${card.city}` : ""}.`,
        favourite
          ? `Our model picks ${favourite.name} with a ${favourite.pct}% chance of winning${topOutcome ? `; the likeliest ending is ${lastName(topOutcome.winner.name)} by ${methodWord(topOutcome.method)}` : ""}.`
          : "One of these fighters is new to the UFC, so our model has no prediction here.",
        market ? `The bookmakers give ${f.a_name} ${market.aPct}% and ${f.b_name} ${market.bPct}%.` : "",
        NOT_ADVICE,
      ]
        .filter(Boolean)
        .join(" ");
      const tape: FightPage["tape"] = [];
      if (a || b) {
        tape.push({ label: "Record", a: a ? recordText(a.record) : "–", b: b ? recordText(b.record) : "–" });
        tape.push({ label: "Elo rating", a: a ? String(a.elo) : "–", b: b ? String(b.elo) : "–" });
        tape.push({ label: "Rank", a: (a && rankText(a)) ?? "–", b: (b && rankText(b)) ?? "–" });
        tape.push({ label: "Division", a: a?.weight_class ?? "–", b: b?.weight_class ?? "–" });
      }
      add({
        kind: "fight",
        title: titleText,
        intro: fIntro,
        card: { path, name },
        date: card.date,
        a: { path: a ? fighterPath(a.id) : null, name: f.a_name },
        b: { path: b ? fighterPath(b.id) : null, name: f.b_name },
        model:
          pA === null
            ? null
            : {
                aPct: pct(pA),
                bPct: 100 - pct(pA),
                outcomes: allOutcomes.slice(0, 3).map((o) => ({ text: `${lastName(o.winner.name)} by ${methodWord(o.method)}`, pct: pct(o.p) })),
              },
        market,
        tape,
        history: history.map((h) => ({ winner: h.winnerId === a?.id ? f.a_name : f.b_name, method: h.method, date: h.date })),
        predictorHref: a && b ? `predictor?a=${a.id}&b=${b.id}` : null,
        pickemEvent: pickemEvent(card),
        bout: summarise(d, byId, f, { photo: photoOf, country: countryOfId }),
        breakdown: a && b ? breakdown(d, wins, a, b, pA, f.p_market) : [],
        meta: {
          path: fPath,
          title: `${titleText} prediction: who wins at ${short}? | ${SITE}`,
          description: favourite
            ? `${titleText} prediction: our model picks ${favourite.name} at ${favourite.pct}%. Win chance, likeliest method, odds and fighter records for ${short}.`
            : `${titleText} at ${short}: the bookmakers' odds, fighter records and how to play along.`,
          jsonLd: [
            {
              "@context": "https://schema.org",
              "@type": "SportsEvent",
              name: `${titleText} at ${shortCard(name)}`,
              startDate: card.date,
              sport: "Mixed martial arts",
              eventStatus: "https://schema.org/EventScheduled",
              url: `${siteUrl}${fPath}/`,
              description: fIntro,
              // Each fighter, linked to their page here; and the card the fight is on.
              competitor: [
                { "@type": "Person", name: f.a_name, ...(a ? { url: `${siteUrl}${fighterPath(a.id)}/` } : {}) },
                { "@type": "Person", name: f.b_name, ...(b ? { url: `${siteUrl}${fighterPath(b.id)}/` } : {}) },
              ],
              superEvent: { "@type": "SportsEvent", name, startDate: card.date, url: `${siteUrl}${path}/` },
              ...(card.city ? { location: { "@type": "Place", name: card.city, address: card.city } } : {}),
            },
            breadcrumbs(siteUrl, [
              { name: "UFC cards", path: "cards" },
              { name: short, path },
              { name: titleText, path: fPath },
            ]),
          ],
        },
      });
    }
  }

  if (wanted(fighterPath(OWNER_ID))) add(ownerPage(siteUrl));
  if (wanted("fighters")) add(fightersIndex(d.predictor, siteUrl, d.mma));
  if (wanted("cards")) add({
    kind: "index",
    heading: "Upcoming UFC cards",
    intro: `Predictions for every announced fight on the next UFC cards. ${NOT_ADVICE}`,
    groups: cards.map((card) => ({
      heading: `${cardName(card)} · ${longDate(card.date)}`,
      // The main event, face to face with the model's pick, under the card's name.
      ...(card.fights[0] ? { bout: summarise(d, byId, card.fights[0], { photo: photoOf, country: countryOfId }) } : {}),
      // The card and its next fights after the main event, which is shown face to face above
      // (the card's own page has them all).
      links: [{ path: cardPath(card), name: `${shortCard(cardName(card))}: all ${card.fights.length} fights` }, ...card.fights.slice(1, 4).map((f) => ({ path: fightPath(f), name: `${f.a_name} vs ${f.b_name}` }))],
    })),
    meta: {
      path: "cards",
      title: `UFC predictions: upcoming cards and picks | ${SITE}`,
      description: `Machine learning predictions for the next UFC cards: who wins each fight, the win chance and the likeliest method.`,
      jsonLd: [breadcrumbs(siteUrl, [{ name: "UFC cards", path: "cards" }])],
    },
  });
  return pages;
}

/** The list of every fighter, by division, and the former fighters with 4+ UFC fights (their
 * pages are the ones in search results). Needs only the predictor's data to show (and search)
 * the divisions before the rest has loaded; the former fighters come with ``mma``. */
export function fightersIndex(predictor: PredictorData, siteUrl: string, mma?: MmaMathData): IndexPage {
  const divisions = new Map<string, PredictorFighter[]>();
  for (const f of predictor.fighters) divisions.set(f.weight_class, [...(divisions.get(f.weight_class) ?? []), f]);
  const current = new Set(predictor.fighters.map((f) => f.id));
  const histories = mma ? eloHistories(mma) : null;
  const former = mma
    ? mma.fighters
        .map((f, i) => ({ f, steps: histories!.get(i) ?? [] }))
        .filter(({ f, steps }) => !current.has(f.id) && f.id !== OWNER_ID && steps.length >= 4)
        .map(({ f, steps }) => ({ f, peak: Math.max(...steps.map((s) => s.rating)), last: steps.at(-1)!.date.slice(0, 4) }))
        .sort((x, y) => y.peak - x.peak)
    : [];
  const items = predictor.fighters.length + former.length;
  return {
    kind: "index",
    heading: "UFC fighters",
    intro: former.length
      ? `Records, Elo ratings, fighting styles and next fights for ${predictor.fighters.length} UFC fighters, by division, and ${former.length} former UFC fighters.`
      : `Records, Elo ratings, fighting styles and next fights for ${predictor.fighters.length} UFC fighters, by division.`,
    counts: { items, groups: divisions.size }, // "divisions": the former fighters aren't one
    groups: [...divisions.entries()]
      .sort(([, x], [, y]) => y.length - x.length)
      .map(([heading, fighters]) => ({
        heading,
        links: [...fighters].sort((x, y) => y.elo - x.elo).map((f) => ({ path: fighterPath(f.id), name: f.name, note: recordText(f.record), image: f.image?.url ?? null })),
      }))
      // After the divisions: everyone who's left the UFC, best peak Elo first.
      .concat(
        former.length
          ? [{ heading: "Former UFC fighters", links: former.map(({ f, last }) => ({ path: fighterPath(f.id), name: f.name, note: `${recordText(f.record)} · until ${last}`, image: f.image?.url ?? null })) }]
          : [],
      )
      // Last, and findable by the search like a fighter: the person who made the site.
      .concat([{ heading: "Behind the site", links: [{ path: fighterPath(OWNER_ID), name: OWNER_NAME, note: "Project owner", image: `${siteUrl}anar-taekwondo.jpg` }] }]),
    meta: {
      path: "fighters",
      title: `All UFC fighters: records, ratings and styles | ${SITE}`,
      description: `Every UFC fighter by division: record, Elo rating, fighting style, recent results and next fight.`,
      jsonLd: [breadcrumbs(siteUrl, [{ name: "Fighters", path: "fighters" }])],
    },
  };
}
