// Documentos municipales por tienda: vencimientos, alertas y renovación (solo admin).
(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast } = App;
  const STATUS = [['vencido', 'Vencidos'], ['por_vencer', 'Por vencer'], ['sin_documento', 'Sin documento'], ['sin_fecha', 'Sin fecha'], ['vigente', 'Vigentes']];
  let me = null;
  let rows = [];
  let filter = 'todos';

  const setError = (m) => { $('#error').hidden = !m; $('#error').textContent = m || ''; };
  const fmt = (iso) => (iso ? App.fmtDate(iso) : '—');

  function render() {
    const shown = filter === 'todos' ? rows : rows.filter((r) => r.status.code === filter);
    $('#filters').innerHTML = [['todos', 'Todos']].concat(STATUS).map(([k, l]) => {
      const n = k === 'todos' ? rows.length : rows.filter((r) => r.status.code === k).length;
      return `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${l} · ${n}</button>`;
    }).join('');
    $('#doc-table').innerHTML = `
      <thead><tr><th>Tienda</th><th>Documento</th><th>Vencimiento</th><th>Estado</th><th></th></tr></thead>
      <tbody>${shown.map((r) => `
        <tr>
          <td><strong>${esc(r.storeName)}</strong></td>
          <td>${esc(r.typeName)}${r.fileName ? `<div class="small muted">${esc(r.fileName)} · v${r.version}</div>` : ''}</td>
          <td>${r.expires ? fmt(r.expiresOn) : 'No vence'}</td>
          <td><span class="doc-status ${r.status.code}">${esc(r.status.label)}</span></td>
          <td class="num" style="white-space:nowrap">
            ${r.fileName ? `<a class="btn ghost small" href="/api/stores/${encodeURIComponent(r.storeId)}/documentos/${encodeURIComponent(r.id)}/archivo" target="_blank" rel="noopener">Ver</a>` : ''}
            ${me.role === 'admin' ? `<button class="btn small" data-renew="${esc(r.id)}" data-store="${esc(r.storeId)}" data-name="${esc(`${r.storeName} · ${r.typeName}`)}">Renovar</button>` : ''}
          </td>
        </tr>`).join('') || '<tr><td colspan="5" class="empty">Sin documentos con este filtro.</td></tr>'}</tbody>`;
  }

  function renew(id, storeId, name) {
    modal(`Renovar · ${name}`, `
      <label class="field"><span>Número o referencia</span><input class="input" name="number" maxlength="80"></label>
      <label class="field"><span>Emitido por</span><input class="input" name="issuer" maxlength="120"></label>
      <div class="grid-2 tight">
        <label class="field"><span>Fecha de emisión</span><input class="input" type="date" name="issuedOn"></label>
        <label class="field"><span>Vence el</span><input class="input" type="date" name="expiresOn"></label>
      </div>
      <label class="field"><span>Archivo (PDF, JPG o PNG)</span><input class="input" type="file" name="file" accept="application/pdf,image/jpeg,image/png"></label>
      <p class="small muted">Se guarda como nueva versión; la anterior queda en el historial.</p>`, async (fd) => {
      const body = new FormData();
      for (const k of ['number', 'issuer', 'issuedOn', 'expiresOn']) body.append(k, fd.get(k) || '');
      const f = fd.get('file');
      if (f && f.size) body.append('file', f);
      await api('POST', `/api/stores/${encodeURIComponent(storeId)}/documentos/${encodeURIComponent(id)}/renovar`, body);
      toast('Documento renovado');
      await load();
    }, 'Guardar renovación');
  }

  // Formulario reutilizable de la app (App.modal)
  function modal(title, bodyHtml, onSubmit, label) { return App.modal(title, bodyHtml, onSubmit, label); }

  async function load() {
    try {
      const d = await api('GET', '/api/documentos/resumen');
      setError('');
      rows = d.rows;
      $('#subtitle').textContent = `${d.rows.length} documento(s) · hoy ${fmt(d.today)}`;
      $('#kpis').innerHTML = [
        ['Vencidos', d.counts.vencido, 'renovar ya'],
        ['Por vencer', d.counts.por_vencer, 'dentro del plazo de aviso'],
        ['Sin documento', d.counts.sin_documento, 'falta subir'],
        ['Vigentes', d.counts.vigente, 'al día'],
      ].map(([l, v, s]) => `<div class="card kpi ${l === 'Vencidos' && v ? 'alert' : ''}"><div class="label">${l}</div><div class="value">${v}</div><div class="detail">${s}</div></div>`).join('');
      render();
    } catch (err) {
      setError(err.message);
    }
  }

  async function init() {
    if (!App.token()) return (location.href = '/login');
    try { me = await Shell.mount('documentos'); } catch (err) { return setError(err.message); }
    if (!me) return;
    $('#filters').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; render(); } });
    $('#doc-table').addEventListener('click', (e) => {
      const b = e.target.closest('[data-renew]');
      if (b) renew(b.dataset.renew, b.dataset.store, b.dataset.name);
    });
    load();
  }

  init();
})();
