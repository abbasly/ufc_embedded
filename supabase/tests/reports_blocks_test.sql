-- Reporting and blocking players: reports reach only the admin, blocks stay private and stop
-- friendships, and only the admin can rename. Run with supabase/tests/run.sh.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\ir helpers.sql

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000ff01'),
  ('00000000-0000-0000-0000-00000000ff02'),
  ('00000000-0000-0000-0000-00000000ff03');
insert into public.profiles (id, display_name) values
  ('00000000-0000-0000-0000-00000000ff01', 'rb_alice'),
  ('00000000-0000-0000-0000-00000000ff02', 'rb_bob'),
  ('00000000-0000-0000-0000-00000000ff03', 'rb_owner');
insert into public.admins (user_id) values ('00000000-0000-0000-0000-00000000ff03');

set role authenticated;

-- Alice reports Bob, twice for the same reason (one report), once for another.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ff01';
select public.report_player('00000000-0000-0000-0000-00000000ff02', 'offensive_name', 'rude name');
select public.report_player('00000000-0000-0000-0000-00000000ff02', 'offensive_name');
select public.report_player('00000000-0000-0000-0000-00000000ff02', 'spam');
select pg_temp.refused($$select public.report_player('00000000-0000-0000-0000-00000000ff01', 'spam')$$, 'reporting yourself');
select pg_temp.refused($$select public.report_player('00000000-0000-0000-0000-00000000ff02', 'boring')$$, 'an unknown reason');
select pg_temp.refused($$select * from public.player_reports$$, 'reading reports directly');
select pg_temp.refused($$select * from public.admin_reports()$$, 'a player listing reports');
select pg_temp.refused($$select public.admin_rename_player('00000000-0000-0000-0000-00000000ff02')$$, 'a player renaming someone');

-- Bob and Alice are friends; Alice blocks Bob: the friendship ends, and no new request either way.
select public.friend_request('00000000-0000-0000-0000-00000000ff02');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ff02';
select public.friend_accept('00000000-0000-0000-0000-00000000ff01');
select pg_temp.expect_count($$select 1 from public.friendships where status = 'accepted'$$, 1, 'friends before the block');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ff01';
select public.block_player('00000000-0000-0000-0000-00000000ff02');
select pg_temp.expect_count($$select 1 from public.friendships$$, 0, 'the block ends the friendship');
select pg_temp.expect_count($$select * from public.my_blocks()$$, 1, 'Alice sees her block');
select pg_temp.refused($$select public.friend_request('00000000-0000-0000-0000-00000000ff02')$$, 'asking a blocked player');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ff02';
select pg_temp.refused($$select public.friend_request('00000000-0000-0000-0000-00000000ff01')$$, 'asking someone who blocked you');
select pg_temp.expect_count($$select * from public.my_blocks()$$, 0, 'Bob doesn''t see who blocked him');
select pg_temp.refused($$select * from public.player_blocks$$, 'reading blocks directly');

-- Unblocking lets requests through again.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ff01';
select public.unblock_player('00000000-0000-0000-0000-00000000ff02');
select public.friend_request('00000000-0000-0000-0000-00000000ff02');
select pg_temp.expect_count($$select 1 from public.friendships$$, 1, 'a request after unblocking');

-- The admin sees both open reports, renames Bob, and that closes them.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ff03';
select pg_temp.expect_count($$select * from public.admin_reports()$$, 2, 'the admin sees the open reports');
select public.admin_rename_player('00000000-0000-0000-0000-00000000ff02');
select pg_temp.expect_count($$select * from public.admin_reports()$$, 0, 'renaming closes them');
select pg_temp.expect_count($$select 1 from public.profiles where display_name = 'player_00000000'$$, 1, 'the neutral name');
reset role;

\o
\echo All report and block tests passed.
