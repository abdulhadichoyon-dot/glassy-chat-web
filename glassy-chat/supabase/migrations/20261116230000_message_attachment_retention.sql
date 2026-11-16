-- Keep message rows, captions, and file metadata; remove only expired Storage objects.
-- This project runs the cleanup daily through pg_cron -> pg_net -> the protected Edge Function.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

alter table public.messages
  add column attachment_expired_at timestamptz;

alter table public.messages
  drop constraint messages_content_length,
  add constraint messages_content_length check (
    (char_length(btrim(content)) between 1 and 4000)
    or (
      (attachment_path is not null or attachment_expired_at is not null)
      and char_length(btrim(content)) = 0
    )
  ),
  drop constraint messages_attachment_metadata_complete,
  add constraint messages_attachment_metadata_complete check (
    (
      attachment_path is null
      and attachment_expired_at is null
      and attachment_name is null
      and attachment_mime_type is null
      and attachment_size is null
    )
    or (
      attachment_path is not null
      and attachment_expired_at is null
      and attachment_name is not null
      and char_length(btrim(attachment_name)) between 1 and 255
      and attachment_mime_type is not null
      and char_length(btrim(attachment_mime_type)) between 1 and 255
      and attachment_size between 1 and 10485760
    )
    or (
      attachment_path is null
      and attachment_expired_at is not null
      and attachment_name is not null
      and char_length(btrim(attachment_name)) between 1 and 255
      and attachment_mime_type is not null
      and char_length(btrim(attachment_mime_type)) between 1 and 255
      and attachment_size between 1 and 10485760
    )
  );

create index messages_attachment_expiry_idx
  on public.messages (id)
  where attachment_path is not null;

-- The Edge Function uses the service-role client, but only after this database-side
-- check accepts the random token held in Vault and sent only by the scheduled job.
create or replace function public.authorize_message_attachment_cleanup(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_token is not null and exists (
    select 1
    from vault.decrypted_secrets
    where name = 'glassy_chat_attachment_cleanup_token'
      and decrypted_secret = p_token
  );
$$;

revoke all on function public.authorize_message_attachment_cleanup(text) from public, anon, authenticated;
grant execute on function public.authorize_message_attachment_cleanup(text) to service_role;

select vault.create_secret(
  gen_random_uuid()::text || gen_random_uuid()::text,
  'glassy_chat_attachment_cleanup_token',
  'Private token used only by the Glassy Chat daily attachment-retention job'
);

select cron.schedule(
  'glassy-chat-attachment-retention',
  '17 3 * * *',
  $cron$
    select net.http_post(
      url := 'https://njauwqkluayrwnsozjpk.supabase.co/functions/v1/cleanup-message-attachments',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-attachment-cleanup-token', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'glassy_chat_attachment_cleanup_token'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $cron$
);
