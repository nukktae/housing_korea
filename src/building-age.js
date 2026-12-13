import { galleryUrls } from "./photos.js";

// Detail pages expose the building approval date. The map's registration
// timestamp and "new" badge describe the ad itself.
export async function fetchBuildingDetails(listing, fetchJson) {
  const id = encodeURIComponent(listing.rawId);
  const headers = { accept: "application/json, text/plain, */*", referer: listing.url, "user-agent": "Mozilla/5.0" };
  if (listing.source === "zigbang") {
    const body = await fetchJson(`https://apis.zigbang.com/v3/items/${id}`, {
      headers: { ...headers, origin: "https://www.zigbang.com" }
    });
    if (!body.item) throw new Error("Missing Zigbang listing details");
    return { date: body.item.approveDate, description: body.item.description, photos: galleryUrls(listing.source, body) };
  }
  const body = await fetchJson(
    `https://www.dabangapp.com/api/3/new-room/detail?room_id=${id}&api_version=3.0.1&call_type=web&version=1`,
    { headers }
  );
  if (!body.room) throw new Error("Missing Dabang listing details");
  return { date: body.room.building_approval_date_str, description: body.room.memo, shortLease: body.room.short_lease_str, photos: galleryUrls(listing.source, body) };
}

export function parseApprovalDate(raw) {
  const text = String(raw ?? "").trim();
  const match = text.match(/^(\d{4})[.\/-]?(\d{2})(\d{2})$/)
    ?? text.match(/^(\d{4})\s*[.년/-]\s*(\d{1,2})\s*[.월/-]\s*(\d{1,2})[일.]?$/);
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1800 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function koreaDate(now = new Date()) {
  return new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10);
}

// Require a time reference next to work on the unit. "Remodeled" alone
// and move-in dates elsewhere in the description do not establish recency.
export function recentRenovation(text, today, years) {
  const cutoff = String(Number(today.slice(0, 4)) - years) + today.slice(4);
  for (const line of text.split(/[\n,;!。]/)) {
    const clause = line.replace(/\s+/g, "");
    if (/예정|계획|공사중|수리중|진행중|부분수리|미완료|미실시|필요|불가|아님|하지않|안했|외벽|외관|공용부|화장실|욕실|주방만/.test(clause)) continue;
    const work = clause.match(/(?:올|전체|풀)?리모델링|올수리|전체수리|전면수리|전체인테리어|올인테리어/);
    if (!work) continue;
    const before = clause.slice(0, work.index).replace(/(?:에|에만|새로|실내|내부|전체|전면|방|집|완전|올|풀|한|된)+$/, "");
    const after = clause.slice(work.index + work[0].length);
    if (/^(?:가능|안함|없음|전입니다)/.test(after)) continue;
    const dated = before.match(/(?:^|[^\d])((?:20)?\d{2})년(?:(\d{1,2})월(?:(\d{1,2})일)?)?$/)
      ?? before.match(/(20\d{2})[./-](\d{1,2})(?:[./-](\d{1,2}))?$/);
    if (dated) {
      const year = dated[1].length === 2 ? "20" + dated[1] : dated[1];
      const date = parseApprovalDate(`${year}-${dated[2] || 1}-${dated[3] || 1}`);
      if (date && date >= cutoff && date <= today) return true;
      continue;
    }
    if (/(최근|올해|작년|지난해|이번달|지난달|얼마전|얼마전에|방금)$/.test(before)) return true;
    const elapsed = before.match(/(\d+)(년|개월)전$/) ?? after.match(/^(?:한지|후|완료후)(\d+)(년|개월)(?:이내|미만|됐|됨|차|$)/);
    if (elapsed && Number(elapsed[1]) * (elapsed[2] === "년" ? 12 : 1) <= years * 12) return true;
  }
  return false;
}

export function applyAgePreference(listing, raw, settings, description = "", today = koreaDate()) {
  const approved = parseApprovalDate(raw);
  const cutoff = String(Number(today.slice(0, 4)) - settings.maxAgeYears) + today.slice(4);
  // A malformed month/day may still contain an unambiguous old year.
  const yearHint = String(raw ?? "").trim().match(/^((?:19|20)\d{2})(?:년.*|[.\/-].*|\d{0,5})$/)?.[1];
  if (approved && approved >= cutoff && approved <= today) {
    return { ...listing, ageLabel: `사용승인 ${approved}`, ageRank: 0 };
  }
  if ((approved && approved < cutoff) || (yearHint && yearHint < cutoff.slice(0, 4))) {
    if (!recentRenovation(`${listing.title}\n${description || ""}`, today, settings.renovationYears)) return null;
    return { ...listing, ageLabel: `사용승인 ${approved || yearHint} · 최근 리모델링(광고 기준)`, ageRank: 1 };
  }
  if (!settings.allowUnknownAge) return null;
  return { ...listing, ageLabel: "사용승인일 미확인", ageRank: 2 };
}
