// Where visitors come from, on a world map: one hue, darker to brighter with more visits, on a log
// scale (one country tends to dwarf the rest), smooth so no two numbers share a shade. Countries too small to see get a dot.
// Hovering (or tapping) a country gives its numbers; the table under it has them all.

import { Table, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import countries from "i18n-iso-countries";
import { useMemo, useState } from "react";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-50m.json";

const STEPS = ["#4a2326", "#76292b", "#a33032", "#d23a3a", "#ff6b6b"]; // 1 visit → the most (smoothly between)
const NONE = "rgba(255, 255, 255, 0.07)";
const TINY = 14; // px²: smaller than this, a country also gets a dot

type Country = Feature<Geometry, { name: string }>;
const shapes = (feature(world as unknown as Topology, (world as unknown as Topology).objects.countries as GeometryCollection<{ name: string }>) as FeatureCollection<Geometry, { name: string }>).features.filter(
  (f) => f.id !== "010", // Antarctica: nobody visits from there, and it takes a third of the height
) as Country[];

const n = (x: number) => x.toLocaleString("en-US");

/** The colour for a share t (0 to 1) of the scale: piecewise through STEPS. */
function shade(t: number): string {
  const at = Math.min(Math.max(t, 0), 1) * (STEPS.length - 1);
  const i = Math.min(Math.floor(at), STEPS.length - 2);
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const [a, b] = [rgb(STEPS[i]!), rgb(STEPS[i + 1]!)];
  return `rgb(${a.map((v, k) => Math.round(v + (b[k]! - v) * (at - i))).join(",")})`;
}

interface Props {
  visits: { country: string; visits: number }[]; // ISO alpha-2 codes, as Cloudflare gives them
  name: (code: string) => string;
}

export function WorldMap({ visits, name }: Props) {
  const { ref, width } = useElementSize();
  const W = width || 720;
  // As tall as the map is at this width (no empty bands above and below).
  const projection = useMemo(() => geoNaturalEarth1().fitWidth(W, { type: "FeatureCollection", features: shapes }), [W]);
  const H = useMemo(() => Math.ceil(geoPath(projection).bounds({ type: "FeatureCollection", features: shapes })[1][1]), [projection]);
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);

  const total = visits.reduce((s, c) => s + c.visits, 0);
  const max = Math.max(...visits.map((c) => c.visits), 1);
  // 1 visit is the darkest, the top country the brightest, on a log scale.
  const colour = (v: number) => shade(max > 1 ? Math.log(v) / Math.log(max) : 1);
  // Map shapes use numeric codes; Cloudflare gives letters.
  const byNumeric = useMemo(() => new Map(visits.map((c) => [countries.alpha2ToNumeric(c.country) ?? "", c])), [visits]);
  const byCode = useMemo(() => new Map(visits.map((c) => [c.country, c])), [visits]);

  const { paths, dots } = useMemo(() => {
    const path = geoPath(projection);
    const paths = shapes.map((f) => ({ id: String(f.id), d: path(f) ?? "", name: f.properties.name }));
    const dots = shapes
      .filter((f) => byNumeric.has(String(f.id)) && path.area(f) < TINY)
      .map((f) => ({ id: String(f.id), at: path.centroid(f) }));
    return { paths, dots };
  }, [projection, byNumeric]);

  const point = (e: React.PointerEvent, code: string | undefined) => {
    if (!code) return setHover(null);
    const box = e.currentTarget.closest("svg")!.getBoundingClientRect();
    setHover({ code, x: e.clientX - box.left, y: e.clientY - box.top });
  };
  const codeOf = (id: string) => byNumeric.get(id)?.country;
  const shown = hover ? byCode.get(hover.code) : null;

  return (
    <div>
      <div className="world" ref={ref} onPointerLeave={() => setHover(null)}>
        <svg width={W} height={H} role="img" aria-label="Visits by country on a world map. The table below has every value.">
          {paths.map((p) => {
            const c = byNumeric.get(p.id);
            return (
              <path
                key={p.id}
                d={p.d}
                className="world-country"
                data-on={(hover && c && hover.code === c.country) || undefined}
                fill={c ? colour(c.visits) : NONE}
                onPointerMove={(e) => point(e, codeOf(p.id))}
                onPointerDown={(e) => point(e, codeOf(p.id))}
              />
            );
          })}
          {dots.map((d) => {
            const c = byNumeric.get(d.id)!;
            return (
              <circle
                key={d.id}
                cx={d.at[0]}
                cy={d.at[1]}
                r={4}
                className="world-dot"
                fill={colour(c.visits)}
                onPointerMove={(e) => point(e, c.country)}
                onPointerDown={(e) => point(e, c.country)}
              />
            );
          })}
        </svg>
        {hover && shown && (
          <div className="world-tip" style={{ left: hover.x, top: hover.y }} data-flip={hover.x > W * 0.7 || undefined}>
            <b>{name(shown.country)}</b>
            <span>
              {n(shown.visits)} visits · {Math.round((100 * shown.visits) / total)}%
            </span>
          </div>
        )}
      </div>
      <div className="world-legend" aria-hidden>
        <span>1</span>
        <i className="world-ramp" style={{ background: `linear-gradient(to right, ${STEPS.join(", ")})` }} />
        <span>{n(max)} visits</span>
        <span className="world-none">
          <i style={{ background: NONE }} />
          none
        </span>
      </div>
      <details className="visits-table">
        <summary>See as a table</summary>
        <Table.ScrollContainer minWidth={280} maxHeight={260}>
          <Table fz="sm" verticalSpacing={2} stickyHeader>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Country</Table.Th>
                <Table.Th ta="right">Visits</Table.Th>
                <Table.Th ta="right">Share</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visits.map((c) => (
                <Table.Tr key={c.country || "unknown"}>
                  <Table.Td>{name(c.country)}</Table.Td>
                  <Table.Td ta="right">{n(c.visits)}</Table.Td>
                  <Table.Td ta="right">
                    <Text span size="sm" c="dimmed">
                      {Math.round((100 * c.visits) / total)}%
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </details>
    </div>
  );
}
