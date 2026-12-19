"""Which country each fighter represents, for a flag next to their name.

Two sources, tried in order:

1. Wikipedia's "List of current UFC fighters": one flag per fighter, "in accordance with the
   UFC's official telecasts" (the page's own note). England, Scotland, Wales and Northern
   Ireland are separate there, as on the broadcasts.
2. Wikidata, for everyone else (mostly retired fighters): of their countries ("country for
   sport", P1532, and citizenship, P27) the one their description leads with ("Brazilian
   mixed martial artist" for Anderson Silva, a Brazilian and US citizen); else the only
   country for sport, or the only citizenship. With no country at all, the description
   alone. A British fighter gets England, Scotland, Wales or Northern Ireland
   from the description ("English ...") or where they were born. Still undecided: no flag,
   rather than a guess.

Wikidata people are matched by their UFC.com athlete id (the fighter's name as a slug), else by
name or alias. Either way the date of birth must agree within about a year where both are
known (the sources often differ by days), and a namesake on our side needs the exact date.

The fetched sources are cached in data/processed/fighter_countries.json, so exports work
offline; they are fetched again when a week old. data/fighter_countries_manual.json
({"Fighter name": "BR"}) overrides both, for the odd mistake.
"""

import csv
import io
import json
import re
import time
from collections import defaultdict
from datetime import date
from typing import TypedDict
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from ufc_embedded.data import PROCESSED_DIR, slugify
from ufc_embedded.wikipedia import USER_AGENT, wiki_get

CACHE = PROCESSED_DIR / "fighter_countries.json"
MANUAL = PROCESSED_DIR.parent / "fighter_countries_manual.json"
MAX_AGE_DAYS = 7
SPARQL = "https://query.wikidata.org/sparql"
LIST_PAGE = "List of current UFC fighters"
BIRTH_TOLERANCE_DAYS = 400

# The UK's nations, as the UFC shows them: Wikidata id -> (flag code, name, demonym).
UK_NATIONS = {
    "Q21": ("GB-ENG", "England", "english"),
    "Q22": ("GB-SCT", "Scotland", "scottish"),
    "Q25": ("GB-WLS", "Wales", "welsh"),
    "Q26": ("GB-NIR", "Northern Ireland", "northern irish"),
}
# Flag codes on the Wikipedia list that Wikidata doesn't give as ISO alpha-3 or IOC codes.
LIST_CODES = {
    "ENG": "GB-ENG",
    "SCO": "GB-SCT",
    "WAL": "GB-WLS",
    "NIR": "GB-NIR",
    "DRC": "CD",
    "IRE": "IE",
    "LIT": "LT",
    "UAE": "AE",
    "KOS": "XK",
    "MYANMAR": "MM",
    "NED": "NL",  # Wikidata has the IOC code on the Netherlands, the ISO codes on the Kingdom
}
# Shorter or more familiar names than Wikidata's labels.
NAMES = {
    "CN": "China",
    "NL": "Netherlands",
    "IE": "Ireland",
    "BS": "Bahamas",
    "XK": "Kosovo",
    **{code: name for code, name, _ in UK_NATIONS.values()},
}
DEMONYMS = {
    "british": "GB",
    "dutch": "NL",
    "kosovar": "XK",
    "kosovan": "XK",
    **{demonym: code for code, _, demonym in UK_NATIONS.values()},
}

COUNTRIES_QUERY = """
SELECT ?iso ?iso3 ?ioc ?label (GROUP_CONCAT(DISTINCT ?demonym; separator="|") AS ?demonyms)
WHERE {
  ?c wdt:P297 ?iso . FILTER NOT EXISTS { ?c wdt:P576 [] }
  OPTIONAL { ?c wdt:P298 ?iso3 } OPTIONAL { ?c wdt:P984 ?ioc }
  OPTIONAL { ?c wdt:P1549 ?demonym FILTER(lang(?demonym) = "en") }
  ?c rdfs:label ?label FILTER(lang(?label) = "en")
} GROUP BY ?iso ?iso3 ?ioc ?label
"""
# Everyone with a UFC.com or Sherdog id, or who is a mixed martial artist (Q11607585).
FIGHTERS_QUERY = """
SELECT ?p ?ufc ?label ?born ?description
  (GROUP_CONCAT(DISTINCT ?alias; separator="|") AS ?aliases)
  (GROUP_CONCAT(DISTINCT ?sportIso; separator=",") AS ?sport)
  (GROUP_CONCAT(DISTINCT ?citIso; separator=",") AS ?citizen)
  (GROUP_CONCAT(DISTINCT ?nation; separator=",") AS ?nations)
WHERE {
  { ?p wdt:P2818 [] } UNION { ?p wdt:P9722 [] } UNION { ?p wdt:P106 wd:Q11607585 }
  OPTIONAL { ?p wdt:P9722 ?ufc }
  OPTIONAL { ?p rdfs:label ?label FILTER(lang(?label) = "en") }
  OPTIONAL { ?p schema:description ?description FILTER(lang(?description) = "en") }
  OPTIONAL { ?p skos:altLabel ?alias FILTER(lang(?alias) = "en") }
  OPTIONAL { ?p wdt:P569 ?born }
  OPTIONAL { ?p wdt:P1532 ?s . ?s wdt:P297 ?sportIso . FILTER NOT EXISTS { ?s wdt:P576 [] } }
  OPTIONAL { ?p wdt:P27 ?c . ?c wdt:P297 ?citIso . FILTER NOT EXISTS { ?c wdt:P576 [] } }
  OPTIONAL {
    ?p wdt:P19/wdt:P131* ?n . VALUES ?n { wd:Q21 wd:Q22 wd:Q25 wd:Q26 }
    BIND(STRAFTER(STR(?n), "entity/") AS ?nation)
  }
} GROUP BY ?p ?ufc ?label ?born ?description
"""


class Person(TypedDict):
    ufc: list[str]  # UFC.com athlete ids
    names: list[str]  # label and aliases
    born: str | None
    description: str  # Wikidata's one line, e.g. "Brazilian mixed martial artist"
    sport: list[str]  # ISO alpha-2
    citizen: list[str]
    nation: str | None  # Wikidata id of the UK nation they were born in


class Sources(TypedDict):
    fetched: str  # ISO date
    countries: dict[str, str]  # flag code -> name
    codes: dict[str, str]  # ISO alpha-3 and IOC code -> ISO alpha-2
    demonyms: dict[str, str]  # "brazilian" -> "BR"
    current: list[list[str]]  # [name, page title, flag code, born or ""] from the list
    people: list[Person]


def sparql(query: str, retries: int = 4) -> list[dict[str, str]]:
    req = Request(
        f"{SPARQL}?{urlencode({'query': query})}",
        headers={"User-Agent": USER_AGENT, "Accept": "text/csv"},
    )
    for attempt in range(retries):
        try:
            with urlopen(req, timeout=120) as res:
                return list(csv.DictReader(io.StringIO(res.read().decode())))
        except OSError:
            if attempt == retries - 1:
                raise
            time.sleep(2 ** (attempt + 2))
    raise RuntimeError("unreachable")


def current_list() -> list[list[str]]:
    """[shown name, linked page title, flag code, date of birth or ""] for each fighter on
    the current list."""
    text = wiki_get({"action": "parse", "page": LIST_PAGE, "prop": "wikitext", "formatversion": 2})[
        "parse"
    ]["wikitext"]
    lines = text.split("\n")
    rows = []
    for i, line in enumerate(lines[:-1]):
        flag = re.match(r"\|\s*\{\{(?:#invoke:flag\|icon|flagicon)\|([^}|]+)", line)
        if flag and (name := list_name(lines[i + 1])):
            rows.append([*name, flag.group(1).strip(), list_born(lines[i + 2 :])])
    return rows


def list_born(lines: list[str]) -> str:
    """The date of birth in a row of the list ({{age nts|1992|8|16}}), or ""."""
    for line in lines:
        if line.startswith("|-"):
            break
        age = r"\{\{(?:age nts|birth date and age|bda)\|(\d{4})\|(\d{1,2})\|(\d{1,2})"
        if m := re.search(age, line, re.I):
            y, mo, d = map(int, m.groups())
            return date(y, mo, d).isoformat()
    return ""


def list_name(cell: str) -> tuple[str, str] | None:
    """(shown name, page title) from a name cell: {{sortname|First|Last|Page}}, [[Page|Name]]
    or plain text."""
    cell = re.sub(r"<ref.*", "", cell.lstrip("|")).strip()
    if m := re.match(r"(?i)\{\{sortname\|([^|}]*)\|([^|}]*)(?:\|([^|}=]*))?", cell):
        shown = f"{m.group(1)} {m.group(2)}".strip()
        return shown, (m.group(3) or shown).strip()
    if m := re.match(r"\[\[([^|\]]+)(?:\|([^\]]+))?\]\]", cell):
        return (m.group(2) or m.group(1)).strip(), m.group(1).strip()
    if re.fullmatch(r"[^\W\d_][^|{}\[\]=<>!]*", cell):
        return cell, cell
    return None


def fetch_sources() -> Sources:
    countries: dict[str, str] = {}
    codes: dict[str, str] = {}
    demonyms = dict(DEMONYMS)
    for row in sparql(COUNTRIES_QUERY):
        iso = row["iso"]
        countries[iso] = NAMES.get(iso, row["label"])
        for other in (row["iso3"], row["ioc"]):
            if other:
                codes.setdefault(other, iso)
        for d in row["demonyms"].split("|"):
            if d:
                demonyms.setdefault(d.lower(), iso)
    countries |= {code: name for code, name in NAMES.items() if code not in countries}

    people: dict[str, Person] = {}  # a person can come in several rows: merge them
    for row in sparql(FIGHTERS_QUERY):
        person = people.setdefault(
            row["p"],
            {
                "ufc": [],
                "names": [n for n in [row["label"], *row["aliases"].split("|")] if n],
                "born": None,
                "description": row["description"],
                "sport": [],
                "citizen": [],
                "nation": None,
            },
        )
        if row["ufc"] and row["ufc"] not in person["ufc"]:
            person["ufc"].append(row["ufc"])
        person["born"] = person["born"] or row["born"][:10] or None
        for c in row["sport"].split(","):
            if c and c not in person["sport"]:
                person["sport"].append(c)
        for c in row["citizen"].split(","):
            if c and c not in person["citizen"]:
                person["citizen"].append(c)
        nations = [n for n in row["nations"].split(",") if n]
        if len(nations) == 1:
            person["nation"] = nations[0]
    return {
        "fetched": date.today().isoformat(),
        "countries": dict(sorted(countries.items())),
        "codes": dict(sorted(codes.items())),
        "demonyms": dict(sorted(demonyms.items())),
        "current": current_list(),
        "people": list(people.values()),
    }


def sources(refresh: bool = False) -> Sources | None:
    """The cached sources, fetched again when missing, a week old or ``refresh``. Offline,
    the cache (however old), or None without one."""
    cached: Sources | None = json.loads(CACHE.read_text()) if CACHE.exists() else None
    stale = cached is None or (
        (date.today() - date.fromisoformat(cached["fetched"])).days >= MAX_AGE_DAYS
    )
    if not (refresh or stale):
        return cached
    try:
        fresh = fetch_sources()
    except OSError as e:
        print(f"warning: couldn't fetch fighter countries ({e}); using the cache")
        return cached
    write_cache(fresh)
    return fresh


def write_cache(src: Sources) -> None:
    """One line per list row and per person, sorted, so a refresh's diff shows what changed."""
    people = sorted(src["people"], key=lambda p: (p["names"][:1], p["born"] or "", p["ufc"]))
    lines = [
        f'"{k}": {json.dumps(v, ensure_ascii=False)}'
        for k, v in src.items()
        if k not in ("current", "people")
    ]
    rows = ",\n".join(json.dumps(r, ensure_ascii=False) for r in src["current"])
    lines.append(f'"current": [\n{rows}\n]')
    rows = ",\n".join(json.dumps(p, ensure_ascii=False) for p in people)
    lines.append(f'"people": [\n{rows}\n]')
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text("{\n" + ",\n".join(lines) + "\n}\n")


def flag_code(code: str, codes: dict[str, str]) -> str | None:
    """A flag code from the Wikipedia list (ISO alpha-3, IOC or the page's own) as ours."""
    code = code.upper()
    return LIST_CODES.get(code) or codes.get(code)


def described_as(description: str, demonyms: dict[str, str]) -> list[str]:
    """Countries a description leads with, in order: "Russian-born American mixed martial
    artist" -> ["US"] ("-born" is where they're from, not who they fight for)."""
    words = re.findall(r"[a-z]+", description.lower())
    found: list[str] = []
    i = 0
    while i < len(words):
        two = " ".join(words[i : i + 2])
        size = 2 if two in demonyms else 1 if words[i] in demonyms else 0
        if size == 0:
            if found or i >= 3:  # past the leading demonyms
                break
            i += 1
            continue
        if words[i + size : i + size + 1] != ["born"]:
            found.append(demonyms[" ".join(words[i : i + size])])
        i += size + (words[i + size : i + size + 1] == ["born"])
    return found


def country_of(person: Person, demonyms: dict[str, str]) -> str | None:
    """One country for a Wikidata person, or None if it can't be told."""
    described = described_as(person["description"], demonyms)
    known = set(person["sport"]) | set(person["citizen"])
    nations = {code for code, *_ in UK_NATIONS.values()}
    # The description picks among Wikidata's countries (a UK nation counts as the UK), or
    # decides alone when there are none: "Dutch-American" Bas Rutten fought for the Netherlands.
    fits = [c for c in described if not known or c in known or (c in nations and "GB" in known)]
    options = person["sport"] or person["citizen"]
    country = fits[0] if fits else options[0] if len(options) == 1 else None
    if country == "GB":
        nation = next((c for c in described if c in nations), None)
        born_in = UK_NATIONS[person["nation"]][0] if person["nation"] in UK_NATIONS else None
        country = nation or born_in or "GB"
    return country


def _born_fits(theirs: str | None, ours: str | None, exact: bool) -> bool:
    """Whether two dates of birth can be the same person's: the same, if ``exact``; else
    within about a year, or one of them unknown."""
    if exact:
        return theirs is not None and theirs == ours
    if not theirs or not ours:
        return True
    return abs((date.fromisoformat(theirs) - date.fromisoformat(ours)).days) <= BIRTH_TOLERANCE_DAYS


def _letters(name: str) -> str:
    """The letters of a name, sorted: "Su Mudaerji" and "Sumudaerji", or "Jung Da-woon" and
    "Da Woon Jung", match. Only used where it points at one fighter on each side."""
    return "".join(sorted(slugify(name).replace("-", "")))


def _surname(name: str) -> str:
    return slugify(name).rsplit("-", 1)[-1]


def match_countries(
    fighters: list[tuple[str, str, str | None]], src: Sources, manual: dict[str, str]
) -> dict[str, str]:
    """Flag code per fighter id, for (id, name, date of birth) triples."""
    ours: dict[str, int] = defaultdict(int)
    ours_letters: dict[str, int] = defaultdict(int)
    for _, name, _ in fighters:
        ours[slugify(name)] += 1
        ours_letters[_letters(name)] += 1

    listed: dict[str, set[str]] = defaultdict(set)
    listed_letters: dict[str, set[str]] = defaultdict(set)
    listed_people: dict[str, int] = defaultdict(int)
    listed_born: dict[tuple[str, str], set[str]] = defaultdict(set)  # (surname, born)
    for shown, page, code, born_on in src["current"]:
        flag = flag_code(code, src["codes"])
        if not flag:
            continue
        for key in {slugify(shown), slugify(page.split(" (")[0])}:
            listed[key].add(flag)
        listed_letters[_letters(shown)].add(flag)
        listed_people[_letters(shown)] += 1
        if born_on:
            listed_born[(_surname(shown), born_on)].add(flag)

    by_ufc: dict[str, Person] = {}
    by_name: dict[str, list[Person]] = defaultdict(list)
    for p in src["people"]:
        for u in p["ufc"]:
            by_ufc[u] = p
        for key in {slugify(n) for n in p["names"]} - {""}:
            by_name[key].append(p)

    found: dict[str, str] = {}
    for fid, name, born in fighters:
        if name in manual:
            found[fid] = manual[name]
            continue
        key = slugify(name)
        namesake = ours[key] > 1  # two of ours share the name: only the exact birth date counts
        by_birth = listed_born.get((_surname(name), born), set()) if born else set()
        if namesake:
            flags = by_birth
        else:
            flags = listed.get(key, set())
            letters = _letters(name)
            if not flags and ours_letters[letters] == 1 and listed_people[letters] == 1:
                flags = listed_letters[letters]
            flags = flags or by_birth  # "Zach Reese" is "Zachary Reese" there
        if len(flags) == 1:
            found[fid] = next(iter(flags))
            continue
        candidates = [by_ufc[key]] if key in by_ufc else []
        candidates = [p for p in candidates if _born_fits(p["born"], born, namesake)] or [
            p for p in by_name.get(key, []) if _born_fits(p["born"], born, namesake)
        ]
        if len(candidates) == 1 and (country := country_of(candidates[0], src["demonyms"])):
            found[fid] = country
    return found


def fighter_countries(
    fighters: list[tuple[str, str, str | None]], refresh: bool = False
) -> tuple[dict[str, str], dict[str, str]]:
    """(flag code per fighter id, name per flag code used), for (id, name, birth date)."""
    src = sources(refresh)
    if src is None:
        return {}, {}
    manual: dict[str, str] = json.loads(MANUAL.read_text()) if MANUAL.exists() else {}
    found = match_countries(fighters, src, manual)
    unnamed = sorted(set(found.values()) - set(src["countries"]))
    if unnamed:
        print(f"warning: no name for flag codes {unnamed}")
    return found, {c: src["countries"].get(c, c) for c in sorted(set(found.values()))}


if __name__ == "__main__":  # a check by hand: python -m ufc_embedded.countries
    src = sources(refresh=True)
    assert src is not None
    unknown = sorted({c for _, _, c, _ in src["current"] if not flag_code(c, src["codes"])})
    print(f"{len(src['current'])} on the current list, {len(src['people'])} on Wikidata")
    print(f"unknown flag codes on the list: {unknown or 'none'}")
