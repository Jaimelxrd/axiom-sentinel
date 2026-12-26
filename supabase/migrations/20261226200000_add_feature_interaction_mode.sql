alter table public.bot_conversations
  drop constraint if exists bot_conversations_interaction_mode_check;

alter table public.bot_conversations
  add constraint bot_conversations_interaction_mode_check
  check (interaction_mode in ('navigation', 'chat', 'feature'));

alter table public.bot_conversations
  add column if not exists current_menu text;

alter table public.bot_conversations
  drop constraint if exists bot_conversations_current_menu_check;

alter table public.bot_conversations
  add constraint bot_conversations_current_menu_check
  check (current_menu is null or current_menu in ('ai', 'media', 'tools', 'account'));

-- Convert the earlier broad tools state into its matching submenu selection.
update public.bot_conversations
set interaction_mode = 'navigation', current_menu = 'tools', pending_action = null
where pending_action = 'tools';

alter table public.bot_conversations
  drop constraint if exists bot_conversations_pending_action_check;

alter table public.bot_conversations
  add constraint bot_conversations_pending_action_check
  check (
    pending_action is null or pending_action in (
      'transcribe_audio',
      'create_sticker',
      'download_video',
      'calculator',
      'tasks',
      'reminders',
      'translate',
      'summarize_text',
      'summarize_conversation',
      'web_search',
      'programming'
    )
  );
