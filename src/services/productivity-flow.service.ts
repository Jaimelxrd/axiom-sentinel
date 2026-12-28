import {
  cancelReminder,
  createReminder,
  createTask,
  getTask,
  listReminders,
  listTasks,
  recordUsage,
  searchTasks,
  setTaskStatus,
  updateReminderDetails,
  updateTask,
  type BotReminder,
  type BotTask,
  type ReminderScheduleKind,
  type TaskPriority,
  type TaskStatus,
} from "../database/productivity.repository.js";
import {
  getConversationState,
  saveConversationState,
  type ProductivityFlow,
} from "../database/conversation.repository.js";
import { parseReminderRequest } from "./reminder.service.js";
import { logInternalError } from "./error-handler.service.js";

type Reply = (text: string) => Promise<void>;
const TZ = () => process.env.DEFAULT_TIMEZONE?.trim() || "Africa/Maputo";

const TASK_MENU = [
  "◈ GESTÃO DE TAREFAS",
  "1 · Criar nova tarefa",
  "2 · Ver todas as tarefas",
  "3 · Editar tarefa",
  "4 · Concluir tarefa",
  "5 · Eliminar tarefa",
  "6 · Ver tarefas pendentes",
  "7 · Ver tarefas concluídas",
  "8 · Pesquisar tarefa",
  "Responde com o número. !menu regressa; !cancelar interrompe.",
].join("\n");

const REMINDER_MENU = [
  "◈ LEMBRETES",
  "1 · Criar lembrete",
  "2 · Ver lembretes",
  "3 · Editar lembrete",
  "4 · Eliminar lembrete",
  "5 · Lembretes de tarefas",
  "6 · Lembretes livres",
  "Responde com o número. !menu regressa; !cancelar interrompe.",
].join("\n");

function textValue(draft: Record<string, unknown>, key: string): string {
  const value = draft[key];
  return typeof value === "string" ? value : "";
}

function yes(text: string): boolean {
  return /^(?:sim|s|confirmar|confirma|1)$/i.test(text.trim());
}

function no(text: string): boolean {
  return /^(?:nao|não|n|2)$/i.test(text.trim());
}

function priorityFromInput(input: string): TaskPriority | undefined {
  const values: Record<string, TaskPriority> = {
    "1": "low", baixa: "low", baixo: "low",
    "2": "medium", media: "medium", medio: "medium",
    "3": "high", alta: "high", alto: "high",
    "4": "urgent", urgente: "urgent",
  };
  return values[input.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()];
}

function priorityLabel(priority: TaskPriority): string {
  return ({ low: "Baixa", medium: "Média", high: "Alta", urgent: "Urgente" })[priority];
}

function dueDate(input: string): Date | null | undefined {
  if (/^(?:sem prazo|sem data|nenhuma|não|nao|pular)$/i.test(input.trim())) return null;
  const match = input.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  const parsed = parseReminderRequest(`!lembrete ${match[1]}-${match[2]}-${match[3]} 23:59 | prazo`, TZ());
  return parsed?.remindAt;
}

function reminderAt(date: string, time: string, description: string): Date | undefined {
  const safeTime = time.trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!safeTime) return undefined;
  const hour = Number(safeTime[1]);
  const minute = Number(safeTime[2] ?? "0");
  if (hour > 23 || minute > 59) return undefined;
  const safeDate = date.trim();
  const iso = safeDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!iso) return undefined;
  const parsed = parseReminderRequest(`!lembrete ${iso[1]}-${iso[2]}-${iso[3]} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} | ${description}`, TZ());
  return parsed?.remindAt;
}

function taskListMessage(tasks: BotTask[], title: string): string {
  return [`◈ ${title}`, ...tasks.map((task, index) => `${index + 1} · ${task.title}`), "Escolhe uma tarefa pelo número. Envia !cancelar para voltar."].join("\n");
}

function reminderListMessage(reminders: BotReminder[], title: string): string {
  return [`◈ ${title}`, ...reminders.map((item, index) => `${index + 1} · ${item.title}`), "Escolhe um lembrete pelo número. Envia !cancelar para voltar."].join("\n");
}

function taskDetails(task: BotTask, reminders: BotReminder[]): string {
  return [
    `◈ ${task.title}`,
    `Prioridade: ${priorityLabel(task.priority)}`,
    `Descrição: ${task.description}`,
    `Prazo: ${task.due_at ? new Date(task.due_at).toLocaleString("pt-MZ", { timeZone: TZ() }) : "Sem prazo"}`,
    `Estado: ${task.status === "pending" ? "Pendente" : task.status === "completed" ? "Concluída" : "Eliminada"}`,
    `Lembretes associados: ${reminders.length ? reminders.map((r) => `${r.title} (${new Date(r.remind_at).toLocaleString("pt-MZ", { timeZone: r.timezone })})`).join("; ") : "Nenhum"}`,
    task.status === "pending" ? "1 · Editar  2 · Concluir  3 · Eliminar  0 · Menu de tarefas" : "0 · Menu de tarefas",
  ].join("\n");
}

function reminderDetails(reminder: BotReminder, task: BotTask | null): string {
  const schedule: Record<ReminderScheduleKind, string> = {
    custom: "Personalizada",
    task_due_3_days: "3 dias antes do prazo",
    task_due_1_day: "1 dia antes do prazo",
    task_due_day: "No dia do prazo",
  };
  const status: Record<string, string> = { pending: "Pendente", sending: "A enviar", sent: "Enviado", cancelled: "Eliminado", failed: "Falhou" };
  return [
    `◈ ${reminder.title}`,
    `Descrição: ${reminder.message}`,
    `Data e hora: ${new Date(reminder.remind_at).toLocaleString("pt-MZ", { timeZone: reminder.timezone })}`,
    `Estado: ${status[reminder.status] ?? reminder.status}`,
    `Tipo: ${reminder.reminder_kind === "task" ? "Associado a tarefa" : "Livre"}`,
    `Programação: ${schedule[reminder.schedule_kind]}`,
    `Tarefa: ${task?.title ?? "Nenhuma"}`,
    reminder.status === "pending" ? "1 · Editar  2 · Eliminar  0 · Menu de lembretes" : "0 · Menu de lembretes",
  ].join("\n");
}

async function setFlow(key: string, flow: ProductivityFlow | null): Promise<void> {
  const previous = await getConversationState(key);
  await saveConversationState(key, {
    interaction_mode: flow ? "feature" : "navigation",
    pending_action: flow?.kind ?? null,
    productivity_flow: flow,
    ...(flow ? { current_menu: null } : { current_menu: null }),
    clearGeminiHistory: previous.interaction_mode === "chat",
  });
}

async function taskListFlow(key: string, userJid: string, flow: ProductivityFlow, status: TaskStatus | "all", step: string, reply: Reply, title: string): Promise<void> {
  const tasks = await listTasks(userJid, status);
  if (!tasks.length) {
    await setFlow(key, { kind: "tasks", step: "menu", draft: {} });
    await reply(`Não encontrei tarefas nessa lista.\n\n${TASK_MENU}`);
    return;
  }
  await setFlow(key, { ...flow, step, draft: {}, ids: tasks.map((task) => task.id) });
  await reply(taskListMessage(tasks, title));
}

async function reminderListFlow(key: string, userJid: string, flow: ProductivityFlow, reply: Reply, title: string, kind?: "free" | "task"): Promise<void> {
  const reminders = await listReminders(userJid, "all", kind);
  if (!reminders.length) {
    await setFlow(key, { kind: "reminders", step: "menu", draft: {} });
    await reply(`Não encontrei lembretes nessa lista.\n\n${REMINDER_MENU}`);
    return;
  }
  await setFlow(key, { ...flow, step: "reminder_detail_select", draft: {}, ids: reminders.map((item) => item.id) });
  await reply(reminderListMessage(reminders, title));
}

async function handleTaskFlow(key: string, userJid: string, flow: ProductivityFlow, input: string, reply: Reply): Promise<void> {
  const value = input.trim();
  const number = Number(value);
  switch (flow.step) {
    case "menu":
      if (number === 1) { await setFlow(key, { kind: "tasks", step: "create_title", draft: {} }); await reply("Qual é o título da tarefa?"); return; }
      if (number === 2) return taskListFlow(key, userJid, flow, "all", "task_detail_select", reply, "TODAS AS TAREFAS");
      if (number === 3) return taskListFlow(key, userJid, flow, "pending", "task_edit_select", reply, "ESCOLHE A TAREFA A EDITAR");
      if (number === 4) return taskListFlow(key, userJid, flow, "pending", "task_complete_select", reply, "ESCOLHE A TAREFA A CONCLUIR");
      if (number === 5) return taskListFlow(key, userJid, flow, "pending", "task_delete_select", reply, "ESCOLHE A TAREFA A ELIMINAR");
      if (number === 6) return taskListFlow(key, userJid, flow, "pending", "task_detail_select", reply, "TAREFAS PENDENTES");
      if (number === 7) return taskListFlow(key, userJid, flow, "completed", "task_detail_select", reply, "TAREFAS CONCLUÍDAS");
      if (number === 8) { await setFlow(key, { kind: "tasks", step: "search", draft: {} }); await reply("Que palavra ou título devo procurar?"); return; }
      await reply(TASK_MENU); return;
    case "create_title":
      if (!value || value.length > 120) { await reply("O título deve ter entre 1 e 120 caracteres. Qual é o título?"); return; }
      flow.draft.title = value; flow.step = "create_priority"; await setFlow(key, flow);
      await reply("Escolhe a prioridade:\n1 · Baixa\n2 · Média\n3 · Alta\n4 · Urgente"); return;
    case "create_priority": {
      const priority = priorityFromInput(value);
      if (!priority) { await reply("Prioridade inválida. Escolhe 1 (Baixa), 2 (Média), 3 (Alta) ou 4 (Urgente)."); return; }
      flow.draft.priority = priority; flow.step = "create_description"; await setFlow(key, flow);
      await reply("Escreve a descrição da tarefa."); return;
    }
    case "create_description":
      if (!value || value.length > 1_000) { await reply("A descrição deve ter entre 1 e 1000 caracteres. Tenta novamente."); return; }
      flow.draft.description = value; flow.step = "create_due"; await setFlow(key, flow);
      await reply("Indica o prazo no formato AAAA-MM-DD ou responde “sem prazo”."); return;
    case "create_due": {
      const due = dueDate(value);
      if (due === undefined) { await reply("Data inválida ou passada. Usa AAAA-MM-DD ou “sem prazo”."); return; }
      flow.draft.dueAt = due?.toISOString() ?? null; flow.step = "create_confirm"; await setFlow(key, flow);
      await reply(`Confirma a tarefa?\nTítulo: ${textValue(flow.draft, "title")}\nPrioridade: ${priorityLabel(flow.draft.priority as TaskPriority)}\nDescrição: ${textValue(flow.draft, "description")}\nPrazo: ${due ? due.toLocaleString("pt-MZ", { timeZone: TZ() }) : "Sem prazo"}\n\nResponde sim ou não.`); return;
    }
    case "create_confirm":
      if (no(value)) { await setFlow(key, { kind: "tasks", step: "menu", draft: {} }); await reply(`Criação cancelada.\n\n${TASK_MENU}`); return; }
      if (!yes(value)) { await reply("Responde sim para guardar ou não para cancelar."); return; }
      await createTask(userJid, { title: textValue(flow.draft, "title"), priority: flow.draft.priority as TaskPriority, description: textValue(flow.draft, "description"), dueAt: flow.draft.dueAt ? new Date(String(flow.draft.dueAt)) : null });
      await recordUsage(userJid, "task");
      await setFlow(key, { kind: "tasks", step: "menu", draft: {} }); await reply(`Tarefa criada.\n\n${TASK_MENU}`); return;
    case "search": {
      const results = await searchTasks(userJid, value);
      if (!results.length) { await reply("Não encontrei tarefas com esse termo. Escreve outro termo ou !cancelar."); return; }
      await setFlow(key, { kind: "tasks", step: "task_detail_select", draft: {}, ids: results.map((task) => task.id) });
      await reply(taskListMessage(results, "RESULTADOS DA PESQUISA")); return;
    }
    case "task_detail_select":
    case "task_edit_select":
    case "task_complete_select":
    case "task_delete_select": {
      const id = Number.isInteger(number) ? flow.ids?.[number - 1] : undefined;
      const task = id ? await getTask(userJid, id) : null;
      if (!task) { await reply("Selecção inválida. Escolhe um número da lista apresentada."); return; }
      if (flow.step === "task_detail_select") {
        const reminders = await listReminders(userJid, "all", "task", task.id);
        await setFlow(key, { kind: "tasks", step: "task_detail_action", draft: {}, selectedId: task.id });
        await reply(taskDetails(task, reminders)); return;
      }
      if (flow.step === "task_edit_select") {
        await setFlow(key, { kind: "tasks", step: "task_edit_field", draft: {}, selectedId: task.id });
        await reply(`Editar “${task.title}”:\n1 · Título\n2 · Prioridade\n3 · Descrição\n4 · Prazo`); return;
      }
      await setFlow(key, { kind: "tasks", step: flow.step === "task_complete_select" ? "task_complete_confirm" : "task_delete_confirm", draft: {}, selectedId: task.id });
      await reply(`Confirma ${flow.step === "task_complete_select" ? "concluir" : "eliminar"} “${task.title}”? Responde sim ou não.`); return;
    }
    case "task_detail_action": {
      const task = flow.selectedId ? await getTask(userJid, flow.selectedId) : null;
      if (!task) { await setFlow(key, { kind: "tasks", step: "menu", draft: {} }); await reply(TASK_MENU); return; }
      if (number === 1 && task.status === "pending") { await setFlow(key, { kind: "tasks", step: "task_edit_field", draft: {}, selectedId: task.id }); await reply("1 · Título\n2 · Prioridade\n3 · Descrição\n4 · Prazo"); return; }
      if ((number === 2 || number === 3) && task.status === "pending") { await setFlow(key, { ...flow, step: number === 2 ? "task_complete_confirm" : "task_delete_confirm" }); await reply(`Confirma ${number === 2 ? "concluir" : "eliminar"} “${task.title}”? Responde sim ou não.`); return; }
      await setFlow(key, { kind: "tasks", step: "menu", draft: {} }); await reply(TASK_MENU); return;
    }
    case "task_edit_field": {
      const field: Record<string, string> = { "1": "title", "2": "priority", "3": "description", "4": "due_at" };
      if (!field[value]) { await reply("Escolhe 1 (Título), 2 (Prioridade), 3 (Descrição) ou 4 (Prazo)."); return; }
      flow.draft.field = field[value]; flow.step = "task_edit_value"; await setFlow(key, flow);
      await reply(field[value] === "priority" ? "Nova prioridade: 1 Baixa, 2 Média, 3 Alta ou 4 Urgente." : field[value] === "due_at" ? "Novo prazo AAAA-MM-DD, ou “sem prazo”." : `Envia o novo ${field[value] === "title" ? "título" : "texto da descrição"}.`); return;
    }
    case "task_edit_value": {
      const field = textValue(flow.draft, "field");
      let proposed: unknown = value;
      if (field === "priority") proposed = priorityFromInput(value);
      if (field === "due_at") {
        const date = dueDate(value); if (date === undefined) { await reply("Data inválida ou passada. Usa AAAA-MM-DD ou “sem prazo”."); return; }
        proposed = date?.toISOString() ?? null;
      }
      if (field === "title" && (!value || value.length > 120)) { await reply("O título deve ter entre 1 e 120 caracteres."); return; }
      if (field === "description" && (!value || value.length > 1_000)) { await reply("A descrição deve ter entre 1 e 1000 caracteres."); return; }
      if (field === "priority" && !proposed) { await reply("Prioridade inválida. Escolhe 1, 2, 3 ou 4."); return; }
      flow.draft.proposed = proposed; flow.step = "task_edit_confirm"; await setFlow(key, flow);
      await reply(`Confirma a alteração de ${field === "due_at" ? "prazo" : field}?\nNovo valor: ${field === "priority" ? priorityLabel(proposed as TaskPriority) : field === "due_at" ? proposed ? new Date(String(proposed)).toLocaleString("pt-MZ", { timeZone: TZ() }) : "Sem prazo" : String(proposed)}\n\nResponde sim ou não.`); return;
    }
    case "task_edit_confirm":
      if (no(value)) { await setFlow(key, { kind: "tasks", step: "menu", draft: {} }); await reply(`Alteração cancelada.\n\n${TASK_MENU}`); return; }
      if (!yes(value)) { await reply("Responde sim para guardar ou não para cancelar."); return; }
      {
        const field = textValue(flow.draft, "field"); const proposed = flow.draft.proposed;
        const patch: Record<string, unknown> = {};
        if (field === "due_at") patch.due_at = proposed as string | null;
        else if (field === "priority") patch.priority = proposed;
        else patch[field] = proposed;
        const updated = await updateTask(userJid, String(flow.selectedId), patch as Parameters<typeof updateTask>[2]);
        if (!updated) { await reply("A tarefa já não está pendente ou não pertence ao teu perfil. Não guardei alterações."); return; }
        await recordUsage(userJid, "task");
        await setFlow(key, { kind: "tasks", step: "menu", draft: {} }); await reply(`Tarefa actualizada.\n\n${TASK_MENU}`); return;
      }
    case "task_complete_confirm":
    case "task_delete_confirm":
      if (no(value)) { await setFlow(key, { kind: "tasks", step: "menu", draft: {} }); await reply(`Operação cancelada.\n\n${TASK_MENU}`); return; }
      if (!yes(value)) { await reply("Responde sim para confirmar ou não para cancelar."); return; }
      const changed = await setTaskStatus(userJid, String(flow.selectedId), flow.step === "task_complete_confirm" ? "completed" : "cancelled");
      if (!changed) { await reply("A tarefa já não está pendente ou não pertence ao teu perfil."); return; }
      await recordUsage(userJid, "task");
      await setFlow(key, { kind: "tasks", step: "menu", draft: {} });
      await reply(`${flow.step === "task_complete_confirm" ? "Tarefa concluída" : "Tarefa eliminada e preservada no histórico"}. Os lembretes futuros associados foram cancelados.\n\n${TASK_MENU}`); return;
    default:
      await setFlow(key, { kind: "tasks", step: "menu", draft: {} }); await reply(TASK_MENU);
  }
}

async function handleReminderFlow(key: string, userJid: string, flow: ProductivityFlow, input: string, reply: Reply): Promise<void> {
  const value = input.trim(); const number = Number(value);
  switch (flow.step) {
    case "menu":
      if (number === 1) { await setFlow(key, { kind: "reminders", step: "create_kind", draft: {} }); await reply("1 · Associar a uma tarefa\n2 · Criar lembrete livre"); return; }
      if (number === 2) return reminderListFlow(key, userJid, flow, reply, "TODOS OS LEMBRETES");
      if (number === 3) return reminderListFlow(key, userJid, flow, reply, "ESCOLHE O LEMBRETE A EDITAR");
      if (number === 4) return reminderListFlow(key, userJid, flow, reply, "ESCOLHE O LEMBRETE A ELIMINAR");
      if (number === 5) return reminderListFlow(key, userJid, flow, reply, "LEMBRETES DE TAREFAS", "task");
      if (number === 6) return reminderListFlow(key, userJid, flow, reply, "LEMBRETES LIVRES", "free");
      await reply(REMINDER_MENU); return;
    case "create_kind":
      if (number === 1) {
        const tasks = await listTasks(userJid, "pending");
        if (!tasks.length) { await reply("Não há tarefas pendentes. Podes criar um lembrete livre:\n1 · Associado a tarefa\n2 · Livre"); return; }
        await setFlow(key, { kind: "reminders", step: "linked_task_select", draft: {}, ids: tasks.map((task) => task.id) });
        await reply(taskListMessage(tasks, "ESCOLHE A TAREFA")); return;
      }
      if (number === 2) { await setFlow(key, { kind: "reminders", step: "free_title", draft: {} }); await reply("Qual é o título do lembrete?"); return; }
      await reply("Escolhe 1 para associar a uma tarefa ou 2 para um lembrete livre."); return;
    case "linked_task_select": {
      const id = flow.ids?.[number - 1]; const task = id ? await getTask(userJid, id) : null;
      if (!task || task.status !== "pending") { await reply("Selecção inválida. Escolhe uma tarefa pendente da lista."); return; }
      flow.selectedId = task.id; flow.draft.taskTitle = task.title;
      if (!task.due_at) { flow.step = "linked_schedule"; await setFlow(key, flow); await reply("Esta tarefa não tem prazo. Só podes criar um lembrete personalizado.\n1 · Personalizar data"); return; }
      flow.draft.taskDue = task.due_at; flow.step = "linked_schedule"; await setFlow(key, flow);
      await reply("Quando queres receber o lembrete?\n1 · 3 dias antes\n2 · 1 dia antes\n3 · No dia do prazo\n4 · Personalizar data"); return;
    }
    case "linked_schedule": {
      const taskDue = textValue(flow.draft, "taskDue");
      if (!taskDue && number !== 1) { await reply("Escolhe 1 para personalizar a data."); return; }
      if (number >= 1 && number <= 3 && taskDue) {
        const scheduleKind: ReminderScheduleKind = number === 1 ? "task_due_3_days" : number === 2 ? "task_due_1_day" : "task_due_day";
        const offset = number === 1 ? 3 : number === 2 ? 1 : 0;
        const at = new Date(new Date(taskDue).getTime() - offset * 86_400_000);
        if (at.getTime() <= Date.now()) { await reply("Esse horário já passou. Escolhe outra opção ou personaliza a data."); return; }
        flow.draft.scheduleKind = scheduleKind; flow.draft.remindAt = at.toISOString(); flow.step = "linked_confirm"; await setFlow(key, flow);
        await reply(`Confirma o lembrete?\nTarefa: ${textValue(flow.draft, "taskTitle")}\nNotificação: ${at.toLocaleString("pt-MZ", { timeZone: TZ() })}\nTipo: ${scheduleKind}\n\nResponde sim ou não.`); return;
      }
      if ((number === 4 && taskDue) || (!taskDue && number === 1)) { flow.step = "linked_date"; await setFlow(key, flow); await reply("Indica a data personalizada no formato AAAA-MM-DD."); return; }
      await reply("Escolhe uma das opções apresentadas."); return;
    }
    case "linked_date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) { await reply("Data inválida. Usa AAAA-MM-DD."); return; }
      flow.draft.date = value; flow.step = "linked_time"; await setFlow(key, flow); await reply("A que horas? Usa HH:MM, por exemplo 09:30."); return;
    case "linked_time": {
      const at = reminderAt(textValue(flow.draft, "date"), value, textValue(flow.draft, "taskTitle"));
      if (!at) { await reply("Hora inválida ou data passada. Envia HH:MM para uma data futura."); return; }
      flow.draft.remindAt = at.toISOString(); flow.draft.scheduleKind = "custom"; flow.step = "linked_confirm"; await setFlow(key, flow);
      await reply(`Confirma o lembrete?\nTarefa: ${textValue(flow.draft, "taskTitle")}\nNotificação: ${at.toLocaleString("pt-MZ", { timeZone: TZ() })}\nTipo: Personalizado\n\nResponde sim ou não.`); return;
    }
    case "linked_confirm":
      if (no(value)) { await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(`Criação cancelada.\n\n${REMINDER_MENU}`); return; }
      if (!yes(value)) { await reply("Responde sim para guardar ou não para cancelar."); return; }
      {
        const task = await getTask(userJid, String(flow.selectedId));
        if (!task || task.status !== "pending") { await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply("A tarefa já não está pendente. O lembrete não foi criado."); return; }
        const at = new Date(textValue(flow.draft, "remindAt"));
        await createReminder(userJid, { title: task.title, message: `Lembrete da tarefa: ${task.title}`, taskId: task.id, remindAt: at, timezone: TZ(), scheduleKind: (flow.draft.scheduleKind as ReminderScheduleKind) ?? "custom" });
        await recordUsage(userJid, "create_reminder");
        await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(`Lembrete associado criado.\n\n${REMINDER_MENU}`); return;
      }
    case "free_title":
      if (!value || value.length > 120) { await reply("O título deve ter entre 1 e 120 caracteres."); return; }
      flow.draft.title = value; flow.step = "free_description"; await setFlow(key, flow); await reply("Escreve a descrição do lembrete."); return;
    case "free_description":
      if (!value || value.length > 1_000) { await reply("A descrição deve ter entre 1 e 1000 caracteres."); return; }
      flow.draft.message = value; flow.step = "free_date"; await setFlow(key, flow); await reply("Indica a data no formato AAAA-MM-DD."); return;
    case "free_date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) { await reply("Data inválida. Usa AAAA-MM-DD."); return; }
      flow.draft.date = value; flow.step = "free_time"; await setFlow(key, flow); await reply("A que horas? Usa HH:MM, por exemplo 09:30."); return;
    case "free_time": {
      const at = reminderAt(textValue(flow.draft, "date"), value, textValue(flow.draft, "message"));
      if (!at) { await reply("Hora inválida ou data passada. Envia HH:MM para uma data futura."); return; }
      flow.draft.remindAt = at.toISOString(); flow.step = "free_confirm"; await setFlow(key, flow);
      await reply(`Confirma o lembrete?\nTítulo: ${textValue(flow.draft, "title")}\nDescrição: ${textValue(flow.draft, "message")}\nData e hora: ${at.toLocaleString("pt-MZ", { timeZone: TZ() })}\nTipo: Livre\n\nResponde sim ou não.`); return;
    }
    case "free_confirm":
      if (no(value)) { await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(`Criação cancelada.\n\n${REMINDER_MENU}`); return; }
      if (!yes(value)) { await reply("Responde sim para guardar ou não para cancelar."); return; }
      await createReminder(userJid, { title: textValue(flow.draft, "title"), message: textValue(flow.draft, "message"), remindAt: new Date(textValue(flow.draft, "remindAt")), timezone: TZ() });
      await recordUsage(userJid, "create_reminder");
      await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(`Lembrete criado.\n\n${REMINDER_MENU}`); return;
    case "reminder_detail_select": {
      const id = flow.ids?.[number - 1];
      const reminder = id ? (await listReminders(userJid, "all")).find((item) => item.id === id) : null;
      if (!reminder) { await reply("Selecção inválida. Escolhe um número da lista."); return; }
      const task = reminder.task_id ? await getTask(userJid, reminder.task_id) : null;
      await setFlow(key, { kind: "reminders", step: "reminder_detail_action", draft: {}, selectedId: reminder.id });
      await reply(reminderDetails(reminder, task)); return;
    }
    case "reminder_detail_action": {
      const reminder = (await listReminders(userJid, "all")).find((item) => item.id === flow.selectedId);
      if (!reminder) { await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(REMINDER_MENU); return; }
      if (number === 1 && reminder.status === "pending") { await setFlow(key, { kind: "reminders", step: "reminder_edit_field", draft: {}, selectedId: reminder.id }); await reply("1 · Título\n2 · Descrição\n3 · Data e hora (torna a programação personalizada)"); return; }
      if (number === 2 && reminder.status === "pending") { await setFlow(key, { kind: "reminders", step: "reminder_delete_confirm", draft: {}, selectedId: reminder.id }); await reply(`Confirma eliminar “${reminder.title}”? Responde sim ou não.`); return; }
      await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(REMINDER_MENU); return;
    }
    case "reminder_edit_field": {
      if (!["1", "2", "3"].includes(value)) { await reply("Escolhe 1 (Título), 2 (Descrição) ou 3 (Data e hora)."); return; }
      flow.draft.field = value === "1" ? "title" : value === "2" ? "message" : "schedule"; flow.step = "reminder_edit_value"; await setFlow(key, flow);
      await reply(value === "3" ? "Indica a nova data no formato AAAA-MM-DD." : `Envia o novo ${value === "1" ? "título" : "texto da descrição"}.`); return;
    }
    case "reminder_edit_value": {
      const field = textValue(flow.draft, "field");
      if (field === "schedule") {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) { await reply("Data inválida. Usa AAAA-MM-DD."); return; }
        flow.draft.date = value; flow.step = "reminder_edit_time"; await setFlow(key, flow); await reply("A que horas? Usa HH:MM."); return;
      }
      if (!value || value.length > (field === "title" ? 120 : 1_000)) { await reply("O valor está vazio ou excede o limite. Tenta novamente."); return; }
      flow.draft.proposed = value; flow.step = "reminder_edit_confirm"; await setFlow(key, flow); await reply(`Confirma a alteração de ${field === "title" ? "título" : "descrição"}? Novo valor: ${value}\n\nResponde sim ou não.`); return;
    }
    case "reminder_edit_time": {
      const current = (await listReminders(userJid, "all")).find((item) => item.id === flow.selectedId);
      if (!current) { await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(REMINDER_MENU); return; }
      const at = reminderAt(textValue(flow.draft, "date"), value, current.message);
      if (!at) { await reply("Hora inválida ou data passada. Envia HH:MM para uma data futura."); return; }
      flow.draft.proposed = at.toISOString(); flow.step = "reminder_edit_confirm"; await setFlow(key, flow);
      await reply(`Confirma a nova data e hora ${at.toLocaleString("pt-MZ", { timeZone: TZ() })}? A programação passará a personalizada. Responde sim ou não.`); return;
    }
    case "reminder_edit_confirm":
      if (no(value)) { await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(`Alteração cancelada.\n\n${REMINDER_MENU}`); return; }
      if (!yes(value)) { await reply("Responde sim para guardar ou não para cancelar."); return; }
      {
        const field = textValue(flow.draft, "field"); const proposed = flow.draft.proposed;
        const patch = field === "schedule"
          ? { remindAt: new Date(String(proposed)), scheduleKind: "custom" as const }
          : field === "title" ? { title: String(proposed) } : { message: String(proposed) };
        const updated = await updateReminderDetails(userJid, String(flow.selectedId), patch);
        if (!updated) { await reply("O lembrete já não está pendente ou não pertence ao teu perfil."); return; }
        await recordUsage(userJid, "create_reminder");
        await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(`Lembrete actualizado; a associação à tarefa foi preservada.\n\n${REMINDER_MENU}`); return;
      }
    case "reminder_delete_confirm":
      if (no(value)) { await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(`Eliminação cancelada.\n\n${REMINDER_MENU}`); return; }
      if (!yes(value)) { await reply("Responde sim para confirmar ou não para cancelar."); return; }
      const cancelled = await cancelReminder(userJid, String(flow.selectedId));
      if (!cancelled) { await reply("O lembrete já não está pendente ou não pertence ao teu perfil."); return; }
      await recordUsage(userJid, "create_reminder");
      await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(`Lembrete eliminado e mantido no histórico.\n\n${REMINDER_MENU}`); return;
    default:
      await setFlow(key, { kind: "reminders", step: "menu", draft: {} }); await reply(REMINDER_MENU);
  }
}

export async function beginProductivityFlow(key: string, userJid: string, kind: "tasks" | "reminders", reply: Reply): Promise<void> {
  const flow: ProductivityFlow = { kind, step: "menu", draft: {} };
  await setFlow(key, flow);
  await reply(kind === "tasks" ? TASK_MENU : REMINDER_MENU);
}

export async function continueProductivityFlow(key: string, userJid: string, kind: "tasks" | "reminders", input: string | undefined, reply: Reply): Promise<void> {
  const state = await getConversationState(key);
  let flow = state.productivity_flow;
  if (!flow || flow.kind !== kind) {
    await beginProductivityFlow(key, userJid, kind, reply);
    return;
  }
  if (!input?.trim()) { await reply(kind === "tasks" ? "Envia texto para a etapa actual ou !cancelar." : "Envia texto para a etapa actual ou !cancelar."); return; }
  try {
    if (kind === "tasks") await handleTaskFlow(key, userJid, flow, input, reply);
    else await handleReminderFlow(key, userJid, flow, input, reply);
  } catch (error) {
    logInternalError("productivity-flow", error);
    await reply("Não consegui concluir esta etapa por uma falha de armazenamento. Os teus dados anteriores foram preservados; tenta novamente.");
  }
}
