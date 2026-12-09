// Players reported by others, for the admin: each open report with the player's name (now and
// when reported), why, and who reported it. "Rename" gives the player a neutral name and closes
// their reports; "Dismiss" closes this one. Shown only while there are open reports.

import { Anchor, Badge, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { useAuth } from "../../auth/AuthProvider";
import type { ReportReason } from "../../backend/types";
import { playerPath } from "../pickem/Leagues";

const REASON: Record<ReportReason, string> = {
  offensive_name: "offensive name",
  cheating: "cheating",
  spam: "spam",
  other: "other",
};

export function Reports() {
  const { backend } = useAuth();
  const client = useQueryClient();
  const reports = useQuery({ queryKey: ["admin", "reports"], queryFn: () => backend!.admin.reports(), enabled: !!backend });
  const done = () => client.invalidateQueries({ queryKey: ["admin"] });
  const rename = useMutation({ mutationFn: (player: string) => backend!.admin.renamePlayer(player), onSuccess: done });
  const dismiss = useMutation({ mutationFn: (id: number) => backend!.admin.resolveReport(id), onSuccess: done });
  if (!reports.data?.length) return null;

  return (
    <Paper p="md" radius="md" className="pickem-board" style={{ borderColor: "var(--mantine-color-red-8)" }}>
      <Title order={4} mb="sm">
        Reports <Badge color="red" variant="filled" ml={4}>{reports.data.length}</Badge>
      </Title>
      <Stack gap={12}>
        {reports.data.map((r) => (
          <Group key={r.id} justify="space-between" wrap="nowrap" align="flex-start" gap="sm">
            <div style={{ minWidth: 0 }}>
              <Group gap={6} wrap="nowrap">
                <Anchor component={Link} to={playerPath(r.playerName)} fw={700} truncate>
                  {r.playerName}
                </Anchor>
                <Badge size="xs" variant="light" color="red">
                  {REASON[r.reason]}
                </Badge>
                {r.openReports > 1 && (
                  <Badge size="xs" variant="outline" color="gray">
                    {r.openReports} open
                  </Badge>
                )}
              </Group>
              {r.note && (
                <Text size="sm" mt={2}>
                  “{r.note}”
                </Text>
              )}
              <Text size="xs" c="dimmed" mt={2}>
                by {r.reporterName} · {new Date(r.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {r.reportedName !== r.playerName && ` · was called ${r.reportedName}`}
              </Text>
            </div>
            <Group gap={6} wrap="nowrap">
              <Button size="compact-sm" color="red" variant="light" loading={rename.isPending && rename.variables === r.playerId} onClick={() => rename.mutate(r.playerId)}>
                Rename
              </Button>
              <Button size="compact-sm" variant="default" loading={dismiss.isPending && dismiss.variables === r.id} onClick={() => dismiss.mutate(r.id)}>
                Dismiss
              </Button>
            </Group>
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}
