-- The admin sees picks like a friend: who has picked before the lock, whom after it. Run with
-- supabase/tests/run.sh.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000ae01'),
  ('00000000-0000-0000-0000-00000000ae02'),
  ('00000000-0000-0000-0000-00000000ae03');
insert into public.profiles (id, display_name) values
  ('00000000-0000-0000-0000-00000000ae01', 'ap_owner'),
  ('00000000-0000-0000-0000-00000000ae02', 'ap_dan'),
  ('00000000-0000-0000-0000-00000000ae03', 'ap_eve');
insert into public.admins (user_id) values ('00000000-0000-0000-0000-00000000ae01');
insert into public.events (id, name, starts_on, locks_at) values
  ('ap', 'Admin card', current_date + 7, now() + interval '7 days');
insert into public.bouts (id, event_id, position, fighter_a, fighter_b, a_name, b_name) values
  ('ap:x:y', 'ap', 1, 'x', 'y', 'X', 'Y');
insert into public.picks (user_id, bout_id, winner) values
  ('00000000-0000-0000-0000-00000000ae02', 'ap:x:y', 'x');

\ir helpers.sql

set role authenticated;

-- Before the lock: the admin sees that Dan picked, not whom; Eve (a stranger) sees neither.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ae01';
select pg_temp.expect_count($$select 1 from public.mates_who_picked('ap') where display_name = 'ap_dan'$$, 1, 'the admin seeing that Dan picked');
select pg_temp.expect_count($$select 1 from public.picks where bout_id = 'ap:x:y'$$, 0, 'the admin seeing a pick before the lock');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ae03';
select pg_temp.expect_count($$select 1 from public.mates_who_picked('ap')$$, 0, 'a stranger seeing who picked');

-- After the lock: the admin sees Dan's pick; Eve still doesn't.
reset role;
update public.events set locks_at = now() - interval '1 minute' where id = 'ap';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ae01';
select pg_temp.expect_count($$select 1 from public.picks where bout_id = 'ap:x:y'$$, 1, 'the admin seeing a pick after the lock');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ae03';
select pg_temp.expect_count($$select 1 from public.picks where bout_id = 'ap:x:y'$$, 0, 'a stranger seeing a pick after the lock');
reset role;

\o
\echo All admin pick tests passed.
