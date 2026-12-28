import { getSupabaseClient } from "./supabase.client.js";
import { recordSupabaseCheck, recordSupabaseWrite } from "../services/supabase-health.service.js";
import { recordFeatureResult, recordServiceHealth } from "../services/owner-alert.service.js";

export type TaskStatus = "pending" | "completed" | "cancelled";
export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type ReminderStatus = "pending" | "sending" | "sent" | "cancelled" | "failed";
export type ReminderKind = "free" | "task";
export type ReminderScheduleKind = "custom" | "task_due_3_days" | "task_due_1_day" | "task_due_day";

export interface BotTask {
  id: string;
  user_jid: string;
  description: string;
  title: string;
  priority: TaskPriority;
  due_at: string | null;
  status: TaskStatus;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface BotReminder {
  id: string;
  user_jid: string;
  message: string;
  title: string;
  task_id: string | null;
  reminder_kind: ReminderKind;
  schedule_kind: ReminderScheduleKind;
  remind_at: string;
  timezone: string;
  status: ReminderStatus;
  created_at: string;
  sent_at: string | null;
  attempt_count: number;
  next_attempt_at: string | null;
  last_error: string | null;
}

const TASK_COLUMNS = "id, user_jid, title, priority, description, due_at, status, created_at, updated_at, completed_at";
const REMINDER_COLUMNS = "id, user_jid, title, message, task_id, reminder_kind, schedule_kind, remind_at, timezone, status, created_at, sent_at, attempt_count, next_attempt_at, last_error";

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
  const startedAt = performance.now();
  const supabase = getSupabaseClient();
  if (!supabase) {
    recordSupabaseCheck("not_configured", performance.now() - startedAt);
    return "not_configured";
  }

  try {
    const [profiles, tasks, reminders, events, conversations, deliveries] = await Promise.all([
      supabase.from("bot_users").select("user_jid").limit(1),
      supabase.from("bot_tasks").select("id, title, priority, due_at").limit(1),
      supabase.from("bot_reminders").select("id, title, task_id, reminder_kind, schedule_kind, attempt_count").limit(1),
      supabase.from("bot_usage_events").select("id").limit(1),
      supabase.from("bot_conversations").select("productivity_flow").limit(1),
      supabase.from("bot_reminder_deliveries").select("id").limit(1),
    ]);
    const error = profiles.error ?? tasks.error ?? reminders.error ?? events.error ?? conversations.error ?? deliveries.error;
    const status: ProductivityStorageStatus = !error
      ? "available"
      : error.code === "PGRST205" || error.code === "PGRST204" || error.code === "42P01" || error.code === "42703"
        ? "schema_missing"
        : "unavailable";
    recordSupabaseCheck(status, performance.now() - startedAt);
    void recordServiceHealth("Supabase", status === "available", status === "available" ? "Ligação e tabelas necessárias verificadas." : `Verificação falhou: ${status}.`);
    return status;
  } catch {
    recordSupabaseCheck("unavailable", performance.now() - startedAt);
    void recordServiceHealth("Supabase", false, "A verificação da ligação à base de dados falhou.");
    return "unavailable";
  }
}

export async function getOwnerPanelStorageStatus(): Promise<ProductivityStorageStatus> {
  const supabase = getSupabaseClient();
  if (!supabase) return "not_configured";
  try {
    const [activity, settings, adminEvents, alerts] = await Promise.all([
      supabase.from("bot_daily_activity").select("user_jid").limit(1),
      supabase.from("bot_feature_settings").select("feature").limit(1),
      supabase.from("bot_admin_events").select("id").limit(1),
      supabase.from("bot_admin_alert_settings").select("singleton").limit(1),
    ]);
    const error = activity.error ?? settings.error ?? adminEvents.error ?? alerts.error;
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
  task: { title: string; priority: TaskPriority; description: string; dueAt: Date | null },
): Promise<BotTask> {
  const title = task.title.trim();
  const description = task.description.trim();
  if (!title || title.length > 120 || !description || description.length > 1_000) throw new Error("Invalid task details.");
  if (task.dueAt && (!Number.isFinite(task.dueAt.getTime()) || task.dueAt.getTime() <= Date.now())) throw new Error("Task due date must be in the future.");

  const { data, error } = await requireSupabase()
    .from("bot_tasks")
    .insert({ user_jid: userJid, title, priority: task.priority, description, due_at: task.dueAt?.toISOString() ?? null })
    .select(TASK_COLUMNS)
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
    .select(TASK_COLUMNS)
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
  const { data, error } = await requireSupabase().rpc("complete_bot_task", {
    p_user_jid: userJid,
    p_task_id: taskId,
    p_status: status,
  });
  if (error) throw error;
  if (!data) return null;
  return getTask(userJid, taskId);
}

export async function getTask(userJid: string, taskId: string): Promise<BotTask | null> {
  const { data, error } = await requireSupabase().from("bot_tasks").select(TASK_COLUMNS)
    .eq("id", taskId).eq("user_jid", userJid).maybeSingle<BotTask>();
  if (error) throw error;
  return data;
}

export async function searchTasks(userJid: string, query: string): Promise<BotTask[]> {
  const value = query.trim().replace(/[(),]/g, " ").slice(0, 100);
  if (!value) return [];
  const { data, error } = await requireSupabase().from("bot_tasks").select(TASK_COLUMNS)
    .eq("user_jid", userJid).or(`title.ilike.%${value}%,description.ilike.%${value}%`)
    .order("created_at", { ascending: false }).limit(30).returns<BotTask[]>();
  if (error) throw error;
  return data ?? [];
}

export async function updateTask(
  userJid: string,
  taskId: string,
  patch: Partial<Pick<BotTask, "title" | "priority" | "description" | "due_at">>,
): Promise<BotTask | null> {
  const values: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.title !== undefined) values.title = patch.title.trim();
  if (patch.priority !== undefined) values.priority = patch.priority;
  if (patch.description !== undefined) values.description = patch.description.trim();
  if (patch.due_at !== undefined) values.due_at = patch.due_at;
  if (patch.title !== undefined && (!String(patch.title).trim() || String(patch.title).trim().length > 120)) throw new Error("Task title must contain 1 to 120 characters.");
  if (patch.description !== undefined && (!String(patch.description).trim() || String(patch.description).trim().length > 1_000)) throw new Error("Task description must contain 1 to 1000 characters.");
  const { data, error } = await requireSupabase().from("bot_tasks").update(values)
    .eq("id", taskId).eq("user_jid", userJid).eq("status", "pending")
    .select(TASK_COLUMNS).maybeSingle<BotTask>();
  if (error) throw error;
  return data;
}

export async function updateTaskDescription(
  userJid: string,
  taskId: string,
  description: string,
): Promise<BotTask | null> {
  const value = description.trim();
  if (!value || value.length > 1_000) throw new Error("Invalid task description.");
  const { data, error } = await requireSupabase()
    .from("bot_tasks")
    .update({ description: value, updated_at: new Date().toISOString() })
    .eq("id", taskId)
    .eq("user_jid", userJid)
    .eq("status", "pending")
    .select(TASK_COLUMNS)
    .maybeSingle<BotTask>();
  if (error) throw error;
  return data;
}

export async function createReminder(
  userJid: string,
  reminder: { title: string; message: string; remindAt: Date; timezone: string; taskId?: string | null; scheduleKind?: ReminderScheduleKind },
): Promise<BotReminder> {
  const value = reminder.message.trim();
  const title = reminder.title.trim();
  if (!title || title.length > 120 || !value || value.length > 1_000 || !Number.isFinite(reminder.remindAt.getTime())) {
    throw new Error("Invalid reminder.");
  }
  if (reminder.remindAt.getTime() <= Date.now()) {
    throw new Error("Reminder time must be in the future.");
  }

  const { data, error } = await requireSupabase()
    .from("bot_reminders")
    .insert({
      user_jid: userJid,
      title,
      message: value,
      remind_at: reminder.remindAt.toISOString(),
      timezone: reminder.timezone,
      task_id: reminder.taskId ?? null,
      reminder_kind: reminder.taskId ? "task" : "free",
      schedule_kind: reminder.scheduleKind ?? "custom",
    })
    .select(REMINDER_COLUMNS)
    .single<BotReminder>();
  if (error) throw error;
  return data;
}

export async function listReminders(
  userJid: string,
  status: ReminderStatus | "all" = "pending",
  kind?: ReminderKind,
  taskId?: string,
): Promise<BotReminder[]> {
  let query = requireSupabase()
    .from("bot_reminders")
    .select(REMINDER_COLUMNS)
    .eq("user_jid", userJid)
    .order("remind_at", { ascending: true })
    .limit(30);
  if (status !== "all") query = query.eq("status", status);
  if (kind) query = query.eq("reminder_kind", kind);
  if (taskId) query = query.eq("task_id", taskId);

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
    .in("status", ["pending", "failed"])
    .select(REMINDER_COLUMNS)
    .maybeSingle<BotReminder>();
  if (error) throw error;
  return data;
}

export async function updateReminder(
  userJid: string,
  reminderId: string,
  message: string,
  remindAt: Date,
  timezone: string,
): Promise<BotReminder | null> {
  const value = message.trim();
  if (!value || value.length > 1_000 || !Number.isFinite(remindAt.getTime()) || remindAt.getTime() <= Date.now()) {
    throw new Error("Invalid reminder update.");
  }
  const { data, error } = await requireSupabase()
    .from("bot_reminders")
    .update({ title: value.slice(0, 120), message: value, remind_at: remindAt.toISOString(), timezone, next_attempt_at: null, last_error: null })
    .eq("id", reminderId)
    .eq("user_jid", userJid)
    .eq("status", "pending")
    .select(REMINDER_COLUMNS)
    .maybeSingle<BotReminder>();
  if (error) throw error;
  return data;
}

export async function updateReminderDetails(
  userJid: string,
  reminderId: string,
  patch: { title?: string; message?: string; remindAt?: Date; scheduleKind?: ReminderScheduleKind },
): Promise<BotReminder | null> {
  const values: Record<string, unknown> = {};
  if (patch.title !== undefined) values.title = patch.title.trim();
  if (patch.message !== undefined) values.message = patch.message.trim();
  if (patch.remindAt !== undefined) values.remind_at = patch.remindAt.toISOString();
  if (patch.scheduleKind !== undefined) values.schedule_kind = patch.scheduleKind;
  if (patch.remindAt !== undefined) values.next_attempt_at = null;
  if (patch.title !== undefined && (!patch.title.trim() || patch.title.trim().length > 120)) throw new Error("Reminder title must contain 1 to 120 characters.");
  if (patch.message !== undefined && (!patch.message.trim() || patch.message.trim().length > 1_000)) throw new Error("Reminder description must contain 1 to 1000 characters.");
  if (patch.remindAt && (!Number.isFinite(patch.remindAt.getTime()) || patch.remindAt.getTime() <= Date.now())) throw new Error("Reminder time must be in the future.");
  const { data, error } = await requireSupabase().from("bot_reminders").update(values)
    .eq("id", reminderId).eq("user_jid", userJid).eq("status", "pending")
    .select(REMINDER_COLUMNS).maybeSingle<BotReminder>();
  if (error) throw error;
  return data;
}

export async function listDueReminders(now = new Date()): Promise<BotReminder[]> {
  const { data, error } = await requireSupabase().rpc("claim_due_bot_reminders", { p_limit: 50, p_now: now.toISOString() });
  if (error) throw error;
  return data ?? [];
}

export async function markReminderSent(reminderId: string, whatsappMessageId: string | null = null): Promise<void> {
  const { error } = await requireSupabase().rpc("finish_bot_reminder_delivery", { p_reminder_id: reminderId, p_whatsapp_message_id: whatsappMessageId });
  if (error) throw error;
}

export async function failReminderDelivery(reminderId: string, errorMessage: string): Promise<void> {
  const { error } = await requireSupabase().rpc("fail_bot_reminder_delivery", {
    p_reminder_id: reminderId,
    p_error: errorMessage.slice(0, 500),
    p_retry_after_seconds: 60,
  });
  if (error) throw error;
}

export async function recordUsage(userJid: string, feature: string): Promise<void> {
  await recordUsageResult(userJid, feature, "completed");
}

export async function recordUsageResult(
  userJid: string,
  feature: string,
  status: "completed" | "failed",
  options: { durationMs?: number; errorCode?: string } = {},
): Promise<void> {
  void recordFeatureResult(feature, status === "completed");
  if (!getSupabaseClient()) return;
  try {
    const { error } = await requireSupabase()
      .from("bot_usage_events")
      .insert({
        user_jid: userJid,
        feature,
        status,
        duration_ms: options.durationMs,
        error_code: options.errorCode?.slice(0, 80),
      });
    if (error) throw error;
    recordSupabaseWrite(true);
    void recordServiceHealth("Supabase usage writes", true, "O evento de utilização foi persistido.");
    if (status === "failed") {
      await writeAdminEvent("feature_operation_failed", `${feature}: ${options.errorCode ?? "unknown"}`, "error", userJid);
    }
  } catch (error) {
    recordSupabaseWrite(false);
    void recordServiceHealth("Supabase usage writes", false, "A gravação do evento de utilização falhou.");
    console.warn(
      "Não foi possível registar utilização.",
      error instanceof Error ? error.message : "Unknown error.",
    );
  }
}

export async function recordMessageActivity(
  userJid: string,
  direction: "received" | "sent",
  conversationStarted = false,
): Promise<void> {
  if (!getSupabaseClient()) return;
  try {
    const { error } = await requireSupabase().rpc("record_bot_message_activity", {
      p_user_jid: userJid,
      p_direction: direction,
      p_conversation_started: conversationStarted,
    });
    if (error) throw error;
    recordSupabaseWrite(true);
    void recordServiceHealth("Supabase activity writes", true, "A gravação agregada de atividade foi concluída.");
  } catch (error) {
    recordSupabaseWrite(false);
    void recordServiceHealth("Supabase activity writes", false, "A gravação agregada de atividade falhou.");
    await writeAdminEvent("persistence_failed", "Falha ao registar atividade agregada de mensagens.", "error", userJid);
    console.warn(
      "Não foi possível registar atividade do bot.",
      error instanceof Error ? error.message : "Unknown error.",
    );
  }
}

export interface OwnerUserStats {
  total: number;
  activeToday: number;
  active7Days: number;
  active30Days: number;
  newToday: number;
  newThisWeek: number;
  newThisMonth: number;
  recent: Array<{ user_jid: string; display_name: string | null; last_seen_at: string | null }>;
}

export async function getOwnerUserStats(now = new Date()): Promise<OwnerUserStats> {
  const supabase = requireSupabase();
  const maputoNow = new Date(now.getTime() + 2 * 60 * 60_000);
  const maputoMidnight = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day) - 2 * 60 * 60_000).toISOString();
  const year = maputoNow.getUTCFullYear();
  const month = maputoNow.getUTCMonth();
  const day = maputoNow.getUTCDate();
  const todayStart = maputoMidnight(year, month, day);
  const mondayOffset = (maputoNow.getUTCDay() + 6) % 7;
  const weekStart = maputoMidnight(year, month, day - mondayOffset);
  const monthStart = maputoMidnight(year, month, 1);
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  const [total, activeToday, active7Days, active30Days, newToday, new7Days, new30Days, recent] = await Promise.all([
    supabase.from("bot_users").select("user_jid", { count: "exact", head: true }),
    supabase.from("bot_users").select("user_jid", { count: "exact", head: true }).gte("last_seen_at", todayStart),
    supabase.from("bot_users").select("user_jid", { count: "exact", head: true }).gte("last_seen_at", daysAgo(7)),
    supabase.from("bot_users").select("user_jid", { count: "exact", head: true }).gte("last_seen_at", daysAgo(30)),
    supabase.from("bot_users").select("user_jid", { count: "exact", head: true }).gte("created_at", todayStart),
    supabase.from("bot_users").select("user_jid", { count: "exact", head: true }).gte("created_at", weekStart),
    supabase.from("bot_users").select("user_jid", { count: "exact", head: true }).gte("created_at", monthStart),
    supabase.from("bot_users").select("user_jid, display_name, last_seen_at").not("last_seen_at", "is", null).order("last_seen_at", { ascending: false }).limit(5),
  ]);
  const error = total.error ?? activeToday.error ?? active7Days.error ?? active30Days.error ?? newToday.error ?? new7Days.error ?? new30Days.error ?? recent.error;
  if (error) throw error;
  return {
    total: total.count ?? 0,
    activeToday: activeToday.count ?? 0,
    active7Days: active7Days.count ?? 0,
    active30Days: active30Days.count ?? 0,
    newToday: newToday.count ?? 0,
    newThisWeek: new7Days.count ?? 0,
    newThisMonth: new30Days.count ?? 0,
    recent: recent.data ?? [],
  };
}

export interface OwnerFeatureStats {
  feature: string;
  completed: number;
  failed: number;
  successRate: number | null;
}

export async function getOwnerFeatureStats(): Promise<OwnerFeatureStats[]> {
  const { data, error } = await requireSupabase().rpc("get_bot_feature_usage");
  if (error) throw error;
  return (data ?? [])
    .map((row: { feature: string; completed: number; failed: number }) => ({
      feature: row.feature,
      completed: Number(row.completed),
      failed: Number(row.failed),
      successRate: Number(row.completed) + Number(row.failed)
        ? Number(row.completed) / (Number(row.completed) + Number(row.failed)) * 100
        : null,
    }))
    .sort((a: OwnerFeatureStats, b: OwnerFeatureStats) => b.completed + b.failed - (a.completed + a.failed));
}

export async function getOwnerActivityTotals(): Promise<{
  received: number;
  sent: number;
  conversationsStarted: number;
}> {
  const { data, error } = await requireSupabase().rpc("get_bot_activity_totals");
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return {
    received: Number(row?.messages_received ?? 0),
    sent: Number(row?.messages_sent ?? 0),
    conversationsStarted: Number(row?.conversations_started ?? 0),
  };
}

export async function findOwnerUser(identifier: string): Promise<{
  profile: { user_jid: string; display_name: string | null; created_at: string; last_seen_at: string | null; blocked_at: string | null; block_reason: string | null } | null;
  usage: OwnerFeatureStats[];
  activity: { received: number; sent: number; conversationsStarted: number };
}> {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized || normalized.length > 160) throw new Error("Identificador inválido.");
  const supabase = requireSupabase();
  const { data, error } = await supabase.from("bot_users")
    .select("user_jid, display_name, created_at, last_seen_at, blocked_at, block_reason")
    .eq("user_jid", normalized)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { profile: null, usage: [], activity: { received: 0, sent: 0, conversationsStarted: 0 } };
  const { data: events, error: usageError } = await supabase.rpc("get_bot_user_feature_usage", { p_user_jid: normalized });
  if (usageError) throw usageError;
  const { data: activityRows, error: activityError } = await supabase.rpc("get_bot_user_activity", { p_user_jid: normalized });
  if (activityError) throw activityError;
  const grouped = new Map<string, { completed: number; failed: number }>();
  for (const row of events ?? []) {
    grouped.set(row.feature, { completed: Number(row.completed), failed: Number(row.failed) });
  }
  return {
    profile: data,
    activity: {
      received: Number(activityRows?.[0]?.messages_received ?? 0),
      sent: Number(activityRows?.[0]?.messages_sent ?? 0),
      conversationsStarted: Number(activityRows?.[0]?.conversations_started ?? 0),
    },
    usage: [...grouped.entries()].map(([feature, counts]) => ({
      feature, ...counts,
      successRate: counts.completed + counts.failed ? counts.completed / (counts.completed + counts.failed) * 100 : null,
    })).sort((a, b) => b.completed + b.failed - a.completed - a.failed),
  };
}

export async function setUserBlocked(userJid: string, blocked: boolean, reason?: string): Promise<void> {
  const { data, error } = await requireSupabase().from("bot_users")
    .update({ blocked_at: blocked ? new Date().toISOString() : null, block_reason: blocked ? reason?.slice(0, 200) ?? null : null })
    .eq("user_jid", userJid).select("user_jid").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Utilizador não encontrado.");
}

export async function isUserBlocked(userJid: string): Promise<boolean> {
  const { data, error } = await requireSupabase().from("bot_users")
    .select("blocked_at").eq("user_jid", userJid).maybeSingle();
  if (error) throw error;
  return Boolean(data?.blocked_at);
}

export async function getBlockedUsers(): Promise<Array<{ user_jid: string; display_name: string | null; blocked_at: string | null }>> {
  const { data, error } = await requireSupabase().from("bot_users")
    .select("user_jid, display_name, blocked_at").not("blocked_at", "is", null)
    .order("blocked_at", { ascending: false }).limit(30);
  if (error) throw error;
  return data ?? [];
}

export async function getFeatureSettings(): Promise<Record<string, boolean>> {
  const { data, error } = await requireSupabase().from("bot_feature_settings").select("feature, enabled");
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((row) => [row.feature, row.enabled]));
}

export async function setFeatureEnabled(feature: string, enabled: boolean, ownerJid: string): Promise<void> {
  const { error } = await requireSupabase().from("bot_feature_settings")
    .upsert({ feature, enabled, updated_at: new Date().toISOString(), updated_by: ownerJid }, { onConflict: "feature" });
  if (error) throw error;
}

export async function writeAdminEvent(eventType: string, detail: string, severity: "info" | "warning" | "error" = "info", subjectJid?: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { error } = await supabase.from("bot_admin_events").insert({ event_type: eventType, detail: detail.slice(0, 500), severity, subject_jid: subjectJid });
  if (error) console.warn("Não foi possível guardar evento administrativo.", error.message);
}

export async function getRecentAdminEvents(severity?: "warning" | "error"): Promise<Array<{ event_type: string; severity: string; detail: string; created_at: string }>> {
  let query = requireSupabase().from("bot_admin_events").select("event_type, severity, detail, created_at").order("created_at", { ascending: false }).limit(20);
  if (severity) query = query.eq("severity", severity);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function getAlertSetting(): Promise<boolean> {
  const { data, error } = await requireSupabase().from("bot_admin_alert_settings").select("enabled").eq("singleton", true).single();
  if (error) throw error;
  return data.enabled;
}

export async function setAlertSetting(enabled: boolean): Promise<void> {
  const { error } = await requireSupabase().from("bot_admin_alert_settings").upsert({ singleton: true, enabled, updated_at: new Date().toISOString() }, { onConflict: "singleton" });
  if (error) throw error;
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
