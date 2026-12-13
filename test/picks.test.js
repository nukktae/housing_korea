import { sendPicks } from "../src/send-picks.js";
import test from "node:test";
import assert from "node:assert/strict";
import { handleUpdate, itemsFor, keyboard, validCard } from "../telegram/picks.js";
import { listingCard } from "../telegram/card.js";

function card(id) {
  return listingCard({ id: "zigbang:" + id, url: "https://www.zigbang.com/home/oneroom/items/" + id,
    title: "Sunny", station: { name: "수유역", meters: 270, lines: "4" },
    pyeong: 8, rent: 47, deposit: 300, maintenance: 8, total: 55, source: "zigbang" }, "photo" + id);
}
function fixture() {
  const db = { catalog: [card(1), card(2)], choices: {} };
  const sent = [];
  const chat = { id: 123, type: "private" };
  const msg = { chat, message_id: 4, from: { id: 123 } };
  const deps = {
    owner: "123", read: async key => structuredClone(db[key]),
    write: async (key, value) => {db[key] = structuredClone(value);},
    call: async (method, payload) => sent.push({ method, ...payload })
  };
  const press = (data, sender=123) => handleUpdate({
    callback_query: { id: "test", from: { id: sender }, message: msg, data }
  },deps);
  const command = text => handleUpdate({message:{...msg,text}},deps);
  return { press, command, db, sent, msg };
}
test("buttons store exactly one choice, repeat safely, and clear it", async () => {
  const {press,db,sent,command}=fixture();
  const tap = action => press(action+"|zigbang:1|alert|0");
  await tap("save"); await tap("save");
  assert.equal(Object.keys(db.choices).length,1);
  assert.match(sent.at(-1).reply_markup.inline_keyboard[0][0].text,/✓/);
  await command("/favorites");
  assert.equal(sent.at(-1).photo,"photo1");
  assert.match(sent.at(-1).caption,/월 55만/);
  await tap("maybe");
  assert.equal(itemsFor("favorites",db.catalog,db.choices).length,0);
  await command("/maybe");
  assert.equal(sent.at(-1).photo,"photo1");
  await tap("pass");
  assert.deepEqual(itemsFor("recent",db.catalog,db.choices).map(i=>i.id),["zigbang:2"]);
  await command("/passed");
  assert.equal(sent.at(-1).photo,"photo1");
  await tap("clear");
  assert.deepEqual(db.choices,{});
  await command("/favorites");
  assert.match(sent.at(-1).text,/empty/);
});
test("only the owner in their own private chat can see or change choices",async()=>{
  const {press,msg,db,sent,command}=fixture();
  await press("save|zigbang:1|alert|0",456);
  msg.chat.type="group";
  await command("/recent");
  msg.chat.type="private"; msg.chat.id=456;
  await command("/favorites");
  assert.deepEqual(sent,[]);
  assert.deepEqual(db.choices,{});
});
test("browse a private catalog with working next buttons and persistent saved cards",async()=>{
  const {press,msg,db,sent,command}=fixture();
  await command("/recent");
  const next=sent.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.text.startsWith("Next"));
  msg.photo=[{}];
  await press(next.callback_data);
  assert.equal(sent.at(-1).media.media,"photo2");
  await press("save|zigbang:2|recent|1");
  db.catalog=[];
  await command("/favorites");
  assert.equal(sent.at(-1).photo,"photo2");
  await press("clear|zigbang:2|favorites|0");
  assert.match(sent.at(-1).text,/empty/);
});
test("button payload fits Telegram limits and rejects foreign ad URLs",()=>{
 const item={...card(1),id:"dabang:6b095ebe3ea9db0f99eafa1a",url:"https://www.dabangapp.com/map/onetwo?detail_id=6b095ebe3ea9db0f99eafa1a"};
 assert.ok(validCard(item));
 assert.ok(!validCard({...item,url:"https://fake.example/"}));
 for(const b of keyboard(item,"pass","favorites",248,250).inline_keyboard.flat()){
   if(b.callback_data) assert.ok(Buffer.byteLength(b.callback_data)<=64);
 }
});

test("alerts publish only the card with a reusable cover through the authenticated endpoint", async () => {
  const item = { id: "zigbang:1", url: card(1).url, station: { name: "수유역", meters: 270, lines: "4" },
    title: "Sunny", photos: ["gallery-url"], privateField: "unrelated" };
  const request = async (endpoint, opts) => {
    assert.equal(endpoint.protocol, "https:");
    assert.equal(opts.method, "POST");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.headers["x-listing-key"], "fixture");
    const payload = JSON.parse(opts.body);
    assert.deepEqual(payload, listingCard(item, "telegram-cover"));
    assert.ok(validCard(payload));
    return Response.json({ ok: true });
  };
  const config = { url: "https://example.org/api/telegram", secret: "fixture", request };
  await sendPicks(item, "telegram-cover", config);
  await assert.rejects(sendPicks(item, null, { ...config, url: "http://example.org" }), /HTTPS/);
  await assert.rejects(sendPicks(item, null, { ...config, request: async () => new Response("", { status: 503 }) }), /503/);
});
