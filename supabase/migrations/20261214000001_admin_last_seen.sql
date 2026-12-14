-- "Last seen" in the admin panel from activity, not just logins. auth.users.last_sign_in_at
-- only moves when someone logs in again, and most players stay logged in for weeks; their
-- session is refreshed about hourly while the site is open (auth.sessions). Last seen is the
-- later of the two (a logged-out player has no session left: their last login it is).

create function public.last_seen(player uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    (select last_sign_in_at from auth.users where id = player),
    (select max(greatest(s.refreshed_at at time zone 'utc', s.updated_at)) from auth.sessions s where s.user_id = player)
  );
$$;
revoke all on function public.last_seen(uuid) from public, anon, authenticated;

create or replace function public.admin_overview()
returns table (metric text, value bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
    select 'accounts', count(*) from auth.users
    union all select 'with a display name', count(*) from public.profiles
    union all select 'new today', count(*) from auth.users where created_at > now() - interval '1 day'
    union all select 'new this week', count(*) from auth.users where created_at > now() - interval '7 days'
    union all select 'seen this week', count(*) from auth.users u where public.last_seen(u.id) > now() - interval '7 days'
    union all select 'players with a pick', count(distinct user_id) from public.picks
    union all select 'picks', count(*) from public.picks
    union all select 'leagues', count(*) from public.leagues
    union all select 'friendships', count(*) from public.friendships where status = 'accepted'
    union all select 'cards scored', count(*) from public.events where scored_at is not null
    union all select 'results emails sent', count(*) from public.results_email_notices
    union all select 'friend-request emails sent', count(*) from public.friend_request_notices;
end;
$$;

-- The column keeps its name (last_sign_in_at) so the site reads it as before; it's last seen now.
create or replace function public.admin_users()
returns table (
  user_id uuid, display_name text, email text, provider text, created_at timestamptz,
  last_sign_in_at timestamptz, picks bigint, points bigint, leagues bigint, friends bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
    select u.id, p.display_name, u.email::text,
           coalesce(u.raw_app_meta_data ->> 'provider', 'email'),
           u.created_at, public.last_seen(u.id),
           (select count(*) from public.picks k where k.user_id = u.id),
           (select coalesce(sum(s.points), 0)::bigint from public.scores s where s.user_id = u.id),
           (select count(*) from public.league_members m where m.user_id = u.id),
           (select count(*) from public.friendships f where f.status = 'accepted' and u.id in (f.requester, f.addressee))
    from auth.users u
    left join public.profiles p on p.id = u.id
    order by u.created_at desc;
end;
$$;
