-- The overall race, redrawn whenever the scores change: totals, shared places, skipped cards, a
-- card being fought, and race_board() returning only the top five plus whoever asks and the
-- model. Run with supabase/tests/run.sh.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\ir helpers.sql

-- In a transaction rolled back at the end, from a clean slate (other test files score cards too,
-- and the ones after this one keep theirs).
begin;
delete from public.scores where true;
update public.events set scored_at = null where true;

insert into auth.users (id)
select ('00000000-0000-0000-0000-0000000008' || lpad(i::text, 2, '0'))::uuid from generate_series(1, 8) i;
insert into public.profiles (id, display_name)
select ('00000000-0000-0000-0000-0000000008' || lpad(i::text, 2, '0'))::uuid, 'rc_' || i from generate_series(1, 7) i;
insert into public.profiles (id, display_name)
select '00000000-0000-0000-0000-000000000808', 'the_model'
where not exists (select 1 from public.profiles where display_name = 'the_model');
-- The first card is over; the second is being fought.
insert into public.events (id, name, starts_on, locks_at, scored_at) values
  ('rc-1', 'First card', current_date - 14, now() - interval '14 days', now()),
  ('rc-2', 'Second card', current_date, now() - interval '2 hours', null);
-- Card 1: rc_1 leads, rc_2 and rc_3 tie. rc_7 only plays card 2.
insert into public.scores (user_id, event_id, correct, picked, points) values
  ('00000000-0000-0000-0000-000000000801', 'rc-1', 5, 5, 60),
  ('00000000-0000-0000-0000-000000000802', 'rc-1', 3, 5, 40),
  ('00000000-0000-0000-0000-000000000803', 'rc-1', 4, 5, 40),
  ('00000000-0000-0000-0000-000000000804', 'rc-1', 2, 5, 30),
  ('00000000-0000-0000-0000-000000000805', 'rc-1', 2, 5, 20),
  ('00000000-0000-0000-0000-000000000806', 'rc-1', 1, 5, 10),
  ((select id from public.profiles where display_name = 'the_model'), 'rc-1', 1, 5, 5);
select pg_temp.expect_count($$select 1 from public.race_steps where event_id = 'rc-1'$$, 7,
  'new scores redraw the race by themselves: everyone who played the first card');
-- The second card's first results come in (tally_event writes them, the trigger redraws).
insert into public.scores (user_id, event_id, correct, picked, points) values
  ('00000000-0000-0000-0000-000000000801', 'rc-2', 0, 5, 0),
  ('00000000-0000-0000-0000-000000000802', 'rc-2', 5, 5, 50),
  ('00000000-0000-0000-0000-000000000807', 'rc-2', 5, 5, 45);
select pg_temp.expect_count($$select 1 from public.race_steps$$, 16,
  'mid-card: all 8 players on both cards (0 where they skipped one)');
select pg_temp.expect_count($$select 1 from public.race_steps r join public.profiles p on p.id = r.user_id
  where r.event_id = 'rc-1' and (p.display_name, r.place, r.position, r.tied) in
  (('rc_1', 1, 1, false), ('rc_3', 2, 2, true), ('rc_2', 2, 3, true), ('rc_7', 8, 8, false))$$, 4,
  'equal totals share a place; the line order breaks the tie by right picks; skipping counts as 0');
select pg_temp.expect_count($$select 1 from public.race_steps r join public.profiles p on p.id = r.user_id
  where r.event_id = 'rc-2' and (p.display_name, r.total, r.gained, r.position) in
  (('rc_2', 90, 50, 1), ('rc_1', 60, 0, 2), ('rc_7', 45, 45, 3))$$, 3,
  'running totals after the second card');

set role anon;
select pg_temp.expect_count($$select distinct display_name from public.race_board()$$, 6,
  'signed out: the top five at the latest card and the model');
select pg_temp.expect_count($$select 1 from public.race_board() where display_name = 'the_model'$$, 2,
  'the model on both cards, though it is not in the top five');
select pg_temp.expect_count($$select distinct display_name from public.race_board('rc_6')$$, 7,
  'asking as a player below the top five adds their line');
select pg_temp.expect_count($$select 1 from public.race_board() where players = 8$$, 12,
  'every row says how many players the board ranks');
select pg_temp.expect_count($$select 1 from public.race_board() where live = (event_id = 'rc-2')$$, 12,
  'the card being fought is marked live, the finished one not');
reset role;
-- A correction moves the race too.
update public.scores set points = 100 where user_id = '00000000-0000-0000-0000-000000000807' and event_id = 'rc-2';
set role anon;
select pg_temp.expect_count($$select 1 from public.race_board() where display_name = 'rc_7' and event_id = 'rc-2' and position = 1$$, 1,
  'a changed score redraws the race');
reset role;
rollback;

\echo 'All race tests passed.'
