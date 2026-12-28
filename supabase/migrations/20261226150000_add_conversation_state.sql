alter table public.bot_conversations
  alter column gemini_interaction_id drop not null;

alter table public.bot_conversations
  add column if not exists interaction_mode text not null default 'navigation',
  add column if not exists pending_action text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'bot_conversations_interaction_mode_check'
      and conrelid = 'public.bot_conversations'::regclass
  ) then
    alter table public.bot_conversations
      add constraint bot_conversations_interaction_mode_check
      check (interaction_mode in ('navigation', 'chat'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'bot_conversations_pending_action_check'
      and conrelid = 'public.bot_conversations'::regclass
  ) then
    alter table public.bot_conversations
      add constraint bot_conversations_pending_action_check
      check (pending_action is null or pending_action = 'transcribe_audio');
  end if;
end;
$$;
