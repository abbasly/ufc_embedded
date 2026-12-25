// The app's own view of accounts and Pick'em, independent of any backend: features use these
// types and the Backend interface, never Supabase directly, so the backend can be swapped.

export interface User {
  id: string;
  email: string | null;
}

/** What anyone can see of a player: name, picture, when they joined. */
export interface PublicProfile {
  id: string;
  displayName: string;
  avatar: string | null;
  joinedOn: string; // yyyy-mm-dd
}

export interface Profile {
  id: string;
  displayName: string;
  avatar: string | null; // a fighter's public id: their photo is the profile picture
  notifyFriendRequests: boolean; // email me when someone sends a friend request
  notifyResults: boolean; // email me how I did after each card
}

export type Method = "KO/TKO" | "SUB" | "DEC";
export const METHODS: Method[] = ["KO/TKO", "SUB", "DEC"];

/** Where a bout sits on the card, as the UFC bills it. */
export type Segment = "main" | "prelims" | "early";

export interface PickemEvent {
  id: string;
  name: string;
  startsOn: string; // yyyy-mm-dd
  locksAt: string; // ISO time: picks close then
  scoredAt: string | null;
}

export interface PickemBout {
  id: string;
  eventId: string;
  position: number; // running order, main event first
  fighterA: string; // public fighter ids, as on the site
  fighterB: string;
  aName: string;
  bName: string;
  modelPA: number | null;
  marketPA: number | null;
  segment: Segment;
  title: boolean; // a championship fight
  outcome: "win" | "draw" | "nc" | null; // null until fought
  winner: string | null; // the result, once in
  method: Method | null;
}

export interface Pick {
  boutId: string;
  winner: string;
  method: Method | null;
}

/** A league-mate's pick, visible once the card has locked. */
export interface MatePick {
  displayName: string;
  avatar: string | null;
  boutId: string;
  winner: string;
  method: Method | null;
}

/** A league-mate who has picked a bout (but not whom: that shows after the lock). */
export interface MateWhoPicked {
  boutId: string;
  displayName: string;
  avatar: string | null;
}

/** How many players picked each fighter: bout id -> fighter id -> picks. Empty until the lock. */
export type PickSplit = Record<string, Record<string, number>>;

/** A private group of friends with its own leaderboard, joined with an invite code. */
export interface League {
  id: string;
  name: string;
  inviteCode: string;
  isOwner: boolean;
}

export type Rarity = "common" | "rare" | "epic" | "legendary";
export type PackReason = "played" | "podium" | "league" | "welcome";

/** A free pack waiting to be opened. */
export interface UnopenedPack {
  id: string;
  eventId: string;
  eventName: string;
  reason: PackReason;
}

/** One card drawn from a pack. */
export interface PackCard {
  slot: number;
  fighterId: string;
  name: string;
  rarity: Rarity;
}

/** A card a player owns from packs: the same fighter at the same rarity counts as copies. */
export interface OwnedCard {
  fighterId: string;
  name: string;
  rarity: Rarity;
  copies: number;
}

/** Someone who topped a league on a finished card (a tie has one row per winner). */
export interface LeagueChampion {
  eventId: string;
  eventName: string;
  startsOn: string;
  displayName: string;
  avatar: string | null;
  points: number;
}

/** A league card a player won. ``leagueName`` is null unless you're in that league. */
export interface LeagueTitle {
  eventId: string;
  eventName: string;
  startsOn: string;
  points: number;
  leagueName: string | null;
}

export interface LeaderboardRow {
  displayName: string;
  avatar: string | null;
  points: number;
  correct: number;
  picked: number;
  events: number;
}

/** A league's board for its latest card: its members' points on it, and the model's. */
export interface LeagueCard {
  eventId: string;
  eventName: string;
  startsOn: string;
  scored: boolean; // false while it's being fought
  rows: (LeaderboardRow & { played: boolean })[]; // best first; members who didn't play it last
}

/** A pick on a fought bout, with the bout and its result: a player's pick history. */
export interface PastPick {
  pick: Pick;
  bout: PickemBout;
  eventName: string;
  startsOn: string;
}

/** One player's points on one finished card (for the race between players over cards). */
export interface RaceScore {
  eventId: string;
  eventName: string;
  startsOn: string;
  displayName: string;
  avatar: string | null;
  points: number;
  correct: number;
  live?: boolean; // the card is still being fought
}

/** One line's step in the overall race, worked out by the database when a card is scored. */
export interface RaceBoardStep {
  displayName: string;
  avatar: string | null;
  eventId: string;
  eventName: string;
  startsOn: string;
  total: number;
  gained: number;
  place: number;
  tied: boolean;
  position: number;
  players: number; // how many players the overall board ranks
  live: boolean; // the card is still being fought
}

/** Someone's pick on a fought bout, one you may see (yours, friends', league-mates', the model's). */
export interface VisiblePick {
  displayName: string;
  avatar: string | null;
  pick: Pick;
  bout: PickemBout;
}

export interface VisitDay {
  date: string; // yyyy-mm-dd
  visits: number;
  pageViews: number;
}

/** The site's traffic over a period (Cloudflare Web Analytics, admins only). */
export interface VisitStats {
  days: number;
  visits: number;
  pageViews: number;
  series: VisitDay[]; // oldest first, every day of the period
  countries: { country: string; visits: number }[]; // ISO codes, most visits first
}

/** What visitors who allowed analytics did on the site (PostHog, admins only). */
export interface UsageStats {
  days: number;
  site: "live" | "beta" | "dev";
  project: string; // PostHog's project id, for links into it
  people: number; // different people over the period
  returning: number; // of them, seen on more than one day
  visits: number; // sessions
  pageViews: number;
  series: { date: string; people: number; visits: number; pageViews: number }[];
  funnel: { visitors: number; sawPickem: number; signedUp: number; picked: number; inLeague: number };
  sections: { name: string; people: number; views: number }[];
  pages: { path: string; views: number; people: number }[];
  referrers: { source: string; visits: number }[];
  devices: { device: string; people: number }[];
  actions: Record<string, { count: number; people: number }>;
  shares: { how: string; count: number }[];
  errors: Record<string, string>; // parts PostHog couldn't answer
}

/** Another player, by how often they pick the same fighter as someone. */
export interface ClosestPredictor {
  displayName: string;
  avatar: string | null;
  shared: number; // locked fights both picked
  agreed: number; // of those, the same fighter
}

/** How the signed-in user did on one scored event. */
export interface EventScore {
  eventId: string;
  name: string;
  startsOn: string;
  points: number;
  correct: number;
  picked: number;
}

/** A friend, or an open friend request: "incoming" (they asked you) or "outgoing" (you asked). */
export interface Friend {
  userId: string;
  displayName: string;
  avatar: string | null;
  status: "friends" | "incoming" | "outgoing";
}

/** One bout of a card in the admin's "pick for a player" view: the player's pick and the model's. */
export interface AdminCardPick {
  boutId: string;
  position: number;
  segment: Segment;
  fighterA: string;
  fighterB: string;
  aName: string;
  bName: string;
  winner: string | null;
  method: Method | null;
  modelWinner: string | null;
  modelMethod: Method | null;
}

/** The pick reminder for a card: a check (who'd get it), a test to yourself, or the send. */
export interface ReminderResult {
  event: string;
  name: string;
  locksAt: string;
  image: string | null;
  /** Sent already (a card's reminder goes out once). */
  already: { sentAt: string; recipients: number } | null;
  recipients?: number;
  nonePicked?: number;
  subject?: string;
  delivered?: number;
  of?: number;
}

/** One account, as the admin panel lists it. */
export interface AdminUser {
  userId: string;
  displayName: string | null; // null: signed up, no display name yet
  email: string | null;
  provider: string; // "google" or "email"
  createdAt: string;
  lastSignInAt: string | null;
  picks: number;
  points: number;
  leagues: number;
  friends: number;
}

/** Why a player was reported. */
export type ReportReason = "offensive_name" | "cheating" | "spam" | "other";

/** An open report, for the admin. */
export interface AdminReport {
  id: number;
  createdAt: string;
  reason: ReportReason;
  note: string | null;
  playerId: string;
  playerName: string; // their name now
  reportedName: string; // their name when reported
  reporterName: string;
  openReports: number; // open reports against this player, this one included
}

/** Everything the app asks of a backend. One implementation today (Supabase, supabase.ts). */
export interface GoatResults {
  total: number; // votes in all
  top: { fighter: string; votes: number }[];
}

export interface Backend {
  auth: {
    currentUser(): Promise<User | null>;
    /** Calls back on sign-in and sign-out; returns the unsubscribe function. */
    onChange(callback: (user: User | null) => void): () => void;
    signInWithGoogle(): Promise<void>;
    /** Finishes a link from one of our emails (confirm the address, reset the password) when
     * the page was opened from one: links point at this site (?token_hash=...&type=...), not at
     * the backend. Returns what the link was for, or null if the page wasn't opened from one. */
    finishEmailLink(): Promise<"confirmed" | "recovery" | null>;
    /** Creates an account with email and password. "confirm": an email went out to confirm
     * the address first (the usual case); "signed-in": no confirmation needed. */
    signUp(email: string, password: string): Promise<"confirm" | "signed-in">;
    signInWithPassword(email: string, password: string): Promise<void>;
    /** Emails a link that opens the site to set a new password (see onPasswordRecovery). */
    sendPasswordReset(email: string): Promise<void>;
    /** Calls back when someone arrives from a password-reset link; returns the unsubscribe. */
    onPasswordRecovery(callback: () => void): () => void;
    /** Sets a new password for the signed-in user. */
    updatePassword(password: string): Promise<void>;
    signOut(): Promise<void>;
    /** Deletes the account and everything that belongs to it. */
    deleteAccount(): Promise<void>;
  };
  profiles: {
    mine(): Promise<Profile | null>;
    create(displayName: string): Promise<Profile>;
    update(changes: { displayName?: string; avatar?: string | null; notifyFriendRequests?: boolean; notifyResults?: boolean }): Promise<void>;
    /** Everything stored about the signed-in user, for "Download my data" (GDPR Art. 15/20). */
    exportMine(): Promise<Record<string, unknown>>;
    /** A player's public profile, by display name (null if there's no such player). */
    byName(displayName: string): Promise<PublicProfile | null>;
  };
  pickem: {
    /** Recent and upcoming events, earliest first (the latest one if there's nothing recent). */
    events(): Promise<PickemEvent[]>;
    /** One event with its bouts, in running order. */
    card(eventId: string): Promise<{ event: PickemEvent; bouts: PickemBout[] } | null>;
    /** Everyone's points on one scored event, best first. */
    eventLeaderboard(eventId: string, limit?: number): Promise<LeaderboardRow[]>;
    myPicks(eventId: string): Promise<Pick[]>;
    pick(pick: Pick): Promise<void>;
    unpick(boutId: string): Promise<void>;
    leaderboard(limit?: number): Promise<LeaderboardRow[]>;
    /** League-mates' picks on an event (empty until it locks). */
    matesPicks(eventId: string): Promise<MatePick[]>;
    /** Which league-mates have picked each bout (any time; not whom). */
    matesWhoPicked(eventId: string): Promise<MateWhoPicked[]>;
    /** How everyone picked, in counts (empty until it locks). */
    pickSplit(eventId: string): Promise<PickSplit>;
    /** The signed-in user's scored events, latest first. */
    myScores(): Promise<EventScore[]>;
    /** Any player's scored events, latest first (scores are public, like the leaderboard). */
    scoresOf(userId: string): Promise<EventScore[]>;
    /** A player's picks on fought bouts, as far as you may see them: your own; friends' and
     * league-mates'; the model's (public). Empty for anyone else. */
    pickHistory(userId: string): Promise<PastPick[]>;
    /** Hands out any packs you've earned, and lists the ones still to open. */
    claimPacks(): Promise<UnopenedPack[]>;
    /** Opens one of your packs: the draw is done by the backend. */
    openPack(packId: string): Promise<PackCard[]>;
    /** The cards a player has pulled from packs (public). */
    packCards(userId: string): Promise<OwnedCard[]>;
    /** Which starter badges a player has earned (public: says nothing about their picks). */
    starterBadges(userId: string): Promise<string[]>;
    /** Who picks most like this player, most alike first, among the picks you may see. */
    closestPredictors(userId: string): Promise<ClosestPredictor[]>;
    /** These players' points on every card with scores, a card being fought too (public, like
     * the leaderboard): a league's or your friends' race. */
    raceScores(players: string[]): Promise<RaceScore[]>;
    /** The overall race, small: the top five at the latest card plus ``me`` and the model. */
    raceBoard(me?: string): Promise<RaceBoardStep[]>;
    /** Every pick on a fought bout that you may see: yours, friends', league-mates', the
     * model's (the database decides; nobody else's). */
    visiblePicks(): Promise<VisiblePick[]>;
  };
  /** The GOAT vote on the Elo page: one fighter per player, changeable; the totals are public. */
  goat: {
    /** The ``top`` fighters with the most votes, most first, and how many votes there are in all. */
    results(top?: number): Promise<GoatResults>;
    /** The signed-in player's vote (a fighter id), or null. */
    mine(): Promise<string | null>;
    /** Vote for a fighter, or take the vote back (null). Players only. */
    vote(fighter: string | null): Promise<void>;
  };
  /** The owner's panel. Everything but ``isAdmin`` is refused unless you're an admin. */
  admin: {
    isAdmin(): Promise<boolean>;
    overview(): Promise<{ metric: string; value: number }[]>;
    users(): Promise<AdminUser[]>;
    log(rows?: number): Promise<{ at: string; kind: string; eventId: string | null; detail: string | null }[]>;
    /** Traffic for the last ``days`` days (7, 30 or 90); null when visit stats are off. */
    visits(days: number): Promise<VisitStats | null>;
    /** PostHog's numbers, through the same Worker; null when there's no Worker. */
    usage(days: number, site: UsageStats["site"]): Promise<UsageStats | null>;
    /** A player's picks on a card, every bout, with the model's next to them. */
    cardPicks(player: string, eventId: string): Promise<AdminCardPick[]>;
    /** Fill a player's missing picks: one bout with the given pick, one bout with the model's
     * (no winner), or every missing bout with the model's (no bout). Never overwrites their own
     * picks; refused once the card has locked. Resolves to how many picks were added. */
    pick(player: string, eventId: string, pick?: { boutId: string; winner?: string; method?: Method | null }): Promise<number>;
    /** Fill every missing pick at random (a coin flip; methods at about the UFC's rates). Never
     * overwrites their own picks; refused once the card has locked. Resolves to how many it added. */
    pickRandom(player: string, eventId: string): Promise<number>;
    /** The pick reminder for the next open card (or ``eventId``): "check" who'd get it, send
     * yourself a "test", or "send" it to everyone (once per card). */
    reminder(mode: "check" | "test" | "send", eventId?: string): Promise<ReminderResult>;
    /** Open reports, newest first. */
    reports(): Promise<AdminReport[]>;
    /** Dismiss a report. */
    resolveReport(id: number): Promise<void>;
    /** Give a player a neutral name (closes their open reports); resolves to the new name. */
    renamePlayer(userId: string): Promise<string>;
  };
  /** Reporting and blocking players. A blocked player can't be friends with you either way,
   * and shows to you as "Blocked player" wherever names are listed; they aren't told. */
  safety: {
    report(userId: string, reason: ReportReason, note?: string): Promise<void>;
    block(userId: string): Promise<void>;
    unblock(userId: string): Promise<void>;
    /** The players you've blocked. */
    blocked(): Promise<{ userId: string; displayName: string }[]>;
  };
  /** What the signed-in player has been shown: opened cards, announced badges. */
  seen: {
    list(): Promise<string[]>;
    add(items: string[]): Promise<void>;
  };
  /** Mutual friends: one asks, the other accepts. */
  friends: {
    /** Your friends and open requests. */
    list(): Promise<Friend[]>;
    /** Ask someone to be friends (accepts instead, if they already asked you). */
    request(userId: string): Promise<"requested" | "accepted">;
    accept(userId: string): Promise<void>;
    /** Unfriend, decline, or take back a request. */
    remove(userId: string): Promise<void>;
    /** You and your friends, by points. */
    standings(): Promise<LeaderboardRow[]>;
  };
  leagues: {
    mine(): Promise<League[]>;
    create(name: string): Promise<League>;
    /** Join by invite code; returns the league's id. */
    join(inviteCode: string): Promise<string>;
    leave(leagueId: string): Promise<void>;
    standings(leagueId: string): Promise<LeaderboardRow[]>;
    /** The league's latest card, with the model alongside its members (members only); null
     * before any member has points. */
    cardStandings(leagueId: string): Promise<LeagueCard | null>;
    /** The display names of a league's members (members only). */
    members(leagueId: string): Promise<string[]>;
    /** Who won each finished card in a league, latest first (members only). */
    champions(leagueId: string): Promise<LeagueChampion[]>;
    /** The league cards a player has won, latest first (public; league names are members-only). */
    titlesOf(userId: string): Promise<LeagueTitle[]>;
  };
}

/** A failure to show the user (e.g. "that name is taken"), as opposed to a bug. */
export class BackendError extends Error {}
