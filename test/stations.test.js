import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isShortLease, nearestStation, rankListing, selectAlerts, formatDigest, stationBounds } from "../src/stations.js";

const settings = JSON.parse(fs.readFileSync(new URL("../stations.json", import.meta.url)));
const at = name => settings.stations.find(station => station.name === name);
const listing = {
  id: "one", salesType: "월세", deposit: 500, rent: 80, maintenance: 10, pyeong: 8,
  floorText: "3층", text: "원룸", title: "A & B <역세권>", url: "https://example.org/?a=1&b=2",
  lat: at("신설동역").lat, lng: at("신설동역").lng
};
const backupStation = { ...at("석촌역"), name: "예비역", id: 9999, lat: 37.7, lng: 127.2, backup: true };
const rank = changes => rankListing({ ...listing, ...changes }, settings);

test("inclusive caps, separate maintenance, no lower deposit bound", () => {
  assert.equal(rank({}).total, 90);
  assert.ok(rank({ deposit: 0, rent: 70, pyeong: 7 }));
  for (const invalid of [{ deposit: 501 }, { rent: 81 }, { rent: 0 }, { salesType: "전세" },
    { deposit: null }, { deposit: NaN }, { rent: NaN }, { pyeong: null }, { pyeong: 6.9 },
    { floorText: "지하1" }, { text: "반지하" }, { text: "옥탑" }]) assert.equal(rank(invalid), null);
});

test("distance uses a circle, excludes missing coordinates, and selects the nearest station", () => {
  const center = at("회기역");
  const { ne } = stationBounds(center, settings.radiusMeters);
  const local = { ...settings, stations: [center] };
  assert.equal(nearestStation(ne, local), null);
  assert.equal(nearestStation({ lat: null, lng: center.lng }, local), null);
  assert.ok(nearestStation({ ...center, lat: ne.lat - 0.00001 }, local));
  assert.equal(nearestStation({ ...center, lat: ne.lat + 0.00001 }, local), null);
  for (const station of settings.stations) assert.equal(nearestStation(station, settings).name, station.name);
});

test("ranking values space, price, proximity and transfer options", () => {
  const base = rank({}).score;
  assert.ok(rank({ pyeong: 10 }).score > base);
  assert.ok(rank({ rent: 60 }).score > base);
  assert.ok(rank({ maintenance: 15 }).score < base);
  assert.ok(rank({ lat: listing.lat + 0.002 }).score < base);
  assert.ok(rank(at("외대앞역")).score < base);
  assert.ok(rank(at("군자역")).score > rank(at("외대앞역")).score);
  assert.ok(rank({ pyeong: 65 }).score < base);
  assert.equal(rank({ maintenance: null }).total, null);
});

test("first digest limits existing inventory and keeps the backup separate, then skips seen IDs", () => {
  const first = Array.from({ length: 7 }, (_, id) => rank({ id, rent: 70 - id }));
  const backup = rankListing({ ...listing, ...backupStation, id: "backup", rent: 25 },
    { ...settings, stations: [...settings.stations, backupStation] });
  const inventory = [backup, ...first];
  assert.deepEqual(selectAlerts(inventory, { ids: [] }).map(x => x.id), [6,5,4,3,2,"backup"]);
  assert.deepEqual(selectAlerts(inventory, { ids: first.map(x => x.id), firstRunCompleted: true }), [backup]);
});

test("HTML digest distinguishes rent, fees, backup and approximate distance", () => {
  const backup = { ...rank({}), station: { ...backupStation, meters: 0 } };
  const message = formatDigest([rank({}), backup], true);
  for (const text of ["직선 약", "잠실역까지 303번", "월세 80만", "월 90만", "A &amp; B &lt;역세권&gt;",
    "a=1&amp;b=2", "[후보] 예비역"]) assert.ok(message.includes(text), text);
});

test("initial suggestions give different neighborhoods a place", () => {
  const inventory = Array.from({ length: 6 }, (_, id) => rank({ id }));
  const other = rank({ ...at("외대앞역"), id: "other", pyeong: 7 });
  const selected = selectAlerts([...inventory, other], { ids: [] });
  assert.equal(selected.length, 5);
  assert.ok(selected.includes(other));
});

test("a provider recovering after the first scan gets a shortlist without suppressing other updates", () => {
  const seen = { firstRunCompleted: true, ids: ["dabang:1"] };
  const ads = Array.from({ length: 35 }, (_, i) => rank({ source: "zigbang", id: "zigbang:" + i }));
  const update = rank({ source: "dabang", id: "dabang:2" });
  const batch = selectAlerts([...ads, update], seen);
  assert.equal(batch.length, 6);
  assert.ok(batch.includes(update));
  seen.ids.push("zigbang:0");
  assert.equal(selectAlerts(ads, seen).length, 34);
});

test("station coverage keeps the original commute, expands transfer and Line 8 options and preserves the filters", () => {
  const stations = settings.stations;
  assert.equal(new Set(stations.map(s => s.id)).size, stations.length);
  assert.equal(new Set(stations.map(s => s.name)).size, stations.length);
  for (const name of ["회기역", "신설동역", "잠실나루역", "석촌역", "태릉입구역",
    "한양대역", "상왕십리역", "용두역", "성수역", "뚝섬역", "구의역", "자양역", "어린이대공원역", "안암역", "고려대역", "혜화역", "한성대입구역", "성신여대입구역"]) {
    assert.ok(at(name), name);
  }
  for (const name of ["노량진역", "쌍문역", "독산역", "가산디지털단지역", "구로역", "신도림역", "영등포역", "노원역", "창동역", "수유역", "구리역", "망우역", "장지역", "복정역"]) {
    assert.equal(at(name), undefined, name);
  }
  assert.equal(at("석촌역").jamsilRoute, "8호선");
  assert.equal(at("상봉역").stops, 2);
  assert.equal(settings.radiusMeters, 700);
  assert.equal(settings.minimumPyeong, 7);
  assert.equal(settings.depositMaxManwon, 500);
  assert.equal(settings.monthlyRentMaxManwon, 80);
  assert.equal(settings.maxAgeYears, 10);
  assert.equal(settings.renovationYears, 2);
  assert.equal(settings.allowUnknownAge, true);
});

test("filters one-month offers hidden in listing details", () => {
  for (const description of ["1개월 내 임대차계약조건", "1개월이내 단기 계약입니다", "1-2개월 정도만 거주 가능"]) {
    assert.equal(isShortLease({ description }), true);
  }
  assert.equal(isShortLease({ shortLease: "1개월(이내 협의가능)" }), true);
  assert.equal(isShortLease({ description: "단기계약 불가, 입주 1개월 이내 가능" }), false);
});
