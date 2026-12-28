import type { WASocket } from "@whiskeysockets/baileys";
import { renderBotReply } from "../commands/command.handler.js";
import {
  isProductivityStorageAvailable,
  createReminder,
  listDueReminders,
  markReminderSent,
  failReminderDelivery,
  recordMessageActivity,
  updateReminder,
  type BotReminder,
} from "../database/productivity.repository.js";
import { recordWhatsAppMessage } from "./system.service.js";

export interface ParsedReminder {
  message: string;
  remindAt: Date;
  timezone: string;
}

export interface ParsedReminderEdit {
  id: string;
  message: string;
  remindAt: Date;
  timezone: string;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function zonedLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): Date {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  let guess = targetAsUtc;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const representedAsUtc = Date.UTC(
      Number(value.year),
      Number(value.month) - 1,
      Number(value.day),
      Number(value.hour),
      Number(value.minute),
    );
    guess += targetAsUtc - representedAsUtc;
  }
  return new Date(guess);
}

function parseClock(hourText: string, minuteText?: string): [number, number] | null {
  const hour = Number(hourText);
  const minute = Number(minuteText ?? 0);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return [hour, minute];
}

export function parseReminderRequest(
  text: string,
  timezone = process.env.DEFAULT_TIMEZONE?.trim() || "Africa/Maputo",
  now = new Date(),
): ParsedReminder | undefined {
  const normalized = normalize(text);
  const relative = normalized.match(
    /^(?:!lembrete\s+|lembra(?:-me)?\s+|remind me\s+)?daqui a\s+(\d+)\s*(minutos?|mins?|m|horas?|h|dias?)\s+(?:de|para)\s+(.+)$/,
  );
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2]!;
    const multiplier = unit.startsWith("min") || unit === "m"
      ? 60_000
      : unit.startsWith("h")
        ? 3_600_000
        : 86_400_000;
    const remindAt = new Date(now.getTime() + amount * multiplier);
    if (amount < 1 || amount > 365 * 24 || !Number.isFinite(remindAt.getTime())) {
      return undefined;
    }
    return { message: relative[3]!.trim(), remindAt, timezone };
  }

  const datePart = normalized.match(
    /^(?:!lembrete\s+|lembra(?:-me)?\s+|remind me\s+)?(amanha|hoje)\s+(?:as|a)\s+(\d{1,2})(?::(\d{2}))?h?\s+(?:de|para)\s+(.+)$/,
  );
  if (datePart) {
    const clock = parseClock(datePart[2]!, datePart[3]);
    if (!clock) return undefined;
    const localNow = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const parts = Object.fromEntries(localNow.map((part) => [part.type, part.value]));
    const dayOffset = datePart[1] === "amanha" ? 1 : 0;
    const localDate = new Date(
      Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + dayOffset),
    );
    const remindAt = zonedLocalToUtc(
      localDate.getUTCFullYear(),
      localDate.getUTCMonth() + 1,
      localDate.getUTCDate(),
      clock[0],
      clock[1],
      timezone,
    );
    if (remindAt <= now) return undefined;
    return { message: datePart[4]!.trim(), remindAt, timezone };
  }

  const explicit = normalized.match(
    /^!lembrete\s+(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})\s*\|\s*(.+)$/,
  );
  if (explicit) {
    const clock = parseClock(explicit[4]!, explicit[5]);
    if (!clock) return undefined;
    const year = Number(explicit[1]);
    const month = Number(explicit[2]);
    const day = Number(explicit[3]);
    const calendarDate = new Date(Date.UTC(year, month - 1, day));
    if (
      calendarDate.getUTCFullYear() !== year ||
      calendarDate.getUTCMonth() + 1 !== month ||
      calendarDate.getUTCDate() !== day
    ) return undefined;
    const remindAt = zonedLocalToUtc(
      year,
      month,
      day,
      clock[0],
      clock[1],
      timezone,
    );
    if (remindAt <= now) {
      return undefined;
    }
    return { message: explicit[6]!.trim(), remindAt, timezone };
  }
  return undefined;
}

export async function createReminderFromText(
  userJid: string,
  text: string,
): Promise<BotReminder | undefined> {
  const parsed = parseReminderRequest(text);
  if (!parsed) return undefined;
  return createReminder(userJid, {
    title: parsed.message.slice(0, 120),
    message: parsed.message,
    remindAt: parsed.remindAt,
    timezone: parsed.timezone,
  });
}

export function parseReminderEditRequest(
  text: string,
  timezone = process.env.DEFAULT_TIMEZONE?.trim() || "Africa/Maputo",
  now = new Date(),
): ParsedReminderEdit | undefined {
  const match = text.trim().match(
    /^(?:!editar-lembrete|!edit-reminder|(?:edita|editar|altera|alterar|muda|mudar)\s+(?:o\s+)?lembrete)\s+([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})\s*(?:\|\s*|(?:para|com)\s+)(.+)$/i,
  );
  if (!match) return undefined;
  const parsed = parseReminderRequest(match[2]!, timezone, now);
  if (!parsed) return undefined;
  return { id: match[1]!, ...parsed };
}

export async function updateReminderFromText(
  userJid: string,
  text: string,
): Promise<BotReminder | null | undefined> {
  const parsed = parseReminderEditRequest(text);
  if (!parsed) return undefined;
  return updateReminder(userJid, parsed.id, parsed.message, parsed.remindAt, parsed.timezone);
}

let schedulerTimer: ReturnType<typeof setInterval> | undefined;
let schedulerStarting = false;
let dispatchInProgress = false;
let activeSocket: WASocket | undefined;

export async function dispatchDueReminders(socket: WASocket): Promise<number> {
  if (dispatchInProgress) return 0;
  dispatchInProgress = true;
  try {
    const due = await listDueReminders();
    let sent = 0;
    for (const reminder of due) {
      try {
        const sentMessage = await socket.sendMessage(reminder.user_jid, {
          text: renderBotReply(`◈ Lembrete\n\n${reminder.message}`),
        });
        recordWhatsAppMessage("sent");
        void recordMessageActivity(reminder.user_jid, "sent");
        await markReminderSent(reminder.id, sentMessage?.key?.id ?? null);
        sent += 1;
      } catch (error) {
        console.error(
          "Could not deliver reminder.",
          error instanceof Error ? error.message : "Unknown error.",
        );
        await failReminderDelivery(reminder.id, error instanceof Error ? error.message : "Unknown delivery error.")
          .catch((failure) => console.error("Could not record reminder delivery failure.", failure instanceof Error ? failure.message : "Unknown error."));
      }
    }
    return sent;
  } finally {
    dispatchInProgress = false;
  }
}

export function startReminderScheduler(socket: WASocket): void {
  activeSocket = socket;
  if (schedulerTimer || schedulerStarting) return;
  schedulerStarting = true;

  void isProductivityStorageAvailable()
    .then((available) => {
      schedulerStarting = false;
      if (!available) {
        console.info("Reminder scheduler is paused: Supabase productivity tables are unavailable.");
        return;
      }

      schedulerTimer = setInterval(() => {
        if (!activeSocket) return;
        void dispatchDueReminders(activeSocket).catch((error) => {
          console.error(
            "Reminder dispatch failed.",
            error instanceof Error ? error.message : "Unknown error.",
          );
        });
      }, 30_000);
      schedulerTimer.unref();
      void dispatchDueReminders(socket).catch((error) => {
        console.error(
          "Initial reminder dispatch failed.",
          error instanceof Error ? error.message : "Unknown error.",
        );
      });
    })
    .catch((error) => {
      schedulerStarting = false;
      console.error(
        "Could not check reminder storage; WhatsApp will stay connected.",
        error instanceof Error ? error.message : "Unknown error.",
      );
    });
}
