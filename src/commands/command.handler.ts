import type { InteractiveMessageOptions } from "@whiskeysockets/baileys";
import type { FeatureCapabilities } from "../services/capabilities.service.js";

export type MenuSection = "ai" | "media" | "tools" | "status" | "profile" | "owner";

export function renderBotReply(text: string): string {
  const framedLines = text.split(/\r?\n/).map((line) => `┃ ${line}`);
  return [
    "╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮",
    "┃       ◈ AXIOM SENTINEL ◈",
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    ...framedLines,
    "╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯",
    "",
    "↩ Para voltar ao menu: !menu",
    "⏻ Para sair da conversa com IA: !sair",
  ].join("\n");
}

function getAvailableSections(capabilities: FeatureCapabilities): MenuSection[] {
  const sections: MenuSection[] = [];
  if (capabilities.geminiConfigured) sections.push("ai");
  if (capabilities.transcription || capabilities.sticker || capabilities.videoDownload) {
    sections.push("media");
  }
  sections.push("tools", "status", "profile");
  if (capabilities.owner) sections.push("owner");
  return sections;
}

function getSectionTitle(section: MenuSection): string {
  const titles: Record<MenuSection, string> = {
    ai: "AI INTELLIGENCE",
    media: "MEDIA LAB",
    tools: "SMART TOOLS",
    status: "SYSTEM STATUS",
    profile: "MY PROFILE",
    owner: "OWNER CONTROL",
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
        "◈ Conversar naturalmente com IA",
        "◈ Resumir textos que enviares",
        "◈ Traduzir textos e pedir ajuda com programação",
        ...(capabilities.webSearchConfigured ? ["◈ Pesquisar na internet com fontes"] : []),
        "Entrada: !menu ai ou pedido em linguagem natural.",
      ];
    case "media":
      return [
        ...(capabilities.transcription ? ["◈ Transcrever notas de voz e áudio"] : []),
        ...(capabilities.sticker ? ["◈ Criar figurinha a partir de uma imagem"] : []),
        ...(capabilities.videoDownload ? ["◈ Baixar vídeos públicos de plataformas suportadas"] : []),
        "Entrada: !menu media, !sticker ou envia o conteúdo pedido.",
      ];
    case "tools":
      return [
        "◈ Calculadora segura, sem executar código arbitrário",
        ...(capabilities.productivityStorage
          ? [
              "◈ Criar e gerir tarefas",
              "◈ Criar, consultar e cancelar lembretes persistentes",
            ]
          : ["◈ Tarefas e lembretes indisponíveis: migração Supabase necessária"]),
        "Entrada: !menu tools ou descreve o cálculo/tarefa.",
      ];
    case "status":
      return ["◈ !status — estado dos serviços", "◈ !ping — latência interna"];
    case "profile":
      return [
        "◈ !perfil — nome e data de registo",
        ...(capabilities.productivityStorage
          ? ["◈ Estatísticas pessoais de utilização"]
          : []),
        "Só mostra os dados desta conversa.",
      ];
    case "owner":
      return [
        "◈ Estatísticas agregadas do sistema",
        "◈ Diagnóstico e estado dos serviços",
        "◈ Sem exposição de mensagens ou perfis individuais",
      ];
  }
}

export function renderMainMenu(
  displayName: string | undefined,
  capabilities: FeatureCapabilities,
): string {
  const greeting = displayName ? `Olá, ${displayName}!` : "Olá!";
  const sections = getAvailableSections(capabilities);
  const rows = sections.flatMap((section, index) => [
    `┃ ◈ ${getSectionTitle(section)}`,
    `┃   ${getSectionDescription(section, capabilities)[0]!.replace(/^◈\s*/, "")}`,
    `┃   Abrir: !menu ${section}`,
    ...(index < sections.length - 1 ? ["┃"] : []),
  ]);

  return [
    "╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮",
    "┃       ◈ AXIOM SENTINEL ◈",
    "┃       INTELLIGENCE SYSTEM",
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    "┃",
    `┃ ${greeting}`,
    "┃ Escolhe uma área ou escreve naturalmente o que precisas.",
    "┃",
    ...rows,
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    "┃ !menu · !ajuda · !status · !ping",
    "╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯",
  ].join("\n");
}

export function renderSubmenu(
  section: MenuSection,
  capabilities: FeatureCapabilities,
): string {
  if (section === "owner" && !capabilities.owner) {
    return "OWNER CONTROL está disponível apenas para o JID configurado como proprietário.";
  }
  return [
    "╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮",
    `┃ ◈ ${getSectionTitle(section)}`,
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    ...getSectionDescription(section, capabilities).map((line) => `┃ ${line}`),
    "┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫",
    "┃ !menu — regressar ao menu principal",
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
    "• Pede o que precisas em linguagem natural; não tens de memorizar números.",
    "• Usa !menu ai, !menu media ou !menu tools para abrir uma categoria.",
    "• Envia uma nota de voz para transcrever ou uma imagem com !sticker para criar figurinha.",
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
  const buttonSections = getAvailableSections(capabilities).slice(0, 3);
  return {
    interactive: {
      body: `${greeting} Escolhe uma categoria abaixo ou pede uma tarefa em linguagem natural.`,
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
