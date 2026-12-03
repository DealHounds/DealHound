import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { filterDeals, updateHistory, carryOver } from '../src/deals.js';
import { normalizeAmazonItem, withTag, fetchDeals as amazonFetch } from '../src/sources/amazon.js';
import { normalizeEbayItem } from '../src/sources/ebay.js';
import { normalizeWalmartItem, walmartHeaders } from '../src/sources/walmart.js';
import { parseCSV, normalizeFeedRow } from '../src/sources/feed.js';

const base = { title: 'Thing', url: 'https://x.com/a', fetchedAt: new Date().toISOString(), store: 'Amazon' };
const cfg = { minDiscountPercent: 40, maxDiscountPercent: 92, minOriginalPrice: 15 };

test('keeps only 40%+ deals and drops junk', () => {
  const out = filterDeals([
    { ...base, id: 'a', price: 60, originalPrice: 100 },   // 40% keep
    { ...base, id: 'b', price: 61, originalPrice: 100 },   // 39% drop
    { ...base, id: 'c', price: 5, originalPrice: 10 },     // too cheap
    { ...base, id: 'd', price: 2, originalPrice: 100 },    // 98% likely error
    { ...base, id: 'e', price: 30, originalPrice: 100, url: 'javascript:alert(1)' }, // bad url
    { ...base, id: 'f', price: 30, originalPrice: 100 },   // 70% keep
  ], cfg);
  assert.deepEqual(out.map((d) => d.id), ['f', 'a']);
});

test('dedupes by id keeping the lowest price', () => {
  const out = filterDeals([
    { ...base, id: 'a', price: 50, originalPrice: 100 },
    { ...base, id: 'a', price: 45, originalPrice: 100 },
  ], cfg);
  assert.equal(out.length, 1);
  assert.equal(out[0].price, 45);
});

test('rejects inflated list prices once history exists', () => {
  const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
  const history = { a: { firstSeen: tenDaysAgo, lastSeen: tenDaysAgo, low: 48, high: 55, lastPrice: 50, points: [] } };
  // "list price" $200, but it has never sold above $55: real discount is ~9%
  const out = filterDeals([{ ...base, id: 'a', price: 50, originalPrice: 200 }], cfg, history);
  assert.equal(out.length, 0);
  // a genuine drop from a real $100 selling price passes
  history.b = { ...history.a, low: 95, high: 100, lastPrice: 100 };
  const ok = filterDeals([{ ...base, id: 'b', price: 50, originalPrice: 110 }], cfg, history);
  assert.equal(ok.length, 1);
  assert.equal(ok[0].priceDropped, true);
});

test('history tracks low/high and carryOver respects age', () => {
  const h = updateHistory({}, [{ id: 'a', price: 10 }, { id: 'a', price: 8 }]);
  assert.equal(h.a.low, 8);
  assert.equal(h.a.high, 10);
  const old = { store: 'Amazon', fetchedAt: new Date(Date.now() - 30 * 3600000).toISOString() };
  const fresh = { store: 'Amazon', fetchedAt: new Date().toISOString() };
  assert.deepEqual(carryOver([old, fresh, { ...fresh, store: 'eBay' }], new Set(['Amazon']), 20), [fresh]);
});

test('amazon item normalizes and always carries the partner tag', () => {
  const d = normalizeAmazonItem({
    asin: 'B000TEST',
    detailPageURL: 'https://www.amazon.com/dp/B000TEST?linkCode=ogi',
    itemInfo: { title: { displayValue: 'Headphones' } },
    images: { primary: { large: { url: 'https://m.media-amazon.com/x.jpg' } } },
    offersV2: { listings: [{
      isBuyBoxWinner: true,
      price: {
        money: { amount: 59.99, currency: 'USD' },
        savingBasis: { money: { amount: 149.99 }, savingBasisTypeLabel: 'List Price' },
        savings: { percentage: 60 },
      },
    }] },
  }, { tag: 'mydeals-20', category: 'Electronics', fetchedAt: 'now' });
  assert.equal(d.discountPercent, 60);
  assert.equal(new URL(d.url).searchParams.get('tag'), 'mydeals-20');
  assert.equal(withTag('https://www.amazon.com/dp/X?tag=other-20', 'mine-20'), 'https://www.amazon.com/dp/X?tag=mine-20');
  assert.equal(normalizeAmazonItem({ asin: 'x', detailPageURL: 'https://a', offersV2: { listings: [] } }, {}), null);
});

test('amazon fetch sends the right Creators API requests', async () => {
  Object.assign(process.env, { AMAZON_PARTNER_TAG: 't-20', AMAZON_CREDENTIAL_ID: 'id', AMAZON_CREDENTIAL_SECRET: 's' });
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    const body = url.includes('/auth/o2/token')
      ? { access_token: 'tok', expires_in: 3600 }
      : { searchResult: { items: [{
          asin: 'B1', detailPageURL: 'https://www.amazon.com/dp/B1?tag=t-20',
          itemInfo: { title: { displayValue: 'X' } },
          offersV2: { listings: [{ price: { money: { amount: 50 }, savingBasis: { money: { amount: 100 } } } }] },
        }] } };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  try {
    const deals = await amazonFetch(
      { marketplace: 'www.amazon.com', region: 'NA', pagesPerSearch: 1, searches: [{ keywords: 'tv', searchIndex: 'Electronics', category: 'Electronics' }] },
      { minDiscountPercent: 40 },
    );
    assert.equal(deals.length, 1);
    const tokenBody = JSON.parse(calls[0].opts.body);
    assert.equal(tokenBody.scope, 'creatorsapi::default');
    assert.equal(calls[1].url, 'https://creatorsapi.amazon/catalog/v1/searchItems');
    assert.equal(calls[1].opts.headers.Authorization, 'Bearer tok');
    assert.equal(calls[1].opts.headers['x-marketplace'], 'www.amazon.com');
    const search = JSON.parse(calls[1].opts.body);
    assert.equal(search.partnerTag, 't-20');
    assert.equal(search.minSavingPercent, 40);
    assert.equal(search.keywords, 'tv');
    assert.equal(search.category, undefined); // our label is not sent to Amazon
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('ebay item uses the affiliate url', () => {
  const d = normalizeEbayItem({
    itemId: 'v1|1|0', title: 'Mixer', price: { value: '199.99', currency: 'USD' },
    marketingPrice: { originalPrice: { value: '449.99' }, discountPercentage: '56' },
    itemWebUrl: 'https://www.ebay.com/itm/1', itemAffiliateWebUrl: 'https://www.ebay.com/itm/1?mkcid=1&campid=123',
  }, { category: 'Home', fetchedAt: 'now' });
  assert.equal(d.discountPercent, 56);
  assert.match(d.url, /campid=123/);
});

test('walmart signature verifies with the matching public key', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const h = walmartHeaders({ consumerId: 'abc', keyVersion: '1', key: pem, timestamp: '123' });
  const ok = crypto.createVerify('RSA-SHA256').update('abc\n123\n1\n').verify(publicKey, h['WM_SEC.AUTH_SIGNATURE'], 'base64');
  assert.ok(ok);
  const d = normalizeWalmartItem({ itemId: 9, name: 'TV', salePrice: 228, msrp: 448, productTrackingUrl: 'https://goto.walmart.com/x' }, { fetchedAt: 'now' });
  assert.equal(d.discountPercent, 49);
});

test('feed CSV with quotes parses and maps columns', () => {
  const rows = parseCSV('SKU,Name,SalePrice,RetailPrice,TrackingURL\n1,"Trimmer, 40V ""Pro""",$99.00,$199.00,https://aff.example/1\n');
  assert.equal(rows[0].Name, 'Trimmer, 40V "Pro"');
  const d = normalizeFeedRow(rows[0], { store: "Lowe's", columns: { id: 'SKU', title: 'Name', price: 'SalePrice', originalPrice: 'RetailPrice', url: 'TrackingURL' } }, 'now');
  assert.equal(d.id, 'lowes:1');
  assert.equal(d.discountPercent, 50);
});

import { captionsFor, buildSocial } from '../src/social.js';
import { dealScore } from '../src/deals.js';

test('no 40% floor: small real discounts are kept, ranked by deal score', () => {
  const out = filterDeals([
    { ...base, id: 'small', price: 85, originalPrice: 100 },          // 15% off, $15 saved
    { ...base, id: 'big', price: 150, originalPrice: 400 },           // 63% off, $250 saved
    { ...base, id: 'tiny', price: 98, originalPrice: 100 },           // 2% off: noise
  ], { minOriginalPrice: 15 });
  assert.deepEqual(out.map((d) => d.id), ['big', 'small']);
  assert.ok(out[0].score > out[1].score);
  assert.ok(dealScore({ discountPercent: 30, price: 70, originalPrice: 100, lowestSeen: true }) >
            dealScore({ discountPercent: 30, price: 70, originalPrice: 100 }));
});

test('captions disclose, fit on X, and keep Amazon prices out by default', () => {
  const long = 'Super Ultra Deluxe Professional Grade Stainless Steel Multi-Function Pressure Cooker Air Fryer Combo With Accessories and Recipe Book Bundle Edition';
  const amz = { ...base, store: 'Amazon', title: long, price: 89.99, originalPrice: 199.99, discountPercent: 55, currency: 'USD', category: 'Home & Kitchen', url: 'https://www.amazon.com/dp/B0TEST?tag=t-20' };
  const c = captionsFor(amz, { disclosure: '#ad', hashtags: ['#deals'] });
  for (const k of ['x', 'facebook', 'instagram']) assert.match(c[k], /^#ad /);
  assert.ok(c.x.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).length <= 280);
  assert.ok(c.x.includes('tag=t-20'));
  assert.ok(!c.facebook.includes('$89.99'));
  assert.ok(captionsFor(amz, { amazonShowPrice: true }).facebook.includes('$89.99'));
  const wm = captionsFor({ ...amz, store: 'Walmart' }, {});
  assert.ok(wm.x.includes('$89.99') && wm.x.includes('55% off'));
  assert.match(c.facebook, /#HomeKitchenDeals/);
  const social = buildSocial([{ ...amz, score: 5 }, { ...amz, id: 'b', score: 9 }], { social: { postsPerScan: 1 } });
  assert.equal(social.posts.length, 1);
  assert.equal(social.posts[0].id, 'b');
});
