// The app builds just the page it shows (buildPages with ``only``): it must be the very same
// page the full build makes, and only that one.
import { existsSync, readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { hydrateOffMap, hydrateStyleMap } from "../../data/styleMap";
import { buildPages } from "./content";

const json = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, "utf8"));

it("builds one page the same as the full build does", () => {
  const styles = hydrateStyleMap(json("style_map.json"));
  const offMap = existsSync("public/data/fighter_styles.json") ? hydrateOffMap(styles, json("fighter_styles.json")) : [];
  const d = { predictor: json("predictor.json"), mma: json("mma_math.json"), styles, offMap };
  const all = buildPages(d, "https://x/");
  // A recent fighter, their "similar" page, a retired one (from the fights alone), the lists.
  for (const path of ["fighters/islam-makhachev", "fighters/islam-makhachev/similar", "fighters/khabib-nurmagomedov", "fighters", "cards"]) {
    const one = buildPages(d, "https://x/", path);
    expect(one.get(path)).toEqual(all.get(path));
    expect(one.size).toBeLessThanOrEqual(2); // the page (a fighter's comes with their "similar" page)
  }
});
