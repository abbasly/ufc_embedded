// Pick'em data for the page: the current card, the signed-in user's picks and the leaderboard,
// through the backend interface (src/backend) with TanStack Query. Picks update optimistically:
// the tap shows at once, and rolls back if the database refuses it (e.g. the card just locked).

import { keepPreviousData, useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useAuth } from "../../auth/AuthProvider";
import { useFriends } from "../friends/useFriends";
import type { Method, Pick, PickemEvent } from "../../backend";
import { race, RACE_TOP, raceFromBoard } from "./race";
import { EVENTS, track } from "../../app/analytics";
import { MODEL_PLAYER } from "./scoring";

// How often a card being fought checks for results. They're synced every five minutes, so
// checking every minute mostly fetched nothing new.
const LIVE_REFRESH = 2 * 60_000;

export function useEvents() {
  const { backend } = useAuth();
  return useQuery({
    queryKey: ["pickem", "events"],
    queryFn: () => backend!.pickem.events(),
    enabled: !!backend,
    staleTime: 60_000,
  });
}

/** The Pick'em tab's tag in the menu, to bring people to the next card: "LIVE" while a card is
 * being fought, the time left to pick in the week before one locks ("2D LEFT", "5H LEFT"), and
 * nothing otherwise. */
export function pickemTag(events: PickemEvent[], now: number): { text: string; live: boolean } | null {
  const live = events.some((e) => !e.scoredAt && Date.parse(e.locksAt) <= now && now - Date.parse(e.locksAt) < 20 * 3600e3);
  if (live) return { text: "LIVE", live: true };
  const next = events
    .map((e) => Date.parse(e.locksAt) - now)
    .filter((left) => left > 0)
    .sort((a, b) => a - b)[0];
  if (next === undefined || next > 7 * 24 * 3600e3) return null;
  const hours = next / 3600e3;
  return { text: hours < 24 ? `${Math.max(1, Math.floor(hours))}H LEFT` : `${Math.floor(hours / 24)}D LEFT`, live: false };
}

/** The tag for the menu (the events list is refetched when stale, e.g. on coming back to the tab). */
export function usePickemTag() {
  const events = useEvents();
  return events.data ? pickemTag(events.data, Date.now()) : null;
}

/** Whether a card is being fought: locked, results not all in yet. */
const isLive = (card: { event: { locksAt: string; scoredAt: string | null } } | null | undefined) =>
  !!card && Date.parse(card.event.locksAt) <= Date.now() && !card.event.scoredAt;

/** One card. While it's being fought it checks back every two minutes, so results (synced from
 * Wikipedia every five) show up without a reload. */
export function useCard(eventId: string | undefined) {
  const { backend } = useAuth();
  return useQuery({
    queryKey: ["pickem", "card", eventId],
    queryFn: () => backend!.pickem.card(eventId!),
    enabled: !!backend && !!eventId,
    staleTime: 60_000,
    // Switching cards: the last one stays on screen (dimmed) until the next is in.
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (isLive(query.state.data) ? LIVE_REFRESH : false),
  });
}

/** Everyone's points on a scored event. */
export function useEventLeaderboard(eventId: string | undefined, scored: boolean) {
  const { backend } = useAuth();
  return useQuery({
    queryKey: ["pickem", "event-leaderboard", eventId],
    queryFn: () => backend!.pickem.eventLeaderboard(eventId!, 100),
    enabled: !!backend && !!eventId && scored,
    staleTime: 60_000,
  });
}

export function useMyPicks(eventId: string | undefined) {
  const { backend, user } = useAuth();
  return useQuery({
    queryKey: ["pickem", "picks", eventId, user?.id],
    queryFn: () => backend!.pickem.myPicks(eventId!),
    enabled: !!backend && !!user && !!eventId,
  });
}

/** Every player's points on every finished card, for the race chart. */
/** A board's race. The overall one comes worked out by the database (the top five, you and the
 * model); a league's or your friends' from just its players' scores. Either way small. It only
 * moves on fight nights: while its latest card is being fought it checks back like the card,
 * otherwise it's kept for half an hour. */
export function useRace(players: string[] | undefined, me: string | undefined, enabled = true) {
  const { backend } = useAuth();
  const always = [me, MODEL_PLAYER].filter((n): n is string => !!n);
  return useQuery({
    queryKey: ["pickem", "race", players ? [...players].sort().join("\u0000") : "everyone", me ?? ""],
    queryFn: async () =>
      players
        ? race(await backend!.pickem.raceScores(players), { players, top: RACE_TOP, always })
        : raceFromBoard(await backend!.pickem.raceBoard(me)),
    enabled: !!backend && enabled,
    staleTime: (query) => (query.state.data?.cards.at(-1)?.live ? LIVE_REFRESH : 30 * 60_000),
    refetchInterval: (query) => (query.state.data?.cards.at(-1)?.live ? LIVE_REFRESH : false),
  });
}

/** Every fought pick this visitor may see (theirs, friends', league-mates', the model's). */
export function useVisiblePicks(enabled = true) {
  const { backend, user } = useAuth();
  return useQuery({
    queryKey: ["pickem", "visible-picks", user?.id],
    queryFn: () => backend!.pickem.visiblePicks(),
    enabled: !!backend && enabled,
    staleTime: 5 * 60_000,
  });
}

export function useLeaderboard() {
  const { backend } = useAuth();
  return useQuery({
    queryKey: ["pickem", "leaderboard"],
    queryFn: () => backend!.pickem.leaderboard(100),
    enabled: !!backend,
    staleTime: 60_000,
  });
}

export const PICK_MUTATION = ["pickem", "pick"];

/** Pick a fighter (and optionally how they win), or take the pick back (winner: null). Saved
 * straight away: there's no separate save step. */
export function usePick(eventId: string | undefined) {
  const { backend, user } = useAuth();
  const client = useQueryClient();
  const key = ["pickem", "picks", eventId, user?.id];
  return useMutation({
    mutationKey: PICK_MUTATION,
    mutationFn: ({ boutId, winner, method = null }: { boutId: string; winner: string | null; method?: Method | null }) =>
      winner ? backend!.pickem.pick({ boutId, winner, method }) : backend!.pickem.unpick(boutId),
    onMutate: async ({ boutId, winner, method = null }) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<Pick[]>(key) ?? [];
      const rest = before.filter((p) => p.boutId !== boutId);
      client.setQueryData<Pick[]>(key, winner ? [...rest, { boutId, winner, method }] : rest);
      return { before };
    },
    onError: (_error, _vars, context) => client.setQueryData(key, context?.before),
    onSuccess: (_data, { winner, method = null }) => {
      if (winner) track(EVENTS.picked, { event: eventId ?? null, method: method !== null });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["pickem", "starter"] });
      return client.invalidateQueries({ queryKey: key });
    },
  });
}

/** Where a pick's save stands: being sent, saved, or failed (and rolled back). */
export type SaveState = { state: "saving" | "saved" | "failed"; at: number };

/** Each bout's latest save this session, from the pick mutations in flight or just done. */
export function usePickSaves(): Map<string, SaveState> {
  const saves = useMutationState({
    filters: { mutationKey: PICK_MUTATION },
    select: (m) => ({
      boutId: (m.state.variables as { boutId?: string } | undefined)?.boutId,
      status: m.state.status,
      at: m.state.submittedAt,
    }),
  });
  const latest = new Map<string, SaveState>();
  for (const s of saves) {
    if (!s.boutId || s.status === "idle") continue;
    const prev = latest.get(s.boutId);
    if (prev && prev.at > s.at) continue;
    latest.set(s.boutId, { state: s.status === "pending" ? "saving" : s.status === "success" ? "saved" : "failed", at: s.at });
  }
  return latest;
}

/** League-mates' picks on the event: empty until the card locks. */
export function useMatesPicks(eventId: string | undefined, locked: boolean) {
  const { backend, user } = useAuth();
  return useQuery({
    queryKey: ["pickem", "mates", eventId, user?.id],
    queryFn: () => backend!.pickem.matesPicks(eventId!),
    enabled: !!backend && !!user && !!eventId && locked,
  });
}

/** Which league-mates have picked each bout (not whom). */
export function useMatesWhoPicked(eventId: string | undefined, enabled: boolean) {
  const { backend, user } = useAuth();
  return useQuery({
    queryKey: ["pickem", "mates-who-picked", eventId, user?.id],
    queryFn: () => backend!.pickem.matesWhoPicked(eventId!),
    enabled: !!backend && !!user && !!eventId && enabled,
    staleTime: 30_000,
  });
}

/** How everyone picked (counts per fighter): empty until the card locks. */
export function usePickSplit(eventId: string | undefined, locked: boolean) {
  const { backend } = useAuth();
  return useQuery({
    queryKey: ["pickem", "split", eventId],
    queryFn: () => backend!.pickem.pickSplit(eventId!),
    enabled: !!backend && !!eventId && locked,
    staleTime: 60_000,
  });
}

export function useLeagues() {
  const { backend, user } = useAuth();
  return useQuery({
    queryKey: ["leagues", user?.id],
    queryFn: () => backend!.leagues.mine(),
    enabled: !!backend && !!user,
  });
}

export const EVERYONE = "everyone";
export const FRIENDS = "friends";

/** The board open on the leaderboard: a league, FRIENDS or EVERYONE. Until someone picks one,
 * it's the one in the address (?league=..., from the profile page), else their first league,
 * else their friends, so familiar faces show from the start. */
export function useLeagueChoice() {
  const leagues = useLeagues();
  const friends = useFriends();
  const [params] = useSearchParams();
  const [chosen, setChosen] = useState<string | null>(() => params.get("league"));
  const hasFriends = (friends.data ?? []).some((f) => f.status === "friends");
  const ids = [...(leagues.data?.map((l) => l.id) ?? []), ...(hasFriends ? [FRIENDS] : [])];
  const selected = chosen && (chosen === EVERYONE || ids.includes(chosen)) ? chosen : (ids[0] ?? EVERYONE);
  return [selected, setChosen] as const;
}

/** The display names on a board: a league's members, or your friends (none for EVERYONE). */
export function useLeagueMembers(leagueId: string) {
  const { backend } = useAuth();
  const friends = useFriends();
  const league = useQuery({
    queryKey: ["leagues", "members", leagueId],
    queryFn: () => backend!.leagues.members(leagueId),
    enabled: !!backend && leagueId !== EVERYONE && leagueId !== FRIENDS,
    staleTime: 60_000,
  });
  if (leagueId === FRIENDS) return { data: (friends.data ?? []).filter((f) => f.status === "friends").map((f) => f.displayName) };
  return league;
}

export function useStandings(leagueId: string | null) {
  const { backend } = useAuth();
  return useQuery({
    queryKey: ["leagues", "standings", leagueId],
    queryFn: () => backend!.leagues.standings(leagueId!),
    enabled: !!backend && !!leagueId,
  });
}

/** A league's latest card with the model alongside; while it's being fought it checks back
 * like the card itself. */
export function useLeagueCard(leagueId: string | null) {
  const { backend } = useAuth();
  return useQuery({
    queryKey: ["leagues", "card", leagueId],
    queryFn: () => backend!.leagues.cardStandings(leagueId!),
    enabled: !!backend && !!leagueId,
    refetchInterval: (query) => (query.state.data && !query.state.data.scored ? LIVE_REFRESH : false),
  });
}

/** Create, join and leave leagues; each refreshes the list of leagues. */
export function useLeagueActions() {
  const { backend } = useAuth();
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["pickem", "starter"] });
    return client.invalidateQueries({ queryKey: ["leagues"] });
  };
  return {
    create: useMutation({ mutationFn: (name: string) => backend!.leagues.create(name), onSuccess: () => (track(EVENTS.leagueCreated), refresh()) }),
    join: useMutation({ mutationFn: (code: string) => backend!.leagues.join(code), onSuccess: () => (track(EVENTS.leagueJoined), refresh()) }),
    leave: useMutation({ mutationFn: (id: string) => backend!.leagues.leave(id), onSuccess: refresh }),
  };
}
