-- Per-judge PIN self-test.
--
-- Run against the project (Supabase SQL editor, or the MCP execute_sql tool).
-- Silence means it passed: every check below raises a REGRESSION exception if
-- the database behaved differently.
--
-- Safe during an event: it never puts an act on stage and never writes scores.
-- The submit check uses a random act id, so judge_submit_scores raises at the
-- ownership check before it looks the act up. Each wrong-PIN check pays
-- check_pin's deliberate delay, so it takes a few seconds.

do $$
declare
  v_slot1 uuid; v_slot2 uuid; v_slot3 uuid;
  v_pin1  text; v_pin2  text; v_pin3  text;
  v_got   uuid;
begin
  select id into v_slot1 from judge_slots where slot_number = 1;
  select id into v_slot2 from judge_slots where slot_number = 2;
  select id into v_slot3 from judge_slots where slot_number = 3;
  select pin into v_pin1 from private.judge_slot_pins where judge_slot_id = v_slot1;
  select pin into v_pin2 from private.judge_slot_pins where judge_slot_id = v_slot2;
  select pin into v_pin3 from private.judge_slot_pins where judge_slot_id = v_slot3;

  if v_pin1 is null or v_pin2 is null or v_pin3 is null then
    raise exception 'REGRESSION: judge slots 1-3 do not all have a PIN';
  end if;

  ---------------------------------------------------------- PIN -> own slot
  if private.judge_slot_for_pin(v_pin1) is distinct from v_slot1
     or private.judge_slot_for_pin(v_pin2) is distinct from v_slot2
     or private.judge_slot_for_pin(v_pin3) is distinct from v_slot3 then
    raise exception 'REGRESSION: a judge PIN does not map to its own slot';
  end if;

  if private.judge_slot_for_pin('  ' || v_pin1 || ' ') is distinct from v_slot1 then
    raise exception 'REGRESSION: a padded judge PIN was not trimmed';
  end if;

  ------------------------------------------------------------- verify_pin
  if not (verify_pin(v_pin1, 'judge') and verify_pin(v_pin2, 'judge') and verify_pin(v_pin3, 'judge')) then
    raise exception 'REGRESSION: a judge PIN failed verify_pin';
  end if;

  if '1234' in (v_pin1, v_pin2, v_pin3) then
    raise exception 'REGRESSION: a judge PIN reuses the retired shared PIN 1234';
  end if;

  if verify_pin('1234', 'judge') then
    raise exception 'REGRESSION: the retired shared judge PIN still unlocks';
  end if;

  ---------------------------------------------------------- judge_my_slot
  v_got := judge_my_slot(v_pin2);
  if v_got is distinct from v_slot2 then
    raise exception 'REGRESSION: judge_my_slot returned the wrong slot';
  end if;

  begin
    perform judge_my_slot('nope');
    raise exception 'REGRESSION: judge_my_slot accepted a bad PIN';
  exception when others then
    if sqlerrm <> 'Incorrect PIN' then raise; end if;
  end;

  ------------------------------------------------------------- ownership
  begin
    perform judge_submit_scores(v_pin1, gen_random_uuid(), v_slot2, '{}'::jsonb);
    raise exception 'REGRESSION: judge 1 was allowed to score as judge 2';
  exception when others then
    if sqlerrm <> 'That judge slot is not yours' then raise; end if;
  end;

  ------------------------------------------------------------ uniqueness
  begin
    update private.judge_slot_pins set pin = v_pin1 where judge_slot_id = v_slot2;
    raise exception 'REGRESSION: two judges were allowed the same PIN';
  exception when unique_violation then
    null;
  end;
end;
$$;
