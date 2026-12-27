<h1 align="center"><img src="web/public/favicon.svg" width="40" align="absmiddle" alt=""> UFC Embedded</h1>

<p align="center">Learning how fighters fight, and who wins, from three decades of UFC fights.</p>

<p align="center">
  <a href="https://ufc.anarli.com"><img src="docs/buttons/live.svg" alt="Live: ufc.anarli.com" height="30"></a>&nbsp;
  <a href="docs/TECHNICAL.md"><img src="docs/buttons/docs.svg" alt="Docs: technical details" height="30"></a>&nbsp;
  <a href="https://ufc.anarli.com/fighter-lab"><img src="docs/buttons/fighter-lab.svg" alt="Try Fighter Lab" height="30"></a>&nbsp;
  <a href="https://ufc.anarli.com/pickem"><img src="docs/buttons/pickem.svg" alt="Play Pick'em" height="30"></a>
</p>

<p align="center">
  <a href="https://github.com/abbasly/ufc_embedded/actions/workflows/ci.yml"><img src="https://github.com/abbasly/ufc_embedded/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/abbasly/ufc_embedded/actions/workflows/data-refresh.yml"><img src="https://github.com/abbasly/ufc_embedded/actions/workflows/data-refresh.yml/badge.svg" alt="Data refresh"></a>
</p>

## Abstract

Two models learned from every UFC fight since 1994 (8,857 decisive fights to 21 November 2026, UFCStats):

- a **style embedding** of ~700 active fighters, a metric learned with LDA, which finds a
  fighter's held-out half career in the top 10 for 37.6% of fighters (18.1% for UFCStats'
  averages), and is linear, so styles can be added and subtracted ("fighter math");
- a **win model**, a leak-free logistic regression: 62.2% accuracy and 0.652 log loss on rolling
  2019–23 validation, against 66.2% and 0.614 for the betting market.

Five experiments (recency weighting, expert matchups, Bayesian networks, tree ensembles,
non-linear terms) did not beat the linear model. Both models run in a public website with a
prediction game against the model.

**Technical report:** [PDF](https://ufc.anarli.com/paper.pdf)
(preprint, not peer-reviewed; [frozen copy](https://github.com/abbasly/ufc_embedded/releases/tag/paper-v1)),
with its source and figure scripts in [paper/](paper).

## Contents

1. [System architecture](#1-system-architecture)
2. [Data](#2-data)
3. [Style embedding](#3-style-embedding)
4. [Fight prediction](#4-fight-prediction)
5. [Experiments](#5-experiments)
6. [Limitations](#6-limitations)
7. [Reproducing](#7-reproducing)

## 1. System architecture

A Python pipeline rebuilds the data and models four times a week and publishes versioned JSON; the
static web app evaluates the models in the browser. Pick'em runs on Supabase, synced from
Wikipedia every 5 minutes on fight nights.

```mermaid
flowchart LR
    subgraph py["Python pipeline (src/ufc_embedded)"]
        raw[("Kaggle CSVs (UFCStats)<br/>data/raw")] --> data["data.py<br/>fights, profiles, rankings"]
        data --> sm["style_map.py<br/>14 stats, learned metric (LDA),<br/>Style axes, t-SNE, k-means"]
        data --> champs["champions.py<br/>champions + ranks"]
        wiki(["Wikipedia API"]) --> photos["wikipedia.py<br/>fighter photos"]
        wiki --> countries["countries.py<br/>fighter flags (+ Wikidata)"]
        ufccom(["UFC.com"]) --> ufcph["ufc_photos.py<br/>UFC headshots"]
        yt(["YouTube Data API<br/>(UFC channel)"]) --> hl["highlights.py<br/>highlight videos"]
        data --> mma["mma_math.py<br/>win graph + cycles"]
        data --> pit["features.py + ratings.py<br/>point-in-time features, Elo, Glicko"]
        pit --> train["train.py + method.py<br/>win + method models, W&B"]
        sm --> export["export.py"]
        champs --> export
        photos --> export
        countries --> export
        ufcph --> export
        hl --> export
        mma --> export
    end
    ufcph --> r2[("Cloudflare R2<br/>photos.anarli.com")]

    refresh(["Data refresh (GitHub Action)<br/>Sun, Mon, Thu, Fri"]) --> raw
    train --> check["check_data.py + tests<br/>refuse a bad refresh"]
    export --> check
    check --> release[("GitHub Release<br/>(versioned JSON contracts)")]

    subgraph web["Web app (web/)"]
        client["data/client.ts + styleMap.ts<br/>fetch; work out neighbours,<br/>percentiles, Style axes"] --> lab["features/style-map<br/>Fighter Lab + fighter math, three.js"]
        client --> mmaui["features/mma-math<br/>chains + loops"]
        client --> predui["features/predictor<br/>cards + predictions"]
        client --> seoui["features/seo<br/>fighter pages, world map,<br/>country averages, highlights"]
        client --> eloui["features/ladder<br/>Elo + the fans' GOAT vote"]
        backend["backend/<br/>Supabase or demo"] --> pickui["features/pickem, collection, profile<br/>picks, leagues, cards"]
        backend --> eloui
    end
    r2 -->|"photos, in the browser"| web

    release -->|"fetch-data.mjs at build"| client
    web --> pages(["GitHub Pages<br/>ufc.anarli.com"])
    cron(["cron-job.org<br/>every 5 min on fight nights"]) --> sync["pickem_sync.py (GitHub Action)<br/>cards, results, live points,<br/>the model's picks"]
    wiki --> sync
    release -->|"predictor.json"| sync
    sync --> supa[("Supabase Postgres<br/>accounts, picks, scores, leagues,<br/>GOAT votes")]
    supa --> mail["Edge Functions + Resend<br/>results emails"]
    supa <-->|"row-level security"| backend
    supa --> backup(["Weekly encrypted backup"])
```

| Page | What it does | Method |
|---|---|---|
| [Fighter Lab](https://ufc.anarli.com/fighter-lab) | Fighter math (A − B + C = ?), ~700 fighters in 3D, the 3 most similar to each | Style embedding (§3), t-SNE, k-means |
| [Fight Predictor](https://ufc.anarli.com/predictor) | Win chance, method of victory, what drives the call | Win and method models (§4) |
| [Pick'em](https://ufc.anarli.com/pickem) | Pick every fight on the next card; leagues, live scoring, the model as a player | Supabase, Wikipedia sync |
| [Elo](https://ufc.anarli.com/ladder) | All-time and current ratings, the year's biggest movers, the fans' GOAT vote | Elo over every UFC fight, forecast (§5.6) |
| [MMA Math](https://ufc.anarli.com/mma-math) | A chain of wins from any fighter to any other | Win graph, breadth-first search |
| [Fighters](https://ufc.anarli.com/fighters/) | A page per fighter: style radar, Elo history, every UFC fight, fighters like them, a highlight video; a world map of where fighters come from, with each country's average fighter | Style embedding (§3), Elo, Wikipedia/Wikidata countries, UFC on YouTube |

## 2. Data

- **Fights:** UFCStats via public Kaggle datasets, per fight and per round, up to 21 Nov 2026;
  every card since from Wikipedia (results only: [details](docs/TECHNICAL.md)).
- **Benchmark:** consensus bookmaker odds, margin removed (2,284 of 2,457 validation fights).
- **No leakage:** UFCStats' career stats are as of today, so every feature is rebuilt from
  earlier fights only (tested). The winner is always listed first, so corners are swapped at
  random.

## 3. Style embedding

**Statistics.** Each fighter $f$ gets 14 career statistics (output, defence, takedowns, control,
where strikes land…), each a ratio of totals over their fights, shrunk toward the population
rate $r_0$ by a pseudo-count $k$ (e.g. 5 takedown attempts):

$$\hat r_f = \frac{\text{num}_f + k\, r_0}{\text{den}_f + k},$$

so 1 takedown in 1 attempt reads as about average, 50 in 50 stays high. Skewed rates get
$\log(1+x)$; all 14 are standardised into $x_f \in \mathbb{R}^{14}$.

**Learned metric (LDA).** Plain Euclidean distance on $x$ treats all 14 statistics as equally
reliable and independent; they are neither. Split each fighter's fights into two halves (alternating
fights, and four random splits), giving profiles $x_f^{(1)}, x_f^{(2)}$. Then

$$\Sigma_\text{noise} = \mathrm{Cov}_f\!\left(\frac{x_f^{(1)} - x_f^{(2)}}{\sqrt 2}\right),
\qquad \Sigma_\text{signal} = \mathrm{Cov}_f\big(x_f\big),$$

how much a fighter's own numbers wobble (the $\sqrt 2$ because a difference of two noisy halves
has twice the variance), and how much fighters differ from each other. The best directions
maximise signal over noise,

$$\max_w \frac{w^\top \Sigma_\text{signal}\, w}{w^\top \Sigma_\text{noise}\, w}
\;\Longrightarrow\; \Sigma_\text{signal}\, w = \lambda\, \Sigma_\text{noise}\, w,$$

a generalised eigenproblem: linear discriminant analysis with every fighter as a class. All 14
eigenvectors form $W$, scaled so that $W^\top \Sigma_\text{noise} W = I$, and the embedding is
$z_f = x_f W$. Since then $W W^\top = \Sigma_\text{noise}^{-1}$,

$$\lVert z_a - z_b \rVert^2 = (x_a - x_b)^\top\, \Sigma_\text{noise}^{-1}\, (x_a - x_b):$$

the Mahalanobis distance in units of fight-to-fight noise. Statistics that wobble within a
fighter count less, and correlated ones (takedowns and control time) are not counted twice.
Each $\lambda$ is the signal-to-noise ratio of its direction.

**Evaluation.** Find each fighter's held-out half among everyone's other halves,
with $W$ learned without the fighters being tested (5-fold); 518 fighters.

| Find the held-out half career | Top 1 | Top 10 | Median rank |
|---|---|---|---|
| UFCStats career averages | 3.9% | 18.1% | 71 |
| 14 statistics | 10.2% | 29.0% | 39.5 |
| **14 statistics, learned metric** | **14.9%** | **37.6%** | **22.5** |

**Fighter math.** A style is the mean of its fighters, $\mu_s$. A sum is computed on the
statistics and answered with the nearest real fighter in the embedding, the terms excluded:

$$v = x_\text{Topuria} - \mu_\text{volume boxers} + \mu_\text{wrestlers},
\qquad \text{answer} = \arg\min_{f} \lVert (x_f - v)\, W \rVert.$$

This only means something because $x \mapsto xW$ is linear. Similarity scores are
$100\,(1 - d / d_\text{median})$, clipped to 0–100.

**Styles.** k-means ($k = 5$) on $z$. The silhouette is low for every $k$ (≈ 0.08 at $k = 5$, 0.14 at best): styles are a
continuum, and $k = 5$ was chosen for readability.

## 4. Fight prediction

- **Features:** 46 per fighter, from earlier fights only: record, age, reach, shrunk striking and
  grappling rates, recent form, Glicko rating and uncertainty, strength of schedule.
- **Win model:** $P(A \text{ beats } B) = \sigma\big(w^\top (x_A - x_B)\big)$, L2, no intercept,
  so $P(A) = 1 - P(B)$ exactly.
- **Method model:** multinomial logistic regression for KO / submission / decision.
- **Evaluation:** time splits only; each year 2019–23 predicted from earlier years; 2024+ locked.

| Rolling 2019–23 | Accuracy | Log loss ↓ | AUC |
|---|---|---|---|
| **Win model** | **62.2%** | **0.652** | **0.661** |
| Elo | 55.5% | 0.685 | 0.578 |
| Betting market | 66.2% | 0.614 | 0.722 |

![Calibration, ROC and accuracy against coverage](docs/model-comparison.png)

## 5. Experiments

Same rolling validation, tuned per variant, 95% bootstrap intervals; the test set stays locked.
Figures are in [docs/experiments](docs/experiments), every run is logged to W&B.

| Experiment | Best log loss ↓ | vs deployed (95% interval) |
|---|---|---|
| Deployed linear model | 0.6513 | |
| **5.1** Recent fights weighted more | 0.6507 | +0.0007 (−0.0015, +0.0028) |
| **5.2** Expert matchup features | 0.6511 | +0.0002 (−0.0010, +0.0013) |
| **5.3** Tree-augmented naive Bayes | 0.6608 | −0.0094 (−0.0166, −0.0026) |
| **5.4** Gradient boosting | 0.6552 | −0.0040 (−0.0085, +0.0006) |
| **5.4** Random forest | 0.6563 | −0.0051 (−0.0100, +0.0001) |
| **5.5** Spline curves per feature | 0.6525 | −0.0014 (−0.0050, +0.0020) |

- **5.1 Time.** The sport changed (output doubled, clinch and ground striking fell to a quarter),
  but both fighters come from the same era, so it cancels in the differences.
  [Code](src/ufc_embedded/recency.py) · [plot](docs/experiments/recency-style_drift.png)
- **5.2 Matchups.** Wrestling vs takedown defence, power vs chin, "striking if it stays
  standing": predictive alone, already captured by the linear model.
  [Code](src/ufc_embedded/matchups_experiment.py)
- **5.3 Bayesian networks.** Naive Bayes double-counts correlated features (log loss 1.18); a
  learned dependency tree fixes much of it, not enough.
  [Code](src/ufc_embedded/matchups_experiment.py) · [learned DAG](docs/experiments/matchups-tan-dag.png)
- **5.4 Trees.** The best boosting uses depth-1 trees (no interactions); deeper trees do worse.
  [Code](src/ufc_embedded/trees_experiment.py)
- **5.5 Non-linear terms.** Squares, cubes, splines and interactions all lose; the learned
  curves are nearly straight. [Code](src/ufc_embedded/polynomial_experiment.py)

**Conclusion:** with ~6,000 training fights the signal is additive and linear. The gap to the
market is information the statistics lack (injuries, camps, short notice, pre-UFC careers).

### 5.6 Forecasting Elo three fights ahead

Given a fighter's rating $R$ today, forecast $R$ after each of their next three fights, as a
distribution. If Elo's win chances $E$ were right, the expected change would be zero,
$\mathbb{E}[\Delta] = K\,(p - E) = 0$, so extrapolating a curve is wrong by construction; a
forecast can only gain where $E$ is systematically off. The model simulates the next fights:
opponent rating from the matchmaking relation, time to the fight from past gaps (the fighter
ages), the result from a logistic win model on the rating gap, age, experience and form, and
the real Elo update ($K = 80$). Fit on fights before 2021, scored on every forecast from 2021 on:

| Forecast (test, 2021+) | Error, next fight ↓ | CRPS, next / 2 / 3 fights ↓ | 80% band holds |
|---|---|---|---|
| Flat (Elo's own assumption) | 38.7 | 21.7 / 32.3 / 39.7 | 79 / 79 / 76% |
| Trend (extend the last three) | 40.2 | 26.3 / 41.1 / 55.8 | 62 / 72 / 61% |
| **Simulation** | **35.2** | **21.2 / 31.7 / 39.3** | 78 / 79 / 80% |

Extrapolating the trend is clearly worse (Elo has no momentum). The simulation beats flat at
one and two fights (next-fight error −3.5 points, 95% interval −2.6 to −4.4); at three the gain
is within noise. Its win model beats Elo's own chance on test fights (log loss 0.671 vs 0.682),
mostly through age. A free age effect (per age band) and matchmaking by rating level change
CRPS by under 0.1 on both validation and test, so the simpler model stays. What it misses:
fighters aged 27 or younger gained +10.5 on average in their next fight, forecast +4.5, a faster rise than
before 2021 that no variant fitted on the earlier years captures. Elo is close to its own best
forecast; what the site shows is the honest spread. [Code](src/ufc_embedded/elo_forecast.py) · [examples](docs/experiments/elo_forecast_examples.png) ·
[calibration](docs/experiments/elo_forecast_coverage.png)

### 5.7 Gaussian processes for the forecast

The three places a Gaussian process can enter, scored like §5.6 (same split and scores; kernels
fit on a random 3,000-fight subsample, exact GPs being $O(n^3)$; two seeds):

- **Trajectory GP:** a fighter's own ratings over fight number $i$, with an Ornstein–Uhlenbeck
  kernel $k(i,j)=\sigma^2 e^{-|i-j|/\ell}$ and a shared mean, learned from every history
  ($\ell \approx 8.6$ fights).
- **GP win model:** a GP classifier (ARD RBF kernel, Laplace approximation) in place of the
  simulation's logistic win model.
- **Direct GP:** $R_{t+h}-R_t = f_h(x)+\varepsilon$, $f_h \sim \mathcal{GP}$, $x$ = rating, age,
  experience, form; Gaussian $\varepsilon$ (homoscedastic, chosen over a heteroscedastic GP on
  validation), or **GP drift**: $f_h(x)$ plus a residual drawn from the training residuals.

| Forecast (test, 2021+) | CRPS, next / 2 / 3 fights ↓ | 80% band holds | vs simulation at 3 fights, seeds 0 / 1 |
|---|---|---|---|
| Simulation (§5.6) | 21.2 / 31.7 / 39.3 | 78 / 79 / 80% | |
| Simulation, GP win model | 21.2 / 31.5 / 38.9 | 79 / 80 / 80% | +0.46 / +0.11 (n.s.) |
| **GP drift** | 21.6 / 31.7 / **38.2** | 80 / 78 / 77% | **+1.09 / +0.91** |
| Direct GP, Gaussian | 23.2 / 32.1 / 38.4 | 89 / 68 / 76% | +0.92 / +0.78 |
| Trajectory GP | 24.8 / 35.9 / 45.4 | 79 / 59 / 65% | −6.1 / −6.1 |

A fight moves Elo by about ±38, almost never by 0, so a Gaussian forecast puts its centre where
outcomes never fall: the Gaussian GPs lose at one fight and their bands misfire. By three fights
the sum of jumps is closer to Gaussian and they catch up. The GP win model matches the logistic
one (test log loss 0.671 vs 0.671 / 0.672 across seeds); its gains with one subsample vanish
with the other. **GP drift**, a GP's conditional mean on the flat forecast's empirical spread, is
the best three-fight forecast with both seeds (CRPS −1.0 against the simulation, intervals
excluding 0) but worse for the next fight, where the jump's size depends on the opponent, which
it doesn't model; the site keeps the simulation. The trajectory GP is worst: a fighter's own path
has no momentum to extend (as in §5.6). [Code](src/ufc_embedded/gp_forecast.py) ·
[scores](docs/experiments/gp_forecast_scores.png) ·
[win model by age](docs/experiments/gp_forecast_win_by_age.png)

## 6. Limitations

- UFCStats records where a strike lands, not which strike (a calf kick is just a leg kick).
- Newcomers' pre-UFC careers are missing; fighters with few UFC fights are mostly their prior.
- Gym and camp aren't modelled: sources list teams without dates, which would leak.

## 7. Reproducing

```bash
uv sync && scripts/download-data.sh               # dependencies and public datasets
uv run python -m ufc_embedded.style_map            # §3
uv run python -m ufc_embedded.train                # §4 (W&B)
uv run python -m ufc_embedded.recency              # §5.1; also matchups_experiment,
                                                   # trees_experiment, polynomial_experiment
uv run python -m ufc_embedded.elo_forecast         # §5.6 (W&B)
uv run python -m ufc_embedded.gp_forecast          # §5.7 (W&B; --seed 1 for the check)
uv run pytest
uv run python paper/figures/compute.py && uv run python paper/figures/plot.py   # report figures
cd paper && tectonic main.tex && cd ..             # the report (any LaTeX with BibTeX works)

cd web && npm install && node scripts/fetch-data.mjs
npm run dev                                        # http://localhost:5173
VITE_ACCOUNTS=demo npm run dev                     # Pick'em with a demo backend
```

More: [docs/TECHNICAL.md](docs/TECHNICAL.md) · database: [supabase/README.md](supabase/README.md)

Unofficial fan project, not affiliated with the UFC.
