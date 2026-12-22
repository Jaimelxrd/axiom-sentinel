create table if not exists public.bot_conversations (
  chat_id text primary key,
  gemini_interaction_id text not null,
  updated_at timestamptz not null default now()
);

alter table public.bot_conversations enable row level security;
