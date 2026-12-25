import { Alert, Box, Center, CloseButton, Grid, Group, MultiSelect, Paper, SegmentedControl, Select, Stack, Switch, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { useHotkeys, useMediaQuery } from "@mantine/hooks";
import "./StyleMap.css";

import { useCallback, useMemo, useRef, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { useNavigate, useSearchParams } from "react-router-dom";

import { usePredictor, useStyleMap } from "../../data/client";
import type { Fighter, LayoutId, StyleMapData } from "../../data/types";
import { ChampionsStrip } from "./ChampionsStrip";
import { MathBar, MathDetails } from "./FighterMath";
import { chain, closest, combine, formatTerms, hasMath, isStyleRef, parseTerms, place, PRESETS, presetTerms, styleRef, type Term, termName, termVector } from "./mathModel";
import type { MathView } from "./MathArrows";
import { axisEnds } from "./copy";
import { FighterPanel } from "./FighterPanel";
import { type ColorBy, type Dims, SHOW_OPTIONS, type Scope, type Show, WEIGHT_CLASSES, colorOfGroup, groupOf, legend, positionOf, similarTo } from "./model";
import { Scene } from "./Scene";
import { PageLoader } from "../../components/LogoLoader";

// What the current layout is, shown next to the plot.
const METHOD_NOTE: Record<LayoutId, string> = {
  axes: "Style axes: each axis mixes a few stats into a grappling, striking or defence score",
  similarity: "t-SNE: nearby means similar, the axes have no meaning",
};

/** Whether a key goes to a box being typed in (not a radio button or a checkbox). */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || (t.tagName === "INPUT" && !["radio", "checkbox"].includes((t as HTMLInputElement).type)));

export default function StyleMapPage() {
  const { data, error, isPending } = useStyleMap();
  const [params, setParams] = useSearchParams();
  const [layout, setLayout] = useState<LayoutId>("axes");
  const [dims, setDims] = useState<Dims>(3);
  const [colorBy, setColorBy] = useState<ColorBy>("style");
  const [show, setShow] = useState<Show>("all");
  const [weightClasses, setWeightClasses] = useState<string[]>([]);
  const [hiddenGroups, setHiddenGroups] = useState<string[]>([]); // toggled via the legend
  const [highlightChampions, setHighlightChampions] = useState(true);
  const [scope, setScope] = useState<Scope>("all"); // similar fighters: anyone, or same division
  const [focusId, setFocusId] = useState<string | null>(null); // a similar fighter being hovered
  const [similarView, setSimilarView] = useState(true); // map shows only the selection's top 5
  const narrow = useMediaQuery("(max-width: 480px)");
  const phone = useMediaQuery("(max-width: 61.99em)") ?? false; // one column: the filters go on top
  // Fighter math lives in the address too (?math=alex-pereira,-s:0,+s:2), so a sum can be shared.
  // It's what the page opens with ("default": the first preset, once the data is in), unless
  // the address asks for a fighter.
  const [mathTerms, setMathTerms] = useState<Term[] | null | "default">(() =>
    params.has("math") ? parseTerms(params.get("math")) : params.has("fighter") ? null : "default",
  );
  const [sameDivision, setSameDivision] = useState(false);
  const [replays, setReplays] = useState(0);
  const changeTerms = useCallback(
    (terms: Term[] | null) => {
      setMathTerms(terms);
      if (!terms) return setParams({}, { replace: true });
      if (terms.every((t) => t.ref)) setParams({ math: formatTerms(terms) }, { replace: true });
    },
    [setParams],
  );

  // Selected fighter lives in the URL (?fighter=islam-makhachev) so it can be shared.
  const selectedId = params.get("fighter");
  const select = useCallback(
    (id: string | null) => {
      if (id) setMathTerms(null); // a fighter takes over from the sum
      setFocusId(null);
      setSimilarView(true); // picking a fighter always opens their top 5; × closes it
      setParams(id ? { fighter: id } : {}, { replace: true });
    },
    [setParams],
  );

  // On the map, a fighter can lead to their page: clicking the one already selected, or anyone
  // in a fighter-math sum (there, a click used to switch to the similar-fighters view).
  // Only fighters with a page (the predictor's) go there; for the rest a click selects as before.
  const navigate = useNavigate();
  const pageIds = usePredictor().data?.fighters;
  const hasPage = useCallback((id: string) => !!pageIds?.some((f) => f.id === id), [pageIds]);
  const pickOnMap = useCallback(
    (id: string) => {
      if ((mathTerms || id === selectedId) && hasPage(id)) navigate(`/fighters/${id}/`);
      else select(id);
    },
    [mathTerms, selectedId, hasPage, navigate, select],
  );

  const math = useMemo(() => {
    if (!data || !hasMath(data) || !mathTerms) return null;
    const terms = mathTerms === "default" ? PRESETS.map((p) => presetTerms(data, p)).find((t) => t) : mathTerms;
    if (!terms) return null;
    if (terms.length < 2 || terms.some((t) => !t.ref)) return { terms, result: null, matches: [], view: null };
    const result = combine(data, terms);
    const points = chain(data, terms, dims);
    if (!result || !points) return { terms, result: null, matches: [], view: null };
    const first = data.fighters.find((f) => f.id === terms[0]!.ref);
    const exclude = new Set(terms.map((t) => t.ref));
    const matches = closest(data, result, exclude, 3, sameDivision ? first?.weight_class : undefined);
    const view: MathView = {
      key: `${formatTerms(terms)}|${dims}|${sameDivision}|${replays}`,
      points,
      terms: terms.map((t, k) => {
        const f = isStyleRef(t.ref) ? undefined : data.fighters.find((x) => x.id === t.ref);
        const name = termName(data, t.ref);
        return {
          ref: t.ref,
          name,
          sign: t.sign,
          style: !f,
          color: f ? colorOfGroup(groupOf(f, data, "style"), "style") : colorOfGroup(name, "style"),
          image: f?.image?.url ?? null,
          // A taken-away first term starts the arrows at minus itself: its label goes there.
          at: k === 0 && t.sign < 0 ? points[0]! : f ? positionOf(f, "axes", dims) : place(data.math, termVector(data, t.ref)!, dims),
        };
      }),
      matches: matches.map((m) => ({ ...m, at: positionOf(m.fighter, "axes", dims) })),
    };
    return { terms, result, matches, view };
  }, [data, mathTerms, dims, sameDivision, replays]);

  // Keys: Esc closes the sum or the fighter, M opens/closes fighter math, 2 and 3 switch the
  // view; "/" opens the fighter search (app/FighterSearch.tsx), as on every page. Not while
  // typing in a box; the switches above the map are radio buttons, and they keep the keys.
  const openMathRef = useRef<() => void>(() => undefined);
  useHotkeys(([
    [
      "Escape",
      () => {
        // An open pop-up (the bigger similar list, the search) takes the Escape for itself.
        if (document.querySelector('[role="dialog"]')) return;
        if (mathTerms) changeTerms(null);
        else if (selectedId) select(null);
      },
    ],
    ["m", () => (mathTerms ? changeTerms(null) : openMathRef.current())],
    ["2", () => setDims(2)],
    ["3", () => setDims(3)],
    // Not cancelled by default (the library would, before our check): typed into a box, the key
    // is just a letter ("M" in "Makhachev").
  ] as [string, () => void][]).map(([key, run]) => [key, (e: KeyboardEvent) => !typing(e.target) && run(), { preventDefault: false }] as [string, (e: KeyboardEvent) => void, { preventDefault: boolean }]), []);

  const selected = data?.fighters.find((f) => f.id === selectedId) ?? null;
  // Worked out from the embedding (data/styleMap.ts); kept stable so the camera doesn't refly.
  // Above the early returns: hooks must run on every render, also while the data is loading.
  const neighbours = useMemo(() => (data ? similarTo(data, selected, scope) : []), [data, selected, scope]);

  if (isPending) return <PageLoader />;
  if (error) return <Alert color="red" title="Could not load Fighter Lab">{error.message}</Alert>;

  const mathReady = hasMath(data);
  const mathOpen = mathReady && math !== null;
  // Start a sum from the fighter being looked at (their style swapped for another), or a preset.
  const openMath = () => {
    const f = data.fighters.find((x) => x.id === selectedId);
    if (f) {
      const other = data.clusters.find((c) => c.id !== f.cluster)!;
      return changeTerms([
        { sign: 1, ref: f.id },
        { sign: -1, ref: styleRef(f.cluster) },
        { sign: 1, ref: styleRef(other.id) },
      ]);
    }
    changeTerms(PRESETS.map((p) => presetTerms(data, p)).find((t) => t) ?? [{ sign: 1, ref: "" }, { sign: 1, ref: "" }]);
  };
  openMathRef.current = openMath;
  const shownLayout: LayoutId = mathOpen ? "axes" : layout; // the arrows only add up on Style axes

  const showSimilar = similarView && selected !== null;
  const present = new Set(data.fighters.map((f) => f.weight_class));
  const isShown = (f: Fighter) =>
    SHOW_OPTIONS[show].test(f) &&
    (weightClasses.length === 0 || weightClasses.includes(f.weight_class)) &&
    !hiddenGroups.includes(groupOf(f, data, colorBy));
  const toggleGroup = (g: string) =>
    setHiddenGroups(hiddenGroups.includes(g) ? hiddenGroups.filter((x) => x !== g) : [...hiddenGroups, g]);
  const shownCount = data.fighters.filter(isShown).length;

  // The filters: in the left column on wide screens; on phones in two compact rows above the
  // map, without labels (the placeholders say what they are).
  const findFighter = (
    <Select
      label={phone ? undefined : "Find a fighter"}
      placeholder={phone ? "Find a fighter" : "Type a name"}
      aria-label="Find a fighter"
      size={phone ? "xs" : "sm"}
      searchable
      clearable
      data={data.fighters.map((f) => ({ value: f.id, label: f.name })).sort((a, b) => a.label.localeCompare(b.label))}
      value={selectedId}
      onChange={select}
      style={phone ? { flex: "1 1 150px", maxWidth: 200 } : undefined}
    />
  );
  const showControl = (
    <SegmentedControl
      size="xs"
      fullWidth={!phone}
      value={show}
      onChange={(v) => setShow(v as Show)}
      data={Object.entries(SHOW_OPTIONS).map(([value, o]) => ({ value, label: o.label }))}
    />
  );
  const colourControl = (
    <SegmentedControl
      size="xs"
      value={colorBy}
      onChange={(v) => {
        setColorBy(v as ColorBy);
        setHiddenGroups([]); // legend groups differ per colouring
      }}
      data={[{ value: "style", label: phone ? "By style" : "Colour: style" }, { value: "weight_class", label: phone ? "By weight" : "Colour: weight" }]}
    />
  );
  const weightControl = (
    <MultiSelect
      label={phone ? undefined : "Weight classes"}
      placeholder={weightClasses.length ? undefined : phone ? "All weights" : "All"}
      aria-label="Weight classes"
      size={phone ? "xs" : "sm"}
      clearable
      data={WEIGHT_CLASSES.filter((wc) => present.has(wc))}
      value={weightClasses}
      onChange={setWeightClasses}
      style={phone ? { flex: "1 1 120px", maxWidth: 170 } : undefined}
    />
  );

  return (
    <Grid gap="md">
      <Grid.Col span={{ base: 12, md: 3 }} order={{ base: mathOpen ? 3 : 2, md: 1 }}>
        <Stack gap="md">
          <ChampionsStrip data={data} selectedId={selectedId} onSelect={select} />
          <Switch
            label="Highlight champions on the map"
            checked={highlightChampions}
            onChange={(e) => setHighlightChampions(e.currentTarget.checked)}
            size="sm"
          />
          {!phone && (
            <>
              {findFighter}
              <Text size="xs" c="dimmed" className="shortcut-keys" mt={-8}>
                <kbd>/</kbd> fighter pages · <kbd>M</kbd> fighter math · <kbd>2</kbd>
                <kbd>3</kbd> view · <kbd>Esc</kbd> close
              </Text>
              <div>
                <Text size="sm" fw={500} mb={4}>Show</Text>
                {showControl}
              </div>
              {weightControl}
            </>
          )}
          <LayoutInfo data={data} layout={layout} dims={dims} />
        </Stack>
      </Grid.Col>

      <Grid.Col span={{ base: 12, md: 6 }} order={{ base: 1, md: 2 }}>
        {phone && (
          <Stack gap={6} mb={8}>
            <Group gap={6} wrap="nowrap">
              {findFighter}
              {weightControl}
            </Group>
            <Group gap={6} wrap="nowrap">
              {showControl}
              {colourControl}
            </Group>
          </Stack>
        )}
        <Group justify="space-between" align="center" gap="xs" mb={6} wrap="wrap">
          <Group gap="xs" wrap="wrap">
            {/* The layouts and Fighter math, one choice. Math is drawn on Style axes (where the
                arrows add up); picking a layout leaves it, and the layout under it stays as it was. */}
            <SegmentedControl
              size="xs"
              className="seg-red"
              value={mathOpen ? "math" : layout}
              onChange={(v) => {
                if (v === "math") return openMath();
                if (mathOpen) changeTerms(null);
                setLayout(v as LayoutId);
              }}
              data={[
                ...(mathReady ? [{ value: "math", label: "Fighter math" }] : []),
                ...data.layouts.map((l) => ({ value: l.id, label: l.label })),
              ]}
            />
            <SegmentedControl
              size="xs"
              value={String(dims)}
              onChange={(v) => setDims(Number(v) as Dims)}
              data={[{ value: "3", label: "3D" }, { value: "2", label: "2D" }]}
            />
            {!phone && colourControl}
          </Group>
          <Text size="xs" c="dimmed">
            {mathOpen ? "Fighter math: each arrow adds or takes away one term, on Style axes" : METHOD_NOTE[layout]}
            {(mathOpen || selected) && " · click a fighter again for their page"}
          </Text>
        </Group>
        {/* The plot: a dark screen. On phones a strip of page is left free to its right: the map
            takes every drag on it (to rotate), so the page scrolls by a thumb there. */}
        <div className="map-wrap">
        <Paper
          withBorder
          pos="relative"
          h={{ base: "62vh", md: "calc(100vh - 150px)" }}
          style={{ overflow: "hidden", background: "#121315" }}
        >
          <ErrorBoundary
            fallback={
              <Center h="100%">
                <Text c="dimmed">The 3D view needs WebGL, which isn't available in this browser.</Text>
              </Center>
            }
            onError={(e) => console.error("Style map scene failed:", e)}
          >
          <Scene
            data={data}
            layout={shownLayout}
            dims={dims}
            colorOf={(f) => colorOfGroup(groupOf(f, data, colorBy), colorBy)}
            label={(f) => groupOf(f, data, colorBy)}
            isShown={isShown}
            highlightChampions={highlightChampions}
            selectedId={mathOpen ? null : selectedId}
            onSelect={pickOnMap}
            neighbours={showSimilar && !mathOpen ? neighbours : []}
            focusId={focusId}
            onFocus={setFocusId}
            math={mathOpen ? math?.view : null}
          />
          </ErrorBoundary>
          <Stack pos="absolute" top={8} left={10} right={10} gap={6} style={{ pointerEvents: "none" }}>
          <Group gap="sm" style={{ pointerEvents: "auto" }}>
            {legend(data, colorBy).map((g) => {
              const off = hiddenGroups.includes(g.name);
              return (
                <UnstyledButton key={g.name} onClick={() => toggleGroup(g.name)} title={off ? "Show" : "Hide"} style={{ opacity: off ? 0.35 : 1 }}>
                  <Group gap={4}>
                    <Box w={8} h={8} bg={g.color} style={{ borderRadius: "50%" }} />
                    <Text size="xs" c="dimmed" td={off ? "line-through" : undefined}>{g.name}</Text>
                  </Group>
                </UnstyledButton>
              );
            })}
          </Group>
          {selected && showSimilar && !mathOpen && (
            <Group gap={6} wrap="nowrap" align="flex-start" style={{ alignSelf: "flex-end", pointerEvents: "auto" }}>
              <Box ta="right">
                <Text size="xs" fw={600}>
                  {neighbours.length} most similar to {selected.name}
                  {scope === "division" && ` in ${selected.weight_class}`}
                </Text>
                <Text size="xs" c="dimmed">
                  ranked 1–{neighbours.length} · style match out of 99
                </Text>
              </Box>
              <CloseButton size="sm" onClick={() => setSimilarView(false)} aria-label="Back to the full map" title="Back to the full map" />
            </Group>
          )}
          </Stack>
          <Text pos="absolute" bottom={8} left={10} size="xs" c="dimmed" style={{ pointerEvents: "none" }}>
            {shownCount} of {data.fighters.length} fighters · {dims === 3 ? "drag to rotate, " : "drag to pan, "}{narrow ? "pinch" : "scroll"} to zoom
          </Text>
        </Paper>
        </div>
      </Grid.Col>

      <Grid.Col span={{ base: 12, md: 3 }} order={{ base: mathOpen ? 2 : 3, md: 3 }}>
        {mathOpen && math ? (
          <Stack gap="md">
          <MathBar
            data={data}
            terms={math.terms}
            onTerms={changeTerms}
            best={math.matches[0]}
            onOpenFighter={(id) => select(id)}
            onClose={() => changeTerms(null)}
            answer={false}
          />
          <MathDetails
            data={data}
            terms={math.terms}
            result={math.result}
            matches={math.matches}
            sameDivision={sameDivision}
            onSameDivision={setSameDivision}
            onReplay={() => setReplays((r) => r + 1)}
            onOpenFighter={(id) => select(id)}
          />
          </Stack>
        ) : (
        <FighterPanel
          data={data}
          fighter={selected}
          onSelect={select}
          neighbours={neighbours}
          scope={scope}
          onScope={setScope}
          focusId={focusId}
          onFocus={setFocusId}
          onShowOnMap={showSimilar ? undefined : () => setSimilarView(true)}
        />
        )}
      </Grid.Col>
    </Grid>
  );
}

/** What the current layout's axes mean, and how faithfully it keeps similar fighters together. */
function LayoutInfo({ data, layout, dims }: { data: StyleMapData; layout: LayoutId; dims: Dims }) {
  const meta = data.layouts.find((l) => l.id === layout);
  if (!meta) return null;
  const labelOf = (key: string) => data.features.find((f) => f.key === key)?.label ?? key;
  const kept = Math.round(meta.quality[String(dims) as "2" | "3"].knn_kept * 100);

  return (
    <Stack gap={2}>
      {/* One line per axis; what it is made of shows on hover. */}
      {meta.interpretable &&
        data.axes.slice(0, dims).map((a) => {
          const ends = axisEnds(a);
          const from = Object.entries(a.weights)
            .map(([k, w]) => `${w < 0 ? "less " : ""}${labelOf(k).toLowerCase()}${Math.abs(w) > 1 ? ` ×${Math.abs(w)}` : ""}`)
            .join(", ");
          return (
            <Tooltip key={a.label} label={`From ${from}`} multiline w={260} withArrow openDelay={200}>
              <Text size="xs" c="dimmed" style={{ cursor: "help" }}>
                <b>{a.label}</b>: {ends.low} → {ends.high}
              </Text>
            </Tooltip>
          );
        })}
      <Tooltip label={`Of each fighter's 10 most similar, ${kept}% stay close in this view.`} multiline w={260} withArrow openDelay={200}>
        <Text size="xs" c="dimmed" style={{ cursor: "help" }}>
          Near here ≠ similar. Use the list.
        </Text>
      </Tooltip>
    </Stack>
  );
}
