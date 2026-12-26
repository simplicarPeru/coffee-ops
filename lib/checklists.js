// Checklists configurables: plantillas versionadas, registros llenados y análisis.
import crypto from 'node:crypto';
import { query } from './db.js';

export const TYPES = ['si_no', 'numero', 'texto', 'seleccion'];
const uid = () => crypto.randomUUID();

// Valida y normaliza el esquema de una plantilla. Devuelve { schema } o { error }.
export function normalizeSchema(input) {
  if (!input || !Array.isArray(input.sections) || !input.sections.length) return { error: 'La plantilla necesita al menos una sección' };
  if (input.sections.length > 40) return { error: 'Máximo 40 secciones' };
  const sections = [];
  for (const s of input.sections) {
    const name = String(s?.name ?? '').trim().slice(0, 80);
    if (name.length < 2) return { error: 'Cada sección necesita un nombre' };
    if (!Array.isArray(s.items) || !s.items.length) return { error: `La sección "${name}" no tiene ítems` };
    if (s.items.length > 200) return { error: 'Máximo 200 ítems por sección' };
    const items = [];
    for (const it of s.items) {
      const text = String(it?.text ?? '').trim().slice(0, 400);
      if (text.length < 3) return { error: `Un ítem de "${name}" no tiene texto` };
      if (!TYPES.includes(it.type)) return { error: `Tipo de ítem no válido: ${it.type}` };
      const weight = Number(it.weight ?? 0);
      if (!Number.isInteger(weight) || weight < 0 || weight > 1000) return { error: 'El puntaje de un ítem debe ser un entero entre 0 y 1000' };
      const out = { id: String(it.id || uid()), type: it.type, text, weight: it.type === 'si_no' || it.type === 'numero' || it.type === 'seleccion' ? weight : 0, critico: !!it.critico };
      if (it.type === 'numero') {
        if (it.min !== undefined && it.min !== null && it.min !== '') out.min = Number(it.min);
        if (it.max !== undefined && it.max !== null && it.max !== '') out.max = Number(it.max);
        out.unit = String(it.unit ?? '').slice(0, 20);
        if (out.min !== undefined && out.max !== undefined && out.min > out.max) return { error: `Rango inválido en "${text}"` };
      }
      if (it.type === 'seleccion') {
        const options = (Array.isArray(it.options) ? it.options : []).map((o) => String(o).trim()).filter(Boolean);
        if (options.length < 2) return { error: `"${text}" necesita al menos dos opciones` };
        out.options = [...new Set(options)].slice(0, 20);
        // Opciones que cuentan como cumplimiento; las demás como incumplimiento
        out.okOptions = (Array.isArray(it.okOptions) ? it.okOptions : []).filter((o) => out.options.includes(o));
      }
      items.push(out);
    }
    sections.push({ id: String(s.id || uid()), name, items });
  }
  return { schema: { sections } };
}

// Calcula el resultado de un registro según el esquema de su versión.
// Sí/no y números con puntaje: cumple = peso completo. Selección con opciones de cumplimiento: igual.
export function scoreRun(schema, answers) {
  let obtained = 0;
  let applicable = 0;
  let observations = 0;
  let criticals = 0;
  const itemResults = {};
  for (const sec of schema.sections) {
    for (const it of sec.items) {
      const v = answers?.[it.id];
      if (it.type === 'texto') { itemResults[it.id] = 'info'; continue; }
      if (it.type === 'si_no') {
        if (v === 'na' || v === undefined || v === null || v === '') { itemResults[it.id] = 'na'; continue; }
        const ok = v === 'ok';
        itemResults[it.id] = ok ? 'ok' : 'no';
        if (it.weight > 0) {
          applicable += it.weight;
          if (ok) obtained += it.weight;
        }
        if (!ok) { observations++; if (it.critico) criticals++; }
        continue;
      }
      if (it.type === 'numero') {
        if (v === undefined || v === null || v === '') { itemResults[it.id] = 'na'; continue; }
        const n = Number(v);
        const ok = Number.isFinite(n) && (it.min === undefined || n >= it.min) && (it.max === undefined || n <= it.max);
        itemResults[it.id] = ok ? 'ok' : 'no';
        if (it.weight > 0) { applicable += it.weight; if (ok) obtained += it.weight; }
        if (!ok) { observations++; if (it.critico) criticals++; }
        continue;
      }
      if (it.type === 'seleccion') {
        if (v === undefined || v === null || v === '') { itemResults[it.id] = 'na'; continue; }
        if (!it.okOptions?.length) { itemResults[it.id] = 'info'; continue; }
        const ok = it.okOptions.includes(v);
        itemResults[it.id] = ok ? 'ok' : 'no';
        if (it.weight > 0) { applicable += it.weight; if (ok) obtained += it.weight; }
        if (!ok) { observations++; if (it.critico) criticals++; }
      }
    }
  }
  const percent = applicable ? Math.round((obtained / applicable) * 1000) / 10 : 0;
  return { percent, obtained, applicable, observations, criticals, itemResults };
}

// Revisa las respuestas contra el esquema. Un registro completo exige responder todo lo que no es texto.
export function validateAnswers(schema, answers, { complete }) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return 'Faltan las respuestas';
  for (const sec of schema.sections) {
    for (const it of sec.items) {
      const v = answers[it.id];
      const empty = v === undefined || v === null || v === '';
      if (empty) {
        if (complete && it.type !== 'texto') return `Falta responder: ${it.text}`;
        continue;
      }
      if (it.type === 'si_no' && !['ok', 'no', 'na'].includes(v)) return `Respuesta no válida en: ${it.text}`;
      if (it.type === 'numero' && !Number.isFinite(Number(v))) return `Escribe un número en: ${it.text}`;
      if (it.type === 'seleccion' && !it.options.includes(v)) return `Opción no válida en: ${it.text}`;
      if (it.type === 'texto' && String(v).length > 1000) return `Texto demasiado largo en: ${it.text}`;
    }
  }
  return null;
}

// ---------- Base de datos ----------
export async function insertTemplate({ id, name, description, schema, createdBy }) {
  await query('insert into checklist_templates (id, name, description, status, current_version, created_by_name) values ($1, $2, $3, $4, 1, $5)', [id, name, description, 'activa', createdBy]);
  await query('insert into checklist_versions (template_id, version, schema, created_by_name) values ($1, 1, $2::jsonb, $3)', [id, JSON.stringify(schema), createdBy]);
}

export async function newVersion({ templateId, schema, createdBy, name, description }) {
  const [t] = await query(
    `update checklist_templates set current_version = current_version + 1, updated_at = now(),
       name = coalesce($2, name), description = coalesce($3, description)
     where id = $1 returning current_version`,
    [templateId, name ?? null, description ?? null],
  );
  await query('insert into checklist_versions (template_id, version, schema, created_by_name) values ($1, $2, $3::jsonb, $4)', [templateId, t.current_version, JSON.stringify(schema), createdBy]);
  return t.current_version;
}

export async function listTemplates() {
  const rows = await query(
    `select t.*, v.schema,
       (select count(*)::int from checklist_runs r where r.template_id = t.id) as runs
     from checklist_templates t
     join checklist_versions v on v.template_id = t.id and v.version = t.current_version
     order by t.status, t.name`,
  );
  return rows.map(mapTemplate);
}

export async function getTemplate(id) {
  const [r] = await query(
    `select t.*, v.schema from checklist_templates t
     join checklist_versions v on v.template_id = t.id and v.version = t.current_version
     where t.id = $1`,
    [id],
  );
  if (!r) return null;
  const versions = await query('select version, created_by_name, created_at from checklist_versions where template_id = $1 order by version desc', [id]);
  return { ...mapTemplate({ ...r, runs: undefined }), versions: versions.map((v) => ({ version: v.version, by: v.created_by_name, at: v.created_at })) };
}

export async function getVersion(templateId, version) {
  const [r] = await query('select schema from checklist_versions where template_id = $1 and version = $2', [templateId, version]);
  return r?.schema || null;
}

export async function setTemplateStatus(id, status) {
  await query('update checklist_templates set status = $2, updated_at = now() where id = $1', [id, status]);
}

const mapTemplate = (r) => ({
  id: r.id,
  name: r.name,
  description: r.description || '',
  status: r.status,
  version: r.current_version,
  schema: r.schema,
  runs: r.runs,
});

export async function insertRun(run) {
  await query(
    `insert into checklist_runs (id, template_id, version, store_id, day, status, answers, percent, obtained, applicable, observations, criticals, notes, filled_by, filled_by_name)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [run.id, run.templateId, run.version, run.storeId, run.day, run.status, JSON.stringify(run.answers), run.percent, run.obtained, run.applicable, run.observations, run.criticals, run.notes, run.filledBy, run.filledByName],
  );
}

export async function updateRun(run) {
  await query(
    `update checklist_runs set day = $2, status = $3, answers = $4::jsonb, percent = $5, obtained = $6, applicable = $7,
       observations = $8, criticals = $9, notes = $10, updated_at = now() where id = $1`,
    [run.id, run.day, run.status, JSON.stringify(run.answers), run.percent, run.obtained, run.applicable, run.observations, run.criticals, run.notes],
  );
}

export async function getRun(id) {
  const [r] = await query(
    `select r.*, s.name as store_name, t.name as template_name from checklist_runs r
     join stores s on s.id = r.store_id join checklist_templates t on t.id = r.template_id where r.id = $1`,
    [id],
  );
  return r ? mapRun(r) : null;
}

export async function listRuns({ templateId, storeId, from, to, status, limit = 300 }) {
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (templateId) add('r.template_id = ?', templateId);
  if (storeId) add('r.store_id = ?', storeId);
  if (from) add('r.day >= ?', from);
  if (to) add('r.day <= ?', to);
  if (status) add('r.status = ?', status);
  params.push(Math.min(limit, 2000));
  const rows = await query(
    `select r.*, s.name as store_name, t.name as template_name from checklist_runs r
     join stores s on s.id = r.store_id join checklist_templates t on t.id = r.template_id
     ${where.length ? `where ${where.join(' and ')}` : ''} order by r.day desc, r.created_at desc limit $${params.length}`,
    params,
  );
  return rows.map(mapRun);
}

const mapRun = (r) => ({
  id: r.id,
  templateId: r.template_id,
  templateName: r.template_name,
  version: r.version,
  storeId: r.store_id,
  storeName: r.store_name,
  day: String(r.day),
  status: r.status,
  answers: r.answers || {},
  percent: Number(r.percent),
  obtained: r.obtained,
  applicable: r.applicable,
  observations: r.observations,
  criticals: r.criticals,
  notes: r.notes || '',
  filledBy: r.filled_by,
  filledByName: r.filled_by_name,
});

// ---------- Análisis ----------
// Resumen para el dashboard. Cada registro se evalúa con el esquema de su versión.
export async function dashboardFor({ templateId, storeId, from, to }) {
  const runs = (await listRuns({ templateId, storeId, from, to, status: 'completa', limit: 2000 }));
  const versions = new Map();
  for (const r of runs) {
    const key = r.version;
    if (!versions.has(key)) versions.set(key, await getVersion(templateId, key));
  }
  const rated = runs.map((r) => {
    const schema = versions.get(r.version);
    const res = scoreRun(schema, r.answers);
    return { run: r, schema, res };
  });

  const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  const kpis = {
    registros: rated.length,
    puntajePromedio: avg(rated.map((x) => x.res.percent)),
    criticos: rated.reduce((n, x) => n + x.res.criticals, 0),
    observaciones: rated.reduce((n, x) => n + x.res.observations, 0),
    tiendas: new Set(rated.map((x) => x.run.storeId)).size,
  };

  const byStoreMap = new Map();
  for (const x of rated) {
    const k = x.run.storeName;
    if (!byStoreMap.has(k)) byStoreMap.set(k, []);
    byStoreMap.get(k).push(x);
  }
  const byStore = [...byStoreMap].map(([name, xs]) => ({
    name,
    registros: xs.length,
    puntaje: avg(xs.map((x) => x.res.percent)),
    criticos: xs.reduce((n, x) => n + x.res.criticals, 0),
  })).sort((a, b) => (a.puntaje ?? 0) - (b.puntaje ?? 0));

  const weekOf = (day) => {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  };
  const byWeekMap = new Map();
  for (const x of rated) {
    const k = weekOf(x.run.day);
    if (!byWeekMap.has(k)) byWeekMap.set(k, []);
    byWeekMap.get(k).push(x.res.percent);
  }
  const byWeek = [...byWeekMap].sort(([a], [b]) => a.localeCompare(b)).map(([semana, ps]) => ({ semana, puntaje: avg(ps), registros: ps.length }));

  // Ítems que más fallan (sobre los registros donde el ítem aplicó)
  const itemStats = new Map();
  const sectionStats = new Map();
  for (const { schema, res } of rated) {
    for (const sec of schema.sections) {
      for (const it of sec.items) {
        const r = res.itemResults[it.id];
        if (!r || r === 'na' || r === 'info') continue;
        if (!itemStats.has(it.id)) itemStats.set(it.id, { id: it.id, text: it.text, seccion: sec.name, critico: !!it.critico, evaluados: 0, fallos: 0 });
        const st = itemStats.get(it.id);
        st.evaluados++;
        if (r === 'no') st.fallos++;
        if (!sectionStats.has(sec.name)) sectionStats.set(sec.name, { seccion: sec.name, evaluados: 0, fallos: 0 });
        const se = sectionStats.get(sec.name);
        se.evaluados++;
        if (r === 'no') se.fallos++;
      }
    }
  }
  const topItems = [...itemStats.values()]
    .filter((i) => i.fallos > 0)
    .map((i) => ({ ...i, tasaFallo: Math.round((i.fallos / i.evaluados) * 1000) / 10 }))
    .sort((a, b) => b.tasaFallo - a.tasaFallo || b.fallos - a.fallos)
    .slice(0, 12);
  const bySection = [...sectionStats.values()].map((s) => ({ ...s, tasaCumple: s.evaluados ? Math.round(((s.evaluados - s.fallos) / s.evaluados) * 1000) / 10 : null }));

  return { kpis, byStore, byWeek, topItems, bySection };
}

// ---------- Plantilla de calidad y migración de sus auditorías ----------
export const QUALITY_TEMPLATE_ID = 'calidad-tienda';

// Convierte el checklist de calidad (criterios 1 a 34 con sus puntajes) en una plantilla del módulo
export async function seedQualityTemplate(CHECKLIST, SECTION_NAMES) {
  const [exists] = await query('select id from checklist_templates where id = $1', [QUALITY_TEMPLATE_ID]);
  if (exists) return;
  const sections = SECTION_NAMES.map((name) => ({
    id: `sec-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    items: CHECKLIST.filter((c) => c.section === name).map((c) => ({
      id: `q${c.n}`, type: 'si_no', text: c.text, weight: c.weight, critico: c.weight >= 500,
    })),
  }));
  await insertTemplate({ id: QUALITY_TEMPLATE_ID, name: 'Auditoría de calidad de tienda', description: 'Checklist de calidad del área de calidad (34 criterios).', schema: { sections }, createdBy: 'Sistema' });
}

// Pasa las auditorías de calidad ya registradas al registro común (una sola vez por auditoría)
export async function migrateQualityAudits() {
  const rows = await query(
    `select a.* from quality_audits a
     where not exists (select 1 from checklist_runs r where r.id = 'qa-' || a.id)`,
  );
  if (!rows.length) return 0;
  const schema = await getVersion(QUALITY_TEMPLATE_ID, 1);
  if (!schema) return 0;
  let n = 0;
  for (const a of rows) {
    const answers = {};
    for (const [k, v] of Object.entries(a.results || {})) answers[`q${k}`] = v;
    const res = scoreRun(schema, answers);
    await insertRun({
      id: `qa-${a.id}`, templateId: QUALITY_TEMPLATE_ID, version: 1, storeId: a.store_id, day: String(a.day).slice(0, 10),
      status: 'completa', answers, percent: res.percent, obtained: res.obtained, applicable: res.applicable,
      observations: res.observations, criticals: res.criticals, notes: a.notes || '', filledBy: a.auditor_id, filledByName: a.auditor_name,
    });
    n++;
  }
  return n;
}
