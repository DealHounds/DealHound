(() => {
  const $ = (id) => document.getElementById(id);
  const MAX_AGE_MS = 24 * 3600 * 1000; // never show a price older than 24h
  const MIN_OPTIONS = [0, 25, 50, 70];
  const state = { q: '', sort: 'top', min: 0, store: 'All', cat: 'All' };
  let data = { deals: [], picks: [] };
  let topIds = new Set();

  try { Object.assign(state, JSON.parse(localStorage.getItem('dealFilters') || '{}'), { store: 'All', cat: 'All' }); } catch {}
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
  const dayOf = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const safeUrl = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : '#'; } catch { return '#'; } };

  // ---------- filters ----------
  function option(value, label, selected) {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    o.selected = selected;
    return o;
  }

  function renderFilters() {
    if (!MIN_OPTIONS.includes(state.min)) state.min = 0;
    $('minChips').replaceChildren(...MIN_OPTIONS.map((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = m === 0 ? 'All' : `${m}%+`;
      b.setAttribute('aria-pressed', String(state.min === m));
      b.setAttribute('aria-label', m === 0 ? 'Any discount' : `${m}% off or more`);
      b.addEventListener('click', () => { state.min = m; save(); renderFilters(); render(); });
      return b;
    }));

    const all = [...data.picks, ...data.deals];
    const stores = [...new Set(all.map((d) => d.store))].sort();
    if (state.store !== 'All' && !stores.includes(state.store)) state.store = 'All';
    $('storeSel').replaceChildren(option('All', 'All stores', state.store === 'All'), ...stores.map((s) => option(s, s, state.store === s)));

    const cats = [...new Set(all.map((d) => d.category).filter(Boolean))].sort();
    if (state.cat !== 'All' && !cats.includes(state.cat)) state.cat = 'All';
    $('catSel').replaceChildren(option('All', 'All categories', state.cat === 'All'), ...cats.map((c) => option(c, c, state.cat === c)));
  }

  function matches(d) {
    const q = state.q.trim().toLowerCase();
    return (state.store === 'All' || d.store === state.store) &&
      (state.cat === 'All' || d.category === state.cat) &&
      (!q || d.title.toLowerCase().includes(q) || (d.note || '').toLowerCase().includes(q) || (d.category || '').toLowerCase().includes(q));
  }

  function visibleDeals() {
    const now = Date.now();
    const list = data.deals.filter((d) =>
      (data.demo || now - Date.parse(d.fetchedAt) < MAX_AGE_MS) && d.discountPercent >= state.min && matches(d));
    const by = {
      top: (a, b) => (b.score || 0) - (a.score || 0),
      discount: (a, b) => b.discountPercent - a.discountPercent,
      savings: (a, b) => (b.originalPrice - b.price) - (a.originalPrice - a.price),
      newest: (a, b) => Date.parse(b.firstSeen || b.fetchedAt) - Date.parse(a.firstSeen || a.fetchedAt),
      price: (a, b) => a.price - b.price,
    }[state.sort] || (() => 0);
    return list.sort(by);
  }

  // ---------- cards ----------
  function placeholder(d) {
    const div = document.createElement('div');
    div.className = 'ph';
    div.textContent = d.store || '';
    return div;
  }

  function baseCard(d) {
    const node = $('cardTpl').content.firstElementChild.cloneNode(true);
    const url = safeUrl(d.url);
    node.querySelectorAll('a').forEach((a) => (a.href = url));
    const img = node.querySelector('img');
    if (d.image) {
      img.src = d.image;
      img.alt = d.title;
      img.onerror = () => img.replaceWith(placeholder(d));
    } else img.replaceWith(placeholder(d));
    node.querySelector('.store').textContent = d.store;
    node.querySelector('.title a').textContent = d.title;
    node.querySelector('.share').addEventListener('click', () => share(d, url));
    return node;
  }

  function dealCard(d) {
    const node = baseCard(d);
    node.querySelector('.badge').textContent = `−${d.discountPercent}%`;
    // one label at most, most important first
    node.querySelector('.flag').textContent =
      topIds.has(d.id) ? 'Top pick' : d.lowestSeen ? 'Lowest we’ve seen' : d.dealBadge || (d.isNew ? 'New' : '');
    node.querySelector('.now').textContent = money(d.price, d.currency);
    node.querySelector('.was').textContent = money(d.originalPrice, d.currency);
    node.querySelector('.was').title = d.priceLabel || 'Original price';
    node.querySelector('.save').textContent = `Save ${money(d.originalPrice - d.price, d.currency)}`;
    node.querySelector('.go').setAttribute('aria-label', `Get deal at ${d.store}`);
    node.querySelector('.asof').textContent = `Price as of ${asOf(d.fetchedAt)}`;
    return node;
  }

  function pickCard(p) {
    const node = baseCard(p);
    node.classList.add('is-pick');
    node.querySelector('.badge').textContent = 'PICK';
    node.querySelector('.flag').textContent = 'Hound’s pick';
    node.querySelector('.prices').remove();
    const note = node.querySelector('.save');
    note.className = 'note';
    note.textContent = p.note || '';
    node.querySelector('.go').textContent = 'See today’s price';
    node.querySelector('.go').setAttribute('aria-label', `See today's price at ${p.store}`);
    node.querySelector('.asof').textContent = `Picked ${dayOf(p.added)}`;
    return node;
  }

  function render() {
    const picks = data.picks.filter(matches);
    $('picks').replaceChildren(...picks.map(pickCard));
    $('picksWrap').hidden = picks.length === 0;

    const list = visibleDeals();
    $('grid').replaceChildren(...list.map(dealCard));
    $('empty').hidden = list.length > 0;
    $('count').textContent = list.length ? `${list.length} deal${list.length === 1 ? '' : 's'}` : '';
  }

  // ---------- share ----------
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2400);
  }

  async function share(d, url) {
    const text = d.share?.facebook || `#ad ${d.title} at ${d.store}\n${url}`;
    if (navigator.share) {
      try { await navigator.share({ title: d.title, text }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Caption copied. Paste it into your post.'); }
    catch { toast('Couldn’t copy. Open the Social post kit to copy captions.'); }
  }

  // ---------- load ----------
  async function load() {
    try {
      if (window.__DEALS__) data = window.__DEALS__;
      else {
        const res = await fetch('deals.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(res.status);
        data = await res.json();
      }
    } catch {
      $('count').textContent = 'Couldn’t load deals. Check your connection.';
      return;
    }
    data.deals = Array.isArray(data.deals) ? data.deals : [];
    data.picks = Array.isArray(data.picks) ? data.picks : [];
    topIds = new Set([...data.deals].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 10).map((d) => d.id));
    $('updated').textContent = data.generatedAt ? timeAgo(data.generatedAt) : 'recently';
    $('demoBanner').hidden = !data.demo;
    renderFilters();
    render();
  }

  $('q').addEventListener('input', (e) => { state.q = e.target.value; render(); });
  $('sort').value = state.sort;
  $('sort').addEventListener('change', (e) => { state.sort = e.target.value; save(); render(); });
  $('storeSel').addEventListener('change', (e) => { state.store = e.target.value; render(); });
  $('catSel').addEventListener('change', (e) => { state.cat = e.target.value; render(); });

  // ---------- install as an app ----------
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
  setInterval(load, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
