// Checklists: llenar, revisar registros, analizar en el dashboard y crear plantillas (admin y administrativo).
(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast } = App;
  const TYPE_LABEL = { si_no: 'Sí / No', numero: 'Número', texto: 'Texto', seleccion: 'Selección' };

  let me = null;
  let canBuild = false;
  let templates = [];
  let stores = [];
  let current = null;        // plantilla activa en Ejecutar (con schema)
  let answers = {};
  let editRunId = null;      // registro que se está corrigiendo o completando
  let draft = null;          // plantilla en edición

  const setError = (msg) => { $('#error').hidden = !msg; $('#error').textContent = msg || ''; };
  const fmtDay = (d) => App.fmtDate(d);

  // Misma regla que el servidor, para mostrar el puntaje mientras se llena
  function scoreLocal(schema, ans) {
    let obtained = 0, applicable = 0, observations = 0, criticals = 0;
    for (const sec of schema.sections) for (const it of sec.items) {
      const v = ans[it.id];
      if (it.type === 'texto') continue;
      if (v === undefined || v === null || v === '' || v === 'na') continue;
      let ok;
      if (it.type === 'si_no') ok = v === 'ok';
      else if (it.type === 'numero') { const n = Number(v); ok = Number.isFinite(n) && (it.min === undefined || n >= it.min) && (it.max === undefined || n <= it.max); }
      else { if (!it.okOptions || !it.okOptions.length) continue; ok = it.okOptions.includes(v); }
      if (it.weight > 0) { applicable += it.weight; if (ok) obtained += it.weight; }
      if (!ok) { observations++; if (it.critico) criticals++; }
    }
    return { percent: applicable ? Math.round((obtained / applicable) * 1000) / 10 : 0, observations, criticals, answered: Object.keys(ans).length };
  }

  const activeTemplates = () => templates.filter((t) => t.status === 'activa');
  const options = (list, selected, empty) => `${empty ? `<option value="">${esc(empty)}</option>` : ''}${list.map((x) => `<option value="${esc(x.id)}" ${x.id === selected ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}`;

  async function loadBase() {
    const [t, s] = await Promise.all([api('GET', '/api/checklists/templates'), api('GET', '/api/checklists/stores')]);
    templates = t.templates;
    stores = s.stores;
    $('#ex-template').innerHTML = options(activeTemplates(), current?.id, '— Plantilla —');
    $('#ex-store').innerHTML = options(stores, null, '— Tienda —');
    $('#rg-template').innerHTML = options(templates, '', 'Todas las plantillas');
    $('#rg-store').innerHTML = options(stores, '', 'Todas las tiendas');
    $('#db-template').innerHTML = options(templates, '', 'Elige plantilla');
    $('#db-store').innerHTML = options(stores, '', 'Todas las tiendas');
    $('#ex-day').value = App.todayISO();
  }

  // ---------- Ejecutar ----------
  async function selectTemplate(id) {
    if (!id) { current = null; return renderExecute(); }
    const r = await api('GET', `/api/checklists/templates/${encodeURIComponent(id)}`);
    current = r.template;
    answers = {};
    renderExecute();
  }

  function renderExecute() {
    const f = $('#ex-form');
    if (!current) {
      f.innerHTML = '<p class="empty">Elige una plantilla y una tienda.</p>';
      $('#ex-score').innerHTML = '';
      return;
    }
    f.innerHTML = current.schema.sections.map((sec) => `
      <div class="ck-sec">
        <h3>${esc(sec.name)}</h3>
        ${sec.items.map((it) => itemRow(it)).join('')}
      </div>`).join('');
    renderScore();
  }

  function itemRow(it) {
    const v = answers[it.id];
    const tag = it.weight ? `<span class="ck-tag ${it.critico ? 'c' : ''}">${it.weight} pts${it.critico ? ' · crítico' : ''}</span>` : '';
    let input = '';
    if (it.type === 'si_no') {
      input = `<div class="ck-opts" role="radiogroup">${[['ok', 'Cumple'], ['no', 'No cumple', 'no'], ['na', 'No aplica']].map(([x, l, c]) => `
        <label class="${c || ''}"><input type="radio" name="a-${esc(it.id)}" value="${x}" data-item="${esc(it.id)}" ${v === x ? 'checked' : ''}>${l}</label>`).join('')}</div>`;
    } else if (it.type === 'numero') {
      input = `<div class="ck-input"><input class="input" type="number" step="any" data-item="${esc(it.id)}" value="${v ?? ''}" aria-label="${esc(it.text)}">
        <span class="small muted">${esc(it.unit || '')}${it.min !== undefined || it.max !== undefined ? ` · rango ${it.min ?? '…'} a ${it.max ?? '…'}` : ''}</span></div>`;
    } else if (it.type === 'seleccion') {
      input = `<div class="ck-input"><select class="select" data-item="${esc(it.id)}"><option value="">— elegir —</option>${it.options.map((o) => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
    } else {
      input = `<div class="ck-input" style="width:100%"><textarea class="input" rows="2" style="width:100%;max-width:none" data-item="${esc(it.id)}" maxlength="1000">${esc(v ?? '')}</textarea></div>`;
    }
    return `<div class="ck-item"><div class="ck-text">${esc(it.text)} ${tag}</div>${input}</div>`;
  }

  function renderScore() {
    if (!current) return;
    const s = scoreLocal(current.schema, answers);
    const total = current.schema.sections.reduce((n, sec) => n + sec.items.filter((i) => i.type !== 'texto').length, 0);
    $('#ex-score').innerHTML = `
      <div><div class="small muted">Puntaje</div><div class="pct">${s.percent}%</div></div>
      <div><div class="small muted">Observaciones</div><strong>${s.observations}</strong></div>
      <div><div class="small muted">Críticas</div><strong style="color:${s.criticals ? 'var(--bad)' : 'inherit'}">${s.criticals}</strong></div>
      <div class="small muted" style="margin-left:auto">${s.answered} de ${total} respondidos</div>`;
  }

  function collectAnswers() {
    const out = {};
    for (const el of document.querySelectorAll('#ex-form [data-item]')) {
      const id = el.dataset.item;
      if (el.type === 'radio') { if (el.checked) out[id] = el.value; continue; }
      const it = findItem(id);
      if (el.tagName === 'TEXTAREA') { if (el.value.trim()) out[id] = el.value; continue; }
      if (it?.type === 'numero') { if (el.value !== '') out[id] = Number(el.value); continue; }
      if (el.value) out[id] = el.value;
    }
    return out;
  }

  const findItem = (id) => current?.schema.sections.flatMap((s) => s.items).find((i) => i.id === id);

  async function saveRun(status) {
    const storeId = $('#ex-store').value;
    const day = $('#ex-day').value;
    if (!current) return toast('Elige una plantilla');
    if (!storeId) return toast('Elige una tienda');
    if (!day) return toast('Elige la fecha');
    const body = { templateId: current.id, storeId, day, status, answers: collectAnswers(), notes: $('#ex-notes').value };
    const btns = [$('#ex-save'), $('#ex-draft')];
    btns.forEach((b) => (b.disabled = true));
    try {
      if (editRunId) await api('PUT', `/api/checklists/runs/${encodeURIComponent(editRunId)}`, { status, answers: body.answers, notes: body.notes, day });
      else await api('POST', '/api/checklists/runs', body);
      toast(status === 'borrador' ? 'Borrador guardado' : 'Checklist guardado');
      editRunId = null;
      answers = {};
      $('#ex-notes').value = '';
      renderExecute();
      loadBase().catch(() => {});
    } catch (err) {
      toast(err.message);
    } finally {
      btns.forEach((b) => (b.disabled = false));
    }
  }

  // ---------- Registros ----------
  async function loadRuns() {
    const q = new URLSearchParams();
    if ($('#rg-template').value) q.set('template', $('#rg-template').value);
    if ($('#rg-store').value) q.set('store', $('#rg-store').value);
    if ($('#rg-from').value) q.set('from', $('#rg-from').value);
    if ($('#rg-to').value) q.set('to', $('#rg-to').value);
    try {
      const d = await api('GET', `/api/checklists/runs?${q}`);
      setError('');
      $('#rg-table').innerHTML = `
        <thead><tr><th>Fecha</th><th>Plantilla</th><th>Tienda</th><th>Llenó</th><th class="num">Puntaje</th><th class="num">Obs.</th><th class="num">Críticas</th><th>Estado</th></tr></thead>
        <tbody>${d.runs.map((r) => `
          <tr data-run="${esc(r.id)}" style="cursor:pointer">
            <td>${fmtDay(r.day)}</td><td>${esc(r.templateName)}</td><td><strong>${esc(r.storeName)}</strong></td><td>${esc(r.filledByName)}</td>
            <td class="num"><span class="pill ${r.criticals ? 'late' : r.percent >= 90 ? 'complete' : 'pending'}">${r.percent}%</span></td>
            <td class="num">${r.observations}</td><td class="num">${r.criticals}</td>
            <td>${r.status === 'borrador' ? '<span class="pill pending">Borrador</span>' : 'Completo'}</td>
          </tr>`).join('') || '<tr><td colspan="8" class="empty">Sin registros con estos filtros.</td></tr>'}</tbody>`;
      $('#subtitle').textContent = `${d.runs.length} registro(s)`;
    } catch (err) {
      setError(err.message);
    }
  }

  async function openRun(id) {
    const d = await api('GET', `/api/checklists/runs/${encodeURIComponent(id)}`);
    const { run, schema, result } = d;
    const canEdit = true;
    const rows = schema.sections.map((sec) => `
      <h3 class="small muted" style="margin:12px 0 4px">${esc(sec.name)}</h3>
      ${sec.items.map((it) => {
        const v = run.answers[it.id];
        const shown = v === undefined || v === '' ? '—' : it.type === 'si_no' ? ({ ok: 'Cumple', no: 'No cumple', na: 'No aplica' })[v] : esc(String(v));
        const res = result.itemResults[it.id];
        return `<div class="ck-row" style="grid-template-columns:1fr auto"><span>${esc(it.text)}</span><strong style="color:${res === 'no' ? 'var(--bad)' : 'inherit'}">${shown}</strong></div>`;
      }).join('')}`).join('');
    const box = $('#run-modal');
    box.innerHTML = `
      <div class="modal card" style="max-width:640px;max-height:86vh;overflow:auto">
        <div class="modal-head"><h2>${esc(run.templateName)} · ${esc(run.storeName)}</h2><button class="btn ghost small" data-close>Cerrar</button></div>
        <div class="modal-body">
          <p class="small muted">${fmtDay(run.day)} · llenó ${esc(run.filledByName)} · puntaje <strong>${run.percent}%</strong> · ${run.observations} observación(es), ${run.criticals} crítica(s)${run.status === 'borrador' ? ' · <span class="pill pending">Borrador</span>' : ''}</p>
          ${run.notes ? `<p class="small"><em>${esc(run.notes)}</em></p>` : ''}
          ${rows}
        </div>
        <div class="modal-foot">
          ${canEdit && (canBuild || (run.status === 'borrador' && run.filledBy === me.id)) ? `<button class="btn ghost" data-edit-run="${esc(run.id)}">Corregir / completar</button>` : ''}
          <button class="btn" data-close>Listo</button>
        </div>
      </div>`;
    box.hidden = false;
    box.classList.add('open');
  }

  function startEdit(id) {
    const box = $('#run-modal');
    box.hidden = true;
    box.classList.remove('open');
    api('GET', `/api/checklists/runs/${encodeURIComponent(id)}`).then(async (d) => {
      editRunId = id;
      current = (await api('GET', `/api/checklists/templates/${encodeURIComponent(d.run.templateId)}`)).template;
      current.schema = d.schema;
      answers = d.run.answers;
      $('#ex-template').value = d.run.templateId;
      $('#ex-store').value = d.run.storeId;
      $('#ex-day').value = d.run.day;
      $('#ex-notes').value = d.run.notes || '';
      showTab('ejecutar');
      renderExecute();
      toast('Editando el registro. Guárdalo para actualizarlo.');
    }).catch((err) => toast(err.message));
  }

  // ---------- Dashboard ----------
  async function loadDashboard() {
    const tpl = $('#db-template').value;
    if (!tpl) {
      $('#db-kpis').innerHTML = '<p class="empty">Elige una plantilla para ver su análisis.</p>';
      ['#db-stores', '#db-weeks', '#db-items', '#db-sections'].forEach((s) => ($(s).innerHTML = ''));
      return;
    }
    const q = new URLSearchParams({ template: tpl });
    if ($('#db-store').value) q.set('store', $('#db-store').value);
    if ($('#db-from').value) q.set('from', $('#db-from').value);
    if ($('#db-to').value) q.set('to', $('#db-to').value);
    try {
      const d = await api('GET', `/api/checklists/dashboard?${q}`);
      setError('');
      const k = d.kpis;
      $('#db-kpis').innerHTML = [
        ['Registros', k.registros, 'completos'],
        ['Puntaje promedio', k.puntajePromedio === null ? '—' : `${k.puntajePromedio}%`, ''],
        ['Críticas', k.criticos, 'incumplimientos de peso 500 o marcados crítico'],
        ['Observaciones', k.observaciones, 'ítems que no cumplen'],
        ['Tiendas', k.tiendas, 'con al menos un registro'],
      ].map(([l, v, sub]) => `<div class="card kpi"><div class="label">${l}</div><div class="value">${v}</div><div class="detail">${sub}</div></div>`).join('');
      const bar = (pct) => `<div class="ck-bar ${pct !== null && pct < 70 ? 'low' : ''}"><span style="width:${Math.max(0, Math.min(100, pct ?? 0))}%"></span></div>`;
      $('#db-stores').innerHTML = d.byStore.map((s) => `
        <div class="ck-row"><span><strong>${esc(s.name)}</strong></span>${bar(s.puntaje)}<span class="num">${s.puntaje ?? '—'}%</span></div>`).join('') || '<p class="empty">Sin datos.</p>';
      $('#db-weeks').innerHTML = d.byWeek.map((w) => `
        <div class="ck-row"><span>Sem. ${fmtDay(w.semana)}</span>${bar(w.puntaje)}<span class="num">${w.puntaje ?? '—'}%</span></div>`).join('') || '<p class="empty">Sin datos.</p>';
      $('#db-items').innerHTML = d.topItems.map((i) => `
        <div class="ck-row" style="grid-template-columns:1fr 120px 60px"><span>${esc(i.text)}${i.critico ? ' <span class="ck-tag c">crítico</span>' : ''}<div class="small muted">${esc(i.seccion)} · ${i.fallos} de ${i.evaluados}</div></span>
          <div class="ck-bar low"><span style="width:${i.tasaFallo}%"></span></div><span class="num">${i.tasaFallo}%</span></div>`).join('') || '<p class="empty">Ningún ítem falló en este periodo.</p>';
      $('#db-sections').innerHTML = d.bySection.map((s) => `
        <div class="ck-row"><span>${esc(s.seccion)}</span>${bar(s.tasaCumple)}<span class="num">${s.tasaCumple ?? '—'}%</span></div>`).join('') || '<p class="empty">Sin datos.</p>';
      $('#subtitle').textContent = `${k.registros} registro(s) analizados`;
    } catch (err) {
      setError(err.message);
    }
  }

  // ---------- Plantillas (admin y administrativo) ----------
  function renderTemplates() {
    $('#pl-list').innerHTML = `
      <div class="toolbar"><h2>Plantillas</h2><button class="btn" id="pl-new">Nueva plantilla</button></div>
      <div class="card"><div class="table-wrap"><table class="data">
        <thead><tr><th>Nombre</th><th>Versión</th><th class="num">Registros</th><th>Estado</th><th></th></tr></thead>
        <tbody>${templates.map((t) => `
          <tr>
            <td><strong>${esc(t.name)}</strong><div class="small muted">${esc(t.description)}</div></td>
            <td>v${t.version}</td><td class="num">${t.runs}</td>
            <td>${t.status === 'activa' ? '<span class="pill complete">Activa</span>' : '<span class="pill pending">Archivada</span>'}</td>
            <td class="num" style="white-space:nowrap">
              <button class="btn ghost small" data-pl-edit="${esc(t.id)}">Editar</button>
              <button class="btn ghost small" data-pl-dup="${esc(t.id)}">Duplicar</button>
              <button class="btn ghost small" data-pl-status="${esc(t.id)}" data-to="${t.status === 'activa' ? 'archivada' : 'activa'}">${t.status === 'activa' ? 'Archivar' : 'Activar'}</button>
            </td>
          </tr>`).join('') || '<tr><td colspan="5" class="empty">Aún no hay plantillas.</td></tr>'}</tbody>
      </table></div></div>`;
    $('#pl-editor').hidden = true;
    $('#pl-list').hidden = false;
  }

  function newDraft(t) {
    if (!t) return { id: null, name: '', description: '', sections: [{ name: 'Sección 1', items: [{ type: 'si_no', text: '', weight: 100, critico: false }] }] };
    return {
      id: t.id, name: t.name, description: t.description,
      sections: t.schema.sections.map((s) => ({
        name: s.name,
        items: s.items.map((i) => ({
          type: i.type, text: i.text, weight: i.weight, critico: !!i.critico,
          min: i.min ?? '', max: i.max ?? '', unit: i.unit || '',
          options: (i.options || []).join(', '), okOptions: (i.okOptions || []).join(', '),
        })),
      })),
    };
  }

  function renderEditor() {
    const box = $('#pl-editor');
    box.hidden = false;
    $('#pl-list').hidden = true;
    box.innerHTML = `
      <div class="card ck-edit" style="padding:18px">
        <div class="toolbar" style="margin-bottom:6px"><h2>${draft.id ? 'Editar plantilla' : 'Nueva plantilla'}</h2>
          <div class="controls"><button class="btn ghost" id="pl-cancel">Cancelar</button><button class="btn" id="pl-save">${draft.id ? 'Guardar nueva versión' : 'Crear plantilla'}</button></div></div>
        ${draft.id ? '<p class="small muted" style="margin:0 0 10px">Guardar crea una versión nueva. Los registros ya hechos conservan la versión con la que se llenaron.</p>' : ''}
        <div class="grid-2 tight">
          <label class="field"><span>Nombre</span><input class="input" id="pl-name" maxlength="120" value="${esc(draft.name)}"></label>
          <label class="field"><span>Descripción</span><input class="input" id="pl-desc" maxlength="400" value="${esc(draft.description)}"></label>
        </div>
        ${draft.sections.map((s, si) => `
          <div class="ck-sec-head">
            <input class="input" data-sec-name="${si}" value="${esc(s.name)}" maxlength="80" aria-label="Nombre de la sección">
            <button class="btn ghost small" data-sec-up="${si}" ${si === 0 ? 'disabled' : ''}>▲</button>
            <button class="btn ghost small" data-sec-down="${si}" ${si === draft.sections.length - 1 ? 'disabled' : ''}>▼</button>
            <button class="btn ghost small" data-sec-del="${si}" ${draft.sections.length === 1 ? 'disabled' : ''}>Quitar</button>
          </div>
          ${s.items.map((it, ii) => `
            <div class="ck-it">
              <input class="input" data-it-text="${si}:${ii}" value="${esc(it.text)}" maxlength="400" placeholder="Texto del ítem">
              <select class="select" data-it-type="${si}:${ii}">${Object.entries(TYPE_LABEL).map(([v, l]) => `<option value="${v}" ${it.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
              <input class="input" type="number" min="0" max="1000" data-it-weight="${si}:${ii}" value="${it.weight}" ${it.type === 'texto' ? 'disabled' : ''} aria-label="Puntaje">
              <div class="controls" style="flex-wrap:nowrap">
                <label class="small"><input type="checkbox" data-it-crit="${si}:${ii}" ${it.critico ? 'checked' : ''}> Crítico</label>
                <button class="btn ghost small" data-it-up="${si}:${ii}" ${ii === 0 ? 'disabled' : ''}>▲</button>
                <button class="btn ghost small" data-it-down="${si}:${ii}" ${ii === s.items.length - 1 ? 'disabled' : ''}>▼</button>
                <button class="btn ghost small" data-it-del="${si}:${ii}">✕</button>
              </div>
              ${it.type === 'numero' ? `<div class="sub">
                <label class="field"><span>Mínimo</span><input class="input" type="number" step="any" data-it-min="${si}:${ii}" value="${it.min}"></label>
                <label class="field"><span>Máximo</span><input class="input" type="number" step="any" data-it-max="${si}:${ii}" value="${it.max}"></label>
                <label class="field"><span>Unidad</span><input class="input" data-it-unit="${si}:${ii}" value="${esc(it.unit)}" maxlength="20"></label></div>` : ''}
              ${it.type === 'seleccion' ? `<div class="sub">
                <label class="field"><span>Opciones (separadas por coma)</span><input class="input" data-it-opts="${si}:${ii}" value="${esc(it.options)}"></label>
                <label class="field"><span>Cuentan como cumple</span><input class="input" data-it-okopts="${si}:${ii}" value="${esc(it.okOptions)}" placeholder="una o más de las opciones"></label></div>` : ''}
            </div>`).join('')}
          <div style="margin:8px 0 4px"><button class="btn ghost small" data-it-add="${si}">+ Ítem</button></div>`).join('')}
        <div style="margin-top:14px"><button class="btn ghost" id="pl-addsec">+ Sección</button></div>
      </div>`;
  }

  function draftToSchema() {
    return {
      sections: draft.sections.map((s) => ({
        name: s.name,
        items: s.items.map((it) => {
          const o = { type: it.type, text: it.text, weight: it.type === 'texto' ? 0 : Number(it.weight || 0), critico: !!it.critico };
          if (it.type === 'numero') {
            if (it.min !== '') o.min = Number(it.min);
            if (it.max !== '') o.max = Number(it.max);
            o.unit = it.unit || '';
          }
          if (it.type === 'seleccion') {
            o.options = String(it.options).split(',').map((x) => x.trim()).filter(Boolean);
            o.okOptions = String(it.okOptions).split(',').map((x) => x.trim()).filter(Boolean);
          }
          return o;
        }),
      })),
    };
  }

  async function savePlantilla() {
    draft.name = $('#pl-name').value.trim();
    draft.description = $('#pl-desc').value.trim();
    const schema = draftToSchema();
    try {
      if (draft.id) await api('PUT', `/api/checklists/templates/${encodeURIComponent(draft.id)}`, { name: draft.name, description: draft.description, schema });
      else await api('POST', '/api/checklists/templates', { name: draft.name, description: draft.description, schema });
      toast(draft.id ? 'Nueva versión guardada' : 'Plantilla creada');
      await loadBase();
      renderTemplates();
    } catch (err) {
      toast(err.message);
    }
  }

  function bindTemplates() {
    $('#tab-plantillas').addEventListener('click', async (e) => {
      const t = (sel) => e.target.closest(sel);
      if (t('#pl-new')) { draft = newDraft(null); return renderEditor(); }
      if (t('#pl-cancel')) return renderTemplates();
      if (t('#pl-save')) return savePlantilla();
      if (t('#pl-addsec')) { draft.name = $('#pl-name')?.value ?? draft.name; draft.sections.push({ name: `Sección ${draft.sections.length + 1}`, items: [{ type: 'si_no', text: '', weight: 100, critico: false }] }); return renderEditor(); }
      const ed = t('[data-pl-edit]');
      if (ed) { const full = await api('GET', `/api/checklists/templates/${encodeURIComponent(ed.dataset.plEdit)}`); draft = newDraft(full.template); return renderEditor(); }
      const dup = t('[data-pl-dup]');
      if (dup) { await api('POST', `/api/checklists/templates/${encodeURIComponent(dup.dataset.plDup)}/duplicar`, {}); toast('Plantilla duplicada'); await loadBase(); return renderTemplates(); }
      const st = t('[data-pl-status]');
      if (st) { await api('PATCH', `/api/checklists/templates/${encodeURIComponent(st.dataset.plStatus)}`, { status: st.dataset.to }); await loadBase(); return renderTemplates(); }
      const sec = (attr) => { const v = t(`[${attr}]`); return v ? Number(v.getAttribute(attr)) : null; };
      const pair = (attr) => { const v = t(`[${attr}]`); if (!v) return null; const [a, b] = v.getAttribute(attr).split(':').map(Number); return [a, b]; };
      const si = sec('data-sec-up'); if (si !== null) { [draft.sections[si - 1], draft.sections[si]] = [draft.sections[si], draft.sections[si - 1]]; return renderEditor(); }
      const sd = sec('data-sec-down'); if (sd !== null) { [draft.sections[sd], draft.sections[sd + 1]] = [draft.sections[sd + 1], draft.sections[sd]]; return renderEditor(); }
      const sx = sec('data-sec-del'); if (sx !== null) { draft.sections.splice(sx, 1); return renderEditor(); }
      const ia = sec('data-it-add'); if (ia !== null) { draft.sections[ia].items.push({ type: 'si_no', text: '', weight: 100, critico: false }); return renderEditor(); }
      const pu = pair('data-it-up'); if (pu) { const [a, b] = pu; const its = draft.sections[a].items; [its[b - 1], its[b]] = [its[b], its[b - 1]]; return renderEditor(); }
      const pd = pair('data-it-down'); if (pd) { const [a, b] = pd; const its = draft.sections[a].items; [its[b], its[b + 1]] = [its[b + 1], its[b]]; return renderEditor(); }
      const pdel = pair('data-it-del'); if (pdel) { const [a, b] = pdel; draft.sections[a].items.splice(b, 1); return renderEditor(); }
    });
    $('#tab-plantillas').addEventListener('input', (e) => {
      const el = e.target;
      if (el.id === 'pl-name') { draft.name = el.value; return; }
      if (el.id === 'pl-desc') { draft.description = el.value; return; }
      const set = (attr, key) => { if (!el.hasAttribute(attr)) return false; const [a, b] = el.getAttribute(attr).split(':').map(Number); const it = draft.sections[a].items[b]; it[key] = el.type === 'checkbox' ? el.checked : el.value; return true; };
      if (el.hasAttribute('data-sec-name')) draft.sections[Number(el.dataset.secName)].name = el.value;
      else if (set('data-it-text', 'text') || set('data-it-weight', 'weight') || set('data-it-min', 'min') || set('data-it-max', 'max') || set('data-it-unit', 'unit') || set('data-it-opts', 'options') || set('data-it-okopts', 'okOptions')) { /* guardado en el borrador */ }
    });
    $('#tab-plantillas').addEventListener('change', (e) => {
      const el = e.target;
      if (el.hasAttribute('data-it-type')) { const [a, b] = el.dataset.itType.split(':').map(Number); draft.sections[a].items[b].type = el.value; return renderEditor(); }
      if (el.hasAttribute('data-it-crit')) { const [a, b] = el.dataset.itCrit.split(':').map(Number); draft.sections[a].items[b].critico = el.checked; }
    });
  }

  // ---------- Pestañas ----------
  function showTab(name) {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    for (const t of ['ejecutar', 'registros', 'dashboard', 'plantillas']) $(`#tab-${t}`).hidden = t !== name;
    const url = new URL(location.href);
    url.searchParams.set('tab', name);
    history.replaceState(null, '', url);
    if (name === 'ejecutar') $('#subtitle').textContent = current ? `${current.name} · v${current.version}` : 'Llena un checklist en una tienda';
    if (name === 'registros') loadRuns();
    if (name === 'dashboard') loadDashboard();
    if (name === 'plantillas') { renderTemplates(); }
  }

  async function init() {
    if (!App.token()) return (location.href = '/login');
    try {
      me = await Shell.mount('checklists');
    } catch (err) {
      return setError(err.message);
    }
    if (!me) return;
    canBuild = ['admin', 'administrativo'].includes(me.role);
    $('#tabs [data-tab="plantillas"]').hidden = !canBuild;

    try {
      await loadBase();
    } catch (err) {
      return setError(err.message);
    }

    $('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) showTab(b.dataset.tab);
    });
    $('#ex-template').addEventListener('change', (e) => selectTemplate(e.target.value).catch((err) => toast(err.message)));
    $('#ex-form').addEventListener('input', (e) => { const el = e.target; if (el.dataset.item) { answers[el.dataset.item] = el.tagName === 'TEXTAREA' || el.type === 'number' || el.tagName === 'SELECT' ? el.value : el.value; renderScore(); } });
    $('#ex-form').addEventListener('change', (e) => {
      const el = e.target;
      if (el.type === 'radio' && el.dataset.item) { answers[el.dataset.item] = el.value; renderScore(); }
    });
    $('#ex-save').addEventListener('click', () => saveRun('completa'));
    $('#ex-draft').addEventListener('click', () => saveRun('borrador'));
    ['#rg-template', '#rg-store', '#rg-from', '#rg-to'].forEach((s) => $(s).addEventListener('change', loadRuns));
    $('#rg-table').addEventListener('click', (e) => { const r = e.target.closest('[data-run]'); if (r) openRun(r.dataset.run).catch((err) => toast(err.message)); });
    ['#db-template', '#db-store', '#db-from', '#db-to'].forEach((s) => $(s).addEventListener('change', loadDashboard));
    $('#run-modal').addEventListener('click', (e) => {
      if (e.target.id === 'run-modal' || e.target.closest('[data-close]')) { $('#run-modal').hidden = true; $('#run-modal').classList.remove('open'); return; }
      const ed = e.target.closest('[data-edit-run]');
      if (ed) startEdit(ed.dataset.editRun);
    });
    bindTemplates();

    const initial = new URL(location.href).searchParams.get('tab');
    const tplParam = new URL(location.href).searchParams.get('template');
    if (tplParam && templates.some((t) => t.id === tplParam)) { $('#ex-template').value = tplParam; await selectTemplate(tplParam); }
    const allowed = canBuild ? ['ejecutar', 'registros', 'dashboard', 'plantillas'] : ['ejecutar', 'registros', 'dashboard'];
    showTab(allowed.includes(initial) ? initial : 'ejecutar');
  }

  init();
})();
