// The list of all fighters inside the app: a big search box up top that shows the best matches
// with their photos as you type (Enter opens the first), and narrows the full list below. The
// static copy of the page has the full list, for search engines.

import { Text, TextInput } from "@mantine/core";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { SeoArticle } from "./Articles";
import { type IndexPage, nameMatches } from "./content";

const QUICK = 8;
const base = import.meta.env.BASE_URL;

export function FightersIndex({ page }: { page: IndexPage }) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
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
        autoFocus
        placeholder="Search any fighter by name"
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
