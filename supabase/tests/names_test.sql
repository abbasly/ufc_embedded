-- The name filter: offensive names are refused for players and leagues, ordinary ones not, and
-- nobody can read the words. The real words aren't in the repo, so made-up stand-ins: "badword"
-- (blocked anywhere) and "zap" (blocked as a whole word). Run with supabase/tests/run.sh.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\ir helpers.sql

insert into public.name_filter_words (word, anywhere) values ('badword', true), ('zap', false);
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000ee01');

-- Players.
select pg_temp.refused($$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000ee01', 'my_badword')$$, 'a blocked word inside a username');
select pg_temp.refused($$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000ee01', 'B.a.D.w.O.r.D')$$, 'a username spelt out with dots');
select pg_temp.refused($$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000ee01', 'b4dw0rd')$$, 'a username with digit swaps');
select pg_temp.refused($$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000ee01', 'baaadwoord')$$, 'a username with stretched letters');
select pg_temp.refused($$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000ee01', 'zap_fan')$$, 'a whole blocked word');
select pg_temp.refused($$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000ee01', 'zzzap.99')$$, 'a stretched whole word');
insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000ee01', 'zapata_fan');
update public.profiles set display_name = 'zapper' where id = '00000000-0000-0000-0000-00000000ee01';
select pg_temp.refused($$update public.profiles set display_name = 'badwords' where id = '00000000-0000-0000-0000-00000000ee01'$$, 'renaming to an offensive name');

-- Leagues.
select pg_temp.refused($$insert into public.leagues (name, owner_id) values ('Badword united', '00000000-0000-0000-0000-00000000ee01')$$, 'an offensive league name');
insert into public.leagues (name, owner_id) values ('The zapata league', '00000000-0000-0000-0000-00000000ee01');

-- The words stay hidden, also from players.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ee01';
select pg_temp.refused($$select * from public.name_filter_words$$, 'reading the words');
select pg_temp.refused($$select public.is_offensive_name('zap')$$, 'probing the check');
reset role;

\o
\echo All name filter tests passed.
