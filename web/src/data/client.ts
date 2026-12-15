// The only module that knows where data comes from. Today that's static JSON
// produced by the Python pipeline; swapping to an HTTP API only changes this file.

import { type QueryClient, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { accountsEnabled } from "../backend";

import {
  FIGHTER_STYLES_SCHEMA_VERSION,
  type FighterStylesWire,
  MMA_MATH_SCHEMA_VERSION,
  type OffMapFighter,
  type MmaMathData,
  PREDICTOR_SCHEMA_VERSION,
  type PredictorData,
  STYLE_MAP_SCHEMA_VERSION,
  type StyleMapData,
  type StyleMapWire,
} from "./types";
import { hydrateOffMap, hydrateStyleMap } from "./styleMap";

// The data files: the site's own, beside its pages. A build can point elsewhere with VITE_DATA_URL,
// for a copy of the site served from somewhere else that should still read the live data.
const REMOTE_DATA = import.meta.env.VITE_DATA_URL as string | undefined;
const DATA_URL = REMOTE_DATA ?? `${import.meta.env.BASE_URL}data`;

declare global {
  interface Window {
    /** Data downloads a page started in its <head>, before the app's code arrived. */
    __prefetch?: Record<string, Promise<Response>>;
  }
}

async function fetchJson<T extends { schema_version: number }>(file: string, version: number): Promise<T> {
  // Revalidate every time so a fresh deploy never pairs new code with stale cached data. A page
  // may have started the download already, in its <head> (scripts/route-previews.mjs): use that.
  // (Not with remote data: those head downloads fetch the files beside the page.)
  const started = REMOTE_DATA ? undefined : window.__prefetch?.[file];
  if (started) delete window.__prefetch![file];
  const res = await (started ?? fetch(`${DATA_URL}/${file}`, { cache: "no-cache" }));
  if (!res.ok) throw new Error(`Failed to load ${file}: ${res.status}`);
  const data = (await res.json()) as T;
  if (data.schema_version > version && reloadOnce(file)) {
    // Newer data than this code: the browser cached an old copy of the app. Reload to get the new one.
    return new Promise<T>(() => {});
  }
  if (data.schema_version !== version) {
    throw new Error(`${file} is schema v${data.schema_version}, UI expects v${version}. Re-run the export.`);
  }
  return data;
}

/** Reload the page once per session (per file), so a stale cached app can't loop forever. */
function reloadOnce(file: string): boolean {
  const key = `reloaded-for-${file}`;
  try {
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "1");
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

const styleMapQuery = {
  queryKey: ["style-map"],
  queryFn: async (): Promise<StyleMapData> => hydrateStyleMap(await fetchJson<StyleMapWire>("style_map.json", STYLE_MAP_SCHEMA_VERSION)),
  staleTime: Infinity,
};
const mmaMathQuery = {
  queryKey: ["mma-math"],
  queryFn: () => fetchJson<MmaMathData>("mma_math.json", MMA_MATH_SCHEMA_VERSION),
  staleTime: Infinity,
};
const predictorQuery = {
  queryKey: ["predictor"],
  queryFn: () => fetchJson<PredictorData>("predictor.json", PREDICTOR_SCHEMA_VERSION),
  staleTime: Infinity,
};

// The fighters off the style map, for fighter pages. Missing (null) rather than an error: the
// pages work without it (no radar), and data from before it existed doesn't have it.
const fighterStylesQuery = {
  queryKey: ["fighter-styles"],
  queryFn: () => fetchJson<FighterStylesWire>("fighter_styles.json", FIGHTER_STYLES_SCHEMA_VERSION).catch(() => null),
  staleTime: Infinity,
};

export const useStyleMap = () => useQuery(styleMapQuery);
export const useMmaMath = (enabled = true) => useQuery({ ...mmaMathQuery, enabled });
export const usePredictor = (enabled = true) => useQuery({ ...predictorQuery, enabled });

/** The fighters off the style map, worked out against it: undefined while loading, null when
 * their file isn't there. */
export function useOffMap(enabled = true): OffMapFighter[] | null | undefined {
  const styles = useQuery({ ...styleMapQuery, enabled });
  const wire = useQuery({ ...fighterStylesQuery, enabled });
  return useMemo(() => {
    if (wire.data === null) return null;
    if (!styles.data || !wire.data) return undefined;
    // Worked out once per data set, however many components ask (each trading card does).
    const known = offMapCache.get(wire.data);
    if (known) return known;
    const made = hydrateOffMap(styles.data, wire.data);
    offMapCache.set(wire.data, made);
    return made;
  }, [styles.data, wire.data]);
}
const offMapCache = new WeakMap<FighterStylesWire, OffMapFighter[]>();

/**
 * Start downloading the data the first page needs as soon as the app starts, alongside that
 * page's code, instead of after the code has loaded. ``path`` is relative to the site root.
 * The home page is Fighter Lab, unless the link is a Pick'em invite (App's Home); Pick'em shows
 * the predictor's photos and odds.
 */
export function prefetchFor(client: QueryClient, path: string, search: string) {
  const params = new URLSearchParams(search);
  const pickemLink = accountsEnabled && (params.has("event") || params.has("join") || params.has("league"));
  const query =
    path.startsWith("/fighter-lab") || path.startsWith("/style-map") || params.has("fighter") || (path === "/" && !pickemLink)
      ? styleMapQuery
      : path.startsWith("/predictor") || path.startsWith("/ladder") || path === "/" || (accountsEnabled && path.startsWith("/pickem"))
        ? predictorQuery
        : path.startsWith("/mma-math")
          ? mmaMathQuery
          : null;
  // The page's own useQuery picks the request up (or its result); errors show there too.
  if (query) void client.prefetchQuery(query as Parameters<QueryClient["prefetchQuery"]>[0]);
}
