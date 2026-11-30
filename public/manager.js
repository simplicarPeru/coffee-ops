// Operaciones: lista de tiendas (operativas o cerradas) y reportes de apertura.
(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast } = App;

  let me = null;
  let view = 'tiendas';

  const selectedDate = () => $('#date').value || App.todayISO();

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  // ---------- Tiendas: operativas o cerradas ----------
  // Operativa = apertura de hoy aprobada. Cerrada = cualquier otro caso.
  async function loadStores() {
    try {
      const d = await api('GET', `/api/overview?date=${encodeURIComponent(selectedDate())}`);
      setError('');
      const operativas = d.stores.filter((s) => s.status === 'approved').length;
      const cerradas = d.stores.length - operativas;
      $('#subtitle').textContent = `${App.fmtDate(d.date)}${d.date === d.today ? ` · actualizado ${d.now}` : ' · registro histórico'}`;
      $('#kpis').innerHTML = `
        <div class="card kpi good"><div class="label">Operativas</div><div class="value">${operativas}</div><div class="detail">de ${d.stores.length} tiendas</div></div>
        <div class="card kpi ${cerradas ? 'alert' : ''}"><div class="label">Cerradas</div><div class="value">${cerradas}</div><div class="detail">sin apertura aprobada</div></div>`;

      $('#store-list').innerHTML = d.stores.map((s) => {
        const open = s.status === 'approved';
        return `
          <a class="store-row" href="/tiendas/${encodeURIComponent(s.id)}?date=${encodeURIComponent(d.date)}">
            <span class="status-dot ${open ? 'on' : 'off'}" aria-hidden="true"></span>
            <div class="store-main">
              <div class="store-name">${esc(s.name)}</div>
              <div class="small muted">${s.leader ? `Líder: ${esc(s.leader)}` : 'Sin líder asignado'}</div>
            </div>
            <div class="store-time small muted">${open && s.openedAt ? `Abrió ${esc(s.openedAt)}` : ''}</div>
            <span class="pill ${open ? 'complete' : 'pending'}">${open ? 'Operativa' : 'Cerrada'}</span>
          </a>`;
      }).join('') || '<p class="empty" style="padding:20px">No hay tiendas configuradas.</p>';
    } catch (err) {
      setError(err.message);
    }
  }

  // ---------- Reportes ----------
  async function loadReport() {
    const month = $('#month').value || App.todayISO().slice(0, 7);
    try {
      const data = await api('GET', `/api/reports/openings?month=${encodeURIComponent(month)}`);
      setError('');
      $('#per-store').innerHTML = `
        <thead><tr><th>Tienda</th><th class="num">Días</th><th class="num">Abiertas</th><th class="num">A tiempo</th><th class="num">% a tiempo</th><th class="num">Aprobadas</th><th class="num">% aprobadas</th></tr></thead>
        <tbody>${data.perStore.map((s) => `
          <tr>
            <td>${esc(s.store)}</td>
            <td class="num">${s.days}</td>
            <td class="num">${s.opened}</td>
            <td class="num">${s.onTime}</td>
            <td class="num">${s.pctOnTime ?? '—'}${s.pctOnTime != null ? '%' : ''}</td>
            <td class="num">${s.approved}</td>
            <td class="num">${s.pctApproved ?? '—'}${s.pctApproved != null ? '%' : ''}</td>
          </tr>`).join('')}</tbody>`;

      $('#rows-report').innerHTML = `
        <thead><tr><th>Fecha</th><th>Tienda</th><th>Hora de apertura</th><th>Abrió</th><th>A tiempo</th><th>Estado</th><th>Aprobada por</th><th>Hora de aprobación</th><th>Primera llegada</th></tr></thead>
        <tbody>${data.rows.map((r) => `
          <tr>
            <td>${esc(r.date)}</td>
            <td>${esc(r.store)}</td>
            <td>${esc(r.openBy)}</td>
            <td>${esc(r.openedAt || '—')}</td>
            <td>${r.onTime === null ? '—' : r.onTime ? '<span class="pill complete">Sí</span>' : '<span class="pill late">No</span>'}</td>
            <td>${esc(r.status)}</td>
            <td>${r.approvedBy ? `${esc(r.approvedBy)} <span class="muted small">(${esc(r.approvedRole)})</span>` : '—'}</td>
            <td>${esc(r.approvedAt || '—')}</td>
            <td>${r.firstArrival ? `${esc(r.firstArrival)} · ${esc(r.firstArrivalBy)} <span class="muted small">${esc(r.firstArrivalMethod)}</span>` : '—'}</td>
          </tr>`).join('') || '<tr><td colspan="9" class="empty">Sin datos para este mes.</td></tr>'}</tbody>`;
    } catch (err) {
      setError(err.message);
    }
  }

  async function exportCsv() {
    const month = $('#month').value || App.todayISO().slice(0, 7);
    try {
      await App.downloadCsv(`/api/reports/openings?month=${encodeURIComponent(month)}&format=csv`, `aperturas-${month}.csv`);
    } catch (err) {
      toast(err.message);
    }
  }

  function show(name) {
    view = name;
    $('#view-tiendas').hidden = name !== 'tiendas';
    $('#view-reportes').hidden = name !== 'reportes';
    if (name === 'reportes') loadReport();
    else loadStores();
  }

  async function init() {
    const wanted = new URL(location.href).searchParams.get('view') === 'reportes' ? 'reportes' : 'tiendas';
    me = await Shell.mount(wanted === 'reportes' ? 'reportes' : 'tiendas');
    if (!me) return;
    if (!['admin', 'administrativo'].includes(me.role)) return (location.href = Shell.HOME[me.role] || '/login');

    const urlDate = new URL(location.href).searchParams.get('date');
    $('#date').value = /^\d{4}-\d{2}-\d{2}$/.test(urlDate || '') ? urlDate : App.todayISO();
    $('#month').value = App.todayISO().slice(0, 7);

    $('#date').addEventListener('change', () => {
      history.replaceState(null, '', `/operaciones?date=${encodeURIComponent($('#date').value)}`);
      loadStores();
    });
    $('#today').addEventListener('click', () => {
      $('#date').value = App.todayISO();
      $('#date').dispatchEvent(new Event('change'));
    });
    $('#month').addEventListener('change', loadReport);
    $('#export').addEventListener('click', exportCsv);

    show(wanted);

    setInterval(() => {
      if (document.visibilityState === 'visible' && view === 'tiendas' && $('#date').value === App.todayISO()) loadStores();
    }, 60000);
  }

  init();
})();
