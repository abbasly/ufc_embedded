import numpy as np
import pandas as pd
import pytest

from ufc_embedded import elo_forecast as ef
from ufc_embedded.gp_forecast import (
    DirectGP,
    fit_gp_win,
    fit_trajectory,
    ou_cov,
    trajectory_samples,
)

# A GP switching an input off (its length scale at the upper bound) is expected here, not a fault.
pytestmark = pytest.mark.filterwarnings("ignore::sklearn.exceptions.ConvergenceWarning")


def ou_paths(
    mu: float, var: float, ell: float, count: int, length: int, seed: int = 0
) -> list[np.ndarray]:
    """Sequences from an OU process over fight number, the trajectory GP's own model."""
    rng = np.random.default_rng(seed)
    idx = np.arange(length, dtype=float)
    chol = np.linalg.cholesky(ou_cov(idx, idx, var, ell) + 1e-6 * np.eye(length))
    return [mu + chol @ rng.standard_normal(length) for _ in range(count)]


def test_ou_cov_is_a_covariance() -> None:
    idx = np.arange(6, dtype=float)
    k = ou_cov(idx, idx, var=4.0, ell=3.0)
    assert np.allclose(k, k.T)
    assert np.allclose(np.diag(k), 4.0)
    assert np.linalg.eigvalsh(k).min() > 0
    assert k[0, 1] > k[0, 5]  # nearer fights are more alike


def test_trajectory_fit_recovers_the_mean() -> None:
    p = fit_trajectory(ou_paths(mu=1600.0, var=60.0**2, ell=6.0, count=80, length=12))
    assert abs(p["mu"] - 1600) < 25
    assert 2 < p["ell"] < 20


def test_trajectory_forecast_persists_and_widens() -> None:
    p = {"mu": 1500.0, "var": 100.0**2, "ell": 50.0, "noise": 1.0}
    seq = {"a": np.array([1500.0, 1540.0, 1580.0, 1620.0])}
    o = pd.DataFrame({"id": ["a"], "k": [3]})  # after the third fight: rating 1620
    s = trajectory_samples(seq, o, p, np.random.default_rng(0))
    assert s.shape == (1, ef.N_SIMS, ef.HORIZON)
    mean, sd = s[0].mean(axis=0), s[0].std(axis=0)
    assert abs(mean[0] - 1620) < 15  # a long length scale: little pull toward the mean
    assert sd[0] < sd[1] < sd[2]  # less certain further ahead


def synthetic_fights(n: int = 400, seed: int = 0) -> pd.DataFrame:
    """Fights where the higher-rated fighter wins more often, and younger fighters a bit too."""
    rng = np.random.default_rng(seed)
    pre = rng.normal(1550, 80, n)
    opp = rng.normal(1550, 80, n)
    age = rng.uniform(22, 40, n)
    logit = (pre - opp) / 400 * np.log(10) - 0.05 * (age - 30)
    won = (rng.random(n) < 1 / (1 + np.exp(-logit))).astype(float)
    return pd.DataFrame(
        {
            "date": pd.Timestamp("2015-01-01") + pd.to_timedelta(rng.integers(0, 1500, n), "D"),
            "won": won,
            "pre": pre,
            "opp_pre": opp,
            "age": age,
            "ufc_fights": rng.integers(0, 20, n),
            "trend": rng.normal(0, 40, n),
        }
    )


def test_gp_win_grid_matches_the_classifier() -> None:
    t = synthetic_fights()
    win = fit_gp_win(t, pd.Timestamp("2021-01-01"), np.random.default_rng(0), n_fit=200)
    rng = np.random.default_rng(1)
    d, age = rng.uniform(-0.5, 0.5, 50), rng.uniform(22, 40, 50)
    n, trend = rng.integers(0, 20, 50).astype(float), rng.normal(0, 40, 50)
    grid = win.predict_proba(ef.win_features(d, age, n, trend))
    assert np.allclose(grid.sum(axis=1), 1)
    exact = win.exact(np.column_stack([d, age, np.log1p(n), trend / 100]))
    assert np.abs(grid[:, 1] - exact).max() < 0.03  # the interpolation costs little
    # A bigger rating edge, a better chance.
    up = ef.win_features(np.array([-0.4, 0.0, 0.4]), np.full(3, 30.0), np.full(3, 5.0), np.zeros(3))
    p = win.predict_proba(up)[:, 1]
    assert p[0] < p[1] < p[2]


def test_heteroscedastic_gp_follows_the_noise() -> None:
    rng = np.random.default_rng(0)
    x = rng.uniform(-1, 1, (300, 4))
    noise_sd = np.where(x[:, 0] > 0, 30.0, 5.0)  # noisy on one side only
    y = 20 * x[:, 1] + noise_sd * rng.standard_normal(300)
    gp = DirectGP(hetero=True, n_fit=300).fit(x, y, rng)
    quiet = np.array([[-0.6, 0, 0, 0]])
    loud = np.array([[0.6, 0, 0, 0]])
    assert gp.predict(loud)[1][0] > 2 * gp.predict(quiet)[1][0]
    mean_hi = gp.predict(np.array([[0, 0.8, 0, 0]]))[0][0]
    mean_lo = gp.predict(np.array([[0, -0.8, 0, 0]]))[0][0]
    assert mean_hi - mean_lo > 15  # and still learns the mean
