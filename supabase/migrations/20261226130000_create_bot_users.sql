create table if not exists public.bot_users (
  user_jid text primary key check (length(trim(user_jid)) > 0),
  display_name text,
  onboarding_state text not null default 'awaiting_name'
    check (onboarding_state in ('awaiting_name', 'ready')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bot_users_display_name_length
    check (display_name is null or char_length(trim(display_name)) between 1 and 80),
  constraint bot_users_onboarding_profile_consistent
    check (
      (onboarding_state = 'awaiting_name' and display_name is null)
      or (onboarding_state = 'ready' and display_name is not null)
    )
);

alter table public.bot_users enable row level security;

grant select, insert, update
on public.bot_users
to service_role;
