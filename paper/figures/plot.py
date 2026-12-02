"""Draw the paper's figures as vector PDFs, at the exact column widths of the ICML style.

Run from the repository root:  uv run python paper/figures/plot.py
Needs cache/ from compute.py (and the site export web/public/data/style_map.json).
"""

import json
import pickle
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score, roc_curve

from ufc_embedded.evaluate import calibration_table, coverage_curve

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CACHE = HERE / "cache"
COL = 3.25  # ICML column width, inches
FULL = 6.75  # ICML text width

plt.rcParams.update(
    {
        "font.family": "serif",
        "font.serif": ["STIXGeneral", "Times New Roman", "DejaVu Serif"],
        "mathtext.fontset": "stix",
        "font.size": 7.5,
        "axes.titlesize": 7.5,
        "axes.labelsize": 7.5,
        "xtick.labelsize": 6.5,
        "ytick.labelsize": 6.5,
        "legend.fontsize": 6.5,
        "axes.linewidth": 0.5,
        "xtick.major.width": 0.5,
        "ytick.major.width": 0.5,
        "xtick.major.size": 2.5,
        "ytick.major.size": 2.5,
        "lines.linewidth": 1.1,
        "lines.markersize": 2.8,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.grid": True,
        "grid.linewidth": 0.3,
        "grid.alpha": 0.5,
        "legend.frameon": False,
        "pdf.fonttype": 42,
        "savefig.bbox": "tight",
        "savefig.pad_inches": 0.01,
    }
)

# One palette for the whole paper.
INK = "#222222"
MODEL = "#c0392b"  # the deployed / proposed model
BASE = "#2c7fb8"  # a simpler variant
GREY = "#9a9a9a"  # a baseline
GOLD = "#d4a017"
STYLE = {
    "Kickboxers": "#d9432a",
    "Volume boxers": "#d4a017",
    "Dominant wrestlers": "#2c7fb8",
    "Clinch fighters": "#7b4fc4",
    "Low-volume all-rounders": "#2a9d63",
}


def save(fig, name):
    fig.savefig(HERE / f"{name}.pdf")
    plt.close(fig)
    print("wrote", name)


def panel_label(ax, s):
    ax.set_title(s, loc="left", fontweight="bold", pad=3)


# Where champions' names would collide, put them elsewhere: (dx, dy in points, alignment).
NUDGE = {
    "Van": (-3, 0, "right"),
    "Silva": (2, -6, "left"),
    "Gane": (3, 2.5, "left"),
    "Strickland": (-1, 4, "left"),
    "Ulberg": (-3, 2, "right"),
}


def style_map():
    data = json.loads((ROOT / "web/public/data/style_map.json").read_text())
    names = {c["id"]: c["name"] for c in data["clusters"]}
    fig, ax = plt.subplots(figsize=(COL, 2.75))
    for cid, name in names.items():
        pts = np.array([f["similarity2"] for f in data["fighters"] if f["cluster"] == cid])
        ax.scatter(
            pts[:, 0],
            pts[:, 1],
            s=3.5,
            color=STYLE[name],
            alpha=0.8,
            linewidths=0,
            label=name,
            rasterized=True,
        )
    for f in data["fighters"]:
        if f.get("champion"):
            x, y = f["similarity2"]
            ax.scatter(x, y, s=12, facecolors="none", edgecolors=INK, linewidths=0.5)
            last = f["name"].split()[-1]
            dx, dy, ha = NUDGE.get(last, (2.5, 1.5, "left"))
            ax.annotate(
                last,
                (x, y),
                xytext=(dx, dy),
                textcoords="offset points",
                fontsize=5.2,
                color=INK,
                ha=ha,
            )
    ax.set_xticks([])
    ax.set_yticks([])
    ax.grid(False)
    for s in ax.spines.values():
        s.set_visible(True)
    ax.set_xlabel("t-SNE 1")
    ax.set_ylabel("t-SNE 2")
    ax.legend(
        loc="lower center",
        bbox_to_anchor=(0.5, 1.0),
        ncol=3,
        markerscale=2.2,
        handletextpad=0.1,
        columnspacing=0.7,
        borderaxespad=0.2,
    )
    save(fig, "style_map")


def predictor():
    oof = pd.read_pickle(CACHE / "oof.pkl")
    d = oof[oof["p_market"].notna()]
    series = [
        ("p_market", "Betting market", INK, "-"),
        ("p_v2", "Win model (ours)", MODEL, "-"),
        ("p_v1", "Career features only", BASE, "--"),
        ("p_elo", "Elo", GREY, "-"),
    ]
    fig, axes = plt.subplots(1, 3, figsize=(FULL, 2.05))
    aucs = {}
    for col, label, color, ls in series:
        cal = calibration_table(d["y"], d[col], bins=8)
        axes[0].plot(cal["predicted"], cal["observed"], "o", ls=ls, color=color, label=label)
        cov = coverage_curve(d["y"], d[col])
        axes[1].plot(100 * cov["coverage"], 100 * cov["accuracy"], "o", ls=ls, color=color)
        fpr, tpr, _ = roc_curve(d["y"], d[col])
        auc = roc_auc_score(d["y"], d[col])
        axes[2].plot(fpr, tpr, ls=ls, color=color)
        aucs[label] = auc
    for ax in (axes[0], axes[2]):
        ax.plot([0, 1], [0, 1], ":", color=GREY, lw=0.7)
        ax.set_aspect("equal")
        ax.set_xlim(0, 1)
        ax.set_ylim(0, 1)
    axes[0].set(xlabel="predicted $P(A$ wins$)$", ylabel="observed frequency")
    panel_label(axes[0], "(a) Calibration")
    axes[1].invert_xaxis()
    axes[1].set(xlabel="fights where the model is confident (%)", ylabel="favourite won (%)")
    panel_label(axes[1], "(b) Accuracy vs. coverage")
    axes[2].set(xlabel="false positive rate", ylabel="true positive rate")
    panel_label(axes[2], "(c) ROC (AUC)")
    handles, labels = axes[0].get_legend_handles_labels()
    labels = [f"{name} (AUC {aucs[name]:.3f})" for name in labels]
    fig.legend(
        handles, labels, loc="upper center", ncol=4, bbox_to_anchor=(0.5, 1.07), handlelength=2.2
    )
    fig.tight_layout(w_pad=1.2)
    save(fig, "predictor")


def drift():
    d = pd.read_pickle(CACHE / "drift.pkl")
    fig, axes = plt.subplots(1, 2, figsize=(COL, 1.55), gridspec_kw={"width_ratios": [1.35, 1]})
    ax = axes[0]
    for col, color, ls in [
        ("Ground", INK, "-"),
        ("Clinch", GREY, "-"),
        ("Body", MODEL, "--"),
        ("Leg", BASE, "--"),
    ]:
        ax.plot(d.index, d[col], color=color, ls=ls, lw=0.9, label=col.lower())
    ax.set(ylabel="% of significant strikes")
    ax.set_xlim(d.index[0], d.index[-1])
    ax.set_ylim(0, 58)
    ax.legend(loc="upper right", ncol=2, fontsize=5.8, handlelength=1.6, columnspacing=0.8)
    panel_label(ax, "(a) Position and target")
    ax = axes[1]
    ax.plot(d.index, d["Strikes thrown / min"], color=MODEL, lw=0.9)
    ax.set(ylabel="sig. strikes thrown / min")
    ax.set_ylim(0, None)
    panel_label(ax, "(b) Output")
    for a in axes:
        a.set_xticks([2000, 2010, 2020])
    fig.tight_layout(w_pad=0.8)
    save(fig, "drift")


def elo():
    with open(CACHE / "elo.pkl", "rb") as f:
        e = pickle.load(f)
    show = [
        x
        for x in e["examples"]
        if x["name"] in ("Islam Makhachev", "Ilia Topuria", "Tony Ferguson")
    ]
    fig, axes = plt.subplots(
        1, 4, figsize=(FULL, 1.75), gridspec_kw={"width_ratios": [1, 1, 1, 1.15]}
    )
    xs = [0, 1, 2, 3]
    for ax, x in zip(axes, show, strict=False):
        r0, q = x["r0"], x["q"]
        ax.fill_between(
            xs, [r0, *q[0]], [r0, *q[4]], color=MODEL, alpha=0.13, lw=0, label="80% band"
        )
        ax.fill_between(
            xs, [r0, *q[1]], [r0, *q[3]], color=MODEL, alpha=0.28, lw=0, label="50% band"
        )
        ax.plot(xs, [r0, *q[2]], "--", color=MODEL, lw=0.9, label="median")
        ax.plot(xs, [r0, *x["actual"]], "o-", color=INK, lw=0.9, label="observed")
        ax.set_xticks(xs, ["now", "+1", "+2", "+3"])
        panel_label(ax, f"({'abc'[show.index(x)]}) {x['name'].split()[-1]}, {x['date'][:4]}")
    axes[0].set_ylabel("Elo rating")
    handles, labels = axes[0].get_legend_handles_labels()
    ax = axes[3]
    lab = {
        "flat": ("Flat", GREY, "o"),
        "trend": ("Trend", GOLD, "s"),
        "full": ("Simulation", MODEL, "D"),
    }
    for name, (label, color, mk) in lab.items():
        c80 = [100 * e["coverage"][(name, h)][1] for h in (1, 2, 3)]
        ax.plot([1, 2, 3], c80, marker=mk, color=color, label=label)
    ax.axhline(80, color=INK, lw=0.6, ls=":")
    ax.set_xticks([1, 2, 3], ["1", "2", "3"])
    ax.set(xlabel="fights ahead", ylabel="outcomes in 80% band (%)")
    ax.set_ylim(40, 85)
    panel_label(ax, "(d) Band coverage")
    ax.legend(loc="lower right", fontsize=5.8)
    fig.legend(handles, labels, loc="upper center", ncol=4, bbox_to_anchor=(0.4, 1.08))
    fig.tight_layout(w_pad=0.9)
    save(fig, "elo")


def gp() -> None:
    """CRPS gain of each forecast over the flat one, with paired 95% intervals, from the GP
    study's own output (``uv run python -m ufc_embedded.gp_forecast``)."""
    g = pd.read_csv(ROOT / "docs/experiments/gp_forecast_gains.csv")
    g = g[(g["vs"] == "flat") & (g["metric"] == "crps")]
    shown = [
        ("simulation", "Simulation (logistic)", INK),
        ("gp_sim", "Simulation (GP win model)", BASE),
        ("gp_drift", "GP drift", MODEL),
        ("gp_direct", "Direct GP (Gaussian)", GREY),
    ]
    fig, ax = plt.subplots(figsize=(COL, 1.85))
    width = 0.19
    for i, (m, label, color) in enumerate(shown):
        r = g[g["model"] == m].sort_values("h")
        x = r["h"] + (i - 1.5) * width
        err = [r["gain"] - r["ci_low"], r["ci_high"] - r["gain"]]
        ax.bar(x, r["gain"], width=width * 0.9, color=color, label=label, linewidth=0)
        ax.errorbar(x, r["gain"], yerr=err, fmt="none", ecolor=INK, lw=0.6, capsize=1.5)
    ax.axhline(0, color=INK, lw=0.6)
    ax.set_xticks([1, 2, 3], ["next fight", "2 fights", "3 fights"])
    ax.set_ylabel("CRPS gain over flat")
    ax.set_ylim(-1.8, 2.1)
    ax.grid(axis="x", visible=False)
    ax.legend(
        loc="lower center",
        bbox_to_anchor=(0.5, 1.0),
        ncol=2,
        fontsize=5.8,
        handlelength=1.0,
        columnspacing=1.0,
    )
    save(fig, "gp")


if __name__ == "__main__":
    style_map()
    drift()
    predictor()
    if (CACHE / "elo.pkl").exists():
        elo()
    gp()
