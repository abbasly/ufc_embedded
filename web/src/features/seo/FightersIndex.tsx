// The list of all fighters inside the app: a big search box up top that shows the best matches
// with their photos as you type (Enter opens the first), and narrows the full list below; between
// them, a world map of where the fighters come from (FighterMap, loaded on its own). The static
// copy of the page has the full list, for search engines.

import { Text, TextInput } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import type { MmaMathData, PredictorData } from "../../data/types";
import { FIGHTER_SEARCH, SeoArticle } from "./Articles";
import { type IndexPage, nameMatches } from "./content";

const QUICK = 8;
const PLACEHOLDER = "Search any fighter by name";
// What the empty box pretends to be typing: the big names, in full.
const EXAMPLES = [
  "Conor McGregor",
  "Islam Makhachev",
  "Jon Jones",
  "Alex Pereira",
  "Ilia Topuria",
  "Khamzat Chimaev",
  "Israel Adesanya",
  "Sean O'Malley",
  "Max Holloway",
  "Dustin Poirier",
  "Alexander Volkanovski",
];

/** The box's placeholder, typing out EXAMPLES one after another (type, hold, delete), while
 * ``on``. Off, or for people who prefer less motion: the plain placeholder. */
function useTypedPlaceholder(on: boolean): string {
  const reduce = useReducedMotion();
  const [text, setText] = useState("");
  useEffect(() => {
    if (!on || reduce) return;
    let word = 0;
    let chars = 0;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const target = EXAMPLES[word]!;
      if (!deleting) {
        chars++;
        setText(target.slice(0, chars));
        if (chars === target.length) {
          deleting = true;
          timer = setTimeout(tick, 1500); // hold the whole name
          return;
        }
        timer = setTimeout(tick, 70 + Math.random() * 70); // a human-ish rhythm
      } else {
        chars--;
        setText(target.slice(0, chars));
        if (chars === 0) {
          deleting = false;
          word = (word + 1) % EXAMPLES.length;
          timer = setTimeout(tick, 400);
          return;
        }
        timer = setTimeout(tick, 35);
      }
    };
    timer = setTimeout(tick, 900);
    return () => clearTimeout(timer);
  }, [on, reduce]);
  return on && !reduce && text ? text : PLACEHOLDER;
}
const base = import.meta.env.BASE_URL;
const FighterMap = lazy(() => import("./FighterMap"));

export function FightersIndex({ page, predictor, mma }: { page: IndexPage; predictor?: PredictorData; mma?: MmaMathData }) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const [focused, setFocused] = useState(false);
  const reduce = useReducedMotion();
  // The fake typing runs only while the box is empty and not being used.
  const placeholder = useTypedPlaceholder(FIGHTER_SEARCH && query === "" && !focused);
  const groups = useMemo(
    () => page.groups.map((g) => ({ ...g, links: g.links.filter((l) => nameMatches(l.name, query)) })).filter((g) => g.links.length > 0),
    [page, query],
  );
  const found = groups.reduce((n, g) => n + g.links.length, 0);
  // The best matches: the list is by division and by Elo within it, so interleave the divisions.
  const quick = useMemo(() => {
    if (!query.trim()) return [];
    return groups
      .flatMap((g) => g.links.map((l, i) => ({ ...l, division: g.heading, i })))
      .sort((a, b) => a.i - b.i)
      .slice(0, QUICK);
  }, [groups, query]);

  // The highlighted match (↑/↓ move it, Enter opens it); back to the first as the query changes.
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [query]);
  const open = focused && query.trim() !== "";
  // The box sits low on the first screen: when the matches open, scroll just enough to show them
  // (above a phone's keyboard), never past the box's own top.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = panel.current;
    const box = el?.parentElement;
    if (!open || !el || !box) return;
    const view = window.visualViewport?.height ?? window.innerHeight;
    const tabBar = window.matchMedia("(max-width: 48em)").matches ? 62 : 0;
    const overflow = el.getBoundingClientRect().bottom - (view - tabBar - 12);
    const room = box.getBoundingClientRect().top - 68; // below the sticky header
    const by = Math.min(overflow, room);
    if (by > 4) window.scrollBy({ top: by, behavior: reduce ? "auto" : "smooth" });
  }, [open, quick.length, reduce]);

  const search = (
    <>
      <TextInput
        type="search"
        size="lg"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        aria-label="Search fighters by name"
        aria-expanded={open}
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((a) => (quick.length ? (a + step + quick.length) % quick.length : 0));
          } else if (e.key === "Enter" && quick[active]) {
            navigate(`/${quick[active].path}/`);
          } else if (e.key === "Escape") {
            e.currentTarget.blur();
          }
        }}
      />
      {/* The matches drop down over the page, one per row, so the box itself never moves. Mouse
          down on it keeps the box focused, so a click reaches the link before it closes. */}
      {open && (
        <div className="seo-quick-panel" ref={panel} onMouseDown={(e) => e.preventDefault()}>
          {quick.length > 0 && (
            <ul className="seo-quick">
              {quick.map((l, i) => (
                <li key={l.path}>
                  <a href={`${base}${l.path}/`} data-active={i === active || undefined} onMouseEnter={() => setActive(i)}>
                    {l.image ? <img className="seo-photo" src={l.image} alt="" width={40} height={40} /> : <span className="seo-photo" style={{ width: 40, height: 40 }} />}
                    <b>{l.name}</b>
                    <span>
                      {l.division} · {l.note}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <Text className="seo-quick-note" size="xs" c="dimmed" aria-live="polite">
            {found
              ? `${found} ${found === 1 ? "fighter" : "fighters"} · ↑↓ to choose · Enter to open`
              : `No fighter matches "${query.trim()}". Former fighters with fewer than 4 UFC fights aren't listed: the search at the top (/) finds every UFC fighter.`}
          </Text>
        </div>
      )}
    </>
  );
  // The map keeps its room while it loads, so the list below doesn't jump.
  const map = (
    <Suspense fallback={<div className="fmap-wait" />}>{predictor && mma ? <FighterMap predictor={predictor} mma={mma} /> : <div className="fmap-wait" />}</Suspense>
  );
  return <SeoArticle page={{ ...page, groups }} search={FIGHTER_SEARCH ? search : undefined} map={map} />;
}
