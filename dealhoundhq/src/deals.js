// Pure deal logic: validation, deal scoring, de-duplication and price history.
// Kept free of network code so it is easy to test.

const DAY = 86_400_000;

export function discountOf(price, originalPrice) {
  return Math.round((1 - price / originalPrice) * 100);
}

function isHttpUrl(u) {
  try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; }
}

/**
 * How good a deal is, for ranking and for choosing what to post on social media.
 * Mixes % off, dollars saved, and signals from our own price history.
 */
export function dealScore(d) {
  const saved = Math.max(0, d.originalPrice - d.price);
  let s = d.discountPercent + 12 * Math.log2(1 + saved / 10);
  if (d.lowestSeen) s += 12;
  if (d.priceDropped) s += 6;
  if (d.dealBadge) s += 8;
  if (d.isNew) s += 3;
  return Math.round(s);
}

/**
 * Keep only real deals.
 * - discount between minDiscountPercent (a small noise filter, default 10%) and
 *   maxDiscountPercent (very high = usually a pricing error)
 * - original price at least minOriginalPrice (skips $3 phone cases "75% off")
 * - optional: once we have a week of price history, reject items whose "list price" is far above
 *   anything we've actually seen them sell for (inflated-list-price fake deals)
 */
export function filterDeals(candidates, cfg, history = {}, now = Date.now()) {
  const min = cfg.minDiscountPercent ?? 10;
  const max = cfg.maxDiscountPercent ?? 95;
  const minOrig = cfg.minOriginalPrice ?? 0;
  const byId = new Map();

  for (const d of candidates) {
    if (!d || !d.id || !d.title || !isHttpUrl(d.url)) continue;
    if (!(d.price > 0) || !(d.originalPrice > d.price)) continue;
    if (d.originalPrice < minOrig) continue;
    const pct = discountOf(d.price, d.originalPrice);
    if (pct < min || pct > max) continue;

    const h = history[d.id];
    const deal = { ...d, discountPercent: pct };
    if (h) {
      deal.firstSeen = h.firstSeen;
      deal.lowestSeen = d.price <= h.low;
      deal.priceDropped = h.lastPrice > d.price;
      const trackedDays = (now - Date.parse(h.firstSeen)) / DAY;
      if (cfg.rejectInflatedListPrices !== false && trackedDays >= 7 && h.high > 0) {
        const realPct = discountOf(d.price, Math.max(h.high, d.price));
        if (d.originalPrice > h.high * 1.33 && realPct < min) continue; // list price never really charged
      }
    } else {
      deal.firstSeen = d.fetchedAt;
      deal.isNew = true;
    }

    const prev = byId.get(d.id);
    if (!prev || deal.price < prev.price) byId.set(d.id, deal);
  }

  return [...byId.values()]
    .map((d) => ({ ...d, score: dealScore(d) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, cfg.maxDealsOnSite ?? 300);
}

/** Record every observed price (deal or not) so future runs can judge list prices. */
export function updateHistory(history, observed, now = new Date()) {
  const iso = now.toISOString();
  const day = iso.slice(0, 10);
  for (const d of observed) {
    if (!d?.id || !(d.price > 0)) continue;
    const h = history[d.id] || { firstSeen: iso, low: d.price, high: d.price, points: [] };
    h.low = Math.min(h.low, d.price);
    h.high = Math.max(h.high, d.price);
    h.lastPrice = d.price;
    h.lastSeen = iso;
    const last = h.points[h.points.length - 1];
    if (last && last[0] === day) last[1] = Math.min(last[1], d.price);
    else h.points.push([day, d.price]);
    h.points = h.points.slice(-90);
    history[d.id] = h;
  }
  // forget items not seen in 120 days so the file doesn't grow forever
  const cutoff = now.getTime() - 120 * DAY;
  for (const [id, h] of Object.entries(history)) if (Date.parse(h.lastSeen) < cutoff) delete history[id];
  return history;
}

/** If a source fails this run, keep its previous deals only while their prices are still fresh. */
export function carryOver(previousDeals, failedStores, maxAgeHours, now = Date.now()) {
  return (previousDeals || []).filter(
    (d) => failedStores.has(d.store) && now - Date.parse(d.fetchedAt) < maxAgeHours * 3_600_000,
  );
}
