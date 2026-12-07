-- Per-judge PINs (docs/superpowers/specs/2026-12-07-per-judge-pins-design.md).
--
-- Each judge slot gets its own PIN, and that PIN scores only for that slot. The
-- shared judge PIN is retired. PIN VALUES ARE NOT IN THIS FILE: the repo is
-- public, so they are inserted by a one-off SQL statement at deploy time.

create table private.judge_slot_pins (
  judge_slot_id uuid primary key references judge_slots (id) on delete cascade,
  pin text not null unique
);

revoke all on private.judge_slot_pins from anon, authenticated;

-- The slot a PIN belongs to, active or not: an inactive slot should read as
-- "your number isn't active", not as a wrong PIN. Same trim and anti-guessing
-- delay as check_pin.
create or replace function private.judge_slot_for_pin(p_pin text)
returns uuid
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_slot uuid;
begin
  select judge_slot_id into v_slot
  from private.judge_slot_pins
  where pin = btrim(coalesce(p_pin, ''));

  if v_slot is null then
    perform pg_sleep(0.6);
  end if;
  return v_slot;
end;
$$;

-- Judge role now means "any judge slot PIN". The admin branch is the original
-- body, unchanged.
create or replace function private.check_pin(p_pin text, p_role text)
returns boolean
language plpgsql
security definer
set search_path = public, private
as $$
declare
  expected text;
begin
  if p_role = 'judge' then
    return private.judge_slot_for_pin(p_pin) is not null;
  end if;

  select value into expected
  from private.app_secrets
  where key = p_role || '_pin';

  if expected is not null and btrim(expected) = btrim(coalesce(p_pin, '')) then
    return true;
  end if;

  perform pg_sleep(0.6);
  return false;
end;
$$;

-- Tells the judge screen which slot its PIN belongs to.
create or replace function judge_my_slot(p_pin text)
returns uuid
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_slot uuid;
begin
  v_slot := private.judge_slot_for_pin(p_pin);
  if v_slot is null then
    raise exception 'Incorrect PIN';
  end if;
  return v_slot;
end;
$$;

-- Same body as the judge_functions migration, plus the ownership check.
create or replace function judge_submit_scores(
  p_pin text,
  p_performance_id uuid,
  p_judge_slot_id uuid,
  p_points jsonb
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_status   performance_status;
  v_active   int;
  v_supplied int;
  v_bad      text;
begin
  perform private.require_judge(p_pin);

  -- Per-judge PINs: a PIN scores only for its own slot, so Judge 1 cannot
  -- submit as Judge 2 by editing the request. Checked before the act lookup so
  -- the self-test can exercise it without putting an act on stage.
  if private.judge_slot_for_pin(p_pin) is distinct from p_judge_slot_id then
    raise exception 'That judge slot is not yours';
  end if;

  select status into v_status from performances where id = p_performance_id;
  if v_status is null then
    raise exception 'No such act';
  end if;

  -- Scoring is for whatever Admin has on stage. Once the act is closed out the
  -- rubric is history, and a late submit would silently change a settled
  -- average.
  if v_status <> 'on_stage' then
    raise exception 'That act is not on stage';
  end if;

  if not exists (
    select 1 from judge_slots where id = p_judge_slot_id and is_active
  ) then
    raise exception 'That judge slot is not active';
  end if;

  -- The submit lock. Cleared only by admin_unlock_scores, so a judge cannot
  -- quietly revise a score after seeing where the act landed.
  if exists (
    select 1 from scores
    where performance_id = p_performance_id
      and judge_slot_id = p_judge_slot_id
      and locked_at is not null
  ) then
    raise exception 'Those scores are already submitted — ask the admin to unlock them';
  end if;

  if p_points is null or jsonb_typeof(p_points) <> 'object' then
    raise exception 'Please score every criterion';
  end if;

  -- Exactly one entry per active criterion: a missing one would leave a partial
  -- rubric locked, and an unknown key means the form is scoring something this
  -- event does not use.
  select count(*) into v_active from criteria where is_active;
  select count(*) into v_supplied
  from jsonb_each(p_points) e
  join criteria c on c.id::text = e.key and c.is_active;

  if v_supplied <> v_active or v_supplied <> (select count(*) from jsonb_each(p_points)) then
    raise exception 'Please score every criterion';
  end if;

  -- Whole numbers only, and checked before anything is cast: a text or decimal
  -- value would raise a cast error from inside a WHERE clause otherwise, since
  -- SQL does not promise the typeof test is evaluated first.
  if exists (
    select 1 from jsonb_each(p_points) e
    where jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}') !~ '^\d+$'
  ) then
    raise exception 'Every score must be a whole number';
  end if;

  select c.name into v_bad
  from jsonb_each(p_points) e
  join criteria c on c.id::text = e.key
  where (e.value #>> '{}')::int > c.max_points
  limit 1;

  if v_bad is not null then
    raise exception 'Score for % is above its maximum', v_bad;
  end if;

  insert into scores (performance_id, judge_slot_id, criterion_id, points, locked_at, updated_at)
  select p_performance_id, p_judge_slot_id, c.id, (e.value #>> '{}')::int, now(), now()
  from jsonb_each(p_points) e
  join criteria c on c.id::text = e.key
  on conflict (performance_id, judge_slot_id, criterion_id) do update
  set points = excluded.points,
      locked_at = excluded.locked_at,
      updated_at = excluded.updated_at;
end;
$$;

-- The shared judge PIN no longer unlocks anything.
delete from private.app_secrets where key = 'judge_pin';
