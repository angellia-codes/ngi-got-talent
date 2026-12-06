-- Act music self-test.
--
-- Run against the project (Supabase SQL editor, or the MCP execute_sql tool).
-- Silence means it passed: every check below raises a REGRESSION exception if
-- the database behaved differently.
--
-- Touches no performance: it borrows the reference code of any existing act,
-- so unlike the registration and admin tests it consumes nothing from
-- performance_reference_seq. It restores the audio columns to whatever it
-- found. While it runs, a connected /stage?sound=1 will briefly react.
--
-- Takes about a second: the wrong-PIN check pays check_pin's deliberate
-- anti-guessing delay.

do $$
declare
  v_pin   text;
  v_code  text;
  v_saved event_settings;
  v_row   event_settings;
begin
  select value into v_pin from private.app_secrets where key = 'admin_pin';
  select reference_code into v_code from performances order by created_at limit 1;
  select * into v_saved from event_settings where id = 1;

  if v_pin is null or v_code is null then
    raise exception 'Seed data missing — needs the admin PIN and at least one registration';
  end if;

  ---------------------------------------------------------------------- PINs

  begin
    perform admin_audio('definitely-not-the-pin', 'playing', v_code, 0);
    raise exception 'REGRESSION: admin_audio accepted a wrong PIN';
  exception when others then
    if sqlerrm like 'REGRESSION%' then raise; end if;
  end;

  ---------------------------------------------------------------- validation

  begin
    perform admin_audio(v_pin, 'playing', 'GT-999', 0);
    raise exception 'REGRESSION: admin_audio played an act code that does not exist';
  exception when others then
    if sqlerrm like 'REGRESSION%' then raise; end if;
  end;

  begin
    perform admin_audio(v_pin, 'playing', null, 0);
    raise exception 'REGRESSION: admin_audio played with no act code';
  exception when others then
    if sqlerrm like 'REGRESSION%' then raise; end if;
  end;

  begin
    perform admin_audio(v_pin, 'playing', v_code, -1);
    raise exception 'REGRESSION: admin_audio accepted a negative position';
  exception when others then
    if sqlerrm like 'REGRESSION%' then raise; end if;
  end;

  ------------------------------------------------------------------- writes

  perform admin_audio(v_pin, 'playing', v_code, 12.5);
  select * into v_row from event_settings where id = 1;
  if v_row.audio_code is distinct from v_code
     or v_row.audio_state <> 'playing'
     or v_row.audio_position <> 12.5
     or v_row.audio_changed_at < now() - interval '5 seconds' then
    raise exception 'REGRESSION: playing did not store code, state, position and time';
  end if;

  perform admin_audio(v_pin, 'paused', v_code, 40);
  select * into v_row from event_settings where id = 1;
  if v_row.audio_code is distinct from v_code or v_row.audio_state <> 'paused' or v_row.audio_position <> 40 then
    raise exception 'REGRESSION: paused did not keep the code and store the position';
  end if;

  perform admin_audio(v_pin, 'stopped', v_code, 99);
  select * into v_row from event_settings where id = 1;
  if v_row.audio_code is not null or v_row.audio_state <> 'stopped' or v_row.audio_position <> 0 then
    raise exception 'REGRESSION: stopped did not clear the code and position';
  end if;

  ------------------------------------------------------------------- grants

  if has_table_privilege('anon', 'event_settings', 'UPDATE') then
    raise exception 'REGRESSION: anon can update event_settings directly';
  end if;

  ------------------------------------------------------------------ cleanup

  update event_settings
  set audio_code = v_saved.audio_code,
      audio_state = v_saved.audio_state,
      audio_position = v_saved.audio_position,
      audio_changed_at = v_saved.audio_changed_at
  where id = 1;

  raise notice 'audio_rules_test: all checks passed';
end $$;
