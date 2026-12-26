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

export function buildMainMenuMessage(displayName?: string) {
  const greeting = displayName ? `Olá, ${displayName}!` : "Olá!";

  return {
    list: {
      title: "AXIOM SENTINEL",
      body: `${greeting} Escolhe uma opção para continuar.`,
      footer: "Também podes escrever !menu",
      buttonText: "Ver opções",
      sections: [
        {
          title: "Funcionalidades",
          rows: [
            {
              id: "menu_chat",
              title: "Conversar com a IA",
              description: "Faz uma pergunta ou conversa",
            },
            {
              id: "menu_transcribe_audio",
              title: "Transcrever áudio",
              description: "Envia uma nota de voz",
            },
            {
              id: "menu_download_video",
              title: "Baixar vídeo",
              description: "Funcionalidade em desenvolvimento",
            },
            {
              id: "menu_process_media",
              title: "Processar áudio/vídeo",
              description: "Funcionalidade em desenvolvimento",
            },
            {
              id: "menu_help",
              title: "Ajuda e menu",
              description: "Mostra estas opções",
            },
          ],
        },
      ],
    },
  };
}
