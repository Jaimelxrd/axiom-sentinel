import type { UserProfile } from "../database/user-profile.repository.js";
import { getPersonalUsage } from "../database/productivity.repository.js";

export async function renderPersonalProfile(profile: UserProfile): Promise<string> {
  const lines = [
    "◈ MY PROFILE",
    `Nome de apresentação: ${profile.display_name ?? "não definido"}`,
    `Registado em: ${profile.created_at ? new Date(profile.created_at).toLocaleDateString("pt-MZ", { timeZone: "Africa/Maputo" }) : "data indisponível"}`,
  ];

  try {
    const usage = await getPersonalUsage(profile.user_jid);
    lines.push(
      "",
      "Estatísticas pessoais:",
      `Tarefas criadas: ${usage.tasks}`,
      `Lembretes criados: ${usage.reminders}`,
      `Operações registadas: ${usage.operations}`,
    );
  } catch {
    lines.push("", "Estatísticas indisponíveis; a migração de produtividade pode estar pendente.");
  }
  return lines.join("\n");
}
