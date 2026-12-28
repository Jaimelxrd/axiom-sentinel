import sharp from "sharp";
import { UserFacingError } from "./error-handler.service.js";

export const MAX_STICKER_SOURCE_BYTES = 20 * 1024 * 1024;
export const MAX_STICKER_OUTPUT_BYTES = 1 * 1024 * 1024;

export async function createSticker(image: Buffer): Promise<Buffer> {
  if (image.length === 0 || image.length > MAX_STICKER_SOURCE_BYTES) {
    throw new UserFacingError("Não consegui processar esta imagem. Envia outra imagem num formato suportado.", "sticker_input_size");
  }

  const metadata = await sharp(image, {
    failOn: "error",
    limitInputPixels: 40_000_000,
  }).metadata();
  if (!metadata.width || !metadata.height) {
    throw new UserFacingError("Não consegui processar esta imagem. Envia outra imagem num formato suportado.", "sticker_invalid_image");
  }

  const sticker = await sharp(image, {
    failOn: "error",
    limitInputPixels: 40_000_000,
  })
    .resize(512, 512, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      withoutEnlargement: false,
    })
    .webp({ quality: 82, alphaQuality: 90, effort: 4 })
    .toBuffer();

  if (sticker.length > MAX_STICKER_OUTPUT_BYTES) {
    throw new UserFacingError("Não consegui processar esta imagem. Envia outra imagem num formato suportado.", "sticker_output_size");
  }
  return sticker;
}
