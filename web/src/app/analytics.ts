// PostHog: what visitors do on the site (pages, clicks, the Pick'em funnel) and, for some
// visits, a recording of the screen. While ASK_CONSENT is off (for now, during development) it
// runs for every visitor unless they switch it off on the privacy page; with it on, only after
// they say yes (AnalyticsConsent.tsx), and until then PostHog isn't even downloaded. Off on
// builds without VITE_POSTHOG_KEY (the POSTHOG_KEY repo variable in CI). The key is a public
// one: it can only send events, not read them.
//
// Events have to be named here, in EVENTS, so the list of what's recorded stays in one place.

import type { PostHog } from "posthog-js";

const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? "https://eu.i.posthog.com";
const CHOICE = "analytics-consent"; // localStorage: "yes" or "no"
/** Ask before recording (the cookie card)? Off for now: everyone is recorded unless they opt
 * out on the privacy page. Turn on before the site is properly public. */
export const ASK_CONSENT = false;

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
  if (v === "yes" || v === "no") return v;
  return ASK_CONSENT ? null : "yes"; // not asking: on until they switch it off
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
