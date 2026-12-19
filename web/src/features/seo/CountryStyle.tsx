// A country's average fighter, for the world map's country panel: the mean of each style stat over
// its fighters on the style map, placed among all the map's fighters like anyone's radar (so 50 is
// a typical UFC fighter), drawn with the one of them whose style is closest to that average (the
// country's most typical fighter) over it; and the style group most of them are in.

import { Link } from "react-router-dom";

import { embDistance, embed, percentileAmong } from "../../data/styleMap";
import type { Fighter, StyleMapData } from "../../data/types";
import { STYLE_COLORS } from "../style-map/model";
import { fighterPath, styleStatGroups } from "./content";
import { StyleRadar } from "./StyleRadar";

const MIN_FIGHTERS = 3; // fewer: no average

/** The mean of each stat, and of the standardised vector, over ``fighters``. */
function mean(styles: StyleMapData, fighters: Fighter[]) {
  const stats = Object.fromEntries(styles.math.keys.map((k) => [k, fighters.reduce((t, f) => t + (f.stats[k] ?? 0), 0) / fighters.length]));
  const vec = styles.math.keys.map((_, i) => fighters.reduce((t, f) => t + f.vec[i]!, 0) / fighters.length);
  return { stats, vec };
}

export function CountryStyle({ styles, ids, name }: { styles: StyleMapData; ids: Set<string>; name: string }) {
  const members = styles.fighters.filter((f) => ids.has(f.id));
  if (members.length < MIN_FIGHTERS) {
    return (
      <p className="fmap-style-note">
        {members.length ? `Only ${members.length} of them on the style map: too few for an average fighter.` : "None of them on the style map yet: no average fighter."}
      </p>
    );
  }
  const sorted = Object.fromEntries(styles.math.keys.map((k) => [k, styles.fighters.map((f) => f.stats[k]!).sort((a, b) => a - b)]));
  const placed = (stats: Record<string, number>) => ({ stats, percentiles: Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, percentileAmong(sorted[k]!, v)])) });

  const country = mean(styles, members);
  const centre = embed(styles.math, country.vec);
  const typical = members.reduce((a, b) => (embDistance(b.emb, centre) < embDistance(a.emb, centre) ? b : a));
  const groups = new Map<number, number>();
  members.forEach((f) => groups.set(f.cluster, (groups.get(f.cluster) ?? 0) + 1));
  const [topCluster, topCount] = [...groups.entries()].sort((a, b) => b[1] - a[1])[0]!;
  const cluster = styles.clusters.find((c) => c.id === topCluster);
  const color = (cluster && STYLE_COLORS[cluster.name]) ?? "#ff8787";

  return (
    <div className="fmap-style">
      <h4>The average fighter from {name}</h4>
      <StyleRadar
        groups={styleStatGroups(styles, placed(country.stats))}
        color={color}
        name={name}
        compare={{ name: typical.name, stats: styleStatGroups(styles, typical).flatMap((g) => g.rows) }}
      />
      <p className="fmap-style-note">
        From {members.length} fighters on the style map.
        {cluster && (
          <>
            {" "}
            Most are <b style={{ color }}>{cluster.name.toLowerCase()}</b> ({Math.round((100 * topCount) / members.length)}%).
          </>
        )}{" "}
        Closest to the average: <Link to={`/${fighterPath(typical.id)}/`}>{typical.name}</Link>.
      </p>
    </div>
  );
}
