"""Our own fight history past the last UFCStats snapshot: every UFC fight since, from Wikipedia.

The fight data (``data.FIGHTS_CSV``, UFCStats via Kaggle) stopped updating in December 2026,
when UFCStats.com began turning automated visitors away. So the pipeline keeps the last copy
(``data.BASE_CSV``) and adds every fight Wikipedia has a result for after that copy's latest
event, in the same columns:

- the result (winner, method, round, time, division, title fight), from each event's page;
- each fighter's UFCStats id: a hand-checked alias first (``ALIASES``), then the same name,
  then a spelling variant (the name's words in another order, or the matcher's surname and
  first-name start), never across men's and women's divisions, namesakes told apart by
  division. A fighter none of that finds (a debutant, mostly) gets the id their Wikipedia page
  cites from UFCStats, which is what UFCStats will call them too, or else "wiki-<name>";
- bio (height, reach, date of birth, stance) and career stats carried over from the fighter's
  latest row; a debutant's bio from their page's infobox;
- the pro record: the latest one we had plus the results since (a debutant: their infobox's);
- no per-fight stats (strikes, takedowns, control time): only UFCStats has those. They stay
  empty, and every rate is taken over the fights that have them (``features.appearances``).

Should the UFCStats data come back, it takes over again by itself: only events after its
latest are taken from here.

    python -m ufc_embedded.history     # writes WIKI_CSV, and says how it matched everyone
"""

import json
import re
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from typing import Any, TypedDict

import pandas as pd

from ufc_embedded.data import PROJECT_ROOT, WIKI_CSV, fighter_id, load_base, slugify
from ufc_embedded.fight_cards import CardBout, fetch_fight_card
from ufc_embedded.upcoming import MONTHS, _plain

ALIASES = PROJECT_ROOT / "data" / "fighter_aliases.json"  # {"Wikipedia name": "UFCStats id"}
FIGHT_URL = "http://ufcstats.com/fight-details/"
FIGHTER_URL = "http://ufcstats.com/fighter-details/"
EVENT_URL = "http://ufcstats.com/event-details/"
CATCH_WEIGHT = "Catch Weight"
# A fighter's latest row: the columns carried over to their new fights.
BIO = ["f_name", "l_name", "nickname", "height_cm", "weight_lbs", "reach_cm", "stance", "dob"]
RECORD = ["w", "l", "d", "nc_dq"]
CAREER = ["SlpM", "Str_Acc", "SApM", "Str_Def", "TD_Avg", "TD_Acc", "TD_Def", "Sub_Avg"]


class PastEvent(TypedDict):
    date: str  # yyyy-mm-dd
    name: str  # "UFC 334: Gane vs. Hokit"
    page: str  # its Wikipedia page, "UFC 334"


def parse_past(wikitext: str) -> list[PastEvent]:
    """Rows of the "Past events" table on Wikipedia's "List of UFC events", latest first."""
    events: list[PastEvent] = []
    for row in wikitext.split("\n|-")[1:]:
        cells = [
            c[1:].strip()
            for c in row.strip().split("\n")
            if c.startswith("|") and not c.startswith("|}")
        ]
        if len(cells) < 3:
            continue
        link = re.search(r"\[\[([^|\]]+)(?:\|([^\]]+))?\]\]", cells[1])
        when = re.search(r"\{\{dts\|(\d{4})\|(\w{3})\w*\|(\d{1,2})", cells[2])
        if not link or not when or when.group(2) not in MONTHS:
            continue
        y, m, d = int(when.group(1)), MONTHS[when.group(2)], int(when.group(3))
        page = link.group(1).strip()
        events.append(
            {
                "date": f"{y:04d}-{m:02d}-{d:02d}",
                "name": (link.group(2) or page).strip(),
                "page": page,
            }
        )
    return events


def past_events() -> list[PastEvent]:
    from ufc_embedded.wikipedia import wiki_get

    sections = wiki_get({"action": "parse", "page": "List of UFC events", "prop": "sections"})
    index = next(s["index"] for s in sections["parse"]["sections"] if s["line"] == "Past events")
    page = wiki_get(
        {"action": "parse", "page": "List of UFC events", "prop": "wikitext", "section": index}
    )
    return parse_past(page["parse"]["wikitext"]["*"])


# --- Results ---------------------------------------------------------------------------------


# Division limits in lb, for bouts at catchweight because someone missed weight.
LIMITS = {
    "Flyweight": 125,
    "Bantamweight": 135,
    "Featherweight": 145,
    "Lightweight": 155,
    "Welterweight": 170,
    "Middleweight": 185,
    "Light Heavyweight": 205,
    "Heavyweight": 265,
}
WOMEN_LIMITS = {
    "Women's Strawweight": 115,
    "Women's Flyweight": 125,
    "Women's Bantamweight": 135,
    "Women's Featherweight": 145,
}


def division(weight: str, missed_weight: bool = False, women: bool = False) -> str:
    """Wikipedia's weight cell as UFCStats names divisions ("Women's strawweight" -> "Women's
    Strawweight"). A catchweight is "Catch Weight", unless it's one because someone missed
    weight: UFCStats keeps that bout in the division it was booked at, the heaviest limit at or
    under the weight ("Catchweight (160.2 lb)" -> "Lightweight", "Catchweight (190 lb)" agreed
    in advance stays "Catch Weight")."""
    text = re.sub(r"\s*\(.*\)", "", weight).strip()
    if "catch" in text.lower():
        lb = re.search(r"(\d+(?:\.\d+)?)\s*lb", weight)
        if lb:
            pounds = float(lb.group(1))
            limits = WOMEN_LIMITS if women else LIMITS
            under = max(
                ((limit, d) for d, limit in limits.items() if limit <= pounds), default=None
            )
            # Missed weight: the page says so, or (when it doesn't) the bout is within 2 lb
            # over a limit; agreed catchweights are round numbers well clear of the limits.
            if under and (missed_weight or pounds - under[0] <= 2):
                return under[1]
        return CATCH_WEIGHT
    return " ".join("Women's" if w.lower() == "women's" else w.capitalize() for w in text.split())


def outcome_columns(bout: CardBout) -> dict[str, Any]:
    """``result``, ``result_details`` and ``winner`` as UFCStats writes them."""
    text = bout["method_text"]
    low = text.lower()
    details = m.group(1) if (m := re.search(r"\((.*)\)", text)) else None
    if "unanimous" in low:
        decision = "Decision - Unanimous"
    elif "split" in low:
        decision = "Decision - Split"
    elif "majority" in low:
        decision = "Decision - Majority"
    else:
        decision = "Decision - Unanimous"
    if bout["outcome"] == "win":
        if low.startswith(("ko", "tko")):
            result = "TKO - Doctor's Stoppage" if "doctor" in low else "KO/TKO"
        elif "submission" in low:
            result = "Submission"
        elif low.startswith("decision"):
            result = decision
        elif "disqualification" in low or low.startswith("dq"):
            result = "DQ"
        else:
            result = "Other"
        return {"result": result, "result_details": details, "winner": bout["a_name"]}
    if bout["outcome"] == "draw":
        return {"result": decision, "result_details": details, "winner": None}
    result = "Overturned" if "overturned" in low else "Could Not Continue"
    return {"result": result, "result_details": details, "winner": None}


# --- Who's who -------------------------------------------------------------------------------


def _tokens(name: str) -> tuple[str, ...]:
    return tuple(sorted(slugify(name).split("-")))


def _key(name: str) -> tuple[str, str]:
    parts = slugify(name).split("-")
    return parts[0][:3], parts[-1]


@dataclass
class Fighters:
    """Everyone in the base data, by UFCStats id: their latest row's details, last fight and
    division, and indexes by name for matching."""

    latest: pd.DataFrame  # index id; columns name, date, division, women, and the f_k_fighter_*
    by_slug: dict[str, list[str]] = field(default_factory=dict)
    by_tokens: dict[tuple[str, ...], list[str]] = field(default_factory=dict)
    by_key: dict[tuple[str, str], list[str]] = field(default_factory=dict)

    @classmethod
    def from_raw(cls, raw: pd.DataFrame) -> "Fighters":
        sides = []
        for k in ("1", "2"):
            side = pd.DataFrame(
                {
                    "id": raw[f"f_{k}_fighter_url"].map(fighter_id),
                    "name": raw[f"f_{k}_name"],
                    "date": pd.to_datetime(raw["event_date"]),
                    "weight_class": raw["weight_class"],
                }
            )
            for c in BIO + RECORD + CAREER:
                side[c] = raw[f"f_{k}_fighter_{c}"]
            sides.append(side)
        rows = pd.concat(sides).sort_values("date", kind="stable")
        latest = rows.groupby("id").last()
        divisional = rows[rows["weight_class"] != CATCH_WEIGHT].groupby("id")["weight_class"].last()
        latest["division"] = divisional.reindex(latest.index).fillna(latest["weight_class"])
        latest["women"] = latest["division"].str.startswith("Women")
        out = cls(latest)
        for fid, name in latest["name"].items():
            n = str(name)
            out.by_slug.setdefault(slugify(n), []).append(str(fid))
            out.by_tokens.setdefault(_tokens(n), []).append(str(fid))
            out.by_key.setdefault(_key(n), []).append(str(fid))
        return out

    def pick(self, ids: list[str], weight: str, women: bool | None) -> str | None:
        """The one of ``ids`` who fits a bout at ``weight``: the same side of men's and women's
        divisions (``women``; None: either), then (namesakes) the same division. None if it's
        not down to one."""
        fits = [i for i in ids if women is None or bool(self.latest.at[i, "women"]) == women]
        if len(fits) > 1:
            fits = [i for i in fits if self.latest.at[i, "division"] == weight] or fits
        return fits[0] if len(fits) == 1 else None

    def match(self, name: str, weight: str, women: bool | None) -> tuple[str | None, str]:
        """(UFCStats id, how it was found), or (None, "") for someone we don't know."""
        for how, ids in (
            ("name", self.by_slug.get(slugify(name), [])),
            ("word order", self.by_tokens.get(_tokens(name), [])),
            ("surname", self.by_key.get(_key(name), [])),
        ):
            if ids and (found := self.pick(ids, weight, women)):
                return found, how
        return None, ""


# --- A debutant's page -----------------------------------------------------------------------


def _number(text: str) -> float | None:
    m = re.search(r"\d+(?:\.\d+)?", text)
    return float(m.group()) if m else None


def length_cm(text: str) -> float | None:
    """A height or reach as written on Wikipedia, in cm: "{{height|ft=6|in=0}}", "75 in",
    "{{convert|190|cm|...}}", "6 ft 1 in", "1.85 m"."""
    t = text.lower()
    feet = re.search(r"ft\s*=\s*(\d+)", t) or re.search(r"(\d+)\s*(?:ft|′|')", t)
    inches = re.search(r"in\s*=\s*(\d+(?:\.\d+)?)", t) or re.search(
        r"(\d+(?:\.\d+)?)\s*(?:in\b|″|\")", t
    )
    if feet:
        return round(
            (int(feet.group(1)) * 12 + (float(inches.group(1)) if inches else 0)) * 2.54, 2
        )
    if m := re.search(r"(\d+(?:\.\d+)?)\s*\|?\s*in\b", t):
        return round(float(m.group(1)) * 2.54, 2)
    if m := re.search(r"(\d+(?:\.\d+)?)\s*\|?\s*cm\b", t):
        return float(m.group(1))
    if m := re.search(r"m\s*=\s*(\d\.\d+)|(\d\.\d+)\s*\|?\s*m\b", t):
        return round(float(m.group(1) or m.group(2)) * 100, 2)
    return None


@dataclass
class Page:
    """What a fighter's Wikipedia page says about them."""

    ufcstats_id: str | None = None
    bio: dict[str, Any] = field(default_factory=dict)  # BIO columns
    record: tuple[int, int, int] | None = None  # pro wins, losses, draws


def parse_fighter_page(wikitext: str) -> Page:
    ids = Counter(re.findall(r"ufcstats\.com/fighter-details/([0-9a-f]{16})", wikitext))
    fields: dict[str, str] = {}
    for line in wikitext.split("\n"):
        if m := re.match(r"\s*\|\s*(\w+)\s*=\s*(.*)", line):
            fields.setdefault(m.group(1).lower(), m.group(2).strip())
    bio: dict[str, Any] = {}
    if born := re.search(r"(\d{4})\|(\d{1,2})\|(\d{1,2})", fields.get("birth_date", "")):
        bio["dob"] = f"{int(born.group(1)):04d}-{int(born.group(2)):02d}-{int(born.group(3)):02d}"
    for col, key in (("height_cm", "height"), ("reach_cm", "reach")):
        cm = length_cm(re.sub(r"<ref.*", "", fields.get(key, "")))
        if cm and 130 < cm < 230:  # anything else is a misread
            bio[col] = cm
    stance = _plain(fields.get("stance", "")).split()
    if stance and stance[0] in ("Orthodox", "Southpaw", "Switch"):
        bio["stance"] = stance[0]

    def total(pattern: str) -> int:
        return sum(int(_number(v) or 0) for k, v in fields.items() if re.fullmatch(pattern, k))

    record = None
    if any(k.startswith("mma_") for k in fields):
        record = (total(r"mma_\w*_?win"), total(r"mma_\w*_?loss"), total(r"mma_draws?"))
    return Page(
        ids.most_common(1)[0][0] if ids else None, bio, record if record and sum(record) else None
    )


def fetch_fighter_page(title: str) -> Page:
    from ufc_embedded.wikipedia import wiki_get

    try:
        page = wiki_get({"action": "parse", "page": title, "prop": "wikitext", "redirects": 1})
        return parse_fighter_page(page["parse"]["wikitext"]["*"])
    except (OSError, KeyError):
        return Page()


# --- The rows --------------------------------------------------------------------------------


@dataclass
class Report:
    """How each Wikipedia name was matched, for the refresh log."""

    matched: Counter[str] = field(default_factory=Counter)
    new: list[str] = field(default_factory=list)  # "name (id)"


def wikipedia_rows(
    events: list[PastEvent],
    cards: Callable[[str], list[CardBout]],
    fighters: Fighters,
    columns: list[str],
    aliases: dict[str, str],
    pages: Callable[[str], Page] = fetch_fighter_page,
) -> tuple[pd.DataFrame, Report]:
    """Every decided fight of ``events`` as a row with the base data's ``columns``, oldest
    first. ``cards`` gives an event page's fight card, ``pages`` a fighter's page."""
    report = Report()
    rows: list[dict[str, Any]] = []
    new_fighters: dict[str, dict[str, Any]] = {}  # id -> bio and record from their page

    def who(name: str, page: str | None, weight: str, women: bool) -> str:
        if (alias := aliases.get(name)) is not None:
            report.matched["alias"] += 1
            return alias
        found, how = fighters.match(name, weight, women)
        if found:
            report.matched[how] += 1
            return found
        info = pages(page) if page else Page()
        fid = info.ufcstats_id or f"wiki-{slugify(name)}"
        if info.ufcstats_id and info.ufcstats_id in fighters.latest.index:
            report.matched["their page"] += 1  # known after all, under another spelling
            return fid
        new_fighters.setdefault(fid, {**info.bio, "record": info.record})
        report.new.append(f"{name} ({fid})")
        return fid

    for event in sorted(events, key=lambda e: e["date"]):
        for i, bout in enumerate(cards(event["page"])):
            if bout["outcome"] is None:
                continue  # not fought yet (or the result isn't in)
            # A women's bout: the division says so, or (a catchweight) a fighter we know is a woman.
            women = bout["weight"].lower().startswith("women") or any(
                bool(fighters.latest.at[f, "women"])
                for n in (bout["a_name"], bout["b_name"])
                if (f := fighters.match(n, "", None)[0]) is not None
            )
            weight = division(bout["weight"], bout.get("missed_weight", False), women)
            a = who(bout["a_name"], bout.get("a_page"), weight, women)
            b = who(bout["b_name"], bout.get("b_page"), weight, women)
            five = bout["title"] or i == 0 or (bout["round"] or 0) > 3
            row: dict[str, Any] = {
                "event_name": event["name"],
                "event_date": event["date"],
                "event_url": f"{EVENT_URL}wiki-{event['date']}",
                "fight_url": f"{FIGHT_URL}wiki-{event['date']}-"
                f"{slugify(bout['a_name'])}-{slugify(bout['b_name'])}",
                "weight_class": weight,
                "gender": "F" if women else "M",
                "title_fight": bout["title"],
                "num_rounds": 5 if five else 3,
                "finish_round": bout["round"],
                "finish_time": bout["time"],
                **outcome_columns(bout),
            }
            for k, fid, name in (("1", a, bout["a_name"]), ("2", b, bout["b_name"])):
                known = fid in fighters.latest.index
                shown = str(fighters.latest.at[fid, "name"]) if known else name
                row[f"f_{k}_name"] = shown
                row[f"f_{k}_url"] = row[f"f_{k}_fighter_url"] = f"{FIGHTER_URL}{fid}"
                for c in BIO + CAREER:
                    row[f"f_{k}_fighter_{c}"] = (
                        fighters.latest.at[fid, c] if known else new_fighters.get(fid, {}).get(c)
                    )
            if row["winner"] is not None:
                row["winner"] = row[
                    "f_1_name"
                ]  # Wikipedia lists the winner first, as UFCStats does
            rows.append(row)

    out = pd.DataFrame(rows).reindex(columns=columns)
    if out.empty:
        return out, report
    # Records: the latest we had plus the results since (a debutant: their page's, if it has
    # one and it covers their UFC fights so far). Every row of a fighter gets their record as
    # of now, as the UFCStats data has it.
    for fid in pd.unique(out[["f_1_fighter_url", "f_2_fighter_url"]].to_numpy().ravel()):
        mine = out[(out["f_1_fighter_url"] == fid) | (out["f_2_fighter_url"] == fid)]
        won = int(((mine["f_1_fighter_url"] == fid) & mine["winner"].notna()).sum())
        lost = int(((mine["f_2_fighter_url"] == fid) & mine["winner"].notna()).sum())
        drew = int((mine["winner"].isna() & mine["result"].str.startswith("Decision")).sum())
        key = fighter_id(str(fid))
        if key in fighters.latest.index:
            had = fighters.latest.loc[[key], ["w", "l", "d"]].fillna(0).to_numpy(dtype=float)
            base = [int(v) for v in had[0]]
            record = (base[0] + won, base[1] + lost, base[2] + drew)
        else:
            page = new_fighters.get(key, {}).get("record")
            record = page if page and page[0] >= won and page[1] >= lost else (won, lost, drew)
        for k in ("1", "2"):
            at = out[f"f_{k}_fighter_url"] == fid
            out.loc[at, [f"f_{k}_fighter_w", f"f_{k}_fighter_l", f"f_{k}_fighter_d"]] = record
    return out, report


def build(today: date | None = None) -> tuple[pd.DataFrame, Report, str]:
    """Wikipedia's rows for every event after the base data's latest, up to ``today``."""
    base = load_base()
    since = str(pd.to_datetime(base["event_date"]).max().date())
    until = str(today or date.today())
    events = [e for e in past_events() if since < e["date"] <= until]
    aliases: dict[str, str] = json.loads(ALIASES.read_text()) if ALIASES.exists() else {}
    rows, report = wikipedia_rows(
        events, fetch_fight_card, Fighters.from_raw(base), list(base.columns), aliases
    )
    return rows, report, since


def main() -> None:
    rows, report, since = build()
    WIKI_CSV.parent.mkdir(parents=True, exist_ok=True)
    rows.to_csv(WIKI_CSV, index=False)
    events = rows["event_name"].nunique() if len(rows) else 0
    print(
        f"UFCStats data until {since}; from Wikipedia since: {len(rows)} fights on {events} cards"
    )
    print(f"  names matched by: {dict(report.matched)}")
    for n in report.new:
        print(f"  new fighter: {n}")


if __name__ == "__main__":
    main()
