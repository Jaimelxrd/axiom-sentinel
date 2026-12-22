const COMMAND_PREFIX = "!";

const HELP_RESPONSE = [
  "Comandos disponíveis:",
  "!help — mostra esta ajuda.",
].join("\n");

export function getCommandResponse(text: string): string | undefined {
  const normalizedText = text.trim();
  if (!normalizedText.startsWith(COMMAND_PREFIX)) {
    return undefined;
  }

  const commandName = normalizedText
    .slice(COMMAND_PREFIX.length)
    .trim()
    .split(/\s+/, 1)[0]
    ?.toLowerCase();

  if (commandName === "help") {
    return HELP_RESPONSE;
  }

  if (!commandName) {
    return "Comando inválido. Envia !help para ver os comandos disponíveis.";
  }

  return `Comando desconhecido: !${commandName}. Envia !help para ver os comandos disponíveis.`;
}
