import type { InteractiveMessageOptions } from "@whiskeysockets/baileys";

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

export function renderMainMenu(displayName?: string): string {
  const greeting = displayName ? `Olá, ${displayName}!` : "Olá!";
  return [
    "╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮",
    "       ◈ AXIOM SENTINEL ◈",
    "╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯",
    "",
    `✧ ${greeting}`,
    "▸ Como posso ajudar-te hoje?",
    "",
    "┏━━〔 ◈ MAIN MENU 〕━━━━━━━━┓",
    "┃ 「01」 ◉ INTELIGÊNCIA ARTIFICIAL",
    "┃       Conversa livre com o assistente.",
    "┃",
    "┃ 「02」 ◉ TRANSCRIÇÃO DE ÁUDIO",
    "┃       Envia uma nota de voz.",
    "┃",
    "┃ 「03」 ◉ VIDEO DOWNLOADER",
    "┃       EM DESENVOLVIMENTO",
    "┃",
    "┃ 「04」 ◉ MEDIA TOOLS",
    "┃       EM DESENVOLVIMENTO",
    "┃",
    "┃ 「05」 ◉ AJUDA",
    "┃       Como usar o AXIOM SENTINEL.",
    "┃",
    "┃ 「06」 ◉ JOGOS",
    "┃       EM BREVE",
    "┗━━━━━━━━━━━━━━━━━━━━━━━━━━┛",
    "",
    "◈ SYSTEM STATUS: ONLINE",
    "",
    "Escolhe um botão, envia o número ou escreve directamente o que pretendes.",
    "↩ Para voltar ao menu: !menu · Para sair da conversa com IA: !sair",
  ].join("\n");
}

export function renderHelp(displayName?: string): string {
  const greeting = displayName ? `, ${displayName}` : "";
  return [
    `*AXIOM SENTINEL — AJUDA${greeting}*`,
    "",
    "• Envia uma pergunta para conversar com a IA.",
    "• Escolhe Transcrever áudio e envia uma nota de voz.",
    "• Escreve !menu para abrir as opções.",
    "• Escreve !cancelar para cancelar uma operação pendente.",
    "• Escreve !sair para terminar o modo de conversa com IA.",
    "",
    "Download de vídeo e ferramentas multimédia estão em desenvolvimento.",
  ].join("\n");
}

export function buildMainMenuMessage(
  displayName?: string,
): { interactive: InteractiveMessageOptions } {
  const greeting = displayName ? `Olá, ${displayName}!` : "Olá!";

  return {
    interactive: {
      body: `${greeting} Escolhe um botão abaixo. Também podes responder com o número da opção no menu acima.`,
      footer: "AXIOM SENTINEL",
      nativeFlow: {
        buttons: [
          { type: "quick_reply", id: "menu_chat", text: "Conversar com a IA" },
          {
            type: "quick_reply",
            id: "menu_transcribe_audio",
            text: "Transcrever áudio",
          },
          { type: "quick_reply", id: "menu_download_video", text: "Baixar vídeo" },
          {
            type: "quick_reply",
            id: "menu_process_media",
            text: "Processar áudio/vídeo",
          },
          { type: "quick_reply", id: "menu_help", text: "Ajuda e menu" },
          { type: "quick_reply", id: "menu_games", text: "Jogos (em breve)" },
        ],
      },
    },
  };
}
