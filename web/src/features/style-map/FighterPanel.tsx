import { ActionIcon, Anchor, Avatar, Box, CloseButton, Group, Modal, SegmentedControl, Stack, Text, Title, Tooltip, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { Link } from "react-router-dom";

import type { Fighter, Neighbour, StyleMapData } from "../../data/types";
import { Flag } from "../../components/Flag";
import { RecordText } from "../../components/RecordText";
import { countryOf } from "../../data/countries";
import { matchBar } from "../../data/styleMap";
import { useFighterPage } from "../seo/FighterPageLink";
import { styleStatGroups } from "../seo/content";
import { StyleRadar } from "../seo/StyleRadar";
import { styleBlurb } from "./copy";
import { GOLD, type Scope, colorOfGroup } from "./model";
import { isMouse } from "../../components/pointer";

interface Props {
  data: StyleMapData;
  fighter: Fighter | null;
  onSelect: (id: string | null) => void;
  neighbours: Neighbour[];
  scope: Scope;
  onScope: (scope: Scope) => void;
  focusId: string | null; // the similar fighter being looked at (also lit up on the map)
  onFocus: (id: string | null) => void;
  onShowOnMap?: () => void; // set when the map's top-5 view was closed, to open it again
}

export function FighterPanel(props: Props) {
  const { data, fighter, onSelect } = props;
  if (!fighter) return <StyleOverview data={data} />;

  const byId = new Map(data.fighters.map((f) => [f.id, f]));
  const country = countryOf(fighter.country, data.countries);
  // A champion's division in gold (the site's champion colour) rather than "... champion", which
  // doesn't fit on the line ("Women's Bantamweight champion").
  const division = fighter.champion ? fighter.weight_class : fighter.rank !== null && fighter.rank > 0 ? `${fighter.weight_class} · #${fighter.rank}` : fighter.weight_class;

  // Just who it is: photo, name (to their page), then flag, record, division and rank on one line.
  // The close button sits in the corner, so the name starts at the top.
  const header = (
    <Group wrap="nowrap" align="center" gap={10} pos="relative">
      <FighterAvatar fighter={fighter} size={48} />
      <div style={{ minWidth: 0 }}>
        <Box pr={30}>
          <FighterName fighter={fighter} />
        </Box>
        <Group gap={6} align="center" wrap="wrap" mt={2}>
          <Flag country={country} />
          <RecordText record={fighter.record} legend={false} />
          <Text size="sm" c={fighter.champion ? GOLD : "dimmed"} title={fighter.champion ? `${fighter.weight_class} champion` : undefined}>
            {division}
          </Text>
        </Group>
      </div>
      <CloseButton onClick={() => onSelect(null)} aria-label="Clear selection" pos="absolute" top={-4} right={-6} />
    </Group>
  );

  return (
    <Stack gap="sm">
      {/* The compact header for now, with the radar below doing the talking. To bring the card back:
          <Box maw={230} w="100%" mx="auto"><FighterTradingCard id={fighter.id} fallback={header} /></Box> */}
      {header}

      <SimilarFighters {...props} fighter={fighter} byId={byId} />

      {fighter.image && (
        <Anchor href={fighter.image.credit_url} target="_blank" size="xs" c="dimmed">
          {/* Most photos are the UFC's (ufc_photos.py) or Wikimedia's; a few were added by hand (data/fighter_photos_manual.json). */}
          {fighter.image.credit_url.includes("ufc.com") ? "Photo: UFC" : fighter.image.credit_url.includes("instagram.com") ? "Photo: Instagram" : "Photo: Wikimedia (licence & author)"}
        </Anchor>
      )}
    </Stack>
  );
}

function SimilarFighters(props: Props & { fighter: Fighter; byId: Map<string, Fighter> }) {
  const { data, fighter, byId, neighbours, scope, onScope, focusId, onFocus, onSelect } = props;
  const styleOf = (f: Fighter) => data.clusters.find((c) => c.id === f.cluster)?.name ?? "";
  // The radar: this fighter, with the similar fighter being looked at (or the closest) over it.
  const [pin, setPin] = useState<{ of: string; id: string } | null>(null);
  const pinned = pin?.of === fighter.id && neighbours.some((n) => n.id === pin.id) ? pin.id : null;
  const choose = (id: string) => setPin({ of: fighter.id, id });
  // Hover lights a fighter on the radar and the map, with a mouse only (components/pointer.ts):
  // on a phone a tap compares instead.
  const hover = (e: React.PointerEvent, id: string) => {
    if (isMouse(e)) onFocus(id);
  };
  const compared = byId.get(focusId ?? pinned ?? neighbours[0]?.id ?? "");
  const color = colorOfGroup(styleOf(fighter), "style");
  const page = useFighterPage(fighter.id);
  const [big, setBig] = useState(false); // the radar and the list, large, in a pop-up
  const groups = styleStatGroups(data, fighter);
  const statsOf = (f: Fighter) => styleStatGroups(data, f).flatMap((g) => g.rows);

  return (
    <div>
      <Group justify="space-between" align="center" mt="xs" mb={4} gap="xs">
        <Group gap={6} align="center">
          <Text size="xs" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: "0.06em" }}>
            Most similar fighters
          </Text>
          <Tooltip label="Bigger" withArrow openDelay={300}>
            <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => setBig(true)} aria-label="Show bigger">
              {expandIcon}
            </ActionIcon>
          </Tooltip>
          {props.onShowOnMap && (
            <Anchor component="button" size="xs" onClick={props.onShowOnMap}>
              Show on map
            </Anchor>
          )}
        </Group>
        <SegmentedControl
          size="xs"
          value={scope}
          onChange={(v) => onScope(v as Scope)}
          data={[
            { value: "all", label: "Any division" },
            { value: "division", label: "Same division" },
          ]}
        />
      </Group>
      <div className="lab-radar">
        <StyleRadar groups={groups} color={color} name={fighter.name} compare={compared ? { name: compared.name, stats: statsOf(compared) } : null} />
      </div>
      {/* The same, large: the radar beside the list; hovering a fighter puts them on the radar. */}
      <Modal
        opened={big}
        onClose={() => setBig(false)}
        centered
        size={980}
        radius={3}
        title={`Fighters like ${fighter.name}`}
        transitionProps={{ transition: "pop", duration: 200 }}
        overlayProps={{ backgroundOpacity: 0.65, blur: 2 }}
        classNames={{ content: "lab-big", header: "lab-big", title: "lab-big-title" }}
      >
        <div className="lab-big-grid">
          <StyleRadar groups={groups} color={color} name={fighter.name} compare={compared ? { name: compared.name, stats: statsOf(compared) } : null} />
          <div>
            <ol className="seo-simlist" onPointerLeave={(e) => isMouse(e) && onFocus(null)}>
              {neighbours.map((n, i) => {
                const f = byId.get(n.id);
                if (!f) return null;
                return (
                  <li key={n.id} data-on={(compared?.id === n.id) || undefined} onPointerEnter={(e) => hover(e, n.id)} onClick={() => choose(n.id)}>
                    <span className="seo-sim-place">{i + 1}</span>
                    <FighterAvatar fighter={f} size={34} square />
                    <span className="seo-simlist-who">
                      <span>{f.name}</span>
                      <span>{f.weight_class}</span>
                    </span>
                    <span className="seo-sim-score" style={{ "--style": colorOfGroup(styleOf(f), "style") } as React.CSSProperties}>
                      <b>{n.similarity}</b>
                      <span className="seo-sim-bar" aria-hidden>
                        <span style={{ width: `${matchBar(n.similarity)}%` }} />
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>
            {page && (
              <Anchor component={Link} to={`${page}similar/`} size="sm" mt={12} display="block" onClick={() => setBig(false)}>
                All 10 fighters like {fighter.name.split(" ").at(-1)}, on their page →
              </Anchor>
            )}
          </div>
        </div>
      </Modal>
      {neighbours.length === 0 && (
        <Text size="sm" c="dimmed">
          No one else in {fighter.weight_class} is on the map.
        </Text>
      )}
      <Stack gap={2} className="similar-list" data-focus={focusId ? "" : undefined} onPointerLeave={(e) => isMouse(e) && onFocus(null)}>
        {neighbours.map((n, i) => {
          const f = byId.get(n.id);
          if (!f) return null;
          const color = colorOfGroup(styleOf(f), "style");
          return (
            <Group
              key={n.id}
              className="similar-row"
              data-focused={focusId === n.id ? "" : undefined}
              data-top={compared?.id === n.id ? "" : undefined}
              gap={10}
              wrap="nowrap"
              px={6}
              py={5}
              onPointerEnter={(e) => hover(e, n.id)}
              onClick={() => choose(n.id)}
              style={{ "--style-color": color, cursor: "pointer" } as React.CSSProperties}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <Group gap={10} wrap="nowrap">
                  <Text size="xs" fw={700} c={i === 0 ? color : "dimmed"} w={12} ta="right" style={{ flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                    {i + 1}
                  </Text>
                  <Box pos="relative" style={{ flexShrink: 0 }}>
                    <FighterAvatar fighter={f} size={36} square />
                    <Box pos="absolute" bottom={0} right={0} w={8} h={8} bg={color} />
                  </Box>
                  <div style={{ minWidth: 0 }}>
                    {/* The name: to that fighter on the map (the row itself just compares them). */}
                    <UnstyledButton
                      className="similar-name"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(n.id);
                      }}
                      title={`Show ${f.name} on the map`}
                    >
                      <Text size="sm" fw={600} truncate>
                        {f.champion && "🏆 "}
                        {f.name}
                      </Text>
                    </UnstyledButton>
                    <Text size="xs" c="dimmed" truncate>
                      {scope === "all" ? f.weight_class : `${f.rank !== null && f.rank > 0 ? `#${f.rank} · ` : ""}${styleOf(f)}`}
                    </Text>

                  </div>
                </Group>
              </div>
              <Stack gap={3} align="flex-end" style={{ flexShrink: 0, width: 46 }}>
                <Text size="md" fw={800} c={color} lh={1} style={{ fontVariantNumeric: "tabular-nums" }}>
                  {n.similarity}
                </Text>
                <Box w="100%" h={3} bg="rgba(255,255,255,0.1)">
                  <Box w={`${matchBar(n.similarity)}%`} h="100%" bg={color} />
                </Box>
              </Stack>
            </Group>
          );
        })}
      </Stack>
      {page && (
        <Anchor component={Link} to={`${page}similar/`} size="sm" mt={8} display="block">
          All fighters like {fighter.name.split(" ").at(-1)} →
        </Anchor>
      )}
    </div>
  );
}

/** The name, linking to their fighter page when they have one (a component: the page check is
 * a hook, and the panel returns early for no fighter). */
function FighterName({ fighter }: { fighter: Fighter }) {
  const page = useFighterPage(fighter.id);
  return (
    // Long names a size down, so they fit on one line more often (and wrap tidily when not).
    <Title order={3} fz={fighter.name.length > 17 ? 19 : 22} lh={1.15}>
      {page ? (
        <Anchor component={Link} to={page} inherit c="inherit" underline="hover" title={`${fighter.name}'s fighter page`}>
          {fighter.name}
        </Anchor>
      ) : (
        fighter.name
      )}
    </Title>
  );
}

const expandIcon = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
  </svg>
);

export function FighterAvatar({ fighter, size, square }: { fighter: Fighter; size: number; square?: boolean }) {
  const initials = fighter.name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
  return (
    <Avatar src={fighter.image?.url} alt={fighter.name} size={size} radius={square ? 3 : "xl"} color="red">
      {initials}
    </Avatar>
  );
}

function StyleOverview({ data }: { data: StyleMapData }) {
  const before = data.embedding_check.career_stats;
  const now = data.embedding_check.style_stats;
  return (
    <Stack gap="sm">
      <Title order={4}>Styles</Title>
      <Text size="sm" c="dimmed">
        Click or search a fighter. Drag to rotate, scroll to zoom.
      </Text>
      <Stack gap={4}>
        {data.clusters.map((c) => (
          <Group key={c.id} gap={8} wrap="nowrap" align="baseline">
            <Box w={8} h={8} bg={colorOfGroup(c.name, "style")} style={{ borderRadius: 1, flexShrink: 0, alignSelf: "flex-start", marginTop: 7 }} />
            <Text size="sm" lh={1.35}>
              <b>{c.name}</b>{" "}
              <Text span c="dimmed" size="xs">
                {styleBlurb(c)}
              </Text>
            </Text>
          </Group>
        ))}
      </Stack>
      <Title order={5} mt="xs">
        How similarity works
      </Title>
      <Text size="xs" c="dimmed">
        {data.features.length} stats per fighter (strikes, where they land, takedowns, control,
        subs). The fights themselves teach which stats tell styles apart.
      </Text>
      <Text size="xs" c="dimmed">
        The style match (0 to 99) ranks how close two fighters are among every pair of fighters:
        50 is closer than 94% of pairs, 90 closer than 99.75%. A closest match is usually 80-95.
      </Text>
      {before && now && (
        <Text size="xs" c="dimmed">
          Test: half a fighter's fights find the other half in the top 10{" "}
          <b>{Math.round(now.top10 * 100)}%</b> of the time ({Math.round(before.top10 * 100)}% with
          career averages).
        </Text>
      )}
      <Text size="xs" c="dimmed">
        UFCStats, to {data.source.fights_until}.
      </Text>
    </Stack>
  );
}
