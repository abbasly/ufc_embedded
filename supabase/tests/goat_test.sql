-- The GOAT vote: one vote per player, changeable; totals public, votes private. Run with
-- supabase/tests/run.sh.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\ir helpers.sql

-- The real votes alone first (the starting numbers are checked at the end).
create temp table starters as select * from public.goat_starter_votes;
truncate public.goat_starter_votes;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000006001'),
  ('00000000-0000-0000-0000-000000006002'),
  ('00000000-0000-0000-0000-000000006003');
insert into public.profiles (id, display_name) values
  ('00000000-0000-0000-0000-000000006001', 'goat_a'),
  ('00000000-0000-0000-0000-000000006002', 'goat_b');

create function pg_temp.expect(actual text, expected text, what text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception 'TEST FAILED: % (got %, expected %)', what, actual, expected; end if;
end $$;
grant execute on function pg_temp.expect(text, text, text) to anon, authenticated;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000006001';
select public.goat_vote('jon-jones');
select public.goat_vote('georges-st-pierre'); -- a change of mind: still one vote
select pg_temp.expect(public.my_goat_vote(), 'georges-st-pierre', 'your vote, changed');
select pg_temp.refused($$select 1 from public.goat_votes$$, 'reading the votes directly');
select pg_temp.refused($$insert into public.goat_votes (voter, fighter) values ('00000000-0000-0000-0000-000000006002', 'x')$$, 'voting for someone else');
select pg_temp.refused($$select public.goat_vote('Robert''); drop table x;--')$$, 'a fighter id that is not one');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000006002';
select pg_temp.expect(public.my_goat_vote(), null, 'someone else''s vote is not yours');
select public.goat_vote('jon-jones');

-- Signed in but no profile yet: no vote.
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000006003';
select pg_temp.refused($$select public.goat_vote('jon-jones')$$, 'voting without a profile');
reset role;

set role anon;
set request.jwt.claim.sub = '';
select pg_temp.expect_count($$select * from public.goat_results(5)$$, 2, 'everyone sees the standings');
select pg_temp.expect((select total::text from public.goat_results(5) limit 1), '2', 'the total');
select pg_temp.refused($$select public.goat_vote('jon-jones')$$, 'a visitor voting');
select pg_temp.refused($$select public.my_goat_vote()$$, 'a visitor asking for their vote');
reset role;

-- The starting numbers are added to the real votes.
insert into public.goat_starter_votes select * from starters;
select pg_temp.expect((select votes::text from public.goat_results(5) where fighter = 'jon-jones'), '46', 'starting votes plus a real one');
select pg_temp.expect((select total::text from public.goat_results(5) limit 1), '165', 'the total with the starting votes');
truncate public.goat_starter_votes;

-- Taking a vote back, and a deleted account's vote going with it.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000006001';
select public.goat_vote(null);
select pg_temp.expect(public.my_goat_vote(), null, 'vote taken back');
reset role;
delete from public.profiles where id = '00000000-0000-0000-0000-000000006002';
select pg_temp.expect_count($$select 1 from public.goat_votes$$, 0, 'a deleted player''s vote is gone');

\o
\echo All GOAT vote tests passed.
