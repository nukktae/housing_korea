import test from "node:test";
import assert from "node:assert/strict";
import { galleryUrls, photoBatches, sendGallery } from "../src/photos.js";

test("extracts all unique gallery images from the two providers", () => {
  const url = "https://ic.zigbang.com/ic/items/123/1.jpg";
  assert.deepEqual(galleryUrls("zigbang", { item: { images: [url, url, "file:///etc/passwd", "https://example.org/file"] } }), [url + "?w=1024"]);
  const prefix_url = "https://d1774jszgerdmk.cloudfront.net/1024/";
  assert.deepEqual(galleryUrls("dabang", { image_list: [{ prefix_url, id: "a" }, { prefix_url, id: "b" }] }), [prefix_url+"a", prefix_url+"b"]);
});

test("album boundaries keep every photo in order", () => {
  for (const count of [0, 1, 2, 9, 10, 11, 20, 21, 33]) {
    const photos = Array.from({ length: count }, (_, i) => i);
    const batches = photoBatches(photos);
    assert.deepEqual(batches.flat(), photos);
    assert.ok(batches.every(group => group.length <= 10 && (count === 1 || group.length >= 2)));
  }
});

test("uploads each photo with a caption, handles rate limits and supports one image", async () => {
  const sent = [];
  const request = async (url, { body }) => {
    if (!body) return new Response(url, { headers: { "content-type": "image/jpeg" } });
    if (!sent.length) {
      sent.push("retry");
      return Response.json({ parameters: { retry_after: 2 } }, { status: 429 });
    }
    if (url.endsWith("/sendPhoto")) {
      assert.equal(body.get("caption"), "test");
      sent.push(await body.get("photo").text());
      return Response.json({ ok: true, result: { message_id: 1, photo: [{ file_id: "small" }, { file_id: "big" }] } });
    }
    const media = JSON.parse(body.get("media"));
    assert.ok(media[0].caption.startsWith("test"));
    for (const photo of media) sent.push(await body.get(photo.media.slice(9)).text());
    return Response.json({ ok: true, result: media.map((_, i) => ({ message_id: i + 1, photo: [{ file_id: "album-" + sent.length + "-" + i }] })) });
  };
  const photos = Array.from({ length: 11 }, (_, i) => String(i));
  const args = { request, caption: "test", chatId: "123", token: "fixture", wait: async () => {} };
  assert.equal(await sendGallery({ ...args, photos }), "album-10-0");
  assert.equal(await sendGallery({ ...args, photos: ["single"] }), "big");
  assert.deepEqual(sent, ["retry", ...photos, "single"]);
});

test("a failed upload cannot be recorded as a delivered gallery", async () => {
  const request = async (_, { body }) => body ? Response.json({ ok: false }) : new Response("a", { headers: { "content-type": "image/jpeg" } });
  await assert.rejects(sendGallery({ photos: ["1"], caption: "test", request }), /failed/);
});
