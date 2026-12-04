-- Admin tools: picking for a player who can't get to it, and a guard for the pick reminder.
-- Like every admin function, both check require_admin() first and refuse anyone else.

-- A player's picks on a card, for the admin panel: every bout in running order, their pick (if
-- any) and the model's pick next to it.
create function public.admin_card_picks(player uuid, event text)
returns table (
  bout_id text, bout_position int, segment text, fighter_a text, fighter_b text, a_name text,
  b_name text, winner text, method text, model_winner text, model_method text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
    select b.id, b.position::int, b.segment, b.fighter_a, b.fighter_b, b.a_name, b.b_name,
      p.winner, p.method, m.winner, m.method
    from public.bouts b
    left join public.picks p on p.bout_id = b.id and p.user_id = player
    left join public.picks m on m.bout_id = b.id
      and m.user_id = (select pr.id from public.profiles pr where pr.display_name = 'the_model')
    where b.event_id = event
    order by b.position;
end;
$$;

-- Fill a player's missing picks on a card. With ``pick_winner``: that pick on ``bout`` (one of
-- its two fighters). Without: the model's pick, on ``bout`` or (``bout`` null) on every bout
-- they haven't picked. Never overwrites a pick the player made, refuses once the card has
-- locked, and logs what it did. Returns how many picks it added.
create function public.admin_pick(
  player uuid, event text, bout text default null, pick_winner text default null,
  pick_method text default null
)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  added int;
  locked boolean;
  who text;
begin
  perform public.require_admin();
  select now() >= e.locks_at into locked from public.events e where e.id = event;
  if locked is null then
    raise exception 'no such card' using errcode = '22023';
  end if;
  if locked then
    raise exception 'picks on this card have closed' using errcode = '42501';
  end if;
  if pick_winner is not null then
    insert into public.picks (user_id, bout_id, winner, method)
    select player, b.id, pick_winner, pick_method
    from public.bouts b
    where b.id = bout and b.event_id = event and pick_winner in (b.fighter_a, b.fighter_b)
    on conflict (user_id, bout_id) do nothing;
  else
    insert into public.picks (user_id, bout_id, winner, method)
    select player, m.bout_id, m.winner, m.method
    from public.picks m
    join public.bouts b on b.id = m.bout_id
    where m.user_id = (select pr.id from public.profiles pr where pr.display_name = 'the_model')
      and b.event_id = event and (bout is null or b.id = bout)
    on conflict (user_id, bout_id) do nothing;
  end if;
  get diagnostics added = row_count;
  if added > 0 then
    select pr.display_name into who from public.profiles pr where pr.id = player;
    insert into public.pickem_log (kind, event_id, detail)
    values ('admin pick', event,
      format('%s pick%s for %s', added, case when added = 1 then '' else 's' end, coalesce(who, player::text)));
  end if;
  return added;
end;
$$;

revoke all on function public.admin_card_picks(uuid, text), public.admin_pick(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.admin_card_picks(uuid, text), public.admin_pick(uuid, text, text, text, text)
  to authenticated;

-- Each card's pick reminder, once sent: the pick-reminder Edge Function refuses a second send for
-- the same card, so a double click (or a rerun) can't email everyone twice. Only the function
-- (service role) reads and writes it.
create table public.reminder_sends (
  event_id text primary key references public.events (id) on delete cascade,
  sent_at timestamptz not null default now(),
  recipients int not null
);
alter table public.reminder_sends enable row level security;
revoke all on public.reminder_sends from anon, authenticated;

-- The one reminder sent before this guard existed (UFC Fight Night, 5 December 2026: 20 players).
insert into public.reminder_sends (event_id, sent_at, recipients)
select id, '2026-12-02 18:00:00+00', 20 from public.events where id = '2026-12-05-ufc-fight-night'
on conflict do nothing;
