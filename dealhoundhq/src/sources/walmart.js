// Walmart via the Walmart.io affiliate product API. Requests are signed with your RSA private key.
// Sign up at walmart.io, upload your public key, and join the Walmart program on Impact for a publisher ID.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fetchJSON, sleep, log, requireEnv, round2, toNumber } from '../util.js';

const BASE = 'https://developer.api.walmart.com/api-proxy/service/affil/product/v2';

function privateKey() {
  const v = process.env.WALMART_PRIVATE_KEY || '';
  return v.includes('BEGIN') ? v.replace(/\\n/g, '\n') : fs.readFileSync(v, 'utf8');
}

/** Walmart's auth headers: sign "consumerId\ntimestamp\nkeyVersion\n" with RSA-SHA256. */
export function walmartHeaders({ consumerId, keyVersion, key, timestamp = Date.now().toString() }) {
  const toSign = `${consumerId}\n${timestamp}\n${keyVersion}\n`;
  const signature = crypto.createSign('RSA-SHA256').update(toSign).sign(key, 'base64');
  return {
    'WM_CONSUMER.ID': consumerId,
    'WM_CONSUMER.INTIMESTAMP': timestamp,
    'WM_SEC.KEY_VERSION': keyVersion,
    'WM_SEC.AUTH_SIGNATURE': signature,
    Accept: 'application/json',
  };
}

export function normalizeWalmartItem(it, { category, fetchedAt }) {
  const price = toNumber(it?.salePrice);
  const original = toNumber(it?.msrp);
  if (!it?.itemId || !(price > 0) || !(original > price)) return null;
  return {
    id: `walmart:${it.itemId}`,
    store: 'Walmart',
    title: it.name,
    url: it.productTrackingUrl || it.productUrl,
    image: it.largeImage || it.mediumImage || null,
    price: round2(price),
    originalPrice: round2(original),
    discountPercent: Math.round((1 - price / original) * 100),
    currency: 'USD',
    priceLabel: 'MSRP',
    rating: toNumber(it.customerRating) || null,
    category: category || it.categoryPath?.split('/')?.[0] || null,
    fetchedAt,
  };
}

export async function fetchDeals(cfg) {
  requireEnv(['WALMART_CONSUMER_ID', 'WALMART_PRIVATE_KEY'], 'Walmart');
  if (!process.env.WALMART_PUBLISHER_ID) log('  walmart: WALMART_PUBLISHER_ID not set, so links will NOT earn commission');
  const key = privateKey();
  const out = [];
  for (const s of cfg.searches || []) {
    const qs = new URLSearchParams({ query: s.query, numItems: '25' });
    if (process.env.WALMART_PUBLISHER_ID) qs.set('publisherId', process.env.WALMART_PUBLISHER_ID);
    try {
      const res = await fetchJSON(`${BASE}/search?${qs}`, {
        headers: walmartHeaders({
          consumerId: process.env.WALMART_CONSUMER_ID,
          keyVersion: process.env.WALMART_KEY_VERSION || '1',
          key,
        }),
      });
      const fetchedAt = new Date().toISOString();
      const items = res.items || [];
      for (const it of items) {
        const d = normalizeWalmartItem(it, { category: s.category, fetchedAt });
        if (d) out.push(d);
      }
      log(`  walmart "${s.query}": ${items.length} items`);
    } catch (e) {
      log(`  walmart "${s.query}" failed: ${e.message}`);
      if (e.status === 401 || e.status === 403) throw e;
    }
    await sleep(300);
  }
  return out;
}
