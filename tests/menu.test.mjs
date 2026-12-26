import assert from "node:assert/strict";
import test from "node:test";
import {
  parseGlobalCommand,
  parseMenuActionSelection,
  parseMenuCommand,
  renderBotReply,
  renderHelp,
  renderMainMenu,
  renderSubmenu,
} from "../dist/commands/command.handler.js";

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
  assert.match(menu, /INTELIGÊNCIA/);
  assert.match(menu, /MULTIMÉDIA/);
  assert.match(menu, /FERRAMENTAS/);
  assert.match(menu, /CONTA/);
  assert.doesNotMatch(menu, /Gemini|Supabase|arquitectura|configuração/i);
  assert.doesNotMatch(menu, /Desenvolvido por|Jaimelxrd/);
});

test("help is the only designed common surface with developer attribution", () => {
  assert.match(renderHelp("Marta", capabilities), /Desenvolvido por Jaimelxrd/);
  assert.doesNotMatch(renderBotReply("Operação concluída"), /Jaimelxrd/);
});

test("media submenu does not advertise unavailable video download", () => {
  const submenu = renderSubmenu("media", capabilities);
  assert.match(submenu, /Transcri/);
  assert.match(submenu, /figurinha/i);
  assert.doesNotMatch(submenu, /Baixar vídeos públicos/);
});

test("menu command router recognizes all categories and safe spelling variants", () => {
  assert.equal(parseMenuCommand("!menu tools"), "tools");
  assert.equal(parseMenuCommand("!menu tool"), "tools");
  assert.equal(parseMenuCommand("!menu account"), "account");
  assert.equal(parseMenuCommand("!menu acount"), "account");
  assert.equal(parseMenuCommand("!menu multimédia"), "media");
  assert.equal(parseMenuCommand("!menu ferramentas"), "tools");
  assert.equal(parseMenuCommand("!menu status"), "account");
  assert.equal(parseMenuCommand("!menu nonsense"), undefined);
  assert.match(renderSubmenu("ai", capabilities), /3 · Resumir conversa com IA/);
  assert.equal(parseMenuActionSelection("3", null), "section_tools");
  assert.equal(parseMenuActionSelection("1", "tools"), "calculator");
  assert.equal(parseMenuActionSelection("1", "ai"), "chat");
  assert.equal(parseMenuActionSelection("1", "calculator"), undefined);
  assert.equal(parseMenuActionSelection("4", "tools"), undefined);
});

test("global commands normalize case and known help typo", () => {
  assert.equal(parseGlobalCommand("  !MENU  "), "menu");
  assert.equal(parseGlobalCommand("!ajdua"), "help");
  assert.equal(parseGlobalCommand("!sair"), "exit");
  assert.equal(parseGlobalCommand("!cancelar"), "cancel");
  assert.equal(parseGlobalCommand("!status"), "status");
  assert.equal(parseGlobalCommand("!ping"), "ping");
});
