// Impact (impact.com) partner API: Walmart, Target, Best Buy, Lowe's and every other store you've joined on Impact.
// Docs: https://integrations.impact.com  (Partner API, Basic auth with Account SID + Auth Token)
//
//  - Product deals come from the catalog search. Each item's Url is already YOUR tracking link.
//  - Programs you've joined (and their tracking links) come from /Campaigns; other sources use that
//    to turn a plain product link into a commission-earning deep link (see trackingLinkFor).
//
// Needs IMPACT_ACCOUNT_SID and IMPACT_AUTH_TOKEN (token scopes: Catalogs, Products, Programs at least).
import { fetchJSON, sleep, log, requireEnv, round2, toNumber } from '../util.js';

const BASE = 'https://api.impact.com/Mediapartners';

function auth() {
  const sid = process.env.IMPACT_ACCOUNT_SID;
  const basic = Buffer.from(`${sid}:${process.env.IMPACT_AUTH_TOKEN}`).toString('base64');
  return { sid, headers: { Authorization: `Basic ${basic}`, Accept: 'application/json' } };
}

export function hasImpactKeys() {
  return Boolean(process.env.IMPACT_ACCOUNT_SID && process.env.IMPACT_AUTH_TOKEN);
}

let campaignsCache = null;

/** Programs (stores) you've joined on Impact, with their ready-made tracking links. */
export async function getCampaigns() {
  if (campaignsCache) return campaignsCache;
  const { sid, headers } = auth();
  const res = await fetchJSON(`${BASE}/${sid}/Campaigns?PageSize=1000`, { headers });
  campaignsCache = (res.Campaigns || []).map((c) => ({
    id: String(c.CampaignId ?? c.Id ?? ''),
    name: c.CampaignName || c.AdvertiserName || '',
    status: c.ContractStatus || '',
    trackingLink: c.TrackingLink || '',
    allowsDeeplinking: String(c.AllowsDeeplinking) !== 'false',
  }));
  return campaignsCache;
}

export function findCampaign(campaigns, storeName) {
  const want = storeName.toLowerCase().replace(/[^a-z0-9]/g, '');
  return campaigns.find((c) => {
    const have = c.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return have.includes(want) && (!c.status || /active/i.test(c.status));
  });
}

/** Impact deep link: {TrackingLink}?u={encoded product URL}. */
export function deepLink(trackingLink, productUrl) {
  if (!trackingLink) return null;
  const sep = trackingLink.includes('?') ? '&' : '?';
  return `${trackingLink}${sep}u=${encodeURIComponent(productUrl)}`;
}

/** For other sources (e.g. Best Buy API): turn a plain store link into your Impact tracking link. */
export async function trackingLinkFor(storeName) {
  if (!hasImpactKeys()) return null;
  try {
    const c = findCampaign(await getCampaigns(), storeName);
    return c && c.allowsDeeplinking && c.trackingLink ? c.trackingLink : null;
  } catch (e) {
    log(`  impact: couldn't load programs (${e.message})`);
    return null;
  }
}

export function normalizeImpactItem(it, { store, category, fetchedAt }) {
  const price = toNumber(it?.CurrentPrice);
  const original = toNumber(it?.OriginalPrice);
  if (!it?.Url || !it?.Name || !(price > 0) || !(original > price)) return null;
  if (/outofstock/i.test(it.StockAvailability || '')) return null;
  return {
    id: `impact:${it.CampaignId || ''}:${it.CatalogItemId || it.Id}`,
    store: store || it.CampaignName || 'Store',
    title: it.Name,
    url: it.Url, // already your tracking link
    image: it.ImageUrl || null,
    price: round2(price),
    originalPrice: round2(original),
    discountPercent: Math.round((1 - price / original) * 100),
    currency: it.Currency || 'USD',
    priceLabel: 'Was',
    category: category || (typeof it.Category === 'string' ? it.Category.split('>')[0].trim() : null) || null,
    fetchedAt,
  };
}

export async function fetchDeals(cfg) {
  requireEnv(['IMPACT_ACCOUNT_SID', 'IMPACT_AUTH_TOKEN'], 'Impact');
  const { sid, headers } = auth();

  let campaigns = [];
  try {
    campaigns = await getCampaigns();
    const active = campaigns.filter((c) => /active/i.test(c.status)).map((c) => c.name);
    log(`  impact: joined programs: ${active.join(', ') || 'none yet (waiting on approvals?)'}`);
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw new Error(`Impact rejected the Account SID / Auth Token (${e.status})`);
    log(`  impact: couldn't list programs: ${e.message}`);
  }

  const out = [];
  for (const s of cfg.searches || []) {
    const camp = s.store ? findCampaign(campaigns, s.store) : null;
    if (s.store && campaigns.length && !camp) {
      log(`  impact "${s.keyword}" (${s.store}): skipped, you're not approved for ${s.store} on Impact yet`);
      continue;
    }
    const qs = new URLSearchParams({ PageSize: String(s.pageSize || 100) });
    if (s.keyword) qs.set('Keyword', s.keyword);
    if (camp?.id) qs.set('Query', `CampaignId=${camp.id}`);
    let res;
    try {
      res = await fetchJSON(`${BASE}/${sid}/Catalogs/ItemSearch?${qs}`, { headers });
    } catch (e) {
      if (e.status === 400 && qs.has('Query')) {
        // Fall back to keyword-only search and filter by store name ourselves.
        qs.delete('Query');
        try { res = await fetchJSON(`${BASE}/${sid}/Catalogs/ItemSearch?${qs}`, { headers }); } catch (e2) { e = e2; }
      }
      if (!res) {
        log(`  impact "${s.keyword}" failed: ${e.message}`);
        if (e.status === 401 || e.status === 403) throw e;
        continue;
      }
    }
    const fetchedAt = new Date().toISOString();
    let items = res.Items || [];
    if (camp) items = items.filter((it) => !it.CampaignId || String(it.CampaignId) === camp.id);
    let kept = 0;
    for (const it of items) {
      const d = normalizeImpactItem(it, { store: s.store || camp?.name, category: s.category, fetchedAt });
      if (d) { out.push(d); kept++; }
    }
    log(`  impact "${s.keyword}"${s.store ? ` (${s.store})` : ''}: ${items.length} items, ${kept} discounted`);
    await sleep(500);
  }
  return out;
}
