from ufc_embedded.countries import (
    Person,
    Sources,
    country_of,
    described_as,
    list_name,
    match_countries,
)

DEMONYMS = {
    "brazilian": "BR",
    "american": "US",
    "russian": "RU",
    "dutch": "NL",
    "english": "GB-ENG",
    "british": "GB",
    "new zealand": "NZ",
}


def person(**kw: object) -> Person:
    base: Person = {
        "ufc": [],
        "names": [],
        "born": None,
        "description": "",
        "sport": [],
        "citizen": [],
        "nation": None,
    }
    return {**base, **kw}  # type: ignore[typeddict-item]


def test_list_name_cells() -> None:
    assert list_name("|{{sortname|Brandon|Royval}}") == ("Brandon Royval", "Brandon Royval")
    assert list_name("|{{Sortname|Bruno|Silva|Bruno Silva (fighter, born 1989)}}") == (
        "Bruno Silva",
        "Bruno Silva (fighter, born 1989)",
    )
    assert list_name("|[[Su Mudaerji]]") == ("Su Mudaerji", "Su Mudaerji")
    assert list_name("|Kennedy Freeman") == ("Kennedy Freeman", "Kennedy Freeman")
    assert list_name("|") is None


def test_described_as_skips_birthplace() -> None:
    assert described_as("Russian-born American mixed martial artist", DEMONYMS) == ["US"]
    assert described_as("New Zealand mixed martial artist", DEMONYMS) == ["NZ"]
    assert described_as("mixed martial artist", DEMONYMS) == []


def test_country_of() -> None:
    # Several countries: the description decides; one: that one; undecidable: none.
    assert (
        country_of(
            person(citizen=["US", "NL"], sport=["US"], description="Dutch-American kickboxer"),
            DEMONYMS,
        )
        == "NL"
    )
    assert country_of(person(citizen=["BR"]), DEMONYMS) == "BR"
    assert country_of(person(citizen=["BR", "US"]), DEMONYMS) is None
    # The UK: a nation from the description, else the birthplace.
    assert (
        country_of(person(citizen=["GB"], description="English mixed martial artist"), DEMONYMS)
        == "GB-ENG"
    )
    assert country_of(person(citizen=["GB"], nation="Q22"), DEMONYMS) == "GB-SCT"
    assert country_of(person(description="Welsh fighter"), {"welsh": "GB-WLS"}) == "GB-WLS"


def test_match_countries() -> None:
    src: Sources = {
        "fetched": "2026-12-19",
        "countries": {},
        "codes": {"BRA": "BR", "USA": "US", "NGR": "NG", "CHN": "CN"},
        "demonyms": DEMONYMS,
        "current": [
            ["Kamaru Usman", "Kamaru Usman", "NGR", ""],
            ["Zachary Reese", "Zachary Reese", "USA", "1995-01-02"],
            ["Su Mudaerji", "Su Mudaerji", "CHN", ""],
        ],
        "people": [
            person(ufc=["kamaru-usman"], names=["Kamaru Usman"], citizen=["US"]),  # the list wins
            person(ufc=["royce-gracie"], names=["Royce Gracie"], born="1966-12-12", citizen=["BR"]),
            person(names=["Old Name"], born="1970-01-01", citizen=["US"]),
            person(names=["Bruno Silva"], born="1989-07-13", citizen=["BR"]),
        ],
    }
    fighters = [
        ("kamaru-usman", "Kamaru Usman", None),
        ("zach-reese", "Zach Reese", "1995-01-02"),
        ("royce-gracie", "Royce Gracie", "1966-12-01"),  # a few days off: the same person
        ("old-name", "Old Name", "1990-01-01"),  # 20 years off: someone else
        ("bruno-silva-a", "Bruno Silva", "1989-07-13"),  # namesakes need the exact date
        ("bruno-silva-b", "Bruno Silva", "1990-03-16"),
    ]
    found = match_countries(fighters, src, {})
    assert found["kamaru-usman"] == "NG"
    assert found["zach-reese"] == "US"
    assert found["royce-gracie"] == "BR"
    assert "old-name" not in found
    assert found["bruno-silva-a"] == "BR" and "bruno-silva-b" not in found
    assert match_countries([("x", "Royce Gracie", None)], src, {"Royce Gracie": "US"}) == {
        "x": "US"
    }
