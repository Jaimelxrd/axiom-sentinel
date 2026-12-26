alter table public.bot_conversations
  drop constraint if exists bot_conversations_interaction_mode_check;

alter table public.bot_conversations
  add constraint bot_conversations_interaction_mode_check
  check (interaction_mode in ('navigation', 'chat', 'feature'));

alter table public.bot_conversations
  drop constraint if exists bot_conversations_pending_action_check;

alter table public.bot_conversations
  add constraint bot_conversations_pending_action_check
  check (
    pending_action is null or pending_action in (
      'transcribe_audio',
      'create_sticker',
      'download_video',
      'tools'
    )
  );
