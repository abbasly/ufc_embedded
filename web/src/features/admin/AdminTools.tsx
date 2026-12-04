// The admin's quick tools: picking for a player who can't get to it, and the pick reminder. The
// database and the email function check that you're an admin; this only asks.

import { Badge, Button, Group, Modal, Paper, Select, SegmentedControl, Stack, Table, Text, Title } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useAuth } from "../../auth/AuthProvider";
import type { AdminCardPick, AdminUser, Method, PickemEvent } from "../../backend";

const METHODS: { value: Method; label: string }[] = [
  { value: "KO/TKO", label: "KO/TKO" },
  { value: "SUB", label: "Submission" },
  { value: "DEC", label: "Decision" },
];
const methodName = (m: Method | null) => (m ? (METHODS.find((x) => x.value === m)?.label ?? m) : "no method");
const nameOf = (b: AdminCardPick, id: string | null) => (id === b.fighterA ? b.aName : id === b.fighterB ? b.bName : (id ?? ""));
const lockTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The cards whose picks are still open, soonest first. */
function useOpenCards() {
  const { backend } = useAuth();
  return useQuery({
    queryKey: ["admin", "open-cards"],
    queryFn: async () => (await backend!.pickem.events()).filter((e) => Date.parse(e.locksAt) > Date.now()).sort((a, b) => a.locksAt.localeCompare(b.locksAt)),
    enabled: !!backend,
  });
}

export function AdminTools({ users }: { users: AdminUser[] }) {
  const cards = useOpenCards();
  return (
    <Stack gap="lg">
      <PickForPlayer users={users} cards={cards.data ?? []} />
      <Reminder />
    </Stack>
  );
}

// --- Pick for a player -------------------------------------------------------------------------

function PickForPlayer({ users, cards }: { users: AdminUser[]; cards: PickemEvent[] }) {
  const { backend } = useAuth();
  const queries = useQueryClient();
  const [player, setPlayer] = useState<string | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const eventId = card ?? cards[0]?.id ?? null;
  const picks = useQuery({
    queryKey: ["admin", "card-picks", player, eventId],
    queryFn: () => backend!.admin.cardPicks(player!, eventId!),
    enabled: !!backend && !!player && !!eventId,
  });
  const [done, setDone] = useState<string | null>(null);
  const fill = useMutation({
    mutationFn: (pick?: { boutId: string; winner?: string; method?: Method | null } | "random") =>
      pick === "random" ? backend!.admin.pickRandom(player!, eventId!) : backend!.admin.pick(player!, eventId!, pick),
    onSuccess: (added) => {
      setDone(added ? `${added} pick${added === 1 ? "" : "s"} added.` : "Nothing to add: those fights were already picked.");
      void queries.invalidateQueries({ queryKey: ["admin"] });
    },
  });

  const rows = picks.data ?? [];
  const missing = rows.filter((r) => !r.winner);
  const fillable = missing.filter((r) => r.modelWinner).length;
  const options = users
    .filter((u) => u.displayName && u.displayName !== "the_model")
    .sort((a, b) => a.displayName!.localeCompare(b.displayName!))
    .map((u) => ({ value: u.userId, label: `${u.displayName} · ${u.picks} picks` }));
  const who = users.find((u) => u.userId === player)?.displayName;

  return (
    <Paper p="md" radius="md" className="pickem-board">
      <Title order={4} mb={4}>
        Pick for a player
      </Title>
      <Text size="sm" c="dimmed" mb="sm">
        Fills only fights they haven't picked, and only until the card locks. Each fill shows in Recent changes.
      </Text>
      <Group gap="sm" align="flex-end" mb="sm">
        <Select label="Player" placeholder="Search a name" searchable data={options} value={player} onChange={(v) => (setPlayer(v), setDone(null))} w={260} />
        <Select
          label="Card"
          data={cards.map((c) => ({ value: c.id, label: `${c.name} · locks ${lockTime(c.locksAt)}` }))}
          value={eventId}
          onChange={(v) => (setCard(v), setDone(null))}
          w={360}
          allowDeselect={false}
        />
        {player && rows.length > 0 && (
          <>
            <Button color="red" disabled={!fillable} loading={fill.isPending && fill.variables === undefined} onClick={() => fill.mutate(undefined)}>
              {fillable ? `Fill ${fillable} missing with the model's picks` : "Nothing missing"}
            </Button>
            {missing.length > 0 && (
              <Button variant="light" color="gray" loading={fill.isPending && fill.variables === "random"} disabled={fill.isPending} onClick={() => fill.mutate("random")}>
                Fill {missing.length} randomly
              </Button>
            )}
          </>
        )}
      </Group>
      {(done || fill.error) && (
        <Text size="sm" c={fill.error ? "red.4" : "green.4"} mb="xs">
          {fill.error ? fill.error.message : done}
        </Text>
      )}
      {!cards.length && <Text size="sm" c="dimmed">No card is open for picks right now.</Text>}
      {picks.error && (
        <Text size="sm" c="red.4">
          Couldn't load their picks: {picks.error.message}
        </Text>
      )}
      {player && rows.length > 0 && (
        <>
          <Text size="sm" mb={6}>
            <b>{who}</b> has picked {rows.length - missing.length} of {rows.length} fights.
          </Text>
          <Table striped withRowBorders={false} fz="sm" verticalSpacing={6}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Fight</Table.Th>
                <Table.Th>Their pick</Table.Th>
                <Table.Th>Model's pick</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r) => (
                <PickRow key={r.boutId} row={r} busy={fill.isPending} onPick={(pick) => fill.mutate({ boutId: r.boutId, ...pick })} />
              ))}
            </Table.Tbody>
          </Table>
        </>
      )}
    </Paper>
  );
}

/** One fight: the player's pick, or (missing) the model's in one click, or one you choose. */
function PickRow({ row, busy, onPick }: { row: AdminCardPick; busy: boolean; onPick: (pick: { winner?: string; method?: Method | null }) => void }) {
  const [choosing, setChoosing] = useState(false);
  const [winner, setWinner] = useState(row.fighterA);
  const [method, setMethod] = useState<Method | null>(null);
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm" span fw={row.position === 1 ? 700 : 500}>
          {row.aName} vs {row.bName}
        </Text>{" "}
        {row.segment !== "main" && (
          <Badge size="xs" variant="light" color="gray">
            prelims
          </Badge>
        )}
      </Table.Td>
      <Table.Td>{row.winner ? <b>{`${nameOf(row, row.winner)} · ${methodName(row.method)}`}</b> : <Text span c="dimmed">not picked</Text>}</Table.Td>
      <Table.Td c="dimmed">{row.modelWinner ? `${nameOf(row, row.modelWinner)} · ${methodName(row.modelMethod)}` : "none"}</Table.Td>
      <Table.Td>
        {!row.winner &&
          (choosing ? (
            <Group gap={6} wrap="nowrap">
              <SegmentedControl
                size="xs"
                value={winner}
                onChange={setWinner}
                data={[
                  { value: row.fighterA, label: row.aName.split(" ").at(-1)! },
                  { value: row.fighterB, label: row.bName.split(" ").at(-1)! },
                ]}
              />
              <Select size="xs" w={120} placeholder="Method" clearable data={METHODS} value={method} onChange={(v) => setMethod(v as Method | null)} />
              <Button size="compact-xs" color="red" disabled={busy} onClick={() => onPick({ winner, method })}>
                Save
              </Button>
            </Group>
          ) : (
            <Group gap={6} wrap="nowrap">
              {row.modelWinner && (
                <Button size="compact-xs" variant="light" disabled={busy} onClick={() => onPick({})}>
                  Model's pick
                </Button>
              )}
              <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setChoosing(true)}>
                Choose…
              </Button>
            </Group>
          ))}
      </Table.Td>
    </Table.Tr>
  );
}

// --- Pick reminder -----------------------------------------------------------------------------

function Reminder() {
  const { backend } = useAuth();
  const check = useQuery({ queryKey: ["admin", "reminder"], queryFn: () => backend!.admin.reminder("check"), enabled: !!backend, retry: false });
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (mode: "test" | "send") => backend!.admin.reminder(mode),
    onSuccess: (r, mode) => {
      setConfirm(false);
      setDone(mode === "test" ? "Test sent: check your inbox." : `Sent to ${r.delivered} of ${r.of} players.`);
      void check.refetch();
    },
  });
  const r = check.data;

  return (
    <Paper p="md" radius="md" className="pickem-board">
      <Group justify="space-between" mb={4}>
        <Title order={4}>Pick reminder</Title>
        <Button size="compact-xs" variant="subtle" color="gray" onClick={() => void check.refetch()} loading={check.isFetching}>
          Refresh
        </Button>
      </Group>
      <Text size="sm" c="dimmed" mb="sm">
        Emails everyone who hasn't picked the whole main card of the next open card. It goes out once per card.
      </Text>
      {check.error && <Text size="sm" c="red.4">{check.error.message}</Text>}
      {r && (
        <Stack gap={8}>
          <Text size="sm">
            <b>{r.name}</b> · picks lock {lockTime(r.locksAt)}
          </Text>
          <Text size="sm">
            {r.already ? (
              <>Sent already, to {r.already.recipients} players ({lockTime(r.already.sentAt)}).</>
            ) : (
              <>
                Would go to <b>{r.recipients}</b> players ({r.nonePicked} haven't picked anything yet). Subject: “{r.subject}”.
                {r.image ? ` Banner: ${r.image}.` : " No banner."}
              </>
            )}
          </Text>
          <Group gap="sm">
            <Button variant="light" loading={run.isPending && run.variables === "test"} disabled={run.isPending} onClick={() => run.mutate("test")}>
              Send me a test
            </Button>
            <Button color="red" disabled={!!r.already || !r.recipients || run.isPending} onClick={() => setConfirm(true)}>
              Send to {r.recipients ?? 0} players
            </Button>
          </Group>
          {(done || run.error) && (
            <Text size="sm" c={run.error ? "red.4" : "green.4"}>
              {run.error ? run.error.message : done}
            </Text>
          )}
        </Stack>
      )}
      <Modal opened={confirm} onClose={() => setConfirm(false)} title="Send the pick reminder?" centered>
        <Text size="sm" mb="md">
          This emails <b>{r?.recipients}</b> players about {r?.name}. It can only go out once for this card.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setConfirm(false)}>
            Cancel
          </Button>
          <Button color="red" loading={run.isPending} onClick={() => run.mutate("send")}>
            Send
          </Button>
        </Group>
      </Modal>
    </Paper>
  );
}
