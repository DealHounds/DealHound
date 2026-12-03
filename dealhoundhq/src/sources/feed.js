// Generic affiliate product feed (CSV or JSON, local file or URL).
// Use this for stores without an open product API (Lowe's, Home Depot, Target, Best Buy, ...):
// join their affiliate program on Impact / CJ / Rakuten / AvantLink, download the product feed,
// and map its column names in deals.config.json. Feed URLs are already affiliate tracking links.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fetchJSON, log, round2, toNumber } from '../util.js';

/** Small RFC-4180 CSV parser (quotes, escaped quotes, commas and newlines inside quotes). */
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...data] = rows.filter((r) => r.some((v) => v.trim() !== ''));
  if (!header) return [];
  const keys = header.map((h) => h.trim().replace(/^﻿/, ''));
  return data.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])));
}

async function loadRows(source) {
  if (/^https?:\/\//.test(source)) {
    if (/\.json(\?|$)/i.test(source)) return [].concat(await fetchJSON(source));
    const res = await fetch(source, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching feed`);
    return parseCSV(await res.text());
  }
  const file = path.resolve(ROOT, source);
  const text = fs.readFileSync(file, 'utf8');
  return file.endsWith('.json') ? [].concat(JSON.parse(text)) : parseCSV(text);
}

export function normalizeFeedRow(row, feed, fetchedAt) {
  const c = feed.columns || {};
  const price = toNumber(row[c.price]);
  const original = toNumber(row[c.originalPrice]);
  const url = row[c.url];
  if (!url || !(price > 0) || !(original > price)) return null;
  const slug = feed.store.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return {
    id: `${slug}:${row[c.id] || url}`,
    store: feed.store,
    title: row[c.title] || 'Item',
    url,
    image: row[c.image] || null,
    price: round2(price),
    originalPrice: round2(original),
    discountPercent: Math.round((1 - price / original) * 100),
    currency: feed.currency || 'USD',
    priceLabel: feed.priceLabel || 'Reg.',
    category: row[c.category] || feed.category || null,
    fetchedAt,
  };
}

export async function fetchFeed(feed) {
  const rows = await loadRows(feed.source);
  const fetchedAt = new Date().toISOString();
  const out = rows.map((r) => normalizeFeedRow(r, feed, fetchedAt)).filter(Boolean);
  log(`  feed ${feed.store}: ${rows.length} rows, ${out.length} discounted`);
  return out;
}
