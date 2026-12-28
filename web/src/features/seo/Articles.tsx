// The pages search engines read (fighters, cards, fights, indexes), in plain HTML with no app
// dependencies, so the same components can be turned into static files at build time
// (scripts/route-previews.mjs) and shown inside the app (SeoPage.tsx). Links are ordinary links:
// every one of these pages exists as its own file.

import { type CSSProperties, type ReactNode, useState } from "react";

import { CountUp } from "./CountUp";
import { useMediaQuery } from "@mantine/hooks";

import { EloChart } from "./EloChart";
import { StyleRadar } from "./StyleRadar";
import type { CardPage, FighterPage, FightPage, FightSummary, IndexPage, Link, SeoPageModel, SimilarPage } from "./content";

const NOT_ADVICE_TEXT = "Predictions are for fun, not betting advice.";
import { Flag } from "../../components/Flag";
import { Highlight } from "./Highlight";
import { isMouse } from "../../components/pointer";
import { matchBar } from "../../data/styleMap";

const base = import.meta.env.BASE_URL;
const href = (path: string) => `${base}${path}/`;
const dateText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function Name({ link }: { link: Link }) {
  return link.path ? <a href={href(link.path)}>{link.name}</a> : <>{link.name}</>;
}

function Crumbs({ trail }: { trail: { name: string; path: string | null }[] }) {
  return (
    <nav className="seo-crumbs" aria-label="Breadcrumb">
      <a href={base}>Home</a>
      {trail.map((t) => (
        <span key={t.name}>
          {" / "}
          {t.path ? <a href={href(t.path)}>{t.name}</a> : t.name}
        </span>
      ))}
    </nav>
  );
}

/** "22-7-0" with the wins green, the losses red and the draws grey. */
function RecordValue({ record }: { record: string }) {
  const [w, l, d] = record.split("-");
  return (
    <b className="seo-record" aria-label={`${w} wins, ${l} losses, ${d} draws`}>
      <span data-r="w">
        <CountUp to={Number(w)} delay={150} />
      </span>
      -
      <span data-r="l">
        <CountUp to={Number(l)} delay={150} />
      </span>
      -
      <span data-r="d">
        <CountUp to={Number(d)} delay={150} />
      </span>
    </b>
  );
}

/** Which block of the profile a fact is in: the record, the body, Elo, the career's dates. The
 * first of each block gets a divider above it. */
const FACT_BLOCKS: Record<string, string> = {
  Record: "record", "UFC record": "record", "UFC title fights": "record",
  Division: "body", Age: "body", Born: "body", Height: "body", Reach: "body",
  "Elo rating": "elo", "Final Elo": "elo", "Peak Elo": "elo",
  "First UFC fight": "dates", "Last UFC fight": "dates", "Last fight": "dates",
};
const factBlock = (label: string) => FACT_BLOCKS[label] ?? "other";

/** A small square photo, or an empty square of the same size. */
function Photo({ url, size }: { url: string | null; size: number }) {
  return url ? <img className="seo-photo" src={url} alt="" width={size} height={size} loading="lazy" /> : <span className="seo-photo" style={{ width: size, height: size }} />;
}

function Fighter({ page, card }: { page: FighterPage; card?: ReactNode }) {
  return (
    <>
      <Crumbs trail={[{ name: "Fighters", path: "fighters" }, { name: page.name, path: null }]} />
      <div className="seo-profile">
        <div className="seo-profile-main">
          <header className="seo-head">
            <div>
              <h1>
                {page.name} <Flag country={page.country} />
              </h1>
              {page.stats.rank && (
                <p className="seo-tags">
                  <span className="seo-tag">{page.stats.rank}</span>
                </p>
              )}
              {page.owner && <p className="seo-owner-intro">{page.intro}</p>}
            </div>
          </header>
          {/* The profile and the style at a glance, then every stat by group (like UFC Stats). */}
          <div className="seo-overview">
            {page.style && <StyleRadar groups={page.style.groups} color={page.style.color} name={page.name} note={fewFightsNote(page.style.fewFights)} />}
            <div className="seo-stats seo-stats-profile">
              <div>
                <h3>Profile</h3>
                <ul>
                  {page.facts.map((f, i) => (
                    <li
                      key={f.label}
                      className="seo-fact-in"
                      style={{ "--i": i } as CSSProperties}
                      data-block-start={(i > 0 && factBlock(f.label) !== factBlock(page.facts[i - 1]!.label)) || undefined}
                    >
                      <span className="seo-stat-label">{f.label}</span>
                      {page.owner && f.label === "Website" ? (
                        <b>
                          <a href={page.owner.site}>{f.value}</a>
                        </b>
                      ) : f.label === "Record" ? (
                        <RecordValue record={f.value} />
                      ) : /^\d+$/.test(f.value) ? (
                        <b>
                          <CountUp to={Number(f.value)} delay={150 + i * 80} />
                        </b>
                      ) : (f.label === "Height" || f.label === "Reach") && /\((\d+) cm\)/.test(f.value) ? (
                        // Counted up in centimetres, the feet and inches following along.
                        <b>
                          <CountUp
                            to={Number(/\((\d+) cm\)/.exec(f.value)![1])}
                            delay={150 + i * 80}
                            format={f.label === "Height" ? heightText : reachText}
                          />
                        </b>
                      ) : (
                        <b>{f.value}</b>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
        {/* In the static page the photo holds the card's place, so nothing jumps when it arrives. */}
        <div className="seo-card-col">
          {/* In the static page, a card-shaped stand-in with the photo where the card has it, so
              the card arrives in place instead of replacing a different picture. */}
          <div className="seo-card">
            {page.owner && page.image && !card ? (
              <figure className="seo-owner-photo">
                <img src={page.image.url} alt={`${page.name} as a kid, doing the splits in a taekwondo uniform`} width={440} height={337} loading="eager" />
                <figcaption>Taekwondo, as a kid. The closest I got to the cage.</figcaption>
              </figure>
            ) : card ? (
              <div className="seo-card-live">{card}</div>
            ) : (
              <div className="seo-card-skeleton" aria-hidden={!page.image}>
                {page.image && <img src={page.image.url} alt={page.name} width={256} height={150} loading="eager" />}
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Down to the fight history: in the middle, where the eye is after the stats. */}
      {page.history.length > 0 && (
        <a className="seo-jump" href="#fight-history">
          <span className="seo-form seo-form-mini" aria-hidden>
            {[...page.recent].reverse().map((r) => (
              <span key={`${r.date}${r.opponent.name}`} data-result={r.result}>
                {r.result}
              </span>
            ))}
          </span>
          <span>All {page.history.length} UFC fights</span>
          <span className="seo-jump-arrow" aria-hidden>
            ↓
          </span>
        </a>
      )}
      {page.owner && (
        <section>
          <h2>Track record</h2>
          <p className="seo-form" aria-label="The latest five, oldest to latest">
            {page.owner.record.slice(0, 5).map((r) => (
              <span key={r.when + r.where} data-result="W">
                W
              </span>
            ))}
            <span className="seo-form-note">degrees, research and olympiads, no losses on file</span>
          </p>
          <table className="seo-history">
            <thead>
              <tr>
                <th>Result</th>
                <th>Where</th>
                <th>What</th>
                <th className="seo-wide">Field</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {page.owner.record.map((r) => (
                <tr key={r.when + r.where}>
                  <td>
                    <span className="seo-result" data-result="W">
                      Win
                    </span>
                  </td>
                  <td>{r.where}</td>
                  <td>{r.what}</td>
                  <td className="seo-wide">{r.field}</td>
                  <td className="seo-history-date">{r.when}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {page.next && (
        <section>
          <h2>Next fight</h2>
          <p>
            <a href={href(page.next.fight)}>
              vs {page.next.opponent}
            </a>{" "}
            at {page.next.card}, {dateText(page.next.date)}.
            {page.next.chance !== null && ` Our model gives ${page.name} a ${page.next.chance}% chance.`}
          </p>
        </section>
      )}
      {page.video && <Highlight video={page.video} name={page.name} />}
      {page.elo.length > 1 && (
        <section>
          <h2>Elo over the years</h2>
          <PhoneSizedEloChart page={page} />
        </section>
      )}
      {page.history.length > 0 && (
        <section id="fight-history">
          <h2>UFC fight history</h2>
          {/* The form guide: the last five, oldest on the left. */}
          <p className="seo-form" aria-label="Last five fights, oldest to latest">
            {[...page.recent].reverse().map((r) => (
              <span key={`${r.date}${r.opponent.name}`} data-result={r.result}>
                {r.result}
              </span>
            ))}
            <span className="seo-form-note">
              {page.history.filter((r) => r.result === "W").length}-{page.history.filter((r) => r.result === "L").length} in the UFC
            </span>
          </p>
          <table className="seo-history">
            <thead>
              <tr>
                <th>Result</th>
                <th>Opponent</th>
                <th>Method</th>
                <th className="seo-wide">Round</th>
                <th className="seo-wide">Division</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {page.history.map((r) => (
                <tr key={`${r.date}${r.opponent.name}`}>
                  <td>
                    <span className="seo-result" data-result={r.result}>
                      {r.result === "W" ? "Win" : "Loss"}
                    </span>
                  </td>
                  <td>
                    <span className="seo-history-who">
                      <Photo url={r.opponent.image} size={28} />
                      <Name link={r.opponent} />
                      {r.title && <span className="seo-badge seo-badge-title">Title</span>}
                      {r.underdog !== null && <span className="seo-badge">Upset +{r.underdog}</span>}
                    </span>
                  </td>
                  <td>{r.method}</td>
                  <td className="seo-wide">{r.round ?? "–"}</td>
                  <td className="seo-wide">{r.division}</td>
                  <td className="seo-history-date">{new Date(`${r.date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="seo-note">UFC fights only (wins and losses); the record at the top is the whole professional record.</p>
        </section>
      )}
      {page.similar.length > 0 && (
        <section>
          <h2>Most similar fighters</h2>
          <ul className="seo-similar">
            {page.similar.map((s) => (
              <li key={s.name}>
                <Photo url={s.image} size={52} />
                <Name link={s} />
                <b>{s.similarity}</b>
              </li>
            ))}
          </ul>
          {page.similarPath && (
            <p>
              <a href={href(page.similarPath)}>All fighters like {page.name} →</a>
            </p>
          )}
        </section>
      )}
      {page.explore.length > 0 && (
        <section>
          <h2>Explore {page.name}</h2>
          <ul className="seo-explore">
            {page.explore.map((e) => (
              <li key={e.title}>
                <a href={/^https?:/.test(e.href) ? e.href : `${base}${e.href}`}>
                  <b>{e.title} →</b>
                  <span>{e.text}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** One fighter on a "fighters like X" page: place, photo, name, where they fight, the score. */
/** "Fighters like X": the radar with the chosen match drawn over it, beside the ranked list.
 * Hovering (or tapping) a fighter in the list puts them on the radar; it starts on the closest. */
function Similar({ page }: { page: SimilarPage }) {
  const [chosen, setChosen] = useState(0);
  const match = page.matches[chosen];
  return (
    <>
      <Crumbs trail={[{ name: "Fighters", path: "fighters" }, { name: page.name, path: page.fighterPath }, { name: "Similar fighters", path: null }]} />
      <header className="seo-simhead">
        <h1>Fighters like {page.name}</h1>
        {page.style && (
          <p className="seo-tags">
            <span className="seo-tag" style={{ "--style": page.style.color } as CSSProperties}>
              {page.style.name}
            </span>
            <span className="seo-sim-intro">{page.matches.length} closest by fighting style · style match out of 99</span>
          </p>
        )}
      </header>
      <div className="seo-simgrid">
        {page.style && <StyleRadar groups={page.style.groups} color={page.style.color} name={page.name} compare={match} />}
        <ol className="seo-simlist">
          {page.matches.map((row, i) => (
            <li
              key={row.name}
              data-on={i === chosen || undefined}
              style={{ "--style": row.style?.color ?? "#868e96" } as CSSProperties}
              onPointerEnter={(e) => isMouse(e) && setChosen(i)}
              onClick={() => setChosen(i)}
            >
              <span className="seo-sim-place">{i + 1}</span>
              <Photo url={row.image} size={34} />
              <span className="seo-simlist-who">
                <Name link={row} />
                <span>{row.division}</span>
              </span>
              <span className="seo-sim-score" aria-label={`Style match ${row.similarity} of 99`}>
                <b>{row.similarity}</b>
                <span className="seo-sim-bar" aria-hidden>
                  <span style={{ width: `${matchBar(row.similarity)}%` }} />
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      {page.division.rows.length > 0 && (
        <section>
          <h2>Closest at {page.division.name}</h2>
          <ul className="seo-simchips">
            {page.division.rows.map((row) => (
              <li key={row.name}>
                <Photo url={row.image} size={28} />
                <Name link={row} />
                <b>{row.similarity}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="seo-links">
        <a href={href(page.fighterPath)}>{page.name.split(" ").at(-1)}'s fighter page</a>
        <a href={`${base}fighter-lab?fighter=${page.id}`}>See them together in Fighter Lab</a>
        <a href={`${base}predictor?a=${page.id}`}>Predict a fight</a>
      </p>
    </>
  );
}

const SEGMENTS: { key: FightSummary["segment"]; name: string }[] = [
  { key: "main", name: "Main card" },
  { key: "prelims", name: "Prelims" },
  { key: "early", name: "Early prelims" },
];

/** One side of a bout: photo (or initials), name and flag; the picked side lit up. */
function Corner({ name, image, country, picked, side }: { name: string; image: string | null; country: FightSummary["aCountry"]; picked: boolean | null; side: "a" | "b" }) {
  return (
    <span className="seo-corner" data-side={side} data-picked={picked === null ? undefined : picked ? "yes" : "no"}>
      {image ? <img className="seo-corner-photo" src={image} alt="" width={56} height={56} loading="lazy" /> : <span className="seo-corner-photo">{name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>}
      <span className="seo-corner-name">
        {name} <Flag country={country} />
      </span>
    </span>
  );
}

/** A bout, face to face: both fighters, the model's call between them; a link to the fight's
 * page, or (``big``, on that page itself) a larger face-off that links nowhere. */
function Bout({ f, big = false }: { f: FightSummary; big?: boolean }) {
  const Box = big ? "div" : "a";
  return (
    <Box className="seo-bout" data-big={big || undefined} {...(big ? {} : { href: href(f.path) })}>
      <Corner side="a" name={f.a.name} image={f.aImage} country={f.aCountry} picked={f.favourite && f.favourite === "a"} />
      <span className="seo-bout-call">
        {(f.main || f.title) && <span className="seo-bout-tags">{[f.main && "Main event", f.title && "Title"].filter(Boolean).join(" · ")}</span>}
        {f.pick ? (
          <>
            <b>{f.pick.pct}%</b>
            <span>{f.pick.method ? `by ${f.pick.method}` : f.pick.source === "bookies" ? "the odds" : ""}</span>
          </>
        ) : (
          <span>No pick yet</span>
        )}
      </span>
      <Corner side="b" name={f.b.name} image={f.bImage} country={f.bCountry} picked={f.favourite && f.favourite === "b"} />
    </Box>
  );
}

function Card({ page }: { page: CardPage }) {
  return (
    <>
      <Crumbs trail={[{ name: "UFC cards", path: "cards" }, { name: page.name, path: null }]} />
      <header>
        <h1>{page.name} predictions</h1>
        <p>{page.intro}</p>
      </header>
      {SEGMENTS.map(({ key, name }) => {
        const fights = page.fights.filter((f) => f.segment === key);
        if (!fights.length) return null;
        return (
          <section key={key}>
            <h2>{name}</h2>
            <ul className="seo-bouts">
              {fights.map((f) => (
                <li key={f.path}>
                  <Bout f={f} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <p className="seo-links">
        <a href={`${base}pickem?event=${page.pickemEvent}`}>Play Pick&apos;em on this card</a>
      </p>
      <p className="seo-note">The highlighted fighter is our model&apos;s pick (the bookmakers&apos; favourite where the model doesn&apos;t know both fighters yet, such as UFC debutants). {NOT_ADVICE_TEXT}</p>
    </>
  );
}

function Odds({ label, a, b, aPct, bPct }: { label: string; a: string; b: string; aPct: number; bPct: number }) {
  return (
    <div className="seo-odds">
      <h3>{label}</h3>
      <p>
        {a} <b>{aPct}%</b> · {b} <b>{bPct}%</b>
      </p>
    </div>
  );
}

function Fight({ page }: { page: FightPage }) {
  return (
    <>
      <Crumbs trail={[{ name: "UFC cards", path: "cards" }, { name: page.card.name, path: page.card.path }, { name: page.title, path: null }]} />
      <header>
        <h1>{page.title} prediction</h1>
      </header>
      <div className="seo-faceoff">
        <Bout f={page.bout} big />
      </div>
      <p>{page.intro}</p>
      <section className="seo-odds-row">
        {page.model && <Odds label="Our model" a={page.a.name} b={page.b.name} aPct={page.model.aPct} bPct={page.model.bPct} />}
        {page.market && <Odds label="Bookmakers" a={page.a.name} b={page.b.name} aPct={page.market.aPct} bPct={page.market.bPct} />}
      </section>
      {page.breakdown.length > 0 && (
        <section>
          <h2>How the fight looks</h2>
          {page.breakdown.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
      )}
      {page.model && (
        <section>
          <h2>Likeliest endings</h2>
          <ul className="seo-list">
            {page.model.outcomes.map((o) => (
              <li key={o.text}>
                {o.text} · {o.pct}%
              </li>
            ))}
          </ul>
        </section>
      )}
      {page.tape.length > 0 && (
        <section>
          <h2>Tale of the tape</h2>
          <table className="seo-tape">
            <thead>
              <tr>
                <th />
                <th>
                  <Name link={page.a} />
                </th>
                <th>
                  <Name link={page.b} />
                </th>
              </tr>
            </thead>
            <tbody>
              {page.tape.map((t) => (
                <tr key={t.label}>
                  <th scope="row">{t.label}</th>
                  <td>{t.a}</td>
                  <td>{t.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {page.history.length > 0 && (
        <section>
          <h2>Past meetings</h2>
          <ul className="seo-list">
            {page.history.map((h) => (
              <li key={h.date}>
                {h.winner} won by {h.method} · {dateText(h.date)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="seo-links">
        {page.predictorHref && <a href={`${base}${page.predictorHref}`}>Full prediction</a>}
        <a href={`${base}pickem?event=${page.pickemEvent}`}>Play Pick&apos;em on this card</a>
      </p>
    </>
  );
}

/** The big search box at the top of the fighters page (FightersIndex). Off for now, with the
 * world map in its place; the box's code stays, to bring back by setting this. */
export const FIGHTER_SEARCH = false;

function Index({ page, search, map }: { page: IndexPage; search?: ReactNode; map?: ReactNode }) {
  return (
    <>
      {page.meta.path !== "fighters" && <Crumbs trail={[{ name: page.heading, path: null }]} />}
      {page.meta.path === "fighters" ? (
        <>
          {/* Without the search: one compact line, so the world map fits the first screen. */}
          {!FIGHTER_SEARCH && (
            <header className="seo-fighters-head">
              <h1>{page.heading}</h1>
            </header>
          )}
          {/* With it: the search up top, the world map under it (in the app), then the full list. */}
          {FIGHTER_SEARCH && <header className="seo-finder">
            <div className="seo-finder-box">
              {page.counts && (
                <p className="seo-kicker">
                  {page.counts.items} fighters · {page.counts.groups} divisions
                </p>
              )}
              <h1>{page.heading}</h1>
              <p className="seo-finder-intro">
                <b>Records</b>, <b>Elo ratings</b>, <b>fighting styles</b> and <b>next fights</b>, for every UFC fighter, past and present.
              </p>
              {/* Empty in the static page: the space is kept, so nothing jumps when the box arrives. */}
              {FIGHTER_SEARCH && <div className="seo-search">{search}</div>}
            </div>
            <a className="seo-finder-more" href="#all-fighters">
              All {page.counts?.items ?? page.groups.reduce((n, g) => n + g.links.length, 0)} fighters, by division
              <span aria-hidden>↓</span>
            </a>
          </header>}
          {map}
          <h2 className="seo-list-heading" id="all-fighters">
            All fighters, by division
          </h2>
        </>
      ) : (
        <header>
          <h1>{page.heading}</h1>
          <p>{page.intro}</p>
        </header>
      )}
      {page.groups.map((g) => (
        <section key={g.heading}>
          <h2>{g.heading}</h2>
          {g.bout && (
            <div className="seo-index-bout">
              <Bout f={g.bout} />
            </div>
          )}
          <ul className="seo-index">
            {g.links.map((l) => (
              <li key={l.path}>
                <a href={href(l.path)}>{l.name}</a>
                {l.note && <span> {l.note}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** Under the radar of a fighter who isn't on the style map: how much it's based on. */
const fewFightsNote = (n: number | null | undefined) =>
  n == null ? null : n < 4 ? `From only ${n} UFC fight${n === 1 ? "" : "s"}, so the numbers lean toward average.` : `From ${n} UFC fights.`;

/** Inside the app: ``card`` is the fighter's trading card, ``search`` the box on the fighters list. */
export function SeoArticle({ page, card, search, map }: { page: SeoPageModel; card?: ReactNode; search?: ReactNode; map?: ReactNode }) {
  return (
    <article className={`seo-article seo-page-${page.kind}`} data-index={page.kind === "index" ? page.meta.path : undefined}>
      {page.kind === "fighter" && <Fighter page={page} card={card} />}
      {page.kind === "similar" && <Similar page={page} />}
      {page.kind === "card" && <Card page={page} />}
      {page.kind === "fight" && <Fight page={page} />}
      {page.kind === "index" && <Index page={page} search={search} map={map} />}
      <footer>
        <a href={href("fighters")}>All UFC fighters</a> · <a href={href("cards")}>Upcoming UFC cards</a> · Unofficial fan project, not affiliated with the UFC.
      </footer>
    </article>
  );
}

/** The Elo chart, drawn narrower on phones (its own units), so it fills the screen at a larger
 * scale: bigger text and dots, and taller, instead of the desktop's wide strip shrunk down. */
function PhoneSizedEloChart({ page }: { page: FighterPage }) {
  const phone = useMediaQuery("(max-width: 720px)") ?? false;
  return phone ? (
    <EloChart points={page.elo} name={page.name} forecast={page.forecast} width={520} height={260} />
  ) : (
    <EloChart points={page.elo} name={page.name} forecast={page.forecast} />
  );
}

/** A height in centimetres as the fighter pages write it: 5'7" (170 cm). */
const heightText = (cm: number) => {
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)}'${inches % 12}" (${cm} cm)`;
};
/** A reach in centimetres as the fighter pages write it: 69" (175 cm). */
const reachText = (cm: number) => `${Math.round(cm / 2.54)}" (${cm} cm)`;
