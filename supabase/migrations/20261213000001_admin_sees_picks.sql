-- The admin sees every player the way a friend does: whom they picked once a card has locked
-- (their past cards on their player page, and on each card), and who has picked before the lock.
-- Never what anyone picked before the lock.

create policy "the admin sees picks after the lock" on public.picks
  for select to authenticated
  using (not public.bout_is_open(bout_id) and public.is_admin());

create or replace function public.mates_who_picked(event text)
returns table (bout_id text, display_name text, avatar text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.bout_id, pr.display_name, pr.avatar
  from public.picks p
  join public.bouts b on b.id = p.bout_id
  join public.profiles pr on pr.id = p.user_id
  where b.event_id = event and p.user_id <> auth.uid()
    and (public.shares_league_with(p.user_id) or public.are_friends(p.user_id) or public.is_admin());
$$;
