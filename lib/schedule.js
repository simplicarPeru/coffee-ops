// Horarios semanales de las tiendas: bloques por persona y día, y capacidad de personal.
import { query } from './db.js';

const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

const mapEntry = (r) => ({
  id: r.id,
  userId: r.user_id,
  day: iso(r.day),
  start: r.start_time,
  end: r.end_time,
});

export async function listWeekEntries(storeId, from, to) {
  const rows = await query(
    'select * from schedules where store_id = $1 and day between $2 and $3 order by day, start_time',
    [storeId, from, to],
  );
  return rows.map(mapEntry);
}

export async function insertEntry({ id, storeId, userId, day, start, end, createdBy }) {
  await query(
    `insert into schedules (id, store_id, user_id, day, start_time, end_time, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, now())`,
    [id, storeId, userId, day, start, end, createdBy],
  );
}

export async function updateEntry(id, storeId, start, end, day) {
  await query(
    'update schedules set start_time = $3, end_time = $4, day = $5, updated_at = now() where id = $1 and store_id = $2',
    [id, storeId, start, end, day],
  );
}

// Borra todos los turnos de una semana (rango de fechas)
export async function deleteRangeEntries(storeId, from, to) {
  await query('delete from schedules where store_id = $1 and day between $2 and $3', [storeId, from, to]);
}

export async function deleteEntry(id, storeId) {
  await query('delete from schedules where id = $1 and store_id = $2', [id, storeId]);
}

// Capacidad por tienda y día en un rango: personas distintas programadas y horas
export async function capacityRange(from, to) {
  return query(
    `select s.id as store_id, s.name, s.min_staff, sc.day,
            count(distinct sc.user_id)::int as people,
            coalesce(sum(extract(epoch from (sc.end_time::time - sc.start_time::time)) / 3600), 0)::float as hours
       from stores s
       left join schedules sc on sc.store_id = s.id and sc.day between $1 and $2
      group by s.id, s.name, s.min_staff, sc.day
      order by s.name, sc.day`,
    [from, to],
  );
}

export async function getMinStaff(storeId) {
  const r = await query('select min_staff from stores where id = $1', [storeId]);
  return r[0]?.min_staff ?? 2;
}

export async function setMinStaff(storeId, minStaff) {
  await query('update stores set min_staff = $2 where id = $1', [storeId, minStaff]);
}

// Bloques de una persona en un día (para validar reglas)
export async function userDayEntries(storeId, userId, day) {
  const rows = await query(
    'select * from schedules where store_id = $1 and user_id = $2 and day = $3 order by start_time',
    [storeId, userId, day],
  );
  return rows.map(mapEntry);
}

// Turnos de todas las tiendas en un rango, para calcular capacidad
export async function listAllStoresEntries(from, to) {
  const stores = await query('select id, name, min_staff from stores order by name');
  const rows = await query(
    `select store_id, user_id, day, start_time, end_time from schedules where day between $1 and $2`,
    [from, to],
  );
  return {
    stores: stores.map((s) => ({ id: s.id, name: s.name, minStaff: s.min_staff })),
    entries: rows.map((r) => ({ storeId: r.store_id, userId: r.user_id, day: iso(r.day), start: r.start_time, end: r.end_time })),
  };
}
