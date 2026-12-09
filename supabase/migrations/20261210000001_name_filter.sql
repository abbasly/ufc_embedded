-- Offensive usernames and league names are refused by the database itself, so the check can't
-- be skipped by calling the backend directly; the site shows the refusal as "That name isn't
-- allowed" (web/src/backend/supabase.ts).
--
-- The words live in name_filter_words, loaded by hand, not in this repo: nobody can read the
-- table, not even signed-in players; only the check below uses it.
--
-- How a name is read: lower case, the usual digit and symbol swaps undone ("b4dw0rd" -> "badword"),
-- then looked at two ways:
-- - squashed: all its letters run together ("b_a_d" -> "bad"), searched for the words marked
--   `anywhere` (strong enough to block inside any name, and in no real fighter's name);
-- - its words (split at anything that isn't a letter or digit), each compared whole with the
--   other words (too short or too common inside real names to search for: "Hancock", "therapist").
-- Each also with repeated letters squeezed ("baaad"), for words without double letters of their
-- own. No filter catches everything: what slips through is for reports and the admin's rename.

create table public.name_filter_words (
  word text primary key check (word ~ '^[a-z]+$'),
  anywhere boolean not null
);
alter table public.name_filter_words enable row level security; -- no policies: nobody reads it
revoke all on public.name_filter_words from public, anon, authenticated;

create function public.is_offensive_name(name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  plain text := translate(lower(name), '0134578@$!|', 'oieastbasii');
  squashed text := regexp_replace(plain, '[^a-z]', '', 'g');
  squeezed text := regexp_replace(squashed, '(.)\1+', '\1', 'g');
begin
  if exists (
    select 1 from public.name_filter_words w
    where w.anywhere
      and (position(w.word in squashed) > 0 or (w.word !~ '(.)\1' and position(w.word in squeezed) > 0))
  ) then
    return true;
  end if;
  return exists (
    select 1
    from regexp_split_to_table(plain, '[^a-z0-9]+') as part
    join public.name_filter_words w
      on not w.anywhere
     and (part = w.word or (w.word !~ '(.)\1' and regexp_replace(part, '(.)\1+', '\1', 'g') = w.word))
    where part <> ''
  );
end $$;
revoke all on function public.is_offensive_name(text) from public, anon, authenticated;

-- Refuses an offensive name as a check violation named "..._not_offensive". The trigger's
-- argument is the name's column.
create function public.refuse_offensive_name() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  name text := to_jsonb(new) ->> tg_argv[0];
begin
  if public.is_offensive_name(name) then
    raise exception '%_name_not_offensive: that name isn''t allowed', tg_table_name
      using errcode = 'check_violation', constraint = tg_table_name || '_name_not_offensive';
  end if;
  return new;
end $$;
revoke all on function public.refuse_offensive_name() from public, anon, authenticated;

create trigger profiles_name_not_offensive
  before insert or update of display_name on public.profiles
  for each row execute function public.refuse_offensive_name('display_name');
create trigger leagues_name_not_offensive
  before insert or update of name on public.leagues
  for each row execute function public.refuse_offensive_name('name');
