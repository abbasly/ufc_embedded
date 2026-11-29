-- The race on the overall board, worked out whenever the scores change instead of on every
-- visit. Before, every visitor downloaded every score row of every player (players x cards) to
-- draw a chart of about seven lines. Now race_steps holds every player's total and place after
-- every card with scores, refreshed by a trigger on public.scores: after each fight's result
-- (tally_event), when a card is scored, after a correction. race_board() returns only the lines
-- the chart draws: the top five at the latest card, plus whoever asks and the model.

create table public.race_steps (
  user_id uuid not null references public.profiles (id) on delete cascade,
  event_id text not null references public.events (id) on delete cascade,
  total integer not null,    -- points after this card
  gained integer not null,   -- points on this card
  place integer not null,    -- as the leaderboard shows it: equal totals share a place
  tied boolean not null,     -- someone else has the same total
  position integer not null, -- 1, 2, 3... ties broken by right picks, then name: the line's height
  primary key (user_id, event_id)
);
create index race_steps_event_position on public.race_steps (event_id, position);

alter table public.race_steps enable row level security;
-- Built from the scores, which are public already.
create policy "race steps are public" on public.race_steps for select using (true);
grant select on public.race_steps to anon, authenticated;

-- Everyone with a score, on every card with scores (0 where they skipped it), so a player who
-- skips a card drops back. A card being fought counts as soon as its first result is tallied.
-- The same rules as race() in web/src/features/pickem/race.ts.
create or replace function public.refresh_race()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.race_steps where true;
  insert into public.race_steps (user_id, event_id, total, gained, place, tied, position)
  with cards as (
    select e.id, e.starts_on from public.events e
    where exists (select 1 from public.scores s where s.event_id = e.id)
  ),
  players as (
    select distinct s.user_id from public.scores s join cards c on c.id = s.event_id
  ),
  grid as (
    select p.user_id, c.id as event_id, c.starts_on,
           coalesce(s.points, 0) as gained, coalesce(s.correct, 0) as correct
    from players p
    cross join cards c
    left join public.scores s on s.user_id = p.user_id and s.event_id = c.id
  ),
  running as (
    select g.*,
           sum(g.gained) over w as total,
           sum(g.correct) over w as correct_total
    from grid g
    window w as (partition by g.user_id order by g.starts_on, g.event_id rows unbounded preceding)
  )
  select r.user_id, r.event_id, r.total, r.gained,
         rank() over (partition by r.event_id order by r.total desc),
         count(*) over (partition by r.event_id, r.total) > 1,
         row_number() over (partition by r.event_id order by r.total desc, r.correct_total desc, pr.display_name)
  from running r
  join public.profiles pr on pr.id = r.user_id;
end;
$$;
revoke all on function public.refresh_race() from public, anon, authenticated;

-- Whenever the scores change, redraw the race: once per statement, not per row.
create or replace function public.race_after_scores()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.refresh_race();
  return null;
end;
$$;
create trigger scores_refresh_race
after insert or update or delete on public.scores
for each statement execute function public.race_after_scores();

-- The overall race, small: the top five at the latest card plus ``me`` and the model, every card
-- for each (``live`` while it's being fought), and how many players the board ranks.
create or replace function public.race_board(me text default null)
returns table (
  display_name text, avatar text, event_id text, event_name text, starts_on date,
  total integer, gained integer, place integer, tied boolean, "position" integer, players bigint,
  live boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with latest as (
    select e.id from public.events e
    where exists (select 1 from public.race_steps r where r.event_id = e.id)
    order by e.starts_on desc, e.id desc
    limit 1
  ),
  lines as (
    select r.user_id from public.race_steps r join latest l on l.id = r.event_id where r.position <= 5
    union
    select p.id from public.profiles p where p.display_name in (me, 'the_model')
  )
  select p.display_name, p.avatar, r.event_id, e.name, e.starts_on,
         r.total, r.gained, r.place, r.tied, r.position,
         (select count(distinct x.user_id) from public.race_steps x),
         e.scored_at is null
  from lines
  join public.race_steps r on r.user_id = lines.user_id
  join public.profiles p on p.id = r.user_id
  join public.events e on e.id = r.event_id
  order by e.starts_on, e.id, r.position;
$$;
grant execute on function public.race_board(text) to anon, authenticated;

select public.refresh_race();
