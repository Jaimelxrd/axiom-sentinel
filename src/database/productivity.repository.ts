import { getSupabaseClient } from "./supabase.client.js";

export type TaskStatus = "pending" | "completed" | "cancelled";
export type ReminderStatus = "pending" | "sent" | "cancelled";

export interface BotTask {
  id: string;
  user_jid: string;
  description: string;
  status: TaskStatus;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface BotReminder {
  id: string;
  user_jid: string;
  message: string;
  remind_at: string;
  timezone: string;
  status: ReminderStatus;
  created_at: string;
  sent_at: string | null;
}

function requireSupabase() {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Supabase is not configured for productivity tools.");
  }
  return supabase;
}

export type ProductivityStorageStatus =
  | "not_configured"
  | "available"
  | "schema_missing"
  | "unavailable";

export async function getProductivityStorageStatus(): Promise<ProductivityStorageStatus> {
  const supabase = getSupabaseClient();
  if (!supabase) return "not_configured";

  try {
    const [profiles, tasks, reminders, events] = await Promise.all([
      supabase.from("bot_users").select("user_jid").limit(1),
      supabase.from("bot_tasks").select("id").limit(1),
      supabase.from("bot_reminders").select("id").limit(1),
      supabase.from("bot_usage_events").select("id").limit(1),
    ]);
    const error = profiles.error ?? tasks.error ?? reminders.error ?? events.error;
    if (!error) return "available";
    if (error.code === "PGRST205" || error.code === "42P01") return "schema_missing";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function isProductivityStorageAvailable(): Promise<boolean> {
  return (await getProductivityStorageStatus()) === "available";
}

export async function createTask(
  userJid: string,
  description: string,
): Promise<BotTask> {
  const value = description.trim();
  if (!value || value.length > 1_000) throw new Error("Invalid task description.");

  const { data, error } = await requireSupabase()
    .from("bot_tasks")
    .insert({ user_jid: userJid, description: value })
    .select("id, user_jid, description, status, created_at, updated_at, completed_at")
    .single<BotTask>();
  if (error) throw error;
  return data;
}

export async function listTasks(
  userJid: string,
  status: TaskStatus | "all" = "pending",
): Promise<BotTask[]> {
  let query = requireSupabase()
    .from("bot_tasks")
    .select("id, user_jid, description, status, created_at, updated_at, completed_at")
    .eq("user_jid", userJid)
    .order("created_at", { ascending: false })
    .limit(30);
  if (status !== "all") query = query.eq("status", status);

  const { data, error } = await query.returns<BotTask[]>();
  if (error) throw error;
  return data ?? [];
}

export async function setTaskStatus(
  userJid: string,
  taskId: string,
  status: "completed" | "cancelled",
): Promise<BotTask | null> {
  const now = new Date().toISOString();
  const { data, error } = await requireSupabase()
    .from("bot_tasks")
    .update({
      status,
      updated_at: now,
      completed_at: status === "completed" ? now : null,
    })
    .eq("id", taskId)
    .eq("user_jid", userJid)
    .eq("status", "pending")
    .select("id, user_jid, description, status, created_at, updated_at, completed_at")
    .maybeSingle<BotTask>();
  if (error) throw error;
  return data;
}

export async function createReminder(
  userJid: string,
  message: string,
  remindAt: Date,
  timezone: string,
): Promise<BotReminder> {
  const value = message.trim();
  if (!value || value.length > 1_000 || !Number.isFinite(remindAt.getTime())) {
    throw new Error("Invalid reminder.");
  }
  if (remindAt.getTime() <= Date.now()) {
    throw new Error("Reminder time must be in the future.");
  }

  const { data, error } = await requireSupabase()
    .from("bot_reminders")
    .insert({
      user_jid: userJid,
      message: value,
      remind_at: remindAt.toISOString(),
      timezone,
    })
    .select("id, user_jid, message, remind_at, timezone, status, created_at, sent_at")
    .single<BotReminder>();
  if (error) throw error;
  return data;
}

export async function listReminders(
  userJid: string,
  status: ReminderStatus | "all" = "pending",
): Promise<BotReminder[]> {
  let query = requireSupabase()
    .from("bot_reminders")
    .select("id, user_jid, message, remind_at, timezone, status, created_at, sent_at")
    .eq("user_jid", userJid)
    .order("remind_at", { ascending: true })
    .limit(30);
  if (status !== "all") query = query.eq("status", status);

  const { data, error } = await query.returns<BotReminder[]>();
  if (error) throw error;
  return data ?? [];
}

export async function cancelReminder(
  userJid: string,
  reminderId: string,
): Promise<BotReminder | null> {
  const { data, error } = await requireSupabase()
    .from("bot_reminders")
    .update({ status: "cancelled" })
    .eq("id", reminderId)
    .eq("user_jid", userJid)
    .eq("status", "pending")
    .select("id, user_jid, message, remind_at, timezone, status, created_at, sent_at")
    .maybeSingle<BotReminder>();
  if (error) throw error;
  return data;
}

export async function listDueReminders(now = new Date()): Promise<BotReminder[]> {
  const { data, error } = await requireSupabase()
    .from("bot_reminders")
    .select("id, user_jid, message, remind_at, timezone, status, created_at, sent_at")
    .eq("status", "pending")
    .lte("remind_at", now.toISOString())
    .order("remind_at", { ascending: true })
    .limit(50)
    .returns<BotReminder[]>();
  if (error) throw error;
  return data ?? [];
}

export async function markReminderSent(reminderId: string): Promise<void> {
  const { error } = await requireSupabase()
    .from("bot_reminders")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", reminderId)
    .eq("status", "pending");
  if (error) throw error;
}

export async function recordUsage(userJid: string, feature: string): Promise<void> {
  try {
    const { error } = await requireSupabase()
      .from("bot_usage_events")
      .insert({ user_jid: userJid, feature });
    if (error) throw error;
  } catch (error) {
    console.warn(
      "Não foi possível registar utilização.",
      error instanceof Error ? error.message : "Unknown error.",
    );
  }
}

export async function getPersonalUsage(userJid: string): Promise<{
  tasks: number;
  reminders: number;
  operations: number;
}> {
  const supabase = requireSupabase();
  const [tasks, reminders, operations] = await Promise.all([
    supabase.from("bot_tasks").select("id", { count: "exact", head: true }).eq("user_jid", userJid),
    supabase.from("bot_reminders").select("id", { count: "exact", head: true }).eq("user_jid", userJid),
    supabase.from("bot_usage_events").select("id", { count: "exact", head: true }).eq("user_jid", userJid),
  ]);
  const error = tasks.error ?? reminders.error ?? operations.error;
  if (error) throw error;
  return {
    tasks: tasks.count ?? 0,
    reminders: reminders.count ?? 0,
    operations: operations.count ?? 0,
  };
}

export async function getOwnerStats(): Promise<{
  users: number;
  tasks: number;
  pendingReminders: number;
  operations: number;
}> {
  const supabase = requireSupabase();
  const [users, tasks, reminders, operations] = await Promise.all([
    supabase.from("bot_users").select("user_jid", { count: "exact", head: true }),
    supabase.from("bot_tasks").select("id", { count: "exact", head: true }),
    supabase.from("bot_reminders").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("bot_usage_events").select("id", { count: "exact", head: true }),
  ]);
  const error = users.error ?? tasks.error ?? reminders.error ?? operations.error;
  if (error) throw error;
  return {
    users: users.count ?? 0,
    tasks: tasks.count ?? 0,
    pendingReminders: reminders.count ?? 0,
    operations: operations.count ?? 0,
  };
}
