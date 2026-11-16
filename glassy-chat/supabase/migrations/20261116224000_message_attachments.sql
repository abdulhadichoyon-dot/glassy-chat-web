-- Private file sharing for messages. Apply after the existing chat RLS migrations.
-- Files are stored under <conversation_id>/<sender_id>/<random_uuid> in a private bucket.

alter table public.messages
  add column attachment_path text,
  add column attachment_name text,
  add column attachment_mime_type text,
  add column attachment_size bigint;

alter table public.messages
  drop constraint messages_content_length,
  add constraint messages_content_length check (
    (char_length(btrim(content)) between 1 and 4000)
    or (attachment_path is not null and char_length(btrim(content)) = 0)
  ),
  add constraint messages_attachment_metadata_complete check (
    (
      attachment_path is null
      and attachment_name is null
      and attachment_mime_type is null
      and attachment_size is null
    )
    or (
      attachment_path is not null
      and attachment_name is not null
      and char_length(btrim(attachment_name)) between 1 and 255
      and attachment_mime_type is not null
      and char_length(btrim(attachment_mime_type)) between 1 and 255
      and attachment_size between 1 and 10485760
    )
  ),
  add constraint messages_attachment_path_scope check (
    attachment_path is null
    or attachment_path ~* (
      '^' || conversation_id::text || '/' || sender_id::text || '/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('message-attachments', 'message-attachments', false, 10485760, null)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = null;

-- Only a conversation member can upload into their own folder. Restrict object names
-- to three UUID path segments so object paths cannot escape the conversation scope.
drop policy if exists "Conversation members can upload message attachments" on storage.objects;
create policy "Conversation members can upload message attachments"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'message-attachments'
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] = (select auth.uid())::text
  and (storage.foldername(name))[3] is null
  and exists (
    select 1
    from public.conversations as c
    where c.id::text = (storage.foldername(name))[1]
      and app_private.is_conversation_member(c.id)
  )
);

drop policy if exists "Conversation members can read message attachments" on storage.objects;
create policy "Conversation members can read message attachments"
on storage.objects for select to authenticated
using (
  bucket_id = 'message-attachments'
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  and exists (
    select 1
    from public.conversations as c
    where c.id::text = (storage.foldername(name))[1]
      and app_private.is_conversation_member(c.id)
  )
);

drop policy if exists "Uploaders can delete their message attachments" on storage.objects;
create policy "Uploaders can delete their message attachments"
on storage.objects for delete to authenticated
using (
  bucket_id = 'message-attachments'
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] = (select auth.uid())::text
  and exists (
    select 1
    from public.conversations as c
    where c.id::text = (storage.foldername(name))[1]
      and app_private.is_conversation_member(c.id)
  )
);
