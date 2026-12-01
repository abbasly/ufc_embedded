// Short wording for the Fighter Lab, keyed by the names in the exported data. It is set here
// so the site doesn't wait for the next data refresh; export.py uses the same words.
import type { StyleMapData } from "../../data/types";

const STYLE_SHORT: Record<string, string> = {
  Kickboxers: "Kick a lot, rarely wrestle.",
  "Low-volume all-rounders": "Low output, a bit of everything.",
  "Clinch fighters": "Clinch and body work.",
  "Dominant wrestlers": "Take you down and keep you there.",
  "Volume boxers": "Lots of punches to the head.",
};

const AXIS_SHORT: Record<string, { low: string; high: string }> = {
  Grappling: { low: "Stays standing", high: "Wrestles" },
  Striking: { low: "Low output", high: "High volume" },
  Defence: { low: "Hittable", high: "Hard to hit" },
};

export const styleBlurb = (c: StyleMapData["clusters"][number]) => STYLE_SHORT[c.name] ?? c.description;

export const axisEnds = (a: StyleMapData["axes"][number]) => AXIS_SHORT[a.label] ?? { low: a.low, high: a.high };
