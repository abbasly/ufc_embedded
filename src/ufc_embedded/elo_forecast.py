"""Forecasting a fighter's Elo over their next three fights (``uv run python -m
ufc_embedded.elo_forecast``).

The question: standing after a fighter's latest fight, what will their Elo be after each of
their next 1, 2 and 3 fights, as a distribution rather than one number?

Elo is built so that the naive answer is "flat": if its own win chances were right, the
expected change in any fight would be ``K * (p - E) = 0``. So extending a curve's recent trend
is the wrong idea; the forecast can only beat "flat" where Elo's win chances are
*systematically* off, e.g. for young fighters still improving and older ones in decline.

The model simulates the next three fights many times:

- **Opponent**: matchmaking pairs fighters of similar rating; the opponent's rating is drawn
  from the fitted relation between a fighter's rating and their opponents' (with its scatter).
- **Time**: the gap to each fight is drawn from past gaps, so the fighter ages.
- **Result**: a small logistic model of the win chance from the rating gap, age, experience
  and recent form (the "full" model), or Elo's own chance (the "Elo-only" ablation).
- **Update**: the real Elo rule (start 1500, K = 80).

Baselines: **flat** (today's rating, with the spread of past h-fight changes) and **trend**
(flat, shifted by the average of the last three changes).

Everything the forecasts learn from comes from fights before ``TRAIN_END``; every forecast
made from ``TRAIN_END`` on is scored against what happened: error of the median (Elo points),
CRPS (the whole distribution), and whether the 50% and 80% bands hold 50% and 80% of
outcomes. Gains over flat come with paired bootstrap 95% intervals. Results are logged live to
Weights & Biases; plots go to ``docs/experiments/``.
"""

import argparse
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402

from ufc_embedded.ratings import elo, expected  # noqa: E402
from ufc_embedded.tracking import Tracker  # noqa: E402
from ufc_embedded.train import build  # noqa: E402

K = 80.0  # the site's Elo step (train.py picks it; this is its value)
HORIZON = 3
TRAIN_END = pd.Timestamp("2021-01-01")
N_SIMS = 600
QUANTILES = [0.1, 0.25, 0.5, 0.75, 0.9]
SEED = 0
OUT = Path(__file__).resolve().parents[2] / "docs" / "experiments"
WIN_FEATURES = ["d", "age30", "age30_sq", "log_n", "trend"]
VAL_START = pd.Timestamp("2018-01-01")  # variants are chosen on 2018-20, fit on what came before
AGE_EDGES = [25, 27, 29, 31, 33, 35, 37]  # "bins": a free effect per age band
MATCH_BINS = 10  # "bins": opponents as they were for fighters at the same rating decile
# The forecast variants: (age effect, matchmaking). The site uses PRODUCTION.
VARIANTS = {
    "full": ("curve", "line"),
    "age_bins": ("bins", "line"),
    "match_bins": ("curve", "bins"),
    "age_match_bins": ("bins", "bins"),
}
PRODUCTION = "full"
# Fighters shown as example fans (each from their first fight in the test period).
EXAMPLES = [
    "Islam Makhachev",
    "Ilia Topuria",
    "Alex Pereira",
    "Belal Muhammad",
    "Tony Ferguson",
    "Jim Miller",
]


def elo_table(feats: pd.DataFrame) -> pd.DataFrame:
    """One row per fighter per fight: pre- and post-fight Elo, the opponent's, age, experience,
    and the sum of the last three Elo changes going in (``trend``) and coming out
    (``trend_after``)."""
    pre, _ = elo(feats, K)
    t = feats[["id", "name", "date", "fight", "side", "won", "age", "ufc_fights"]].copy()
    t["pre"] = pre.to_numpy()
    opp = t[["fight", "side", "id", "pre"]].rename(columns={"id": "opp", "pre": "opp_pre"})
    opp["side"] = 3 - opp["side"]
    t = t.merge(opp, on=["fight", "side"], how="inner")
    e = 1 / (1 + 10 ** ((t["opp_pre"] - t["pre"]) / 400))
    t["change"] = np.where(t["won"].notna(), K * (t["won"].fillna(0) - e), 0.0)
    t["post"] = t["pre"] + t["change"]
    t = t.sort_values(["id", "date", "fight"], kind="stable").reset_index(drop=True)
    g = t.groupby("id", sort=False)
    t["trend_after"] = g["change"].transform(lambda c: c.rolling(3, min_periods=1).sum())
    t["trend"] = g["trend_after"].shift(1).fillna(0.0)
    t["gap_days"] = g["date"].diff().dt.days
    return t


def win_features(
    d: np.ndarray, age: np.ndarray, n: np.ndarray, trend: np.ndarray, age_mode: str = "curve"
) -> np.ndarray:
    """The win model's inputs. ``curve``: age as a parabola around 30; ``bins``: one indicator
    per age band (any shape)."""
    if age_mode == "bins":
        band = np.digitize(age, AGE_EDGES)
        ages = (band[:, None] == np.arange(1, len(AGE_EDGES) + 1)[None, :]).astype(float)
        return np.column_stack([d, ages, np.log1p(n), trend / 100])
    a = age - 30
    return np.column_stack([d, a, a * a / 10, np.log1p(n), trend / 100])


def fit_components(
    t: pd.DataFrame, end: pd.Timestamp = TRAIN_END, variant: str = PRODUCTION
) -> dict[str, Any]:
    """Everything the simulation learns, from fights before ``end`` only."""
    age_mode, match_mode = VARIANTS[variant]
    train = t[(t["date"] < end) & t["won"].isin([0.0, 1.0])]
    x = win_features(
        ((train["pre"] - train["opp_pre"]) / 400).to_numpy(),
        train["age"].to_numpy(),
        train["ufc_fights"].to_numpy(),
        train["trend"].to_numpy(),
        age_mode,
    )
    win = LogisticRegression(C=10.0, max_iter=1000).fit(x, train["won"].to_numpy())
    # Matchmaking: the opponent's rating given the fighter's (a line plus its scatter).
    every = t[t["date"] < end]
    b, a = np.polyfit(every["pre"], every["opp_pre"], 1)
    resid = (every["opp_pre"] - (a + b * every["pre"])).to_numpy()
    gaps = every["gap_days"].dropna().to_numpy() / 365.25
    # By rating level: the opponents' rating minus the fighter's, per rating decile.
    edges = np.quantile(every["pre"], np.linspace(0, 1, MATCH_BINS + 1)[1:-1])
    level = np.digitize(every["pre"], edges)
    diff = (every["opp_pre"] - every["pre"]).to_numpy()
    by_level = [diff[level == i] for i in range(MATCH_BINS)]
    return {
        "win": win,
        "age_mode": age_mode,
        "match_mode": match_mode,
        "match": (a, b),
        "resid": resid,
        "edges": edges,
        "by_level": by_level,
        "gaps": gaps[(gaps > 0) & (gaps < 4)],
    }


def origins(t: pd.DataFrame) -> pd.DataFrame:
    """Each fight is a forecast origin: the state right after it, and the next three post-fight
    ratings (NaN where the fighter hasn't fought that many more times)."""
    o = t[["id", "name", "date", "post", "age", "ufc_fights", "trend_after"]].copy()
    o = o.rename(columns={"post": "rating", "trend_after": "trend"})
    o["n"] = o["ufc_fights"] + 1
    g = t.groupby("id", sort=False)
    for h in range(1, HORIZON + 1):
        o[f"y{h}"] = g["post"].shift(-h)
        o[f"date{h}"] = g["date"].shift(-h)
    return o


def simulate(
    o: pd.DataFrame, comp: dict[str, Any], rng: np.random.Generator, elo_only: bool
) -> np.ndarray:
    """Samples of the rating after each of the next HORIZON fights: (origins, sims, HORIZON)."""
    m, s = len(o), N_SIMS
    r = np.repeat(o["rating"].to_numpy()[:, None], s, axis=1)
    age = np.repeat(o["age"].to_numpy()[:, None], s, axis=1)
    n = np.repeat(o["n"].to_numpy()[:, None].astype(float), s, axis=1)
    last3 = np.zeros(
        (m, s, 3)
    )  # the last three changes; the origin's trend sits in the newest slot
    last3[:, :, 2] = o["trend"].to_numpy()[:, None]
    a, b = comp["match"]
    out = np.empty((m, s, HORIZON))
    for h in range(HORIZON):
        age = age + rng.choice(comp["gaps"], size=(m, s))
        if comp["match_mode"] == "bins":
            level = np.digitize(r, comp["edges"])
            opp = np.empty_like(r)
            for i, diffs in enumerate(comp["by_level"]):
                at = level == i
                opp[at] = r[at] + rng.choice(diffs, size=int(at.sum()))
        else:
            opp = a + b * r + rng.choice(comp["resid"], size=(m, s))
        e = 1 / (1 + 10 ** ((opp - r) / 400))
        if elo_only:
            p = e
        else:
            x = win_features(
                ((r - opp) / 400).ravel(),
                age.ravel(),
                n.ravel(),
                last3.sum(axis=2).ravel(),
                comp["age_mode"],
            )
            p = comp["win"].predict_proba(x)[:, 1].reshape(m, s)
        won = (rng.random((m, s)) < p).astype(float)
        change = K * (won - e)
        r = r + change
        n = n + 1
        last3 = np.concatenate([last3[:, :, 1:], change[:, :, None]], axis=2)
        out[:, :, h] = r
    return out


def forecast_now(
    feats: pd.DataFrame, as_of: pd.Timestamp, ids: list[str]
) -> dict[str, list[list[int]]]:
    """The site's forecast for each fighter in ``ids`` (pipeline ids), fit on every fight before
    ``as_of``: per next fight, the expected Elo change and the 10/25/75/90% quantiles of the
    change, relative to today's rating (the site draws it from its own last point).
    """
    t = elo_table(feats)
    comp = fit_components(t, end=as_of)
    last = t.groupby("id", sort=False).tail(1).set_index("id")
    last = last.loc[[i for i in ids if i in last.index]]
    o = pd.DataFrame(
        {
            "rating": last["post"].to_numpy(),
            # Aged to today: the time since their last fight has passed already.
            "age": (last["age"] + (as_of - last["date"]).dt.days / 365.25).to_numpy(),
            "n": (last["ufc_fights"] + 1).to_numpy(),
            "trend": last["trend_after"].to_numpy(),
        }
    )
    samples = (
        simulate(o, comp, np.random.default_rng(SEED), elo_only=False)
        - o["rating"].to_numpy()[:, None, None]
    )
    mean = samples.mean(axis=1)
    q = np.quantile(samples, [0.1, 0.25, 0.75, 0.9], axis=1)
    return {
        str(i): [
            [round(float(mean[k, h])), *[round(float(q[j, k, h])) for j in range(4)]]
            for h in range(HORIZON)
        ]
        for k, i in enumerate(last.index)
    }


def flat_samples(
    o: pd.DataFrame,
    t_origins: pd.DataFrame,
    rng: np.random.Generator,
    shift: np.ndarray | None = None,
    end: pd.Timestamp = TRAIN_END,
) -> np.ndarray:
    """Today's rating plus past h-fight changes (from origins before ``end``), optionally
    shifted."""
    m = len(o)
    out = np.empty((m, N_SIMS, HORIZON))
    for h in range(1, HORIZON + 1):
        change = t_origins[f"y{h}"] - t_origins["rating"]
        past = change[t_origins[f"date{h}"] < end].dropna().to_numpy()
        base = o["rating"].to_numpy()[:, None] + rng.choice(past, size=(m, N_SIMS))
        out[:, :, h - 1] = base + (0 if shift is None else shift[:, None] * h)
    return out


def crps(samples: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Sample CRPS per row: E|X - y| - E|X - X'| / 2 (lower is better)."""
    x = np.sort(samples, axis=1)
    m = x.shape[1]
    term1 = np.abs(x - y[:, None]).mean(axis=1)
    weights = (2 * np.arange(1, m + 1) - m - 1) / (m * m)
    term2 = (x * weights).sum(axis=1)  # = E|X - X'| / 2
    out: np.ndarray = term1 - term2
    return out


def score(samples: np.ndarray, y: np.ndarray) -> dict[str, np.ndarray]:
    q = np.quantile(samples, [0.1, 0.25, 0.5, 0.75, 0.9], axis=1)
    return {
        "abs_err": np.abs(q[2] - y),
        "crps": crps(samples, y),
        "in50": ((y >= q[1]) & (y <= q[3])).astype(float),
        "in80": ((y >= q[0]) & (y <= q[4])).astype(float),
    }


RATING_BANDS = [0, 1500, 1600, 1700, 1800, 1900, 3000]
AGE_BANDS = [0, 27, 30, 33, 36, 60]


def drift_table(o: pd.DataFrame, samples: np.ndarray) -> pd.DataFrame:
    """Next fight: the forecast's average change against the actual average, per rating band
    and per age band."""
    have = o["y1"].notna().to_numpy()
    d = pd.DataFrame(
        {
            "forecast": samples[have, :, 0].mean(axis=1) - o.loc[have, "rating"].to_numpy(),
            "actual": (o.loc[have, "y1"] - o.loc[have, "rating"]).to_numpy(),
            "rating": pd.cut(o.loc[have, "rating"], RATING_BANDS).astype(str).to_numpy(),
            "age": pd.cut(o.loc[have, "age"], AGE_BANDS).astype(str).to_numpy(),
        }
    )
    rows = []
    for by in ["rating", "age"]:
        g = d.groupby(by, observed=True).agg(
            n=("actual", "size"), forecast=("forecast", "mean"), actual=("actual", "mean")
        )
        rows.append(g.reset_index().rename(columns={by: "band"}).assign(by=by))
    return pd.concat(rows, ignore_index=True)


def drift_error(table: pd.DataFrame) -> float:
    """How far the average forecast is from the average outcome, across the bands (weighted by
    band size, Elo points; lower is better)."""
    gap = (table["forecast"] - table["actual"]).abs()
    return float((gap * table["n"]).sum() / table["n"].sum())


def bootstrap_gain(
    a: np.ndarray, b: np.ndarray, rng: np.random.Generator, reps: int = 2000
) -> tuple[float, float, float]:
    """Mean of a - b (base minus model: positive = the model is better), with a paired 95% CI."""
    d = a - b
    idx = rng.integers(0, len(d), size=(reps, len(d)))
    boots = d[idx].mean(axis=1)
    return float(d.mean()), float(np.quantile(boots, 0.025)), float(np.quantile(boots, 0.975))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--wandb", default="auto", choices=["auto", "online", "offline", "disabled"]
    )
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    tracker = Tracker(
        "elo-forecast",
        args.wandb,
        config={
            "K": K,
            "horizon": HORIZON,
            "train_end": str(TRAIN_END.date()),
            "n_sims": N_SIMS,
            "win_features": WIN_FEATURES,
            "seed": SEED,
        },
    )

    t = elo_table(build().feats)
    comp = fit_components(t)
    o = origins(t)

    # The win model against Elo's own chance, on test fights: does it know something Elo doesn't?
    test_fights = t[(t["date"] >= TRAIN_END) & t["won"].isin([0.0, 1.0])]
    xt = win_features(
        ((test_fights["pre"] - test_fights["opp_pre"]) / 400).to_numpy(),
        test_fights["age"].to_numpy(),
        test_fights["ufc_fights"].to_numpy(),
        test_fights["trend"].to_numpy(),
    )
    p_model = comp["win"].predict_proba(xt)[:, 1]
    p_elo = np.array(
        [expected(a, b) for a, b in zip(test_fights["pre"], test_fights["opp_pre"], strict=True)]
    )
    yw = test_fights["won"].to_numpy()

    def log_loss(p: np.ndarray) -> float:
        p = np.clip(p, 1e-6, 1 - 1e-6)
        return float(-(yw * np.log(p) + (1 - yw) * np.log(1 - p)).mean())

    win_summary = {
        "win/test_log_loss_model": log_loss(p_model),
        "win/test_log_loss_elo": log_loss(p_elo),
        "win/n_test_fights": len(yw),
    }
    win_summary.update(
        {f"win/coef_{f}": float(c) for f, c in zip(WIN_FEATURES, comp["win"].coef_[0], strict=True)}
    )
    tracker.log(win_summary)
    print({k: round(v, 4) for k, v in win_summary.items()}, flush=True)

    # 1) Choose a variant on validation: fit on fights before 2018, forecast from 2018-20 (only
    # outcomes before 2021 count, so the test years stay unseen).
    val = o[(o["date"] >= VAL_START) & (o["date"] < TRAIN_END)].reset_index(drop=True)
    for h in range(1, HORIZON + 1):
        val.loc[val[f"date{h}"] >= TRAIN_END, f"y{h}"] = np.nan
    val_rows = []
    for name in VARIANTS:
        comp_v = fit_components(t, end=VAL_START, variant=name)
        samples = simulate(val, comp_v, rng, elo_only=False)
        crps_h = []
        for h in range(1, HORIZON + 1):
            have = val[f"y{h}"].notna().to_numpy()
            crps_h.append(
                float(crps(samples[have, :, h - 1], val.loc[have, f"y{h}"].to_numpy()).mean())
            )
        row = {
            "variant": name,
            "crps": float(np.mean(crps_h)),
            "drift": drift_error(drift_table(val, samples)),
        }
        val_rows.append(row)
        tracker.log({f"val/{name}/crps": row["crps"], f"val/{name}/drift": row["drift"]})
        print("validation", row, flush=True)
    val_df = pd.DataFrame(val_rows)
    chosen = str(val_df.sort_values(["crps", "drift"]).iloc[0]["variant"])
    print("chosen on validation:", chosen, flush=True)

    # 2) Every model on the test years: fit on fights before 2021, forecast from 2021 on.
    test = o[o["date"] >= TRAIN_END].reset_index(drop=True)
    models = {
        "flat": flat_samples(test, o, rng),
        "trend": flat_samples(test, o, rng, shift=test["trend"].to_numpy() / 3),
        "elo_only": simulate(test, comp, rng, elo_only=True),
        **{
            name: simulate(test, fit_components(t, variant=name), rng, elo_only=False)
            for name in VARIANTS
        },
    }
    drifts = {name: drift_table(test, samples) for name, samples in models.items()}
    for name, d in drifts.items():
        tracker.log({f"{name}/drift": drift_error(d)})
    rows = []
    scores: dict[tuple[str, int], dict[str, np.ndarray]] = {}
    for h in range(1, HORIZON + 1):
        have = test[f"y{h}"].notna().to_numpy()
        y = test.loc[have, f"y{h}"].to_numpy()
        for name, samples in models.items():
            sc = score(samples[have, :, h - 1], y)
            scores[(name, h)] = sc
            row = {"model": name, "h": h, "n": int(have.sum())}
            row.update({k: float(v.mean()) for k, v in sc.items()})
            row["drift"] = drift_error(drifts[name])
            rows.append(row)
            tracker.log({f"{name}/h{h}/{k}": float(v.mean()) for k, v in sc.items()})
            print(row, flush=True)
    table = pd.DataFrame(rows)
    drift_df = pd.concat([d.assign(model=name) for name, d in drifts.items()], ignore_index=True)
    print(
        drift_df[drift_df["model"].isin(["flat", "full", chosen])].round(1).to_string(), flush=True
    )

    gains = []
    for h in range(1, HORIZON + 1):
        for name in ["trend", "elo_only", *VARIANTS]:
            for metric in ["abs_err", "crps"]:
                mean, lo, hi = bootstrap_gain(
                    scores[("flat", h)][metric], scores[(name, h)][metric], rng
                )
                gains.append(
                    {
                        "model": name,
                        "h": h,
                        "metric": metric,
                        "gain": mean,
                        "ci_low": lo,
                        "ci_high": hi,
                    }
                )
                tracker.log({f"gain_vs_flat/{name}/h{h}/{metric}": mean})
    gains_df = pd.DataFrame(gains)
    print(gains_df.round(2).to_string(), flush=True)

    images = plots(table, test, models, scores)
    best = table[table["h"] == HORIZON].set_index("model")
    tracker.finish(
        summary={
            **win_summary,
            "chosen_variant": chosen,
            **{f"h{HORIZON}/{m}/crps": float(best.loc[m, "crps"]) for m in best.index},
        },
        tables={
            "forecast_scores": table,
            "gain_vs_flat": gains_df,
            "validation": val_df,
            "drift": drift_df,
        },
        images=images,
    )


def plots(
    table: pd.DataFrame,
    test: pd.DataFrame,
    models: dict[str, np.ndarray],
    scores: dict[tuple[str, int], dict[str, np.ndarray]],
) -> dict[str, Path]:
    colors = {"flat": "#868e96", "trend": "#fab005", "elo_only": "#74c0fc", "full": "#e03131"}
    labels = {
        "flat": "Flat",
        "trend": "Trend",
        "elo_only": "Elo-only simulation",
        "full": "Full simulation",
    }
    images: dict[str, Path] = {}

    # 1) Error of the median and CRPS by horizon.
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.6))
    for ax, metric, title in [
        (axes[0], "abs_err", "Error of the median (Elo points)"),
        (axes[1], "crps", "CRPS (Elo points, lower is better)"),
    ]:
        for i, (name, color) in enumerate(colors.items()):
            sub = table[table["model"] == name]
            ax.bar(
                sub["h"] + (i - 1.5) * 0.2, sub[metric], width=0.2, color=color, label=labels[name]
            )
        ax.set_xticks([1, 2, 3], ["next fight", "2 fights", "3 fights"])
        ax.set_title(title, fontsize=10)
        ax.spines[["top", "right"]].set_visible(False)
    axes[0].legend(frameon=False, fontsize=8)
    fig.tight_layout()
    images["scores"] = OUT / "elo_forecast_scores.png"
    fig.savefig(images["scores"], dpi=150)
    plt.close(fig)

    # 2) Calibration of the bands: how often outcomes land inside the 50% and 80% bands.
    fig, ax = plt.subplots(figsize=(5, 3.6))
    for name, color in colors.items():
        cov = [
            (scores[(name, h)]["in50"].mean(), scores[(name, h)]["in80"].mean())
            for h in range(1, HORIZON + 1)
        ]
        ax.plot([1, 2, 3], [c[1] for c in cov], "o-", color=color, label=f"{labels[name]} (80%)")
        ax.plot([1, 2, 3], [c[0] for c in cov], "s--", color=color, alpha=0.6)
    ax.axhline(0.8, color="k", lw=0.8)
    ax.axhline(0.5, color="k", lw=0.8, ls="--")
    ax.set_xticks([1, 2, 3], ["next fight", "2 fights", "3 fights"])
    ax.set_ylabel("share of outcomes inside the band")
    ax.set_title("Bands: 80% (solid) and 50% (dashed); black = target", fontsize=10)
    ax.spines[["top", "right"]].set_visible(False)
    ax.legend(frameon=False, fontsize=7)
    fig.tight_layout()
    images["coverage"] = OUT / "elo_forecast_coverage.png"
    fig.savefig(images["coverage"], dpi=150)
    plt.close(fig)

    # 3) Example fans: each fighter from their first test-period fight, with what happened.
    fig, axes = plt.subplots(2, 3, figsize=(12, 6))
    for ax, who in zip(axes.ravel(), EXAMPLES, strict=False):
        rows = test.index[(test["name"] == who) & test["y3"].notna()]
        if len(rows) == 0:
            ax.set_visible(False)
            continue
        i = rows[0]
        s = models["full"][i]
        q = np.quantile(s, [0.1, 0.25, 0.5, 0.75, 0.9], axis=0)
        xs = [0, 1, 2, 3]
        r0 = test.loc[i, "rating"]
        ax.fill_between(xs, [r0, *q[0]], [r0, *q[4]], color="#e03131", alpha=0.12, lw=0)
        ax.fill_between(xs, [r0, *q[1]], [r0, *q[3]], color="#e03131", alpha=0.25, lw=0)
        ax.plot(
            xs, [r0, *s.mean(axis=0)], "--", color="#e03131", label="forecast (expected, 50%, 80%)"
        )
        ax.plot(
            xs,
            [r0, *[test.loc[i, f"y{h}"] for h in range(1, 4)]],
            "o-",
            color="k",
            label="what happened",
        )
        ax.set_title(f"{who}, from {test.loc[i, 'date'].date()}", fontsize=9)
        ax.set_xticks(xs, ["now", "+1", "+2", "+3"])
        ax.spines[["top", "right"]].set_visible(False)
    axes[0, 0].legend(frameon=False, fontsize=7)
    fig.tight_layout()
    images["examples"] = OUT / "elo_forecast_examples.png"
    fig.savefig(images["examples"], dpi=150)
    plt.close(fig)
    return images


if __name__ == "__main__":
    main()
