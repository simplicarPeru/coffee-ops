// Mi tienda: módulo del líder y de los baristas (pedidos, apertura, horarios y personal).
(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast, modal } = App;

  const ROLE_LABEL = { leader: 'Líder', barista: 'Barista' };
  const STATUS = {
    approved: ['Aprobada', 'ok'],
    awaiting: ['Por aprobar', 'pending'],
    rejected: ['Rechazada', 'bad'],
  };

  let me = null;
  let data = null;
  let catalog = [];

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  // ---------- Encabezado y secciones ----------
  function renderHead() {
    $('#store-name').textContent = data.store.name;
    $('#store-date').textContent = `${App.fmtDate(data.today)} · apertura hasta ${data.store.openBy}`;
    $('#who-name').textContent = me.name;
  }

  function showTab(name) {
    document.querySelectorAll('#mt-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    for (const t of ['pedidos', 'apertura', 'horarios', 'personal']) $(`#tab-${t}`).hidden = t !== name;
    const url = new URL(location.href);
    url.searchParams.set('tab', name);
    history.replaceState(null, '', url);
    if (name === 'pedidos') loadSupply();
    if (name === 'apertura') startChecklist();
    if (name === 'personal') renderStaff();
    document.querySelector('.store-app').classList.toggle('wide', name === 'horarios');
    if (name === 'horarios') loadSchedule();
  }

  // ---------- Pedidos al almacén ----------
  async function loadSupply() {
    try {
      const [cat, mine] = await Promise.all([
        api('GET', '/api/catalog'),
        api('GET', `/api/stores/${encodeURIComponent(data.store.id)}/supply-orders`),
      ]);
      catalog = cat.products.filter((p) => p.active);
      $('#supply-products').innerHTML = catalog.map((p) => `
        <div class="supply-line">
          <span>${esc(p.name)} <span class="small muted">${esc(p.unit || '')}</span></span>
          <input class="input" type="number" min="0" max="999" value="0" data-product="${esc(p.id)}" aria-label="Cantidad de ${esc(p.name)}">
        </div>`).join('') || '<p class="empty">No hay productos disponibles todavía.</p>';
      $('#supply-list').innerHTML = mine.orders.map((o) => `
        <div class="supply-row">
          <strong>${esc(o.customer)}</strong>
          <span class="small muted">${o.deliveryDate ? `entrega ${App.fmtDate(o.deliveryDate)}` : 'entrega por definir'}</span>
          <span class="pill">${esc(o.status)}</span>
        </div>`).join('') || '<p class="empty">Aún no hay pedidos.</p>';
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendSupply() {
    const items = [...document.querySelectorAll('[data-product]')]
      .map((el) => ({ productId: el.dataset.product, qty: Number(el.value) }))
      .filter((l) => l.qty > 0);
    if (!items.length) return toast('Agrega al menos un producto');
    const btn = $('#supply-send');
    btn.disabled = true;
    try {
      await api('POST', `/api/stores/${encodeURIComponent(data.store.id)}/supply-orders`, {
        items,
        deliveryDate: $('#supply-date').value || null,
        notes: $('#supply-notes').value,
      });
      toast('Pedido enviado al almacén');
      $('#supply-notes').value = '';
      document.querySelectorAll('[data-product]').forEach((el) => (el.value = 0));
      loadSupply();
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Apertura: checklist de la tienda, cargado una sola vez ----------
  let checklistStarted = false;
  function startChecklist() {
    if (checklistStarted || !window.StoreChecklist) return;
    checklistStarted = true;
    window.StoreChecklist.start();
  }

  // ---------- Personal ----------
  function renderStaff() {
    const canManage = data.canManage;
    $('#new-staff').hidden = !canManage;
    $('#staff-list').innerHTML = data.staff.map((p) => `
      <div class="supply-row">
        <div>
          <strong>${esc(p.name)}</strong>
          <div class="small muted">${esc(ROLE_LABEL[p.role] || p.role)} · ${esc(p.username)}</div>
        </div>
        ${canManage && p.role !== 'leader' ? `
          <div class="controls">
            <button class="btn ghost small" data-edit-staff="${esc(p.id)}">Editar</button>
            <button class="btn ghost small" data-remove-staff="${esc(p.id)}">Quitar</button>
          </div>` : ''}
      </div>`).join('') || '<p class="empty">Sin personal asignado.</p>';
  }

  function staffForm(p) {
    return `
      <label class="field"><span>Nombre</span><input class="input" name="name" required maxlength="60" value="${esc(p?.name || '')}"></label>
      ${p ? '' : `<label class="field"><span>Usuario</span><input class="input" name="username" required maxlength="30" autocapitalize="none" placeholder="ej. ana.lopez"></label>`}
      <label class="field"><span>${p ? 'Nuevo PIN (déjalo vacío para no cambiarlo)' : 'PIN de 4 a 6 números'}</span>
        <input class="input" name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="6" ${p ? '' : 'required'}></label>`;
  }

  function newStaff() {
    modal('Nuevo barista', staffForm(null), async (fd) => {
      await api('POST', '/api/mi-tienda/personal', {
        name: fd.get('name'),
        username: fd.get('username'),
        pin: fd.get('pin'),
      });
      toast('Barista agregado');
      await load();
      showTab('personal');
    }, 'Agregar');
  }

  function editStaff(p) {
    modal(`Editar ${p.name}`, staffForm(p), async (fd) => {
      const body = { name: fd.get('name') };
      if (fd.get('pin')) body.pin = fd.get('pin');
      await api('PATCH', `/api/mi-tienda/personal/${encodeURIComponent(p.id)}`, body);
      toast('Datos actualizados');
      await load();
      showTab('personal');
    }, 'Guardar');
  }

  async function removeStaff(p) {
    if (!confirm(`¿Quitar a ${p.name} de la tienda? Ya no podrá entrar.`)) return;
    try {
      await api('PATCH', `/api/mi-tienda/personal/${encodeURIComponent(p.id)}`, { remove: true });
      toast('Persona quitada de la tienda');
      await load();
      showTab('personal');
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- Horarios (calendario semanal, solo líder en computadora) ----------
  const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const STATUS_TEXT = { corto: 'Corto', ok: 'Ok', sobra: 'Sobra' };
  const PALETTE = ['#d6f26b', '#b9b2f6', '#ffd29d', '#a8e6cf', '#ffb3c7', '#9bd3ff', '#e0c3fc', '#fff0a6'];
  const HOUR_START = 6;   // el calendario muestra de 06:00 a 24:00
  const HOUR_END = 24;
  const HOUR_PX = 44;
  const SNAP = 15;
  let week = null;
  let sched = null;
  let drag = null;
  let view = 'semana';
  let focusDay = null;

  const isDesktop = () => window.matchMedia('(min-width: 900px)').matches;
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const yOf = (min) => (min - HOUR_START * 60) / 60 * HOUR_PX;
  const colorOf = (userId) => {
    const i = sched.staff.findIndex((p) => p.id === userId);
    return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
  };

  async function loadSchedule(weekParam) {
    try {
      sched = await api('GET', `/api/mi-tienda/horarios${weekParam ? `?week=${encodeURIComponent(weekParam)}` : ''}`);
      week = sched.weekStart;
      renderSchedule();
    } catch (err) {
      setError(err.message);
    }
  }

  function shiftWeek(dir) {
    const d = new Date(`${week}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7 * dir);
    loadSchedule(d.toISOString().slice(0, 10));
  }

  // Asigna carriles a los turnos que se cruzan, como en un calendario
  function laneLayout(entries) {
    const sorted = [...entries].sort((x, y) => toMin(x.start) - toMin(y.start));
    const laneEnds = [];
    const out = [];
    for (const e of sorted) {
      let lane = laneEnds.findIndex((end) => end <= toMin(e.start));
      if (lane < 0) { lane = laneEnds.length; laneEnds.push(0); }
      laneEnds[lane] = toMin(e.end);
      out.push({ e, lane });
    }
    return { items: out, lanes: Math.max(1, laneEnds.length) };
  }

  function renderSchedule() {
    const fmt = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    $('#week-label').textContent = `${fmt(sched.days[0])} – ${fmt(sched.days[6])}`;
    if (!focusDay || !sched.days.includes(focusDay)) focusDay = sched.days[0];
    const dayView = view === 'dia';
    $('#day-chips').hidden = !dayView;
    $('#day-chips').innerHTML = sched.days.map((d, i) => `<button data-focus="${d}" class="${d === focusDay ? 'active' : ''}">${DAY_NAMES[i]} ${fmt(d)}</button>`).join('');
    document.querySelectorAll('#view-switch button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    const days = dayView ? [focusDay] : sched.days;
    const cal = $('#cal');
    cal.style.gridTemplateColumns = dayView ? '52px minmax(0, 1fr)' : '';
    cal.style.minWidth = dayView ? '0' : '';
    const summaryOf = (d) => sched.summary.find((x) => x.day === d);
    const dayName = (d) => DAY_NAMES[sched.days.indexOf(d)];
    $('#min-staff').value = sched.minStaff;
    document.documentElement.style.setProperty('--hour-px', `${HOUR_PX}px`);
    document.documentElement.style.setProperty('--cal-h', `${(HOUR_END - HOUR_START) * HOUR_PX}px`);

    $('#legend').innerHTML = sched.staff.map((p) => `<span style="--c:${colorOf(p.id)}">${esc(p.name)}</span>`).join('');
    let head = '<div class="cal-corner"></div>';
    days.forEach((d) => {
      const s = summaryOf(d);
      head += `<div class="cal-head">${dayName(d)} ${fmt(d)}<span class="small"><span class="sched-status ${s.status}">pico ${s.people} · ${STATUS_TEXT[s.status]}</span></span></div>`;
    });
    let times = '<div class="cal-times">';
    for (let h = HOUR_START; h <= HOUR_END; h++) times += `<span style="top:${(h - HOUR_START) * HOUR_PX}px">${String(h).padStart(2, '0')}:00</span>`;
    times += '</div>';
    let cols = '';
    days.forEach((d) => {
      const dayEntries = sched.entries.filter((e) => e.day === d);
      const { items, lanes } = laneLayout(dayEntries);
      const evs = items.map(({ e, lane }) => {
        const top = yOf(toMin(e.start));
        const h = yOf(toMin(e.end)) - top;
        const w = 100 / lanes;
        const full = sched.staff.find((p) => p.id === e.userId)?.name || '';
        // Con muchos turnos a la vez, la columna es angosta: se muestran iniciales
        const label = lanes <= 2 || dayView ? full : full.split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase();
        const short = (t) => (t.endsWith(':00') ? t.slice(0, 2) : t);
        const showTime = lanes <= 2 || dayView || h >= 40;
        const timeText = lanes <= 2 || dayView ? `${e.start}–${e.end}` : `${short(e.start)}–${short(e.end)}`;
        return `<button class="cal-ev ${lanes > 2 ? 'narrow' : ''}" data-ev="${esc(e.id)}" title="${esc(full)} ${e.start}–${e.end}" style="top:${top}px;height:${h}px;left:calc(${lane * w}% + 2px);width:calc(${w}% - 4px);background:${colorOf(e.userId)}">
          <strong>${esc(label)}</strong>${showTime ? timeText : ''}</button>`;
      }).join('');
      cols += `<div class="cal-day" data-day="${d}">${evs}</div>`;
    });
    $('#cal').innerHTML = head + times + cols;
    $('#min-staff').disabled = !sched.canManage;
    $('#min-save').hidden = !sched.canManage;
  }

  // Convierte la posición vertical en hora, redondeada a 15 minutos
  function minuteAt(column, clientY) {
    const rect = column.getBoundingClientRect();
    const raw = (clientY - rect.top) / HOUR_PX * 60 + HOUR_START * 60;
    const snapped = Math.round(raw / SNAP) * SNAP;
    return Math.min(HOUR_END * 60, Math.max(HOUR_START * 60, snapped));
  }

  function startDrag(e) {
    if (!sched || !sched.canManage) return;
    const col = e.target.closest('.cal-day');
    if (!col || e.target.closest('.cal-ev') || e.button !== 0) return;
    const m = minuteAt(col, e.clientY);
    drag = { col, day: col.dataset.day, anchor: m, from: m, to: m, preview: document.createElement('div') };
    drag.preview.className = 'cal-preview';
    col.appendChild(drag.preview);
    updatePreview();
    e.preventDefault();
  }

  function updatePreview() {
    const lo = Math.min(drag.from, drag.to);
    const hi = Math.max(drag.from, drag.to, lo + SNAP);
    drag.preview.style.top = `${yOf(lo)}px`;
    drag.preview.style.height = `${yOf(hi) - yOf(lo)}px`;
  }

  function moveDrag(e) {
    if (!drag) return;
    drag.to = minuteAt(drag.col, e.clientY);
    updatePreview();
  }

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.preview.remove();
    let start = Math.min(d.from, d.to);
    let end = Math.max(d.from, d.to);
    if (end - start < SNAP) end = Math.min(HOUR_END * 60, start + 60); // un clic crea un turno de 1 hora
    if (start === end) return;
    createShift(d.day, toHHMM(start), toHHMM(end));
  }

  function staffOptions(selected) {
    return sched.staff.map((p) => `<option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  }

  function createShift(day, start, end) {
    const people = sched.staff.map((p) => `
      <label class="check-row"><input type="checkbox" name="userIds" value="${esc(p.id)}"> <span style="--c:${colorOf(p.id)}" class="dot"></span>${esc(p.name)}</label>`).join('');
    modal(`Nuevo turno · ${day}`, `
      <div class="grid-2 tight">
        <label class="field"><span>Entrada</span><input class="input" type="time" step="900" name="start" required value="${start}"></label>
        <label class="field"><span>Salida</span><input class="input" type="time" step="900" name="end" required value="${end}"></label>
      </div>
      <fieldset class="field" style="border:0;padding:0;margin:8px 0 0"><legend class="small muted">Personas con este turno</legend>
        <div class="check-list">${people}</div></fieldset>
      <p class="small muted">Máximo 8 horas por bloque y 8 horas seguidas. Si alguna persona no cumple, no se crea ningún turno.</p>`, async (fd) => {
      const userIds = fd.getAll('userIds');
      if (!userIds.length) throw new Error('Elige al menos una persona');
      await api('POST', '/api/mi-tienda/horarios', { day, userIds, start: fd.get('start'), end: fd.get('end') });
      toast(userIds.length > 1 ? `${userIds.length} turnos creados` : 'Turno creado');
      await loadSchedule(week);
    }, 'Crear turno');
  }

  function editShift(id) {
    const e = sched.entries.find((x) => x.id === id);
    if (!e) return;
    const person = sched.staff.find((p) => p.id === e.userId);
    modal(`${person?.name || ''} · ${e.day}`, `
      <div class="grid-2 tight">
        <label class="field"><span>Entrada</span><input class="input" type="time" step="900" name="start" required value="${e.start}"></label>
        <label class="field"><span>Salida</span><input class="input" type="time" step="900" name="end" required value="${e.end}"></label>
      </div>
      <label class="field"><span><input type="checkbox" name="borrar"> Quitar este turno</span></label>`, async (fd) => {
      if (fd.get('borrar')) {
        await api('DELETE', `/api/mi-tienda/horarios/${encodeURIComponent(id)}`);
        toast('Turno quitado');
      } else {
        await api('PUT', `/api/mi-tienda/horarios/${encodeURIComponent(id)}`, { start: fd.get('start'), end: fd.get('end') });
        toast('Turno actualizado');
      }
      await loadSchedule(week);
    }, 'Guardar');
  }

  // Mover un turno arrastrándolo: a otro día (columna) y a otra hora, en tramos de 15 minutos
  let evMove = null;
  let suppressEvClick = false;

  function startEvMove(e) {
    const el = e.target.closest('.cal-ev');
    if (!el || !sched || !sched.canManage || e.button !== 0) return;
    const entry = sched.entries.find((x) => x.id === el.dataset.ev);
    if (!entry) return;
    evMove = {
      id: entry.id, el, x0: e.clientX, y0: e.clientY, moved: false,
      day: entry.day, start: toMin(entry.start), end: toMin(entry.end),
      newDay: entry.day, newStart: toMin(entry.start), newEnd: toMin(entry.end),
    };
    window.addEventListener('mousemove', moveEvMove);
    window.addEventListener('mouseup', endEvMove);
  }

  function moveEvMove(e) {
    if (!evMove) return;
    if (!evMove.moved) {
      if (Math.abs(e.clientX - evMove.x0) + Math.abs(e.clientY - evMove.y0) < 6) return;
      evMove.moved = true;
      evMove.el.style.opacity = '0.7';
      evMove.el.style.zIndex = '5';
    }
    const dur = evMove.end - evMove.start;
    const deltaMin = Math.round(((e.clientY - evMove.y0) / HOUR_PX * 60) / SNAP) * SNAP;
    const newStart = Math.min(HOUR_END * 60 - dur, Math.max(HOUR_START * 60, evMove.start + deltaMin));
    const col = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.classList && n.classList.contains('cal-day'));
    if (col && col.dataset.day !== evMove.newDay) {
      evMove.newDay = col.dataset.day;
      col.appendChild(evMove.el);
      evMove.el.style.left = '3px';
      evMove.el.style.width = 'calc(100% - 6px)';
    }
    evMove.newStart = newStart;
    evMove.newEnd = newStart + dur;
    evMove.el.style.top = `${yOf(newStart)}px`;
  }

  async function endEvMove() {
    window.removeEventListener('mousemove', moveEvMove);
    window.removeEventListener('mouseup', endEvMove);
    const m = evMove;
    evMove = null;
    if (!m || !m.moved) return;
    suppressEvClick = true;
    const changed = m.newDay !== m.day || m.newStart !== m.start;
    if (!changed) return loadSchedule(week);
    try {
      await api('PUT', `/api/mi-tienda/horarios/${encodeURIComponent(m.id)}`, {
        day: m.newDay, start: toHHMM(m.newStart), end: toHHMM(m.newEnd),
      });
      toast('Turno movido');
    } catch (err) {
      toast(err.message);
    }
    await loadSchedule(week);
  }

  const addWeekDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

  // Plantilla: copiar los turnos de una semana anterior a la semana que se ve
  function openCopyWeek() {
    if (!sched) return;
    const weeks = [];
    for (let k = 1; k <= 8; k++) {
      const d = new Date(`${sched.weekStart}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 7 * k);
      weeks.push(d.toISOString().slice(0, 10));
    }
    const fmt = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    modal('Copiar turnos a esta semana', `
      <label class="field"><span>Copiar desde la semana del</span>
        <select class="select" name="from" required>${weeks.map((w, i) => `<option value="${w}" ${i === 0 ? 'selected' : ''}>${fmt(w)} – ${fmt(addWeekDays(w, 6))}</option>`).join('')}</select></label>
      <label class="field"><span><input type="checkbox" name="replace"> Reemplazar lo que ya hay en esta semana</span></label>
      <p class="small muted">Se copian con las mismas personas y horas. Lo que no cumpla las reglas (8 horas) se omite y te lo mostramos.</p>`, async (fd) => {
      const r = await api('POST', '/api/mi-tienda/horarios/copiar', {
        from: fd.get('from'),
        to: sched.weekStart,
        replace: !!fd.get('replace'),
      });
      await loadSchedule(week);
      if (r.skipped.length) {
        const lines = r.skipped.map((x) => `<li>${esc(x.person)} · ${x.day} ${x.start}–${x.end}: ${esc(x.reason)}</li>`).join('');
        modal(`${r.created} turno(s) copiados · ${r.skipped.length} omitido(s)`, `<ul class="carga-items">${lines}</ul>`, async () => {}, 'Entendido');
      } else {
        toast(`${r.created} turno(s) copiados`);
      }
    }, 'Copiar');
  }

  async function saveMinStaff() {
    const n = Number($('#min-staff').value);
    try {
      await api('PATCH', '/api/mi-tienda/minimo', { minStaff: n });
      toast('Mínimo actualizado');
      await loadSchedule(week);
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- Carga ----------
  async function load() {
    data = await api('GET', '/api/mi-tienda');
    setError('');
    renderHead();
  }

  async function init() {
    if (!App.token()) return (location.href = '/login');
    try {
      me = await api('GET', '/api/me');
      me = me.user;
    } catch (err) {
      return setError(err.message);
    }
    if (!Perms.require(me.role, document.querySelector('.store-app'))) return;

    try {
      await load();
    } catch (err) {
      $('#store-name').textContent = 'Mi tienda';
      return setError(err.message);
    }

    document.querySelector('#mt-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) showTab(b.dataset.tab);
    });
    $('#supply-send').addEventListener('click', sendSupply);
    $('#week-prev').addEventListener('click', () => shiftWeek(-1));
    $('#week-next').addEventListener('click', () => shiftWeek(1));
    $('#min-save').addEventListener('click', saveMinStaff);
    $('#copy-week').addEventListener('click', openCopyWeek);
    $('#cal').addEventListener('mousedown', startDrag);
    $('#cal').addEventListener('click', (e) => {
      if (suppressEvClick) { suppressEvClick = false; return; }
      const ev = e.target.closest('[data-ev]');
      if (ev && sched.canManage) editShift(ev.dataset.ev);
    });
    $('#cal').addEventListener('mousedown', startEvMove);
    $('#view-switch').addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]');
      if (!b) return;
      view = b.dataset.view;
      renderSchedule();
    });
    $('#day-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-focus]');
      if (!b) return;
      focusDay = b.dataset.focus;
      renderSchedule();
    });
    window.addEventListener('mousemove', moveDrag);
    window.addEventListener('mouseup', endDrag);
    $('#new-staff').addEventListener('click', newStaff);
    $('#staff-list').addEventListener('click', (e) => {
      const ed = e.target.closest('[data-edit-staff]');
      const rm = e.target.closest('[data-remove-staff]');
      if (ed) editStaff(data.staff.find((p) => p.id === ed.dataset.editStaff));
      if (rm) removeStaff(data.staff.find((p) => p.id === rm.dataset.removeStaff));
    });
    $('#logout').addEventListener('click', App.signOut);

    // Horarios y personal: solo el líder, en computadora. Los baristas usan pedidos y apertura desde el celular.
    const deskLeader = me.role === 'leader' && isDesktop();
    for (const t of ['horarios', 'personal']) {
      const btn = document.querySelector(`#mt-tabs [data-tab="${t}"]`);
      btn.hidden = !deskLeader;
    }
    document.getElementById('mt-tabs').style.gridTemplateColumns = deskLeader ? 'repeat(4, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))';
    const initial = new URL(location.href).searchParams.get('tab');
    const allowed = deskLeader ? ['pedidos', 'apertura', 'horarios', 'personal'] : ['pedidos', 'apertura'];
    showTab(allowed.includes(initial) ? initial : 'pedidos');
  }

  init();
})();
