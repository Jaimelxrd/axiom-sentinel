-- Additive productivity model and durable, concurrency-safe reminder claiming.
alter table public.bot_conversations add column if not exists productivity_flow jsonb;

alter table public.bot_tasks
  add column if not exists title text,
  add column if not exists priority text not null default 'medium',
  add column if not exists due_at timestamptz;
update public.bot_tasks set title = left(trim(description), 120) where title is null;
alter table public.bot_tasks alter column title set not null;
alter table public.bot_tasks
  drop constraint if exists bot_tasks_title_length,
  add constraint bot_tasks_title_length check (char_length(trim(title)) between 1 and 120),
  drop constraint if exists bot_tasks_priority_check,
  add constraint bot_tasks_priority_check check (priority in ('low', 'medium', 'high', 'urgent'));
create unique index if not exists bot_tasks_user_id_unique on public.bot_tasks (user_jid, id);

alter table public.bot_reminders
  add column if not exists title text,
  add column if not exists task_id uuid references public.bot_tasks(id),
  add column if not exists reminder_kind text not null default 'free',
  add column if not exists schedule_kind text not null default 'custom',
  add column if not exists attempt_count integer not null default 0,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists last_error text,
  add column if not exists delivery_claimed_at timestamptz;
update public.bot_reminders set title = left(trim(message), 120) where title is null;
alter table public.bot_reminders drop constraint if exists bot_reminders_task_id_fkey;
alter table public.bot_reminders
  add constraint bot_reminders_task_owner_fkey
  foreign key (user_jid, task_id) references public.bot_tasks (user_jid, id);
alter table public.bot_reminders
  alter column title set not null,
  drop constraint if exists bot_reminders_status_check,
  add constraint bot_reminders_status_check check (status in ('pending', 'sending', 'sent', 'cancelled', 'failed')),
  drop constraint if exists bot_reminders_kind_check,
  add constraint bot_reminders_kind_check check ((reminder_kind = 'free' and task_id is null) or (reminder_kind = 'task' and task_id is not null)),
  drop constraint if exists bot_reminders_schedule_kind_check,
  add constraint bot_reminders_schedule_kind_check check (schedule_kind in ('custom', 'task_due_3_days', 'task_due_1_day', 'task_due_day')),
  drop constraint if exists bot_reminders_attempt_count_check,
  add constraint bot_reminders_attempt_count_check check (attempt_count >= 0);
create index if not exists bot_reminders_task_idx on public.bot_reminders (user_jid, task_id, status, remind_at);
create index if not exists bot_reminders_retry_idx on public.bot_reminders (status, next_attempt_at, remind_at) where status in ('pending', 'sending', 'failed');

create table if not exists public.bot_reminder_deliveries (
  id bigint generated always as identity primary key,
  reminder_id uuid not null references public.bot_reminders(id) on delete restrict,
  user_jid text not null references public.bot_users(user_jid) on delete cascade,
  attempt integer not null check (attempt > 0),
  outcome text not null check (outcome in ('claimed', 'sent', 'failed')),
  whatsapp_message_id text,
  error text,
  attempted_at timestamptz not null default now(),
  unique (reminder_id, attempt)
);
create index if not exists bot_reminder_deliveries_user_time_idx on public.bot_reminder_deliveries (user_jid, attempted_at desc);
alter table public.bot_reminder_deliveries enable row level security;
grant select, insert on public.bot_reminder_deliveries to service_role;
grant usage, select on sequence public.bot_reminder_deliveries_id_seq to service_role;

create or replace function public.refresh_task_due_reminders()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.due_at is distinct from old.due_at then
    update public.bot_reminders r
    set remind_at = case when new.due_at is null then r.remind_at else case r.schedule_kind
          when 'task_due_3_days' then new.due_at - interval '3 days'
          when 'task_due_1_day' then new.due_at - interval '1 day'
          when 'task_due_day' then new.due_at end end,
        status = case
          when new.due_at is null then 'cancelled'
          when (case r.schedule_kind
            when 'task_due_3_days' then new.due_at - interval '3 days'
            when 'task_due_1_day' then new.due_at - interval '1 day'
            when 'task_due_day' then new.due_at end) <= now() then 'cancelled'
          else 'pending' end,
        next_attempt_at = null, last_error = null
    where r.task_id = new.id and r.status in ('pending', 'failed') and r.schedule_kind <> 'custom';
  end if;
  return new;
end;
$$;
drop trigger if exists bot_tasks_refresh_due_reminders on public.bot_tasks;
create trigger bot_tasks_refresh_due_reminders after update of due_at on public.bot_tasks
for each row execute function public.refresh_task_due_reminders();

create or replace function public.complete_bot_task(p_user_jid text, p_task_id uuid, p_status text)
returns boolean language plpgsql security definer set search_path = public as $$
declare changed integer;
begin
  if p_status not in ('completed', 'cancelled') then raise exception 'Invalid task status'; end if;
  update public.bot_tasks set status = p_status,
    completed_at = case when p_status = 'completed' then now() else null end, updated_at = now()
  where id = p_task_id and user_jid = p_user_jid and status = 'pending';
  get diagnostics changed = row_count;
  if changed = 0 then return false; end if;
  update public.bot_reminders set status = 'cancelled', next_attempt_at = null
  where task_id = p_task_id and user_jid = p_user_jid
    and status in ('pending', 'failed', 'sending') and remind_at > now();
  return true;
end;
$$;
revoke all on function public.complete_bot_task(text, uuid, text) from public, anon, authenticated;
grant execute on function public.complete_bot_task(text, uuid, text) to service_role;

create or replace function public.claim_due_bot_reminders(p_limit integer default 30, p_now timestamptz default now())
returns setof public.bot_reminders language plpgsql security definer set search_path = public as $$
begin
  update public.bot_reminder_deliveries d
  set outcome = 'failed', error = 'Delivery claim expired after maximum attempts'
  from public.bot_reminders r
  where d.reminder_id = r.id and d.attempt = r.attempt_count
    and r.status = 'sending' and r.delivery_claimed_at < p_now - interval '2 minutes'
    and r.attempt_count >= 5 and d.outcome = 'claimed';
  update public.bot_reminders r
  set status = 'failed', delivery_claimed_at = null,
      last_error = coalesce(r.last_error, 'Delivery claim expired after maximum attempts')
  where r.status = 'sending' and r.delivery_claimed_at < p_now - interval '2 minutes'
    and r.attempt_count >= 5;
  return query
  with candidates as (
    select r.id from public.bot_reminders r
    where ((r.status = 'pending' and coalesce(r.next_attempt_at, r.remind_at) <= p_now)
      or (r.status = 'sending' and r.delivery_claimed_at < p_now - interval '2 minutes' and r.attempt_count < 5))
    order by r.remind_at, r.id for update skip locked
    limit greatest(1, least(coalesce(p_limit, 30), 100))
  ), claimed as (
    update public.bot_reminders r set status = 'sending', delivery_claimed_at = p_now,
      next_attempt_at = null, attempt_count = r.attempt_count + 1
    from candidates c where r.id = c.id returning r.*
  ), logged as (
    insert into public.bot_reminder_deliveries (reminder_id, user_jid, attempt, outcome)
    select c.id, c.user_jid, c.attempt_count, 'claimed' from claimed c
    on conflict (reminder_id, attempt) do nothing returning reminder_id
  ) select c.* from claimed c;
end;
$$;
revoke all on function public.claim_due_bot_reminders(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_due_bot_reminders(integer, timestamptz) to service_role;

create or replace function public.finish_bot_reminder_delivery(p_reminder_id uuid, p_whatsapp_message_id text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare current_attempt integer;
begin
  update public.bot_reminders set status = 'sent', sent_at = now(), delivery_claimed_at = null,
    next_attempt_at = null, last_error = null
  where id = p_reminder_id and status = 'sending' returning attempt_count into current_attempt;
  if current_attempt is null then return false; end if;
  update public.bot_reminder_deliveries set outcome = 'sent', whatsapp_message_id = p_whatsapp_message_id
  where reminder_id = p_reminder_id and attempt = current_attempt;
  return true;
end;
$$;
revoke all on function public.finish_bot_reminder_delivery(uuid, text) from public, anon, authenticated;
grant execute on function public.finish_bot_reminder_delivery(uuid, text) to service_role;

create or replace function public.fail_bot_reminder_delivery(p_reminder_id uuid, p_error text, p_retry_after_seconds integer default 60)
returns boolean language plpgsql security definer set search_path = public as $$
declare current_attempt integer;
begin
  select attempt_count into current_attempt from public.bot_reminders
  where id = p_reminder_id and status = 'sending' for update;
  if current_attempt is null then return false; end if;
  update public.bot_reminders set status = case when current_attempt >= 5 then 'failed' else 'pending' end,
    delivery_claimed_at = null,
    next_attempt_at = case when current_attempt >= 5 then null
      else now() + make_interval(secs => greatest(30, least(p_retry_after_seconds, 3600))) end,
    last_error = left(coalesce(p_error, 'Unknown delivery error'), 500)
  where id = p_reminder_id;
  update public.bot_reminder_deliveries set outcome = 'failed', error = left(coalesce(p_error, 'Unknown delivery error'), 500)
  where reminder_id = p_reminder_id and attempt = current_attempt;
  return true;
end;
$$;
revoke all on function public.fail_bot_reminder_delivery(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.fail_bot_reminder_delivery(uuid, text, integer) to service_role;
