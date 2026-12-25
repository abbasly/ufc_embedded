// A collectible-card view of a fighter: style = card "type", Elo where the HP would be,
// two signature "moves" with stats as damage, weakness / resistance, rarity by status.
// Click / tap (or Enter) flips it in 3D to a back with the record, recent form and stats.

import "./TradingCard.css";

import { Box, Group, Stack, Text } from "@mantine/core";
import { type PointerEvent, useState } from "react";

import type { Country } from "../../data/countries";
import type { Cluster, PredictorFighter } from "../../data/types";
import { CardBackdrop } from "./CardBackdrop";
import { CardSymbol, type SymbolName } from "./CardSymbols";
import type { RecentResult } from "./model";

export interface CardType {
  label: string;
  icon: SymbolName; // drawn in CardSymbols
  color: string; // accent: icon ring, the glow on the back
  light: string; // light tint: stat bars on the back
  face: string; // card face gradient
  frame: string; // metallic border gradient
  moves: [Move, Move];
}

interface Move {
  name: string;
  icon: SymbolName;
  stat: string; // feature key in the predictor data
  format: (v: number) => string;
  describe: (v: number) => string;
}

const per = (unit: string) => (v: number) => `${v.toFixed(2)} ${unit}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

const MOVES = {
  combo: { name: "Combination", icon: "combo", stat: "slpm", format: (v: number) => v.toFixed(1), describe: per("strikes landed per minute") },
  power: { name: "Knockout Power", icon: "power", stat: "kd15", format: (v: number) => v.toFixed(1), describe: per("knockdowns per 15 min") },
  takedown: { name: "Takedown", icon: "takedown", stat: "td15", format: (v: number) => v.toFixed(1), describe: per("takedowns per 15 min") },
  control: { name: "Ground Control", icon: "lock", stat: "ctrl_share", format: pct, describe: (v: number) => `in control ${pct(v)} of cage time` },
  sub: { name: "Submission Hunt", icon: "choke", stat: "sub15", format: (v: number) => v.toFixed(1), describe: per("submission attempts per 15 min") },
  defence: { name: "Slip & Counter", icon: "shield", stat: "str_def", format: pct, describe: (v: number) => `avoids ${pct(v)} of strikes` },
} satisfies Record<string, Move>;

/** A metallic frame: dark edges, a bright band across the middle, in one colour family. */
const metal = (dark: string, mid: string, shine: string) =>
  `linear-gradient(145deg, ${dark}, ${mid} 30%, ${shine} 50%, ${mid} 70%, ${dark})`;

// Faces: a light top running into a saturated bottom; the deepest stop sits past the edge so
// the dark text along the bottom stays readable.
const TYPES: Record<string, CardType> = {
  Kickboxers: {
    label: "Kickboxer", icon: "kick", color: "#e8590c", light: "#ffc078",
    face: "linear-gradient(160deg, #fff4e6 0%, #ffd8a8 28%, #ff922b 72%, #d9480f 125%)",
    frame: metal("#7a2805", "#f76707", "#ffd8a8"),
    moves: [MOVES.combo, MOVES.power],
  },
  "Dominant wrestlers": {
    label: "Wrestler", icon: "takedown", color: "#3b5bdb", light: "#bac8ff",
    face: "linear-gradient(160deg, #f8f9ff 0%, #dbe4ff 28%, #91a7ff 70%, #4c3fc4 125%)",
    frame: metal("#1e2a78", "#5c7cfa", "#e5ebff"),
    moves: [MOVES.takedown, MOVES.control],
  },
  "Clinch fighters": {
    label: "Clinch", icon: "clinch", color: "#ae3ec9", light: "#eebefa",
    face: "linear-gradient(160deg, #fdf4ff 0%, #f3d9fa 28%, #da77f2 70%, #862e9c 125%)",
    frame: metal("#5a1a6b", "#be4bdb", "#f8e1fd"),
    moves: [MOVES.control, MOVES.takedown],
  },
  "Volume boxers": {
    label: "Boxer", icon: "glove", color: "#0c8599", light: "#99e9f2",
    face: "linear-gradient(160deg, #f0fdff 0%, #c5f6fa 28%, #3bc9db 70%, #0b7285 125%)",
    frame: metal("#08454f", "#15aabf", "#d8fbff"),
    moves: [MOVES.combo, MOVES.power],
  },
  "Low-volume all-rounders": {
    label: "All-rounder", icon: "compass", color: "#2f9e44", light: "#b2f2bb",
    face: "linear-gradient(160deg, #f4fce3 0%, #d8f5a2 28%, #8ce99a 66%, #2b8a3e 125%)",
    frame: metal("#1b4d24", "#40c057", "#e6fcdc"),
    moves: [MOVES.defence, MOVES.takedown],
  },
};
// Champions get an all-gold card face instead of their type colour.
const CHAMPION_FACE = "linear-gradient(160deg, #fff9db 0%, #ffe066 30%, #f5c518 60%, #e8a400 100%)";

const UNKNOWN: CardType = {
  label: "Fighter", icon: "octagon", color: "#868e96", light: "#dee2e6",
  face: "linear-gradient(160deg, #f8f9fa 0%, #e9ecef 30%, #adb5bd 74%, #495057 125%)",
  frame: metal("#343a40", "#adb5bd", "#f8f9fa"),
  moves: [MOVES.combo, MOVES.takedown],
};

/** The card type a style cluster plays as ("Striker", "Wrestler"...), if it has one. */
export const styleLabel = (clusterName: string | undefined) =>
  clusterName ? TYPES[clusterName]?.label : undefined;

/** Everything a card shows. Fighters' come from their data (cardOf); a hand-made card (the site
 * owner's, features/seo/owner.ts) passes its own. */
export interface CardContent {
  name: string;
  country?: Country | null; // their flag, behind the photo
  hpLabel: string; // "ELO" where a card game has HP
  hp: string;
  type: Omit<CardType, "moves">;
  subtitle: string;
  image: string | null;
  tagline: string; // under the picture
  moves: { name: string; icon: SymbolName; value: string; describe: string }[];
  footer: [string, string][]; // weakness, resistance, record
  description: string | null;
  rarity: string;
  golden: boolean;
  back: {
    title: string; // top right, "Fighter file"
    record: [number | string, string, string][]; // big numbers: value, label, colour
    facts: [string, string][];
    recentTitle: string;
    recent: { result: "W" | "L"; who: string; meta: string }[];
    empty: string; // when there's nothing recent
    sheetTitle: string;
    sheet: { label: string; value: string; fill: number }[]; // fill 0-1
  };
}

const DESIGN_WIDTH = 320; // px the card was designed at
const PHOTO_HEIGHT = 140; // design px

/** Long names shrink so they fit next to the Elo instead of being cut off. */
const nameSize = (name: string) => (name.length <= 15 ? 17 : name.length <= 19 ? 15 : 13);

/** Design pixels -> a share of the card's width, so the card scales as a whole. */
const u = (px: number) => `${((px / DESIGN_WIDTH) * 100).toFixed(3)}cqw`;

const GOLD_FRAME = "linear-gradient(145deg, #b8860b, #ffd700 30%, #fff3a0 50%, #ffd700 70%, #b8860b)";

interface Props {
  content: CardContent;
  foil?: boolean; // a shiny card, earned with an underdog call
  still?: boolean; // a thumbnail: doesn't flip or take the keyboard
  gold?: boolean; // the champions' gold card, for someone who isn't one (a Legendary pull)
}

const FOIL_FRAME = "linear-gradient(115deg, #ff4ecd, #ffd23f, #3cf0be, #4696ff, #b44dff, #ff4ecd) 0 0 / 300% 300%";

/** A fighter's card: type from their style cluster, Elo as HP, two moves from their stats. */
export function cardOf({ fighter, cluster, stat, recent, gold }: { fighter: PredictorFighter; cluster?: Cluster; stat: (key: string) => number; recent: RecentResult[]; gold?: boolean }): CardContent {
  const golden = !!fighter.champion || !!gold;
  const type = (cluster && TYPES[cluster.name]) ?? UNKNOWN;
  const r = fighter.record;
  const hours = stat("ufc_minutes") / 60;
  return {
    name: fighter.name,
    hpLabel: "ELO",
    hp: String(fighter.elo),
    type,
    subtitle: fighter.champion ? `${fighter.champion} Champion` : `${fighter.weight_class}${fighter.rank ? ` · Ranked #${fighter.rank}` : ""}`,
    image: fighter.image?.url ?? null,
    tagline: `Height ${Math.round(stat("height"))} cm · Reach ${Math.round(stat("reach"))} cm · Age ${Math.round(stat("age"))}`,
    moves: type.moves.map((m) => ({ name: m.name, icon: m.icon, value: m.format(stat(m.stat)), describe: m.describe(stat(m.stat)) })),
    footer: [
      ["weakness", `finished ${pct(stat("finished_rate"))}`],
      ["resistance", `str. def ${pct(stat("str_def"))}`],
      ["record", `${r.wins}-${r.losses}-${r.draws}`],
    ],
    description: cluster?.description ?? null,
    rarity: golden ? "★" : fighter.rank !== null ? "◆" : "●",
    golden,
    back: {
      title: "Fighter file",
      record: [
        [r.wins, "wins", "#51cf66"],
        [r.losses, "losses", "#ff6b6b"],
        [r.draws, "draws", "#adb5bd"],
      ],
      facts: [
        ["UFC fights", String(Math.round(stat("ufc_fights")))],
        ["Cage time", hours >= 1 ? `${hours.toFixed(1)} h` : `${Math.round(stat("ufc_minutes"))} min`],
        ["Win streak", String(Math.round(stat("win_streak")))],
        ["Last fight", fighter.last_fight.slice(0, 7)],
      ],
      recentTitle: "Recent form",
      recent: recent.map((f) => ({ result: f.result, who: f.opponent, meta: `${f.method} · ${f.year}` })),
      empty: "No decisive UFC fights yet.",
      sheetTitle: "Stat sheet",
      sheet: STAT_SHEET.map(([key, label, fmt, full]) => ({ label, value: fmt(stat(key)), fill: Math.min(1, stat(key) / full) })),
    },
  };
}

export function TradingCard({ content: c, foil, still }: Props) {
  const golden = c.golden;
  // Half-turns so far: the card always keeps rotating the same way (0 -> 180 -> 360 ...).
  const [turns, setTurns] = useState(0);
  const flipped = turns % 2 === 1;
  const type = c.type;
  const initials = c.name.split(" ").map((w) => w[0]).slice(0, 2).join("");

  const frame = {
    borderRadius: u(18),
    padding: u(10),
    background: foil ? FOIL_FRAME : golden ? GOLD_FRAME : type.frame,
    boxShadow: "0 10px 30px rgba(0,0,0,0.45)",
  };
  const flip = () => setTurns((t) => t + 1);
  // Foil shine follows the mouse: position as CSS variables, set directly (no re-render).
  const track = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 100;
    e.currentTarget.style.setProperty("--mx", `${x}%`);
    e.currentTarget.style.setProperty("--my", `${y}%`);
  };
  // Alternate class names so the lift + glint animations restart on every flip.
  const lift = turns === 0 ? "" : turns % 2 ? " lift-a" : " lift-b";

  return (
    // The card is a size container: everything inside is sized in units of its width (u()),
    // so it scales like an image and the layout is identical on every screen and browser.
    <Box w="100%" maw={DESIGN_WIDTH} mx="auto" style={{ containerType: "inline-size", perspective: u(1400) }}>
      <Box className={`flip-lift${lift}`} style={{ aspectRatio: "63 / 88", position: "relative" }}>
      <Box
        role={still ? undefined : "button"}
        tabIndex={still ? undefined : 0}
        aria-pressed={still ? undefined : flipped}
        aria-label={still ? undefined : `${c.name}: flip card for more stats`}
        onClick={still ? undefined : flip}
        onPointerMove={still ? undefined : track}
        onKeyDown={(e) => {
          if (!still && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            flip();
          }
        }}
        className="flip-card"
        data-still={still || undefined}
        style={{ transform: `rotateY(${turns * 180}deg)` }}
      >
      <Box className={`flip-face${foil ? " foil-frame" : ""}`} style={frame}>
        <Box className="hover-shine" />
        <Stack
          gap={u(6)}
          h="100%"
          pos="relative"
          style={{
            borderRadius: u(10),
            padding: `${u(8)} ${u(10)}`,
            overflow: "hidden",
            color: "#1a1b1e",
            background: golden ? CHAMPION_FACE : type.face,
          }}
        >
          {/* Champions shimmer; everyone else gets a still sheen so the face isn't flat. */}
          <Box className={golden ? "holo" : "sheen"} pos="absolute" inset={0} style={{ pointerEvents: "none" }} />
          {foil && <Box className="foil" pos="absolute" inset={0} style={{ pointerEvents: "none" }} />}

          {/* Header: name, then "HP" (Elo) and the type icon */}
          <Group justify="space-between" wrap="nowrap" gap={u(4)}>
            <Text fw={800} fz={u(nameSize(c.name))} lh={1.1} lineClamp={1}>
              {c.name}
            </Text>
            <Group gap={u(4)} wrap="nowrap">
              <Text fz={u(9)} fw={700}>{c.hpLabel}</Text>
              <Text fw={800} fz={u(17)}>{c.hp}</Text>
              <Box style={{ width: u(24), height: u(24), borderRadius: "50%", border: `${u(1.5)} solid rgba(0,0,0,0.55)`, display: "grid", placeItems: "center" }}>
                <CardSymbol name={type.icon} size={u(14)} stroke={2} />
              </Box>
            </Group>
          </Group>
          <Text fz={u(10)} fw={600} mt={u(-6)} lineClamp={1} style={{ opacity: 0.8 }}>
            {type.label} type · {c.subtitle}
          </Text>

          {/* Picture window */}
          <Box
            style={{
              height: u(PHOTO_HEIGHT),
              flexShrink: 0,
              border: `${u(3)} solid rgba(255,255,255,0.9)`,
              borderRadius: u(3),
              boxShadow: `0 ${u(2)} ${u(6)} rgba(0,0,0,0.3)`,
              background: "#2b2b2b",
              overflow: "hidden",
              position: "relative",
            }}
          >
            {/* Behind the photo: the UFC's headshots have no background of their own. */}
            <CardBackdrop light={type.light} golden={golden} country={c.country} />
            {c.image ? (
              <img src={c.image} alt={c.name} style={{ position: "relative", width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 22%" }} />
            ) : (
              <Box h="100%" pos="relative" style={{ display: "grid", placeItems: "center", color: "#ddd", fontSize: u(48), fontWeight: 800 }}>
                {initials}
              </Box>
            )}
          </Box>
          <Text fz={u(9)} fs="italic" ta="center" lineClamp={1} style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.6), transparent)" }}>
            {c.tagline}
          </Text>

          {/* Two signature moves, stat as the damage */}
          <Stack gap={u(4)}>
            {c.moves.map((move) => (
              <Box key={move.name} style={{ borderBottom: "1px solid rgba(0,0,0,0.2)", paddingBottom: u(3) }}>
                <Group justify="space-between" wrap="nowrap">
                  <Group gap={u(6)} wrap="nowrap">
                    <CardSymbol name={move.icon} size={u(15)} stroke={2.2} style={{ flex: "none", opacity: 0.8 }} />
                    <Text fw={800} fz={u(14)} lineClamp={1}>
                      {move.name}
                    </Text>
                  </Group>
                  <Text fw={800} fz={u(20)}>
                    {move.value}
                  </Text>
                </Group>
                <Text fz={u(10)} lineClamp={1} style={{ opacity: 0.85 }}>
                  {move.describe}
                </Text>
              </Box>
            ))}
          </Stack>

          {/* Weakness / resistance / record, like the bottom row of a card */}
          <Group justify="space-between" gap={u(4)} wrap="nowrap">
            {c.footer.map(([label, value]) => (
              <Footer key={label} label={label} value={value} />
            ))}
          </Group>
          {c.description && (
            <Text fz={u(9)} fs="italic" lh={1.2} lineClamp={2} style={{ border: "1px solid rgba(0,0,0,0.35)", borderRadius: u(4), padding: `${u(2)} ${u(6)}`, background: "rgba(255,255,255,0.35)" }}>
              {c.description}
            </Text>
          )}
          <Group justify="space-between" mt="auto">
            <Text fz={u(9)} fw={700}>UFC Embedded</Text>
            {!still && <Text fz={u(9)} fw={700} className="flip-hint" style={{ opacity: 0.7 }}>↻ tap to flip</Text>}
            <Text fz={u(11)} fw={800}>{c.rarity}</Text>
          </Group>
        </Stack>
      </Box>
      <Box className="flip-face flip-back" style={frame}>
        <BackFace c={c} />
      </Box>
      </Box>
      </Box>
    </Box>
  );
}

/** A retired fighter's card (no predictor data): the same card, from their UFC career alone.
 * ``stat`` gives the card's career stats (the stat sheet's keys), from their fight statistics;
 * the peak Elo stands where the current one would. */
export function legendCardOf({
  name,
  image,
  record,
  division,
  peakElo,
  titleWins,
  gold,
  cluster,
  stat,
  finished,
  tagline,
  facts,
  recent,
}: {
  name: string;
  image: string | null;
  record: { wins: number; losses: number; draws: number };
  division: string;
  peakElo: number;
  titleWins: number;
  gold?: boolean; // gold or not, whatever the titles (packs: Legendary cards only)
  cluster?: Cluster;
  stat: (key: string) => number;
  finished: number; // share of UFC fights they lost by KO or submission
  tagline: string;
  facts: [string, string][];
  recent: RecentResult[];
}): CardContent {
  const golden = gold ?? titleWins > 0;
  const type = (cluster && TYPES[cluster.name]) ?? UNKNOWN;
  return {
    name,
    hpLabel: "PEAK",
    hp: String(peakElo),
    type,
    subtitle: titleWins > 0 ? `Former ${division} Champion` : `Former UFC ${division}`,
    image,
    tagline,
    moves: type.moves.map((m) => ({ name: m.name, icon: m.icon, value: m.format(stat(m.stat)), describe: m.describe(stat(m.stat)) })),
    footer: [
      ["weakness", `finished ${pct(finished)}`],
      ["resistance", `str. def ${pct(stat("str_def"))}`],
      ["record", `${record.wins}-${record.losses}-${record.draws}`],
    ],
    description: cluster?.description ?? null,
    rarity: golden ? "★" : titleWins > 0 ? "◆" : "●",
    golden,
    back: {
      title: "Fighter file",
      record: [
        [record.wins, "wins", "#51cf66"],
        [record.losses, "losses", "#ff6b6b"],
        [record.draws, "draws", "#adb5bd"],
      ],
      facts,
      recentTitle: "Last UFC fights",
      recent: recent.map((f) => ({ result: f.result, who: f.opponent, meta: `${f.method} · ${f.year}` })),
      empty: "No decisive UFC fights.",
      sheetTitle: "Stat sheet",
      sheet: STAT_SHEET.map(([key, label, fmt, full]) => ({ label, value: fmt(stat(key)), fill: Math.min(1, stat(key) / full) })),
    },
  };
}

const STAT_SHEET: [string, string, (v: number) => string, number][] = [
  // feature, label, format, value that fills the bar
  ["slpm", "Strikes landed / min", (v) => v.toFixed(2), 8],
  ["sapm", "Strikes absorbed / min", (v) => v.toFixed(2), 8],
  ["str_acc", "Striking accuracy", pct, 1],
  ["str_def", "Strike defence", pct, 1],
  ["td15", "Takedowns / 15 min", (v) => v.toFixed(2), 6],
  ["td_def", "Takedown defence", pct, 1],
  ["sub15", "Sub attempts / 15 min", (v) => v.toFixed(2), 3],
  ["ctrl_share", "Control time", pct, 0.6],
  ["kd15", "Knockdowns / 15 min", (v) => v.toFixed(2), 2],
];

/** The back of the card: full record, recent form and a stat sheet. */
function BackFace({ c }: { c: CardContent }) {
  const { golden, type, back } = c;
  return (
    <Stack
      gap={u(5)}
      h="100%"
      style={{
        borderRadius: u(10),
        padding: `${u(9)} ${u(11)}`,
        overflow: "hidden",
        color: "#f1f3f5",
        background: golden
          ? "linear-gradient(165deg, #3d3000 0%, #6b5200 55%, #b8860b 130%)"
          : `linear-gradient(165deg, #1b1c22 0%, #24252d 55%, ${type.color} 160%)`,
      }}
      pos="relative"
    >
      {golden && <Box className="holo holo-dark" pos="absolute" inset={0} style={{ pointerEvents: "none" }} />}
      <Group justify="space-between" wrap="nowrap">
        <Text fw={800} fz={u(15)} lineClamp={1}>
          {c.name}
        </Text>
        <Text fz={u(9)} fw={700} tt="uppercase" style={{ opacity: 0.6, letterSpacing: "0.08em" }}>
          {back.title}
        </Text>
      </Group>

      {/* Record, big */}
      <Group justify="center" gap={u(14)}>
        {back.record.map(([n, label, color]) => (
          <Stack key={label as string} gap={0} align="center">
            <Text fw={800} fz={u(24)} lh={1} c={color as string}>
              {n}
            </Text>
            <Text fz={u(8)} tt="uppercase" style={{ opacity: 0.6 }}>
              {label}
            </Text>
          </Stack>
        ))}
      </Group>

      <Group justify="space-between" gap={u(4)} wrap="nowrap">
        {back.facts.map(([label, value]) => (
          <Stack key={label} gap={0} align="center" style={{ flex: 1 }}>
            <Text fw={700} fz={u(11)}>
              {value}
            </Text>
            <Text fz={u(7.5)} tt="uppercase" style={{ opacity: 0.6 }} lineClamp={1}>
              {label}
            </Text>
          </Stack>
        ))}
      </Group>

      {/* Recent form */}
      <Box>
        <Text fz={u(9)} fw={700} tt="uppercase" mb={u(3)} style={{ opacity: 0.6, letterSpacing: "0.08em" }}>
          {back.recentTitle}
        </Text>
        <Stack gap={u(2)}>
          {back.recent.length ? (
            back.recent.map((f, i) => (
              <Group key={`${f.who}-${i}`} gap={u(6)} wrap="nowrap">
                <Box
                  style={{
                    width: u(16),
                    flexShrink: 0,
                    textAlign: "center",
                    borderRadius: u(3),
                    fontSize: u(9),
                    fontWeight: 800,
                    color: "#1a1b1e",
                    background: f.result === "W" ? "#51cf66" : "#ff6b6b",
                  }}
                >
                  {f.result}
                </Box>
                <Text fz={u(10)} lineClamp={1} style={{ flex: 1 }}>
                  {f.who}
                </Text>
                <Text fz={u(9)} style={{ opacity: 0.65, whiteSpace: "nowrap" }}>
                  {f.meta}
                </Text>
              </Group>
            ))
          ) : (
            <Text fz={u(10)} style={{ opacity: 0.6 }}>
              {back.empty}
            </Text>
          )}
        </Stack>
      </Box>

      {/* Stat sheet with small bars */}
      <Box>
        <Text fz={u(9)} fw={700} tt="uppercase" mb={u(3)} style={{ opacity: 0.6, letterSpacing: "0.08em" }}>
          {back.sheetTitle}
        </Text>
        <Stack gap={u(1.5)}>
          {back.sheet.map(({ label, value, fill }) => (
            <Group key={label} gap={u(6)} wrap="nowrap">
              <Text fz={u(9.5)} style={{ width: "46%", flexShrink: 0 }} lineClamp={1}>
                {label}
              </Text>
              <Box style={{ flex: 1, height: u(5), borderRadius: u(3), background: "rgba(255,255,255,0.12)" }}>
                <Box
                  style={{
                    width: `${fill * 100}%`,
                    height: "100%",
                    borderRadius: u(3),
                    background: golden ? "#ffd43b" : type.light,
                  }}
                />
              </Box>
              <Text fz={u(9.5)} fw={700} style={{ width: u(38), textAlign: "right" }}>
                {value}
              </Text>
            </Group>
          ))}
        </Stack>
      </Box>

      <Group justify="space-between" mt="auto">
        <Text fz={u(9)} fw={700} style={{ opacity: 0.7 }}>
          UFC Embedded
        </Text>
        <Text fz={u(9)} fw={700} style={{ opacity: 0.7 }}>
          ↻ tap to flip back
        </Text>
        <Text fz={u(11)} fw={800}>
          {c.rarity}
        </Text>
      </Group>
    </Stack>
  );
}

function Footer({ label, value }: { label: string; value: string }) {
  return (
    <Stack gap={0} align="center">
      <Text fz={u(8)} fw={700} tt="uppercase" style={{ opacity: 0.75 }}>
        {label}
      </Text>
      <Text fz={u(10)} fw={700}>
        {value}
      </Text>
    </Stack>
  );
}
