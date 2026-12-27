// Find any fighter from anywhere: the magnifier in the header, or "/" and Ctrl/⌘ K. Type a name,
// pick with the arrow keys and Enter (or a click), land on their page.

import "./FighterSearch.css";

import { ActionIcon, Avatar, Modal, Text, TextInput, Tooltip, UnstyledButton } from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Flag } from "../components/Flag";
import { useMmaMath, usePredictor } from "../data/client";
import { countryLookup } from "../data/countries";
import { eloHistories } from "../features/seo/eloHistory";
import { nameMatches } from "../features/seo/content";
import { OWNER_ID, OWNER_NAME } from "../features/seo/owner";

const SHOWN = 8;

// The "press /" hint: on computers with a keyboard only, a few seconds after a page opens, at
// most HINT_TIMES times, HINT_GAP_DAYS apart, and never again once the search has been used.
const HINT_KEY = "fighter-search-hint";
const HINT_TIMES = 3;
const HINT_GAP_DAYS = 3;
const HINT_DELAY_MS = 3500;
const HINT_FOR_MS = 8000;

interface HintState {
  times: number;
  last: number; // when it was last shown (ms)
  used: boolean; // they've opened the search: no more hints
}
function readHint(): HintState {
  try {
    return { times: 0, last: 0, used: false, ...JSON.parse(localStorage.getItem(HINT_KEY) ?? "{}") };
  } catch {
    return { times: 0, last: 0, used: false };
  }
}
const writeHint = (s: HintState) => {
  try {
    localStorage.setItem(HINT_KEY, JSON.stringify(s));
  } catch {
    // private mode: the hint just isn't remembered
  }
};

function useSearchHint() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const s = readHint();
    const keyboard = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!keyboard || s.used || s.times >= HINT_TIMES || Date.now() - s.last < HINT_GAP_DAYS * 864e5) return;
    const on = setTimeout(() => {
      setShown(true);
      writeHint({ ...readHint(), times: s.times + 1, last: Date.now() });
    }, HINT_DELAY_MS);
    const off = setTimeout(() => setShown(false), HINT_DELAY_MS + HINT_FOR_MS);
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, []);
  return {
    shown,
    used: () => {
      writeHint({ ...readHint(), used: true });
      setShown(false);
    },
    dismiss: () => setShown(false),
  };
}

const searchIcon = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </svg>
);

export function FighterSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  // The fighters come with the predictor's data, the former ones with MMA Math's (every UFC
  // fighter): both asked for once the search is first opened.
  const [wanted, setWanted] = useState(false);
  const { data } = usePredictor(wanted);
  const { data: mma } = useMmaMath(wanted);
  const countryOfId = useMemo(() => countryLookup(mma), [mma]);
  // Everyone else who fought in the UFC: most UFC fights first, as more people look them up.
  const former = useMemo(() => {
    if (!data || !mma) return [];
    const current = new Set(data.fighters.map((f) => f.id));
    const histories = eloHistories(mma);
    return mma.fighters
      .map((f, i) => ({ f, steps: histories.get(i) ?? [] }))
      .filter(({ f, steps }) => !current.has(f.id) && f.id !== OWNER_ID && steps.length > 0)
      .sort((x, y) => y.steps.length - x.steps.length)
      .map(({ f, steps }) => ({ id: f.id, name: f.name, image: f.image?.url, meta: `Former UFC fighter · until ${steps.at(-1)!.date.slice(0, 4)}` }));
  }, [data, mma]);

  const hint = useSearchHint();
  const show = () => {
    hint.used();
    setWanted(true);
    setQuery("");
    setActive(0);
    setOpen(true);
  };
  useHotkeys([
    ["/", show],
    ["mod+K", show],
  ]);

  const results = useMemo(() => {
    if (!data || !query.trim()) return [];
    const fighters = data.fighters
      .filter((f) => nameMatches(f.name, query))
      .sort((a, b) => (a.rank === null ? 99 : a.rank) - (b.rank === null ? 99 : b.rank) || b.elo - a.elo)
      .map((f) => ({ id: f.id, name: f.name, image: f.image?.url, meta: f.champion ? `${f.weight_class} champion` : f.rank ? `#${f.rank} ${f.weight_class}` : f.weight_class }));
    // The site's author has a page like a fighter's (features/seo/owner.ts), so is found too.
    const owner = nameMatches(OWNER_NAME, query) ? [{ id: OWNER_ID, name: OWNER_NAME, image: `${import.meta.env.BASE_URL}anar-taekwondo.jpg`, meta: "Project owner" }] : [];
    return [...fighters, ...former.filter((f) => nameMatches(f.name, query)), ...owner].slice(0, SHOWN);
  }, [data, former, query]);

  const go = (id: string) => {
    setOpen(false);
    navigate(`/fighters/${id}/`);
  };

  return (
    <span className="fs-anchor">
      <Tooltip label="Find a fighter  ( / )" withArrow openDelay={400}>
        <ActionIcon variant="subtle" color="gray" size="lg" onClick={show} aria-label="Find a fighter" className="fs-icon" data-hinting={hint.shown || undefined}>
          {searchIcon}
        </ActionIcon>
      </Tooltip>
      {hint.shown && (
        <div className="fs-hint" role="status">
          <button type="button" className="fs-hint-body" onClick={show}>
            Find any fighter in a second: press <kbd>/</kbd>
          </button>
          <button type="button" className="fs-hint-close" onClick={hint.dismiss} aria-label="Got it">
            ×
          </button>
        </div>
      )}
      <Modal
        opened={open}
        onClose={() => setOpen(false)}
        withCloseButton={false}
        padding={0}
        size={440}
        yOffset="12vh"
        radius={3}
        overlayProps={{ backgroundOpacity: 0.6, blur: 2 }}
        classNames={{ content: "fs-panel" }}
      >
        <TextInput
          data-autofocus
          size="md"
          variant="unstyled"
          className="fs-input"
          placeholder={data || !wanted ? "Find a fighter" : "Loading fighters…"}
          aria-label="Find a fighter"
          leftSection={searchIcon}
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && results[active]) {
              go(results[active].id);
            }
          }}
        />
        {results.length > 0 && (
          <div className="fs-results" role="listbox">
            {results.map((f, i) => (
              <UnstyledButton key={f.id} className="fs-row" data-active={i === active || undefined} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => go(f.id)}>
                <Avatar src={f.image} size={32} radius={3}>
                  {f.name[0]}
                </Avatar>
                <span className="fs-name">
                  {f.name} <Flag country={countryOfId(f.id)} />
                </span>
                <span className="fs-meta">{f.meta}</span>
              </UnstyledButton>
            ))}
          </div>
        )}
        {query.trim() && data && results.length === 0 && (
          <Text size="sm" c="dimmed" px="md" py="sm">
            No UFC fighter by that name.
          </Text>
        )}
        <div className="fs-keys">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> choose
          </span>
          <span>
            <kbd>Enter</kbd> open
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </div>
      </Modal>
    </span>
  );
}
