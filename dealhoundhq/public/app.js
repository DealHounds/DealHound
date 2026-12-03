(() => {
  const $ = (id) => document.getElementById(id);
  const MAX_AGE_MS = 24 * 3600 * 1000; // never show a price older than 24h (Amazon Associates rule)
  const MIN_OPTIONS = [0, 25, 50, 70];
  const state = { q: '', sort: 'top', min: 0, stores: new Set(), cat: 'All' };
  let data = { deals: [] };

  // --- persisted filters (best effort) ---
  try { Object.assign(state, JSON.parse(localStorage.getItem('dealFilters') || '{}'), { stores: new Set() }); } catch {}
  const save = () => { try { localStorage.setItem('dealFilters', JSON.stringify({ sort: state.sort, min: state.min })); } catch {} };

  const money = (n, cur = 'USD') => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(n);
  const timeAgo = (iso) => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h} hr ago` : `${Math.round(h / 24)} d ago`;
  };
  const asOf = (iso) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const safeUrl = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : '#'; } catch { return '#'; } };

  function chip(label, pressed, onClick, extra = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `chip ${extra}`;
    b.textContent = label;
    b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', onClick);
    return b;
  }

  function renderChips() {
    const mins = MIN_OPTIONS;
    if (!mins.includes(state.min)) state.min = 0;
    $('minChips').replaceChildren(...mins.map((m) =>
      chip(m === 0 ? 'All deals' : `${m}%+ off`, state.min === m, () => { state.min = m; save(); renderChips(); render(); }, 'hot')));

    const stores = data.stores?.length ? data.stores : [...new Set([...(data.picks || []), ...data.deals].map((d) => d.store))];
    $('storeChips').replaceChildren(
      chip('All stores', state.stores.size === 0, () => { state.stores.clear(); renderChips(); render(); }),
      ...stores.map((s) => chip(s, state.stores.has(s), () => {
        state.stores.has(s) ? state.stores.delete(s) : state.stores.add(s);
        renderChips(); render();
      })),
    );

    const cats = ['All', ...[...new Set([...(data.picks || []), ...data.deals].map((d) => d.category).filter(Boolean))].sort()];
    if (!cats.includes(state.cat)) state.cat = 'All';
    $('catChips').replaceChildren(...cats.map((c) =>
      chip(c === 'All' ? 'All categories' : c, state.cat === c, () => { state.cat = c; renderChips(); render(); })));
  }

  function matches(d) {
    const q = state.q.trim().toLowerCase();
    return (state.stores.size === 0 || state.stores.has(d.store)) &&
      (state.cat === 'All' || d.category === state.cat) &&
      (!q || d.title.toLowerCase().includes(q) || (d.note || '').toLowerCase().includes(q) || (d.category || '').toLowerCase().includes(q));
  }

  function pickCard(p) {
    const node = $('cardTpl').content.firstElementChild.cloneNode(true);
    node.classList.add('is-pick');
    const url = safeUrl(p.url);
    node.querySelectorAll('a').forEach((a) => (a.href = url));
    const img = node.querySelector('img');
    if (p.image) { img.src = p.image; img.alt = p.title; img.onerror = () => img.replaceWith(placeholder(p)); }
    else img.replaceWith(placeholder(p));
    node.querySelector('.off').textContent = 'PICK';
    node.querySelector('.store').textContent = p.store;
    node.querySelector('.title a').textContent = p.title;
    node.querySelector('.prices').remove();
    node.querySelector('.save').className = 'note';
    node.querySelector('.note').textContent = p.note || '';
    node.querySelector('.go').textContent = `See today's price`;
    node.querySelector('.go').setAttribute('aria-label', `See today's price at ${p.store}`);
    node.querySelector('.asof').textContent = `Picked ${new Date(p.added).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
    node.querySelector('.share').addEventListener('click', () => share(p, url));
    return node;
  }

  function visibleDeals() {
    const q = state.q.trim().toLowerCase();
    const now = Date.now();
    const list = data.deals.filter((d) =>
      (data.demo || now - Date.parse(d.fetchedAt) < MAX_AGE_MS) &&
      d.discountPercent >= state.min &&
      (state.stores.size === 0 || state.stores.has(d.store)) &&
      (state.cat === 'All' || d.category === state.cat) &&
      (!q || d.title.toLowerCase().includes(q) || (d.category || '').toLowerCase().includes(q)));
    const by = {
      top: (a, b) => (b.score || 0) - (a.score || 0),
      discount: (a, b) => b.discountPercent - a.discountPercent,
      savings: (a, b) => (b.originalPrice - b.price) - (a.originalPrice - a.price),
      newest: (a, b) => Date.parse(b.firstSeen || b.fetchedAt) - Date.parse(a.firstSeen || a.fetchedAt),
      price: (a, b) => a.price - b.price,
    }[state.sort] || (() => 0);
    return list.sort(by);
  }

  function card(d) {
    const node = $('cardTpl').content.firstElementChild.cloneNode(true);
    const url = safeUrl(d.url);
    node.querySelectorAll('a').forEach((a) => (a.href = url));
    const img = node.querySelector('img');
    if (d.image) {
      img.src = d.image;
      img.alt = d.title;
      img.onerror = () => img.replaceWith(placeholder(d));
    } else img.replaceWith(placeholder(d));
    node.querySelector('.off').textContent = `-${d.discountPercent}%`;
    node.querySelector('.store').textContent = d.store;
    const flags = node.querySelector('.flags');
    const addFlag = (t, cls = '') => { const s = document.createElement('span'); s.className = `flag ${cls}`; s.textContent = t; flags.append(s); };
    if (topIds.has(d.id)) addFlag('Top pick', 'top');
    if (d.dealBadge) addFlag(d.dealBadge);
    if (d.lowestSeen) addFlag('Lowest we’ve seen', 'low');
    else if (d.isNew) addFlag('New', 'new');
    node.querySelector('.title a').textContent = d.title;
    node.querySelector('.now').textContent = money(d.price, d.currency);
    node.querySelector('.was').textContent = money(d.originalPrice, d.currency);
    node.querySelector('.was').title = d.priceLabel || 'Original price';
    node.querySelector('.save').textContent = `You save ${money(d.originalPrice - d.price, d.currency)}`;
    node.querySelector('.go').setAttribute('aria-label', `Get deal at ${d.store}`);
    node.querySelector('.asof').textContent = `Price as of ${asOf(d.fetchedAt)}`;
    node.querySelector('.share').addEventListener('click', () => share(d, url));
    return node;
  }

  let topIds = new Set();
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2400);
  }

  // Share a deal: the phone's share sheet (Instagram, Facebook, X, Messages...) or copy the caption.
  async function share(d, url) {
    const text = d.share?.facebook || `#ad ${d.title} at ${d.store}\n${url}`;
    if (navigator.share) {
      try { await navigator.share({ title: d.title, text }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Caption copied. Paste it into your post.'); }
    catch { toast('Couldn\u2019t copy. Open the Social post kit to copy captions.'); }
  }

  function placeholder(d) {
    const div = document.createElement('div');
    div.className = 'ph';
    div.textContent = (d.store || '%')[0];
    return div;
  }

  function render() {
    const picks = (data.picks || []).filter(matches);
    $('picks').replaceChildren(...picks.map(pickCard));
    $('picksWrap').hidden = picks.length === 0;
    const list = visibleDeals();
    $('grid').replaceChildren(...list.map(card));
    $('empty').hidden = list.length > 0 || picks.length > 0;
    $('count').textContent = `${list.length} deal${list.length === 1 ? '' : 's'}`;
    $('count').hidden = list.length === 0 && picks.length > 0;
  }

  async function load() {
    try {
      if (window.__DEALS__) data = window.__DEALS__;
      else {
        const res = await fetch('deals.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(res.status);
        data = await res.json();
      }
    } catch (e) {
      $('count').textContent = 'Couldn’t load deals. Check your connection and pull to refresh.';
      return;
    }
    data.deals = Array.isArray(data.deals) ? data.deals : [];
    data.picks = Array.isArray(data.picks) ? data.picks : [];
    topIds = new Set([...data.deals].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 10).map((d) => d.id));
    $('updated').textContent = data.generatedAt ? timeAgo(data.generatedAt) : 'recently';
    $('demoBanner').hidden = !data.demo;
    renderChips();
    render();
  }

  $('q').addEventListener('input', (e) => { state.q = e.target.value; render(); });
  $('sort').value = state.sort;
  $('sort').addEventListener('change', (e) => { state.sort = e.target.value; save(); render(); });

  // --- install as an app ---
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
  $('installBtn').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice;
    installEvt = null;
    $('installBtn').hidden = true;
  });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  load();
  setInterval(load, 10 * 60 * 1000); // refresh every 10 minutes while open
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
