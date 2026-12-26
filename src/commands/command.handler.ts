import type { InteractiveMessageOptions } from "@whiskeysockets/baileys";

export function renderMainMenu(displayName?: string): string {
  const greeting = displayName ? `, ${displayName}` : "";
  return [
    `*AXIOM SENTINEL — MENU${greeting}*`,
    "",
    "1. Conversar com a IA — disponível",
    "2. Transcrever áudio — disponível; envia uma nota de voz",
    "3. Baixar vídeo por link — em desenvolvimento",
    "4. Processar áudio e vídeo — em desenvolvimento",
    "5. Ajuda e menu — disponível",
    "",
    "Envia o número, descreve o que pretendes ou escreve !menu para ver as opções.",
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
        ],
      },
    },
  };
}
