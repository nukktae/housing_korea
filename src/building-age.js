// Detail pages expose the building approval date. The map's registration
// timestamp and "new" badge describe the ad itself.
export async function fetchApprovalDate(listing, fetchJson) {
  const id = encodeURIComponent(listing.rawId);
  const headers = { accept: "application/json, text/plain, */*", referer: listing.url, "user-agent": "Mozilla/5.0" };
  if (listing.source === "zigbang") {
    const body = await fetchJson(`https://apis.zigbang.com/v3/items/${id}`, {
      headers: { ...headers, origin: "https://www.zigbang.com" }
    });
    if (!body.item) throw new Error("Missing Zigbang listing details");
    return body.item.approveDate;
  }
  const body = await fetchJson(
    `https://www.dabangapp.com/api/3/new-room/detail?room_id=${id}&api_version=3.0.1&call_type=web&version=1`,
    { headers }
  );
  if (!body.room) throw new Error("Missing Dabang listing details");
  return body.room.building_approval_date_str;
}

export function parseApprovalDate(raw) {
  const text = String(raw ?? "").trim();
  const match = text.match(/^(\d{4})(\d{2})(\d{2})$/)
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

export function applyAgePreference(listing, raw, settings, today = koreaDate()) {
  const approved = parseApprovalDate(raw);
  const cutoff = years => String(Number(today.slice(0, 4)) - years) + today.slice(4);
  if (!approved || approved > today) {
    // A year alone can still conclusively rule out a building.
    const yearOnly = String(raw ?? "").trim().match(/^(\d{4})년?$/);
    if (yearOnly && yearOnly[1] < cutoff(settings.maxAgeYears).slice(0, 4)) return null;
    if (!settings.allowUnknownAge) return null;
    return { ...listing, ageLabel: "사용승인일 미확인", ageRank: 2 };
  }
  if (approved < cutoff(settings.maxAgeYears)) return null;
  return {
    ...listing, ageLabel: `사용승인 ${approved}`,
    ageRank: approved >= cutoff(settings.preferredAgeYears) ? 0 : 1
  };
}
