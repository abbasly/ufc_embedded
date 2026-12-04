// The predictor's third chapter: the two fighters side by side beyond the prediction. Their
// styles on one radar, where the learned style embedding puts them (and how alike it finds
// them), and their Elo over the years on one timeline.

import { Anchor, Grid, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { type CSSProperties, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useStyleMap } from "../../data/client";
import { embDistance } from "../../data/styleMap";
import type { Fighter, MmaMathData, PredictorFighter, StyleMapData } from "../../data/types";
import { styleStatGroups } from "../seo/content";
import { type EloPoint, eloPointsOf } from "../seo/eloHistory";
import { StyleRadar } from "../seo/StyleRadar";
import { STYLE_COLORS } from "../style-map/model";
import "../seo/seo.css";
import "./Compare.css";

// The two corners, as in the rest of the predictor.
const RED = "var(--mantine-color-red-6)";
const BLUE = "var(--mantine-color-blue-5)";
const last = (name: string) => name.split(" ").at(-1) ?? name;
const women = (f: { weight_class: string }) => f.weight_class.startsWith("Women");
const one = (cluster: string) => cluster.toLowerCase().replace(/s$/, ""); // "Dominant wrestlers" -> "dominant wrestler"

/** Every same-gender pair's distance in the learned embedding, sorted (worked out once). */
const pairCache = new WeakMap<StyleMapData, Float64Array>();
function pairDistances(styles: StyleMapData): Float64Array {
  const known = pairCache.get(styles);
  if (known) return known;
  const f = styles.fighters;
  const out: number[] = [];
  for (let i = 0; i < f.length; i++)
    for (let j = i + 1; j < f.length; j++) if (women(f[i]!) === women(f[j]!)) out.push(embDistance(f[i]!.emb, f[j]!.emb));
  const sorted = Float64Array.from(out).sort();
  pairCache.set(styles, sorted);
  return sorted;
}

/** The share of pairs further apart than ``d`` (binary search in the sorted distances). */
function closerThan(sorted: Float64Array, d: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! <= d) lo = mid + 1;
    else hi = mid;
  }
  return 1 - lo / sorted.length;
}

interface Props {
  a: PredictorFighter;
  b: PredictorFighter;
  mma?: MmaMathData;
}

export function Compare({ a, b, mma }: Props) {
  const styles = useStyleMap().data;
  const sa = styles?.fighters.find((f) => f.id === a.id);
  const sb = styles?.fighters.find((f) => f.id === b.id);
  return (
    <Grid align="stretch">
      <Grid.Col span={{ base: 12, md: 6, lg: 4 }} className="from-left">
        <Paper withBorder p="lg" h="100%">
          <Title order={4} ta="center" mb={4}>
            Styles
          </Title>
          <Text size="xs" c="dimmed" ta="center" mb="xs">
            Each stat as a percentile among all fighters; the dashed ring is the average.
          </Text>
          {styles && sa && sb ? (
            <div className="compare-radar">
              <StyleRadar
                groups={styleStatGroups(styles, sa)}
                color={RED}
                name={a.name}
                compare={{ name: b.name, stats: styleStatGroups(styles, sb).flatMap((g) => g.rows) }}
                compareColor={BLUE}
              />
            </div>
          ) : (
            <Missing styles={styles} have={[sa, sb]} names={[a.name, b.name]} />
          )}
        </Paper>
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 6, lg: 4 }} className="from-right">
        <Paper withBorder p="lg" h="100%">
          <Title order={4} ta="center" mb={4}>
            In the learned embedding
          </Title>
          {styles && sa && sb ? (
            <Embedding styles={styles} a={sa} b={sb} />
          ) : (
            <Missing styles={styles} have={[sa, sb]} names={[a.name, b.name]} />
          )}
        </Paper>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 4 }}>
        <Paper withBorder p="lg" h="100%">
          <Title order={4} ta="center" mb={4}>
            Elo over time
          </Title>
          {mma ? (
            <EloTogether a={a} b={b} mma={mma} />
          ) : (
            <Text size="sm" c="dimmed" ta="center">
              Loading the fight history…
            </Text>
          )}
        </Paper>
      </Grid.Col>
    </Grid>
  );
}

/** Why a style panel is empty: still loading, or a fighter with too few UFC fights to map. */
function Missing({ styles, have, names }: { styles?: StyleMapData; have: (Fighter | undefined)[]; names: string[] }) {
  if (!styles) return <Text size="sm" c="dimmed" ta="center">Loading the style map…</Text>;
  const off = names.filter((_, i) => !have[i]);
  return (
    <Text size="sm" c="dimmed" ta="center" mt="md">
      {off.join(" and ")} {off.length > 1 ? "aren't" : "isn't"} on the style map yet: it needs 3 UFC fights in the
      last 3 years.
    </Text>
  );
}

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th, 21st ... */
function ordinal(n: number): string {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

// --- The learned embedding ---------------------------------------------------------------------

const MAP_W = 320;
const MAP_H = 230;
const PAD = 14;

/** Every mapped fighter where Fighter Lab's similarity layout puts them (a t-SNE of the learned
 * embedding), the two marked and joined, with the embedding's own similarity score. */
function Embedding({ styles, a, b }: { styles: StyleMapData; a: Fighter; b: Fighter }) {
  // How alike the learned metric finds them, ranked among all same-gender pairs. (Fighter Lab's
  // 0-100 score is 0 for any pair at a typical distance or further, so about half of all pairs:
  // fine for lists of close fighters, empty for comparing any two.)
  const alike = Math.round(100 * closerThan(pairDistances(styles), embDistance(a.emb, b.emb)));
  const place = useMemo(() => {
    const pts = styles.fighters.map((f) => f.coords_2d.similarity ?? [0, 0]);
    const xs = pts.map((p) => p[0]!);
    const ys = pts.map((p) => p[1]!);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const s = Math.min((MAP_W - 2 * PAD) / (x1 - x0), (MAP_H - 2 * PAD) / (y1 - y0));
    const ox = (MAP_W - s * (x1 - x0)) / 2;
    const oy = (MAP_H - s * (y1 - y0)) / 2;
    return (f: Fighter): [number, number] => {
      const p = f.coords_2d.similarity ?? [0, 0];
      return [ox + s * (p[0]! - x0), MAP_H - (oy + s * (p[1]! - y0))];
    };
  }, [styles]);
  const clusterOf = (f: Fighter) => styles.clusters.find((c) => c.id === f.cluster)?.name ?? "";
  // Each fighter's three closest in style (same gender), by the learned metric.
  const closest = (f: Fighter) =>
    styles.fighters
      .filter((o) => o.id !== f.id && o.id !== a.id && o.id !== b.id && women(o) === women(f))
      .map((o) => ({ o, d: embDistance(f.emb, o.emb) }))
      .sort((x, y) => x.d - y.d)
      .slice(0, 3)
      .map((x) => x.o);
  const [pa, pb] = [place(a), place(b)];

  return (
    <Stack gap={6}>
      <Group justify="center" gap={8} align="baseline">
        <Text className="compare-score" fw={900}>
          {ordinal(alike)}
        </Text>
        <Text size="sm" c="dimmed">
          percentile of style similarity
        </Text>
      </Group>
      <Text size="sm" ta="center" mt={-4}>
        {alike >= 50 ? `More alike than ${alike}% of fighter pairs` : `More different than ${100 - alike}% of fighter pairs`}
      </Text>
      <svg className="compare-map" viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label={`${a.name} and ${b.name} on the style map: style similarity at the ${ordinal(alike)} percentile of fighter pairs`}>
        {styles.fighters.map((f) => {
          const [x, y] = place(f);
          return <circle key={f.id} cx={x} cy={y} r={1.7} fill={STYLE_COLORS[clusterOf(f)] ?? "#888"} opacity={0.32} />;
        })}
        <line className="compare-map-link" x1={pa[0]} y1={pa[1]} x2={pb[0]} y2={pb[1]} />
        {[
          { f: a, at: pa, color: RED },
          { f: b, at: pb, color: BLUE },
        ].map(({ f, at: [x, y], color }) => (
          <g key={f.id} className="compare-map-pin" style={{ "--pin": color } as CSSProperties}>
            <circle cx={x} cy={y} r={5.5} />
            <text x={x} y={y - 9} textAnchor="middle">
              {last(f.name)}
            </text>
          </g>
        ))}
      </svg>
      <Text size="xs" c="dimmed" ta="center">
        Their distance in the learned style metric, ranked among all pairs of the same gender. Dots: every
        mapped fighter, coloured by style.
      </Text>
      <Stack gap={4} mt={4}>
        {[
          { fighter: a, color: RED },
          { fighter: b, color: BLUE },
        ].map(({ fighter, color }) => {
          return (
            <Text key={fighter.id} size="sm" className="compare-near">
              <span className="compare-swatch" style={{ background: color }} />
              <b>{last(fighter.name)}</b>{" "}
              <span style={{ color: STYLE_COLORS[clusterOf(fighter)] }}>{one(clusterOf(fighter))}</span>
              <Text span c="dimmed" inherit>
                {" "}
                · closest:{" "}
              </Text>
              {closest(fighter).map((o, i) => (
                <span key={o.id}>
                  {i > 0 && ", "}
                  <Anchor component={Link} to={`/fighter-lab?fighter=${o.id}`} inherit c="inherit" underline="hover">
                    {last(o.name)}
                  </Anchor>
                </span>
              ))}
            </Text>
          );
        })}
      </Stack>
    </Stack>
  );
}

// --- Elo over time -----------------------------------------------------------------------------

const ELO_W = 340;
const ELO_H = 210;
const M = { l: 34, r: 10, t: 12, b: 22 };
const time = (d: string) => new Date(`${d}T00:00:00Z`).getTime();

/** Both fighters' Elo after each UFC fight, on one timeline; their fights against each other
 * ringed. Hover (or tap) reads both ratings at that date. */
function EloTogether({ a, b, mma }: { a: PredictorFighter; b: PredictorFighter; mma: MmaMathData }) {
  const series = useMemo(
    () =>
      [
        { f: a, color: RED, pts: eloPointsOf(mma, a.id) },
        { f: b, color: BLUE, pts: eloPointsOf(mma, b.id) },
      ].filter((s) => s.pts.length > 0),
    [a, b, mma],
  );
  const [at, setAt] = useState<number | null>(null); // the hovered time
  if (!series.length) return <Text size="sm" c="dimmed" ta="center">No UFC fights on record yet.</Text>;

  const all = series.flatMap((s) => s.pts);
  const t0 = Math.min(...all.map((p) => time(p.date)));
  const t1 = Date.now();
  const lo = Math.floor((Math.min(1500, ...all.map((p) => p.rating)) - 30) / 50) * 50;
  const hi = Math.ceil((Math.max(...all.map((p) => p.rating)) + 30) / 50) * 50;
  const x = (t: number) => M.l + ((t - t0) / (t1 - t0 || 1)) * (ELO_W - M.l - M.r);
  const y = (r: number) => ELO_H - M.b - ((r - lo) / (hi - lo)) * (ELO_H - M.t - M.b);
  // Steps from 1500: a rating holds from one fight to the next, and to today after the last.
  const stepPath = (pts: EloPoint[]) => {
    let d = "";
    pts.forEach((p, i) => {
      const px = x(time(p.date));
      d += i === 0 ? `M ${px} ${y(1500)} V ${y(p.rating)}` : ` H ${px} V ${y(p.rating)}`;
    });
    return `${d} H ${x(t1)}`;
  };
  const ratingAt = (pts: EloPoint[], t: number) => {
    let r: number | null = null;
    for (const p of pts) if (time(p.date) <= t) r = p.rating;
    return r;
  };
  const years: number[] = [];
  const y0 = new Date(t0).getUTCFullYear() + 1;
  const y1 = new Date(t1).getUTCFullYear();
  const every = Math.max(1, Math.ceil((y1 - y0 + 1) / 5));
  for (let yr = y0; yr <= y1; yr += every) years.push(yr);
  const ticks = [lo, Math.round((lo + hi) / 2 / 50) * 50, hi];
  const names = new Set(series.map((s) => s.f.name));

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * ELO_W;
    const t = t0 + ((px - M.l) / (ELO_W - M.l - M.r)) * (t1 - t0);
    setAt(Math.min(t1, Math.max(t0, t)));
  };

  return (
    <Stack gap={6}>
      <Group justify="center" gap="md" wrap="nowrap">
        {series.map((s) => (
          <Text key={s.f.id} size="sm" className="compare-near">
            <span className="compare-swatch" style={{ background: s.color }} />
            <b>{last(s.f.name)}</b>{" "}
            <Text span c="dimmed" inherit>
              {s.pts.at(-1)!.rating} (peak {Math.max(...s.pts.map((p) => p.rating))})
            </Text>
          </Text>
        ))}
      </Group>
      <svg className="compare-elo" viewBox={`0 0 ${ELO_W} ${ELO_H}`} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setAt(null)} role="img" aria-label={`Elo over time: ${series.map((s) => `${s.f.name} ${s.pts.at(-1)!.rating}`).join(", ")}`}>
        {ticks.map((r) => (
          <g key={r}>
            <line className="compare-grid" x1={M.l} x2={ELO_W - M.r} y1={y(r)} y2={y(r)} />
            <text className="compare-axis" x={M.l - 5} y={y(r)} textAnchor="end" dominantBaseline="middle">
              {r}
            </text>
          </g>
        ))}
        <line className="compare-start" x1={M.l} x2={ELO_W - M.r} y1={y(1500)} y2={y(1500)} />
        {years.map((yr) => (
          <text key={yr} className="compare-axis" x={x(Date.UTC(yr, 0, 1))} y={ELO_H - 6} textAnchor="middle">
            {yr}
          </text>
        ))}
        {series.map((s) => (
          <path key={s.f.id} className="compare-line" d={stepPath(s.pts)} style={{ stroke: s.color }} />
        ))}
        {/* Their fights against each other: ringed on both lines. */}
        {series.flatMap((s) =>
          s.pts
            .filter((p) => names.has(p.opponent) && p.opponent !== s.f.name)
            .map((p) => <circle key={`${s.f.id}-${p.date}`} className="compare-meet" cx={x(time(p.date))} cy={y(p.rating)} r={4.5} style={{ stroke: s.color }} />),
        )}
        {at !== null && <line className="compare-guide" x1={x(at)} x2={x(at)} y1={M.t} y2={ELO_H - M.b} />}
      </svg>
      <Text size="xs" c="dimmed" ta="center" className="compare-readout" aria-live="polite">
        {at === null
          ? "Everyone starts at 1500 (the dotted line). Ringed: their fights against each other."
          : `${new Date(at).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })}: ` +
            series.map((s) => `${last(s.f.name)} ${ratingAt(s.pts, at) ?? "not in the UFC yet"}`).join(" · ")}
      </Text>
    </Stack>
  );
}
