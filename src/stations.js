const radians = Math.PI / 180;
const earthRadius = 6371000;

export function stationBounds({ lat, lng }, radiusMeters) {
  const dy = radiusMeters / earthRadius / radians;
  const dx = dy / Math.cos(lat * radians);
  return {
    sw: { lat: lat - dy, lng: lng - dx },
    ne: { lat: lat + dy, lng: lng + dx }
  };
}

export function nearestStation(point, { stations, radiusMeters }) {
  const { lat, lng } = point;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let nearest = null;
  for (const station of stations) {
    const a = Math.sin((lat - station.lat) * radians / 2) ** 2
      + Math.cos(lat * radians) * Math.cos(station.lat * radians)
      * Math.sin((lng - station.lng) * radians / 2) ** 2;
    const meters = 2 * earthRadius * Math.asin(Math.sqrt(a));
    if (meters <= radiusMeters && (!nearest || meters < nearest.meters)) {
      nearest = { ...station, meters };
    }
  }
  return nearest;
}

export function rankListing(listing, settings) {
  const { deposit, rent, maintenance, pyeong, salesType, floorText, text } = listing;
  if (salesType !== "월세" || !Number.isFinite(deposit) || deposit < 0 || deposit > settings.depositMaxManwon
    || !Number.isFinite(rent) || rent <= 0 || rent > settings.monthlyRentMaxManwon
    || !Number.isFinite(pyeong) || pyeong < settings.minimumPyeong) return null;
  if (/반지하|옥탑|단기임대|단기전용|고시원|쉐어하우스/.test(text) || /^(지하|B\d|-\d)/i.test(floorText)) return null;
  const station = nearestStation(listing, settings);
  if (!station) return null;

  const total = Number.isFinite(maintenance) ? rent + maintenance : null;
  const direct = settings.commuteStation && Number.isInteger(station.stops);
  const commute = direct
    ? (station.stops ? `${settings.commuteStation} ${station.stops}정거장` : "역 인근")
    : null;
  // Reward multiple lines and alternatives to taking Line 2 across town.
  const access = 18 * (1 - station.meters / settings.radiusMeters)
    + (station.lines.includes("·") ? 12 : 0) + (station.jamsilRoute ? 10 : 0)
    + (direct ? settings.directBonus : 0);
  // Very large studio figures may describe the building. Don't reward unverifiable area.
  const verifyArea = pyeong > 15;
  const space = verifyArea ? 0 : Math.min(30, (pyeong - settings.minimumPyeong) * 6);
  const value = verifyArea || total === null ? 0 : Math.max(0, Math.min(30, (14 - total / pyeong) * 3));
  return { ...listing, station, total, commute, verifyArea, score: access + space + value };
}

export function compareListings(a, b) {
  return Number(!!a.station.backup) - Number(!!b.station.backup)
    || (a.ageRank ?? 0) - (b.ageRank ?? 0)
    || b.score - a.score;
}

export function selectAlerts(ranked, seen) {
  const ids = new Set(seen.ids);
  const fresh = ranked.filter(item => !ids.has(item.id)).sort(compareListings);
  // If one provider was unavailable at startup, its first batch is also a shortlist.
  const known = new Set(seen.ids.map(id => String(id).split(":")[0]));
  const updates = fresh.filter(item => known.has(item.source));
  const initial = fresh.filter(item => !known.has(item.source));
  const primary = initial.filter(item => !item.station.backup);
  const backup = initial.filter(item => item.station.backup);
  // Show different neighborhoods before filling any remaining places.
  const stations = new Set();
  const first = [];
  const others = [];
  for (const item of primary) {
    (stations.has(item.station.id) ? others : first).push(item);
    stations.add(item.station.id);
  }
  return [...updates, ...[...first, ...others].slice(0, 5), ...backup.slice(0, 1)]
    .sort(compareListings);
}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function formatDigest(listings, firstRun) {
  const heading = firstRun ? "🏠 역세권 추천 매물" : "🏠 새 역세권 매물";
  return [heading, ...listings.map(item => {
    const { station, total, pyeong, deposit, rent, maintenance } = item;
    const transit = [station.lines, item.commute, station.jamsilRoute && `잠실역까지 ${station.jamsilRoute}`]
      .filter(Boolean).join(" · ");
    const cost = total === null ? "관리비 확인 필요"
      : `관리비 ${maintenance}만 · 월 ${Number(total.toFixed(2))}만`;
    return [
      `<b>${station.backup ? "[후보] " : ""}${escapeHtml(station.name)} 직선 약 ${Math.round(station.meters / 10) * 10}m · ${pyeong}평${item.verifyArea ? " (면적 확인 필요)" : ""}</b>`,
      escapeHtml([transit, item.ageLabel].filter(Boolean).join(" · ")),
      `보증금 ${deposit}만 / 월세 ${rent}만 · ${cost}`,
      `<a href="${escapeHtml(item.url)}">${item.source === "dabang" ? "다방" : "직방"} · ${escapeHtml(item.title.slice(0, 60))}</a>`
    ].join("\n");
  })].join("\n\n");
}

// Some providers omit the short-lease flag from the map, even for one-month ads.
export function isShortLease({ title, description, shortLease }) {
  const text = [title, description, shortLease].filter(Boolean).join("\n").replace(/[ \t]/g, "");
  return /단기(?:전용|계약|임대)(?!불가|안됨)|(?:^|[^0-9])1개월(?:이)?내(?:협의|임대차|계약)|(?:^|[^0-9])1[-~]2개월(?:정도)?만거주/.test(text)
    || /^1개월\(이내/.test(shortLease || "");
}
