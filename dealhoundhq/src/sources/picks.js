// Hand-picked deals ("Hound's picks") from picks.json.
//
// Until Amazon grants Creators API access (it requires sales first), this is how Amazon deals get on
// the site: copy a link with Amazon's SiteStripe toolbar (it already contains your tag), paste it into
// picks.json with a title and a short note, and commit. Picks have no price on purpose: without the API
// you can't keep Amazon prices up to date, so the button says "See today's price".
// Picks work for any store, not just Amazon.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, log } from '../util.js';

const DAY = 86_400_000;
const AMAZON_FULL = /(^|\.)amazon\.[a-z.]+$/i;
const AMAZON_SHORT = /(^|\.)(amzn\.to|amzn\.com|a\.co)$/i;

function storeFromHost(host) {
  if (AMAZON_FULL.test(host) || AMAZON_SHORT.test(host)) return 'Amazon';
  const base = host.replace(/^www\./, '').split('.')[0];
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function normalizePick(p, { maxAgeDays = 14, now = Date.now(), tag } = {}) {
  if (!p || typeof p !== 'object' || !p.url || !p.title) return { pick: null, problem: 'needs both "url" and "title"' };
  let u;
  try { u = new URL(String(p.url).trim()); } catch { return { pick: null, problem: `"${p.url}" is not a web address` }; }
  if (!/^https?:$/.test(u.protocol)) return { pick: null, problem: `"${p.url}" is not a web address` };

  let problem = null;
  if (AMAZON_FULL.test(u.hostname) && !u.searchParams.get('tag')) {
    if (tag) u.searchParams.set('tag', tag);
    else problem = `Amazon link for "${p.title}" has no tag, so it won't earn commission. Copy it with SiteStripe.`;
  }

  // A plain date like "2026-12-03" means that day in the US, not midnight UTC (which shows as the day before).
  const added = p.added ? Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(String(p.added).trim()) ? `${String(p.added).trim()}T12:00:00-05:00` : p.added) : now;
  const addedAt = Number.isNaN(added) ? now : added;
  if (maxAgeDays > 0 && now - addedAt > maxAgeDays * DAY) return { pick: null, problem: null, expired: true };

  const slug = (u.hostname + u.pathname).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  return {
    problem,
    pick: {
      id: `pick:${slug}`,
      kind: 'pick',
      store: p.store || storeFromHost(u.hostname),
      title: String(p.title).trim(),
      note: p.note ? String(p.note).trim() : '',
      url: u.toString(),
      image: p.image && /^https:\/\//.test(p.image) ? p.image : null,
      category: p.category || null,
      added: new Date(addedAt).toISOString(),
      fetchedAt: new Date(now).toISOString(),
    },
  };
}

export function loadPicks(cfg = {}) {
  const file = path.resolve(ROOT, cfg.file || 'picks.json');
  if (!fs.existsSync(file)) return [];
  let list;
  try {
    list = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`picks.json isn't valid JSON (check commas and quotes): ${e.message}`);
  }
  if (!Array.isArray(list)) throw new Error('picks.json must be a list: [ {...}, {...} ]');

  const tag = process.env.AMAZON_PARTNER_TAG || cfg.amazonTag || '';
  const out = [];
  let expired = 0;
  for (const p of list) {
    const r = normalizePick(p, { maxAgeDays: cfg.maxAgeDays ?? 14, tag });
    if (r.problem) log(`  picks: ${r.problem}`);
    if (r.expired) expired++;
    if (r.pick && !out.some((x) => x.id === r.pick.id)) out.push(r.pick);
  }
  log(`  picks: ${out.length} active${expired ? `, ${expired} older than ${cfg.maxAgeDays ?? 14} days hidden` : ''}`);
  return out.sort((a, b) => Date.parse(b.added) - Date.parse(a.added));
}
