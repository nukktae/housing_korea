// Use the actual gallery from the detail response. Map previews are incomplete.
export function galleryUrls(source, body) {
  const zigbang = source === "zigbang";
  const images = zigbang ? body.item.images : body.image_list;
  const urls = new Set();
  for (const photo of images || []) {
    const raw = zigbang ? photo : photo?.prefix_url && photo.id && photo.prefix_url + photo.id;
    if (!raw || !URL.canParse(raw)) continue;
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) continue;
    if (zigbang) {
      if (url.hostname !== "ic.zigbang.com") continue;
      url.searchParams.set("w", "1024");
    } else if (!url.hostname.endsWith(".cloudfront.net") && !url.hostname.endsWith(".dabangapp.com")) {
      continue;
    }
    urls.add(url.href);
  }
  return [...urls];
}

export function photoBatches(photos) {
  const groups = [];
  for (let i = 0; i < photos.length;) {
    // Avoid a single trailing photo for galleries of 11, 21, ... images.
    const size = photos.length - i === 11 ? 9 : 10;
    groups.push(photos.slice(i, i + size));
    i += size;
  }
  return groups;
}

export async function sendGallery({ photos, caption, chatId, token, request = fetch, wait }) {
  const batches = photoBatches(photos);
  let cover;
  for (const [index, group] of batches.entries()) {
    if (index) await wait(1500);
    const method = group.length === 1 ? "sendPhoto" : "sendMediaGroup";
    const label = batches.length > 1 ? `${caption}\n📷 ${index + 1}/${batches.length}` : caption;
    const form = new FormData();
    form.set("chat_id", chatId);
    if (index) form.set("disable_notification", "true");
    // Upload bytes directly so Telegram need not resolve extensionless CDN URLs.
    const media = await Promise.all(group.map(async (url, i) => {
      const response = await request(url, { signal: AbortSignal.timeout(20000), redirect: "error" });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) {
        throw new Error(`Photo ${i + 1} unavailable (HTTP ${response.status})`);
      }
      const key = group.length === 1 ? "photo" : "image" + i;
      form.set(key, await response.blob(), key + ".jpg");
      return { type: "photo", media: "attach://" + key };
    }));
    if (group.length === 1) {
      form.set("caption", label);
      form.set("parse_mode", "HTML");
    } else {
      Object.assign(media[0], { caption: label, parse_mode: "HTML" });
      form.set("media", JSON.stringify(media));
    }
    for (let attempt = 0; ; attempt++) {
      const response = await request(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST", body: form, signal: AbortSignal.timeout(60000)
      });
      const body = await response.json();
      if (response.status === 429 && attempt < 2) {
        await wait((body.parameters?.retry_after || 5) * 1000 + 500);
        continue;
      }
      const delivered = Array.isArray(body.result) ? body.result.length : Number(!!body.result?.message_id);
      if (!body.ok || delivered !== group.length) {
        throw new Error(`Telegram ${method} failed: ${body.description || "incomplete photo delivery"}`);
      }
      const first = Array.isArray(body.result) ? body.result[0] : body.result;
      cover ||= first?.photo?.at(-1)?.file_id;
      console.log(`[telegram] ${method} confirmed ${delivered} photos`);
      break;
    }
  }
  return cover;
}
