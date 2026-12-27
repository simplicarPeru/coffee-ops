// Landing: textos ES/EN, ruleta de productos, catálogo, historia y prensa. Datos en landing-data.js.
(() => {
  const T = {
    es: {
      brand: 'Neira Café Lab', navProduct: 'Producto', navHistory: 'Historia', navMarket: 'Marketplace', navServices: 'Servicios', navContact: 'Contacto',
      appBtn: 'Entrar a Neira OS', heroTitle: 'Café de especialidad, tostado en Lima.', heroText: 'Granos y bolsas de café de nuestras cafeterías, para llevar a casa.',
      heroCta: 'Comprar', heroCta2: 'Nuestra historia',
      productTitle: 'Nuestro producto', productLead: 'Solo granos y bolsas. Cada origen se tuesta por lotes y se identifica con su fecha.',
      historyTitle: 'Historia', historyBandTitle: 'Neira Café Lab y Harry Neira',
      marketTitle: 'Marketplace', marketLead: 'La tienda en línea se conecta a Shopify. Mientras tanto, escríbenos para pedir.',
      servicesTitle: 'Servicios', contactTitle: 'Contacto', contactLead: 'Escríbenos por Instagram.', pressTitle: 'En la prensa',
      soon: 'Próximamente', buy: 'Comprar pronto', empty: 'Próximamente: el catálogo completo.', pressEmpty: 'Pronto publicaremos los artículos sobre Neira.',
      histEmpty: 'Próximamente: la historia de Harry Neira y de la cafetería.', footer: 'Tienda en línea en preparación',
      prev: 'Anterior', next: 'Siguiente', sample: 'Ejemplo',
      svc: [['Cafeterías y oficinas', 'Café de especialidad para tu espacio.'], ['Eventos', 'Café y capacitación para tu equipo.'], ['Capacitación', 'Preparación y catación para baristas.']],
    },
    en: {
      brand: 'Neira Café Lab', navProduct: 'Product', navHistory: 'History', navMarket: 'Marketplace', navServices: 'Services', navContact: 'Contact',
      appBtn: 'Enter Neira OS', heroTitle: 'Specialty coffee, roasted in Lima.', heroText: 'Beans and coffee bags from our cafés, to take home.',
      heroCta: 'Shop', heroCta2: 'Our story',
      productTitle: 'Our product', productLead: 'Whole beans and bags only. Each origin is roasted in batches and labeled with its date.',
      historyTitle: 'History', historyBandTitle: 'Neira Café Lab and Harry Neira',
      marketTitle: 'Marketplace', marketLead: 'The online store connects to Shopify. Until then, write to us to order.',
      servicesTitle: 'Services', contactTitle: 'Contact', contactLead: 'Write to us on Instagram.', pressTitle: 'In the press',
      soon: 'Coming soon', buy: 'Buy soon', empty: 'Coming soon: the full catalog.', pressEmpty: 'We will soon publish the articles about Neira.',
      histEmpty: 'Coming soon: the story of Harry Neira and the café.', footer: 'Online store in preparation',
      prev: 'Previous', next: 'Next', sample: 'Sample',
      svc: [['Cafés and offices', 'Specialty coffee for your space.'], ['Events', 'Coffee and training for your team.'], ['Training', 'Preparation and cupping for baristas.']],
    },
  };
  const D = window.NEIRA || { products: [], history: { photos: [], timeline: [], bio: {} }, press: [] };
  let lang = 'es';
  try { lang = localStorage.getItem('neira-lang') || 'es'; } catch (e) {}
  if (!T[lang]) lang = 'es';
  const L = (o) => (o && (o[lang] ?? o.es)) || '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  let idx = 0;
  let timer = null;

  function renderRoulette() {
    const items = D.products;
    const slides = document.getElementById('slides');
    const dots = document.getElementById('dots');
    if (!items.length) {
      slides.innerHTML = `<div class="slide on"><div class="art" style="background:var(--lime)">☕</div><h3>${esc(T[lang].empty)}</h3></div>`;
      dots.innerHTML = '';
      return;
    }
    slides.innerHTML = items.map((p, i) => `
      <article class="slide ${i === idx ? 'on' : ''}" aria-hidden="${i === idx ? 'false' : 'true'}">
        <div class="art" style="background:${esc(p.color || '#d6f26b')}">${p.image ? `<img src="${esc(p.image)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:16px">` : '☕'}</div>
        <h3>${esc(L(p.name))}</h3>
        <div class="meta">${esc(L(p.format))} · ${esc(L(p.origin))}</div>
        <span class="soon">${p.status === 'ejemplo' ? esc(T[lang].sample) : esc(T[lang].soon)}</span>
      </article>`).join('');
    dots.innerHTML = items.map((_, i) => `<button type="button" data-dot="${i}" class="${i === idx ? 'on' : ''}" aria-label="${i + 1}"></button>`).join('');
  }

  function go(n) {
    const count = D.products.length;
    if (!count) return;
    idx = (n + count) % count;
    document.querySelectorAll('.slide').forEach((s, i) => { s.classList.toggle('on', i === idx); s.setAttribute('aria-hidden', i === idx ? 'false' : 'true'); });
    document.querySelectorAll('#dots button').forEach((d, i) => d.classList.toggle('on', i === idx));
  }

  function startTimer() {
    clearInterval(timer);
    if (D.products.length > 1) timer = setInterval(() => go(idx + 1), 4500);
  }

  function renderCatalog() {
    const el = document.getElementById('catalog');
    el.innerHTML = D.products.length
      ? D.products.map((p) => `
        <article class="card"><div class="art" style="background:${esc(p.color || '#d6f26b')}">${p.image ? `<img src="${esc(p.image)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:16px">` : '☕'}</div>
          <h3>${esc(L(p.name))}</h3><p>${esc(L(p.format))}</p><p>${esc(L(p.origin))} · ${esc(L(p.notes))}</p>
          <span class="tag">${p.status === 'ejemplo' ? esc(T[lang].sample) : esc(T[lang].soon)}</span></article>`).join('')
      : `<div class="empty">${esc(T[lang].empty)}</div>`;
  }

  function renderHistory() {
    const h = D.history || {};
    document.getElementById('bio').textContent = L(h.bio) || T[lang].histEmpty;
    document.getElementById('photos').innerHTML = (h.photos || []).map((p) => `<img src="${esc(p.src)}" alt="${esc(L(p.alt))}" loading="lazy">`).join('');
    document.getElementById('timeline').innerHTML = (h.timeline || []).map((t) => `<div><b>${esc(t.year)}</b><span>${esc(L(t.text))}</span></div>`).join('');
  }

  function renderMarket() {
    document.getElementById('market').innerHTML = `
      <article class="card"><div class="art" style="background:var(--lav)">🛒</div><h3>${esc(T[lang].buy)}</h3><p>Shopify</p><span class="tag">${esc(T[lang].soon)}</span></article>`;
  }

  function renderServices() {
    document.getElementById('services').innerHTML = T[lang].svc.map(([t, d]) => `
      <div class="card svc"><strong>${esc(t)}</strong><span>${esc(d)}</span></div>`).join('');
  }

  function renderPress() {
    const el = document.getElementById('press');
    el.innerHTML = (D.press && D.press.length)
      ? D.press.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener"><strong>${esc(a.title)}</strong><span>${esc(a.outlet)} · ${esc(a.date)}</span></a>`).join('')
      : `<div class="empty">${esc(T[lang].pressEmpty)}</div>`;
  }

  function apply(next) {
    lang = T[next] ? next : 'es';
    const dict = T[lang];
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => { const v = dict[el.dataset.i18n]; if (typeof v === 'string') el.textContent = v; });
    document.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
    document.querySelector('[data-i18n="heroTitle"]').textContent = dict.heroTitle;
    renderRoulette();
    renderCatalog();
    renderHistory();
    renderMarket();
    renderServices();
    renderPress();
    startTimer();
  }

  document.querySelector('.lang').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b) return;
    try { localStorage.setItem('neira-lang', b.dataset.lang); } catch (err) {}
    apply(b.dataset.lang);
  });
  document.getElementById('prev').addEventListener('click', () => { go(idx - 1); startTimer(); });
  document.getElementById('next').addEventListener('click', () => { go(idx + 1); startTimer(); });
  document.getElementById('dots').addEventListener('click', (e) => {
    const d = e.target.closest('[data-dot]');
    if (d) { go(Number(d.dataset.dot)); startTimer(); }
  });

  apply(lang);
})();
