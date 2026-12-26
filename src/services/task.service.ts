import {
  createTask,
  listTasks,
  setTaskStatus,
  type TaskStatus,
} from "../database/productivity.repository.js";

export type TaskRequest =
  | { action: "create"; description: string }
  | { action: "list"; status: TaskStatus | "all" }
  | { action: "complete" | "cancel"; id: string };

export function parseTaskRequest(text: string): TaskRequest | undefined {
  const input = text.trim();
  const create = input.match(
    /^(?:!tarefa\s+|!task\s+|(?:adiciona|adicionar|cria|criar)\s+(?:uma\s+)?tarefa\s+)(.+)$/i,
  );
  if (create) return { action: "create", description: create[1]!.trim() };

  if (/^(?:!tarefas|!tasks|(?:mostra|lista|ver)\s+(?:as\s+)?tarefas)$/i.test(input)) {
    return { action: "list", status: "pending" };
  }
  if (/^(?:!tarefas\s+concluidas|!tasks\s+completed)$/i.test(input)) {
    return { action: "list", status: "completed" };
  }
  if (/^(?:!tarefas\s+todas|!tasks\s+all)$/i.test(input)) {
    return { action: "list", status: "all" };
  }

  const complete = input.match(/^(?:!concluir|!complete)\s+([\da-f-]{36})$/i);
  if (complete) return { action: "complete", id: complete[1]! };

  const cancel = input.match(/^(?:!apagar-tarefa|!cancelar-tarefa|!cancel-task)\s+([\da-f-]{36})$/i);
  if (cancel) return { action: "cancel", id: cancel[1]! };
  return undefined;
}

export async function handleTaskRequest(
  userJid: string,
  request: TaskRequest,
): Promise<string> {
  if (request.action === "create") {
    const task = await createTask(userJid, request.description);
    return `Tarefa criada.\n◈ ${task.description}\nID: ${task.id}`;
  }
  if (request.action === "list") {
    const tasks = await listTasks(userJid, request.status);
    if (tasks.length === 0) return "Não encontrei tarefas nessa lista.";
    return [
      `◈ TAREFAS (${tasks.length})`,
      ...tasks.map((task) => `${task.status === "completed" ? "✓" : "◈"} ${task.description}\nID: ${task.id}`),
    ].join("\n\n");
  }

  const status = request.action === "complete" ? "completed" : "cancelled";
  const task = await setTaskStatus(userJid, request.id, status);
  if (!task) return "Não encontrei uma tarefa pendente com esse ID no teu perfil.";
  return request.action === "complete"
    ? `Tarefa concluída: ${task.description}`
    : `Tarefa cancelada: ${task.description}`;
}
