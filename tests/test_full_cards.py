from datetime import date

from ufc_embedded.fight_cards import CardBout
from ufc_embedded.full_cards import full_cards
from ufc_embedded.upcoming import Event


def bout(a: str, b: str, segment: str = "main", outcome: str | None = None) -> CardBout:
    return {
        "segment": segment,  # type: ignore[typeddict-item]
        "weight": "Lightweight",
        "a_name": a,
        "b_name": b,
        "a_page": None,
        "b_page": None,
        "title": False,
        "outcome": outcome,  # type: ignore[typeddict-item]
        "method": None,
        "method_text": "",
        "round": None,
        "time": None,
        "missed_weight": False,
    }


def test_scheduled_events_get_their_whole_card() -> None:
    known = {"islam-makhachev": "islam-makhachev", "jack-della-maddalena": "jack-della-maddalena"}
    odds = [
        {
            "date": "2027-01-30",
            "name": "UFC 336",
            "fights": [
                {
                    "a": "islam-makhachev",
                    "b": "jack-della-maddalena",
                    "a_name": "Islam Makhachev",
                    "b_name": "Jack Della Maddalena",
                    "p_market": 0.8,
                }
            ],
        }
    ]
    scheduled: list[Event] = [
        {"date": "2027-01-16", "name": "UFC Fight Night: X vs. Y", "city": "Las Vegas"}
    ]
    cards_by_name = {
        "UFC 336": [
            bout("Islam Makhachev", "Jack Della Maddalena"),
            bout("New Guy", "Islam Makhachev", "prelims"),
        ],
        "UFC Fight Night: X vs. Y": [bout("Islam Makhachev", "Someone Else")],
    }
    cards = full_cards(
        odds, scheduled, known, date(2027, 1, 1), lambda name: cards_by_name.get(name, [])
    )
    assert [c["date"] for c in cards] == ["2027-01-16", "2027-01-30"]  # the unlisted event too
    ufc336 = cards[1]["fights"]
    assert len(ufc336) == 2 and ufc336[0]["main"] and ufc336[0]["p_market"] == 0.8
    assert ufc336[1]["a"] is None and ufc336[1]["segment"] == "prelims"  # a debutant: no id


def test_fought_bouts_are_left_out() -> None:
    cards = full_cards(
        [],
        [{"date": "2027-01-16", "name": "E", "city": ""}],
        {},
        date(2027, 1, 1),
        lambda _: [bout("A B", "C D", outcome="win")],
    )
    assert cards == []
