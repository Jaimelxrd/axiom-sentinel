import { getOwnerStats } from "../database/productivity.repository.js";
import { getSystemStatus } from "./system.service.js";

export async function getOwnerDashboard(): Promise<string> {
  const [status, stats] = await Promise.all([
    getSystemStatus(true),
    getOwnerStats(),
  ]);
  return [
    "◈ OWNER CONTROL — ESTATÍSTICAS AGREGADAS",
    `Utilizadores registados: ${stats.users}`,
    `Tarefas: ${stats.tasks}`,
    `Lembretes pendentes: ${stats.pendingReminders}`,
    `Operações registadas: ${stats.operations}`,
    "",
    status,
    "",
    "Reinício remoto não está disponível; o ciclo de vida é controlado pelo serviço de deploy.",
  ].join("\n");
}
