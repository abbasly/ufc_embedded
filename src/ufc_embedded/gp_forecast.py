"""Gaussian processes for the three-fight Elo forecast
(``uv run python -m ufc_embedded.gp_forecast``).

The study in ``elo_forecast`` simulates the next fights with a logistic win model. Here
Gaussian processes enter in the three places they could, each scored exactly like that study
(same origins, fit on fights before 2021, every forecast from 2021 on, 600 samples, error of the
median, CRPS, band coverage, paired bootstrap):

- **Trajectory GP**: each fighter's own rating history as a GP over fight number, with an
  Ornstein-Uhlenbeck kernel and a shared prior mean, so forecasts revert toward it. The kernel
  is learned once from all fighters' histories (summed marginal likelihood), then every origin is
  a small exact GP on that fighter's ratings so far.
- **GP win model**: a GP classifier (ARD RBF kernel, Laplace approximation, the latent
  uncertainty integrated out) replaces the logistic win model inside the same simulation, so the
  effect of age, experience and form can take any shape. Scored on its own too: log loss on the
  test fights, against the logistic model and Elo.
- **Direct GP**: GP regression of the rating change after h fights on the fighter's state now
  (rating, age, experience, form), homoscedastic or heteroscedastic (a second GP for the log
  noise), chosen on 2018-20 validation. Two forecasts from it: the GP's own Gaussian, and **GP
  drift**, its mean plus the training residuals, which keeps the win-or-lose shape of a rating
  change (a fight moves Elo by about +-38, almost never by 0) that a Gaussian can't.

Exact GPs cost O(n^3), so the classifier and the regressions fit their kernels on a random
subsample of ``N_FIT``. ``--seed`` changes that subsample and every simulation draw (the
robustness check). Results are logged live to W&B; plots, tables (CSV) and a summary (JSON) go
to ``docs/experiments/``.
"""

import argparse
import json
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from scipy.interpolate import RegularGridInterpolator  # noqa: E402
from scipy.linalg import cho_factor, cho_solve  # noqa: E402
from scipy.optimize import minimize  # noqa: E402
from sklearn.gaussian_process import (  # noqa: E402
    GaussianProcessClassifier,
    GaussianProcessRegressor,
)
from sklearn.gaussian_process.kernels import RBF, ConstantKernel, WhiteKernel  # noqa: E402

from ufc_embedded import elo_forecast as ef  # noqa: E402
from ufc_embedded.tracking import Tracker  # noqa: E402
from ufc_embedded.train import build  # noqa: E402

N_FIT = 3000  # GP training subsample for the classifier and the regressions
H = ef.HORIZON
S = ef.N_SIMS
NAMES = {
    "flat": "Flat",
    "simulation": "Simulation (logistic win model)",
    "gp_sim": "Simulation (GP win model)",
    "gp_drift": "GP drift + empirical spread",
    "gp_direct": "Direct GP (Gaussian)",
    "gp_trajectory": "Trajectory GP",
}
COLORS = {
    "flat": "#868e96",
    "simulation": "#e03131",
    "gp_sim": "#7048e8",
    "gp_drift": "#0ca678",
    "gp_direct": "#1c7ed6",
    "gp_trajectory": "#fab005",
}


# --- 1) Trajectory GP ----------------------------------------------------------------------------


def sequences(t: pd.DataFrame) -> dict[str, np.ndarray]:
    """Each fighter's ratings by fight number: the starting rating, then after each fight."""
    return {
        str(fid): np.concatenate([[g["pre"].iloc[0]], g["post"].to_numpy()])
        for fid, g in t.groupby("id", sort=False)
    }


def ou_cov(i: np.ndarray, j: np.ndarray, var: float, ell: float) -> np.ndarray:
    """Ornstein-Uhlenbeck covariance between fight numbers ``i`` and ``j``."""
    out: np.ndarray = var * np.exp(-np.abs(i[:, None] - j[None, :]) / ell)
    return out


def fit_trajectory(hist: list[np.ndarray]) -> dict[str, float]:
    """Prior mean, OU variance and length scale (in fights) and noise, by maximising the
    marginal likelihood summed over fighters."""
    hs = [h for h in hist if len(h) >= 3]

    def nll(theta: np.ndarray) -> float:
        mu = theta[0]
        var, ell, noise = np.exp(theta[1:])
        total = 0.0
        for y in hs:
            idx = np.arange(len(y), dtype=float)
            c = cho_factor(ou_cov(idx, idx, var, ell) + noise * np.eye(len(y)))
            r = y - mu
            total += 0.5 * r @ cho_solve(c, r) + np.log(np.diag(c[0])).sum()
        return float(total)

    x0 = np.array([1500.0, np.log(100.0**2), np.log(10.0), np.log(10.0**2)])
    res = minimize(nll, x0, method="Nelder-Mead", options={"maxiter": 400, "xatol": 1e-3})
    best: np.ndarray = np.asarray(res.x, dtype=float)
    var, ell, noise = np.exp(best[1:])
    return {"mu": float(best[0]), "var": float(var), "ell": float(ell), "noise": float(noise)}


def trajectory_samples(
    seq: dict[str, np.ndarray], o: pd.DataFrame, p: dict[str, float], rng: np.random.Generator
) -> np.ndarray:
    """For each origin, the GP on that fighter's ratings up to it, extended H fights. ``o["k"]``
    is the origin's fight number in its fighter's history."""
    out = np.empty((len(o), S, H))
    z = rng.standard_normal((len(o), S, H))
    for row, (fid, k) in enumerate(zip(o["id"], o["k"], strict=True)):
        y = seq[str(fid)][: k + 1]
        idx = np.arange(len(y), dtype=float)
        new = np.arange(len(y), len(y) + H, dtype=float)
        c = cho_factor(ou_cov(idx, idx, p["var"], p["ell"]) + p["noise"] * np.eye(len(y)))
        ks = ou_cov(new, idx, p["var"], p["ell"])
        mean = p["mu"] + ks @ cho_solve(c, y - p["mu"])
        cov = ou_cov(new, new, p["var"], p["ell"]) - ks @ cho_solve(c, ks.T)
        chol = np.linalg.cholesky(cov + (p["noise"] + 1e-6) * np.eye(H))
        out[row] = mean[None, :] + z[row] @ chol.T
    return out


# --- 2) GP win model in the simulation -----------------------------------------------------------


def win_inputs(d: np.ndarray, age: np.ndarray, n: np.ndarray, trend: np.ndarray) -> np.ndarray:
    """The classifier's four inputs: rating gap / 400, age, log experience, form / 100."""
    return np.column_stack([d, age, np.log1p(n), trend / 100])


class GridWin:
    """The GP classifier's win probability, precomputed on a grid over its four inputs and
    interpolated, so the simulation (millions of draws) stays fast. ``predict_proba`` takes the
    logistic model's inputs (``ef.win_features``, age as a curve), like the model it replaces."""

    AXES = (
        np.linspace(-1.5, 1.5, 31),  # rating gap / 400
        np.linspace(18, 48, 16),  # age
        np.linspace(0, np.log1p(45), 10),  # log(1 + UFC fights)
        np.linspace(-2.4, 2.4, 13),  # form / 100
    )

    def __init__(self, gpc: Any, mean: np.ndarray, scale: np.ndarray) -> None:
        self.gpc, self.mean, self.scale = gpc, mean, scale
        grid = np.stack(np.meshgrid(*self.AXES, indexing="ij"), axis=-1).reshape(-1, 4)
        probs = np.concatenate([self.exact(grid[i : i + 4000]) for i in range(0, len(grid), 4000)])
        self.interp = RegularGridInterpolator(self.AXES, probs.reshape([len(a) for a in self.AXES]))
        self.lo = np.array([a[0] for a in self.AXES])
        self.hi = np.array([a[-1] for a in self.AXES])

    def exact(self, x4: np.ndarray) -> np.ndarray:
        """The classifier itself, on ``win_inputs``."""
        out: np.ndarray = self.gpc.predict_proba((x4 - self.mean) / self.scale)[:, 1]
        return out

    def predict_proba(self, x: np.ndarray) -> np.ndarray:
        x4 = np.column_stack([x[:, 0], x[:, 1] + 30, x[:, 3], x[:, 4]])
        p = self.interp(np.clip(x4, self.lo, self.hi))
        return np.column_stack([1 - p, p])


def fit_gp_win(
    t: pd.DataFrame, end: pd.Timestamp, rng: np.random.Generator, n_fit: int = N_FIT
) -> GridWin:
    """The GP classifier on decisive fights before ``end`` (a random subsample of ``n_fit``)."""
    train = t[(t["date"] < end) & t["won"].isin([0.0, 1.0])]
    x = win_inputs(
        ((train["pre"] - train["opp_pre"]) / 400).to_numpy(),
        train["age"].to_numpy(),
        train["ufc_fights"].to_numpy(),
        train["trend"].to_numpy(),
    )
    y = train["won"].to_numpy()
    pick = rng.choice(len(x), size=min(n_fit, len(x)), replace=False)
    mean, scale = x.mean(axis=0), x.std(axis=0)
    kernel = ConstantKernel(1.0) * RBF(length_scale=np.ones(4), length_scale_bounds=(1e-2, 1e3))
    gpc = GaussianProcessClassifier(kernel, random_state=0).fit((x[pick] - mean) / scale, y[pick])
    return GridWin(gpc, mean, scale)


# --- 3) Direct GP regression ---------------------------------------------------------------------


def direct_inputs(o: pd.DataFrame) -> np.ndarray:
    """The regression's inputs: rating, age, log experience, form."""
    return np.column_stack([o["rating"], o["age"], np.log1p(o["n"]), o["trend"]])


class DirectGP:
    """GP regression of the change after h fights. ``hetero``: a second GP models the log of the
    squared residuals, so the spread depends on the fighter's state too (E[log chi2_1] = -1.27
    is corrected for)."""

    def __init__(self, hetero: bool, n_fit: int = N_FIT) -> None:
        self.hetero, self.n_fit = hetero, n_fit

    def fit(self, x: np.ndarray, y: np.ndarray, rng: np.random.Generator) -> "DirectGP":
        pick = rng.choice(len(x), size=min(self.n_fit, len(x)), replace=False)
        self.mean, self.scale = x.mean(axis=0), x.std(axis=0)
        xs, ys = (x[pick] - self.mean) / self.scale, y[pick]

        def kernel() -> Any:
            return ConstantKernel(1.0) * RBF(np.ones(4), (1e-2, 1e3)) + WhiteKernel(1.0)

        self.gp = GaussianProcessRegressor(kernel(), normalize_y=True, random_state=0).fit(xs, ys)
        if self.hetero:
            z = np.log((ys - self.gp.predict(xs)) ** 2 + 1e-3) + 1.27
            self.noise_gp = GaussianProcessRegressor(
                kernel(), normalize_y=True, random_state=0
            ).fit(xs, z)
            # The mean GP's own (constant) noise, swapped for the modelled one in ``predict``.
            self.white = float(self.gp.kernel_.k2.noise_level) * float(np.var(ys))
        return self

    def predict(self, x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Mean and standard deviation of the change, noise included."""
        xs = (x - self.mean) / self.scale
        mu, sd = self.gp.predict(xs, return_std=True)
        if not self.hetero:
            return mu, sd
        noise = np.exp(self.noise_gp.predict(xs))
        latent = np.maximum(sd**2 - self.white, 0.0)
        return mu, np.sqrt(latent + noise)


def direct_samples(
    o_train: pd.DataFrame,
    o: pd.DataFrame,
    end: pd.Timestamp,
    hetero: bool,
    rng: np.random.Generator,
    n_fit: int = N_FIT,
) -> tuple[np.ndarray, np.ndarray]:
    """One GP per horizon, trained on origins whose h-th next fight was before ``end``. Returns
    the Gaussian forecast and the GP-drift forecast (the mean plus training residuals)."""
    gaussian = np.empty((len(o), S, H))
    drift = np.empty((len(o), S, H))
    rating = o["rating"].to_numpy()
    for h in range(1, H + 1):
        have = o_train[f"y{h}"].notna() & (o_train[f"date{h}"] < end) & (o_train["date"] < end)
        tr = o_train[have]
        x_tr, y_tr = direct_inputs(tr), (tr[f"y{h}"] - tr["rating"]).to_numpy()
        gp = DirectGP(hetero, n_fit).fit(x_tr, y_tr, rng)
        mu, sd = gp.predict(direct_inputs(o))
        noise = rng.standard_normal((len(o), S))
        gaussian[:, :, h - 1] = (rating + mu)[:, None] + sd[:, None] * noise
        resid = y_tr - gp.predict(x_tr)[0]
        drift[:, :, h - 1] = (rating + mu)[:, None] + rng.choice(resid, size=(len(o), S))
    return gaussian, drift


# --- Scoring and plots ---------------------------------------------------------------------------


def log_loss(y: np.ndarray, p: np.ndarray) -> float:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(-(y * np.log(p) + (1 - y) * np.log(1 - p)).mean())


def score_all(
    o: pd.DataFrame, models: dict[str, np.ndarray]
) -> tuple[pd.DataFrame, dict[tuple[str, int], dict[str, np.ndarray]]]:
    """Every model at every horizon: per-origin scores and their means."""
    rows, scores = [], {}
    for h in range(1, H + 1):
        have = o[f"y{h}"].notna().to_numpy()
        y = o.loc[have, f"y{h}"].to_numpy()
        for name, samples in models.items():
            sc = ef.score(samples[have, :, h - 1], y)
            scores[(name, h)] = sc
            rows.append(
                {"model": name, "h": h, "n": int(have.sum())}
                | {k: float(v.mean()) for k, v in sc.items()}
            )
    return pd.DataFrame(rows), scores


def win_curves(gp_win: GridWin, logistic: Any) -> pd.DataFrame:
    """Win chance at an even Elo, by age, for a few experience levels: what each model learned."""
    rows = []
    ages = np.linspace(20, 42, 45)
    for n in [1, 5, 15]:
        x = ef.win_features(np.zeros_like(ages), ages, np.full_like(ages, n), np.zeros_like(ages))
        for model, p in [
            ("gp", gp_win.predict_proba(x)[:, 1]),
            ("logistic", logistic.predict_proba(x)[:, 1]),
        ]:
            rows += [
                {"model": model, "ufc_fights": n, "age": a, "p": q}
                for a, q in zip(ages, p, strict=True)
            ]
    return pd.DataFrame(rows)


def plots(table: pd.DataFrame, gains: pd.DataFrame, curves: pd.DataFrame) -> dict[str, Any]:
    images = {}
    # (a) CRPS gain over the flat forecast, with its paired 95% interval; (b) band coverage.
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.6))
    shown = [m for m in NAMES if m != "flat"]
    for i, m in enumerate(shown):
        g = gains[(gains["model"] == m) & (gains["vs"] == "flat") & (gains["metric"] == "crps")]
        x = g["h"] + (i - (len(shown) - 1) / 2) * 0.14
        err = [g["gain"] - g["ci_low"], g["ci_high"] - g["gain"]]
        axes[0].bar(x, g["gain"], width=0.14, color=COLORS[m], label=NAMES[m])
        axes[0].errorbar(x, g["gain"], yerr=err, fmt="none", ecolor="k", lw=0.8, capsize=2)
    for m in NAMES:
        sub = table[table["model"] == m]
        axes[1].plot(sub["h"], 100 * sub["in80"], "o-", color=COLORS[m], label=NAMES[m])
    axes[0].axhline(0, color="k", lw=0.8)
    axes[0].set(
        xticks=[1, 2, 3],
        xlabel="fights ahead",
        ylabel="CRPS gain over flat (Elo points)",
        title="Higher is better; bars: 95% interval",
    )
    axes[1].axhline(80, color="k", lw=0.8, ls=":")
    axes[1].set(xticks=[1, 2, 3], xlabel="fights ahead", ylabel="outcomes in the 80% band (%)")
    axes[0].legend(frameon=False, fontsize=7, loc="lower left")
    for ax in axes:
        ax.spines[["top", "right"]].set_visible(False)
        ax.title.set_fontsize(9)
    fig.tight_layout()
    images["scores"] = ef.OUT / "gp_forecast_scores.png"
    fig.savefig(images["scores"], dpi=150)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(5, 3.6))
    for n, ls in [(1, ":"), (5, "--"), (15, "-")]:
        for model, color, label in [("gp", "#7048e8", "GP"), ("logistic", "#868e96", "logistic")]:
            c = curves[(curves["model"] == model) & (curves["ufc_fights"] == n)]
            ax.plot(c["age"], 100 * c["p"], ls, color=color, label=f"{label}, {n} UFC fights")
    ax.axhline(50, color="k", lw=0.6)
    ax.set(xlabel="age", ylabel="win chance at an even Elo (%)")
    ax.legend(frameon=False, fontsize=7, ncol=2)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    images["win_by_age"] = ef.OUT / "gp_forecast_win_by_age.png"
    fig.savefig(images["win_by_age"], dpi=150)
    plt.close(fig)
    return images


# --- The study -----------------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--wandb", default="auto", choices=["auto", "online", "offline", "disabled"]
    )
    parser.add_argument("--seed", type=int, default=ef.SEED, help="subsample and simulation draws")
    parser.add_argument("--quick", action="store_true", help="a small smoke run (debugging only)")
    args = parser.parse_args()
    n_fit = 300 if args.quick else N_FIT
    rng = np.random.default_rng(args.seed)
    # The default seed writes the plots and tables the README and paper use; others are checks.
    suffix = "" if args.seed == ef.SEED and not args.quick else f"_seed{args.seed}"
    if args.quick:
        suffix += "_quick"
    ef.OUT.mkdir(parents=True, exist_ok=True)
    tracker = Tracker(
        f"gp-forecast{suffix}",
        args.wandb,
        config={
            "n_fit": n_fit,
            "n_sims": S,
            "horizon": H,
            "train_end": str(ef.TRAIN_END.date()),
            "seed": args.seed,
        },
    )

    t = ef.elo_table(build().feats)
    o = ef.origins(t)
    o["k"] = o.groupby("id", sort=False).cumcount() + 1  # fight number (t: by fighter, then date)
    comp = ef.fit_components(t)
    seq = sequences(t)

    # Validation (fit before 2018, forecast 2018-20, outcomes before 2021 only): homoscedastic
    # or heteroscedastic direct GP.
    val = o[(o["date"] >= ef.VAL_START) & (o["date"] < ef.TRAIN_END)].reset_index(drop=True)
    if args.quick:
        val = val.sample(400, random_state=0).reset_index(drop=True)
    for h in range(1, H + 1):
        val.loc[val[f"date{h}"] >= ef.TRAIN_END, f"y{h}"] = np.nan
    val_crps = {}
    for hetero in [False, True]:
        samples, _ = direct_samples(o, val, ef.VAL_START, hetero, rng, n_fit)
        val_crps[hetero] = float(score_all(val, {"d": samples})[0]["crps"].mean())
        kind = "hetero" if hetero else "homo"
        tracker.log({f"val/direct_{kind}/crps": val_crps[hetero]})
        print(f"validation, direct GP ({kind}): CRPS {val_crps[hetero]:.3f}", flush=True)
    hetero = val_crps[True] < val_crps[False]
    print("chosen:", "heteroscedastic" if hetero else "homoscedastic", flush=True)

    # Fit everything on fights before 2021.
    before = t[t["date"] < ef.TRAIN_END].groupby("id").size()  # fights before 2021, per fighter
    traj = fit_trajectory([y[: before[f] + 1] for f, y in seq.items() if f in before.index])
    tracker.log({f"trajectory/{k}": v for k, v in traj.items()})
    print("trajectory GP:", {k: round(v, 2) for k, v in traj.items()}, flush=True)
    gp_win = fit_gp_win(t, ef.TRAIN_END, rng, n_fit)
    print("GP win model:", gp_win.gpc.kernel_, flush=True)

    # The win models on their own, on the test fights.
    test_fights = t[(t["date"] >= ef.TRAIN_END) & t["won"].isin([0.0, 1.0])]
    d = ((test_fights["pre"] - test_fights["opp_pre"]) / 400).to_numpy()
    age, n, trend = (test_fights[c].to_numpy() for c in ["age", "ufc_fights", "trend"])
    yw = test_fights["won"].to_numpy()
    xw = ef.win_features(d, age, n, trend)
    win = {
        "elo": log_loss(yw, 1 / (1 + 10 ** (-d))),
        "logistic": log_loss(yw, comp["win"].predict_proba(xw)[:, 1]),
        "gp": log_loss(yw, gp_win.exact(win_inputs(d, age, n, trend))),
        "gp_grid": log_loss(yw, gp_win.predict_proba(xw)[:, 1]),  # the interpolation's cost
        "n_fights": float(len(yw)),
    }
    tracker.log({f"win/test_{k}": v for k, v in win.items()})
    print("win model, test log loss:", {k: round(v, 4) for k, v in win.items()}, flush=True)

    # Every forecast on the test years.
    test = o[o["date"] >= ef.TRAIN_END].reset_index(drop=True)
    if args.quick:
        test = test.sample(400, random_state=0).reset_index(drop=True)
    direct, drift = direct_samples(o, test, ef.TRAIN_END, hetero, rng, n_fit)
    models = {
        "flat": ef.flat_samples(test, o, rng),
        "simulation": ef.simulate(test, comp, rng, elo_only=False),
        "gp_sim": ef.simulate(test, comp | {"win": gp_win}, rng, elo_only=False),
        "gp_drift": drift,
        "gp_direct": direct,
        "gp_trajectory": trajectory_samples(seq, test, traj, rng),
    }
    table, scores = score_all(test, models)
    for _, r in table.iterrows():
        tracker.log({f"{r['model']}/h{r['h']}/{k}": r[k] for k in ["abs_err", "crps", "in80"]})
    print(table.round(3).to_string(index=False), flush=True)

    gains = []
    for h in range(1, H + 1):
        for base in ["flat", "simulation"]:
            for name in models:
                if name == base:
                    continue
                for metric in ["abs_err", "crps"]:
                    mean, lo, hi = ef.bootstrap_gain(
                        scores[(base, h)][metric], scores[(name, h)][metric], rng
                    )
                    gains.append(
                        {"model": name, "vs": base, "h": h, "metric": metric}
                        | {"gain": mean, "ci_low": lo, "ci_high": hi}
                    )
    gains_df = pd.DataFrame(gains)
    print(gains_df[gains_df["metric"] == "crps"].round(2).to_string(index=False), flush=True)

    curves = win_curves(gp_win, comp["win"])
    summary = {"seed": args.seed, "direct_hetero": hetero, "val_crps": val_crps[hetero]}
    summary |= {"win_log_loss": win, "trajectory": traj, "gp_win_kernel": str(gp_win.gpc.kernel_)}
    table.to_csv(ef.OUT / f"gp_forecast_scores{suffix}.csv", index=False)
    gains_df.to_csv(ef.OUT / f"gp_forecast_gains{suffix}.csv", index=False)
    (ef.OUT / f"gp_forecast_summary{suffix}.json").write_text(json.dumps(summary, indent=1))
    images = {}
    if not suffix:
        curves.to_csv(ef.OUT / "gp_forecast_win_curves.csv", index=False)
        images = plots(table, gains_df, curves)
    tracker.finish(
        summary={"direct_hetero": hetero, **{f"win/{k}": v for k, v in win.items()}},
        tables={"scores": table, "gains": gains_df, "win_curves": curves},
        images=images,
    )


if __name__ == "__main__":
    main()
