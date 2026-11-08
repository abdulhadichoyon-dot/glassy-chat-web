-- One-to-one voice calling state and authorization.
create table public.voice_calls (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null references auth.users(id) on delete cascade,
  receiver_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'initiating' check (status in ('initiating','ringing','accepted','connecting','connected','reconnecting','declined','busy','missed','cancelled','ended','failed')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  connected_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  end_reason text,
  constraint voice_calls_no_self_call check (caller_id <> receiver_id)
);
create index voice_calls_caller_created_idx on public.voice_calls(caller_id, created_at desc);
create index voice_calls_receiver_created_idx on public.voice_calls(receiver_id, created_at desc);
create index voice_calls_active_idx on public.voice_calls(status) where status in ('initiating','ringing','accepted','connecting','connected','reconnecting');
alter table public.voice_calls enable row level security;
grant select on public.voice_calls to authenticated;

create or replace function public.start_voice_call(p_receiver_id uuid)
returns public.voice_calls language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_call public.voice_calls;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_receiver_id is null or p_receiver_id = v_user then raise exception 'Choose another user to call' using errcode='22023'; end if;
  if not exists (select 1 from public.profiles where id = p_receiver_id) then raise exception 'User profile not found' using errcode='P0002'; end if;
  if exists (select 1 from public.voice_calls where (caller_id=v_user or receiver_id=v_user) and status in ('initiating','ringing','accepted','connecting','connected','reconnecting')) then raise exception 'You are already in a call' using errcode='55000'; end if;
  if exists (select 1 from public.voice_calls where (caller_id=p_receiver_id or receiver_id=p_receiver_id) and status in ('initiating','ringing','accepted','connecting','connected','reconnecting')) then raise exception 'That person is busy' using errcode='55000'; end if;
  insert into public.voice_calls(caller_id, receiver_id, status) values(v_user, p_receiver_id, 'ringing') returning * into v_call;
  return v_call;
end; $$;

create or replace function public.transition_voice_call(p_call_id uuid, p_status text, p_reason text default null)
returns public.voice_calls language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_call public.voice_calls; v_old text;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_call from public.voice_calls where id=p_call_id and (caller_id=v_user or receiver_id=v_user) for update;
  if not found then raise exception 'Call not found' using errcode='42501'; end if;
  v_old := v_call.status;
  if p_status not in ('accepted','connecting','connected','reconnecting','declined','busy','missed','cancelled','ended','failed') then raise exception 'Invalid call state' using errcode='22023'; end if;
  if v_old in ('declined','busy','missed','cancelled','ended','failed') then return v_call; end if;
  if p_status='accepted' and v_user <> v_call.receiver_id then raise exception 'Only the receiver can accept' using errcode='42501'; end if;
  update public.voice_calls set status=p_status,
    answered_at=case when p_status='accepted' and answered_at is null then now() else answered_at end,
    connected_at=case when p_status='connected' and connected_at is null then now() else connected_at end,
    ended_at=case when p_status in ('declined','busy','missed','cancelled','ended','failed') and ended_at is null then now() else ended_at end,
    duration_seconds=case when p_status in ('declined','busy','missed','cancelled','ended','failed') then greatest(0, extract(epoch from (coalesce(connected_at, now()) - coalesce(answered_at, created_at)))::integer) else duration_seconds end,
    end_reason=coalesce(p_reason,end_reason)
  where id=p_call_id returning * into v_call;
  return v_call;
end; $$;

create policy "Participants can read voice calls" on public.voice_calls for select to authenticated using ((select auth.uid()) in (caller_id, receiver_id));
revoke all on function public.start_voice_call(uuid) from public, anon;
revoke all on function public.transition_voice_call(uuid,text,text) from public, anon;
grant execute on function public.start_voice_call(uuid) to authenticated;
grant execute on function public.transition_voice_call(uuid,text,text) to authenticated;

-- Private Broadcast authorization. These policies protect both the per-user
-- incoming-call inbox and the per-call SDP/ICE signaling topic.
create policy "Call participants can receive private broadcasts" on realtime.messages
for select to authenticated using (
  (split_part(topic, ':', 1) = 'calls' and split_part(topic, ':', 2) = (select auth.uid())::text)
  or (split_part(topic, ':', 1) = 'call' and exists (select 1 from public.voice_calls vc where vc.id::text = split_part(topic, ':', 2) and (select auth.uid()) in (vc.caller_id, vc.receiver_id)))
);
create policy "Call participants can send private broadcasts" on realtime.messages
for insert to authenticated with check (
  (split_part(topic, ':', 1) = 'calls' and split_part(topic, ':', 2) = (select auth.uid())::text)
  or (split_part(topic, ':', 1) = 'call' and exists (select 1 from public.voice_calls vc where vc.id::text = split_part(topic, ':', 2) and (select auth.uid()) in (vc.caller_id, vc.receiver_id)))
);

-- Private Broadcast channels should be enabled in Supabase Realtime authorization
-- for topic call:<call_id>, with membership validated by voice_calls participation.
