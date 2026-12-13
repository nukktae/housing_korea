// Persist only the fields needed to revisit an ad. No personal data belongs in the card.
export function listingCard(item, photo) {
  const { station, total, maintenance } = item;
  const text = [
    `${station.name} · ${item.pyeong}평 · ${item.deposit}/${item.rent}만 · ${item.source === "dabang" ? "다방" : "직방"}`,
    `직선 약 ${Math.round(station.meters / 10) * 10}m · ${station.lines}`,
    total == null ? "관리비 확인 필요" : `관리비 ${maintenance}만 · 월 ${Number(total.toFixed(2))}만`,
    item.ageLabel,
    item.verifyArea && "면적 확인 필요",
    item.title.slice(0, 90)
  ].filter(Boolean).join("\n");
  return { id: item.id, url: item.url, text, photo };
}
