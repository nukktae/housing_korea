import test from "node:test";
import assert from "node:assert/strict";
import { parseApprovalDate, applyAgePreference, fetchApprovalDate, koreaDate } from "../src/building-age.js";
import { selectAlerts, formatDigest } from "../src/stations.js";

const policy = { preferredAgeYears: 10, maxAgeYears: 15, allowUnknownAge: true };
const base = { id: "dabang:1", station: { name: "회기역", lines: "1", meters: 200 }, title: "원룸", score: 80, total: 65, rent: 60, maintenance: 5, deposit: 500, pyeong: 8 };
const check = (raw, overrides = {}) => applyAgePreference(base, raw, { ...policy, ...overrides }, "2026-12-13");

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
  assert.equal(check("2011-12-13").ageRank, 1);
  assert.equal(check("2016-12-12").ageRank, 1);
  assert.equal(check("2016-12-13").ageRank, 0);
  assert.equal(check("2002"), null);
  assert.equal(check("2027.06.02").ageRank, 2);
  assert.equal(check(null, { allowUnknownAge: false }), null);
  assert.equal(check("2014.01.14", { maxAgeYears: 10 }), null);
});

test("ranks verified recent construction first and labels dates in Telegram", () => {
  const recent = { ...check("2020.12.05"), id: "dabang:3", score: 20 };
  const unknown = { ...check(null), id: "dabang:2", score: 100 };
  const middle = check("2014.12.05");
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
  assert.equal(await fetchApprovalDate({ source: "dabang" }, get), "2015.08.27");
  assert.equal(await fetchApprovalDate({ source: "zigbang" }, get), "1998.01.08");
  await assert.rejects(fetchApprovalDate({ source: "zigbang" }, async () => ({})));
});
