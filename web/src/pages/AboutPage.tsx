import "./About.css";

import { Anchor, Container, Text } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { accountsEnabled } from "../backend";
import { isMouse } from "../components/pointer";

const REPO = "https://github.com/abbasly/ufc_embedded";
const HOME = "https://anarli.com"; // my personal site

interface FlowItem {
  id: string;
  title: string;
  text: string;
  to?: string;
  tag?: string; // e.g. "NEW"
}

// How the site fits together: where the data comes from, what the Python side does with it,
// and the pages that come out.
const FLOW: { label: string; hint?: string; core?: boolean; items: FlowItem[] }[] = [
  {
    label: "Data",
    items: [
      { id: "ufcstats", title: "UFCStats", text: "Every fight since 1994, round by round" },
      { id: "odds", title: "Betting odds", text: "Past fights and upcoming cards" },
      { id: "rankings", title: "Official rankings", text: "Champions and top 15s" },
      { id: "wikipedia", title: "Wikipedia", text: "Events, fight cards and countries (with Wikidata)" },
      { id: "ufcphotos", title: "UFC.com and YouTube", text: "The UFC's own headshots and highlight videos" },
    ],
  },
  {
    label: "Python pipeline",
    core: true,
    items: [
      { id: "features", title: "Point-in-time features", text: "Only fights before the one in question" },
      { id: "style", title: "Style embedding", text: "14 stats and a learned metric" },
      { id: "ratings", title: "Ratings", text: "Elo and Glicko, fight by fight" },
      { id: "models", title: "Fight models", text: "Who wins, and how" },
      { id: "graph", title: "Win graph", text: "Who beat whom" },
      { id: "people", title: "Countries, photos, videos", text: "A flag, a photo and highlights for every fighter we can" },
    ],
  },
  {
    label: "On the site",
    hint: "open one",
    // Same order as the navigation bar.
    items: [
      ...(accountsEnabled
        ? [
            { id: "pickem", title: "Pick'em", text: "Pick every fight, beat your friends", to: "/pickem" },
            { id: "modelpicks", title: "The model's picks", text: "It plays Pick'em on every card", to: "/u/the_model" },
          ]
        : []),
      { id: "predictor", title: "Fight Predictor", text: "Win chance and how it ends", to: "/predictor" },
      { id: "mmamath", title: "MMA Math", text: "Anyone beats anyone, in circles", to: "/mma-math" },
      { id: "lab", title: "Fighter Lab", text: "Fighter math, and every fighter in 3D by how they fight", to: "/fighter-lab" },
      { id: "elo", title: "Elo", text: "Chess-style ratings vs official ranks, and the fans' GOAT vote", to: "/ladder" },
      { id: "fighters", title: "Fighters", text: "Every fighter, and a world map of where they come from", to: "/fighters/" },
    ],
  },
];

// What feeds what, between neighbouring columns: the lines of the diagram.
const EDGES: [string, string][] = [
  ["ufcstats", "features"],
  ["ufcstats", "style"],
  ["ufcstats", "ratings"],
  ["ufcstats", "graph"],
  ["odds", "models"],
  ["rankings", "style"],
  ["rankings", "ratings"],
  ["wikipedia", "models"],
  ["features", "predictor"],
  ["models", "predictor"],
  ["models", "pickem"],
  ["models", "modelpicks"],
  ["style", "lab"],
  ["style", "predictor"],
  ["ratings", "elo"],
  ["ratings", "predictor"],
  ["graph", "mmamath"],
  ["wikipedia", "people"],
  ["ufcphotos", "people"],
  ["people", "fighters"],
  ["people", "lab"],
  ["people", "predictor"],
  ["style", "fighters"],
  ["ratings", "fighters"],
];

/** Everything upstream and downstream of ``id`` (itself included), and the edges on those paths. */
function pathsThrough(id: string, edges: [string, string][]) {
  const walk = (from: number, to: number) => {
    const seen = new Set([id]);
    const queue = [id];
    while (queue.length) {
      const at = queue.shift()!;
      for (const e of edges) {
        const next = e[to]!;
        if (e[from] === at && !seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return seen;
  };
  const down = walk(0, 1);
  const up = walk(1, 0);
  const lit = new Set(edges.filter(([a, b]) => (down.has(a) && down.has(b)) || (up.has(a) && up.has(b))).map(([a, b]) => `${a}>${b}`));
  return { nodes: new Set([...down, ...up]), lit };
}

const STATS = [
  { value: 9000, prefix: "~", suffix: "", label: "UFC fights" },
  { value: 2700, prefix: "", suffix: "+", label: "fighters" },
  { value: 790, prefix: "", suffix: "+", label: "events" },
  { value: 1994, prefix: "", suffix: "", label: "back to UFC 1", year: true },
];

/** Staggered entrance: element ``i`` of the page comes in ``i`` steps (55 ms) after the first. */
const step = (i: number) => ({ "--i": i }) as CSSProperties;

// The diagram comes in left to right: the data column, then its lines draw rightwards, the
// pipeline column appears as they land, its lines draw, then the pages. In entrance steps from the
// diagram's first: where each column starts; in ms: when each layer of lines starts drawing (the
// draw takes 0.6 s, see About.css). The beats begin once all of it has come in.
const COLUMN_AT = [0, 14, 28];
const LINES_AT = [250, 1000];

/** Counts up from 0 once the page has come in. A year instead counts back from this year,
 * rolling back through time to it (2026, 2025 ... 1994). */
function CountUp({ to, start, year }: { to: number; start: number; year?: boolean }) {
  const reduceMotion = useReducedMotion();
  const from = year ? new Date().getFullYear() : 0;
  const [n, setN] = useState(reduceMotion ? to : from);
  useEffect(() => {
    // No animation: show the number itself. (The reduced-motion setting can arrive after the
    // first render, so this also replaces a count that had already started.)
    if (reduceMotion) {
      setN(to);
      return;
    }
    let frame = 0;
    const t0 = performance.now() + start;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / 1100));
      setN(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, from, start, reduceMotion]);
  return <>{year ? n : n.toLocaleString("en-US")}</>;
}

/** Data -> pipeline -> pages as a graph, like the logo: three columns of plain text nodes, with
 * curved lines for what feeds what, and a beat running through them like a forward pass: a soft
 * wave sweeps from the data into the pipeline, flows on into the pages, then rests. Hovering (or focusing) a node lights its whole path, from the
 * data it comes from to the pages it feeds. The lines are measured from the laid-out nodes
 * (offsets, so the entrance animation doesn't throw them off) and redrawn on resize. Phones get
 * the same graph, smaller, with the lines kept close to the text in the narrower gutters. */
function HowItFits({ first }: { first: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState<string | null>(null);
  const [lines, setLines] = useState<{ key: string; d: string; x1: number; y1: number; x2: number; y2: number; layer: number }[]>([]);
  const still = useReducedMotion();
  const ids = useMemo(() => new Set(FLOW.flatMap((c) => c.items.map((i) => i.id))), []);
  const edges = useMemo(() => EDGES.filter(([a, b]) => ids.has(a) && ids.has(b)), [ids]);
  const lit = on ? pathsThrough(on, edges) : null;
  // A line's layer is its source's column: data -> pipeline is 0, pipeline -> pages is 1.
  const column = useMemo(() => new Map(FLOW.flatMap((c, k) => c.items.map((it) => [it.id, k] as const))), []);

  const measure = useCallback(() => {
    const root = box.current;
    if (!root) return;
    const at = (id: string) => {
      const node = root.querySelector<HTMLElement>(`[data-node="${id}"]`);
      const title = node?.querySelector<HTMLElement>("b");
      if (!node || !title || !node.offsetWidth) return null;
      return { left: node.offsetLeft, right: node.offsetLeft + node.offsetWidth, y: node.offsetTop + title.offsetTop + title.offsetHeight / 2 };
    };
    setLines(
      edges.flatMap(([a, b]) => {
        const p = at(a);
        const q = at(b);
        if (!p || !q || q.left - p.left < 60) return []; // stacked: no lines
        // Nodes are as wide as their text: a line leaves where its row's text ends, a little
        // after it (less in a phone's narrow gutters, so the line still shows).
        const gap = Math.min(8, Math.max(2, (q.left - p.right) / 6));
        const x1 = p.right + gap;
        const x2 = q.left - gap;
        const dx = (x2 - x1) * 0.55;
        const d = `M ${x1} ${p.y} C ${x1 + dx} ${p.y}, ${x2 - dx} ${q.y}, ${x2} ${q.y}`;
        return [{ key: `${a}>${b}`, d, x1, y1: p.y, x2, y2: q.y, layer: column.get(a) ?? 0 }];
      }),
    );
  }, [edges, column]);
  useLayoutEffect(() => {
    measure();
    const root = box.current;
    if (!root) return;
    const watch = new ResizeObserver(measure);
    watch.observe(root);
    void document.fonts?.ready.then(measure);
    return () => watch.disconnect();
  }, [measure]);

  return (
    <div className="flow" ref={box} data-lit={on ? "" : undefined} role="list" aria-label="How the site is built">
      <svg className="flow-lines" aria-hidden>
        {lines.map((l) => {
          const hot = lit?.lit.has(l.key);
          const k = lines.filter((o) => o.layer === l.layer).indexOf(l); // its place within its layer
          return (
            <g key={l.key} className="flow-edge" data-hot={hot || undefined} style={{ "--k": k, "--start": `${LINES_AT[l.layer] ?? 0}ms` } as CSSProperties}>
              <path d={l.d} pathLength={1} />
              <circle className="flow-port-out" cx={l.x1} cy={l.y1} r={2.2} />
              <circle className="flow-port-in" cx={l.x2} cy={l.y2} r={2.2} />
              {/* The beat: a soft wave along the line, in its layer's part of the cycle. */}
              {!still && <path className="flow-beat" d={l.d} pathLength={1} data-layer={l.layer} />}
            </g>
          );
        })}
      </svg>
      {FLOW.map((col, c) => {
        const base = first + (COLUMN_AT[c] ?? 0); // the column's first entrance step
        return (
          <div key={col.label} className={`flow-col${col.core ? " flow-core" : ""}`} role="listitem">
            <div className="flow-label reveal" style={step(base)}>
              {col.label}
              {col.hint && <span className="flow-hint"> · {col.hint}</span>}
            </div>
            {col.items.map((item, j) => {
              const props = {
                "data-node": item.id,
                "data-on": (lit?.nodes.has(item.id) && on !== null) || undefined,
                onPointerEnter: (e: React.PointerEvent) => isMouse(e) && setOn(item.id),
                onPointerLeave: (e: React.PointerEvent) => isMouse(e) && setOn(null),
                onFocus: () => setOn(item.id),
                onBlur: () => setOn(null),
                style: step(base + 1 + j),
              };
              const body = (
                <>
                  <b>
                    {item.title}
                    {item.tag && <em className="flow-tag">{item.tag}</em>}
                    {item.to && (
                      <span className="flow-arrow" aria-hidden>
                        →
                      </span>
                    )}
                  </b>
                  <span>{item.text}</span>
                </>
              );
              return item.to ? (
                <Link key={item.id} to={item.to} className="flow-item flow-link reveal" {...props}>
                  {body}
                </Link>
              ) : (
                <div key={item.id} className="flow-item reveal" tabIndex={0} {...props}>
                  {body}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** GitHub's mark (Octicons "mark-github"). */
function GitHubMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
    </svg>
  );
}

export function AboutPage() {
  const flowStart = 1;
  // After the diagram: its last column's label and items.
  const statsStart = flowStart + (COLUMN_AT.at(-1) ?? 0) + 1 + (FLOW.at(-1)?.items.length ?? 0);
  return (
    // Everything but the disclaimer fits on one laptop screen, so there's no big title.
    <Container size="md" py="lg" className="about">
      <Text size="lg" fw={500} className="about-lead reveal" style={step(0)}>
        A personal machine learning project: <b>three decades of UFC fights</b>, turned into
        interactive models.
      </Text>

      <div className="about-section">
        <HowItFits first={flowStart} />
      </div>

      <div className="about-stats">
        {STATS.map((s, k) => (
          <div key={s.label} className="reveal" style={step(statsStart + k)}>
            <b>
              {s.prefix}
              <CountUp to={s.value} start={(statsStart + k) * 70} year={s.year} />
              {s.suffix}
            </b>
            <span>{s.label}</span>
          </div>
        ))}
      </div>

      <div className="credit reveal" style={step(statsStart + 4)}>
        <img
          className="credit-photo"
          src={`${import.meta.env.BASE_URL}anar-taekwondo.jpg`}
          alt="Anar as a kid, doing the splits in a taekwondo uniform"
          title="Me, doing taekwondo as a kid"
          width={112}
          height={86}
        />
        <div className="credit-text">
          <Text fw={700}>
            Made by{" "}
            <Anchor href={HOME} target="_blank" rel="noreferrer" c="inherit" underline="always">
              Anar Abbasli
            </Anchor>
          </Text>
          <Text size="sm" c="dimmed">
            Full-time student, part-time mixed martial arts fan.
          </Text>
        </div>
        <a className="github-button" href={REPO} target="_blank" rel="noreferrer">
          <GitHubMark />
          <span>
            abbasly/ufc_embedded <small>on GitHub</small>
          </span>
        </a>
      </div>

      {/* What the logo is: the project's own idea, drawn. */}
      <section className="about-logo reveal" style={step(statsStart + 5)} aria-labelledby="about-logo-title">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="The UFC Embedded logo: an octagon drawn as a graph" width={132} height={132} />
        <div>
          <Text id="about-logo-title" fw={700} mb={4}>
            The logo
          </Text>
          <Text size="sm" c="dimmed" mb={8}>
            The cage, drawn as a graph: the idea behind the whole site, that fighters live in a space where
            distance means style.
          </Text>
          <ul className="about-logo-key">
            <li>
              <b>The octagon</b> is the cage, and its corners are fighters.
            </li>
            <li>
              <b>The lines across it</b> join fighters who are close in the style embedding, the same
              neighbours Fighter Lab finds.
            </li>
            <li>
              <b>Bigger dots</b> are fighters with more close neighbours, the way a graph drawing shows
              who's central.
            </li>
            <li>
              <b>The red one</b> is the fighter you're looking at.
            </li>
          </ul>
        </div>
      </section>

      <div className="disclaimer reveal" style={step(statsStart + 6)}>
        <Text size="sm" fw={600}>
          Not an official UFC product.
        </Text>
        <Text size="xs" c="dimmed">
          UFC Embedded is an independent fan project. It is not affiliated with, endorsed or
          sponsored by the UFC, Zuffa or TKO Group; UFC and related marks belong to their owners.
          Predictions are for fun, not betting advice. Fighter photos are the UFC&apos;s own
          headshots from UFC.com, © UFC, and otherwise from Wikimedia Commons / Wikipedia under
          free licences. How each model works is in the{" "}
          <Anchor href={`${import.meta.env.BASE_URL}paper.pdf`} target="_blank" rel="noreferrer" size="xs">
            technical report
          </Anchor>{" "}
          and the README on GitHub.{" "}
          <Anchor component={Link} to="/privacy" size="xs">
            Privacy
          </Anchor>
          {" · "}
          <Anchor component={Link} to="/impressum" size="xs">
            Impressum
          </Anchor>
        </Text>
      </div>
    </Container>
  );
}
