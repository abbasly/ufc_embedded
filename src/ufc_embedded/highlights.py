"""A YouTube highlight video per fighter, from the UFC's official channel, for their fighter page.

The YouTube Data API's search (100 of the free 10,000 quota units a day: about 90 searches) on
the UFC channel for the fighter's name; of the results, the first whose title has their surname
in it, preferring the UFC's highlight packages ("Top finishes", "Highlights", "Best moments")
over single fights. A fighter with no such video gets none rather than a wrong one.

Looked-up fighters are remembered in data/processed/fighter_videos.json (in git), so a refresh
only searches for fighters not seen before, best-known first: champions, then the ranked, then
everyone by how many UFC fights they had. data/fighter_videos_manual.json ({"fighter-id":
"videoId"}, or null for none) overrides a wrong pick. The key is YOUTUBE_API_KEY (locally in
~/.config/ufc-embedded/r2.env).

``python -m ufc_embedded.highlights`` looks up the next fighters (``--limit``, 90 by default).
"""

import argparse
import html
import json
import os
import time
from datetime import date
from pathlib import Path
from typing import Any, TypedDict
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from ufc_embedded.data import PROCESSED_DIR, PROJECT_ROOT, slugify

CACHE = PROCESSED_DIR / "fighter_videos.json"
MANUAL = PROCESSED_DIR.parent / "fighter_videos_manual.json"
LOCAL_KEYS = Path.home() / ".config" / "ufc-embedded" / "r2.env"
SEARCH = "https://www.googleapis.com/youtube/v3/search"
VIDEOS = "https://www.googleapis.com/youtube/v3/videos"
UFC_CHANNEL = "UCvgfXK4nTYKudb0rFR6noLA"  # "UFC - Ultimate Fighting Championship"
# Highlight packages first ("Top 5 Finishes", "Every ... Knockout"), then a single fight.
GOOD = (
    "highlight",
    "top ",
    "best",
    "every ",
    "finishes",
    "finish",
    "knockout",
    "submissions",
    "moments",
)
# Interviews, podcasts and the like aren't highlights; "#" marks YouTube Shorts (vertical, poor
# embedded).
BAD = (
    "interview",
    "press conference",
    "media day",
    "embedded",
    "weigh-in",
    "face off",
    "faceoff",
    "#",
    "unfiltered",
    "episode",
    "podcast",
)


class Video(TypedDict):
    id: str  # YouTube's video id
    title: str


def api_key() -> str | None:
    if key := os.environ.get("YOUTUBE_API_KEY"):
        return key
    if LOCAL_KEYS.exists():
        for line in LOCAL_KEYS.read_text().splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "YOUTUBE_API_KEY" and value.strip():
                return value.strip()
    return None


def search(name: str, key: str) -> list[Video]:
    query = {
        "part": "snippet",
        "channelId": UFC_CHANNEL,
        "q": name,
        "type": "video",
        "videoEmbeddable": "true",
        "maxResults": 8,
        "key": key,
    }
    with urlopen(Request(f"{SEARCH}?{urlencode(query)}"), timeout=30) as res:
        items = json.load(res)["items"]
    return [
        {"id": i["id"]["videoId"], "title": html.unescape(i["snippet"]["title"])}
        for i in items
        if i.get("id", {}).get("videoId")
    ]


def pick(name: str, videos: list[Video]) -> Video | None:
    """The best of the search results for this fighter, or None."""
    surname = slugify(name).rsplit("-", 1)[-1]
    full = slugify(name)

    def words(title: str) -> str:
        return f"-{slugify(title)}-"

    about = [v for v in videos if f"-{surname}-" in words(v["title"])]

    def score(v: Video) -> int:
        title = v["title"].lower()
        return (
            2 * any(g in title for g in GOOD)
            + (full in slugify(v["title"]))
            - 3 * any(b in title for b in BAD)
        )

    ranked = sorted(about, key=score, reverse=True)  # stable: YouTube's order breaks ties
    return ranked[0] if ranked and score(ranked[0]) >= 0 else None


def load() -> dict[str, dict[str, str]]:
    cache: dict[str, dict[str, str]] = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    return cache


def save(cache: dict[str, dict[str, str]]) -> None:
    CACHE.write_text(json.dumps(cache, indent=0, ensure_ascii=False, sort_keys=True) + "\n")


def videos() -> dict[str, Video]:
    """Video per fighter id: the manual pick where there is one, else the looked-up one."""
    manual: dict[str, str | None] = json.loads(MANUAL.read_text()) if MANUAL.exists() else {}
    out: dict[str, Video] = {}
    for fid, hit in load().items():
        if hit.get("id"):
            out[fid] = {"id": hit["id"], "title": hit.get("title", "")}
    for fid, vid in manual.items():
        if vid is None:
            out.pop(fid, None)
        else:
            out[fid] = {"id": vid, "title": out.get(fid, {"title": ""})["title"]}
    return out


def fighters_by_fame() -> list[dict[str, Any]]:
    """Champions, then the ranked, then everyone by how many UFC fights they had."""
    data = PROJECT_ROOT / "web" / "public" / "data"
    mma = json.loads((data / "mma_math.json").read_text())
    fights: dict[int, int] = {}
    for winner, loser, *_ in mma["fights"]:
        fights[winner] = fights.get(winner, 0) + 1
        fights[loser] = fights.get(loser, 0) + 1

    def fame(i: int) -> tuple[int, int, int]:
        f = mma["fighters"][i]
        return (bool(f.get("champion")), f.get("rank") is not None, fights.get(i, 0))

    order = sorted(range(len(mma["fighters"])), key=fame, reverse=True)
    return [mma["fighters"][i] for i in order]


def still_there(ids: list[str], key: str) -> set[str]:
    """Which of these videos are still public and embeddable (50 a request, 1 quota unit each:
    checking every saved video costs next to nothing)."""
    ok: set[str] = set()
    for start in range(0, len(ids), 50):
        query = {"part": "status", "id": ",".join(ids[start : start + 50]), "key": key}
        with urlopen(Request(f"{VIDEOS}?{urlencode(query)}"), timeout=30) as res:
            for item in json.load(res).get("items", []):
                status = item.get("status", {})
                if status.get("privacyStatus") == "public" and status.get("embeddable", True):
                    ok.add(item["id"])
    return ok


def drop_gone(cache: dict[str, dict[str, str]], key: str) -> None:
    """Forget the videos the UFC has deleted, hidden or stopped embedding, so those fighters are
    searched again (and get the video back if it returns, or a newer one)."""
    saved = {fid: hit["id"] for fid, hit in cache.items() if hit.get("id")}
    alive = still_there(sorted(set(saved.values())), key)
    gone = [fid for fid, vid in saved.items() if vid not in alive]
    for fid in gone:
        del cache[fid]
    print(f"{len(saved) - len(gone)} saved videos still up, {len(gone)} gone: looked up again")


def fetch_missing(limit: int) -> None:
    key = api_key()
    if not key:
        print("no YOUTUBE_API_KEY: skipped")
        return
    cache = load()
    try:
        drop_gone(cache, key)
    except HTTPError as e:
        print(f"couldn't check the saved videos: YouTube said {e.code}")
    names: dict[str, int] = {}
    everyone = fighters_by_fame()
    for f in everyone:
        names[f["name"]] = names.get(f["name"], 0) + 1
    # Namesakes are skipped: a search can't tell them apart.
    todo = [f for f in everyone if f["id"] not in cache and names[f["name"]] == 1][:limit]
    print(f"{len(todo)} fighters to look up")
    found = 0
    for f in todo:
        try:
            video = pick(f["name"], search(f["name"], key))
            time.sleep(1)  # YouTube also limits searches per minute
        except HTTPError as e:
            print(f"stopped: YouTube said {e.code} (the day's quota, most likely)")
            break
        cache[f["id"]] = {
            "seen": date.today().isoformat(),
            **({"id": video["id"], "title": video["title"]} if video else {}),
        }
        found += video is not None
    save(cache)
    print(f"{found} videos found · {sum(1 for v in cache.values() if v.get('id'))} in all")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=90, help="searches this run (100 quota each)")
    fetch_missing(parser.parse_args().limit)


if __name__ == "__main__":
    main()
