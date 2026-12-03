# DealHoundHQ: deal finder

Scans Amazon (plus optional eBay, Walmart and affiliate feeds such as Lowe's) for real price drops, ranks them
by how good they are, puts **your affiliate link** on every item, publishes them to a fast, mobile-first
website that people can **install on their phone like an app**, and writes **ready-to-post social media
captions** for the best ones.

No packages to install. It only needs Node.js 22.9 or newer.

```
npm run demo     # preview the site with sample data -> http://localhost:8080
npm run scan     # pull real deals -> public/deals.json + public/social-posts.json
npm start        # serve the site and re-scan every 2 hours
npm test         # run the tests
```

---

## 1. Preview it (2 minutes)

```
npm run demo
```
Open http://localhost:8080. A yellow banner marks the sample data. It goes away after your first real scan.

## 2. Get your keys

Copy `.env.example` to `.env` and fill it in.

| Store | What you need | Where |
|---|---|---|
| **Amazon** (main) | Associates tag (e.g. `mydeals-20`) + **Creators API** credential ID/secret | Associates Central → Tools → Creators API |
| eBay | Developer app keys + eBay Partner Network campaign ID | developer.ebay.com, partnernetwork.ebay.com |
| Walmart, Target, other Impact stores | Impact Account SID + Auth Token, and approval for each store | app.impact.com → Settings → API |
| Best Buy | Free Best Buy API key (+ Best Buy approved on Impact for commission) | developer.bestbuy.com |
| Lowe's, Home Depot, Target, Best Buy… | Product feed from their affiliate network | Join on Impact / CJ / Rakuten, download the feed |

**Amazon note:** Amazon shut down the old Product Advertising API (PA-API 5) in 2026. This project uses the
**Creators API**, which replaced it. Amazon can limit API access on new Associates accounts until the account
has some qualifying sales. If you get a 403 error, check your status in Associates Central.

## 3. Choose what to scan

Edit `deals.config.json`:

- `minDiscountPercent`: a small noise filter so "2% off" items don't clutter the site. Default `10`.
  Set it to `0` to keep every discounted item. Deals are **ranked by a deal score** (see below), not cut off at a percentage.
- `maxDiscountPercent`: anything above this (default 92%) is usually a pricing error, so it's skipped.
- `minOriginalPrice`: skips cheap filler ("75% off a $4 cable").
- `amazon.searches`: keywords + Amazon category (`searchIndex`). Amazon is asked to return only items
  already at your discount floor (`minSavingPercent`), so every API call counts.
  Common US categories: `Electronics, Computers, HomeAndKitchen, ToolsAndHomeImprovement, ToysAndGames,
  SportsAndOutdoors, Beauty, VideoGames, Fashion, Baby, PetSupplies, Automotive, OfficeProducts`.
- `social`: how many top deals to prepare posts for (`postsPerScan`), your site address (`siteUrl`), hashtags,
  the disclosure tag, and whether Amazon captions include the price (`amazonShowPrice`, off by default).
- Turn eBay, Impact (Walmart etc.), Best Buy or feeds on with `"enabled": true`.
- `impact.searches`: a keyword plus the store's name as it appears on Impact. A store you're not approved
  for yet is skipped automatically. Every Impact link is already your tracking link.
- `bestbuy.searches`: keywords; only items Best Buy marks as on sale are returned. Links are wrapped in
  your Best Buy tracking link from Impact once Best Buy approves you there.

**Amazon's rate limit** starts at about 1 request per second and a daily cap, and rises as your sales grow. Each search page costs 1 request. 10 searches × 2 pages every 2 hours ≈ 240 requests a day.

## 4. Put it online

**Option A: free, fully automatic (GitHub Pages).**
1. Push this folder to a GitHub repo.
2. Settings → Secrets and variables → Actions: add each key from `.env.example`.
3. Settings → Pages → Source: **GitHub Actions**.
4. Actions → "Scan deals and publish site" → Run workflow. After that it runs every 2 hours by itself.

To use your own domain, add it under Settings → Pages.

**Option B: your own server/VPS.** Run `npm start` (use pm2 or systemd to keep it running), with a reverse proxy
(Caddy or Nginx) for HTTPS.

**Option C: an existing website.** Run `npm run scan` on a schedule and upload the contents of `public/`,
or have your site read `public/deals.json`.

## 5. The mobile app

The site is a Progressive Web App:
- **Android / Chrome:** an "Install app" button appears in the header.
- **iPhone:** Safari → Share → *Add to Home Screen*.

It opens full screen with its own icon, works offline with the last deals it loaded, and refreshes itself.
If you later want it in the App Store or Google Play, the same site can be wrapped with Capacitor or a
"PWA to app store" service. No rewrite is needed.

## Hound's picks (hand-picked deals, e.g. Amazon before API access)

Amazon only opens its API after you've made sales, so until then you add Amazon deals by hand:

1. Sign in to Amazon Associates, open the product on amazon.com, and use the **SiteStripe** bar at the top:
   **Get Link → Text → Short link** (looks like `https://amzn.to/3abcXYZ`). It already contains your tag.
2. On GitHub open `dealhoundhq/picks.json`, click the pencil, and add an entry:

```json
[
  {
    "url": "https://amzn.to/3abcXYZ",
    "title": "Ninja 6-qt Air Fryer",
    "note": "Lowest price I've seen this year, and the basket is dishwasher safe.",
    "category": "Home & Kitchen",
    "added": "2026-12-03"
  }
]
```

   Separate entries with a comma: `[ {...}, {...} ]`. `url` and `title` are required; `note`, `category`,
   `added` and `image` are optional.
3. Commit. Within a few minutes the pick shows at the top of the site under **Hound's picks** and in the
   **Social post kit**, with ready-made captions.

Picks show **no price** on purpose (you can't keep Amazon prices current without the API); the button says
"See today's price". Picks disappear 14 days after their `added` date (change `picks.maxAgeDays` in
`deals.config.json`). Picks work for any store's link, not just Amazon.

## Posting to social media

Every scan writes `public/social-posts.json`: the top deals by score, each with captions for **X**,
**Facebook** and **Instagram**. Two ways to post them:

- **Social post kit** (`/posts.html`, linked in the site footer): pick a deal, switch between X / Facebook /
  Instagram, edit the caption, then **Copy caption**, **Post on X** or **Share on Facebook**.
- **Share button** on every deal card: on a phone it opens the share sheet (Instagram, Facebook, X, Messages…);
  on a computer it copies the caption.

Rules built into the captions:
- Every caption **starts with `#ad`**. Amazon and the FTC require a clear disclosure on each post with an
  affiliate link (Amazon accepts `#ad`, `(paid link)` or `#CommissionsEarned`). Don't remove it.
- Put "As an Amazon Associate I earn from qualifying purchases." in each account's **bio/about** section.
- Add each social account to your site list in **Associates Central**, and keep the accounts public.
- A post can't update itself, but Amazon prices change constantly, so **Amazon captions leave out the price**
  by default ("Big price drop right now… check today's price"). Walmart/eBay/feed captions include the price
  with the date it was checked.
- Instagram captions can't have clickable links, so they say "link in bio". Put your site's address in the bio.

**Deal score:** % off, plus dollars saved, plus bonuses for "lowest price we've seen", a fresh price drop,
and Amazon's own deal badges. The site's default "Top picks" sort and the social posts both use it.

## How it avoids fake deals

- Prices come only from official APIs and feeds, never from scraping.
- Every price ever seen goes into `data/price-history.json`. Once an item has a week of history, it is
  **rejected if its "list price" is far above anything it has actually sold for** (the classic inflated-list-price trick).
- Cards are tagged **"Lowest we've seen"** and **"New"** based on that history.
- Deals more than 24 hours old are never shown.

## Rules you must follow (to keep your affiliate accounts)

- The footer already includes the affiliate disclosure, including Amazon's required line
  *"As an Amazon Associate I earn from qualifying purchases."* Keep it.
- Amazon prices must be current. Every card shows "Price as of …", and nothing older than 24 hours is shown.
  Keep the scan running at least daily.
- Don't scrape Amazon, and don't copy Amazon prices into images, emails, or offline material.
  Amazon Associates links aren't allowed in emails, PDFs or other offline promotion. Send people to your site instead.
- Read each program's operating agreement. Rules change, and these notes aren't legal advice.

## Files

```
deals.config.json        what to scan, discount rules, site name
.env                     your keys (never commit this)
src/scan.js              runs all sources -> public/deals.json
src/deals.js             deal score, de-dupe, fake-discount check, price history
src/social.js            social media captions (X, Facebook, Instagram)
src/sources/amazon.js    Amazon Creators API (OAuth, searchItems, OffersV2)
src/sources/ebay.js      eBay Browse API + Partner Network links
src/sources/impact.js    Impact partner API (Walmart, Target, Best Buy links...)
src/sources/bestbuy.js   Best Buy Developer API
src/sources/walmart.js   Walmart.io affiliate API (older direct route)
src/sources/feed.js      any CSV/JSON affiliate product feed (Lowe's etc.)
src/server.js            static server + optional scan timer
public/                  the website / installable app (posts.html = social post kit)
.github/workflows/       automatic scan + publish every 2 hours
```

To rename the site, change `siteName` in `deals.config.json` and `name` in `public/manifest.webmanifest`. Then replace `public/icon.svg`
and regenerate the PNG icons.
