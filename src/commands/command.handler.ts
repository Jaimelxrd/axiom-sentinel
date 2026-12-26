import type { InteractiveMessageOptions } from "@whiskeysockets/baileys";
import type { FeatureCapabilities } from "../services/capabilities.service.js";

export type MenuSection = "ai" | "media" | "tools" | "account";
export type GlobalCommand = "menu" | "help" | "cancel" | "exit" | "status" | "ping" | "profile" | "owner";

export function parseGlobalCommand(text: string | undefined): GlobalCommand | undefined {
  const normalized = text?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const aliases: Record<string, GlobalCommand> = {
    "!menu": "menu",
    "!ajuda": "help",
    "!ajdua": "help",
    "!ajud": "help",
    "!help": "help",
    "!cancelar": "cancel",
    "!cancel": "cancel",
    "!sair": "exit",
    "!status": "status",
    "!ping": "ping",
    "!perfil": "profile",
    "!profile": "profile",
    "!owner": "owner",
    "!admin": "owner",
  };
  return normalized ? aliases[normalized] : undefined;
}

export function parseMenuCommand(text: string | undefined): MenuSection | undefined {
  if (!text) return undefined;
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
  const match = normalized.match(/^!menu\s+([a-z]+)$/);
  if (!match) return undefined;

  const aliases: Record<string, MenuSection> = {
    ai: "ai",
    inteligencia: "ai",
    media: "media",
    multimedia: "media",
    tools: "tools",
    tool: "tools",
    ferramentas: "tools",
    account: "account",
    acount: "account",
    accout: "account",
    conta: "account",
    perfil: "account",
    profile: "account",
    status: "account",
  };
  return aliases[match[1]!];
}

export function renderBotReply(text: string): string {
  const framedLines = text.split(/\r?\n/).map((line) => `│ ${line}`);
  return [
    "◈ AXIOM SENTINEL",
    "┌──────────────────────────",
    ...framedLines,
    "└──────────────────────────",
    "↩ !menu · !sair",
  ].join("\n");
}

function getAvailableSections(): MenuSection[] {
  return ["ai", "media", "tools", "account"];
}

function getSectionTitle(section: MenuSection): string {
  const titles: Record<MenuSection, string> = {
    ai: "INTELIGÊNCIA",
    media: "MULTIMÉDIA",
    tools: "FERRAMENTAS",
    account: "CONTA",
  };
  return titles[section];
}

function getSectionDescription(
  section: MenuSection,
  capabilities: FeatureCapabilities,
): string[] {
  switch (section) {
    case "ai":
      if (!capabilities.geminiConfigured) return ["IA indisponível neste momento."];
      return [
        "◈ Conversar: selecciona !conversar para activar a IA.",
        "◈ Texto: ‘resume: texto’. Conversa: !resumir-conversa.",
        "◈ Tradução: ‘traduz para inglês: texto’. ",
        ...(capabilities.webSearchConfigured ? ["◈ Pesquisa: ‘pesquisa na internet por …’. "] : []),
      ];
    case "media":
      return [
        ...(capabilities.transcription ? ["◈ Transcrição: selecciona !transcrever e envia uma nota de voz."] : []),
        ...(capabilities.sticker ? ["◈ Figurinha: envia !sticker e depois uma imagem."] : []),
        ...(capabilities.videoDownload ? ["◈ Vídeo: selecciona !video e envia um link público suportado."] : []),
        ...(!capabilities.transcription && !capabilities.sticker && !capabilities.videoDownload
          ? ["Multimédia indisponível neste momento."]
          : []),
      ];
    case "tools":
      return [
        "◈ Calculadora: escreve uma expressão ou ‘quanto é 25% de 850?’. ",
        ...(capabilities.productivityStorage
          ? [
              "◈ Tarefa: ‘cria tarefa estudar Java’ ou !tarefas.",
              "◈ Lembrete: ‘lembra-me amanhã às 9h de estudar’. Consulta com !lembretes.",
            ]
          : ["Lembretes e tarefas indisponíveis neste momento."]),
      ];
    case "account":
      return [
        "◈ Perfil: !perfil.",
        "◈ Estado dos serviços: !status.",
        "◈ Latência: !ping.",
        ...(capabilities.productivityStorage
          ? ["Estatísticas pessoais incluídas em !perfil."]
          : []),
      ];
  }
}

export function renderMainMenu(
  displayName: string | undefined,
  capabilities: FeatureCapabilities,
): string {
  const greeting = displayName ? `Olá, ${displayName}!` : "Olá!";
  const sections = getAvailableSections();
  const rows = sections.map((section) => `┃ ◈ ${getSectionTitle(section)} · !menu ${section}`);

  return [
    "╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮",
    "┃       ◈ AXIOM SENTINEL ◈",
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    `┃ ${greeting}`,
    "┃ Escolhe primeiro uma funcionalidade:",
    ...rows,
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    "┃ !ajuda · !status · !ping",
    "╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯",
  ].join("\n");
}

export function renderSubmenu(
  section: MenuSection,
  capabilities: FeatureCapabilities,
): string {
  return [
    "╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮",
    `┃ ◈ ${getSectionTitle(section)}`,
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    ...getSectionDescription(section, capabilities).map((line) => `┃ ${line}`),
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    "┃ !menu — voltar",
    "╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯",
  ].join("\n");
}

export function renderHelp(
  displayName?: string,
  capabilities?: FeatureCapabilities,
): string {
  const greeting = displayName ? `, ${displayName}` : "";
  return [
    `*AXIOM SENTINEL — AJUDA${greeting}*`,
    "",
    "• Em navegação, escolhe uma funcionalidade antes de enviar o pedido.",
    "• Usa !menu ai, !menu media, !menu tools ou !menu account.",
    "• Conversa com a IA após !conversar; termina com !sair.",
    "• Multimédia: !transcrever, !sticker ou !video e depois envia o conteúdo pedido.",
    "• Usa !menu para regressar, !cancelar para interromper e !sair para terminar a conversa com IA.",
    "• !status mostra serviços; !ping mede o processamento interno.",
    "",
    capabilities?.productivityStorage
      ? "Tarefas e lembretes têm armazenamento disponível."
      : "Tarefas e lembretes dependem da migração Supabase.",
    capabilities?.videoDownload
      ? "Downloads públicos estão activos para plataformas suportadas."
      : "Downloads dependem de yt-dlp e FFmpeg instalados.",
    "",
    "◈ Desenvolvido por Jaimelxrd · github.com/Jaimelxrd",
  ].join("\n");
}

export function buildMainMenuMessage(
  displayName: string | undefined,
  capabilities: FeatureCapabilities,
): { interactive: InteractiveMessageOptions } {
  const greeting = displayName ? `Olá, ${displayName}!` : "Olá!";
  const buttonSections = getAvailableSections().slice(0, 3);
  return {
    interactive: {
      body: `${greeting} Escolhe uma categoria ou pede o que precisas. Para Conta, escreve !menu account.`,
      footer: "AXIOM SENTINEL",
      nativeFlow: {
        buttons: buttonSections.map((section) => ({
          type: "quick_reply" as const,
          id: `menu_section_${section}`,
          text: getSectionTitle(section).slice(0, 20),
        })),
      },
    },
  };
}
