// Runs every enabled source, keeps the 40%+ deals, and writes public/deals.json for the site.
//   npm run scan
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, log, readJSON, writeJSON } from './util.js';
import { filterDeals, updateHistory, carryOver } from './deals.js';
import { buildSocial } from './social.js';
import * as amazon from './sources/amazon.js';
import * as ebay from './sources/ebay.js';
import * as walmart from './sources/walmart.js';
import { fetchFeed } from './sources/feed.js';

const CONFIG_FILE = path.join(ROOT, 'deals.config.json');
const DEALS_FILE = path.join(ROOT, 'public', 'deals.json');
const HISTORY_FILE = path.join(ROOT, 'data', 'price-history.json');

export async function runScan() {
  const cfg = readJSON(CONFIG_FILE, null);
  if (!cfg) throw new Error('deals.config.json is missing or not valid JSON');

  const jobs = [];
  if (cfg.amazon?.enabled) jobs.push(['Amazon', () => amazon.fetchDeals(cfg.amazon, cfg)]);
  if (cfg.ebay?.enabled) jobs.push(['eBay', () => ebay.fetchDeals(cfg.ebay, cfg)]);
  if (cfg.walmart?.enabled) jobs.push(['Walmart', () => walmart.fetchDeals(cfg.walmart, cfg)]);
  for (const f of cfg.feeds || []) if (f.enabled) jobs.push([f.store, () => fetchFeed(f)]);

  if (!jobs.length) {
    log('No sources enabled. Turn one on in deals.config.json (or run `npm run demo` to preview the site).');
    return null;
  }

  const observed = [];
  const failed = new Set();
  const report = {};
  for (const [store, run] of jobs) {
    log(`Scanning ${store}...`);
    try {
      const items = await run();
      observed.push(...items);
      report[store] = { ok: true, candidates: items.length };
    } catch (e) {
      failed.add(store);
      report[store] = { ok: false, error: e.message };
      log(`${store} failed: ${e.message}`);
    }
  }

  const history = readJSON(HISTORY_FILE, {});
  const previous = readJSON(DEALS_FILE, { deals: [] });
  const kept = carryOver(previous.demo ? [] : previous.deals, failed, cfg.keepFailedSourceDealsHours ?? 20);

  const deals = filterDeals([...observed, ...kept], cfg, history);
  updateHistory(history, observed);
  writeJSON(HISTORY_FILE, history);

  const social = buildSocial(deals, cfg); // adds share captions to every deal
  writeJSON(path.join(ROOT, 'public', 'social-posts.json'), social);

  const stores = [...new Set(deals.map((d) => d.store))];
  writeJSON(DEALS_FILE, {
    siteName: cfg.siteName || 'Deals',
    generatedAt: new Date().toISOString(),
    minDiscountPercent: cfg.minDiscountPercent,
    stores,
    deals,
  });

  for (const s of stores) report[s] && (report[s].dealsPublished = deals.filter((d) => d.store === s).length);
  writeJSON(path.join(ROOT, 'data', 'last-scan.json'), { at: new Date().toISOString(), report }); // private, not on the site
  log(`Published ${deals.length} deals to public/deals.json and ${social.posts.length} ready-to-post picks to public/social-posts.json`);
  console.table(report);
  return deals;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  runScan().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
