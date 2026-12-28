"""Upcoming cards in full, for the site's prediction pages: every UFC event Wikipedia lists as
scheduled in the coming weeks (not only those the bookmakers already list), each with its whole
card from its Wikipedia page in running order (main card first, the main event at the top), the
bookmakers' odds wherever they have a bout. The same cards Pick'em plays (pickem_sync.py).

A card with no Wikipedia card yet keeps the bookmakers' bouts; a fighter we have no data on
(a debutant) gets a null id, as before.
"""

from collections.abc import Callable
from datetime import date
from typing import Any

from ufc_embedded.fight_cards import CardBout, fetch_fight_card
from ufc_embedded.pickem_sync import SCHEDULED_DAYS, card_bouts, with_scheduled
from ufc_embedded.upcoming import Event, _matcher


def full_cards(
    cards: list[dict[str, Any]],
    scheduled: list[Event],
    known: dict[str, str],
    today: date,
    fetch: Callable[[str], list[CardBout]] = fetch_fight_card,
) -> list[dict[str, Any]]:
    """``cards`` (the bookmakers' upcoming cards) with the scheduled events they lack added, and
    every card's fights taken from Wikipedia where it has the card. ``known`` maps a name slug
    to a public fighter id, as for ``upcoming_cards``."""
    ids = set(known.values())
    lookup = _matcher(known)
    every = with_scheduled(cards, [dict(e) for e in scheduled], today, SCHEDULED_DAYS)
    out = []
    for card in sorted(every, key=lambda c: c["date"]):
        wiki = fetch(card["name"]) if card.get("name") else []
        bouts = [b for b in card_bouts(card, wiki, lookup) if b["outcome"] is None]
        if not bouts:
            continue
        fights = [
            {
                "a": b["a"] if b["a"] in ids else None,
                "b": b["b"] if b["b"] in ids else None,
                "a_name": b["a_name"],
                "b_name": b["b_name"],
                "p_market": b["p_market"],
                "main": i == 0,
                "segment": b["segment"],
                "title": b["title"],
            }
            for i, b in enumerate(bouts)
        ]
        out.append({**{k: v for k, v in card.items() if k != "fights"}, "fights": fights})
    return out
