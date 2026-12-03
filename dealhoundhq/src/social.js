// Ready-to-post social media captions for each deal.
//
// Disclosure: Amazon (and the FTC) want a clear disclosure on every post with an affiliate link.
// Amazon names "#ad", "(paid link)" or "#CommissionsEarned" as acceptable; we put it at the start.
// Your account bio should also say: "As an Amazon Associate I earn from qualifying purchases."
//
// Prices: a social post can't update itself, but Amazon prices change constantly. To stay on the safe
// side, Amazon captions leave out the price and % off unless you set social.amazonShowPrice = true.
// Other stores' captions include the price, stamped with the date it was checked.

const X_LIMIT = 280;
const X_LINK_LENGTH = 23; // X counts every link as 23 characters

const money = (n, cur = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }).format(n);

function shorten(text, max) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 15))}…`;
}

function tagFor(category) {
  if (!category) return null;
  const words = category.replace(/&/g, ' ').split(/[^A-Za-z0-9]+/).filter(Boolean);
  return words.length ? `#${words.map((w) => w[0].toUpperCase() + w.slice(1)).join('')}Deals` : null;
}

function checkedOn(iso) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function captionsFor(d, social = {}, siteName = 'DealHoundHQ') {
  const disclosure = social.disclosure || '#ad';
  const showPrice = d.store !== 'Amazon' || social.amazonShowPrice === true;
  const tags = [...(social.hashtags || ['#deals']), tagFor(d.category)].filter(Boolean);
  const saved = d.originalPrice - d.price;

  const dealLine = showPrice
    ? `${money(d.price, d.currency)} (was ${money(d.originalPrice, d.currency)}, ${d.discountPercent}% off)`
    : 'Big price drop right now';
  const priceNote = showPrice ? `Price as of ${checkedOn(d.fetchedAt)}; may change.` : 'Check today’s price at the link.';
  const where = siteName + (social.siteUrl ? ` (${social.siteUrl})` : '');

  // X / Twitter: short, link included, fits in 280
  const xTail = ` ${'x'.repeat(X_LINK_LENGTH)} ${tags.slice(0, 2).join(' ')}`;
  const xHead = `${disclosure} 🔥 `;
  const xBody = ` at ${d.store}: ${dealLine}.`;
  const room = X_LIMIT - xHead.length - xBody.length - xTail.length;
  const x = `${xHead}${shorten(d.title, Math.max(30, room))}${xBody} ${d.url} ${tags.slice(0, 2).join(' ')}`;

  // Facebook: longer, link included
  const facebook = [
    `${disclosure} 🐾 Deal spotted at ${d.store}!`,
    '',
    d.title,
    showPrice ? `💲 ${dealLine}${saved >= 1 ? `, you save ${money(saved, d.currency)}` : ''}` : `💲 ${dealLine}`,
    priceNote,
    '',
    `👉 ${d.url}`,
    '',
    `More deals every day on ${where}.`,
    tags.join(' '),
  ].join('\n');

  // Instagram: links in captions aren't clickable, so point to the link in bio
  const instagram = [
    `${disclosure} 🐾 ${shorten(d.title, 120)}`,
    '',
    `${dealLine} at ${d.store}`,
    showPrice ? priceNote : 'Tap the link in bio for today’s price.',
    '',
    `🔗 Link in bio. Find it on ${where}.`,
    '',
    [...tags, '#shopping', '#savemoney', '#dealsdaily'].join(' '),
  ].join('\n');

  return { x, facebook, instagram };
}

/** Captions for a hand-picked deal: no price, a "see today's price" call to action. */
export function captionsForPick(p, social = {}, siteName = 'DealHoundHQ') {
  const disclosure = social.disclosure || '#ad';
  const tags = [...(social.hashtags || ['#deals']), tagFor(p.category)].filter(Boolean);
  const where = siteName + (social.siteUrl ? ` (${social.siteUrl})` : '');
  const note = p.note ? shorten(p.note, 200) : `Spotted a good one at ${p.store}.`;

  const xTail = ` ${'x'.repeat(X_LINK_LENGTH)} ${tags.slice(0, 2).join(' ')}`;
  const xHead = `${disclosure} 🐾 Hound's pick: `;
  const room = X_LIMIT - xHead.length - xTail.length - 4;
  const titleRoom = Math.max(30, Math.min(110, room - 2));
  const noteRoom = room - Math.min(titleRoom, p.title.length) - 3;
  const xNote = noteRoom > 25 ? ` – ${shorten(note, noteRoom)}` : '';
  const x = `${xHead}${shorten(p.title, titleRoom)}${xNote} ${p.url} ${tags.slice(0, 2).join(' ')}`;

  const facebook = [
    `${disclosure} 🐾 Hound's pick at ${p.store}!`,
    '',
    p.title,
    note,
    '',
    `👉 Check today's price: ${p.url}`,
    '',
    `More deals every day on ${where}.`,
    tags.join(' '),
  ].join('\n');

  const instagram = [
    `${disclosure} 🐾 Hound's pick: ${shorten(p.title, 120)}`,
    '',
    note,
    '',
    `🔗 Link in bio for today's price. Find it on ${where}.`,
    '',
    [...tags, '#shopping', '#amazonfinds', '#dealsdaily'].join(' '),
  ].join('\n');

  return { x, facebook, instagram };
}

/** Adds share captions to every deal and pick; returns what to post (picks first, then top deals). */
export function buildSocial(deals, cfg, handPicked = []) {
  const social = cfg.social || {};
  const siteName = cfg.siteName || 'DealHoundHQ';
  for (const d of deals) d.share = captionsFor(d, social, siteName);
  for (const p of handPicked) p.share = captionsForPick(p, social, siteName);
  const top = [...deals].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, social.postsPerScan ?? 15);
  return {
    generatedAt: new Date().toISOString(),
    note: 'Top deals to post. Every caption starts with a disclosure. Keep it there.',
    posts: [
      ...handPicked.map((p) => ({
        id: p.id, kind: 'pick', store: p.store, title: p.title, note: p.note, image: p.image, url: p.url,
        added: p.added, captions: p.share,
      })),
      ...top.map((d) => ({
      id: d.id, store: d.store, title: d.title, image: d.image, url: d.url,
      price: d.price, originalPrice: d.originalPrice, discountPercent: d.discountPercent,
      currency: d.currency, score: d.score, fetchedAt: d.fetchedAt, captions: d.share,
      })),
    ],
  };
}
