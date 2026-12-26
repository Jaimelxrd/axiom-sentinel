import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isProductivityStorageAvailable } from "../database/productivity.repository.js";

const execFileAsync = promisify(execFile);

export interface FeatureCapabilities {
  geminiConfigured: boolean;
  webSearchConfigured: boolean;
  transcription: boolean;
  sticker: boolean;
  videoDownload: boolean;
  productivityStorage: boolean;
  owner: boolean;
}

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
  const configuredJid = process.env.BOT_OWNER_JID?.trim().toLowerCase();
  return Boolean(
    configuredJid &&
      (configuredJid.endsWith("@s.whatsapp.net") || configuredJid.endsWith("@lid")) &&
      senderJid.trim().toLowerCase() === configuredJid,
  );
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

  return {
    geminiConfigured,
    webSearchConfigured: geminiConfigured,
    transcription: geminiConfigured,
    sticker: true,
    videoDownload: ytdlpAvailable && ffmpegAvailable,
    productivityStorage,
    owner: isConfiguredOwner(senderJid),
  };
}

export function getBinaryPaths(): { ytdlp: string; ffmpeg: string } {
  return {
    ytdlp: process.env.YTDLP_PATH?.trim() || "yt-dlp",
    ffmpeg: process.env.FFMPEG_PATH?.trim() || "ffmpeg",
  };
}
