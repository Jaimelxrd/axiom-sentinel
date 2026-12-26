import assert from "node:assert/strict";
import test from "node:test";
import { renderBotReply, renderHelp, renderMainMenu, renderSubmenu } from "../dist/commands/command.handler.js";

const capabilities = {
  geminiConfigured: true,
  webSearchConfigured: true,
  transcription: true,
  sticker: true,
  videoDownload: false,
  productivityStorage: false,
  owner: false,
};

test("main menu contains active categories and no author signature", () => {
  const menu = renderMainMenu("Marta", capabilities);
  assert.match(menu, /AI INTELLIGENCE/);
  assert.match(menu, /MEDIA LAB/);
  assert.match(menu, /SMART TOOLS/);
  assert.doesNotMatch(menu, /Desenvolvido por|Jaimelxrd/);
});

test("help is the only designed common surface with developer attribution", () => {
  assert.match(renderHelp("Marta", capabilities), /Desenvolvido por Jaimelxrd/);
  assert.doesNotMatch(renderBotReply("Operação concluída"), /Jaimelxrd/);
});

test("media submenu does not advertise unavailable video download", () => {
  const submenu = renderSubmenu("media", capabilities);
  assert.match(submenu, /Transcrever/);
  assert.match(submenu, /figurinha/);
  assert.doesNotMatch(submenu, /Baixar vídeos públicos/);
});
