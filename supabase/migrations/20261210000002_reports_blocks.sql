-- Reporting and blocking players (App Store guideline 1.2 asks both of anything with names others
-- see). A report goes to the admin's list, where the admin can give the player a neutral name
-- or dismiss it. A block is private to the one blocking: no friendship or friend request either
-- way, and the site shows them as "Blocked player" to the blocker (web/src/backend/supabase.ts).
-- Rows are only written through the functions below.

-- Reports.
create table public.player_reports (
  id bigint generated always as identity primary key,
  reporter uuid not null references public.profiles (id) on delete cascade,
  reported uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('offensive_name', 'cheating', 'spam', 'other')),
  note text check (char_length(note) <= 500),
  reported_name text not null, -- their name when reported: it may change before the admin looks
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (reporter <> reported)
);
-- One open report per player, reporter and reason: reporting again changes nothing.
create unique index player_reports_open on public.player_reports (reporter, reported, reason) where resolved_at is null;
alter table public.player_reports enable row level security; -- no policies: functions only
revoke all on public.player_reports from anon, authenticated;

create function public.report_player(player uuid, reason text, note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if (select count(*) from public.player_reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'too many reports today' using errcode = '23514';
  end if;
  insert into public.player_reports (reporter, reported, reason, note, reported_name)
    select auth.uid(), p.id, reason, nullif(btrim(note), ''), p.display_name
    from public.profiles p where p.id = player
    on conflict do nothing;
end;
$$;
revoke all on function public.report_player(uuid, text, text) from public, anon;

-- Blocks.
create table public.player_blocks (
  blocker uuid not null references public.profiles (id) on delete cascade,
  blocked uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index player_blocks_blocked on public.player_blocks (blocked);
alter table public.player_blocks enable row level security;
revoke all on public.player_blocks from anon, authenticated;

-- Block a player: also ends any friendship or open request between you.
create function public.block_player(player uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  insert into public.player_blocks (blocker, blocked) values (auth.uid(), player) on conflict do nothing;
  delete from public.friendships
    where (requester = auth.uid() and addressee = player) or (requester = player and addressee = auth.uid());
end;
$$;
revoke all on function public.block_player(uuid) from public, anon;

create function public.unblock_player(player uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.player_blocks where blocker = auth.uid() and blocked = player;
$$;
revoke all on function public.unblock_player(uuid) from public, anon;

-- The players you've blocked, with their names now.
create function public.my_blocks()
returns table (user_id uuid, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name
  from public.player_blocks b join public.profiles p on p.id = b.blocked
  where b.blocker = auth.uid()
  order by p.display_name;
$$;
revoke all on function public.my_blocks() from public, anon;

-- No friend requests across a block, either way.
create function public.refuse_blocked_friendship()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.player_blocks
    where (blocker = new.requester and blocked = new.addressee) or (blocker = new.addressee and blocked = new.requester)
  ) then
    raise exception 'you can''t add this player' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.refuse_blocked_friendship() from public, anon, authenticated;
create trigger friendships_not_blocked
  before insert on public.friendships
  for each row execute function public.refuse_blocked_friendship();

-- The admin's side: open reports, newest first, with the player's name now and how many open
-- reports they have.
create function public.admin_reports()
returns table (
  id bigint, created_at timestamptz, reason text, note text, player uuid, player_name text,
  reported_name text, reporter_name text, open_reports bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
    select r.id, r.created_at, r.reason, r.note, r.reported, p.display_name, r.reported_name, q.display_name,
           count(*) over (partition by r.reported)
    from public.player_reports r
    join public.profiles p on p.id = r.reported
    join public.profiles q on q.id = r.reporter
    where r.resolved_at is null
    order by r.created_at desc;
end;
$$;

-- Dismiss a report.
create function public.admin_resolve_report(report bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  update public.player_reports set resolved_at = now() where id = report and resolved_at is null;
end;
$$;

-- Give a player a neutral name ("player_" and a bit of their id; they can pick a new one), and
-- close their open reports.
create function public.admin_rename_player(player uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  neutral text := 'player_' || substr(replace(player::text, '-', ''), 1, 8);
begin
  perform public.require_admin();
  update public.profiles set display_name = neutral where id = player;
  update public.player_reports set resolved_at = now() where reported = player and resolved_at is null;
  insert into public.pickem_log (kind, detail) values ('admin', 'renamed a reported player to ' || neutral);
  return neutral;
end;
$$;
