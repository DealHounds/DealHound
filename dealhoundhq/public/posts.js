(() => {
  const $ = (id) => document.getElementById(id);
  const PLATFORMS = [['x', 'X'], ['facebook', 'Facebook'], ['instagram', 'Instagram']];
  const money = (n, cur = 'USD') => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(n);
  const safeUrl = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : '#'; } catch { return '#'; } };
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2200);
  }

  // X counts every link as 23 characters
  const xLength = (s) => s.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).length;

  function postCard(p) {
    let current = 'x';
    const url = safeUrl(p.url);
    const thumb = p.image
      ? el('img', { className: 'thumb', src: p.image, alt: '' })
      : el('div', { className: 'thumb', textContent: (p.store || '?')[0] });
    const text = el('textarea', { spellcheck: true });
    text.setAttribute('aria-label', 'Caption');
    const counter = el('div');
    const tabs = el('div', { className: 'tabs' });
    const xLink = el('a', { className: 'btn ghost', target: '_blank', rel: 'noopener', textContent: 'Post on X' });
    const fbLink = el('a', { className: 'btn ghost', target: '_blank', rel: 'noopener', textContent: 'Share on Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` });

    function show(key) {
      current = key;
      text.value = p.captions?.[key] || '';
      for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.key === key));
      updateCount();
    }
    function updateCount() {
      const v = text.value;
      if (current === 'x') {
        const n = xLength(v);
        counter.className = n > 280 ? 'count-bad' : 'count-ok';
        counter.textContent = `${n} / 280 characters`;
      } else {
        counter.className = 'count-ok';
        counter.textContent = current === 'instagram' ? 'Links in Instagram captions aren’t clickable; put your site link in your bio.' : '';
      }
      xLink.href = `https://x.com/intent/post?text=${encodeURIComponent(current === 'x' ? v : p.captions?.x || '')}`;
    }
    text.addEventListener('input', updateCount);
    for (const [key, label] of PLATFORMS) {
      const b = el('button', { type: 'button', className: 'tab', textContent: label });
      b.dataset.key = key;
      b.addEventListener('click', () => show(key));
      tabs.append(b);
    }
    const copy = el('button', { type: 'button', className: 'btn primary', textContent: 'Copy caption' });
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text.value); toast('Caption copied'); }
      catch { text.select(); toast('Press Ctrl+C / ⌘C to copy'); }
    });
    const open = el('a', { className: 'btn ghost', href: url, target: '_blank', rel: 'sponsored nofollow noopener', textContent: 'Open deal' });

    const sub = p.kind === 'pick'
      ? el('div', { className: 'sub' }, el('b', { textContent: 'Hound’s pick' }), ` · ${p.store}`)
      : el('div', { className: 'sub' },
        `${p.store} · ${money(p.price, p.currency)} (was ${money(p.originalPrice, p.currency)}) · `,
        el('b', { textContent: `${p.discountPercent}% off` }));
    const body = el('div', {}, el('h2', { textContent: p.title }), sub, tabs, text, counter,
      el('div', { className: 'actions' }, copy, xLink, fbLink, open));
    show('x');
    return el('article', { className: 'post' }, thumb, body);
  }

  async function load() {
    let data;
    try {
      data = window.__POSTS__ || await (await fetch('social-posts.json', { cache: 'no-cache' })).json();
    } catch {
      $('list').textContent = 'No posts yet. Run a scan first.';
      return;
    }
    $('demoBanner').hidden = !data.demo;
    const m = Math.round((Date.now() - Date.parse(data.generatedAt)) / 60000);
    $('updated').textContent = m < 60 ? `${Math.max(m, 0)} min ago` : `${Math.round(m / 60)} hr ago`;
    $('list').replaceChildren(...(data.posts || []).map(postCard));
  }
  load();
})();
