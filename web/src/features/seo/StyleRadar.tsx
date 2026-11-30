// A fighter's style at a glance: every career stat as a spoke, their percentile as the distance
// from the middle, the dashed ring the average fighter (50th). The spokes come in three groups
// (striking, shot selection, grappling), marked by arcs and icons outside the rings. Plain SVG,
// so the static copy of the page has it too.

import { type CSSProperties, type ReactNode, useId, useState } from "react";

import type { StatRow } from "./content";

const ICON_PATHS: Record<string, ReactNode> = {
  // a fist, knuckles forward
  Striking: (
    <>
      <path d="M7 10V7.5a1.5 1.5 0 0 1 3 0V10" />
      <path d="M10 9.5V6.5a1.5 1.5 0 0 1 3 0v3" />
      <path d="M13 9.5V7a1.5 1.5 0 0 1 3 0v3" />
      <path d="M16 10V8.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1.5A5.5 5.5 0 0 1 6 14.5V11a1.5 1.5 0 0 1 3 0v1.5" />
    </>
  ),
  // a target: where the shots go
  "Shot selection": (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  // two links locked together: a hold
  Grappling: (
    <>
      <rect x="2.5" y="8" width="11" height="8" rx="4" />
      <rect x="10.5" y="8" width="11" height="8" rx="4" />
    </>
  ),
};

/** The icon of a stat group, as an inline SVG at ``size`` px. */
export function GroupIcon({ group, size = 16 }: { group: string; size?: number }) {
  const paths = ICON_PATHS[group];
  if (!paths) return null;
  return (
    <svg className="seo-group-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths}
    </svg>
  );
}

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

export function StyleRadar({ groups, color, name }: { groups: { name: string; rows: StatRow[] }[]; color: string; name: string }) {
  const [on, setOn] = useState<number | null>(null); // the spoke being looked at
  const uid = useId().replace(/:/g, ""); // the group names' paths, unique on the page
  const rows = groups.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.name })));
  const n = rows.length;
  const step = (2 * Math.PI) / n;
  const angle = (i: number) => i * step;
  const radius = (pct: number) => (Math.max(pct, 3) / 100) * R;
  const shape = rows.map((r, i) => point(angle(i), radius(r.pct)).join(",")).join(" ");
  let at = 0;
  const spans = groups.map((g) => {
    const from = at;
    at += g.rows.length;
    return { name: g.name, from, to: at - 1, score: Math.round(g.rows.reduce((t, r) => t + r.pct, 0) / g.rows.length) };
  });
  const shown = on === null ? null : rows[on]!;
  const look = (i: number) => ({
    onPointerEnter: () => setOn(i),
    onClick: () => setOn(i), // a tap, on a phone
  });
  return (
    <div className="seo-radar-wrap" style={{ "--style": color } as CSSProperties} onPointerLeave={() => setOn(null)}>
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
            <g key={s.name} className="seo-radar-group" data-on={(shown && shown.group === s.name) || undefined}>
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
              style={{ "--i": i } as CSSProperties}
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
      <p className="seo-radar-readout" aria-live="polite">
        {shown ? (
          <>
            <GroupIcon group={shown.group} />
            <span>{shown.label}</span>
            <b>{shown.value}</b>
            <span className="seo-radar-pct">{ordinal(shown.pct)} percentile</span>
          </>
        ) : (
          spans.map((s) => (
            <span key={s.name} className="seo-radar-score">
              <GroupIcon group={s.name} />
              {s.name} <b>{s.score}</b>
            </span>
          ))
        )}
      </p>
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
