import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getFeatureSettings, isProductivityStorageAvailable } from "../database/productivity.repository.js";

const execFileAsync = promisify(execFile);

export interface FeatureCapabilities {
  geminiConfigured: boolean;
  webSearchConfigured: boolean;
  transcription: boolean;
  sticker: boolean;
  videoDownload: boolean;
  productivityStorage: boolean;
  owner: boolean;
  featureEnabled: Record<string, boolean>;
}

export type SenderRole = "OWNER" | "USER";

async function canRun(path: string): Promise<boolean> {
  try {
    await execFileAsync(path, ["--version"], {
      timeout: 2_000,
      windowsHide: true,
      maxBuffer: 64 * 1024,
    });
    return true;
  } catch {
    return false;
  }
}

export function isConfiguredOwner(senderJid: string): boolean {
  const configuredJid = process.env.OWNER_JID?.trim().toLowerCase();
  return Boolean(
    configuredJid &&
      (configuredJid.endsWith("@s.whatsapp.net") || configuredJid.endsWith("@lid")) &&
      senderJid.trim().toLowerCase() === configuredJid,
  );
}

export function getSenderRole(senderJid: string): SenderRole {
  return isConfiguredOwner(senderJid) ? "OWNER" : "USER";
}

export async function getFeatureCapabilities(
  senderJid: string,
): Promise<FeatureCapabilities> {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const [productivityStorage, ytdlpAvailable, ffmpegAvailable] =
    await Promise.all([
      isProductivityStorageAvailable(),
      canRun(process.env.YTDLP_PATH?.trim() || "yt-dlp"),
      canRun(process.env.FFMPEG_PATH?.trim() || "ffmpeg"),
    ]);
  const settings = productivityStorage ? await getFeatureSettings().catch(() => ({})) : {};

  return {
    geminiConfigured,
    webSearchConfigured: geminiConfigured,
    transcription: geminiConfigured,
    sticker: true,
    videoDownload: ytdlpAvailable && ffmpegAvailable,
    productivityStorage,
    owner: getSenderRole(senderJid) === "OWNER",
    featureEnabled: settings,
  };
}

export function getBinaryPaths(): { ytdlp: string; ffmpeg: string } {
  return {
    ytdlp: process.env.YTDLP_PATH?.trim() || "yt-dlp",
    ffmpeg: process.env.FFMPEG_PATH?.trim() || "ffmpeg",
  };
}
