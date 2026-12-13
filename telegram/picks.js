const labels = { save: "❤️ Save", maybe: "🤔 Maybe", pass: "👎 Pass" };
const views = { favorites: "❤️ Favorites", maybe: "🤔 Maybe", passed: "👎 Passed", recent: "🏠 Recent" };
const choices = { favorites: "save", maybe: "maybe", passed: "pass" };
const button = (text, callback_data) => ({ text, callback_data });

export function validCard(card) {
  if (typeof card?.text !== "string" || !card.text || card.text.length > 800 ||
      !/^(zigbang:\d{1,15}|dabang:[a-f0-9]{24})$/.test(card.id)) return false;
  try {
    const url = new URL(card.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    const [provider, id] = card.id.split(":");
    return provider === "zigbang"
      ? url.hostname === "www.zigbang.com" && url.pathname.endsWith("/items/" + id)
      : url.hostname === "www.dabangapp.com" && url.searchParams.get("detail_id") === id;
  } catch { return false; }
}

export function itemsFor(view, catalog, marks) {
  if (view === "recent") return catalog.filter(c => marks[c.id]?.choice !== "pass");
  return Object.values(marks).filter(m => m.choice === choices[view])
    .sort((a, b) => b.at - a.at).map(m => m.card);
}

const tabs = () => Object.entries(views).map(([k, v]) => button(v, "list|" + k));
export function keyboard(card, choice, view = "alert", page = 0, count = 0) {
  const rows = [Object.entries(labels).map(([key, label]) =>
    button((choice === key ? "✓ " : "") + label, [key, card.id, view, page].join("|")))];
  const links = [{ text: "매물 보기 ↗", url: card.url }];
  if (choice) links.push(button("↩ Clear", ["clear", card.id, view, page].join("|")));
  rows.push(links);
  if (view !== "alert") {
    if (count > 1) rows.push([
      button("‹ Prev", `list|${view}|${(page + count - 1) % count}`),
      button(`${page + 1} / ${count}`, "noop"),
      button("Next ›", `list|${view}|${(page + 1) % count}`)
    ]);
    rows.push(tabs().filter(b => b.callback_data !== "list|" + view));
  }
  return { inline_keyboard: rows };
}

export async function handleUpdate(update, { owner, call, read, write }) {
  const q = update.callback_query;
  const msg = q ? q.message : update.message;
  if (!owner || msg?.chat?.type !== "private" || String(msg.chat.id) !== String(owner)
      || String((q || msg).from?.id) !== String(owner)) return;
  const send = (method, fields) => call(method, { chat_id: owner, ...fields });
  const answer = text => call("answerCallbackQuery", { callback_query_id: q.id, text }).catch(() => {});
  if (q && q.data === "noop") return answer();
  const [action, key, origin, oldIndex] = (q?.data || "").split("|");
  const command = msg.text?.match(/^\/(\w+)(?:@\w+)?(?:\s|$)/)?.[1];
  if (!q && ["start", "help"].includes(command)) {
    return send("sendMessage", {
      text: "Tap ❤️ Save, 🤔 Maybe or 👎 Pass below a listing. Switch choices anytime or tap ↩ Clear.\n\n/favorites · /maybe · /passed · /recent",
      reply_markup: { inline_keyboard: [tabs().slice(0, 2), tabs().slice(2)] }
    });
  }
  const view = q ? (action === "list" ? key : origin) : command;
  if (!Object.hasOwn(views, view) && !(q && view === "alert")) return q ? answer("Unknown button") : undefined;
  if (q && action === "list") await answer();
  const [catalog, marks] = await Promise.all([read("catalog", []), read("choices", {})]);
  let index = Math.max(0, parseInt(action === "list" ? origin : oldIndex, 10) || 0);
  if (q && action !== "list") {
    const card = marks[key]?.card || catalog.find(c => c.id === key);
    if (!validCard(card) || (!Object.hasOwn(labels, action) && action !== "clear")) return answer("Open /recent for current ads");
    if (action === "clear") delete marks[key];
    else marks[key] = { choice: action, card, at: Date.now() };
    await write("choices", marks);
    await answer(({ save: "❤️ Saved", maybe: "🤔 Added to Maybe", pass: "👎 Passed", clear: "Choice cleared" })[action]);
    if (view === "alert") {
      return send("editMessageReplyMarkup", { message_id: msg.message_id, reply_markup: keyboard(card, marks[key]?.choice) });
    }
  }

  const items = itemsFor(view, catalog, marks);
  index = Math.min(index, Math.max(0, items.length - 1));
  const card = items[index];
  const reply_markup = card ? keyboard(card, marks[card.id]?.choice, view, index, items.length)
    : { inline_keyboard: [tabs().filter(b => b.callback_data !== "list|" + view)] };
  const text = card ? views[view] + "\n" + card.text : views[view] + " is empty. Browse /recent to rate a listing.";
  if (card?.photo) {
    try {
      if (q && msg.photo) return await send("editMessageMedia", { message_id: msg.message_id,
        media: { type: "photo", media: card.photo, caption: text }, reply_markup });
      return await send("sendPhoto", { photo: card.photo, caption: text, reply_markup });
    } catch (error) {
      if (error.status !== 400) throw error;
    }
  }
  // An expired listing image should never make the user's saved list inaccessible.
  if (q && msg.photo) {
    await send("editMessageReplyMarkup", { message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });
    return send("sendMessage", { text, reply_markup });
  }
  return send(q ? "editMessageText" : "sendMessage", { ...(q ? {message_id: msg.message_id} : {}), text, reply_markup });
}
