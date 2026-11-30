// Configuración de la plataforma: etapas del CRM, campos personalizados y ajustes generales.
import { query, tx } from './db.js';

const iso = (v) => (v instanceof Date ? v.toISOString() : v);

// ---------- Etapas del CRM ----------
// Columnas que siempre existen: no se pueden borrar ni cambiar de tipo.
export const MANDATORY_STAGES = [
  { id: 'oportunidad', label: 'Oportunidad', position: 0, kind: 'open', color: '#635bff' },
  { id: 'rechazada', label: 'Rechazada', position: 900, kind: 'lost', color: '#b3263f' },
  { id: 'ganada', label: 'Ganada', position: 901, kind: 'won', color: '#0e6245' },
];
export const MANDATORY_IDS = MANDATORY_STAGES.map((s) => s.id);

export async function ensureMandatoryStages() {
  for (const s of MANDATORY_STAGES) {
    await query(
      `insert into crm_stages (id, label, position, kind, color) values ($1, $2, $3, $4, $5)
       on conflict (id) do nothing`,
      [s.id, s.label, s.position, s.kind, s.color],
    );
  }
}

export async function listStages() {
  return (await query('select * from crm_stages order by position, label')).map((r) => ({
    id: r.id, label: r.label, position: r.position, kind: r.kind, color: r.color,
  }));
}

export async function insertStage(s) {
  await query(
    'insert into crm_stages (id, label, position, kind, color) values ($1, $2, $3, $4, $5)',
    [s.id, s.label, s.position, s.kind, s.color],
  );
}

// Borra una etapa y mueve sus oportunidades a otra etapa, en una sola transacción
export async function deleteStage(id, moveTo) {
  await tx(async (q) => {
    await q('update crm_opportunities set stage = $1 where stage = $2', [moveTo, id]);
    await q('delete from crm_stages where id = $1', [id]);
  });
}

export async function updateStage(id, patch) {
  const sets = [];
  const params = [];
  for (const [k, col] of Object.entries({ label: 'label', position: 'position', kind: 'kind', color: 'color' })) {
    if (patch[k] !== undefined) {
      params.push(patch[k]);
      sets.push(`${col} = $${params.length}`);
    }
  }
  if (!sets.length) return;
  params.push(id);
  await query(`update crm_stages set ${sets.join(', ')} where id = $${params.length}`, params);
}

// ---------- Campos personalizados de oportunidades ----------
export async function listFields() {
  return (await query('select * from crm_fields order by position, label')).map((r) => ({
    id: r.id, key: r.key, label: r.label, type: r.type, options: r.options || [], position: r.position,
  }));
}

export async function insertField(f) {
  await query(
    'insert into crm_fields (id, key, label, type, options, position) values ($1, $2, $3, $4, $5, $6)',
    [f.id, f.key, f.label, f.type, f.options, f.position],
  );
}

export async function updateField(id, patch) {
  const sets = [];
  const params = [];
  for (const [k, col] of Object.entries({ label: 'label', options: 'options', position: 'position' })) {
    if (patch[k] !== undefined) {
      params.push(patch[k]);
      sets.push(`${col} = $${params.length}`);
    }
  }
  if (!sets.length) return;
  params.push(id);
  await query(`update crm_fields set ${sets.join(', ')} where id = $${params.length}`, params);
}

// ---------- Ajustes de la plataforma ----------
export async function getSettings() {
  const rows = await query('select key, value from platform_settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function setSetting(key, value) {
  await query(
    `insert into platform_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

export { iso };
