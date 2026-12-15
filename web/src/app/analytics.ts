// PostHog: what visitors do on the site (pages, clicks, the Pick'em funnel) and, for some
// visits, a recording of the screen. Only after the visitor says yes (AnalyticsConsent.tsx):
// before that, and after a no, PostHog isn't even downloaded and nothing is sent. Off on
// builds without VITE_POSTHOG_KEY (the POSTHOG_KEY repo variable in CI). The key is a public
// one: it can only send events, not read them.
//
// Events have to be named here, in EVENTS, so the list of what's recorded stays in one place.

import type { PostHog } from "posthog-js";

const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? "https://eu.i.posthog.com";
const CHOICE = "analytics-consent"; // localStorage: "yes" or "no"

export const analyticsEnabled = !!KEY;

export const EVENTS = {
  signedUp: "signed up", // chose a display name, so a new player
  picked: "picked", // a Pick'em pick saved
  leagueCreated: "league created",
  leagueJoined: "league joined",
  friendRequested: "friend request sent",
  shared: "shared", // a share image shared, downloaded or copied, or its link copied
} as const;
type EventName = (typeof EVENTS)[keyof typeof EVENTS];

let posthog: PostHog | null = null;
let loading: Promise<PostHog | null> | null = null;
// Who's signed in, kept for when PostHog arrives after them.
let person: { id: string; name: string | null } | null = null;

const site = () => (import.meta.env.DEV ? "dev" : window.location.hostname.startsWith("beta.") ? "beta" : "live");

function load(): Promise<PostHog | null> {
  if (!KEY) return Promise.resolve(null);
  loading ??= import("posthog-js").then(({ default: ph }) => {
    ph.init(KEY, {
      api_host: HOST,
      defaults: "2026-08-30", // PostHog's current settings: page views on every move within the app, page leaves
      person_profiles: "identified_only", // a person per signed-in player, not per visitor
      session_recording: { maskAllInputs: true }, // nothing typed is ever recorded
      loaded: (p) => p.register({ site: site() }), // the local and beta sites stay apart
    });
    posthog = ph;
    if (person) ph.identify(person.id, { display_name: person.name });
    return ph;
  });
  return loading;
}

/** The visitor's choice so far: null until they've answered. */
export function consent(): "yes" | "no" | null {
  if (!KEY) return "no";
  const v = localStorage.getItem(CHOICE);
  return v === "yes" || v === "no" ? v : null;
}

export function setConsent(yes: boolean) {
  localStorage.setItem(CHOICE, yes ? "yes" : "no");
  if (yes) {
    void load().then((ph) => ph?.opt_in_capturing());
  } else if (posthog) {
    // Said yes before, no now: stop, and forget this browser's id.
    posthog.opt_out_capturing();
    posthog.stopSessionRecording();
    posthog.reset();
  }
}

/** On every page load: start PostHog if the visitor said yes before. */
export function startAnalytics() {
  if (consent() === "yes") void load();
}

/** The signed-in player (their account id, never their email), or null once signed out. */
export function identify(id: string | null, name: string | null) {
  const before = person?.id;
  person = id ? { id, name } : null;
  if (!posthog) return;
  if (id) posthog.identify(id, { display_name: name });
  else if (before) posthog.reset();
}

export function track(event: EventName, props?: Record<string, string | number | boolean | null>) {
  posthog?.capture(event, props);
}
