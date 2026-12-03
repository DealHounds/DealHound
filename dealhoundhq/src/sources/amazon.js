// Amazon via the Creators API (the replacement for PA-API 5, which Amazon retired in 2026).
// Docs: https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction
//
// Amazon's rules this module follows:
//  - Prices come only from the API (no scraping) and are stamped with fetchedAt so the site can
//    show "price as of" and drop anything older than 24 hours.
//  - Every link carries your partner tag.
//  - Calls are throttled to about 1 per second (the default Creators API rate).
import { fetchJSON, sleep, log, requireEnv, round2 } from '../util.js';

const TOKEN_URLS = {
  NA: 'https://api.amazon.com/auth/o2/token',
  EU: 'https://api.amazon.co.uk/auth/o2/token',
  FE: 'https://api.amazon.co.jp/auth/o2/token',
};
const API_BASE = 'https://creatorsapi.amazon/catalog/v1';
const RESOURCES = [
  'images.primary.large',
  'itemInfo.title',
  'offersV2.listings.price',
  'offersV2.listings.availability',
  'offersV2.listings.condition',
  'offersV2.listings.merchantInfo',
  'offersV2.listings.isBuyBoxWinner',
  'offersV2.listings.dealDetails',
];

let token = null; // { value, expiresAt }

async function getToken(region) {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const body = await fetchJSON(TOKEN_URLS[region] || TOKEN_URLS.NA, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'client_credentials',
      client_id: process.env.AMAZON_CREDENTIAL_ID,
      client_secret: process.env.AMAZON_CREDENTIAL_SECRET,
      scope: 'creatorsapi::default',
    }),
  });
  if (!body.access_token) throw new Error('Amazon: token response had no access_token');
  token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in || 3600) * 1000 };
  return token.value;
}

async function searchItems(cfg, params) {
  const bearer = await getToken(cfg.region);
  return fetchJSON(`${API_BASE}/searchItems`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${bearer}`,
      'Content-Type': 'application/json',
      'x-marketplace': cfg.marketplace,
    },
    body: JSON.stringify({
      partnerTag: process.env.AMAZON_PARTNER_TAG,
      marketplace: cfg.marketplace,
      resources: RESOURCES,
      itemCount: 10,
      ...params,
    }),
  });
}

/** Make sure the link carries the partner tag, even if Amazon ever returns one without it. */
export function withTag(url, tag) {
  try {
    const u = new URL(url);
    u.searchParams.set('tag', tag);
    return u.toString();
  } catch {
    return url;
  }
}

/** Turn one Creators API item into our common deal shape (or null if it isn't usable). */
export function normalizeAmazonItem(item, { tag, category, marketplace, fetchedAt }) {
  const listings = item?.offersV2?.listings || item?.offers?.listings || [];
  const listing = listings.find((l) => l.isBuyBoxWinner) || listings[0];
  const price = listing?.price?.money?.amount;
  const basis = listing?.price?.savingBasis?.money?.amount;
  if (!item?.asin || !item.detailPageURL || !(price > 0) || !(basis > price)) return null;

  const pct = listing.price?.savings?.percentage;
  return {
    id: `amazon:${item.asin}`,
    store: 'Amazon',
    title: item.itemInfo?.title?.displayValue || 'Amazon item',
    url: withTag(item.detailPageURL, tag),
    image: item.images?.primary?.large?.url || item.images?.primary?.medium?.url || null,
    price: round2(price),
    originalPrice: round2(basis),
    discountPercent: Number.isFinite(pct) && pct > 0 ? Math.round(pct) : Math.round((1 - price / basis) * 100),
    currency: listing.price.money.currency || 'USD',
    priceLabel: listing.price.savingBasis.savingBasisTypeLabel || 'List price',
    dealBadge: listing.dealDetails?.badge || null,
    merchant: listing.merchantInfo?.name || null,
    category,
    marketplace,
    fetchedAt,
  };
}

export async function fetchDeals(cfg, globalCfg) {
  requireEnv(['AMAZON_PARTNER_TAG', 'AMAZON_CREDENTIAL_ID', 'AMAZON_CREDENTIAL_SECRET'], 'Amazon');
  const tag = process.env.AMAZON_PARTNER_TAG;
  const out = [];
  for (const s of cfg.searches || []) {
    const { category, ...searchParams } = s;
    for (let page = 1; page <= (cfg.pagesPerSearch || 1); page++) {
      try {
        const res = await searchItems(cfg, {
          ...searchParams,
          itemPage: page,
          condition: cfg.condition || 'New',
          // Ask Amazon for discounted items only (at least our small noise floor).
          minSavingPercent: Math.min(99, Math.max(1, globalCfg.minDiscountPercent || 1)),
        });
        const items = res?.searchResult?.items || [];
        const fetchedAt = new Date().toISOString();
        for (const it of items) {
          const d = normalizeAmazonItem(it, { tag, category: category || s.searchIndex, marketplace: cfg.marketplace, fetchedAt });
          if (d) out.push(d);
        }
        log(`  amazon "${s.keywords}" p${page}: ${items.length} items`);
        if (items.length < 10) break; // no more pages
      } catch (e) {
        log(`  amazon "${s.keywords}" p${page} failed: ${e.message}`);
        if (e.status === 401 || e.status === 403) throw e; // bad credentials: stop early
        break;
      } finally {
        await sleep(1100); // stay under ~1 request/second
      }
    }
  }
  return out;
}
