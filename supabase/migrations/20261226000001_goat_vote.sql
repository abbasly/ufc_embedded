-- The GOAT vote on the Elo page: every player names one fighter as the greatest of all time, and
-- may change or take back their vote whenever they like. The totals are public; who voted for
-- whom is not (not even to other players). Rows are only written through the functions below.

create table public.goat_votes (
  voter uuid primary key references public.profiles (id) on delete cascade,
  fighter text not null check (fighter ~ '^[a-z0-9-]{1,80}$'), -- the site's fighter id
  voted_at timestamptz not null default now()
);
create index goat_votes_fighter on public.goat_votes (fighter);
alter table public.goat_votes enable row level security; -- no policies: functions only
revoke all on public.goat_votes from anon, authenticated;

-- Vote for a fighter, or take your vote back (null).
create function public.goat_vote(fighter text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if goat_vote.fighter is null then
    delete from public.goat_votes where voter = auth.uid();
  else
    insert into public.goat_votes (voter, fighter) values (auth.uid(), goat_vote.fighter)
      on conflict (voter) do update set fighter = excluded.fighter, voted_at = now();
  end if;
end;
$$;
revoke all on function public.goat_vote(text) from public, anon;
grant execute on function public.goat_vote(text) to authenticated;

-- Your own vote (null if you haven't voted).
create function public.my_goat_vote()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select fighter from public.goat_votes where voter = auth.uid();
$$;
revoke all on function public.my_goat_vote() from public, anon;
grant execute on function public.my_goat_vote() to authenticated;

-- The standings: the ``top`` fighters with the most votes (ties: who got there first), each with
-- the total number of votes, for everyone to see.
create function public.goat_results(top int default 5)
returns table (fighter text, votes bigint, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select v.fighter, count(*) as votes, (select count(*) from public.goat_votes) as total
  from public.goat_votes v
  group by v.fighter
  order by count(*) desc, min(v.voted_at)
  limit least(greatest(top, 1), 20);
$$;
revoke all on function public.goat_results(int) from public;
grant execute on function public.goat_results(int) to anon, authenticated;
