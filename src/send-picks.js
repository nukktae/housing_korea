import { listingCard } from "../telegram/card.js";

// The webhook stores the card privately and sends one set of buttons for the whole gallery.
export async function sendPicks(item, cover, { url, secret, request = fetch }) {
  if (!url && !secret) return;
  if (!url || !secret) throw new Error("Missing station picks configuration");
  const endpoint = new URL(url);
  if (endpoint.protocol !== "https:") throw new Error("Station picks requires HTTPS");
  const result = await request(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25000),
    headers: { "content-type": "application/json", "x-listing-key": secret },
    body: JSON.stringify(listingCard(item, cover || item.photos?.[0]))
  });
  if (!result.ok || !(await result.json()).ok) throw new Error("Station picks failed (HTTP " + result.status + ")");
}
