-- Act music: Admin is the remote, the /stage?sound=1 laptop plays.
--
-- The audio state lives here rather than in a Realtime broadcast for two
-- reasons. Broadcast is open to anyone holding the public key, so anyone who
-- opened the registration page could send Stop mid-act; writes here go through
-- a PIN-checked function. And a stage laptop that refreshes or reconnects
-- re-reads this row and picks the track up at the right second.
--
-- Keyed by the act's reference code, not its id: /stage is anon and cannot
-- read not_started rows, and a sound check happens before an act is on stage.
-- The code itself reveals nothing.
--
-- event_settings is already publicly readable and in the realtime
-- publication, and anon already holds no write grant on it, so no RLS or
-- publication change is needed.

create type audio_state as enum ('stopped', 'playing', 'paused');

alter table event_settings
  add column audio_code text,
  add column audio_state audio_state not null default 'stopped',
  add column audio_position numeric not null default 0 check (audio_position >= 0),
  add column audio_changed_at timestamptz not null default now(),
  add constraint audio_code_matches_state
    check ((audio_state = 'stopped') = (audio_code is null));

-- stopped always clears the code and rewinds to 0, whatever the caller passes,
-- so the constraint above can never be tripped by a sloppy Stop.
create or replace function admin_audio(
  p_pin text,
  p_state audio_state,
  p_code text default null,
  p_position numeric default 0
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.require_admin(p_pin);

  if p_position is null or p_position < 0 then
    raise exception 'Position must be zero or more';
  end if;

  if p_state <> 'stopped'
     and not exists (select 1 from performances where reference_code = p_code) then
    raise exception 'Unknown act code';
  end if;

  update event_settings
  set audio_code       = case when p_state = 'stopped' then null else p_code end,
      audio_state      = p_state,
      audio_position   = case when p_state = 'stopped' then 0 else p_position end,
      audio_changed_at = now(),
      updated_at       = now()
  where id = 1;
end;
$$;
