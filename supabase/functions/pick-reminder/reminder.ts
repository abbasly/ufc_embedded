// The reminder email itself (index.ts sends it). Everything comes from the card: the headline
// is the main event ("for the belt" only if it's a title fight), the lock time from locks_at.
// Short blocks rather than sentences: when picks lock, where you stand, the rest of the card.

import { escape, layout, SITE } from "../_shared/layout.ts";

export interface Bout {
  id: string;
  position: number;
  a_name: string;
  b_name: string;
  segment: string;
  title: boolean;
}

const BERLIN = { timeZone: "Europe/Berlin" } as const;
const surname = (n: string) => n.split(" ").at(-1)!;

/** `image`: optional banner, a file in web/public/email/ (e.g. "ufc-334.jpg") or a full URL. */
export function reminder(name: string, eventId: string, locksAt: string, main: Bout[], picked: number, image?: string) {
  const card = `${SITE}/pickem?event=${encodeURIComponent(eventId)}`;
  const locks = new Date(locksAt);
  const lock = `${locks.toLocaleDateString("en-GB", { ...BERLIN, weekday: "short", day: "numeric", month: "short" })}, ${locks.toLocaleTimeString("en-GB", { ...BERLIN, hour: "2-digit", minute: "2-digit", timeZoneName: "short" })}`;
  const day = locks.toLocaleString("en-GB", { ...BERLIN, weekday: "long" });
  const [headline, ...rest] = [...main].sort((a, b) => a.position - b.position);
  const short = name.split(":")[0]!;
  const versus = `${surname(headline!.a_name)} vs ${surname(headline!.b_name)}`;
  const belt = headline!.title ? " for the belt" : "";
  const status = `You've picked ${picked} of ${main.length} main-card fights`;
  const src = image && (image.startsWith("http") ? image : `${SITE}/email/${image}`);

  // The rest of the main card, one fight per row.
  const rows = rest
    .map(
      (b) => `<tr><td style="padding:7px 0;border-top:1px solid #ececef;font-size:14px;color:#1b1c20;">
  <b>${escape(surname(b.a_name))}</b> <span style="color:#9a9ba1;">vs</span> <b>${escape(surname(b.b_name))}</b>${b.title ? ` <span style="font-size:11px;font-weight:700;color:#b08900;">TITLE</span>` : ""}
</td></tr>`,
    )
    .join("");

  const body = `<div style="background:#fff1f1;border-left:4px solid #e03131;border-radius:4px;padding:10px 14px;margin:0 0 10px;font-size:15px;font-weight:700;color:#c92a2a;">Picks lock ${escape(lock)}</div>
<div style="font-size:14px;color:#3a3b40;margin:0 0 18px;">${escape(status)}</div>
<div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#6b6c72;margin:0 0 2px;">Also on the main card</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
<div style="font-size:13px;color:#6b6c72;margin:12px 0 0;">Main card <b style="color:#1b1c20;">10 pts</b> &middot; prelims <b style="color:#1b1c20;">1 pt</b></div>`;

  const html = layout({
    preheader: `Picks lock ${lock}. ${status}.`,
    heading: `${escape(versus)}${belt}`,
    image: src ? { src, alt: `${short}: ${headline!.a_name} vs ${headline!.b_name}`, href: card } : undefined,
    body,
    button: { label: "Pick your fights", href: card },
    small: "A one-off reminder before the card. You get it because you have a UFC Embedded account.",
  });
  const text = `${short}: ${headline!.a_name} vs ${headline!.b_name}${belt}.\n\nPicks lock ${lock}. ${status}.\n\nAlso on the main card: ${rest.map((b) => `${surname(b.a_name)} vs ${surname(b.b_name)}`).join(", ")}.\n\nPick your fights: ${card}\n\nA one-off reminder before the card. You get it because you have a UFC Embedded account.`;
  return { subject: `${short}: ${versus}${belt}, picks lock ${day}`, html, text };
}
