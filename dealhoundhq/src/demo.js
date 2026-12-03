// Writes made-up sample deals so you can preview the site before you have API keys.
// The site shows a "Demo data" banner whenever these are loaded. Run `npm run scan` to replace them.
import path from 'node:path';
import { ROOT, writeJSON, readJSON } from './util.js';
import { dealScore } from './deals.js';
import { buildSocial } from './social.js';

const now = Date.now();
const ago = (min) => new Date(now - min * 60_000).toISOString();

const samples = [
  ['Amazon', 'Wireless Noise-Cancelling Over-Ear Headphones', 59.99, 149.99, 'Electronics', 'Limited time deal'],
  ['Amazon', '6-Quart Digital Air Fryer with Viewing Window', 69.99, 99.99, 'Home & Kitchen', null],
  ['Amazon', '20V Cordless Drill Driver Kit, 2 Batteries', 69.0, 159.0, 'Tools', 'Lightning deal'],
  ['Amazon', 'Robot Vacuum with Self-Empty Base', 279.99, 449.99, 'Home & Kitchen', null],
  ['Amazon', 'Smart Video Doorbell, 2K, Battery Powered', 59.99, 99.99, 'Electronics', null],
  ['Amazon', 'Adjustable Dumbbell Set, 5–52.5 lb', 249.0, 329.0, 'Sports & Outdoors', null],
  ['Amazon', 'Vitamin C Brightening Serum, 1 fl oz', 19.99, 28.0, 'Beauty', null],
  ['Amazon', 'Building Block Space Station Set, 1,200 Pieces', 79.99, 99.99, 'Toys', null],
  ['Amazon', 'Mechanical Gaming Keyboard, RGB, Hot-Swappable', 34.99, 89.99, 'Gaming', 'Limited time deal'],
  ['Amazon', '27" 1440p IPS Monitor, 165Hz', 199.99, 299.99, 'Computers', null],
  ['Walmart', '55" 4K UHD Smart TV', 298.0, 448.0, 'Electronics', null],
  ['Walmart', '7-Piece Nonstick Cookware Set', 39.97, 89.0, 'Home & Kitchen', null],
  ['eBay', 'True Wireless Earbuds with Charging Case (New, Sealed)', 129.0, 179.0, 'Electronics', null],
  ['eBay', 'Stand Mixer, 5-Quart, Tilt-Head', 199.99, 449.99, 'Home & Kitchen', null],
  ["Lowe's", 'Cordless String Trimmer, 40V', 149.0, 199.0, 'Home Improvement', null],
  ["Lowe's", '18-Gallon Wet/Dry Shop Vacuum', 64.98, 129.0, 'Home Improvement', null],
];

const deals = samples.map(([store, title, price, originalPrice, category, dealBadge], i) => {
  const d = {
    id: `demo:${i}`,
    store,
    title,
    url: 'https://example.com/demo-deal',
    image: null,
    price,
    originalPrice,
    discountPercent: Math.round((1 - price / originalPrice) * 100),
    currency: 'USD',
    priceLabel: store === 'Walmart' ? 'MSRP' : store === 'Amazon' ? 'List price' : 'Was',
    dealBadge,
    category,
    fetchedAt: ago(5 + i * 3),
    firstSeen: ago(30 + i * 40),
    isNew: i % 4 === 0,
    lowestSeen: i % 3 === 0,
  };
  return { ...d, score: dealScore(d) };
}).sort((a, b) => b.score - a.score);

const cfg = readJSON(path.join(ROOT, 'deals.config.json'), {});
const social = buildSocial(deals, cfg);
writeJSON(path.join(ROOT, 'public', 'social-posts.json'), { ...social, demo: true });
writeJSON(path.join(ROOT, 'public', 'deals.json'), {
  siteName: cfg.siteName || 'DealHoundHQ',
  demo: true,
  generatedAt: new Date(now).toISOString(),
  minDiscountPercent: cfg.minDiscountPercent ?? 10,
  stores: [...new Set(deals.map((d) => d.store))],
  deals,
});
console.log(`Wrote ${deals.length} demo deals and ${social.posts.length} demo social posts`);
