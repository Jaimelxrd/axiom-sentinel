import assert from "node:assert/strict";
import test from "node:test";
import { validatePublicVideoUrl } from "../dist/services/video-download.service.js";

test("accepts supported public HTTPS hosts", () => {
  assert.equal(validatePublicVideoUrl("https://youtu.be/abc123").hostname, "youtu.be");
  assert.equal(validatePublicVideoUrl("https://www.youtube.com/watch?v=abc123").hostname, "www.youtube.com");
});

test("rejects non-HTTPS, private, credentialed and unsupported URLs", () => {
  for (const url of [
    "http://youtube.com/watch?v=x",
    "https://youtube.com.evil.example/watch?v=x",
    "https://user:pass@youtube.com/watch?v=x",
    "https://localhost/watch?v=x",
    "https://example.com/video.mp4",
  ]) assert.throws(() => validatePublicVideoUrl(url));
});
