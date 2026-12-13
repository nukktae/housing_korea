import { timingSafeEqual } from "node:crypto";
import { get, put } from "@vercel/blob";
import { handleUpdate, keyboard, validCard } from "../picks.js";

function matches(header, secret) {
  if (!secret || typeof header !== "string") return false;
  const a = Buffer.from(header), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function read(name, fallback) {
  const data = await get(name + ".json", { access: "private", useCache: false });
  return data ? new Response(data.stream).json() : fallback;
}

async function write(name, value) {
  await put(name + ".json", JSON.stringify(value), {
    access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json"
  });
}

async function call(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.PICKS_TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000)
  });
  const json = await r.json();
  if (!json.ok && !json.description?.includes("message is not modified")) {
    throw Object.assign(new Error("Telegram request failed"), { status: r.status });
  }
  return json.result;
}

export default async function webhook(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  const owner = process.env.PICKS_OWNER;
  try {
    if (matches(req.headers["x-telegram-bot-api-secret-token"], process.env.TELEGRAM_SECRET)) {
      await handleUpdate(req.body, { owner, call, read, write });
    } else if (matches(req.headers["x-listing-key"], process.env.PUBLISH_SECRET)) {
      const card = req.body;
      if (!validCard(card)) return res.status(400).end();
      const [catalog, marks] = await Promise.all([read("catalog", []), read("choices", {})]);
      await write("catalog", [card, ...catalog.filter(c => c.id !== card.id)].slice(0, 250));
      await call("sendMessage", {
        chat_id: owner, text: card.text.split("\n")[0], disable_notification: true,
        reply_markup: keyboard(card, marks[card.id]?.choice)
      });
    } else return res.status(403).end();
    res.status(200).json({ ok: true });
  } catch (error) {
    // Never log user selections, callback bodies, chat IDs or credential-bearing URLs.
    const frame = error.stack?.split("\n").find(line => line.includes("/picks.js:") || line.includes("/api/telegram.js:"));
    console.error("Request failed", error.name, error.status, error.cause?.code, frame?.match(/(?:picks|telegram)\.js:\d+:\d+/)?.[0]);
    res.status(503).end();
  }
}
