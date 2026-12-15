// A fighter's style at a glance: every career stat as a spoke, their percentile as the distance
// from the middle, the dashed ring the average fighter (50th). The spokes come in three groups
// (striking, shot selection, grappling), marked by coloured arcs outside the rings. Plain SVG,
// so the static copy of the page has it too.

import { type CSSProperties, useId, useState } from "react";

import type { StatRow } from "./content";
import { isMouse } from "../../components/pointer";

/** Each stat group's colour: red striking, violet grappling, cyan for where the strikes go.
 * Kept apart for colour-blind readers too (OKLab distance 15+ under protan, deutan and tritan)
 * and readable on the dark page (contrast 5+). */
export const GROUP_COLORS: Record<string, string> = {
  Striking: "#ff6b6b",
  "Shot selection": "#3bc9db",
  Grappling: "#9775fa",
  // The owner's page (owner.ts): the same three colours for science's three groups.
  "Machine learning": "#ff6b6b",
  Engineering: "#3bc9db",
  Mathematics: "#9775fa",
};

// Rings, inside out: the chart (R), a thin arc per group (ARC_R), the group's name along it
// (NAME_R), then the spoke names (LABEL_R). Nothing shares a ring, so nothing touches.
const W = 440; // room either side for the spoke names
const H = 330;
const CX = W / 2;
const CY = H / 2;
const R = 100; // the 100th percentile
const ARC_R = R + 7;
const NAME_R = R + 17;
const LABEL_R = R + 38;

const point = (angle: number, r: number) => [CX + r * Math.sin(angle), CY - r * Math.cos(angle)] as const;

/** An arc around the middle from ``a0`` to ``a1`` (radians, clockwise from the top); drawn
 * backwards with ``reverse``, so text along an arc under the middle still reads left to right. */
function arc(a0: number, a1: number, r: number, reverse = false): string {
  const [x0, y0] = point(a0, r);
  const [x1, y1] = point(a1, r);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return reverse ? `M ${x1} ${y1} A ${r} ${r} 0 ${large} 0 ${x0} ${y0}` : `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}

/** ``compare``: another fighter's stats (same spoke order), drawn over this one's as an outline
 * (white, or ``compareColor``); the readout then gives both. ``note``: a line under it. */
export function StyleRadar({
  groups,
  color,
  name,
  compare,
  compareColor,
  note,
}: {
  groups: { name: string; rows: StatRow[] }[];
  color: string;
  name: string;
  compare?: { name: string; stats: StatRow[] } | null;
  compareColor?: string;
  note?: string | null;
}) {
  const [on, setOn] = useState<number | null>(null); // the spoke being looked at
  const uid = useId().replace(/:/g, ""); // the group names' paths, unique on the page
  const rows = groups.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.name })));
  const n = rows.length;
  const step = (2 * Math.PI) / n;
  const angle = (i: number) => i * step;
  const radius = (pct: number) => (Math.max(pct, 3) / 100) * R;
  const shape = rows.map((r, i) => point(angle(i), radius(r.pct)).join(",")).join(" ");
  const other = compare?.stats.length === rows.length ? compare : null;
  const otherShape = other ? other.stats.map((r, i) => point(angle(i), radius(r.pct)).join(",")).join(" ") : "";
  const first = name.split(" ").at(-1);
  const second = other?.name.split(" ").at(-1);
  let at = 0;
  const spans = groups.map((g) => {
    const from = at;
    at += g.rows.length;
    return { name: g.name, from, to: at - 1, score: Math.round(g.rows.reduce((t, r) => t + r.pct, 0) / g.rows.length) };
  });
  const shown = on === null ? null : rows[on]!;
  const look = (i: number) => ({
    onPointerEnter: (e: React.PointerEvent) => isMouse(e) && setOn(i),
    onClick: () => setOn(i), // a tap, on a phone
  });
  return (
    <div className="seo-radar-wrap" style={{ "--style": color, ...(compareColor && { "--compare": compareColor }) } as CSSProperties} onPointerLeave={(e) => isMouse(e) && setOn(null)}>
      <svg className="seo-radar" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}'s style: ${rows.map((r) => `${r.label} ${r.value}, ${r.pct}th percentile`).join("; ")}`}>
        {/* The rings: 25th, 50th (the average fighter, dashed), 75th, 100th percentile. */}
        {[25, 50, 75, 100].map((p) => (
          <polygon key={p} className={p === 50 ? "seo-radar-avg" : "seo-radar-ring"} points={rows.map((_, i) => point(angle(i), (p / 100) * R).join(",")).join(" ")} />
        ))}
        {rows.map((r, i) => {
          const [x, y] = point(angle(i), R);
          return <line key={r.label} className="seo-radar-spoke" data-on={on === i || undefined} x1={CX} y1={CY} x2={x} y2={y} />;
        })}
        {/* The groups: a thin arc over their spokes, their name curving along it. */}
        {spans.map((s) => {
          const a0 = angle(s.from) - step * 0.4;
          const a1 = angle(s.to) + step * 0.4;
          const below = Math.cos((a0 + a1) / 2) < 0; // under the middle: run the text the other way
          const id = `${uid}-${s.from}`;
          return (
            <g
              key={s.name}
              className="seo-radar-group"
              data-on={(shown && shown.group === s.name) || undefined}
              data-off={(shown && shown.group !== s.name) || undefined}
              style={{ "--group": GROUP_COLORS[s.name] } as CSSProperties}
            >
              <path className="seo-radar-arc" d={arc(a0, a1, ARC_R)} pathLength={1} />
              <path id={id} d={arc(a0, a1, NAME_R, below)} fill="none" stroke="none" />
              <text dominantBaseline="middle">
                <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
                  {s.name}
                </textPath>
              </text>
            </g>
          );
        })}
        <polygon className="seo-radar-shape" points={shape} style={{ transformOrigin: `${CX}px ${CY}px` }} />
        {/* The other fighter: a white outline over this one's shape (redrawn when it changes). */}
        {other && (
          <g key={other.name} className="seo-radar-compare">
            <polygon points={otherShape} style={{ transformOrigin: `${CX}px ${CY}px` }} />
            {other.stats.map((r, i) => {
              const [x, y] = point(angle(i), radius(r.pct));
              return <circle key={r.label} cx={x} cy={y} r={2.4} />;
            })}
          </g>
        )}
        {rows.map((r, i) => {
          const [x, y] = point(angle(i), radius(r.pct));
          const [lx, ly] = point(angle(i), LABEL_R);
          const [hx, hy] = point(angle(i), LABEL_R + 8);
          const side = Math.sin(angle(i));
          return (
            <g
              key={r.label}
              className="seo-radar-stat"
              data-on={on === i || undefined}
              data-standout={r.pct >= 80 || undefined}
              style={{ "--i": i, "--group": GROUP_COLORS[r.group] } as CSSProperties}
              {...look(i)}
            >
              {/* A wide invisible spoke, so the whole line answers the pointer. */}
              <line className="seo-radar-hit" x1={CX} y1={CY} x2={hx} y2={hy} />
              <circle className="seo-radar-dot" cx={x} cy={y} r={on === i ? 5 : 3.2} />
              <text className="seo-radar-label" x={lx} y={ly} textAnchor={Math.abs(side) < 0.2 ? "middle" : side > 0 ? "start" : "end"} dominantBaseline="middle">
                {r.short}
              </text>
            </g>
          );
        })}
      </svg>
      {/* The readout: the stat being looked at, or each group's score. */}
      <p className="seo-radar-readout" aria-live="polite" style={shown ? ({ "--group": GROUP_COLORS[shown.group] } as CSSProperties) : undefined}>
        {shown && other ? (
          <>
            <span>{shown.label}</span>
            <span className="seo-radar-who" style={{ "--who": color } as CSSProperties}>
              {first} <b>{shown.value}</b>
            </span>
            <span className="seo-radar-who" data-other>
              {second} <b>{other.stats[on!]!.value}</b>
            </span>
          </>
        ) : shown ? (
          <>
            <span>{shown.label}</span>
            <b>{shown.value}</b>
            <span className="seo-radar-pct">{ordinal(shown.pct)} percentile</span>
          </>
        ) : other ? (
          <>
            <span className="seo-radar-who" style={{ "--who": color } as CSSProperties}>
              {name}
            </span>
            <span className="seo-radar-who" data-other>
              {other.name}
            </span>
          </>
        ) : (
          spans.map((s) => (
            <span key={s.name} className="seo-radar-score" style={{ "--group": GROUP_COLORS[s.name] } as CSSProperties}>
              {s.name} <b>{s.score}</b>
            </span>
          ))
        )}
      </p>
      {note && <p className="seo-radar-note">{note}</p>}
      {/* Every number, for search engines and screen readers (the chart shows them on hover). */}
      <ul className="seo-visually-hidden">
        {rows.map((r) => (
          <li key={r.label}>
            {r.label}: {r.value} ({r.pct}th percentile)
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th, 21st ... */
function ordinal(n: number): string {
  const suffix = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${suffix[(v - 20) % 10] ?? suffix[v] ?? "th"}`;
}
