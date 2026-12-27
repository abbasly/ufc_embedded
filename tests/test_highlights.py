from ufc_embedded.highlights import Video, pick


def results(*titles: str) -> list[Video]:
    return [{"id": str(i), "title": t} for i, t in enumerate(titles)]


def test_prefers_highlight_packages() -> None:
    got = pick(
        "Alex Pereira",
        results("Alex Pereira vs Sean Strickland | FULL FIGHT", "Every Alex Pereira Knockout"),
    )
    assert got and got["title"] == "Every Alex Pereira Knockout"


def test_skips_shorts_interviews_and_podcasts() -> None:
    got = pick(
        "Kayla Harrison",
        results(
            "Kayla Harrison's Career So Far #ufc334",
            "Kayla Harrison Octagon Interview",
            "Unfiltered Episode 529: Kayla Harrison",
            "Kayla Harrison vs Julianna Pena | FULL FIGHT",
        ),
    )
    assert got and got["title"] == "Kayla Harrison vs Julianna Pena | FULL FIGHT"


def test_none_rather_than_someone_else() -> None:
    assert (
        pick("Mahammadali Osmanli", results("What a fight #ufcvegas121", "STUNG LIKE A BEE"))
        is None
    )
