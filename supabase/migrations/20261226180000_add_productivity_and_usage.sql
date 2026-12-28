alter table public.bot_conversations
  drop constraint if exists bot_conversations_pending_action_check;
alter table public.bot_conversations
  add constraint bot_conversations_pending_action_check
  check (pending_action is null or pending_action in (
    'transcribe_audio',
    'create_sticker',
    'download_video'
  ));

create table if not exists public.bot_tasks (
  id uuid primary key default gen_random_uuid(),
  user_jid text not null references public.bot_users(user_jid) on delete cascade,
  description text not null check (char_length(trim(description)) between 1 and 1000),
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists bot_tasks_user_status_created_idx
  on public.bot_tasks (user_jid, status, created_at desc);

alter table public.bot_tasks enable row level security;
grant select, insert, update, delete on public.bot_tasks to service_role;

create table if not exists public.bot_reminders (
  id uuid primary key default gen_random_uuid(),
  user_jid text not null references public.bot_users(user_jid) on delete cascade,
  message text not null check (char_length(trim(message)) between 1 and 1000),
  remind_at timestamptz not null,
  timezone text not null default 'Africa/Maputo',
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'cancelled')),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists bot_reminders_due_idx
  on public.bot_reminders (remind_at)
  where status = 'pending';
create index if not exists bot_reminders_user_status_idx
  on public.bot_reminders (user_jid, status, remind_at);

alter table public.bot_reminders enable row level security;
grant select, insert, update, delete on public.bot_reminders to service_role;

create table if not exists public.bot_usage_events (
  id bigint generated always as identity primary key,
  user_jid text not null references public.bot_users(user_jid) on delete cascade,
  feature text not null check (char_length(trim(feature)) between 1 and 80),
  created_at timestamptz not null default now()
);

create index if not exists bot_usage_events_user_created_idx
  on public.bot_usage_events (user_jid, created_at desc);
create index if not exists bot_usage_events_feature_created_idx
  on public.bot_usage_events (feature, created_at desc);

alter table public.bot_usage_events enable row level security;
grant select, insert on public.bot_usage_events to service_role;
