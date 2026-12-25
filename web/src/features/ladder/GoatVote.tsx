// "Who's the GOAT?": the fans' vote on the Elo page, next to what Elo says. Everyone sees the top
// five; players vote for one fighter and can change or take back their vote any time
// (supabase/migrations/*_goat_vote.sql: who voted for whom stays private).

import { Anchor, Avatar, Button, Group, Paper, Select, Stack, Text } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../../auth/AuthProvider";
import { SignInModal } from "../../auth/SignInModal";
import { GOLD } from "../style-map/model";
import type { AllTimeRow } from "./ladder";

const TOP = 5;

/** A goat, side on, like the goat emoji (white, tan horn, grey hooves) but drawn here. */
function GoatIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
      <g fill="#c9ccd1">
        <rect x="8.6" y="14" width="1.5" height="6" rx=".6" />
        <rect x="10.6" y="14" width="1.5" height="6.2" rx=".6" />
        <rect x="16" y="14" width="1.5" height="6" rx=".6" />
        <rect x="18" y="14" width="1.5" height="6.2" rx=".6" />
      </g>
      <g fill="#6b6f76">
        <rect x="8.6" y="19.2" width="1.5" height="1.1" rx=".3" />
        <rect x="10.6" y="19.4" width="1.5" height="1.1" rx=".3" />
        <rect x="16" y="19.2" width="1.5" height="1.1" rx=".3" />
        <rect x="18" y="19.4" width="1.5" height="1.1" rx=".3" />
      </g>
      <path d="M19.6 9.6c.6-.9 1.3-1.4 2-1.4-.2.9-.7 1.6-1.4 2.1z" fill="#f1f3f5" />
      <path d="M7.6 9.6c.5-.5 1.2-.8 2-.8h8.2c1.4 0 2.5 1.1 2.5 2.5v1.6c0 1.4-1.1 2.5-2.5 2.5H10c-1.3 0-2.4-1-2.5-2.3L6.2 7.4l2.3-1.1z" fill="#f1f3f5" />
      <path d="M8.9 6.6 7.4 4.9c-.5-.5-1.2-.7-1.9-.5l-2.3.8c-.7.2-.9 1.1-.4 1.6l1.6 1.6c.4.4 1 .6 1.6.5l2.9-.5z" fill="#f1f3f5" />
      <path d="M4.4 7.7 3.9 10.2l1.6-1.9z" fill="#dee2e6" />
      <path d="M7 4.6c.3-1.7 1.8-2.9 3.6-2.7.9.1 1.6.7 1.9 1.4-.9-.4-1.9-.4-2.7 0-.8.4-1.4 1.1-1.6 2z" fill="#c8a165" />
      <path d="M7.8 5.6l2.4.4-1.7 1.1z" fill="#dee2e6" />
      <circle cx="5.6" cy="5.6" r=".55" fill="#25262b" />
    </svg>
  );
}

export function GoatVote({ fighters }: { fighters: AllTimeRow[] }) {
  const { enabled, backend, user, profile } = useAuth();
  const client = useQueryClient();
  const [signingIn, setSigningIn] = useState(false);
  const byId = useMemo(() => new Map(fighters.map((f) => [f.id, f])), [fighters]);
  // Best peak Elo first, so the usual suspects are at the top of the list.
  const options = useMemo(() => fighters.map((f) => ({ value: f.id, label: f.name })), [fighters]);

  const results = useQuery({
    queryKey: ["goat", "results"],
    queryFn: () => backend!.goat.results(TOP),
    enabled: !!backend,
    staleTime: 60_000,
    retry: 1,
  });
  const mine = useQuery({
    queryKey: ["goat", "mine", user?.id],
    queryFn: () => backend!.goat.mine(),
    enabled: !!backend && !!user && !!profile,
  });
  const vote = useMutation({
    mutationFn: (fighter: string | null) => backend!.goat.vote(fighter),
    onSuccess: () => client.invalidateQueries({ queryKey: ["goat"] }),
  });

  if (!enabled || !backend) return null;
  const total = results.data?.total ?? 0;
  const top = results.data?.top ?? [];
  const myVote = vote.isPending ? vote.variables : (mine.data ?? null);

  return (
    <Paper withBorder radius="md" p="md">
      <Group justify="space-between" align="baseline" mb={8}>
        <Group gap={6} align="center" wrap="nowrap">
          <GoatIcon />
          <Text fw={800}>Who&apos;s the GOAT?</Text>
        </Group>
        <Text size="xs" c="dimmed">
          Fan vote · {total} {total === 1 ? "vote" : "votes"}
        </Text>
      </Group>

      {top.length ? (
        <Stack gap={8}>
          {top.map((r, i) => {
            const f = byId.get(r.fighter);
            const share = total ? r.votes / total : 0;
            const yours = r.fighter === myVote;
            return (
              <Group key={r.fighter} gap={10} wrap="nowrap">
                <Text size="sm" c="dimmed" fw={700} w={14} ta="right">
                  {i + 1}
                </Text>
                <Avatar src={f?.image?.url} size={36} radius="xl" color="gray" style={{ border: yours ? `2px solid ${GOLD}` : undefined }}>
                  {(f?.name ?? r.fighter).slice(0, 1).toUpperCase()}
                </Avatar>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Group justify="space-between" gap={6} wrap="nowrap">
                    <Anchor component={Link} to={`/fighters/${r.fighter}/`} size="sm" fw={600} c="inherit" truncate>
                      {f?.name ?? r.fighter}
                    </Anchor>
                    <Text size="sm" fw={700} style={{ fontVariantNumeric: "tabular-nums" }}>
                      {Math.round(share * 100)}%
                    </Text>
                  </Group>
                </div>
              </Group>
            );
          })}
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          {results.isError ? "Couldn't load the vote right now." : results.isPending ? "Loading…" : "No votes yet: be the first."}
        </Text>
      )}

      <div style={{ marginTop: 14 }}>
        {!user ? (
          <Button fullWidth size="xs" variant="light" color="red" onClick={() => setSigningIn(true)}>
            Sign in to vote
          </Button>
        ) : !profile ? (
          <Text size="xs" c="dimmed">
            Choose a player name in{" "}
            <Anchor component={Link} to="/pickem" size="xs">
              Pick&apos;em
            </Anchor>{" "}
            to vote.
          </Text>
        ) : (
          <Select
            size="xs"
            searchable
            clearable
            limit={50}
            data={options}
            value={myVote}
            onChange={(v) => vote.mutate(v)}
            placeholder="Your GOAT: pick any UFC fighter"
            aria-label="Your vote for the greatest of all time"
            nothingFoundMessage="No UFC fighter by that name"
            disabled={vote.isPending}
          />
        )}
        {vote.isError && (
          <Text size="xs" c="red" mt={4}>
            {vote.error.message}
          </Text>
        )}
      </div>
      <SignInModal opened={signingIn} onClose={() => setSigningIn(false)} />
    </Paper>
  );
}
