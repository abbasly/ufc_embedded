import {
  Alert,
  Avatar,
  Badge,
  Button,
  Center,
  Container,
  Grid,
  Group,
  HoverCard,
  Modal,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { useMediaQuery } from "@mantine/hooks";
import { Link, useNavigate } from "react-router-dom";

import { RecordText } from "../../components/RecordText";
import { Flag } from "../../components/Flag";
import { useMmaMath, usePredictor } from "../../data/client";
import { type Country, countryLookup } from "../../data/countries";
import type { PredictorFighter } from "../../data/types";
import { GOLD, WEIGHT_CLASSES } from "../style-map/model";
import "./Ladder.css";

import { GoatVote } from "./GoatVote";
import { ACTIVE_YEARS, type AllTimeRow, allTimeRanking, isActive, movers, yearChange } from "./ladder";
import { PageLoader } from "../../components/LogoLoader";
import { EloExplainer } from "./EloExplainer";
import { EloChart } from "../seo/EloChart";
import { type EloPoint, eloPointsOf } from "../seo/eloHistory";

/** A fighter's own page (every fighter on the ladder has one). */
const pagePath = (f: PredictorFighter) => `/fighters/${f.id}/`;

const PAGE = 50;

export default function LadderPage() {
  const { data, error, isPending } = usePredictor();
  // A fighter opens their own page.
  const navigate = useNavigate();
  const open = (f: PredictorFighter) => navigate(pagePath(f));
  const [explain, setExplain] = useState(false); // the "How is Elo calculated?" popup
  // Each fighter's Elo history (hover a name) needs the fight list: not part of the page's first
  // load. It's fetched once the page is idle, or at the first hover, whichever comes first.
  // All time is the default: everyone wants the GOAT. It needs the fight list (fetched now).
  const [scope, setScope] = useState<"allTime" | "active" | "all">("allTime");
  const [wantHistory, setWantHistory] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWantHistory(true), 1500);
    return () => clearTimeout(t);
  }, []);
  const mma = useMmaMath(wantHistory || scope === "allTime");
  const forecasts = useMemo(() => new Map((data?.fighters ?? []).map((f) => [f.id, f.elo_forecast ?? null])), [data]);
  const history = useMemo<History>(
    () => ({
      want: () => setWantHistory(true),
      of: (id) => (mma.data ? eloPointsOf(mma.data, id) : null),
      forecast: (id) => forecasts.get(id) ?? null,
      country: countryLookup(mma.data),
    }),
    [mma.data, forecasts],
  );
  const [division, setDivision] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);

  const pool = useMemo(
    () => (data?.fighters ?? []).filter((f) => scope === "all" || isActive(f, data!.fights_until)),
    [data, scope],
  );
  // Every UFC fighter has a page: the recent ones (the predictor's) and the retired ones (MMA Math's).
  const pages = useMemo(() => new Set([...(data?.fighters ?? []), ...(mma.data?.fighters ?? [])].map((f) => f.id)), [data, mma.data]);
  const ranked = useMemo(
    () =>
      pool
        .filter((f) => !division || f.weight_class === division)
        .sort((a, b) => b.elo - a.elo)
        .map((f, i) => ({ f, place: i + 1 })),
    [pool, division],
  );

  const allTime = useMemo(() => {
    if (!mma.data) return null;
    return allTimeRanking(mma.data)
      .filter((r) => !division || r.weight_class === division)
      .map((r, i) => ({ r, place: i + 1 }));
  }, [mma.data, division]);
  // Everyone who fought in the UFC, best peak Elo first: who can be voted the GOAT.
  const everyone = useMemo(() => (mma.data ? allTimeRanking(mma.data) : []), [mma.data]);

  if (isPending) return <PageLoader />;
  if (error) return <Alert color="red" title="Could not load the ladder">{error.message}</Alert>;

  const q = query.trim().toLowerCase();
  const rows = (q ? ranked.filter(({ f }) => f.name.toLowerCase().includes(q)) : ranked).slice(0, shown);
  const divisions = WEIGHT_CLASSES.filter((wc) => data.fighters.some((f) => f.weight_class === wc));

  return (
    <Container size="lg" py="md">
      <Stack gap="md">
        <Stack gap={4}>
          <Group gap="xs" align="center">
            <Title order={2}>Elo</Title>
            <UnstyledButton className="elo-info" onClick={() => setExplain(true)} aria-label="How is Elo calculated?">
              <span className="elo-info-icon" aria-hidden>
                i
              </span>
              How is Elo calculated?
            </UnstyledButton>
          </Group>
        </Stack>

        {/* The explainer pops up in the middle; it plays from the start each time it opens. */}
        <Modal
          opened={explain}
          onClose={() => setExplain(false)}
          centered
          size={760}
          radius={3}
          title="How is Elo calculated?"
          transitionProps={{ transition: "pop", duration: 220 }}
          overlayProps={{ backgroundOpacity: 0.65, blur: 2 }}
          classNames={{ content: "elo-modal", header: "elo-modal", title: "elo-modal-title" }}
        >
          <EloExplainer />
        </Modal>

        <Grid>
          <Grid.Col span={{ base: 12, md: 8 }}>
            <Stack gap="sm">
              <Group gap="sm" wrap="wrap">
                <SegmentedControl
                  size="xs"
                  value={scope}
                  onChange={(v) => {
                    setScope(v as "allTime" | "active" | "all");
                    setShown(PAGE);
                  }}
                  data={[
                    { value: "allTime", label: "All time" },
                    { value: "active", label: `Active (${ACTIVE_YEARS} y)` },
                    { value: "all", label: "Last 5 years" },
                  ]}
                />
                {/* The two boxes side by side, on phones too. */}
                <Group gap="sm" wrap="nowrap" style={{ flex: "1 1 340px", maxWidth: 400 }}>
                  <TextInput size="xs" placeholder="Find a fighter" value={query} onChange={(e) => setQuery(e.currentTarget.value)} style={{ flex: 1, minWidth: 0 }} />
                  <Select
                    size="xs"
                    placeholder="All divisions"
                    clearable
                    data={divisions}
                    value={division}
                    onChange={(v) => {
                      setDivision(v);
                      setShown(PAGE);
                    }}
                    style={{ flex: 1, minWidth: 0 }}
                  />
                </Group>
              </Group>

              {scope === "allTime" ? (
                <AllTimeTable rows={allTime} query={q} shown={shown} onMore={() => setShown(shown + PAGE)} history={history} pages={pages} />
              ) : (
              <>
              <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
                <Table highlightOnHover striped stripedColor="rgba(255, 255, 255, 0.035)" verticalSpacing={6} fz="sm">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th w={44}>#</Table.Th>
                      <Table.Th>Fighter</Table.Th>
                      <Table.Th ta="right">Elo</Table.Th>
                      <Table.Th ta="right" visibleFrom="xs">12 mo</Table.Th>
                      <Table.Th visibleFrom="sm">Record</Table.Th>
                      <Table.Th visibleFrom="sm">UFC rank</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {rows.map(({ f, place }) => (
                      <Table.Tr key={f.id} style={{ cursor: "pointer" }} onClick={() => open(f)}>
                        <Table.Td c="dimmed" fw={700}>
                          {place}
                        </Table.Td>
                        <Table.Td>
                          <FighterCell f={f} history={history} />
                        </Table.Td>
                        <Table.Td ta="right" fw={800}>
                          {f.elo}
                          <Text span size="xs" c="dimmed" fw={400} hiddenFrom="xs">
                            {" "}
                            <Change f={f} />
                          </Text>
                        </Table.Td>
                        <Table.Td ta="right" visibleFrom="xs">
                          <Change f={f} />
                        </Table.Td>
                        <Table.Td visibleFrom="sm">
                          <RecordText record={f.record} size="xs" legend={false} />
                        </Table.Td>
                        <Table.Td visibleFrom="sm">
                          <OfficialRank f={f} />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Paper>
              {!q && shown < ranked.length && (
                <Center>
                  <Button variant="subtle" onClick={() => setShown(shown + PAGE)}>
                    Show more ({ranked.length - shown} left)
                  </Button>
                </Center>
              )}
              <Text size="xs" c="dimmed">
                Click a fighter for their page. Elo as of {data.fights_until}.
              </Text>
              </>
              )}
            </Stack>
          </Grid.Col>

          {/* The year's movers, set like a markets page: beside the ladder, or under it on phones. */}
          <Grid.Col span={{ base: 12, md: 4 }}>
            <Stack gap="md">
              {everyone.length > 0 && <GoatVote fighters={everyone} />}
              <Movers title="Top gainers" fighters={movers(pool, 1)} history={history} />
              <Movers title="Top decliners" fighters={movers(pool, -1)} history={history} />
            </Stack>
          </Grid.Col>
        </Grid>
      </Stack>

    </Container>
  );
}

const year = (d: string) => d.slice(0, 4);

/** The all-time view: every UFC fighter by their best Elo ever. A peak is relative to who was
 * around then: early UFC fighters had few fights against few opponents, so lower peaks. */
function AllTimeTable({ rows: byPeak, query, shown, onMore, history, pages }: { rows: { r: AllTimeRow; place: number }[] | null; query: string; shown: number; onMore: () => void; history: History; pages: Set<string> }) {
  const navigate = useNavigate();
  const [sort, setSort] = useState<"peak" | "final">("final");
  // Phones have room for one rating column: its header switches it between final and peak.
  const one = useMediaQuery("(max-width: 35.99em)") ?? false;
  // By where they ended (the default) or by their best ever; the places follow the sort.
  const rows = useMemo(
    () =>
      !byPeak
        ? null
        : sort === "peak"
          ? byPeak
          : [...byPeak].sort((a, b) => b.r.final - a.r.final || a.r.name.localeCompare(b.r.name)).map(({ r }, i) => ({ r, place: i + 1 })),
    [byPeak, sort],
  );
  if (!rows) return <PageLoader />;
  const list = (query ? rows.filter(({ r }) => r.name.toLowerCase().includes(query)) : rows).slice(0, shown);
  const SortHead = ({ by, children }: { by: "peak" | "final"; children: string }) => (
    <Table.Th ta="right">
      <UnstyledButton className="elo-sort" data-on={sort === by || undefined} onClick={() => setSort(by)} aria-pressed={sort === by} title={`Sort by ${children.toLowerCase()} Elo`}>
        {children}
        <span aria-hidden>{sort === by ? " ↓" : ""}</span>
      </UnstyledButton>
    </Table.Th>
  );
  return (
    <>
      <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
        <Table highlightOnHover striped stripedColor="rgba(255, 255, 255, 0.035)" verticalSpacing={6} fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={44}>#</Table.Th>
              <Table.Th>Fighter</Table.Th>
              {one ? (
                <Table.Th ta="right">
                  <UnstyledButton
                    className="elo-sort"
                    data-on
                    onClick={() => setSort(sort === "final" ? "peak" : "final")}
                    title={`Sort by ${sort === "final" ? "peak" : "final"} Elo instead`}
                  >
                    {sort === "final" ? "Final" : "Peak"}
                    <span aria-hidden> ⇅</span>
                  </UnstyledButton>
                </Table.Th>
              ) : (
                <>
                  <SortHead by="final">Final</SortHead>
                  <SortHead by="peak">Peak</SortHead>
                </>
              )}
              <Table.Th ta="right" visibleFrom="xs">Peaked</Table.Th>
              <Table.Th visibleFrom="sm">Record</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {list.map(({ r, place }) => {
              const page = pages.has(r.id);
              return (
                <Table.Tr key={r.id} style={{ cursor: page ? "pointer" : "default" }} onClick={page ? () => navigate(`/fighters/${r.id}/`) : undefined}>
                  <Table.Td c="dimmed" fw={700}>
                    {place}
                  </Table.Td>
                  <Table.Td>
                    <FighterCell f={{ ...r, note: `${r.weight_class} · ${year(r.first)}–${year(r.last)}` }} history={history} />
                  </Table.Td>
                  {one ? (
                    <Table.Td ta="right" fw={800}>
                      {sort === "final" ? r.final : r.peak}
                    </Table.Td>
                  ) : (
                    <>
                      <Table.Td ta="right" fw={sort === "final" ? 800 : 400} c={sort === "final" ? undefined : "dimmed"}>
                        {r.final}
                      </Table.Td>
                      <Table.Td ta="right" fw={sort === "peak" ? 800 : 400} c={sort === "peak" ? undefined : "dimmed"}>
                        {r.peak}
                      </Table.Td>
                    </>
                  )}
                  <Table.Td ta="right" visibleFrom="xs" c="dimmed">
                    {year(r.peakDate)}
                  </Table.Td>
                  <Table.Td visibleFrom="sm">
                    <RecordText record={r.record} size="xs" legend={false} />
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Paper>
      {!query && shown < rows.length && (
        <Center>
          <Button variant="subtle" onClick={onMore}>
            Show more ({rows.length - shown} left)
          </Button>
        </Center>
      )}
      <Text size="xs" c="dimmed">
        Every UFC fighter with 3+ UFC fights, by their Elo after their last UFC fight (or, sorted by Peak, the highest they ever reached). Peaks are relative to who was around: early UFC fighters had fewer fights against fewer opponents, so their peaks
        run lower.
      </Text>
    </>
  );
}

/** Who can show their Elo history: ``of`` is null until the fight list is in; ``want`` asks for it. */
interface History {
  want: () => void;
  of: (id: string) => EloPoint[] | null;
  forecast: (id: string) => number[][] | null; // the next three fights, for active fighters
  country: (id: string) => Country | null; // once MMA Math's data is in
}

const canHover = typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches;

/** Hovering a fighter shows their Elo over the years (on screens with a pointer; a tap opens their page). */
/** What a fighter cell needs: the predictor's fighters and the all-time rows both have it. */
interface CellFighter {
  id: string;
  name: string;
  image: { url: string } | null;
  champion: string | null;
  weight_class: string;
  note?: string; // the line under the name (default: the division)
}

function EloHover({ f, history, children }: { f: CellFighter; history: History; children: React.ReactElement }) {
  if (!canHover) return children;
  const points = history.of(f.id);
  return (
    <HoverCard openDelay={180} closeDelay={60} width={440} position="right" offset={14} shadow="md" onOpen={history.want} withinPortal>
      <HoverCard.Target>{children}</HoverCard.Target>
      <HoverCard.Dropdown className="elo-hover">
        <Group gap={10} wrap="nowrap" mb={4}>
          <Avatar src={f.image?.url} size={40} radius="xl" color="gray" style={{ border: f.champion ? `2px solid ${GOLD}` : undefined }}>
            {f.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}
          </Avatar>
          <Text size="sm" fw={700}>
            {f.name} <Text span size="xs" c="dimmed" fw={500}>· Elo over the years</Text>
          </Text>
        </Group>
        {points === null ? (
          <Text size="xs" c="dimmed" py="xl" ta="center">
            Loading…
          </Text>
        ) : points.length > 1 ? (
          <EloChart key={f.id} points={points} name={f.name} forecast={history.forecast(f.id)} width={440} height={200} />
        ) : (
          <Text size="xs" c="dimmed" py="md" ta="center">
            Only one UFC fight so far.
          </Text>
        )}
      </HoverCard.Dropdown>
    </HoverCard>
  );
}

function FighterCell({ f, history }: { f: CellFighter; history: History }) {
  return (
    <EloHover f={f} history={history}>
    <Group gap="sm" wrap="nowrap">
      <Avatar src={f.image?.url} size={40} radius="xl" color="gray" style={{ border: f.champion ? `2px solid ${GOLD}` : undefined }}>
        {f.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}
      </Avatar>
      <div>
        <Text size="sm" fw={600} lh={1.2}>
          {f.name} <Flag country={history.country(f.id)} />
        </Text>
        <Text size="xs" c="dimmed">
          {f.note ?? f.weight_class}
        </Text>
      </div>
    </Group>
    </EloHover>
  );
}

function Change({ f }: { f: PredictorFighter }) {
  const d = yearChange(f);
  if (d === null) return <Text span size="xs" c="dimmed">new</Text>;
  if (d === 0) return <Text span size="xs" c="dimmed">–</Text>;
  return (
    <Text span size="xs" fw={700} c={d > 0 ? "green.5" : "red.5"} style={{ whiteSpace: "nowrap" }}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d)}
    </Text>
  );
}

function OfficialRank({ f }: { f: PredictorFighter }) {
  if (f.champion) return <Badge color="yellow" variant="filled" size="sm">Champion</Badge>;
  if (f.rank !== null) return <Badge variant="light" color="gray" size="sm">#{f.rank}</Badge>;
  return <Text span size="xs" c="dimmed">unranked</Text>;
}

interface MoversProps {
  title: string;
  fighters: PredictorFighter[];
  history: History;
}

/** "Light Heavyweight" → "LHW": a division as a short code, the way a markets page shows one. */
const CODES: Record<string, string> = {
  Heavyweight: "HW",
  "Light Heavyweight": "LHW",
  Middleweight: "MW",
  Welterweight: "WW",
  Lightweight: "LW",
  Featherweight: "FW",
  Bantamweight: "BW",
  Flyweight: "FLW",
  Strawweight: "SW",
};
const divisionCode = (wc: string) => {
  const women = wc.startsWith("Women's ");
  const base = wc.replace("Women's ", "");
  return `${women ? "W-" : ""}${CODES[base] ?? base}`;
};

function Movers({ title, fighters, history }: MoversProps) {
  return (
    <Paper withBorder className="movers">
      <div className="movers-head">
        <Text fw={800}>{title}</Text>
        <Text size="xs" c="dimmed">
          Elo, last 12 months
        </Text>
      </div>
      {fighters.map((f) => (
        <MoverRow key={f.id} f={f} history={history} />
      ))}
    </Paper>
  );
}

/** One mover: who, a line from a year ago to now, the rating now, and the change. */
function MoverRow({ f, history }: { f: PredictorFighter; history: History }) {
  const from = f.elo_year_ago!;
  const d = f.elo - from;
  const pct = (100 * d) / from;
  const up = d > 0;
  // The line: a year ago on the left, now on the right, peak as a faint ceiling.
  const lo = Math.min(from, f.elo) - 20;
  const hi = Math.max(f.elo_peak, from, f.elo) + 10;
  const y = (v: number) => 26 - (22 * (v - lo)) / (hi - lo);
  return (
    <EloHover f={f} history={history}>
    <UnstyledButton component={Link} to={pagePath(f)} className="mover" data-up={up || undefined}>
      <Avatar src={f.image?.url} size={34} radius="xl" color="gray">
        {f.name[0]}
      </Avatar>
      <div className="mover-name">
        <Text fw={700} truncate>
          {f.name}
        </Text>
        <Text size="xs" c="dimmed" className="mover-meta">
          <b>{f.elo}</b> from {from} · {divisionCode(f.weight_class)}
          {f.champion ? " · champ" : f.rank !== null ? ` #${f.rank}` : ""}
        </Text>
      </div>
      <svg className="mover-line" viewBox="0 0 80 28" preserveAspectRatio="none" aria-hidden>
        <line x1="0" x2="80" y1={y(f.elo_peak)} y2={y(f.elo_peak)} className="mover-peak" />
        <path d={`M2 ${y(from)} L78 ${y(f.elo)} L78 28 L2 28 Z`} className="mover-area" />
        <path d={`M2 ${y(from)} L78 ${y(f.elo)}`} className="mover-stroke" />
      </svg>
      <div className="mover-change">
        <span>
          {up ? "+" : "−"}
          {Math.abs(d)}
        </span>
        <span className="mover-pct">
          {up ? "+" : "−"}
          {Math.abs(pct).toFixed(1)}%
        </span>
      </div>
    </UnstyledButton>
    </EloHover>
  );
}
