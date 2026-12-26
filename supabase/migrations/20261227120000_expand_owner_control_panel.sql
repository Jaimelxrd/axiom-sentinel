alter table public.bot_users
  add column if not exists last_seen_at timestamptz,
  add column if not exists blocked_at timestamptz,
  add column if not exists block_reason text;

alter table public.bot_usage_events
  add column if not exists status text not null default 'completed',
  add column if not exists duration_ms integer,
  add column if not exists error_code text;

alter table public.bot_usage_events
  drop constraint if exists bot_usage_events_status_check;
alter table public.bot_usage_events
  add constraint bot_usage_events_status_check
  check (status in ('completed', 'failed'));
alter table public.bot_usage_events
  drop constraint if exists bot_usage_events_duration_check;
alter table public.bot_usage_events
  add constraint bot_usage_events_duration_check
  check (duration_ms is null or duration_ms >= 0);

create index if not exists bot_users_last_seen_idx
  on public.bot_users (last_seen_at desc);
create index if not exists bot_usage_events_status_created_idx
  on public.bot_usage_events (status, created_at desc);

create table if not exists public.bot_daily_activity (
  user_jid text not null references public.bot_users(user_jid) on delete cascade,
  activity_date date not null,
  messages_received integer not null default 0 check (messages_received >= 0),
  messages_sent integer not null default 0 check (messages_sent >= 0),
  conversations_started integer not null default 0 check (conversations_started >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_jid, activity_date)
);

create index if not exists bot_daily_activity_date_idx
  on public.bot_daily_activity (activity_date desc);

alter table public.bot_daily_activity enable row level security;
grant select, insert, update on public.bot_daily_activity to service_role;

create or replace function public.record_bot_message_activity(
  p_user_jid text,
  p_direction text,
  p_conversation_started boolean default false
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_direction not in ('received', 'sent') then
    raise exception 'Invalid activity direction';
  end if;

  insert into public.bot_daily_activity (
    user_jid,
    activity_date,
    messages_received,
    messages_sent,
    conversations_started
  ) values (
    p_user_jid,
    (now() at time zone 'Africa/Maputo')::date,
    case when p_direction = 'received' then 1 else 0 end,
    case when p_direction = 'sent' then 1 else 0 end,
    case when p_direction = 'received' and p_conversation_started then 1 else 0 end
  )
  on conflict (user_jid, activity_date) do update set
    messages_received = bot_daily_activity.messages_received + excluded.messages_received,
    messages_sent = bot_daily_activity.messages_sent + excluded.messages_sent,
    conversations_started = bot_daily_activity.conversations_started + excluded.conversations_started,
    updated_at = now();

  update public.bot_users
  set last_seen_at = now()
  where user_jid = p_user_jid;
end;
$$;

revoke all on function public.record_bot_message_activity(text, text, boolean) from public, anon, authenticated;
grant execute on function public.record_bot_message_activity(text, text, boolean) to service_role;

create or replace function public.get_bot_activity_totals()
returns table (messages_received bigint, messages_sent bigint, conversations_started bigint)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(a.messages_received), 0),
         coalesce(sum(a.messages_sent), 0),
         coalesce(sum(a.conversations_started), 0)
  from public.bot_daily_activity a;
$$;
revoke all on function public.get_bot_activity_totals() from public, anon, authenticated;
grant execute on function public.get_bot_activity_totals() to service_role;

create or replace function public.get_bot_user_activity(p_user_jid text)
returns table (messages_received bigint, messages_sent bigint, conversations_started bigint)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(sum(a.messages_received), 0),
         coalesce(sum(a.messages_sent), 0),
         coalesce(sum(a.conversations_started), 0)
  from public.bot_daily_activity a
  where a.user_jid = p_user_jid;
$$;
revoke all on function public.get_bot_user_activity(text) from public, anon, authenticated;
grant execute on function public.get_bot_user_activity(text) to service_role;

create or replace function public.get_bot_feature_usage()
returns table (feature text, completed bigint, failed bigint)
language sql
stable
security definer
set search_path = public
as $$
  select e.feature,
         count(*) filter (where e.status = 'completed'),
         count(*) filter (where e.status = 'failed')
  from public.bot_usage_events e
  group by e.feature;
$$;
revoke all on function public.get_bot_feature_usage() from public, anon, authenticated;
grant execute on function public.get_bot_feature_usage() to service_role;

create or replace function public.get_bot_user_feature_usage(p_user_jid text)
returns table (feature text, completed bigint, failed bigint)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.feature,
         count(*) filter (where e.status = 'completed'),
         count(*) filter (where e.status = 'failed')
  from public.bot_usage_events e
  where e.user_jid = p_user_jid
  group by e.feature;
$$;
revoke all on function public.get_bot_user_feature_usage(text) from public, anon, authenticated;
grant execute on function public.get_bot_user_feature_usage(text) to service_role;

create table if not exists public.bot_feature_settings (
  feature text primary key check (char_length(trim(feature)) between 1 and 80),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.bot_feature_settings enable row level security;
grant select, insert, update on public.bot_feature_settings to service_role;

create table if not exists public.bot_admin_events (
  id bigint generated always as identity primary key,
  event_type text not null check (char_length(trim(event_type)) between 1 and 80),
  severity text not null default 'info' check (severity in ('info', 'warning', 'error')),
  subject_jid text,
  detail text not null check (char_length(detail) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists bot_admin_events_created_idx
  on public.bot_admin_events (created_at desc);
alter table public.bot_admin_events enable row level security;
grant select, insert on public.bot_admin_events to service_role;
grant usage, select on sequence public.bot_admin_events_id_seq to service_role;

create table if not exists public.bot_admin_alert_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.bot_admin_alert_settings (singleton, enabled)
values (true, true)
on conflict (singleton) do nothing;
alter table public.bot_admin_alert_settings enable row level security;
grant select, insert, update on public.bot_admin_alert_settings to service_role;

