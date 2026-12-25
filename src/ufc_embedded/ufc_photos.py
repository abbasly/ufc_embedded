"""UFC.com headshots: the photos the UFC itself uses (head and shoulders on a transparent
background, 256x160), in place of the Wikipedia photos where a fighter has one.

Each fighter's athlete page (ufc.com/athlete/<slug>) is read once: the slug is their UFC.com id
from Wikidata (matched as in countries.py) or else their name as a slug. Namesakes on our side
are only looked up by a Wikidata id with their exact date of birth. Found headshots are saved as
small WebP files (data/processed/ufc_photos/<public id>.webp, not in git) and uploaded to
Cloudflare R2, served at photos.anarli.com (UFC.com's own can't be drawn into the share images).

R2's free tier counts every upload and listing (1M a month) and every read the cache misses
(10M): so each photo is uploaded once, with a year's caching, and its URL carries the date it
was found (?v=), which changes when a fighter gets a new headshot. What was read and uploaded is
remembered in data/processed/ufc_photos.json (in git), so a refresh only reads pages for
fighters not seen before and uploads only new photos; the bucket is never listed.

``python -m ufc_embedded.ufc_photos`` looks up the missing ones (most recent fighters first),
politely spaced, and uploads them when R2's keys are set (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
R2_SECRET_ACCESS_KEY; locally from ~/.config/ufc-embedded/r2.env). It can be stopped and run
again. The site only links photos that were uploaded.
"""

import argparse
import io
import json
import os
import re
import socket
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from pathlib import Path
from typing import Any
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from ufc_embedded.data import PROCESSED_DIR, PROJECT_ROOT, slugify
from ufc_embedded.wikipedia import Photo

CACHE = PROCESSED_DIR / "ufc_photos.json"  # public id -> {"slug", "headshot", "seen"};
# {"seen"} (or null, from the first run) when there was no headshot
PHOTO_DIR = PROCESSED_DIR / "ufc_photos"
BUCKET = "ufc-photos"
PHOTO_URL = "https://photos.anarli.com/ufc/{id}.webp?v={version}"  # the bucket's public domain
KEYS = ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
LOCAL_KEYS = Path.home() / ".config" / "ufc-embedded" / "r2.env"
ATHLETE = "https://www.ufc.com/athlete/{slug}"
# A browser's: UFC.com turns some clients away.
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0 Safari/537.36"
)
HEADSHOT = re.compile(
    r'src="(https://(?:www\.)?ufc\.com/images/styles/event_results_athlete_headshot/[^"]+)"'
)
NAME = re.compile(r'<h1 class="hero-profile__name">([^<]+)</h1>')
PAUSE_S = 2.0
# Every network wait gives up after this (also looking up the address, which urlopen's own
# timeout doesn't cover): a laptop going offline mid-request mustn't hang the run for hours.
socket.setdefaulttimeout(30)
RETRY_DAYS = 30


def get(url: str, retries: int = 3) -> bytes | None:
    """The body, or None for a page that isn't there."""
    for attempt in range(retries):
        try:
            with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=30) as res:
                body: bytes = res.read()
                return body
        except HTTPError as e:
            if e.code in (403, 404):  # no page, or one UFC.com has locked (long-retired fighters)
                return None
            if attempt == retries - 1:
                raise
        except OSError:
            if attempt == retries - 1:
                raise
        time.sleep(5 * (attempt + 1))
    return None


def headshot_of(slug: str, name: str) -> str | None:
    """The headshot on an athlete page, if the page is about this name and has a real photo."""
    html = get(ATHLETE.format(slug=slug))
    if not html:
        return None
    text = html.decode("utf-8", "replace")
    shown = NAME.search(text)
    # A different name on the page: someone else's (a namesake), or another spelling, which is
    # fine when the surnames agree.
    if shown and slugify(shown.group(1)).rsplit("-", 1)[-1] != slugify(name).rsplit("-", 1)[-1]:
        return None
    # The page also shows past opponents' headshots: only one named after this fighter
    # (UFC names them SURNAME_FIRSTNAME_...) is theirs.
    surnames = {_letters(slugify(name).rsplit("-", 1)[-1])}
    if shown:
        surnames.add(_letters(slugify(shown.group(1)).rsplit("-", 1)[-1]))
    for found in HEADSHOT.finditer(text):
        url = found.group(1)
        file = _letters(url.rsplit("/", 1)[-1].split("?")[0])
        if "silhouette" not in file and any(s and s in file for s in surnames):
            return url.replace("&amp;", "&").replace("//ufc.com", "//www.ufc.com")
    return None


def _letters(text: str) -> str:
    return re.sub(r"[^a-z]", "", slugify(text))


def save_webp(url: str, path: Path) -> bool:
    from PIL import Image

    body = get(url)
    if not body:
        return False
    image = fill_frame(Image.open(io.BytesIO(body)).convert("RGBA"))
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "WEBP", quality=82, method=6)
    return True


def fill_frame(image: Any) -> Any:
    """A headshot whose fighter stops short of the bottom (UFC's Jon Jones: shifted up, an empty
    band below the shoulders) is cropped to the fighter and enlarged to fill the frame again,
    so it sits like everyone else's on the card."""
    from PIL import Image

    box = image.getchannel("A").getbbox()
    width, height = image.size
    if not box or box[3] >= height - 4:
        return image
    bottom = box[3]
    scale = height / bottom
    grown = image.crop((0, 0, width, bottom)).resize(
        (round(width * scale), height), Image.Resampling.LANCZOS
    )
    left = (grown.width - width) // 2
    return grown.crop((left, 0, left + width, height))


def candidates(fighters: list[dict[str, Any]]) -> dict[str, list[str]]:
    """UFC.com slugs to try per public id: the Wikidata one(s), then the name's slug."""
    from ufc_embedded.countries import _born_fits, sources

    src = sources()
    by_name: dict[str, list[dict[str, Any]]] = {}
    for p in src["people"] if src else []:
        for n in {slugify(x) for x in p["names"]}:
            by_name.setdefault(n, []).append(dict(p))
    count: dict[str, int] = {}
    for f in fighters:
        count[slugify(f["name"])] = count.get(slugify(f["name"]), 0) + 1
    out: dict[str, list[str]] = {}
    for f in fighters:
        key = slugify(f["name"])
        namesake = count[key] > 1
        slugs = [
            u
            for p in by_name.get(key, [])
            if _born_fits(p["born"], f.get("born"), namesake)
            for u in p["ufc"]
        ]
        if not namesake:
            slugs.append(key)
        out[f["id"]] = list(dict.fromkeys(slugs))
    return out


def load() -> dict[str, dict[str, str] | None]:
    cache: dict[str, dict[str, str] | None] = (
        json.loads(CACHE.read_text()) if CACHE.exists() else {}
    )
    return cache


def photos(public_ids: list[str]) -> dict[str, Photo]:
    """Photo (url, credit_url) per public id, for those with a saved UFC headshot."""
    cache = load()
    out: dict[str, Photo] = {}
    for pid in public_ids:
        hit = cache.get(pid)
        if hit and hit.get("uploaded"):
            out[pid] = {
                "url": PHOTO_URL.format(id=pid, version=hit["uploaded"]),
                "credit_url": ATHLETE.format(slug=hit["slug"]),
            }
    return out


def r2_keys() -> dict[str, str] | None:
    """R2's keys from the environment (CI), else from the local keys file, or None."""
    keys = {k: os.environ[k] for k in KEYS if os.environ.get(k)}
    if len(keys) < len(KEYS) and LOCAL_KEYS.exists():
        for line in LOCAL_KEYS.read_text().splitlines():
            name, _, value = line.partition("=")
            if name.strip() in KEYS and value.strip():
                keys.setdefault(name.strip(), value.strip())
    return keys if len(keys) == len(KEYS) else None


def upload(path: Path, key: str, keys: dict[str, str]) -> bool:
    """One file into the bucket (curl signs the request: no S3 library needed)."""
    url = f"https://{keys['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com/{BUCKET}/{key}"
    result = subprocess.run(
        [
            "curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "60",
            "--aws-sigv4", "aws:amz:auto:s3",
            "--user", f"{keys['R2_ACCESS_KEY_ID']}:{keys['R2_SECRET_ACCESS_KEY']}",
            "-H", "Content-Type: image/webp",
            "-H", "Cache-Control: public, max-age=31536000, immutable",
            "-T", str(path), url,
        ],
        capture_output=True,
        text=True,
    )  # fmt: skip
    return result.stdout.strip() == "200"


def upload_pending() -> None:
    """Upload every found headshot not uploaded yet (or found again since): one write each."""
    keys = r2_keys()
    cache = load()
    pending = [
        pid
        for pid, hit in cache.items()
        if hit
        and hit.get("headshot")
        and hit.get("uploaded") != hit["seen"]
        and (PHOTO_DIR / f"{pid}.webp").exists()
    ]
    if not pending:
        return
    if keys is None:
        print(f"{len(pending)} photos to upload, but no R2 keys: skipped")
        return
    done = 0
    with ThreadPoolExecutor(8) as pool:
        ok = pool.map(
            lambda pid: upload(PHOTO_DIR / f"{pid}.webp", f"ufc/{pid}.webp", keys), pending
        )
        for pid, uploaded in zip(pending, ok, strict=True):
            if uploaded:
                cache[pid]["uploaded"] = cache[pid]["seen"]  # type: ignore[index]
                done += 1
    save(cache)
    print(f"uploaded {done} of {len(pending)} photos to R2")


def save(cache: dict[str, dict[str, str] | None]) -> None:
    CACHE.write_text(json.dumps(cache, indent=0, ensure_ascii=False, sort_keys=True))


def fetch_missing(
    fighters: list[dict[str, Any]],
    limit: int | None = None,
    pause: float = PAUSE_S,
    retry_recent: int = 0,
    workers: int = 1,
) -> None:
    """Read the athlete pages of fighters not looked up yet (in the given order), and again of
    the ``retry_recent`` first ones still without a headshot (the UFC adds one after a debut),
    once a month."""
    cache = load()
    today = date.today()

    def due(f: dict[str, Any], i: int) -> bool:
        if f["id"] not in cache:
            return True
        hit = cache[f["id"]]
        if i >= retry_recent or (hit and hit.get("headshot")):
            return False
        seen = hit.get("seen") if hit else None
        return seen is None or (today - date.fromisoformat(seen)).days >= RETRY_DAYS

    todo = [f for i, f in enumerate(fighters) if due(f, i)][:limit]
    slugs = candidates(todo)
    print(f"{len(todo)} fighters to look up")

    def lookup(f: dict[str, Any]) -> tuple[str, dict[str, str]]:
        hit: dict[str, str] = {"seen": today.isoformat()}  # looked, nothing found
        for slug in slugs[f["id"]]:
            url = headshot_of(slug, f["name"])
            time.sleep(pause)
            if url and save_webp(url, PHOTO_DIR / f"{f['id']}.webp"):
                hit = {"slug": slug, "headshot": url, "seen": today.isoformat()}
                time.sleep(pause)
                break
        return f["id"], hit

    # A few at a time, each spaced out: a page and a photo every couple of seconds apiece.
    with ThreadPoolExecutor(workers) as pool:
        jobs = [pool.submit(lookup, f) for f in todo]
        for n, job in enumerate(as_completed(jobs), 1):
            try:
                pid, hit = job.result()
            except OSError as e:
                print(f"skipped one: {e}")
                continue
            cache[pid] = hit
            if n % 20 == 0 or n == len(todo):
                save(cache)
                found = sum(1 for v in cache.values() if v and v.get("headshot"))
                print(f"{n}/{len(todo)} looked up · {found} headshots in all", flush=True)
    save(cache)


def fighters_by_recency() -> list[dict[str, Any]]:
    """Every fighter in MMA Math's data, latest UFC fight first."""
    mma = json.loads((PROJECT_ROOT / "web" / "public" / "data" / "mma_math.json").read_text())
    last: dict[int, str] = {}
    for winner, loser, day, *_ in mma["fights"]:
        last[winner] = max(last.get(winner, ""), day)
        last[loser] = max(last.get(loser, ""), day)
    order = sorted(range(len(mma["fighters"])), key=lambda i: last.get(i, ""), reverse=True)
    return [mma["fighters"][i] for i in order]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=None, help="look up at most this many")
    parser.add_argument("--pause", type=float, default=PAUSE_S, help="seconds between requests")
    parser.add_argument(
        "--retry-recent",
        type=int,
        default=0,
        help="look again (monthly) at this many of the latest fighters still without a headshot",
    )
    parser.add_argument("--workers", type=int, default=1, help="pages read at the same time")
    parser.add_argument("--upload-only", action="store_true", help="only upload what's pending")
    parser.add_argument(
        "--oldest-first",
        action="store_true",
        help="start from the longest-retired fighters (while a refresh takes the newest)",
    )
    args = parser.parse_args()
    if not args.upload_only:
        order = fighters_by_recency()
        if args.oldest_first:
            order.reverse()
        fetch_missing(order, args.limit, args.pause, args.retry_recent, args.workers)
    upload_pending()


if __name__ == "__main__":
    main()
