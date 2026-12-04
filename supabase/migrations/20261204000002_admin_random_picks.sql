-- Admin tool: fill a player's missing picks on a card at random. The winner is a coin flip; the
-- method is drawn at roughly the UFC's rates (about half decisions, a third KO/TKO, a sixth
-- submissions). Like admin_pick: never overwrites a pick the player made, refuses once the card
-- has locked, logs what it did, and returns how many picks it added.
create function public.admin_pick_random(player uuid, event text)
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
  insert into public.picks (user_id, bout_id, winner, method)
  select player, b.id,
    case when random() < 0.5 then b.fighter_a else b.fighter_b end,
    case when r.m < 0.5 then 'DEC' when r.m < 0.83 then 'KO/TKO' else 'SUB' end
  from public.bouts b
  cross join lateral (select random() as m) r
  where b.event_id = event
  on conflict (user_id, bout_id) do nothing;
  get diagnostics added = row_count;
  if added > 0 then
    select pr.display_name into who from public.profiles pr where pr.id = player;
    insert into public.pickem_log (kind, event_id, detail)
    values ('admin pick', event,
      format('%s random pick%s for %s', added, case when added = 1 then '' else 's' end, coalesce(who, player::text)));
  end if;
  return added;
end;
$$;

revoke all on function public.admin_pick_random(uuid, text) from public, anon;
grant execute on function public.admin_pick_random(uuid, text) to authenticated;
