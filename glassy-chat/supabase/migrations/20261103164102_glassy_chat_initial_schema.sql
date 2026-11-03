-- Baseline schema for Glassy Chat. Applied to the connected Supabase project.
create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  display_name text not null default '',
  avatar_url text,
  bio text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username = lower(username) and username ~ '^[a-z0-9_]{3,24}$'),
  constraint profiles_display_name_length check (char_length(btrim(display_name)) between 1 and 50),
  constraint profiles_bio_length check (char_length(bio) <= 160)
);
create unique index profiles_username_lower_unique on public.profiles (lower(username));

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'private' check (type = 'private'),
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversations_pair_order check (user_low < user_high),
  constraint conversations_unique_pair unique (user_low,user_high)
);
create index conversations_user_low_updated_idx on public.conversations(user_low,updated_at desc);
create index conversations_user_high_updated_idx on public.conversations(user_high,updated_at desc);

create table public.conversation_members (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  constraint conversation_members_unique unique(conversation_id,user_id)
);
create index conversation_members_user_idx on public.conversation_members(user_id,joined_at desc);
create index conversation_members_conversation_idx on public.conversation_members(conversation_id,user_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint messages_content_length check (char_length(btrim(content)) between 1 and 4000)
);
create index messages_conversation_created_idx on public.messages(conversation_id,created_at desc,id desc);
create index messages_sender_created_idx on public.messages(sender_id,created_at desc);

create or replace function public.set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end; $$;
create trigger profiles_set_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger messages_set_updated_at before update on public.messages for each row execute function public.set_updated_at();

create or replace function public.touch_conversation_after_message() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.conversations set updated_at = new.created_at where id = new.conversation_id; return new; end; $$;
revoke all on function public.touch_conversation_after_message() from public,anon,authenticated;
create trigger messages_touch_conversation after insert on public.messages for each row execute function public.touch_conversation_after_message();

create or replace function public.is_conversation_member(p_conversation_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.conversation_members cm where cm.conversation_id=p_conversation_id and cm.user_id=(select auth.uid()));
$$;
revoke all on function public.is_conversation_member(uuid) from public,anon;
grant execute on function public.is_conversation_member(uuid) to authenticated;

create or replace function public.create_private_conversation(p_target_user_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user_id uuid := auth.uid(); v_low uuid; v_high uuid; v_conversation_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_target_user_id is null or p_target_user_id=v_user_id then raise exception 'Choose another user to start a conversation' using errcode='22023'; end if;
  if not exists(select 1 from public.profiles p where p.id=p_target_user_id) then raise exception 'User profile not found' using errcode='P0002'; end if;
  v_low:=least(v_user_id,p_target_user_id); v_high:=greatest(v_user_id,p_target_user_id);
  insert into public.conversations(type,user_low,user_high) values('private',v_low,v_high)
  on conflict(user_low,user_high) do update set updated_at=public.conversations.updated_at returning id into v_conversation_id;
  insert into public.conversation_members(conversation_id,user_id) values(v_conversation_id,v_low),(v_conversation_id,v_high) on conflict(conversation_id,user_id) do nothing;
  return v_conversation_id;
end; $$;
revoke all on function public.create_private_conversation(uuid) from public,anon;
grant execute on function public.create_private_conversation(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

grant select on public.profiles to authenticated;
grant insert(id,username,display_name) on public.profiles to authenticated;
grant update(display_name,avatar_url,bio) on public.profiles to authenticated;
grant select on public.conversations to authenticated;
grant select on public.conversation_members to authenticated;
grant update(last_read_at) on public.conversation_members to authenticated;
grant select,insert on public.messages to authenticated;
grant update(content) on public.messages to authenticated;

create policy "Authenticated users can discover public profiles" on public.profiles for select to authenticated using(true);
create policy "Users can create their own profile" on public.profiles for insert to authenticated with check((select auth.uid())=id);
create policy "Users can update their own profile" on public.profiles for update to authenticated using((select auth.uid())=id) with check((select auth.uid())=id);
create policy "Members can read their conversations" on public.conversations for select to authenticated using(public.is_conversation_member(id));
create policy "Members can read conversation membership" on public.conversation_members for select to authenticated using(public.is_conversation_member(conversation_id));
create policy "Users can update their own read receipt" on public.conversation_members for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id and (last_read_at is null or last_read_at<=now()));
create policy "Members can read messages" on public.messages for select to authenticated using(public.is_conversation_member(conversation_id));
create policy "Members can send messages as themselves" on public.messages for insert to authenticated with check(sender_id=(select auth.uid()) and public.is_conversation_member(conversation_id));
create policy "Senders can edit their own messages" on public.messages for update to authenticated using(sender_id=(select auth.uid()) and public.is_conversation_member(conversation_id)) with check(sender_id=(select auth.uid()) and public.is_conversation_member(conversation_id));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('avatars','avatars',true,5242880,array['image/jpeg','image/png','image/webp','image/avif']);
create policy "Avatar owners can upload to their folder" on storage.objects for insert to authenticated with check(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Avatar owners can read their own objects" on storage.objects for select to authenticated using(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Avatar owners can replace their objects" on storage.objects for update to authenticated using(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text) with check(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Avatar owners can delete their objects" on storage.objects for delete to authenticated using(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);

alter publication supabase_realtime add table public.messages;
