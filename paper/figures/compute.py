"""Compute (once) the data behind the paper's figures, with the project's own code, and cache it.

Run from the repository root:  uv run python paper/figures/compute.py [predictor|drift|elo ...]
Writes paper/figures/cache/*.pkl; plot.py draws the figures from them. Nothing is written into
the repository, and nothing is logged to W&B: these are re-runs of the published experiments
(same seeds), only to draw them at paper size.
"""

import pickle
import sys
from pathlib import Path

import numpy as np

from ufc_embedded import elo_forecast as EF
from ufc_embedded import recency as RC
from ufc_embedded import train as T

CACHE = Path(__file__).resolve().parent / "cache"


def predictor() -> None:
    """Out-of-fold predictions on the rolling 2019-23 validation years (as train.py)."""
    data = T.build(0)
    feats, m = data.feats, data.m
    losses = []
    for k in T.ELO_KS:
        mk, _ = T.with_elo(feats, m, k)
        val = T.split(mk)["val"]
        losses.append(T.metrics(val["y"], val["p_elo"])["log_loss"])
    m, _ = T.with_elo(feats, m, T.ELO_KS[int(np.argmin(losses))])
    oof, _, _ = T.compare_feature_sets(m)
    oof[["y", "p_v1", "p_v2", "p_elo", "p_market"]].to_pickle(CACHE / "oof.pkl")


def drift() -> None:
    """How the sport changed, per year (as recency.py)."""
    RC.style_drift().to_pickle(CACHE / "drift.pkl")


def elo() -> None:
    """The Elo forecast study (as elo_forecast.py), keeping what the figures need."""
    out: dict = {}

    def keep(table, test, models, scores):  # replaces elo_forecast.plots
        out["table"] = table
        out["coverage"] = {
            (name, h): (float(s["in50"].mean()), float(s["in80"].mean()))
            for (name, h), s in scores.items()
        }
        examples = []
        for who in EF.EXAMPLES:
            rows = test.index[(test["name"] == who) & test["y3"].notna()]
            if len(rows) == 0:
                continue
            i = rows[0]
            s = models["full"][i]
            examples.append(
                {
                    "name": who,
                    "date": test.loc[i, "date"].date().isoformat(),
                    "r0": float(test.loc[i, "rating"]),
                    "q": np.quantile(s, [0.1, 0.25, 0.5, 0.75, 0.9], axis=0),
                    "mean": s.mean(axis=0),
                    "actual": [float(test.loc[i, f"y{h}"]) for h in range(1, 4)],
                }
            )
        out["examples"] = examples
        return {}

    EF.plots = keep
    sys.argv = ["elo_forecast", "--wandb", "disabled"]
    EF.main()
    with open(CACHE / "elo.pkl", "wb") as f:
        pickle.dump(out, f)


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    jobs = {"predictor": predictor, "drift": drift, "elo": elo}
    for name in sys.argv[1:] or list(jobs):
        print("computing", name, flush=True)
        jobs[name]()
    print("done")
