// Horarios semanales de las tiendas y capacidad de personal.
import { query } from './db.js';

const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

export async function listWeekEntries(storeId, from, to) {
  const rows = await query(
    'select * from schedules where store_id = $1 and day between $2 and $3 order by day, start_time',
    [storeId, from, to],
  );
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    day: iso(r.day),
    start: r.start_time,
    end: r.end_time,
  }));
}

export async function upsertEntry({ id, storeId, userId, day, start, end, createdBy }) {
  await query(
    `insert into schedules (id, store_id, user_id, day, start_time, end_time, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, now())
     on conflict (store_id, user_id, day)
     do update set start_time = excluded.start_time, end_time = excluded.end_time, updated_at = now()`,
    [id, storeId, userId, day, start, end, createdBy],
  );
}

export async function deleteEntry(storeId, userId, day) {
  await query('delete from schedules where store_id = $1 and user_id = $2 and day = $3', [storeId, userId, day]);
}

// Capacidad por tienda y día en un rango: personas programadas y horas
export async function capacityRange(from, to) {
  return query(
    `select s.id as store_id, s.name, s.min_staff, sc.day,
            count(sc.id)::int as people,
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
