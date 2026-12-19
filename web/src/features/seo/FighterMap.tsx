// The fighters page's world map: where today's UFC fighters come from. Each country is shaded by
// how many active fighters fight for it (one hue, log scale: the US dwarfs the rest), the current
// champions stand on their countries as photos, and picking a country (on the map or in the list)
// flies to it and lists its fighters. Zoom: the buttons, ⌘/Ctrl + scroll (or a trackpad pinch),
// two fingers on a phone; drag to move; full screen from its corner. Its own chunk: the map data
// is ~750 KB.
// England, Scotland, Wales and Northern Ireland are one shape on the map: the United Kingdom.

import "./FighterMap.css";

import { useElementSize, useReducedMotion } from "@mantine/hooks";
import { geoArea, geoNaturalEarth1, geoPath } from "d3-geo";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from "geojson";
import isoCountries from "i18n-iso-countries";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-50m.json";

import { Flag } from "../../components/Flag";
import { type Country, countryLookup } from "../../data/countries";
import type { MmaMathData, PredictorData, PredictorFighter } from "../../data/types";
import { isActive } from "../ladder/ladder";
import { useStyleMap } from "../../data/client";
import { CountryStyle } from "./CountryStyle";
import { fighterPath } from "./content";

// The site's red, dark to light: few fighters to the most (a sequential scale on the dark page),
// ending in a soft coral rather than a deep blood red.
const STEPS = ["#2e2224", "#4d272b", "#772d32", "#a6383d", "#d65650", "#ff9d8f"];
const FORMER = 12; // former fighters listed per country
const NONE = "rgba(255, 255, 255, 0.06)";
const TINY = 18; // px²: smaller than this, a country with fighters also gets a dot
const LISTED = 8; // countries in the "most fighters" list
const MAX_ZOOM = 12;
const ZOOM_STEP = 1.8;

type Shape = Feature<Geometry, { name: string }>;
const topology = world as unknown as Topology;
const shapes = (feature(topology, topology.objects.countries as GeometryCollection<{ name: string }>) as FeatureCollection<Geometry, { name: string }>).features.filter(
  (f) => f.id !== "010", // Antarctica: no fighters, a third of the height
) as Shape[];

/** The map's country code for a shape: ISO alpha-2 ("BR"), Kosovo's "XK" (no ISO number). */
const codeOfShape = (s: Shape) => (s.properties.name === "Kosovo" ? "XK" : (isoCountries.numericToAlpha2(String(s.id)) ?? ""));
/** A fighter's flag code as a map country: the UK's nations are the UK's shape. */
const mapCode = (code: string) => (code.startsWith("GB-") ? "GB" : code);

/** A country's biggest piece (France without French Guiana, the US without Alaska): where its
 * photos and dot go, and what picking it zooms to. */
function mainland(s: Shape): Feature<Geometry> {
  if (s.geometry.type !== "MultiPolygon") return s;
  const pieces = (s.geometry as MultiPolygon).coordinates.map((coordinates): Feature<Polygon> => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates } }));
  return pieces.reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
}

function shade(t: number): string {
  const at = Math.min(Math.max(t, 0), 1) * (STEPS.length - 1);
  const i = Math.min(Math.floor(at), STEPS.length - 2);
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const [a, b] = [rgb(STEPS[i]!), rgb(STEPS[i + 1]!)];
  return `rgb(${a.map((v, k) => Math.round(v + (b[k]! - v) * (at - i))).join(",")})`;
}

interface Place {
  code: string; // map code
  name: string;
  fighters: (PredictorFighter & { country: Country })[]; // active: champions, ranked, the rest
  allTime: number; // every UFC fighter who fought for it
  former: { id: string; name: string; image: string | null; fights: number }[]; // most UFC fights first
}
interface View {
  k: number; // scale
  x: number; // then shifted by, in px
  y: number;
}

const icon = (d: string) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
const expandIcon = icon("M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5");
const shrinkIcon = icon("M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5");
const worldIcon = icon("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z");

const label = (f: PredictorFighter) => (f.champion ? `${f.weight_class} champion` : f.rank ? `#${f.rank} ${f.weight_class}` : f.weight_class);

export default function FighterMap({ predictor, mma }: { predictor: PredictorData; mma: MmaMathData }) {
  const { ref, width, height } = useElementSize();
  const W = width || 860;
  const small = W < 600;
  const reduce = useReducedMotion();
  // Full screen: the browser's own where it has one for any element (not iPhones), else the map
  // simply covers the page. Either way the map then fills the screen's height too.
  const section = useRef<HTMLElement>(null);
  const [full, setFull] = useState(false);
  const toggleFull = () => {
    const el = section.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (full) setFull(false);
    else if (el.requestFullscreen)
      el.requestFullscreen()
        .then(() => {
          // A phone turns sideways where the browser lets a page do that (Android): the map
          // and the country's radar and fighters side by side. Elsewhere the layout follows
          // the phone when it's turned (FighterMap.css).
          const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          if (matchMedia("(pointer: coarse)").matches) orientation.lock?.("landscape").catch(() => {});
        })
        .catch(() => setFull(true));
    else setFull(true);
  };
  useEffect(() => {
    const sync = () => {
      const on = document.fullscreenElement === section.current;
      setFull(on);
      if (!on) screen.orientation?.unlock?.();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && escape.current();
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      window.removeEventListener("keydown", esc);
    };
  }, []);
  const [params, setParams] = useSearchParams();
  const picked = params.get("country");
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);
  const styles = useStyleMap().data;

  // Who fights for where: active fighters by country, and everyone ever for the totals.
  const { places, champions } = useMemo(() => {
    const countryOfId = countryLookup(mma);
    const places = new Map<string, Place>();
    const placeOf = (code: string) => {
      const key = mapCode(code);
      if (!places.has(key)) {
        const name = key === "GB" ? "United Kingdom" : (mma.countries?.[key] ?? key);
        places.set(key, { code: key, name, fighters: [], allTime: 0, former: [] });
      }
      return places.get(key)!;
    };
    const active = predictor.fighters.filter((f) => isActive(f, predictor.fights_until)).sort((a, b) => b.elo - a.elo);
    const activeIds = new Set(active.map((f) => f.id));
    const fights = new Array<number>(mma.fighters.length).fill(0);
    for (const [w, l] of mma.fights) {
      fights[w]!++;
      fights[l]!++;
    }
    mma.fighters.forEach((f, i) => {
      if (!f.country) return;
      const p = placeOf(f.country);
      p.allTime++;
      if (!activeIds.has(f.id)) p.former.push({ id: f.id, name: f.name, image: f.image?.url ?? null, fights: fights[i]! });
    });
    for (const p of places.values()) p.former.sort((a, b) => b.fights - a.fights);
    for (const f of active) {
      const country = countryOfId(f.id);
      if (country) placeOf(country.code).fighters.push({ ...f, country });
    }
    // Each country's list: champions, then the ranked by rank, then everyone else by Elo.
    const order = (f: PredictorFighter) => (f.champion ? -1 : (f.rank ?? 99));
    for (const p of places.values()) p.fighters.sort((a, b) => order(a) - order(b) || b.elo - a.elo);
    const champions = predictor.fighters
      .filter((f) => f.champion)
      .flatMap((f) => {
        const country = countryOfId(f.id);
        return country ? [{ f, code: mapCode(country.code) }] : [];
      });
    return { places, champions };
  }, [predictor, mma]);

  // On the page: as wide as the column, as tall as that makes it. Full screen: the whole stage.
  const fullH = full && height > 100 ? height : 0;
  const projection = useMemo(() => {
    const world = { type: "FeatureCollection", features: shapes } as const;
    return fullH ? geoNaturalEarth1().fitExtent([[12, 12], [W - 12, fullH - 12]], world) : geoNaturalEarth1().fitWidth(W, world);
  }, [W, fullH]);
  const H = useMemo(() => fullH || Math.ceil(geoPath(projection).bounds({ type: "FeatureCollection", features: shapes })[1][1]), [projection, fullH]);
  const geo = useMemo(() => {
    const path = geoPath(projection);
    const all = shapes.map((s, i) => {
      const main = mainland(s);
      return { key: String(i), code: codeOfShape(s), d: path(s) ?? "", at: path.centroid(main), box: path.bounds(main), area: path.area(s), tiny: false };
    });
    // A few countries come in more than one shape (Australia and its islands): the biggest
    // places the photos, and gets a dot if even that is too small to see.
    const biggest = new Map<string, (typeof all)[number]>();
    for (const g of all) if (g.area > (biggest.get(g.code)?.area ?? -1)) biggest.set(g.code, g);
    for (const g of biggest.values()) g.tiny = g.area < TINY;
    return { all, biggest };
  }, [projection]);
  const atlasName = useMemo(() => new Map(shapes.map((s) => [codeOfShape(s), s.properties.name])), []);

  // ---- Zoom and pan ----
  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 });
  const clamp = (v: View): View => {
    const k = Math.min(MAX_ZOOM, Math.max(1, v.k));
    return { k, x: Math.min(0, Math.max(W - W * k, v.x)), y: Math.min(0, Math.max(H - H * k, v.y)) };
  };
  /** Zoom by ``by`` keeping the map point under (px, py) where it is. */
  const zoomAt = (v: View, by: number, px: number, py: number) => {
    const k = Math.min(MAX_ZOOM, Math.max(1, v.k * by));
    return clamp({ k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k });
  };
  const viewRef = useRef(view);
  viewRef.current = view;
  // A flight from one view to another: the middle of the screen moves along a straight line
  // while the scale changes evenly on a log scale (no lurch), easing in and out; a long trip
  // pulls out a little on the way, like a plane climbing, so you see where you're going.
  const frame = useRef(0);
  const stop = () => cancelAnimationFrame(frame.current);
  const animate = (target: View) => {
    stop();
    const to = clamp(target);
    const from = viewRef.current;
    if (reduce) return setView(to);
    const centre = (v: View) => [(W / 2 - v.x) / v.k, (H / 2 - v.y) / v.k] as const;
    const [ax, ay] = centre(from);
    const [bx, by] = centre(to);
    const trip = Math.hypot(bx - ax, by - ay) / W; // as a share of the world's width
    const climb = Math.min(0.6, trip * Math.max(from.k, to.k) * 0.5); // how far it pulls out
    const ms = Math.min(1300, 500 + 250 * Math.abs(Math.log(to.k / from.k)) + 900 * trip);
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      const k = Math.max(1, (from.k * (to.k / from.k) ** e) / (1 + climb * Math.sin(Math.PI * e)));
      const cx = ax + (bx - ax) * e;
      const cy = ay + (by - ay) * e;
      setView(t < 1 ? clamp({ k, x: W / 2 - cx * k, y: H / 2 - cy * k }) : to);
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };
  useEffect(() => stop, []);
  const fitView = (code: string): View | null => {
    const g = geo.biggest.get(code);
    if (!g) return null;
    const [[x0, y0], [x1, y1]] = g.box;
    const k = Math.min(MAX_ZOOM, Math.max(1, 0.55 / Math.max((x1 - x0) / W, (y1 - y0) / H)));
    return { k, x: W / 2 - k * ((x0 + x1) / 2), y: H / 2 - k * ((y0 + y1) / 2) };
  };
  const fitTo = (code: string) => {
    const v = fitView(code);
    if (v) animate(v);
  };
  // A new size (the window, full screen): the picked country again, or the whole world, at once.
  useEffect(() => {
    stop();
    const v = picked ? fitView(picked) : null;
    setView(v ? clamp(v) : { k: 1, x: 0, y: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, H]);

  const stage = useRef<HTMLDivElement>(null);
  // ⌘/Ctrl + wheel (a trackpad pinch sends that too) zooms; a plain wheel still scrolls the page.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      stop();
      // A mouse wheel's notch is ~100, a pinch's steps a few: capped, so a notch is one step.
      setView((v) => zoomAt(v, Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * 0.012), e.clientX - box.left, e.clientY - box.top));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });

  // Drag to move, two fingers to zoom. A drag isn't a click.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  // ``pinch``: the two fingers' distance and middle at the last move, while two are down.
  const gesture = useRef<{ moved: boolean; pinch: { dist: number; x: number; y: number } | null }>({ moved: false, pinch: null });
  const local = (e: React.PointerEvent) => {
    const box = stage.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const down = (e: React.PointerEvent) => {
    if ((e.target as Element).closest(".fmap-pin, .fmap-zoom")) return;
    pointers.current.set(e.pointerId, local(e));
    gesture.current = { moved: false, pinch: null };
  };
  const move = (e: React.PointerEvent) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const now = local(e);
    pointers.current.set(e.pointerId, now);
    const all = [...pointers.current.values()];
    if (all.length === 2) {
      // Two fingers: the map under them follows them, closer or further apart and moving.
      const [a, b] = all as [{ x: number; y: number }, { x: number; y: number }];
      const now2 = { dist: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const last = gesture.current.pinch;
      if (last && last.dist > 0) {
        const by = now2.dist / last.dist;
        stop();
        setView((v) => {
          const z = zoomAt(v, by, last.x, last.y);
          return clamp({ ...z, x: z.x + now2.x - last.x, y: z.y + now2.y - last.y });
        });
      }
      gesture.current = { moved: true, pinch: now2 };
      return;
    }
    const dx = now.x - before.x;
    const dy = now.y - before.y;
    if (!gesture.current.moved && Math.hypot(dx, dy) < 3) return;
    gesture.current.moved = true;
    if (viewRef.current.k > 1) {
      stop();
      setView((v) => clamp({ ...v, x: v.x + dx, y: v.y + dy }));
    }
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current.pinch = null;
  };

  const pick = (code: string | null) => {
    const next = code && code !== picked ? code : null;
    setParams(
      (p) => {
        if (next) p.set("country", next);
        else p.delete("country");
        return p;
      },
      { replace: true, preventScrollReset: true },
    );
    if (next) fitTo(next);
    else animate({ k: 1, x: 0, y: 0 });
  };

  const max = Math.max(1, ...[...places.values()].map((p) => p.fighters.length));
  const colour = (n: number) => (n ? shade(max > 1 ? Math.log(n) / Math.log(max) : 1) : NONE);
  const count = (code: string) => places.get(code)?.fighters.length ?? 0;

  // The champions on their countries, several from one country side by side. Photos keep their
  // size at any zoom; only where they stand moves.
  const size = small ? 28 : 40;
  const pins = useMemo(() => {
    const byCountry = new Map<string, number>();
    const totals = new Map<string, number>();
    champions.forEach((c) => totals.set(c.code, (totals.get(c.code) ?? 0) + 1));
    return champions.flatMap((c) => {
      const at = geo.biggest.get(c.code)?.at;
      if (!at) return [];
      const i = byCountry.get(c.code) ?? 0;
      byCountry.set(c.code, i + 1);
      const n = totals.get(c.code)!;
      const perRow = Math.min(n, 3);
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const inRow = Math.min(perRow, n - row * perRow);
      return [{ ...c, at, dx: (col - (inRow - 1) / 2) * size * 0.95, dy: (row - (Math.ceil(n / perRow) - 1) / 2) * size * 0.95 }];
    });
  }, [champions, geo, size]);

  // Every country answers the mouse, fighters or not; one with any UFC fighter, ever, opens.
  const point = (e: React.PointerEvent, code: string) => {
    if (e.pointerType !== "mouse" || pointers.current.size || !code) return setHover(null);
    setHover({ code, ...local(e) });
  };
  const click = (code: string) => {
    if (gesture.current.moved || !places.get(code)?.allTime) return;
    pick(code);
  };
  // Esc: off the picked country first, then out of full screen (the browser's own does that itself).
  const escape = useRef(() => {});
  escape.current = () => {
    if (picked) pick(null);
    else if (full && !document.fullscreenElement) setFull(false);
  };
  // The ~240 shapes, drawn again only when what they show changes: zooming and panning just
  // move the group they're in (smooth on phones, where redrawing them every frame isn't).
  const handlers = useRef({ point, click });
  handlers.current = { point, click };
  const hoverCode = hover?.code;
  const countryPaths = useMemo(
    () =>
      geo.all.map((g) => (
        <path
          key={g.key}
          d={g.d}
          className="fmap-country"
          data-on={g.code === picked || g.code === hoverCode || undefined}
          data-has={(places.get(g.code)?.allTime ?? 0) > 0 || undefined}
          fill={colour(count(g.code))}
          onPointerMove={(e) => handlers.current.point(e, g.code)}
          onClick={() => handlers.current.click(g.code)}
        />
      )),
    // colour and count only read places and max
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geo, picked, hoverCode, places, max],
  );
  const shown = hover ? (places.get(hover.code) ?? { name: atlasName.get(hover.code) ?? hover.code, fighters: [], allTime: 0 }) : null;
  const place = picked ? places.get(picked) : null;
  const ranking = [...places.values()].filter((p) => p.fighters.length).sort((a, b) => b.fighters.length - a.fighters.length);
  const placed = ranking.reduce((n, p) => n + p.fighters.length, 0);
  const zoomed = view.k > 1.01;
  const pct = (n: number) => `${Math.round((100 * n) / Math.max(1, placed))}%`;

  return (
    <section className="fmap" ref={section} data-full={full || undefined} aria-label="UFC fighters on a world map">
      <header className="fmap-head">
        {full && <p className="fmap-turn">↻ Turn your phone sideways: the map, and the country's fighters beside it</p>}
        <p>
          {placed} active fighters from {ranking.length} countries · today's champions on the map · pick a country
        </p>
      </header>
      <div
        className="fmap-stage"
        ref={(el) => {
          ref(el);
          stage.current = el;
        }}
        data-zoomed={zoomed || undefined}
        data-picked={(picked && places.has(picked)) || undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={(e) => {
          up(e);
          setHover(null);
        }}
        onDoubleClick={(e) => {
          const p = local(e as unknown as React.PointerEvent);
          animate(zoomAt(view, ZOOM_STEP, p.x, p.y));
        }}
      >
        <svg width={W} height={H} role="img" aria-label="Countries shaded by their number of active UFC fighters. The list beside it has the numbers.">
          <g className="fmap-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
            {countryPaths}
            {[...geo.biggest.values()]
              .filter((g) => g.tiny && count(g.code))
              .map((g) => (
                <circle key={g.key} cx={g.at[0]} cy={g.at[1]} r={(small ? 3 : 4) / view.k} className="fmap-dot" fill={colour(count(g.code))} onPointerMove={(e) => point(e, g.code)} onClick={() => click(g.code)} />
              ))}
          </g>
        </svg>
        {pins.map(({ f, at, dx, dy }) => (
          <Link
            key={f.id}
            to={`/${fighterPath(f.id)}/`}
            className="fmap-pin"
            style={{ left: at[0] * view.k + view.x + dx, top: at[1] * view.k + view.y + dy, width: size, height: size }}
            title={`${f.name} · ${f.weight_class} champion`}
            onPointerEnter={() => setHover(null)}
          >
            {f.image ? <img src={f.image.url} alt={f.name} draggable={false} /> : <span>{f.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>}
          </Link>
        ))}
        <div className="fmap-zoom">
          <button type="button" aria-label="Zoom in" onClick={() => animate(zoomAt(view, ZOOM_STEP, W / 2, H / 2))} disabled={view.k >= MAX_ZOOM}>
            +
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => animate(zoomAt(view, 1 / ZOOM_STEP, W / 2, H / 2))} disabled={!zoomed}>
            −
          </button>
          {zoomed && (
            <button type="button" aria-label="Whole world" title="Whole world" onClick={() => animate({ k: 1, x: 0, y: 0 })}>
              {worldIcon}
            </button>
          )}
          <button type="button" className="fmap-full" aria-label={full ? "Leave full screen" : "Full screen"} title={full ? "Leave full screen (Esc)" : "Full screen"} onClick={toggleFull}>
            {full ? shrinkIcon : expandIcon}
          </button>
        </div>
        {hover && shown && (
          <div className="fmap-tip" style={{ left: hover.x, top: hover.y }} data-flip={hover.x > W * 0.7 || undefined} data-low={hover.y < 60 || undefined}>
            <b>{shown.name}</b>
            <span>{shown.allTime ? `${shown.fighters.length} active · ${shown.allTime} all-time` : "No UFC fighters yet"}</span>
            {shown.fighters[0] && <span>{shown.fighters[0].champion ? `Champion: ${shown.fighters[0].name}` : `Top: ${shown.fighters[0].name}`}</span>}
          </div>
        )}
      </div>
      <div className="fmap-legend">
        <span aria-hidden>1</span>
        <i className="fmap-ramp" aria-hidden style={{ background: `linear-gradient(to right, ${STEPS.join(", ")})` }} />
        <span aria-hidden>{max} active fighters</span>
        <span className="fmap-hint">{small ? "Two fingers to zoom" : "⌘/Ctrl + scroll or pinch to zoom · drag to move"}</span>
      </div>

      {place ? (
        <div className="fmap-panel">
          <div className="fmap-panel-head">
            <h3>
              {place.name} <Flag country={{ code: place.code, name: place.name }} />
            </h3>
            <span>
              {place.fighters.length} active · {place.allTime} UFC fighters all-time
            </span>
            <button type="button" onClick={() => pick(null)} aria-label="Back to all countries">
              ✕
            </button>
          </div>
          {styles && <CountryStyle styles={styles} ids={new Set(place.fighters.map((f) => f.id))} name={place.name} />}
          {place.fighters.length > 0 && <h4>Active fighters</h4>}
          <ul className="fmap-fighters">
            {place.fighters.map((f) => (
              <li key={f.id}>
                <Link to={`/${fighterPath(f.id)}/`} data-champ={f.champion ? "" : undefined}>
                  {f.image ? <img className="seo-photo" src={f.image.url} alt="" width={36} height={36} loading="lazy" /> : <span className="seo-photo" style={{ width: 36, height: 36 }} />}
                  <b>
                    {f.name} {place.code === "GB" && <Flag country={f.country} />}
                  </b>
                  <span>{label(f)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {place.former.length > 0 && (
            <>
              <h4>Former UFC fighters</h4>
              <ul className="fmap-fighters">
                {place.former.slice(0, FORMER).map((f) => (
                  <li key={f.id}>
                    <Link to={`/${fighterPath(f.id)}/`}>
                      {f.image ? <img className="seo-photo" src={f.image} alt="" width={36} height={36} loading="lazy" /> : <span className="seo-photo" style={{ width: 36, height: 36 }} />}
                      <b>{f.name}</b>
                      <span>
                        {f.fights} UFC {f.fights === 1 ? "fight" : "fights"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : (
        <div className="fmap-panel">
          <h3>Most fighters</h3>
          <ol className="fmap-ranking">
            {ranking.slice(0, LISTED).map((p, i) => (
              <li key={p.code}>
                <button type="button" onClick={() => pick(p.code)}>
                  <span className="fmap-rank">{i + 1}</span>
                  <Flag country={{ code: p.code, name: p.name }} />
                  <span className="fmap-who">
                    <b>{p.name}</b>
                    <small>
                      {pct(p.fighters.length)} · {p.fighters[0]!.champion ? "champion" : "top"}: {p.fighters[0]!.name}
                    </small>
                  </span>
                  <span className="fmap-n">{p.fighters.length}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
