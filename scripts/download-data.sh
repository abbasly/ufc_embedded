#!/usr/bin/env bash
# Download the raw data (public Kaggle datasets, refreshed about daily; no account needed) into
# data/raw/. Used by .github/workflows/data-refresh.yml, and by hand before re-running the pipeline.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# The UFCStats fights (scarekrow/ufc-data) went private in December 2026. Tried first, in case
# they come back (with the per-fight stats Wikipedia doesn't have); without them the pipeline
# uses our last copy (data/base/) plus Wikipedia's results since (src/ufc_embedded/history.py).
fights="$root/data/raw/ufc-data"
if curl -fsSL --retry 2 --max-time 300 "https://www.kaggle.com/api/v1/datasets/download/scarekrow/ufc-data" -o "$tmp/ufc-data.zip" \
  && mkdir -p "$fights" && unzip -oq "$tmp/ufc-data.zip" -d "$fights" && test -s "$fights/UFC_full_data_silver_v2.csv"; then
  echo "downloaded scarekrow/ufc-data"
else
  rm -f "$fights/UFC_full_data_silver_v2.csv"
  echo "scarekrow/ufc-data unavailable: using data/base/ufc_fights.csv.gz and Wikipedia"
fi

# "<kaggle dataset> <folder in data/raw> <the file the pipeline reads>"
while read -r dataset folder file; do
  echo "downloading $dataset"
  curl -fsSL --retry 3 --max-time 300 "https://www.kaggle.com/api/v1/datasets/download/$dataset" -o "$tmp/$folder.zip"
  mkdir -p "$root/data/raw/$folder"
  unzip -oq "$tmp/$folder.zip" -d "$root/data/raw/$folder"
  test -s "$root/data/raw/$folder/$file" # an empty or renamed file stops here, not in the pipeline
done <<'EOF'
valihameed/ufc-stats ufc-stats ufc-master.csv
jerzyszocik/ufc-betting-odds-daily-dataset ufc-betting-odds UFC_betting_odds.csv
jerzyszocik/ufc-rankings-history ufc-rankings-history UFC_rankings_history.csv
EOF
