-- Fix: admin_pick_random drew one method for all of a player's fights (the random number sat in
-- an uncorrelated lateral subquery, which Postgres computes once). Now each fight draws its own,
-- in the select list: one random() per row, bucketed at about the UFC's rates.
create or replace function public.admin_pick_random(player uuid, event text)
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
    -- 0: decision (half), 1: KO/TKO (a third), 2: submission (a sixth)
    (array['DEC', 'KO/TKO', 'SUB'])[width_bucket(random(), array[0.5, 0.83]::float8[]) + 1]
  from public.bouts b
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
