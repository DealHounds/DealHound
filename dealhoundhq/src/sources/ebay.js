// eBay via the Browse API, with eBay Partner Network (EPN) affiliate links.
// Passing your EPN campaign ID in X-EBAY-C-ENDUSERCTX makes eBay return itemAffiliateWebUrl.
import { fetchJSON, sleep, log, requireEnv, round2, toNumber } from '../util.js';

let token = null;

async function getToken() {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const basic = Buffer.from(`${process.env.EBAY_CLIENT_ID}:${process.env.EBAY_CLIENT_SECRET}`).toString('base64');
  const body = await fetchJSON('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }),
  });
  token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in || 7200) * 1000 };
  return token.value;
}

export function normalizeEbayItem(it, { category, fetchedAt }) {
  const price = toNumber(it?.price?.value);
  const mp = it?.marketingPrice;
  const original = toNumber(mp?.originalPrice?.value);
  if (!it?.itemId || !(price > 0) || !(original > price)) return null;
  const pct = toNumber(mp?.discountPercentage);
  return {
    id: `ebay:${it.itemId}`,
    store: 'eBay',
    title: it.title,
    url: it.itemAffiliateWebUrl || it.itemWebUrl,
    image: it.image?.imageUrl || it.thumbnailImages?.[0]?.imageUrl || null,
    price: round2(price),
    originalPrice: round2(original),
    discountPercent: Number.isFinite(pct) ? Math.round(pct) : Math.round((1 - price / original) * 100),
    currency: it.price.currency || 'USD',
    priceLabel: mp?.priceTreatment === 'MINIMUM_ADVERTISED_PRICE' ? 'MAP' : 'Was',
    merchant: it.seller?.username || null,
    condition: it.condition || null,
    category,
    fetchedAt,
  };
}

export async function fetchDeals(cfg) {
  requireEnv(['EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET'], 'eBay');
  if (!process.env.EBAY_CAMPAIGN_ID) log('  ebay: EBAY_CAMPAIGN_ID not set, so links will NOT earn commission');
  const bearer = await getToken();
  const out = [];
  for (const s of cfg.searches || []) {
    const filters = ['buyingOptions:{FIXED_PRICE}'];
    if (cfg.newOnly !== false) filters.push('conditions:{NEW}');
    const qs = new URLSearchParams({ q: s.q, limit: '100', filter: filters.join(',') });
    if (s.categoryIds) qs.set('category_ids', s.categoryIds);
    try {
      const res = await fetchJSON(`https://api.ebay.com/buy/browse/v1/item_summary/search?${qs}`, {
        headers: {
          Authorization: `Bearer ${bearer}`,
          'X-EBAY-C-MARKETPLACE-ID': cfg.marketplace || 'EBAY_US',
          ...(process.env.EBAY_CAMPAIGN_ID && {
            'X-EBAY-C-ENDUSERCTX': `affiliateCampaignId=${process.env.EBAY_CAMPAIGN_ID}`,
          }),
        },
      });
      const fetchedAt = new Date().toISOString();
      const items = res.itemSummaries || [];
      for (const it of items) {
        const d = normalizeEbayItem(it, { category: s.category, fetchedAt });
        if (d) out.push(d);
      }
      log(`  ebay "${s.q}": ${items.length} items`);
    } catch (e) {
      log(`  ebay "${s.q}" failed: ${e.message}`);
      if (e.status === 401) throw e;
    }
    await sleep(300);
  }
  return out;
}
