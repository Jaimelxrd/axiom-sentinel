import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { getBinaryPaths } from "./capabilities.service.js";

const execFileAsync = promisify(execFile);
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_DURATION_SECONDS = 600;
const SUPPORTED_HOSTS = ["youtube.com", "youtu.be", "vimeo.com", "tiktok.com"];

export function validatePublicVideoUrl(rawUrl: string): URL {
  if (rawUrl.length > 2_048) throw new Error("URL is too long.");
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("URL inválido.");
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const supported = SUPPORTED_HOSTS.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
  );
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    !supported
  ) {
    throw new Error("Este link não pertence a uma plataforma pública suportada.");
  }
  return url;
}

export async function downloadPublicVideo(rawUrl: string): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const url = validatePublicVideoUrl(rawUrl);
  const { ytdlp, ffmpeg } = getBinaryPaths();
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "axiom-video-"));
  const outputTemplate = join(temporaryDirectory, "video.%(ext)s");

  try {
    const { stdout } = await execFileAsync(
      ytdlp,
      [
        "--no-playlist",
        "--no-cookies",
        "--no-progress",
        "--max-filesize",
        `${Math.floor(MAX_VIDEO_BYTES / (1024 * 1024))}M`,
        "--match-filter",
        `duration <= ${MAX_VIDEO_DURATION_SECONDS}`,
        "--format",
        "best[height<=720][ext=mp4]/best[height<=720]/best",
        "--merge-output-format",
        "mp4",
        "--ffmpeg-location",
        ffmpeg,
        "--output",
        outputTemplate,
        "--print",
        "after_move:filepath",
        "--",
        url.toString(),
      ],
      {
        timeout: 120_000,
        windowsHide: true,
        maxBuffer: 128 * 1024,
      },
    );
    const downloadedPath = stdout.trim().split(/\r?\n/).at(-1)?.trim();
    const resolvedDirectory = resolve(temporaryDirectory);
    const resolvedPath = downloadedPath ? resolve(downloadedPath) : "";
    const relativePath = resolvedPath ? relative(resolvedDirectory, resolvedPath) : "";
    if (
      !downloadedPath ||
      !isAbsolute(resolvedPath) ||
      !relativePath ||
      relativePath === ".." ||
      relativePath.startsWith(`..${sep}`)
    ) {
      throw new Error("yt-dlp did not return a valid output path.");
    }
    const fileInfo = await stat(downloadedPath);
    if (!fileInfo.isFile() || fileInfo.size === 0 || fileInfo.size > MAX_VIDEO_BYTES) {
      throw new Error("The downloaded video is empty or exceeds the size limit.");
    }
    return {
      buffer: await readFile(downloadedPath),
      filename: basename(downloadedPath),
    };
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
