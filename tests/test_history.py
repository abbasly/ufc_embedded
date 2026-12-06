from typing import Any

import pandas as pd
import pytest

from ufc_embedded import data
from ufc_embedded.features import appearances, pre_fight_features
from ufc_embedded.fight_cards import CardBout, parse_fight_card
from ufc_embedded.history import (
    Fighters,
    Page,
    PastEvent,
    division,
    length_cm,
    outcome_columns,
    parse_fighter_page,
    parse_past,
    wikipedia_rows,
)

PAST = """==Past events==
{| class="wikitable"
! # !! Event !! Date
|-
|800
|[[UFC Fight Night: Adesanya vs. Kopylov]]
|{{dts|2026|Dec|5}}
|[[ANB Arena|anb Arena]]
|-
|798
|[[UFC 334|UFC 334: Gane vs. Hokit]]
|{{dts|2026|Nov|14}}
|rowspan=2|[[Madison Square Garden]]
|}"""


def test_past_events_with_their_pages() -> None:
    assert parse_past(PAST) == [
        {
            "date": "2026-12-05",
            "name": "UFC Fight Night: Adesanya vs. Kopylov",
            "page": "UFC Fight Night: Adesanya vs. Kopylov",
        },
        {"date": "2026-11-14", "name": "UFC 334: Gane vs. Hokit", "page": "UFC 334"},
    ]


def test_divisions_as_ufcstats_names_them() -> None:
    assert division("Light heavyweight") == "Light Heavyweight"
    assert division("Women's strawweight") == "Women's Strawweight"
    # Someone missed weight: UFCStats keeps the bout in the division it was booked at.
    assert division("Catchweight (160.2 lb)", missed_weight=True) == "Lightweight"
    assert division("Catchweight (172 lb)") == "Welterweight"  # 2 lb over: missed weight
    assert division("Catchweight (190 lb)") == "Catch Weight"  # agreed in advance
    assert division("Catchweight (116 lb)", women=True) == "Women's Strawweight"


def bout(method: str, outcome: str | None = "win", **extra: Any) -> CardBout:
    b: dict[str, Any] = {
        "segment": "main",
        "weight": "Lightweight",
        "a_name": "A One",
        "b_name": "B Two",
        "a_page": None,
        "b_page": None,
        "title": False,
        "outcome": outcome,
        "method": None,
        "method_text": method,
        "round": 3,
        "time": "5:00",
        "missed_weight": False,
    }
    return {**b, **extra}  # type: ignore[typeddict-item]


@pytest.mark.parametrize(
    ("method", "outcome", "result", "winner"),
    [
        ("Decision (split)", "win", "Decision - Split", "A One"),
        ("TKO (punches)", "win", "KO/TKO", "A One"),
        ("TKO (doctor stoppage)", "win", "TKO - Doctor's Stoppage", "A One"),
        ("Submission (rear-naked choke)", "win", "Submission", "A One"),
        ("Disqualification (illegal knee)", "win", "DQ", "A One"),
        ("Draw (majority)", "draw", "Decision - Majority", None),
        ("No Contest (overturned)", "nc", "Overturned", None),
        ("No Contest (accidental eye poke)", "nc", "Could Not Continue", None),
    ],
)
def test_results_as_ufcstats_writes_them(
    method: str, outcome: str, result: str, winner: str | None
) -> None:
    out = outcome_columns(bout(method, outcome))
    assert (out["result"], out["winner"]) == (result, winner)


def test_card_rows_keep_round_time_pages_and_who_missed_weight() -> None:
    text = """Jim Miller's opponent missed weight.

At the weigh-ins, one fighter missed weight:
* [[Terrance McKinney]] weighed in at 160.2 pounds.

==Fight card==
{{MMAevent card|Main card}}
{{MMAevent bout|Lightweight|[[Ian Garry|I. Garry]]|def.|[[Y. Amosov]]|TKO (punches)|4|3:48|}}
{{MMAevent bout|Catchweight (160.2 lb)|[[T. McKinney]]|def.|[[J. Miller (MMA)]]|SUB|1|0:52|}}"""
    first, second = parse_fight_card(text)
    assert (first["round"], first["time"], first["a_page"], first["missed_weight"]) == (
        4,
        "3:48",
        "Ian Garry",
        False,
    )
    assert first["method_text"] == "TKO (punches)"
    assert second["missed_weight"] and second["b_page"] == "J. Miller (MMA)"


def test_lengths_in_any_unit() -> None:
    assert length_cm("{{height|ft=6|in=0}}") == 182.88
    assert length_cm("75 in") == 190.5
    assert length_cm("{{convert|190|cm|ftin|abbr=on}}") == 190.0
    assert length_cm("1.85 m") == 185.0


def test_a_fighter_page_gives_their_ufcstats_id_bio_and_record() -> None:
    page = parse_fighter_page("""{{Infobox martial artist
| name = Roman Kopylov
| birth_date = {{Birth date and age|1991|05|04|df=yes}}
| height = {{height|ft=6|in=0}}
| reach = 75 in<ref>{{Cite web|url=http://www.ufcstats.com/fighter-details/9d83f6da776ff7d6}}</ref>
| stance = Southpaw
| mma_ko_win = 13
| mma_sub_win =
| mma_dec_win = 4
| mma_sub_loss = 2
| mma_dec_loss = 3
| mma_draw =
}}""")
    assert page.ufcstats_id == "9d83f6da776ff7d6"
    assert page.bio == {
        "dob": "1991-05-04",
        "height_cm": 182.88,
        "reach_cm": 190.5,
        "stance": "Southpaw",
    }
    assert page.record == (17, 5, 0)


# --- Matching and rows, on a tiny base --------------------------------------------------------


def base_row(
    date: str, weight: str, f1: tuple[str, str], f2: tuple[str, str], w: tuple[int, int]
) -> dict[str, Any]:
    row: dict[str, Any] = {
        "event_date": pd.Timestamp(date),
        "weight_class": weight,
        "fight_url": f"x/{f1[0]}-{f2[0]}-{date}",
        "winner": f1[1],
        "result": "KO/TKO",
        "finish_round": 1,
        "finish_time": "1:00",
        "title_fight": False,
    }
    for k, (fid, name) in (("1", f1), ("2", f2)):
        row[f"f_{k}_name"] = name
        row[f"f_{k}_url"] = row[f"f_{k}_fighter_url"] = f"x/{fid}"
        for c in (
            "f_name",
            "l_name",
            "nickname",
            "weight_lbs",
            "stance",
            "dob",
            "nc_dq",
            "SlpM",
            "Str_Acc",
            "SApM",
            "Str_Def",
            "TD_Avg",
            "TD_Acc",
            "TD_Def",
            "Sub_Avg",
        ):
            row[f"f_{k}_fighter_{c}"] = None
        row[f"f_{k}_fighter_height_cm"] = 180.0
        row[f"f_{k}_fighter_reach_cm"] = 185.0
        row[f"f_{k}_fighter_w"], row[f"f_{k}_fighter_l"], row[f"f_{k}_fighter_d"] = (
            (w[0], w[1], 0) if k == "1" else (5, 5, 0)
        )
        for col in (
            "knockdowns",
            "sig_strikes_att",
            "sig_strikes_succ",
            "takedown_att",
            "takedown_succ",
            "submission_att",
            "ctrl_time_sec",
        ):
            row[f"f_{k}_{col}"] = 10
    return row


BASE = pd.DataFrame(
    [
        base_row(
            "2026-01-10",
            "Middleweight",
            ("silva1", "Bruno Silva"),
            ("opp1", "Opponent One"),
            (23, 12),
        ),
        base_row(
            "2026-02-10", "Flyweight", ("silva2", "Bruno Silva"), ("opp2", "Opponent Two"), (14, 5)
        ),
        base_row(
            "2026-03-10",
            "Women's Strawweight",
            ("lucindo", "Iasmin Lucindo"),
            ("opp3", "Opponent Three"),
            (17, 6),
        ),
        base_row(
            "2026-04-10",
            "Welterweight",
            ("garry", "Ian Machado Garry"),
            ("opp4", "Opponent Four"),
            (17, 1),
        ),
    ]
)


def test_namesakes_spellings_and_catchweight_women_are_matched() -> None:
    f = Fighters.from_raw(BASE)
    assert f.match("Bruno Silva", "Flyweight", False) == (
        "silva2",
        "name",
    )  # the namesake in that division
    assert f.match("Bruno Silva", "Middleweight", False) == ("silva1", "name")
    assert f.match("Machado Garry Ian", "Welterweight", False) == ("garry", "word order")
    # A women's catchweight bout: "Catch Weight" doesn't say so, the flag does.
    assert f.match("Iasmin Lucindo", "Catch Weight", True) == ("lucindo", "name")
    assert f.match("Iasmin Lucindo", "Catch Weight", False) == (None, "")


def test_rows_carry_bio_and_update_records_and_leave_stats_empty() -> None:
    cards = {
        "Night 1": [
            bout(
                "TKO (punches)",
                a_name="Ian Machado Garry",
                b_name="Debut Fighter",
                weight="Welterweight",
            )
        ],
        "Night 2": [
            bout(
                "Decision (unanimous)",
                a_name="Debut Fighter",
                b_name="Bruno Silva",
                weight="Flyweight",
            )
        ],
    }
    events: list[PastEvent] = [
        {"date": "2026-12-12", "name": "Night 2", "page": "Night 2"},
        {"date": "2026-12-05", "name": "Night 1", "page": "Night 1"},
    ]
    pages = {"Debut Fighter": Page(None, {"height_cm": 175.0}, (9, 0, 0))}
    rows, report = wikipedia_rows(
        events,
        lambda p: cards[p],
        Fighters.from_raw(BASE),
        list(BASE.columns),
        {},
        lambda t: pages.get(t, Page()),
    )
    assert report.new == [
        "Debut Fighter (wiki-debut-fighter)",
        "Debut Fighter (wiki-debut-fighter)",
    ]
    assert list(rows["event_date"]) == ["2026-12-05", "2026-12-12"]  # oldest first
    garry = rows.iloc[0]
    assert garry["f_1_fighter_url"].endswith("/garry") and garry["f_1_fighter_height_cm"] == 180.0
    assert (garry["f_1_fighter_w"], garry["f_1_fighter_l"]) == (18, 1)  # 17-1 plus this win
    silva = rows.iloc[1]
    assert silva["f_2_fighter_url"].endswith("/silva2")  # the flyweight Bruno Silva
    assert (silva["f_2_fighter_w"], silva["f_2_fighter_l"]) == (14, 6)
    # The debutant without a page link on the card: a record of their UFC results so far.
    assert (silva["f_1_fighter_w"], silva["f_1_fighter_l"]) == (1, 1)
    assert rows["f_1_sig_strikes_att"].isna().all()  # no per-fight stats


def test_a_fight_without_stats_counts_for_results_but_not_for_rates(
    tmp_path: Any, monkeypatch: Any
) -> None:
    rows = BASE.iloc[[3]].copy()
    later = rows.copy()
    later["event_date"] = pd.Timestamp("2026-12-05")
    later["fight_url"] = "x/later"
    for k in "12":
        for col in (
            "knockdowns",
            "sig_strikes_att",
            "sig_strikes_succ",
            "takedown_att",
            "takedown_succ",
            "submission_att",
            "ctrl_time_sec",
        ):
            later[f"f_{k}_{col}"] = None
    third = rows.copy()
    third["event_date"] = pd.Timestamp("2027-01-05")
    third["fight_url"] = "x/third"
    app = appearances(pd.concat([rows, later, third], ignore_index=True))
    prior = {
        "sig_per_min": 4.0,
        "td_per_min": 0.1,
        "sub_per_min": 0.05,
        "kd_per_min": 0.02,
        "ctrl_share": 0.1,
        "str_acc": 0.45,
        "td_acc": 0.35,
    }
    f = pre_fight_features(app, prior)
    garry = f[app["id"] == "garry"].reset_index(drop=True)
    # Going into the third fight: two UFC fights and their cage time, but the strike rate is
    # the first fight's alone, as it was going into the second.
    fights, minutes, slpm = (
        garry[c].to_numpy(dtype=float) for c in ("ufc_fights", "ufc_minutes", "slpm")
    )
    assert fights[2] == 2
    assert minutes[2] == 2 * minutes[1]
    assert slpm[2] == pytest.approx(slpm[1])


def test_load_raw_adds_wikipedia_after_the_base_only(tmp_path: Any, monkeypatch: Any) -> None:
    base = BASE.copy()
    wiki = BASE.iloc[[0, 3]].copy()
    wiki.loc[wiki.index[0], "event_date"] = pd.Timestamp("2026-02-01")  # already in the base's span
    wiki.loc[wiki.index[1], "event_date"] = pd.Timestamp("2026-12-05")
    base.to_csv(tmp_path / "base.csv", index=False)
    wiki.to_csv(tmp_path / "wiki.csv", index=False)
    monkeypatch.setattr(data, "FIGHTS_CSV", tmp_path / "missing.csv")
    monkeypatch.setattr(data, "BASE_CSV", tmp_path / "base.csv")
    monkeypatch.setattr(data, "WIKI_CSV", tmp_path / "wiki.csv")
    raw = data.load_raw()
    assert len(raw) == len(base) + 1
    assert raw["event_date"].max() == pd.Timestamp("2026-12-05")
    assert raw["f_1_fighter_w"].dtype.kind == "i"
    # The UFCStats data back with that card: Wikipedia's copy steps aside.
    fresh = pd.concat([base, wiki.iloc[[1]]])
    fresh.to_csv(tmp_path / "fresh.csv", index=False)
    monkeypatch.setattr(data, "FIGHTS_CSV", tmp_path / "fresh.csv")
    assert len(data.load_raw()) == len(fresh)
