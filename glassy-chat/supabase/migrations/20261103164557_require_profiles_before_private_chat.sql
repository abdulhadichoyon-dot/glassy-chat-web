-- A signed-in user must finish username/profile onboarding before using the chat RPC.
create or replace function public.create_private_conversation(p_target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_conversation_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_user_id) then
    raise exception 'Complete your profile before starting a conversation' using errcode = '42501';
  end if;
  if p_target_user_id is null or p_target_user_id = v_user_id then
    raise exception 'Choose another user to start a conversation' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_target_user_id) then
    raise exception 'User profile not found' using errcode = 'P0002';
  end if;

  v_low := least(v_user_id, p_target_user_id);
  v_high := greatest(v_user_id, p_target_user_id);

  insert into public.conversations (type, user_low, user_high)
  values ('private', v_low, v_high)
  on conflict (user_low, user_high) do update
    set updated_at = public.conversations.updated_at
  returning id into v_conversation_id;

  insert into public.conversation_members (conversation_id, user_id)
  values (v_conversation_id, v_low), (v_conversation_id, v_high)
  on conflict (conversation_id, user_id) do nothing;

  return v_conversation_id;
end;
$$;
revoke all on function public.create_private_conversation(uuid) from public, anon;
grant execute on function public.create_private_conversation(uuid) to authenticated;
