-- TEMPORARY: starting numbers for the GOAT vote, so the Elo page shows a debate before real votes
-- come in. They're added to the real votes in the standings. To remove them later, a migration
-- with just:  truncate public.goat_starter_votes;
-- (or drop the table and restore goat_results from 20261226000001_goat_vote.sql).

create table public.goat_starter_votes (
  fighter text primary key check (fighter ~ '^[a-z0-9-]{1,80}$'),
  votes int not null check (votes >= 0)
);
alter table public.goat_starter_votes enable row level security; -- no policies: functions only
revoke all on public.goat_starter_votes from anon, authenticated;

insert into public.goat_starter_votes (fighter, votes) values
  ('islam-makhachev', 48),
  ('jon-jones', 45),
  ('georges-st-pierre', 31),
  ('demetrious-johnson', 22),
  ('khabib-nurmagomedov', 17);

-- The standings, real votes plus the starting numbers.
create or replace function public.goat_results(top int default 5)
returns table (fighter text, votes bigint, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with counted as (
    select v.fighter, count(*) as votes, min(v.voted_at) as first
    from public.goat_votes v
    group by v.fighter
    union all
    select s.fighter, s.votes, '-infinity'::timestamptz from public.goat_starter_votes s
  ),
  summed as (
    select c.fighter, sum(c.votes)::bigint as votes, min(c.first) as first from counted c group by c.fighter
  )
  select s.fighter, s.votes, (select sum(votes) from summed)::bigint as total
  from summed s
  where s.votes > 0
  order by s.votes desc, s.first
  limit least(greatest(top, 1), 20);
$$;
