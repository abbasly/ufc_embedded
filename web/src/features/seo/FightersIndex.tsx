// The list of all fighters inside the app: a big search box up top that shows the best matches
// with their photos as you type (Enter opens the first), and narrows the full list below. The
// static copy of the page has the full list, for search engines.

import { Text, TextInput } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { SeoArticle } from "./Articles";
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

export function FightersIndex({ page }: { page: IndexPage }) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const [focused, setFocused] = useState(false);
  // The fake typing runs only while the box is empty and not being used.
  const placeholder = useTypedPlaceholder(query === "" && !focused);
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

  const search = (
    <>
      <TextInput
        type="search"
        size="lg"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        aria-label="Search fighters by name"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          const first = quick[0];
          if (e.key === "Enter" && first) navigate(`/${first.path}/`);
        }}
      />
      {quick.length > 0 && (
        <ul className="seo-quick">
          {quick.map((l, i) => (
            <li key={l.path}>
              <a href={`${base}${l.path}/`} data-first={i === 0 || undefined}>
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
      {query.trim() && (
        <Text size="sm" c="dimmed" mt={8} ta="center" aria-live="polite">
          {found ? `${found} ${found === 1 ? "fighter" : "fighters"} · Enter opens the first` : `No fighter matches "${query.trim()}". Only fighters from the last 5 years are listed.`}
        </Text>
      )}
    </>
  );
  return <SeoArticle page={{ ...page, groups }} search={search} />;
}
