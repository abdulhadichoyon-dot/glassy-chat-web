begin;

select plan(16);
create temporary table call_state_test_bootstrap (id integer);

select set_config('test.voice_caller_id', gen_random_uuid()::text, true);
select set_config('test.voice_receiver_id', gen_random_uuid()::text, true);

insert into auth.users (id, aud, role, email, encrypted_password)
values
  (
    current_setting('test.voice_caller_id')::uuid,
    'authenticated',
    'authenticated',
    current_setting('test.voice_caller_id') || '@call-state-test.invalid',
    ''
  ),
  (
    current_setting('test.voice_receiver_id')::uuid,
    'authenticated',
    'authenticated',
    current_setting('test.voice_receiver_id') || '@call-state-test.invalid',
    ''
  );

create function pg_temp.set_call_test_actor(p_user_id uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', p_user_id::text, 'role', 'authenticated')::text,
    true
  );
end;
$$;

create function pg_temp.new_call(p_status text default 'ringing')
returns uuid
language plpgsql
as $$
declare
  v_call_id uuid := gen_random_uuid();
begin
  insert into public.voice_calls (id, caller_id, receiver_id, status)
  values (
    v_call_id,
    current_setting('test.voice_caller_id')::uuid,
    current_setting('test.voice_receiver_id')::uuid,
    p_status
  );
  return v_call_id;
end;
$$;

create function pg_temp.transition_error_code(
  p_call_id uuid,
  p_status text,
  p_actor_id uuid
)
returns text
language plpgsql
as $$
declare
  v_sqlstate text;
begin
  perform pg_temp.set_call_test_actor(p_actor_id);
  begin
    perform public.transition_voice_call(p_call_id, p_status, null);
    return null;
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    return v_sqlstate;
  end;
end;
$$;

select ok(
  not has_function_privilege(
    'anon',
    'public.transition_voice_call(uuid,text,text)'::regprocedure,
    'EXECUTE'
  ),
  'anon cannot execute the call-state RPC'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.transition_voice_call(uuid,text,text)'::regprocedure,
    'EXECUTE'
  ),
  'authenticated users retain the call-state RPC'
);

select ok(
  not exists (
    select 1
      from pg_proc p
     where p.oid = 'public.transition_voice_call(uuid,text,text)'::regprocedure
       and exists (
         select 1
           from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          where a.grantee = 0
            and a.privilege_type = 'EXECUTE'
       )
  ),
  'PUBLIC cannot execute the call-state RPC'
);

select is(
  pg_temp.transition_error_code(
    pg_temp.new_call(),
    'connected',
    current_setting('test.voice_caller_id')::uuid
  ),
  '55000'::text,
  'caller cannot skip receiver acceptance and connect a ringing call'
);

select is(
  pg_temp.transition_error_code(
    pg_temp.new_call(),
    'accepted',
    current_setting('test.voice_caller_id')::uuid
  ),
  '42501'::text,
  'caller cannot accept their own outgoing call'
);

select is(
  pg_temp.transition_error_code(
    pg_temp.new_call(),
    'connecting',
    current_setting('test.voice_receiver_id')::uuid
  ),
  '55000'::text,
  'receiver cannot mark a ringing call as connecting before accepting'
);

select set_config('test.voice_accept_call_id', pg_temp.new_call()::text, true);
select pg_temp.set_call_test_actor(current_setting('test.voice_receiver_id')::uuid);
select is(
  (public.transition_voice_call(current_setting('test.voice_accept_call_id')::uuid, 'accepted')).status,
  'accepted'::text,
  'receiver can accept a ringing call'
);

select pg_temp.set_call_test_actor(current_setting('test.voice_receiver_id')::uuid);
select is(
  (public.transition_voice_call(current_setting('test.voice_accept_call_id')::uuid, 'connecting')).status,
  'connecting'::text,
  'receiver can advance an accepted call to connecting'
);

select pg_temp.set_call_test_actor(current_setting('test.voice_caller_id')::uuid);
select is(
  (public.transition_voice_call(current_setting('test.voice_accept_call_id')::uuid, 'connected')).status,
  'connected'::text,
  'caller can report connection after receiver acceptance'
);

select pg_temp.set_call_test_actor(current_setting('test.voice_receiver_id')::uuid);
select is(
  (public.transition_voice_call(current_setting('test.voice_accept_call_id')::uuid, 'connecting')).status,
  'connected'::text,
  'a late connecting update cannot downgrade an already connected call'
);

select is(
  pg_temp.transition_error_code(
    current_setting('test.voice_accept_call_id')::uuid,
    'accepted',
    current_setting('test.voice_receiver_id')::uuid
  ),
  '55000'::text,
  'a connected call cannot regress to accepted'
);

select is(
  pg_temp.transition_error_code(
    pg_temp.new_call(),
    'cancelled',
    current_setting('test.voice_receiver_id')::uuid
  ),
  '42501'::text,
  'receiver cannot cancel the caller’s unanswered call'
);

select set_config('test.voice_end_call_id', pg_temp.new_call()::text, true);
select pg_temp.set_call_test_actor(current_setting('test.voice_caller_id')::uuid);
select is(
  (public.transition_voice_call(current_setting('test.voice_end_call_id')::uuid, 'ended')).status,
  'ended'::text,
  'caller can end their unanswered outgoing call'
);

select pg_temp.set_call_test_actor(current_setting('test.voice_receiver_id')::uuid);
select is(
  (public.transition_voice_call(current_setting('test.voice_end_call_id')::uuid, 'failed')).status,
  'ended'::text,
  'a retry cannot overwrite an already terminal call state'
);

select set_config('test.voice_decline_call_id', pg_temp.new_call()::text, true);
select pg_temp.set_call_test_actor(current_setting('test.voice_receiver_id')::uuid);
select is(
  (public.transition_voice_call(current_setting('test.voice_decline_call_id')::uuid, 'declined')).status,
  'declined'::text,
  'receiver can decline a ringing call'
);

select is(
  pg_temp.transition_error_code(
    pg_temp.new_call('accepted'),
    'declined',
    current_setting('test.voice_receiver_id')::uuid
  ),
  '55000'::text,
  'an accepted call cannot be changed to declined'
);

select * from finish();
rollback;
