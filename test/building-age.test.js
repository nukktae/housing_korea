import test from "node:test";
import assert from "node:assert/strict";
import { parseApprovalDate, applyAgePreference, fetchBuildingDetails, koreaDate } from "../src/building-age.js";
import { selectAlerts, formatDigest } from "../src/stations.js";

const policy = { maxAgeYears: 10, renovationYears: 2, allowUnknownAge: true };
const base = { id: "dabang:1", station: { name: "회기역", lines: "1", meters: 200 }, title: "원룸", score: 80, total: 65, rent: 60, maintenance: 5, deposit: 500, pyeong: 8 };
const check = (raw, description = "") => applyAgePreference(base, raw, policy, description, "2026-12-13");

test("normalizes real provider date formats and rejects impossible dates", () => {
  for (const value of ["2009년1월23일", "2009.1.23.", "20090123", "2009-01-23 "]) {
    assert.equal(parseApprovalDate(value), "2009-01-23");
  }
  for (const value of [null, "2023-02-29", "2021.13.01", "신축", "2025-04-31"]) {
    assert.equal(parseApprovalDate(value), null);
  }
  assert.equal(koreaDate(new Date("2026-12-12T15:00:00Z")), "2026-12-13");
});

test("uses exact approval anniversaries, unknown policy and year-only exclusions", () => {
  assert.equal(check("2011-12-12"), null);
  assert.equal(check("2016-12-12"), null);
  assert.equal(check("2016-12-13").ageRank, 0);
  assert.equal(check("2002"), null);
  assert.equal(check("2027.06.02").ageRank, 2);
  assert.equal(check(null).ageRank, 2);
  assert.equal(check("2014.01.14"), null);
});

test("ranks verified recent construction first and labels dates in Telegram", () => {
  const recent = { ...check("2020.12.05"), id: "dabang:3", score: 20 };
  const unknown = { ...check(null), id: "dabang:2", score: 100 };
  const middle = check("2014.12.05", "지난해 전체 리모델링 완료");
  const result = selectAlerts([unknown, middle, recent], { ids: ["dabang:4"] });
  assert.deepEqual(result, [recent, middle, unknown]);
  assert.match(formatDigest(result, false), /사용승인 2020-12-05/);
  assert.match(formatDigest(result, false), /사용승인일 미확인/);
});

test("reads building dates from details and retries missing responses instead of guessing from registration", async () => {
  const get = async () => ({
    item: { approveDate: "1998.01.08", reg_date: "2026-10-01" },
    room: { building_approval_date_str: "2015.08.27" }
  });
  assert.equal((await fetchBuildingDetails({ source: "dabang" }, get)).date, "2015.08.27");
  assert.equal((await fetchBuildingDetails({ source: "zigbang" }, get)).date, "1998.01.08");
  await assert.rejects(fetchBuildingDetails({ source: "zigbang" }, async () => ({})));
});

test("older buildings need explicit recent renovation evidence", () => {
  for (const ad of ["최근 내부 올리모델링 완료", "2025년 2월 올수리", "1년 전 전체 리모델링", "리모델링한 지 6개월", "2024.12.13 올수리 완료"]) {
    const result = check("1988.06.02", ad);
    assert.equal(result?.ageRank, 1, ad);
    assert.match(result.ageLabel, /광고 기준/);
  }
  for (const ad of ["내부올리모델링", "리모델링한 주택, 2027년 1월 입주", "최근 리모델링 예정",
    "최근 욕실 리모델링", "최근 도배", "2023년 올수리", "2024.12.12 올수리", "2027년 리모델링", "최근 매물", "3년전 올수리"]) {
    assert.equal(check("1988.06.02", ad), null, ad);
  }
});

test("unusual approval dates do not admit old buildings as unknown", () => {
  assert.equal(parseApprovalDate("2001.0404"), "2001-04-04");
  assert.equal(check("2001.0404"), null);
  assert.equal(check("199550816"), null);
  assert.equal(check("199550816", "최근 올수리").ageRank, 1);
  assert.equal(check("20174").ageRank, 2);
  assert.equal(check("미확인").ageRank, 2);
});
