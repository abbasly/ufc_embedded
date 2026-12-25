// The Supabase implementation of Backend: Supabase Auth for sign-in, Postgres for profiles
// and Pick'em, with access decided by the row level security policies in supabase/migrations.
// The key used here is Supabase's public "anon" key, which is safe in the browser by design.

import { type SupabaseClient, type User as SupabaseUser, createClient } from "@supabase/supabase-js";

import { type AdminReport, type Backend, BackendError, type LeaderboardRow, type Method, type PickemBout, type EventScore, type Friend, type PickemEvent, type PickSplit, type ReminderResult, type Segment, type User, type VisitStats, type UsageStats, type PackReason, type Rarity } from "./types";

const toRow = (r: Record<string, unknown>): LeaderboardRow => ({
  displayName: r.display_name as string,
  avatar: (r.avatar as string | null) ?? null,
  points: Number(r.points),
  correct: Number(r.correct),
  picked: Number(r.picked),
  events: Number(r.events),
});

/** Every row of a query, a page at a time (the API returns at most 1000 rows per request). */
async function allPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw friendly(error as Parameters<typeof friendly>[0]);
    out.push(...(data ?? []));
    if (!data || data.length < size) return out;
  }
}

const toEvent = (r: Record<string, unknown>): PickemEvent => ({
  id: r.id as string,
  name: r.name as string,
  startsOn: r.starts_on as string,
  locksAt: r.locks_at as string,
  scoredAt: (r.scored_at as string | null) ?? null,
});

const toBout = (b: Record<string, unknown>): PickemBout => ({
  id: b.id as string,
  eventId: b.event_id as string,
  position: b.position as number,
  fighterA: b.fighter_a as string,
  fighterB: b.fighter_b as string,
  aName: b.a_name as string,
  bName: b.b_name as string,
  modelPA: (b.model_p_a as number | null) ?? null,
  marketPA: (b.market_p_a as number | null) ?? null,
  segment: b.segment as Segment,
  title: Boolean(b.title),
  outcome: (b.outcome as PickemBout["outcome"]) ?? null,
  winner: (b.winner as string | null) ?? null,
  method: (b.method as Method | null) ?? null,
});

const toUser = (u: SupabaseUser | null | undefined): User | null => (u ? { id: u.id, email: u.email ?? null } : null);

/** Postgres and Supabase Auth error codes worth explaining to the user. */
function friendly(error: { code?: string; message: string }): Error {
  if (error.code === "invalid_credentials")
    return new BackendError("Wrong email or password. If you joined with Google, use Continue with Google (or reset your password to add one).");
  if (error.code === "email_not_confirmed") return new BackendError("Confirm your email first: check your inbox for the link.");
  if (error.code === "user_already_exists") return new BackendError("There's already an account with that email. Sign in instead.");
  if (error.code === "weak_password") return new BackendError("Pick a longer password: at least 8 characters.");
  if (error.code === "same_password") return new BackendError("That's your current password: pick a new one.");
  if (error.code === "over_email_send_rate_limit") return new BackendError("Too many emails just now. Try again in a few minutes.");
  if (error.code === "email_address_invalid") return new BackendError("That email address doesn't look right.");
  if (error.code === "23505") return new BackendError("That name is taken.");
  // The name filter (supabase/migrations/20261210000001_name_filter.sql). Before the league rules
  // below: its message mentions leagues too.
  if (error.code === "23514" && error.message.includes("not_offensive")) return new BackendError("That name isn't allowed. Pick another one.");
  if (error.code === "23514" && error.message.includes("not_reserved")) return new BackendError("That name is reserved: pick another.");
  // League errors first: they share the check-violation code with display names.
  if (error.code === "23514" && error.message.includes("leagues_name_check")) return new BackendError("League names are 3-40 characters.");
  if (error.code === "23514" && /league/.test(error.message)) return new BackendError(error.message.replace(/^./, (c) => c.toUpperCase()) + ".");
  if (error.code === "23514") return new BackendError("Names are 3-24 letters, digits, dots, dashes or underscores.");
  if (error.code === "42501") return new BackendError("Picks for this card are closed.");
  if (error.code === "P0002") return new BackendError("No league with that invite code.");
  return new Error(error.message);
}

export function supabaseBackend(url: string, anonKey: string): Backend {
  const db: SupabaseClient = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
  });
  // Back to this exact page after Google or an email link, wherever the site is hosted.
  const redirectTo = () => window.location.href.split("#")[0];
  const userId = async () => {
    const { data } = await db.auth.getUser();
    if (!data.user) throw new BackendError("Sign in first.");
    return data.user.id;
  };

  /** A player's scored events, latest first. */
  const scoresOf = async (id: string): Promise<EventScore[]> => {
    const { data, error } = await db
      .from("scores")
      .select("event_id, points, correct, picked, events!inner(name, starts_on)")
      .eq("user_id", id);
    if (error) throw friendly(error);
    return data
      .map((s) => {
        const event = s.events as unknown as { name: string; starts_on: string };
        return { eventId: s.event_id, name: event.name, startsOn: event.starts_on, points: s.points, correct: s.correct, picked: s.picked };
      })
      .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  };

  // Blocked players show as "Blocked player" in every list of names this backend returns (see
  // masked below). Their names, fetched once and again after a block or unblock.
  let blockedNames: Promise<Map<string, string>> | null = null;
  const blockedLabels = () =>
    (blockedNames ??= (async () => {
      const { data } = await db.auth.getSession();
      if (!data.session) return new Map<string, string>();
      const { data: rows } = await db.rpc("my_blocks");
      const names = ((rows ?? []) as { display_name: string }[]).map((r) => r.display_name);
      // Numbered, so two blocked players in one list stay apart.
      return new Map(names.map((name, i) => [name, names.length > 1 ? `Blocked player ${i + 1}` : "Blocked player"]));
    })());
  db.auth.onAuthStateChange(() => {
    blockedNames = null;
  });
  const mask = (value: unknown, labels: Map<string, string>, key?: string): unknown => {
    if (Array.isArray(value)) return value.map((v) => mask(v, labels, key));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v, labels, k)]));
    }
    return typeof value === "string" && (key === "displayName" || key === "members") && labels.has(value) ? labels.get(value) : value;
  };
  /** The same methods, with blocked players' names swapped in what they return. */
  function masked<T extends object>(methods: T): T {
    return Object.fromEntries(
      Object.entries(methods).map(([name, fn]) => [
        name,
        async (...args: unknown[]) => {
          const result = await (fn as (...a: unknown[]) => Promise<unknown>).apply(methods, args);
          const labels = await blockedLabels();
          return labels.size ? mask(result, labels, name === "members" ? "members" : undefined) : result;
        },
      ]),
    ) as T;
  }

  const backend: Backend = {
    auth: {
      async currentUser() {
        const { data } = await db.auth.getSession();
        return toUser(data.session?.user);
      },
      onChange(callback) {
        const { data } = db.auth.onAuthStateChange((_event, session) => callback(toUser(session?.user)));
        return () => data.subscription.unsubscribe();
      },
      async signInWithGoogle() {
        const { error } = await db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo() } });
        if (error) throw friendly(error);
      },
      async finishEmailLink() {
        const url = new URL(window.location.href);
        const tokenHash = url.searchParams.get("token_hash");
        const type = url.searchParams.get("type");
        if (!tokenHash || (type !== "email" && type !== "signup" && type !== "recovery")) return null;
        // Take the one-time token out of the address bar (and history) either way.
        url.searchParams.delete("token_hash");
        url.searchParams.delete("type");
        window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
        const { error } = await db.auth.verifyOtp({ token_hash: tokenHash, type });
        if (error) throw new BackendError("That link has expired or was already used. Sign in, or ask for a new one.");
        return type === "recovery" ? "recovery" : "confirmed";
      },
      async signUp(email, password) {
        const { data, error } = await db.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } });
        if (error) throw friendly(error);
        // An address that already has an account (e.g. through Google) comes back as a stand-in
        // user with no identities, and no email is sent: say so rather than "check your email".
        if (data.user && data.user.identities?.length === 0) {
          throw new BackendError(
            "There's already an account with this email. Sign in, or use Continue with Google if that's how you joined. No password yet? Use \"Forgot your password?\" to add one.",
          );
        }
        return data.session ? "signed-in" : "confirm";
      },
      async signInWithPassword(email, password) {
        const { error } = await db.auth.signInWithPassword({ email, password });
        if (error) throw friendly(error);
      },
      async sendPasswordReset(email) {
        const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
        if (error) throw friendly(error);
      },
      onPasswordRecovery(callback) {
        const { data } = db.auth.onAuthStateChange((event) => {
          if (event === "PASSWORD_RECOVERY") callback();
        });
        return () => data.subscription.unsubscribe();
      },
      async updatePassword(password) {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw friendly(error);
      },
      async signOut() {
        await db.auth.signOut();
      },
      async deleteAccount() {
        const { error } = await db.rpc("delete_my_account");
        if (error) throw friendly(error);
        await db.auth.signOut();
      },
    },

    profiles: {
      async mine() {
        const id = await userId().catch(() => null);
        if (!id) return null;
        const { data, error } = await db.from("profiles").select("id, display_name, avatar, notify_friend_requests, notify_results").eq("id", id).maybeSingle();
        if (error) throw friendly(error);
        return (
          data && {
            id: data.id as string,
            displayName: data.display_name as string,
            avatar: data.avatar as string | null,
            notifyFriendRequests: data.notify_friend_requests !== false,
            notifyResults: data.notify_results !== false,
          }
        );
      },
      async create(displayName) {
        const id = await userId();
        const { error } = await db.from("profiles").insert({ id, display_name: displayName.trim() });
        if (error) throw friendly(error);
        return { id, displayName: displayName.trim(), avatar: null, notifyFriendRequests: true, notifyResults: true };
      },
      async exportMine() {
        const { data: auth } = await db.auth.getUser();
        if (!auth.user) throw new BackendError("Sign in first.");
        const id = auth.user.id;
        const [profile, picks, scores, leagues, friends, cards, seen] = await Promise.all([
          db.from("profiles").select("*").eq("id", id).maybeSingle(),
          db.from("picks").select("bout_id, winner, method, updated_at, bouts(a_name, b_name, events(name, starts_on))").eq("user_id", id),
          db.from("scores").select("event_id, points, correct, picked, events(name, starts_on)").eq("user_id", id),
          db.from("leagues").select("name, invite_code, owner_id, created_at"),
          db.rpc("my_friends"),
          db.rpc("pack_cards_of", { player: id }),
          db.from("seen").select("item, seen_at"),
        ]);
        const goat = await db.rpc("my_goat_vote");
        return {
          exported_at: new Date().toISOString(),
          account: {
            id,
            email: auth.user.email,
            signed_up: auth.user.created_at,
            last_sign_in: auth.user.last_sign_in_at,
            sign_in_methods: auth.user.identities?.map((i) => i.provider) ?? [],
          },
          profile: profile.data,
          picks: picks.data ?? [],
          scores: scores.data ?? [],
          leagues: (leagues.data ?? []).map((l) => ({ name: l.name, invite_code: l.invite_code, yours: l.owner_id === id, created_at: l.created_at })),
          friends: friends.data ?? [],
          pack_cards: cards.data ?? [],
          seen: seen.data ?? [],
          goat_vote: goat.data ?? null,
        };
      },
      async byName(displayName) {
        const { data, error } = await db.from("profiles").select("id, display_name, avatar, created_at").eq("display_name", displayName).maybeSingle();
        if (error) throw friendly(error);
        return data && { id: data.id, displayName: data.display_name, avatar: data.avatar, joinedOn: String(data.created_at).slice(0, 10) };
      },
      async update({ displayName, avatar, notifyFriendRequests, notifyResults }) {
        const id = await userId();
        const changes: Record<string, unknown> = {};
        if (displayName !== undefined) changes.display_name = displayName.trim();
        if (avatar !== undefined) changes.avatar = avatar;
        if (notifyFriendRequests !== undefined) changes.notify_friend_requests = notifyFriendRequests;
        if (notifyResults !== undefined) changes.notify_results = notifyResults;
        const { error } = await db.from("profiles").update(changes).eq("id", id);
        if (error) throw friendly(error);
      },
    },

    pickem: {
      async events() {
        const since = new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10);
        const recent = await db.from("events").select("*").gte("starts_on", since).order("starts_on");
        if (recent.error) throw friendly(recent.error);
        let rows = recent.data;
        if (!rows.length) {
          const last = await db.from("events").select("*").order("starts_on", { ascending: false }).limit(1);
          if (last.error) throw friendly(last.error);
          rows = last.data;
        }
        return rows.map(toEvent);
      },
      async card(eventId) {
        const event = await db.from("events").select("*").eq("id", eventId).maybeSingle();
        if (event.error) throw friendly(event.error);
        if (!event.data) return null;
        const bouts = await db.from("bouts").select("*").eq("event_id", eventId).order("position");
        if (bouts.error) throw friendly(bouts.error);
        return {
          event: toEvent(event.data),
          bouts: bouts.data.map(toBout),
        };
      },
      async eventLeaderboard(eventId, limit = 50) {
        const { data, error } = await db
          .from("scores")
          .select("points, correct, picked, profiles!inner(display_name, avatar)")
          .eq("event_id", eventId)
          .order("points", { ascending: false })
          .order("correct", { ascending: false })
          .limit(limit);
        if (error) throw friendly(error);
        return data.map((r) => {
          const p = r.profiles as unknown as { display_name: string; avatar: string | null };
          return { displayName: p.display_name, avatar: p.avatar, points: r.points, correct: r.correct, picked: r.picked, events: 1 };
        });
      },
      async myPicks(eventId) {
        const id = await userId().catch(() => null);
        if (!id) return [];
        // Only mine: once the card locks, row level security also returns league-mates', friends'
        // and the model's picks, which would otherwise be read as my own.
        const { data, error } = await db
          .from("picks")
          .select("bout_id, winner, method, bouts!inner(event_id)")
          .eq("bouts.event_id", eventId)
          .eq("user_id", id);
        if (error) throw friendly(error);
        return data.map((p) => ({ boutId: p.bout_id as string, winner: p.winner as string, method: p.method as Method | null }));
      },
      async pick({ boutId, winner, method }) {
        const id = await userId();
        const { error } = await db.from("picks").upsert({ user_id: id, bout_id: boutId, winner, method });
        if (error) throw friendly(error);
      },
      async unpick(boutId) {
        const id = await userId();
        const { error } = await db.from("picks").delete().eq("user_id", id).eq("bout_id", boutId);
        if (error) throw friendly(error);
      },
      async claimPacks() {
        const { data, error } = await db.rpc("claim_packs");
        if (error) throw friendly(error);
        return (data as { id: string; event_id: string; event_name: string; reason: PackReason }[]).map((p) => ({
          id: p.id,
          eventId: p.event_id,
          eventName: p.event_name,
          reason: p.reason,
        }));
      },
      async openPack(packId) {
        const { data, error } = await db.rpc("open_pack", { pack: packId });
        if (error) throw friendly(error);
        return (data as { slot: number; fighter_id: string; name: string; rarity: Rarity }[]).map((c) => ({
          slot: c.slot,
          fighterId: c.fighter_id,
          name: c.name,
          rarity: c.rarity,
        }));
      },
      async packCards(userId) {
        const { data, error } = await db.rpc("pack_cards_of", { player: userId });
        if (error) throw friendly(error);
        return (data as { fighter_id: string; name: string; rarity: Rarity; copies: number }[]).map((c) => ({
          fighterId: c.fighter_id,
          name: c.name,
          rarity: c.rarity,
          copies: c.copies,
        }));
      },
      async starterBadges(userId) {
        const { data, error } = await db.rpc("starter_badges", { player: userId });
        if (error) throw friendly(error);
        return (data as { badge: string }[]).map((r) => r.badge);
      },
      async leaderboard(limit = 50) {
        const { data, error } = await db.from("leaderboard").select("*").order("points", { ascending: false }).limit(limit);
        if (error) throw friendly(error);
        return data.map(toRow);
      },
      async matesPicks(eventId) {
        const id = await userId().catch(() => null);
        if (!id) return [];
        // Row level security returns only league-mates' picks, and only once the card has locked.
        const { data, error } = await db
          .from("picks")
          .select("bout_id, winner, method, profiles!inner(display_name, avatar), bouts!inner(event_id)")
          .eq("bouts.event_id", eventId)
          .neq("user_id", id);
        if (error) throw friendly(error);
        return data.map((p) => {
          const profile = p.profiles as unknown as { display_name: string; avatar: string | null };
          return {
            displayName: profile.display_name,
            avatar: profile.avatar,
            boutId: p.bout_id as string,
            winner: p.winner as string,
            method: p.method as Method | null,
          };
        });
      },
      async raceScores(players) {
        if (!players.length) return [];
        const rows = await allPages((from, to) =>
          db
            .from("scores")
            .select("points, correct, events!inner(id, name, starts_on, scored_at), profiles!inner(display_name, avatar)")
            .in("profiles.display_name", players)
            .order("event_id")
            .order("user_id")
            .range(from, to),
        );
        return rows.map((r) => {
          const e = r.events as unknown as { id: string; name: string; starts_on: string; scored_at: string | null };
          const p = r.profiles as unknown as { display_name: string; avatar: string | null };
          return { eventId: e.id, eventName: e.name, startsOn: e.starts_on, displayName: p.display_name, avatar: p.avatar, points: r.points as number, correct: r.correct as number, live: !e.scored_at };
        });
      },
      async raceBoard(me) {
        const { data, error } = await db.rpc("race_board", { me: me ?? null });
        if (error) throw new BackendError(error.message);
        return (data ?? []).map((r: Record<string, unknown>) => ({
          displayName: r.display_name as string,
          avatar: (r.avatar as string | null) ?? null,
          eventId: r.event_id as string,
          eventName: r.event_name as string,
          startsOn: r.starts_on as string,
          total: Number(r.total),
          gained: Number(r.gained),
          place: Number(r.place),
          tied: !!r.tied,
          position: Number(r.position),
          players: Number(r.players),
          live: !!r.live,
        }));
      },
      async visiblePicks() {
        // Row level security returns exactly the picks this visitor may see.
        const rows = await allPages((from, to) =>
          db
            .from("picks")
            .select("bout_id, winner, method, profiles!inner(display_name, avatar), bouts!inner(*)")
            .not("bouts.outcome", "is", null)
            .order("user_id")
            .order("bout_id")
            .range(from, to),
        );
        return rows.map((r) => {
          const p = r.profiles as unknown as { display_name: string; avatar: string | null };
          return {
            displayName: p.display_name,
            avatar: p.avatar,
            pick: { boutId: r.bout_id as string, winner: r.winner as string, method: r.method as Method | null },
            bout: toBout(r.bouts as unknown as Record<string, unknown>),
          };
        });
      },
      async closestPredictors(userId) {
        const { data, error } = await db.rpc("closest_predictors", { player: userId });
        if (error) throw friendly(error);
        return (data as { display_name: string; avatar: string | null; shared: number; agreed: number }[]).map((r) => ({
          displayName: r.display_name,
          avatar: r.avatar,
          shared: Number(r.shared),
          agreed: Number(r.agreed),
        }));
      },
      async matesWhoPicked(eventId) {
        const id = await userId().catch(() => null);
        if (!id) return [];
        const { data, error } = await db.rpc("mates_who_picked", { event: eventId });
        if (error) throw friendly(error);
        return (data as { bout_id: string; display_name: string; avatar: string | null }[]).map((r) => ({
          boutId: r.bout_id,
          displayName: r.display_name,
          avatar: r.avatar,
        }));
      },
      async pickSplit(eventId) {
        const { data, error } = await db.rpc("pick_split", { event: eventId });
        if (error) throw friendly(error);
        const split: PickSplit = {};
        for (const r of data as { bout_id: string; fighter: string; picks: number }[]) {
          (split[r.bout_id] ??= {})[r.fighter] = Number(r.picks);
        }
        return split;
      },
      async myScores() {
        const id = await userId().catch(() => null);
        return id ? scoresOf(id) : [];
      },
      scoresOf,
      async pickHistory(id) {
        const { data, error } = await db
          .from("picks")
          .select("bout_id, winner, method, bouts!inner(*, events!inner(name, starts_on))")
          .eq("user_id", id)
          .not("bouts.outcome", "is", null);
        if (error) throw friendly(error);
        return data.map((r) => {
          const b = r.bouts as unknown as Record<string, unknown> & { events: { name: string; starts_on: string } };
          return {
            pick: { boutId: r.bout_id as string, winner: r.winner as string, method: r.method as Method | null },
            bout: toBout(b),
            eventName: b.events.name,
            startsOn: b.events.starts_on,
          };
        });
      },
    },

    goat: {
      async results(top = 5) {
        const { data, error } = await db.rpc("goat_results", { top });
        if (error) throw friendly(error);
        const rows = data as { fighter: string; votes: number; total: number }[];
        return { total: Number(rows[0]?.total ?? 0), top: rows.map((r) => ({ fighter: r.fighter, votes: Number(r.votes) })) };
      },
      async mine() {
        const { data, error } = await db.rpc("my_goat_vote");
        if (error) throw friendly(error);
        return (data as string | null) ?? null;
      },
      async vote(fighter) {
        const { error } = await db.rpc("goat_vote", { fighter });
        if (error) throw friendly(error);
      },
    },
    admin: {
      async isAdmin() {
        const id = await userId().catch(() => null);
        if (!id) return false;
        const { data, error } = await db.rpc("is_admin");
        return !error && data === true;
      },
      async overview() {
        const { data, error } = await db.rpc("admin_overview");
        if (error) throw friendly(error);
        return (data as { metric: string; value: number }[]).map((r) => ({ metric: r.metric, value: Number(r.value) }));
      },
      async cardPicks(player, eventId) {
        const { data, error } = await db.rpc("admin_card_picks", { player, event: eventId });
        if (error) throw friendly(error);
        return (data as Record<string, unknown>[]).map((r) => ({
          boutId: r.bout_id as string,
          position: Number(r.bout_position),
          segment: r.segment as Segment,
          fighterA: r.fighter_a as string,
          fighterB: r.fighter_b as string,
          aName: r.a_name as string,
          bName: r.b_name as string,
          winner: (r.winner as string | null) ?? null,
          method: (r.method as Method | null) ?? null,
          modelWinner: (r.model_winner as string | null) ?? null,
          modelMethod: (r.model_method as Method | null) ?? null,
        }));
      },
      async pick(player, eventId, pick) {
        const { data, error } = await db.rpc("admin_pick", {
          player,
          event: eventId,
          bout: pick?.boutId ?? null,
          pick_winner: pick?.winner ?? null,
          pick_method: pick?.method ?? null,
        });
        if (error) throw friendly(error);
        return Number(data);
      },
      async pickRandom(player, eventId) {
        const { data, error } = await db.rpc("admin_pick_random", { player, event: eventId });
        if (error) throw friendly(error);
        return Number(data);
      },
      async reminder(mode, eventId) {
        const body = { ...(eventId && { event: eventId }), ...(mode === "test" && { test: true }), ...(mode === "send" && { send: true }) };
        const { data, error } = await db.functions.invoke("pick-reminder", { body });
        if (error) {
          // The function's own message ("went out already", "the card has locked") is in the response.
          const detail = await (error as { context?: Response }).context?.json?.().catch(() => null);
          throw new BackendError((detail as { error?: string } | null)?.error ?? error.message);
        }
        const r = data as Record<string, unknown>;
        return {
          event: r.event as string,
          name: r.name as string,
          locksAt: r.locksAt as string,
          image: (r.image as string | null) ?? null,
          already: (r.already as ReminderResult["already"]) ?? null,
          recipients: r.recipients as number | undefined,
          nonePicked: r.none_picked as number | undefined,
          subject: r.subject as string | undefined,
          delivered: r.delivered as number | undefined,
          of: r.of as number | undefined,
        };
      },
      async users() {
        const { data, error } = await db.rpc("admin_users");
        if (error) throw friendly(error);
        return (data as Record<string, unknown>[]).map((u) => ({
          userId: u.user_id as string,
          displayName: (u.display_name as string | null) ?? null,
          email: (u.email as string | null) ?? null,
          provider: u.provider as string,
          createdAt: u.created_at as string,
          lastSignInAt: (u.last_sign_in_at as string | null) ?? null,
          picks: Number(u.picks),
          points: Number(u.points),
          leagues: Number(u.leagues),
          friends: Number(u.friends),
        }));
      },
      // Through our Worker, which holds the Cloudflare token and checks you're an admin.
      async visits(days) {
        const url: string | undefined = import.meta.env.VITE_VISITS_URL || undefined;
        if (!url) return null;
        const { data } = await db.auth.getSession();
        const res = await fetch(`${url}?days=${days}`, { headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } });
        const body = (await res.json().catch(() => null)) as (VisitStats & { error?: string }) | null;
        if (!res.ok || !body?.series) throw new BackendError(body?.error ?? "the visits service isn't answering");
        return body;
      },
      async usage(days, site) {
        const url: string | undefined = import.meta.env.VITE_VISITS_URL || undefined;
        if (!url) return null;
        const { data } = await db.auth.getSession();
        const res = await fetch(`${url.replace(/\/$/, "")}/posthog?days=${days}&site=${site}`, {
          headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        });
        const body = (await res.json().catch(() => null)) as (UsageStats & { error?: string }) | null;
        if (!res.ok) throw new BackendError(body?.error ?? "the stats service isn't answering");
        // The Worker's old code ignores /posthog and sends the visits back instead.
        if (!body?.funnel) throw new BackendError("the Worker is running its old code: paste worker/visits.js into it again");
        return body;
      },
      async reports() {
        const { data, error } = await db.rpc("admin_reports");
        if (error) throw friendly(error);
        return (data as Record<string, unknown>[]).map((r) => ({
          id: Number(r.id),
          createdAt: r.created_at as string,
          reason: r.reason as AdminReport["reason"],
          note: (r.note as string | null) ?? null,
          playerId: r.player as string,
          playerName: r.player_name as string,
          reportedName: r.reported_name as string,
          reporterName: r.reporter_name as string,
          openReports: Number(r.open_reports),
        }));
      },
      async resolveReport(id) {
        const { error } = await db.rpc("admin_resolve_report", { report: id });
        if (error) throw friendly(error);
      },
      async renamePlayer(player) {
        const { data, error } = await db.rpc("admin_rename_player", { player });
        if (error) throw friendly(error);
        return data as string;
      },
      async log(rows = 100) {
        const { data, error } = await db.rpc("admin_log", { max_rows: rows });
        if (error) throw friendly(error);
        return (data as { at: string; kind: string; event_id: string | null; detail: string | null }[]).map((r) => ({
          at: r.at,
          kind: r.kind,
          eventId: r.event_id,
          detail: r.detail,
        }));
      },
    },

    safety: {
      async report(player, reason, note) {
        const { error } = await db.rpc("report_player", { player, reason, note: note ?? null });
        if (error) throw friendly(error);
      },
      async block(player) {
        const { error } = await db.rpc("block_player", { player });
        blockedNames = null;
        if (error) throw friendly(error);
      },
      async unblock(player) {
        const { error } = await db.rpc("unblock_player", { player });
        blockedNames = null;
        if (error) throw friendly(error);
      },
      async blocked() {
        const { data, error } = await db.rpc("my_blocks");
        if (error) throw friendly(error);
        return (data as { user_id: string; display_name: string }[]).map((r) => ({ userId: r.user_id, displayName: r.display_name }));
      },
    },

    seen: {
      async list() {
        const { data, error } = await db.from("seen").select("item");
        if (error) throw friendly(error);
        return data.map((r) => r.item as string);
      },
      async add(items) {
        const id = await userId();
        const { error } = await db.from("seen").upsert(
          items.map((item) => ({ user_id: id, item })),
          { onConflict: "user_id,item", ignoreDuplicates: true },
        );
        if (error) throw friendly(error);
      },
    },
    friends: {
      async list() {
        const id = await userId().catch(() => null);
        if (!id) return [];
        const { data, error } = await db.rpc("my_friends");
        if (error) throw friendly(error);
        return (data as { user_id: string; display_name: string; avatar: string | null; status: Friend["status"] }[]).map((f) => ({
          userId: f.user_id,
          displayName: f.display_name,
          avatar: f.avatar,
          status: f.status,
        }));
      },
      async request(other) {
        const { data, error } = await db.rpc("friend_request", { other });
        if (error) throw friendly(error);
        return data as "requested" | "accepted";
      },
      async accept(other) {
        const { error } = await db.rpc("friend_accept", { other });
        if (error) throw friendly(error);
      },
      async remove(other) {
        const { error } = await db.rpc("friend_remove", { other });
        if (error) throw friendly(error);
      },
      async standings() {
        const { data, error } = await db.rpc("friends_standings");
        if (error) throw friendly(error);
        return (data as Record<string, unknown>[]).map(toRow);
      },
    },

    leagues: {
      async mine() {
        const id = await userId().catch(() => null);
        if (!id) return [];
        const { data, error } = await db.from("leagues").select("id, name, invite_code, owner_id").order("created_at");
        if (error) throw friendly(error);
        return data.map((l) => ({ id: l.id, name: l.name, inviteCode: l.invite_code, isOwner: l.owner_id === id }));
      },
      async create(name) {
        const created = await db.rpc("create_league", { league_name: name.trim() });
        if (created.error) throw friendly(created.error);
        const { data, error } = await db.from("leagues").select("id, name, invite_code").eq("id", created.data).single();
        if (error) throw friendly(error);
        return { id: data.id, name: data.name, inviteCode: data.invite_code, isOwner: true };
      },
      async join(inviteCode) {
        const { data, error } = await db.rpc("join_league", { code: inviteCode });
        if (error) throw friendly(error);
        return data as string;
      },
      async leave(leagueId) {
        const { error } = await db.rpc("leave_league", { league: leagueId });
        if (error) throw friendly(error);
      },
      async members(leagueId) {
        const { data, error } = await db.from("league_members").select("profiles!inner(display_name)").eq("league_id", leagueId);
        if (error) throw friendly(error);
        return data.map((m) => (m.profiles as unknown as { display_name: string }).display_name);
      },
      async standings(leagueId) {
        const { data, error } = await db.rpc("league_standings", { league: leagueId });
        if (error) throw friendly(error);
        return (data as Record<string, unknown>[]).map(toRow);
      },
      async cardStandings(leagueId) {
        const { data, error } = await db.rpc("league_card_standings", { league: leagueId });
        if (error) throw friendly(error);
        const rows = data as (Record<string, unknown> & { event_id: string; event_name: string; starts_on: string; scored: boolean; played: boolean })[];
        const first = rows[0];
        if (!first) return null;
        return {
          eventId: first.event_id,
          eventName: first.event_name,
          startsOn: first.starts_on,
          scored: first.scored,
          rows: rows.map((r) => ({ ...toRow({ ...r, events: r.played ? 1 : 0 }), played: r.played })),
        };
      },
      async champions(leagueId) {
        const { data, error } = await db.rpc("league_champions", { league: leagueId });
        if (error) throw friendly(error);
        return (data as { event_id: string; event_name: string; starts_on: string; display_name: string; avatar: string | null; points: number }[]).map((r) => ({
          eventId: r.event_id,
          eventName: r.event_name,
          startsOn: r.starts_on,
          displayName: r.display_name,
          avatar: r.avatar,
          points: r.points,
        }));
      },
      async titlesOf(userId) {
        const { data, error } = await db.rpc("league_titles", { player: userId });
        if (error) throw friendly(error);
        return (data as { event_id: string; event_name: string; starts_on: string; points: number; league_name: string | null }[]).map((r) => ({
          eventId: r.event_id,
          eventName: r.event_name,
          startsOn: r.starts_on,
          points: r.points,
          leagueName: r.league_name,
        }));
      },
    },
  };
  // Names in Pick'em, leagues and friends get the block treatment; your own profile and the
  // admin's panel don't.
  return { ...backend, pickem: masked(backend.pickem), leagues: masked(backend.leagues), friends: masked(backend.friends) };
}
