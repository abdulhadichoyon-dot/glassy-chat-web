-- Enforce the voice-call lifecycle at the database boundary.
-- This preserves the RPC signature, SECURITY DEFINER setting, search_path, and existing grants.
create or replace function public.transition_voice_call(
  p_call_id uuid,
  p_status text,
  p_reason text default null
)
returns public.voice_calls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_call public.voice_calls;
  v_terminal_statuses constant text[] := array[
    'declined', 'busy', 'missed', 'cancelled', 'ended', 'failed'
  ];
  v_active_statuses constant text[] := array[
    'initiating', 'ringing', 'accepted', 'connecting', 'connected', 'reconnecting'
  ];
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_status is null or p_status not in (
    'accepted', 'connecting', 'connected', 'reconnecting',
    'declined', 'busy', 'missed', 'cancelled', 'ended', 'failed'
  ) then
    raise exception 'Invalid call state' using errcode = '22023';
  end if;

  select *
    into v_call
    from public.voice_calls
   where id = p_call_id
     and (caller_id = v_user or receiver_id = v_user)
   for update;

  if not found then
    raise exception 'Call not found' using errcode = '42501';
  end if;

  -- Preserve idempotent handling of races/retries after a terminal state.
  if v_call.status = any(v_terminal_statuses) then
    return v_call;
  end if;

  if p_status = 'accepted' then
    if v_user <> v_call.receiver_id then
      raise exception 'Only the receiver can accept' using errcode = '42501';
    end if;
    if v_call.status not in ('initiating', 'ringing', 'accepted') then
      raise exception 'Call cannot transition from % to %', v_call.status, p_status using errcode = '55000';
    end if;
  elsif p_status in ('declined', 'busy', 'missed') then
    if v_user <> v_call.receiver_id then
      raise exception 'Only the receiver can end an unanswered call this way' using errcode = '42501';
    end if;
    if v_call.status not in ('initiating', 'ringing') then
      raise exception 'Call cannot transition from % to %', v_call.status, p_status using errcode = '55000';
    end if;
  elsif p_status = 'cancelled' then
    if v_user <> v_call.caller_id then
      raise exception 'Only the caller can cancel an unanswered call' using errcode = '42501';
    end if;
    if v_call.status not in ('initiating', 'ringing') then
      raise exception 'Call cannot transition from % to %', v_call.status, p_status using errcode = '55000';
    end if;
  elsif p_status = 'connecting' then
    if v_user <> v_call.receiver_id then
      raise exception 'Only the receiver can mark a call as connecting' using errcode = '42501';
    end if;
    -- The caller may report connected before the receiver's awaited start() returns.
    -- Treat that late connecting update as a retry, not a regression or call failure.
    if v_call.status in ('connected', 'reconnecting') then
      return v_call;
    end if;
    if v_call.status not in ('accepted', 'connecting') then
      raise exception 'Call cannot transition from % to %', v_call.status, p_status using errcode = '55000';
    end if;
  elsif p_status = 'connected' then
    -- Either participant may report a successful peer connection. Allow the
    -- accepted -> connected race because both browsers report this independently.
    if v_call.status not in ('accepted', 'connecting', 'connected', 'reconnecting') then
      raise exception 'Call cannot transition from % to %', v_call.status, p_status using errcode = '55000';
    end if;
  elsif p_status = 'reconnecting' then
    if v_call.status not in ('connecting', 'connected', 'reconnecting') then
      raise exception 'Call cannot transition from % to %', v_call.status, p_status using errcode = '55000';
    end if;
  elsif p_status = 'ended' then
    if v_call.status in ('initiating', 'ringing') and v_user <> v_call.caller_id then
      raise exception 'Only the caller can end an unanswered call' using errcode = '42501';
    end if;
    if not (v_call.status = any(v_active_statuses)) then
      raise exception 'Call cannot transition from % to %', v_call.status, p_status using errcode = '55000';
    end if;
  elsif p_status = 'failed' then
    if not (v_call.status = any(v_active_statuses)) then
      raise exception 'Call cannot transition from % to %', v_call.status, p_status using errcode = '55000';
    end if;
  end if;

  update public.voice_calls
     set status = p_status,
         answered_at = case
           when p_status = 'accepted' and answered_at is null then now()
           else answered_at
         end,
         connected_at = case
           when p_status = 'connected' and connected_at is null then now()
           else connected_at
         end,
         ended_at = case
           when p_status = any(v_terminal_statuses) and ended_at is null then now()
           else ended_at
         end,
         duration_seconds = case
           when p_status = any(v_terminal_statuses) then
             greatest(
               0,
               extract(epoch from (coalesce(connected_at, now()) - coalesce(answered_at, created_at)))::integer
             )
           else duration_seconds
         end,
         end_reason = coalesce(p_reason, end_reason)
   where id = p_call_id
   returning * into v_call;

  return v_call;
end;
$$;
