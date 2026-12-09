// Report or block a player, from their page: a small "more" menu beside the friend button.
// A report goes to the admin (who can give them a neutral name); a block is private: no
// friendship either way, and they show to you as "Blocked player" (backend/supabase.ts).

import { ActionIcon, Button, Group, Menu, Modal, Radio, Stack, Text, Textarea } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useAuth } from "../../auth/AuthProvider";
import type { ReportReason } from "../../backend/types";

const REASONS: { value: ReportReason; label: string }[] = [
  { value: "offensive_name", label: "Offensive name" },
  { value: "cheating", label: "Cheating" },
  { value: "spam", label: "Spam" },
  { value: "other", label: "Something else" },
];

const dots = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);

export function PlayerSafety({ userId, displayName }: { userId: string; displayName: string }) {
  const { backend, user } = useAuth();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<"report" | "block" | null>(null);
  const [reason, setReason] = useState<ReportReason>("offensive_name");
  const [note, setNote] = useState("");
  const [reported, setReported] = useState(false);

  const blocked = useQuery({
    queryKey: ["safety", "blocked"],
    queryFn: () => backend!.safety.blocked(),
    enabled: !!backend && !!user,
  });
  const isBlocked = !!blocked.data?.some((b) => b.userId === userId);
  const report = useMutation({
    mutationFn: () => backend!.safety.report(userId, reason, note),
    onSuccess: () => setReported(true),
  });
  const block = useMutation({
    mutationFn: () => (isBlocked ? backend!.safety.unblock(userId) : backend!.safety.block(userId)),
    onSuccess: async () => {
      setDialog(null);
      // Every list with names changes (they show as "Blocked player", or not any more).
      await client.invalidateQueries();
    },
  });
  if (!backend || !user) return null;

  const close = () => {
    setDialog(null);
    setReported(false);
    setNote("");
    report.reset();
  };

  return (
    <>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" aria-label={`More about ${displayName}`}>
            {dots}
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item onClick={() => setDialog("report")}>Report {displayName}</Menu.Item>
          <Menu.Item color={isBlocked ? undefined : "red"} onClick={() => (isBlocked ? block.mutate() : setDialog("block"))}>
            {isBlocked ? `Unblock ${displayName}` : `Block ${displayName}`}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>

      <Modal opened={dialog === "report"} onClose={close} title={`Report ${displayName}`} centered>
        {reported ? (
          <Stack>
            <Text size="sm">Thanks. We'll look at it, and change their name or remove them if they broke the rules.</Text>
            <Group justify="flex-end">
              <Button onClick={close}>Done</Button>
            </Group>
          </Stack>
        ) : (
          <Stack>
            <Radio.Group value={reason} onChange={(v) => setReason(v as ReportReason)} label="What's wrong?">
              <Stack gap={8} mt={6}>
                {REASONS.map((r) => (
                  <Radio key={r.value} value={r.value} label={r.label} />
                ))}
              </Stack>
            </Radio.Group>
            <Textarea label="Anything to add? (optional)" value={note} onChange={(e) => setNote(e.currentTarget.value)} maxLength={500} autosize minRows={2} />
            {report.error && (
              <Text size="sm" c="red">
                {report.error.message}
              </Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>
                Cancel
              </Button>
              <Button onClick={() => report.mutate()} loading={report.isPending}>
                Send report
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      <Modal opened={dialog === "block"} onClose={() => setDialog(null)} title={`Block ${displayName}?`} centered>
        <Stack>
          <Text size="sm">
            You won't see their name anywhere on Pick'em, and you can't be friends. They aren't told. You can unblock them from your
            profile.
          </Text>
          {block.error && (
            <Text size="sm" c="red">
              {block.error.message}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button color="red" onClick={() => block.mutate()} loading={block.isPending}>
              Block
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
