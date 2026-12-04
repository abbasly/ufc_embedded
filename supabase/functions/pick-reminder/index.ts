// A one-off "pick your fights" email before a card (first used for UFC 334). Called from the
// admin panel (a signed-in admin: their session, checked against public.admins) or by hand with
// the REMINDER_TOKEN secret as the x-reminder-token header:
//   {}                                       a dry run for the next open card: who'd get it, the email
//   {"event": "<id>"}                        the same for that card
//   {"test": true}                           send it to yourself (admins only: your account's address)
//   {"only": "<address>"}                    send it to one address (token only)
//   {"send": true}                           send it to everyone it's for, once per card
// Optional "image": a banner, a file in web/public/email/ or a full URL; without one the card's
// own <event id>.gif is used if the site has it. Goes to accounts with a confirmed email that
// haven't turned emails off and haven't picked the whole main card yet. A card's reminder goes
// out once (public.reminder_sends); a second "send" is refused.

import { createClient } from "jsr:@supabase/supabase-js@2";

import { SITE } from "../_shared/layout.ts";
import { type Bout, reminder } from "./reminder.ts";

const MODEL_PLAYER = "the_model";
const BATCH = 100; // Resend's batch limit
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type, x-reminder-token",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { "content-type": "application/json", ...CORS } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Who's asking: the token (by hand), or a signed-in admin (the panel).
  const token = Deno.env.get("REMINDER_TOKEN");
  const byToken = !!token && req.headers.get("x-reminder-token") === token;
  let adminEmail: string | null = null;
  if (!byToken) {
    const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    const user = jwt ? (await db.auth.getUser(jwt)).data.user : null;
    const admin = user ? await db.from("admins").select("user_id").eq("user_id", user.id).maybeSingle() : null;
    if (!user || !admin?.data) return json(403, { error: "forbidden" });
    adminEmail = user.email ?? null;
  }

  const body = await req.json().catch(() => ({}));
  const { send, only, test } = body as { send?: boolean; only?: string; test?: boolean };
  let { event, image } = body as { event?: string; image?: string };
  if (only && !byToken) return json(403, { error: "only with the token; use test to send yourself one" });

  // The card: as asked, or the next one whose picks are still open.
  if (typeof event !== "string") {
    const next = await db.from("events").select("id").gt("locks_at", new Date().toISOString()).order("locks_at").limit(1).maybeSingle();
    if (!next.data) return json(400, { error: "no open card" });
    event = next.data.id as string;
  }
  // The banner: as asked, or the card's own animated one if the site has it.
  if (!image) {
    const own = `${event}.gif`;
    const head = await fetch(`${SITE}/email/${own}`, { method: "HEAD" }).catch(() => null);
    if (head?.ok) image = own;
  }

  const [ev, bouts, profiles, sent] = await Promise.all([
    db.from("events").select("id, name, locks_at").eq("id", event).single(),
    db.from("bouts").select("id, position, a_name, b_name, segment, title").eq("event_id", event).eq("segment", "main"),
    db.from("profiles").select("id, display_name, notify_results"),
    db.from("reminder_sends").select("sent_at, recipients").eq("event_id", event).maybeSingle(),
  ]);
  if (ev.error || bouts.error || profiles.error) return json(500, { error: ev.error?.message ?? bouts.error?.message ?? profiles.error?.message });
  if (new Date(ev.data.locks_at) <= new Date()) return json(400, { error: "the card has locked" });
  const main = bouts.data as Bout[];

  const picks = await db.from("picks").select("user_id, bout_id").in("bout_id", main.map((b) => b.id));
  if (picks.error) return json(500, { error: picks.error.message });
  const pickedBy = new Map<string, number>();
  for (const p of picks.data) pickedBy.set(p.user_id, (pickedBy.get(p.user_id) ?? 0) + 1);

  // Every confirmed address (one page holds 1000; there are far fewer accounts).
  const users = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (users.error) return json(500, { error: users.error.message });
  const emailOf = new Map(users.data.users.filter((u) => u.email && u.email_confirmed_at).map((u) => [u.id, u.email!]));

  const to = profiles.data
    .filter((p) => p.display_name !== MODEL_PLAYER && p.notify_results !== false && emailOf.has(p.id))
    .map((p) => ({ to: emailOf.get(p.id)!, picked: pickedBy.get(p.id) ?? 0 }))
    .filter((r) => r.picked < main.length);

  const card = { event: ev.data.id, name: ev.data.name, locksAt: ev.data.locks_at, image: image ?? null };
  const already = sent.data ? { sentAt: sent.data.sent_at, recipients: sent.data.recipients } : null;
  const sample = reminder(ev.data.name, event, ev.data.locks_at, main, 2, image);
  if (!send && !only && !test) {
    return json(200, { ...card, already, recipients: to.length, none_picked: to.filter((r) => r.picked === 0).length, subject: sample.subject, text: sample.text });
  }
  if (send && already) return json(409, { error: `this card's reminder went out already (${already.recipients} players)`, already });
  if (test && !adminEmail) return json(400, { error: "no address on your account" });
  const list = test ? [{ to: adminEmail!, picked: 2 }] : only ? [{ to: String(only), picked: 2 }] : to;
  const emails = list.map((r) => ({ to: r.to, ...reminder(ev.data.name, event!, ev.data.locks_at, main, r.picked, image) }));

  let delivered = 0;
  const failed: string[] = [];
  for (let i = 0; i < emails.length; i += BATCH) {
    const batch = emails.slice(i, i + BATCH);
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify(batch.map((e) => ({ from: "UFC Embedded <noreply@anarli.com>", to: e.to, subject: e.subject, html: e.html, text: e.text }))),
    });
    if (res.ok) delivered += batch.length;
    else failed.push(`${res.status} ${await res.text()}`);
  }
  // Remember a real send, so it can't go out twice.
  if (send && delivered > 0) {
    await db.from("reminder_sends").insert({ event_id: event, recipients: delivered });
    await db.from("pickem_log").insert({ kind: "reminder", event_id: event, detail: `pick reminder to ${delivered} players` });
  }
  return json(failed.length ? 502 : 200, { ...card, delivered, of: emails.length, failed });
});
