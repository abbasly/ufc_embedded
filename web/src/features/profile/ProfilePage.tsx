// Your profile: display name, picture (a fighter of your choosing), how your picks have gone,
// and the account controls (sign out, delete). Signed-in users only.

import "../pickem/Pickem.css";

import { Anchor, Avatar, Button, Center, Group, Modal, Paper, Select, Stack, Text, TextInput, Title } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../../auth/AuthProvider";
import { PasswordModal } from "../../auth/PasswordModal";
import { PlayerAvatar } from "../../auth/PlayerAvatar";
import { SignInModal } from "../../auth/SignInModal";
import { usePredictor } from "../../data/client";
import type { League } from "../../backend";
import { copyInviteLink } from "../pickem/Leagues";
import { useLeagues, useStandings } from "../pickem/usePickem";
import { NewCards } from "../collection/NewCards";
import { PacksBanner } from "../collection/Packs";
import { FriendsList } from "../friends/FriendsList";
import { EmailSettings } from "./EmailSettings";
import { PlayerRecord } from "./PlayerRecord";
import { LogoLoader, PageLoader } from "../../components/LogoLoader";

const VALID_NAME = /^[A-Za-z0-9_.-]{3,24}$/;

export default function ProfilePage() {
  const { user, profile, profileReady, loading } = useAuth();
  const [signingIn, setSigningIn] = useState(false);

  if (loading || (user && !profileReady)) return <PageLoader />;
  if (!user) {
    return (
      <Center h="50vh">
        <Stack align="center" gap="sm">
          <Text>Sign in to see your profile and your picks.</Text>
          <Button onClick={() => setSigningIn(true)}>Sign in</Button>
          <SignInModal opened={signingIn} onClose={() => setSigningIn(false)} />
        </Stack>
      </Center>
    );
  }
  // No display name yet: the setup prompt (in the header) is open.
  if (!profile) return null;
  return <Own displayName={profile.displayName} />;
}

/** Your own profile, once there's a display name. */
function Own({ displayName }: { displayName: string }) {
  const { profile } = useAuth();
  return (
    <Stack gap="lg" maw={1100} mx="auto" pt={4}>
      <Identity />
      <NewCards />
      <PacksBanner />
      <PlayerRecord userId={profile!.id} displayName={displayName} avatar={profile!.avatar} isMe after={
          <>
            <EmailSettings />
            <BlockedPlayers />
            <Account />
          </>
        }>
        <MyLeagues />
        <FriendsList />
      </PlayerRecord>
    </Stack>
  );
}

/** Picture and name, both editable. */
function Identity() {
  const { user, profile, backend, refreshProfile } = useAuth();
  const client = useQueryClient();
  const { data: predictor } = usePredictor();
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState(profile?.displayName ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Fighters with a photo, for the picture picker.
  const fighters = useMemo(
    () =>
      (predictor?.fighters ?? [])
        .filter((f) => f.image)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((f) => ({ value: f.id, label: f.name })),
    [predictor],
  );
  const photo = useMemo(() => new Map(predictor?.fighters.map((f) => [f.id, f.image?.url])), [predictor]);

  if (!profile || !backend) return null;

  const save = async (changes: { displayName?: string; avatar?: string | null }) => {
    setBusy(true);
    setError(null);
    try {
      await backend.profiles.update(changes);
      await refreshProfile();
      // Names and pictures show on the leaderboards.
      await client.invalidateQueries({ queryKey: ["pickem", "leaderboard"] });
      await client.invalidateQueries({ queryKey: ["leagues", "standings"] });
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper px="lg" py="md" radius="md" className="pickem-board">
      <Group gap="md" wrap="wrap" align="center">
        <PlayerAvatar name={profile.displayName} avatar={profile.avatar} size={64} />
        <Stack gap={4} style={{ flex: 1, minWidth: 220 }}>
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!VALID_NAME.test(name.trim())) return setError("3-24 letters, digits, dots, dashes or underscores.");
                void save({ displayName: name });
              }}
            >
              <Group gap="xs" align="flex-start" wrap="nowrap">
                <TextInput value={name} onChange={(e) => setName(e.currentTarget.value)} error={error} size="sm" style={{ flex: 1 }} data-autofocus />
                <Button type="submit" size="sm" loading={busy}>
                  Save
                </Button>
                <Button size="sm" variant="subtle" color="gray" onClick={() => (setEditing(false), setError(null))}>
                  Cancel
                </Button>
              </Group>
            </form>
          ) : (
            <Group gap="xs" align="baseline" wrap="wrap">
              <Title order={3} lh={1.1}>
                {profile.displayName}
              </Title>
              <Anchor component="button" size="xs" c="dimmed" onClick={() => (setName(profile.displayName), setEditing(true))}>
                Change name
              </Anchor>
              <Text span size="xs" c="dimmed">
                ·
              </Text>
              <Anchor component="button" size="xs" c="dimmed" onClick={() => setPicking(!picking)}>
                {picking ? "Done" : "Change picture"}
              </Anchor>
            </Group>
          )}
          <Text size="xs" c="dimmed">
            Signed in as {user?.email} (only you see this)
          </Text>
          {picking && (
          <Group gap="xs" wrap="nowrap" mt={4}>
            <Select
              size="xs"
              placeholder={predictor ? "Profile picture: pick a fighter" : "Loading fighters…"}
              data={fighters}
              value={profile.avatar}
              onChange={(id) => id && void save({ avatar: id })}
              searchable
              limit={30}
              nothingFoundMessage="No fighter by that name"
              renderOption={({ option }) => (
                <Group gap="xs" wrap="nowrap">
                  <Avatar src={photo.get(option.value)} size={22} radius="xl" />
                  <Text size="sm">{option.label}</Text>
                </Group>
              )}
              style={{ flex: 1, maxWidth: 300 }}
              aria-label="Profile picture"
              spellCheck={false}
            />
            {profile.avatar && (
              <Button size="xs" variant="subtle" color="gray" onClick={() => void save({ avatar: null })}>
                Remove
              </Button>
            )}
          </Group>
          )}
          {error && !editing && (
            <Text size="xs" c="red">
              {error}
            </Text>
          )}
        </Stack>
      </Group>
    </Paper>
  );
}


/** The players you've blocked, each with Unblock. Only shown when there are any. */
function BlockedPlayers() {
  const { backend } = useAuth();
  const client = useQueryClient();
  const blocked = useQuery({ queryKey: ["safety", "blocked"], queryFn: () => backend!.safety.blocked(), enabled: !!backend });
  const unblock = useMutation({
    mutationFn: (userId: string) => backend!.safety.unblock(userId),
    onSuccess: () => client.invalidateQueries(),
  });
  if (!blocked.data?.length) return null;
  return (
    <Paper p="md" radius="md" className="pickem-board">
      <Title order={4} mb="sm">
        Blocked players
      </Title>
      <Stack gap={8}>
        {blocked.data.map((b) => (
          <Group key={b.userId} justify="space-between" wrap="nowrap">
            <Text truncate>{b.displayName}</Text>
            <Button size="compact-sm" variant="default" loading={unblock.isPending && unblock.variables === b.userId} onClick={() => unblock.mutate(b.userId)}>
              Unblock
            </Button>
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}

/** Your leagues, each with where you stand, a way in and its invite link. */
function MyLeagues() {
  const leagues = useLeagues();
  return (
    <Paper p="md" radius="md" className="pickem-board">
      <Title order={4} mb="sm">
        Your leagues
      </Title>
      {leagues.isPending ? (
        <LogoLoader size={30} />
      ) : !leagues.data?.length ? (
        <Text size="sm" c="dimmed">
          No leagues yet.{" "}
          <Anchor component={Link} to="/pickem">
            Start one or join with a code on Pick'em →
          </Anchor>
        </Text>
      ) : (
        <Stack gap={10}>
          {leagues.data.map((l) => (
            <LeagueRow key={l.id} league={l} />
          ))}
        </Stack>
      )}
    </Paper>
  );
}

function LeagueRow({ league }: { league: League }) {
  const { profile } = useAuth();
  const standings = useStandings(league.id);
  const [copied, setCopied] = useState(false);
  const rows = standings.data ?? [];
  const rank = rows.findIndex((r) => r.displayName === profile?.displayName);
  return (
    <Group justify="space-between" wrap="nowrap" gap="sm">
      <div style={{ minWidth: 0 }}>
        <Text fw={700} truncate>
          {league.name}
        </Text>
        <Text size="xs" c="dimmed">
          {standings.isPending
            ? "…"
            : `${rows.length} ${rows.length === 1 ? "member" : "members"}${rank >= 0 ? ` · you're #${rank + 1}` : ""}${league.isOwner ? " · yours" : ""}`}
        </Text>
      </div>
      <Group gap={6} wrap="nowrap">
        <Button
          size="xs"
          variant="subtle"
          color="gray"
          onClick={async () => {
            await copyInviteLink(league.inviteCode);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? "Copied" : "Invite"}
        </Button>
        <Button size="xs" variant="light" component={Link} to={`/?league=${league.id}`}>
          Open
        </Button>
      </Group>
    </Group>
  );
}

function Account() {
  const { backend } = useAuth();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [exporting, setExporting] = useState(false);
  /** Everything we store about you, as a JSON file. */
  const downloadData = async () => {
    if (!backend) return;
    setExporting(true);
    try {
      const data = await backend.profiles.exportMine();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `ufc-embedded-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setExporting(false);
    }
  };
  return (
    <Group gap="sm">
      <Button variant="default" onClick={() => backend?.auth.signOut()}>
        Sign out
      </Button>
      <Button variant="subtle" color="gray" loading={exporting} onClick={downloadData}>
        Download my data
      </Button>
      {/* Also how Google users (or early email-link users) add a password. */}
      <Button variant="subtle" color="gray" onClick={() => setChangingPassword(true)}>
        Change password
      </Button>
      <PasswordModal opened={changingPassword} onClose={() => setChangingPassword(false)} title="Change your password" />
      <Button variant="subtle" color="red" c="red.4" onClick={() => setConfirmDelete(true)}>
        Delete account
      </Button>
      {/* Deleting is final: confirm in-page first. */}
      <Modal opened={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete your account?" centered size="sm">
        <Stack gap="sm">
          <Text size="sm">This deletes your account, your display name, all your picks, scores and leagues you created. It can't be undone.</Text>
          <Button
            color="red"
            loading={deleting}
            onClick={async () => {
              if (!backend) return;
              setDeleting(true);
              try {
                await backend.auth.deleteAccount();
              } finally {
                setDeleting(false);
                setConfirmDelete(false);
              }
            }}
          >
            Delete everything
          </Button>
          <Button variant="subtle" onClick={() => setConfirmDelete(false)}>
            Keep my account
          </Button>
        </Stack>
      </Modal>
    </Group>
  );
}
