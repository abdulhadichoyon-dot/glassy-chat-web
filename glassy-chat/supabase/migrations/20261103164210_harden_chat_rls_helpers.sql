-- Keep the membership predicate outside the exposed Data API schema.
create schema if not exists app_private;
revoke all on schema app_private from public, anon;
grant usage on schema app_private to authenticated;
alter function public.is_conversation_member(uuid) set schema app_private;
revoke all on function app_private.is_conversation_member(uuid) from public, anon;
grant execute on function app_private.is_conversation_member(uuid) to authenticated;

drop policy if exists "Members can read conversation membership" on public.conversation_members;
create policy "Members can read conversation membership" on public.conversation_members for select to authenticated using(app_private.is_conversation_member(conversation_id));
drop policy if exists "Members can read their conversations" on public.conversations;
create policy "Members can read their conversations" on public.conversations for select to authenticated using(app_private.is_conversation_member(id));
drop policy if exists "Members can read messages" on public.messages;
create policy "Members can read messages" on public.messages for select to authenticated using(app_private.is_conversation_member(conversation_id));
drop policy if exists "Members can send messages as themselves" on public.messages;
create policy "Members can send messages as themselves" on public.messages for insert to authenticated with check(sender_id=(select auth.uid()) and app_private.is_conversation_member(conversation_id));
drop policy if exists "Senders can edit their own messages" on public.messages;
create policy "Senders can edit their own messages" on public.messages for update to authenticated using(sender_id=(select auth.uid()) and app_private.is_conversation_member(conversation_id)) with check(sender_id=(select auth.uid()) and app_private.is_conversation_member(conversation_id));
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;
