import type { InteractiveMessageOptions } from "@whiskeysockets/baileys";
import type { FeatureCapabilities } from "../services/capabilities.service.js";
import { sanitizeUserFacingText } from "../services/error-handler.service.js";

export type MenuSection = "ai" | "media" | "tools" | "account";
export type MenuAction =
  | `section_${MenuSection}`
  | "chat"
  | "summarize_text"
  | "summarize_conversation"
  | "translate"
  | "web_search"
  | "programming"
  | "transcribe_audio"
  | "create_sticker"
  | "download_video"
  | "calculator"
  | "tasks"
  | "reminders"
  | "profile"
  | "status"
  | "ping"
  | "help";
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

export function parseMenuActionSelection(
  text: string | undefined,
  currentMenu: MenuSection | null,
): MenuAction | undefined {
  const value = text?.trim();
  if (!value || !/^\d+$/.test(value)) return undefined;
  if (!currentMenu) {
    const main: Record<string, MenuAction> = {
      "1": "section_ai",
      "2": "section_media",
      "3": "section_tools",
      "4": "section_account",
    };
    return main[value];
  }

  const bySection: Record<MenuSection, Record<string, MenuAction>> = {
    ai: {
      "1": "chat",
      "2": "summarize_text",
      "3": "summarize_conversation",
      "4": "translate",
      "5": "web_search",
      "6": "programming",
    },
    media: {
      "1": "transcribe_audio",
      "2": "create_sticker",
      "3": "download_video",
    },
    tools: {
      "1": "calculator",
      "2": "tasks",
      "3": "reminders",
    },
    account: {
      "1": "profile",
      "2": "status",
      "3": "ping",
    },
  };
  return bySection[currentMenu]?.[value];
}

export function renderBotReply(text: string, ownerAuthenticated = false): string {
  const safeText = sanitizeUserFacingText(text, ownerAuthenticated);
  const framedLines = safeText.split(/\r?\n/).map((line) => `│ ${line}`);
  return [
    "◈ AXIOM SENTINEL",
    "┌──────────────────────────",
    ...framedLines,
    "└──────────────────────────",
    "↩ !menu · !sair",
  ].join("\n");
}

function featureOn(capabilities: FeatureCapabilities, feature: string): boolean {
  return capabilities.featureEnabled?.[feature] !== false;
}

function featureLabel(capabilities: FeatureCapabilities, feature: string, label: string, available = true): string {
  if (!featureOn(capabilities, feature)) return `${label} · desactivada pelo proprietário`;
  if (!available) return `${label} · indisponível neste ambiente`;
  return label;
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
      return [
        "◈ Conversar: selecciona !conversar para activar a IA.",
        `1 · ${featureLabel(capabilities, "chat", "Conversar com IA", capabilities.geminiConfigured)}`,
        `2 · ${featureLabel(capabilities, "summarize", "Resumir texto", capabilities.geminiConfigured)}`,
        `3 · ${featureLabel(capabilities, "summarize_conversation", "Resumir conversa com IA", capabilities.geminiConfigured)}`,
        `4 · ${featureLabel(capabilities, "translate", "Traduzir texto", capabilities.geminiConfigured)}`,
        `5 · ${featureLabel(capabilities, "web_search", "Pesquisar na internet", capabilities.webSearchConfigured)}`,
        `6 · ${featureLabel(capabilities, "programming", "Assistente de programação", capabilities.geminiConfigured)}`,
      ];
    case "media":
      return [
        `1 · ${featureLabel(capabilities, "transcribe_audio", "Transcrição de áudio", capabilities.transcription)}`,
        `2 · ${featureLabel(capabilities, "create_sticker", "Criação de figurinha", capabilities.sticker)}`,
        `3 · ${featureLabel(capabilities, "download_video", "Download de vídeo", capabilities.videoDownload)}`,
      ];
    case "tools":
      return [
        `1 · ${featureLabel(capabilities, "calculator", "Calculadora")}`,
        `2 · ${featureLabel(capabilities, "task", "Gestão de tarefas", capabilities.productivityStorage)}`,
        `3 · ${featureLabel(capabilities, "create_reminder", "Lembretes", capabilities.productivityStorage)}`,
      ];
    case "account":
      return [
        "1 · Perfil do utilizador",
        "2 · Estado do sistema",
        "3 · Latência",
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
  const rows = sections.map((section, index) => `┃ ${index + 1} · ◈ ${getSectionTitle(section)} · !menu ${section}`);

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
    "• Em Ferramentas, abre Gestão de tarefas ou Lembretes e segue os passos no ecrã; confirma antes de gravar alterações.",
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
      body: `${greeting} Escolhe uma categoria para continuar. Para Conta, escreve !menu account.`,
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
