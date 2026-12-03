// Best Buy via the free Best Buy Developer API (https://developer.bestbuy.com).
// Real current prices, regular prices and Best Buy's own "on sale" flag, so no guessing.
//
// Links earn commission through your Best Buy program on Impact: the plain bestbuy.com link is
// wrapped in your Impact tracking link (needs IMPACT_ACCOUNT_SID / IMPACT_AUTH_TOKEN and an approved
// Best Buy program). Without that, deals still show but the links won't earn.
//
// Needs BESTBUY_API_KEY (sign up at developer.bestbuy.com; Best Buy wants a business email address).
import { fetchJSON, sleep, log, requireEnv, round2, toNumber } from '../util.js';
import { trackingLinkFor, deepLink } from './impact.js';

const FIELDS = [
  'sku', 'name', 'salePrice', 'regularPrice', 'percentSavings', 'onSale', 'url', 'image',
  'largeFrontImage', 'customerReviewAverage', 'customerReviewCount', 'categoryPath.name', 'onlineAvailability',
].join(',');

/** Build the Best Buy query, e.g. products(search=air&search=fryer&onSale=true&percentSavings>=10) */
export function buildQuery({ q, categoryId, minPercentSavings = 10 }) {
  const parts = String(q || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => `search=${encodeURIComponent(w)}`);
  if (categoryId) parts.push(`categoryPath.id=${encodeURIComponent(categoryId)}`);
  parts.push('onSale=true');
  if (minPercentSavings > 0) parts.push(`percentSavings>=${Number(minPercentSavings)}`);
  return `products(${parts.join('&')})`;
}

export function normalizeBestBuyItem(p, { category, fetchedAt, trackingLink }) {
  const price = toNumber(p?.salePrice);
  const original = toNumber(p?.regularPrice);
  if (!p?.sku || !p?.url || !(price > 0) || !(original > price)) return null;
  if (p.onlineAvailability === false) return null;
  return {
    id: `bestbuy:${p.sku}`,
    store: 'Best Buy',
    title: p.name,
    url: (trackingLink && deepLink(trackingLink, p.url)) || p.url,
    image: p.largeFrontImage || p.image || null,
    price: round2(price),
    originalPrice: round2(original),
    discountPercent: Math.round((1 - price / original) * 100),
    currency: 'USD',
    priceLabel: 'Reg.',
    rating: toNumber(p.customerReviewAverage) || null,
    category: category || p.categoryPath?.[1]?.name || p.categoryPath?.[0]?.name || null,
    fetchedAt,
  };
}

export async function fetchDeals(cfg, globalCfg) {
  requireEnv(['BESTBUY_API_KEY'], 'Best Buy');
  const trackingLink = await trackingLinkFor('Best Buy');
  if (!trackingLink) log("  bestbuy: no approved Best Buy program on Impact found, so links won't earn commission yet");

  const out = [];
  for (const s of cfg.searches || []) {
    const path = buildQuery({ q: s.q, categoryId: s.categoryId, minPercentSavings: cfg.minPercentSavings ?? globalCfg.minDiscountPercent ?? 10 });
    const qs = new URLSearchParams({
      apiKey: process.env.BESTBUY_API_KEY,
      format: 'json',
      pageSize: String(s.pageSize || 50),
      sort: 'percentSavings.dsc',
      show: FIELDS,
    });
    try {
      const res = await fetchJSON(`https://api.bestbuy.com/v1/${path}?${qs}`, {});
      const fetchedAt = new Date().toISOString();
      const items = res.products || [];
      for (const p of items) {
        const d = normalizeBestBuyItem(p, { category: s.category, fetchedAt, trackingLink });
        if (d) out.push(d);
      }
      log(`  bestbuy "${s.q}": ${items.length} on sale`);
    } catch (e) {
      log(`  bestbuy "${s.q}" failed: ${e.message.replace(process.env.BESTBUY_API_KEY, '***')}`);
      if (e.status === 401 || e.status === 403) throw new Error(`Best Buy rejected the API key (${e.status})`);
    }
    await sleep(400); // Best Buy allows a few calls per second
  }
  return out;
}
