// A fighter's Elo over their UFC career: one point per fight (wins green, losses red), from 1500
// at their debut, the peak marked. The line draws itself in, the fights pop in along it; hover a
// fight for who, when and how many points. For active fighters it goes on into a forecast of the
// next three fights: its 50% and 80% bands (elo_forecast.py). The expected rating isn't drawn: a
// fight is a win or a loss, so the average of the two sits between them, where the rating rarely
// lands, and read as a prediction it looks gloomy.
// Plain SVG, so the static page has it too.

// Its styles (and the keyframes it shares with the fighter pages) live there; the Elo page's
// hover uses the chart too, without the rest of a fighter page.
import "./seo.css";

import { useMediaQuery } from "@mantine/hooks";
import { type CSSProperties, useState } from "react";

import type { EloPoint } from "./eloHistory";
import { isMouse } from "../../components/pointer";

const PAD = { left: 44, right: 16, top: 26, bottom: 26 };

const dateText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

/** ``width`` and ``height`` in the chart's own units: smaller ones (the Elo page's hover) keep the
 * text the same size, so it stays readable when the chart is drawn small. */
export function EloChart({
  points,
  name,
  forecast,
  width: W = 860,
  height: H = 230,
}: {
  points: EloPoint[];
  name: string;
  forecast?: number[][] | null;
  width?: number;
  height?: number;
}) {
  const [on, setOn] = useState<number | null>(null); // a fight, or a forecast step (-1, -2, -3)
  const touch = useMediaQuery("(hover: none)") ?? false; // phones: "tap", not "hover"
  const start = { rating: 1500 };
  const now = points.at(-1)?.rating ?? start.rating;
  // The forecast in ratings: expected, then the 10/25/75/90% quantiles, per next fight.
  const ahead = (forecast ?? []).map(([mean, q10, q25, q75, q90]) => ({
    mean: now + mean!,
    q10: now + q10!,
    q25: now + q25!,
    q75: now + q75!,
    q90: now + q90!,
  }));
  const all = [start.rating, ...points.map((p) => p.rating), ...ahead.flatMap((a) => [a.q10, a.q90])];
  const lo = Math.floor((Math.min(...all) - 25) / 50) * 50;
  const hi = Math.ceil((Math.max(...all) + 25) / 50) * 50;
  const n = points.length;
  const steps = n + ahead.length; // the forecast takes the next slots after the last fight
  const x = (i: number) => PAD.left + ((W - PAD.left - PAD.right) * i) / Math.max(1, steps); // 0 = the debut, before any fight
  const y = (v: number) => PAD.top + ((H - PAD.top - PAD.bottom) * (hi - v)) / (hi - lo);
  const line = [`M ${x(0)} ${y(start.rating)}`, ...points.map((p, i) => `L ${x(i + 1)} ${y(p.rating)}`)].join(" ");
  const peak = points.reduce((best, p, i) => (p.rating > (points[best]?.rating ?? -Infinity) ? i : best), 0);
  // A year label where a new year starts, with room between labels (at least 38 units).
  let lastYear = "";
  let lastX = -Infinity;
  const years = points.flatMap((p, i) => {
    const yr = p.date.slice(0, 4);
    if (yr === lastYear || x(i + 1) - lastX < 38) return [];
    lastYear = yr;
    lastX = x(i + 1);
    return [{ i: i + 1, yr }];
  });
  const shown = on === null || on < 0 ? null : points[on]!;
  const step = on !== null && on < 0 ? ahead[-on - 1]! : null;
  // The bands: from today's point out to each forecast step (polygons: upper edge, then lower back).
  const band = (lowKey: "q10" | "q25", highKey: "q75" | "q90") =>
    [`${x(n)},${y(now)}`, ...ahead.map((a, k) => `${x(n + k + 1)},${y(a[highKey])}`), ...[...ahead].reverse().map((a, k) => `${x(n + ahead.length - k)},${y(a[lowKey])}`)].join(" ");
  const grid = [];
  for (let v = lo; v <= hi; v += 100) grid.push(v);
  return (
    <div className="seo-elo" onPointerLeave={(e) => isMouse(e) && setOn(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}'s Elo after each UFC fight, from 1500 at the debut to ${points.at(-1)?.rating}`}>
        {grid.map((v) => (
          <g key={v} className="seo-elo-grid">
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
            <text x={PAD.left - 8} y={y(v)} textAnchor="end" dominantBaseline="middle">
              {v}
            </text>
          </g>
        ))}
        {lo <= 1500 && hi >= 1500 && <line className="seo-elo-start" x1={PAD.left} x2={W - PAD.right} y1={y(1500)} y2={y(1500)} />}
        {years.map((t) => (
          <text key={t.yr} className="seo-elo-year" x={x(t.i)} y={H - 6} textAnchor="middle">
            {t.yr}
          </text>
        ))}
        {ahead.length > 0 && (
          <g className="seo-elo-forecast">
            <polygon className="seo-elo-band80" points={band("q10", "q90")} />
            <polygon className="seo-elo-band50" points={band("q25", "q75")} />
            <text className="seo-elo-forecast-label" x={x(steps)} y={y(ahead.at(-1)!.q90) - 8} textAnchor="end">
              Forecast
            </text>
            {/* Each step answers the pointer anywhere across its band; the one looked at is marked
                by a line through the band. */}
            {ahead.map((a, k) => (
              <g key={k} onPointerEnter={(e) => isMouse(e) && setOn(-k - 1)} onClick={() => setOn(-k - 1)}>
                <rect className="seo-elo-hit" x={x(n + k + 1) - 14} width={28} y={y(a.q90) - 6} height={y(a.q10) - y(a.q90) + 12} />
                {on === -k - 1 && <line className="seo-elo-ahead-span" x1={x(n + k + 1)} x2={x(n + k + 1)} y1={y(a.q90)} y2={y(a.q10)} />}
              </g>
            ))}
          </g>
        )}
        <path className="seo-elo-line" d={line} pathLength={1} />
        {points[peak] && (
          <g className="seo-elo-peak" style={{ "--d": `${0.4 + (1.4 * (peak + 1)) / Math.max(1, n)}s` } as CSSProperties}>
            {/* Near an edge, the label runs inwards so it stays on the chart. */}
            <text
              x={x(peak + 1)}
              y={y(points[peak].rating) - 12}
              textAnchor={x(peak + 1) > W - 70 ? "end" : x(peak + 1) < PAD.left + 50 ? "start" : "middle"}
            >
              Peak {points[peak].rating}
            </text>
          </g>
        )}
        {points.map((p, i) => (
          <g key={`${p.date}-${i}`} className="seo-elo-fight" data-on={on === i || undefined} onPointerEnter={(e) => isMouse(e) && setOn(i)} onClick={() => setOn(i)}>
            <circle className="seo-elo-hit" cx={x(i + 1)} cy={y(p.rating)} r={12} />
            <circle
              className="seo-elo-dot"
              data-result={p.result}
              cx={x(i + 1)}
              cy={y(p.rating)}
              r={on === i ? 6 : 4}
              style={{ "--d": `${0.25 + (1.4 * (i + 1)) / Math.max(1, n)}s` } as CSSProperties}
            >
              <title>{`${p.result === "W" ? "Win" : "Loss"} vs ${p.opponent} · ${dateText(p.date)} · ${p.rating} (${p.change > 0 ? "+" : ""}${p.change})`}</title>
            </circle>
          </g>
        ))}
      </svg>
      <p className="seo-elo-readout" aria-live="polite">
        {step ? (
          <>
            {-on! === 1 ? "After the next fight" : `${-on!} fights from now`}: 50% chance between <b>{Math.round(step.q25)}</b> and <b>{Math.round(step.q75)}</b>, 80% chance
            between {Math.round(step.q10)} and {Math.round(step.q90)}
          </>
        ) : shown ? (
          <>
            <b data-result={shown.result}>{shown.result === "W" ? "Win" : "Loss"}</b> vs {shown.opponent} · {dateText(shown.date)} ·{" "}
            <b>{shown.rating}</b> <span data-up={shown.change > 0 || undefined}>({shown.change > 0 ? "+" : ""}
            {shown.change})</span>
          </>
        ) : (
          <span className="seo-elo-hint">Started at 1500 · {touch ? "tap" : "hover"} a fight{ahead.length > 0 && " or the forecast"}</span>
        )}
      </p>
    </div>
  );
}
