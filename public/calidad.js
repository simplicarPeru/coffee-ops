// Auditoría de calidad por tienda: checklist con puntaje según criticidad, e historial.
(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast } = App;

  let me = null;
  let checklist = [];
  let stores = [];
  let answers = {};

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  // Mismo cálculo que el servidor: peso de lo que cumple / peso de lo que aplica
  function score() {
    let obtained = 0;
    let applicable = 0;
    let observations = 0;
    let critical = 0;
    for (const c of checklist) {
      const a = answers[c.n];
      if (!a || a === 'na') continue;
      applicable += c.weight;
      if (a === 'ok') obtained += c.weight;
      else { observations++; if (c.weight >= 500) critical++; }
    }
    const percent = applicable ? Math.round((obtained / applicable) * 1000) / 10 : 0;
    return { percent, observations, critical, answered: Object.keys(answers).length, total: checklist.length };
  }

  function renderScore() {
    const s = score();
    const tone = s.critical ? 'bad' : s.percent >= 90 ? 'ok' : s.percent >= 70 ? 'pending' : 'bad';
    $('#aud-score').innerHTML = `
      <div><div class="small muted">Puntaje</div><div class="pct">${s.percent}%</div></div>
      <div><div class="small muted">Observaciones</div><strong>${s.observations}</strong></div>
      <div><div class="small muted">Críticas (500)</div><strong style="color:${s.critical ? 'var(--bad)' : 'inherit'}">${s.critical}</strong></div>
      <div class="small muted" style="margin-left:auto">${s.answered} de ${s.total} criterios respondidos</div>
      <span class="pill ${tone}" hidden></span>`;
  }

  function renderForm() {
    const bySection = new Map();
    for (const c of checklist) {
      if (!bySection.has(c.section)) bySection.set(c.section, []);
      bySection.get(c.section).push(c);
    }
    $('#aud-form').innerHTML = [...bySection].map(([section, items]) => `
      <div class="aud-section">
        <h3>${esc(section)}</h3>
        ${items.map((c) => `
          <div class="aud-item ${c.weight >= 500 ? 'critical' : ''}">
            <div class="aud-text"><strong>${c.n}.</strong> ${esc(c.text)}
              <span class="w ${c.weight >= 500 ? 'c' : ''}">${c.weight} pts</span></div>
            <div class="aud-opts" role="radiogroup" aria-label="Criterio ${c.n}">
              ${[['ok', 'Cumple'], ['no', 'No cumple', 'no'], ['na', 'No aplica']].map(([v, l, cls]) => `
                <label class="${cls || ''}"><input type="radio" name="c${c.n}" value="${v}" ${answers[c.n] === v ? 'checked' : ''}>${l}</label>`).join('')}
            </div>
          </div>`).join('')}
      </div>`).join('');
    renderScore();
  }

  async function saveAudit() {
    const storeId = $('#aud-store').value;
    const day = $('#aud-day').value;
    const missing = checklist.find((c) => !answers[c.n]);
    if (!storeId) return toast('Elige una tienda');
    if (missing) return toast(`Falta responder el criterio ${missing.n}`);
    const btn = $('#aud-save');
    btn.disabled = true;
    try {
      const r = await api('POST', '/api/calidad/audits', { storeId, day, results: answers, notes: $('#aud-notes').value });
      toast(`Auditoría guardada · ${r.percent}%`);
      answers = {};
      $('#aud-notes').value = '';
      renderForm();
      loadHistory();
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  async function loadHistory() {
    try {
      const store = $('#hist-store').value;
      const d = await api('GET', `/api/calidad/audits${store ? `?store=${encodeURIComponent(store)}` : ''}`);
      setError('');
      $('#hist-table').innerHTML = `
        <thead><tr><th>Fecha</th><th>Tienda</th><th>Auditor</th><th class="num">Puntaje</th><th class="num">Observaciones</th><th class="num">Críticas</th></tr></thead>
        <tbody>${d.audits.map((a) => `
          <tr>
            <td>${App.fmtDate(a.day)}</td>
            <td><strong>${esc(a.storeName)}</strong></td>
            <td>${esc(a.auditorName)}</td>
            <td class="num"><span class="pill ${a.critical ? 'late' : a.percent >= 90 ? 'complete' : 'pending'}">${a.percent}%</span></td>
            <td class="num">${a.observations}</td>
            <td class="num" style="color:${a.critical ? 'var(--bad)' : 'inherit'}">${a.critical}</td>
          </tr>`).join('') || '<tr><td colspan="6" class="empty">Sin auditorías todavía.</td></tr>'}</tbody>`;
      $('#subtitle').textContent = `${d.audits.length} auditoría(s) registradas`;
    } catch (err) {
      setError(err.message);
    }
  }

  async function init() {
    if (!App.token()) return (location.href = '/login');
    try {
      me = await Shell.mount('calidad');
    } catch (err) {
      return setError(err.message);
    }
    if (!me) return;

    try {
      const [cl, st] = await Promise.all([api('GET', '/api/calidad/checklist'), api('GET', '/api/calidad/stores')]);
      checklist = cl.items;
      stores = st.stores;
    } catch (err) {
      return setError(err.message);
    }

    const opts = stores.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    $('#aud-store').innerHTML = `<option value="">— Tienda —</option>${opts}`;
    $('#hist-store').innerHTML = `<option value="">Todas las tiendas</option>${opts}`;
    $('#aud-day').value = App.todayISO();

    $('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
      $('#tab-nueva').hidden = b.dataset.tab !== 'nueva';
      $('#tab-historial').hidden = b.dataset.tab !== 'historial';
      if (b.dataset.tab === 'historial') loadHistory();
    });
    $('#hist-store').addEventListener('change', loadHistory);
    $('#aud-form').addEventListener('change', (e) => {
      const input = e.target.closest('input[type=radio]');
      if (!input) return;
      answers[Number(input.name.slice(1))] = input.value;
      renderScore();
    });
    $('#aud-save').addEventListener('click', saveAudit);
    renderForm();
    loadHistory();
  }

  init();
})();
