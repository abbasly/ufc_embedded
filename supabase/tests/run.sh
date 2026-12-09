#!/usr/bin/env bash
# Test the database migrations and their row level security on a throwaway local Postgres:
# start a temporary server, load the Supabase stand-in, apply every migration in order, run
# every tests/*_test.sql, and remove the server again. Needs Postgres's command line tools (initdb, pg_ctl,
# psql), e.g. `brew install postgresql`.
#
# Supabase runs Postgres 15+. On an older local Postgres, the views' security_invoker option
# (new in 15) is left out when loading; everything else is applied as written.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
dir="$(mktemp -d)"
port=54329
trap 'pg_ctl -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"' EXIT

initdb -D "$dir/data" -U postgres --auth=trust --locale=C >/dev/null
pg_ctl -D "$dir/data" -o "-p $port -k $dir" -l "$dir/log" start -w >/dev/null
psql_() { psql -h "$dir" -p "$port" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }

major="$(psql_ -tAc 'show server_version_num' | cut -c1-2)"
psql_ -f "$here/supabase_shim.sql"
for migration in "$here"/../migrations/*.sql; do
  if [ "$major" -lt 15 ]; then
    sed 's/ with (security_invoker = true)//' "$migration" | psql_
  else
    psql_ -f "$migration"
  fi
done
for test in "$here"/*_test.sql; do
  psql_ -f "$test"
done

# The name filter's real words aren't in the repo (see migrations/*_name_filter.sql). Where the
# private list is at hand, check it blocks no fighter's name in the site's data.
words="${NAME_FILTER_WORDS:-$HOME/.config/ufc-embedded/name_filter_words.sql}"
data="$here/../../web/public/data/predictor.json"
if [ -f "$words" ] && [ -f "$data" ]; then
  psql_ -c "truncate public.name_filter_words" -f "$words"
  blocked="$(python3 -c '
import json, sys
names = sorted({f["name"] for f in json.load(open(sys.argv[1]))["fighters"]})
print("select string_agg(n, chr(44)) from unnest(array[%s]) n where public.is_offensive_name(n)" % ",".join("$q$%s$q$" % n for n in names))
' "$data" | psql_ -tA)"
  if [ -n "$blocked" ]; then echo "Name filter blocks fighters: $blocked"; exit 1; fi
  echo "The private name filter list blocks no fighter."
fi
