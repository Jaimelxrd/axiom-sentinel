import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { createSticker } from "../dist/services/sticker.service.js";

test("converts an image to bounded transparent WebP sticker output", async () => {
  const input = await sharp({ create: { width: 24, height: 12, channels: 4, background: { r: 30, g: 120, b: 240, alpha: 0.5 } } }).png().toBuffer();
  const output = await createSticker(input);
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 512);
  assert.equal(metadata.height, 512);
  assert.ok(output.length <= 1024 * 1024);
});
