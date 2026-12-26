// Auditorías de calidad por tienda: checklist fijo (criterios y puntajes de la hoja de auditoría).
import { query } from './db.js';

const SECTIONS = [
  { name: 'Almacenamiento', items: [
    [1, 'Todos los productos abiertos se encuentran correctamente fechados, siendo este legible y permita identificar la fecha.', 100],
    [2, 'Los productos preparados o elaborados en tienda cuentan con la fecha de vencimiento y con la identificación del producto.', 100],
    [3, 'No se encuentran productos vencidos.', 500],
    [4, 'Los productos se encuentran almacenados sobre anaqueles, estantes o superficies, sin contacto directo con el piso.', 50],
    [5, 'Se aplica correctamente el principio PEPS según corresponda.', 100],
    [6, 'Los productos almacenados se encuentran en buen estado de conservación, sin contaminación cruzada, deterioro, alteración, mohos, envases dañados o signos de descomposición.', 100],
  ] },
  { name: 'Equipos y utensilios', items: [
    [7, 'Los equipos de frío se encuentran limpios, tanto interior como exteriormente.', 100],
    [8, 'Las vitrinas de exhibición se encuentran limpias y ordenadas.', 100],
    [9, 'La parrilla se encuentra limpia y libre de restos de productos después de su uso.', 100],
    [10, 'La cafetera y el equipo de molienda se encuentran limpios y libres de restos de producto cuando no están en uso.', 100],
    [11, 'Los recipientes utilizados se encuentran limpios, íntegros y en adecuadas condiciones de higiene.', 100],
    [12, 'Los utensilios y el lugar donde se almacenan se encuentran limpios.', 100],
  ] },
  { name: 'Infraestructura', items: [
    [13, 'Pisos limpios y en buen estado.', 50],
    [14, 'Paredes limpias y en buen estado.', 50],
    [15, 'En caso de contar con zona para comensales, las mesas se encuentran limpias y libres de restos de alimentos.', 50],
    [16, 'Los anaqueles y cajones de almacenamiento se encuentran libres de polvo, suciedad y restos de productos.', 50],
    [17, 'Las estaciones fijas se encuentran limpias y libres de polvo, suciedad y restos de productos.', 50],
    [18, 'El secador de utensilios se encuentra limpio y libre de acumulación de sarro.', 50],
  ] },
  { name: 'Personal', items: [
    [19, 'Carné sanitario completo y vigente.', 200],
    [20, 'El personal cumple con la indumentaria requerida, limpia y sin restos de productos.', 200],
    [21, 'El personal realiza correctamente el lavado de manos.', 100],
    [22, 'El personal mantiene las uñas cortas, limpias y sin esmalte.', 200],
    [23, 'Si tiene cabello largo, este se encuentra correctamente sujetado y no interfiere con la manipulación de alimentos.', 200],
    [24, 'No se utilizan accesorios durante la manipulación de alimentos (pulseras, relojes, anillos, piercing de nariz, aretes con push).', 200],
  ] },
  { name: 'Productos químicos', items: [
    [25, 'Los productos químicos se mantienen en sus envases originales o en atomizadores correctamente identificados.', 100],
    [26, 'El personal demuestra conocimiento sobre las diluciones y concentraciones establecidas para los productos químicos de desinfección de frutas y verduras.', 500],
    [27, 'Los productos químicos se almacenan separados de los alimentos, envases y materiales de empaque.', 100],
  ] },
  { name: 'Limpieza y desinfección', items: [
    [28, 'Las tablas y superficies utilizadas para elaborar productos se lavan y desinfectan antes y después de su uso.', 100],
    [29, 'Los implementos de limpieza se encuentran limpios y correctamente almacenados; los trapos en remojo y guardados (no sobre la barra).', 50],
    [30, 'Los tachos de residuos se encuentran limpios y en condiciones adecuadas.', 50],
    [31, 'La tienda no tiene más de un S/R en el checklist de cierre durante los últimos 7 días.', 200],
    [32, 'No se utilizan paños sucios o deteriorados.', 50],
  ] },
  { name: 'Baños', items: [
    [33, 'Los servicios higiénicos cuentan con papel y jabón de manos.', 50],
    [34, 'Los inodoros se encuentran limpios.', 50],
  ] },
];

export const CHECKLIST = SECTIONS.flatMap((s) => s.items.map(([n, text, weight]) => ({ n, section: s.name, text, weight })));
const WEIGHT = new Map(CHECKLIST.map((c) => [c.n, c.weight]));

// Resultado de cada criterio: 'ok' (cumple), 'no' (no cumple) o 'na' (no aplica). Puntaje = peso de los que cumplen / peso de los que aplican.
export function scoreAudit(results) {
  let obtained = 0;
  let applicable = 0;
  let observations = 0;
  let critical = 0;
  for (const c of CHECKLIST) {
    const r = results[c.n];
    if (r === 'na' || r === undefined) continue;
    applicable += c.weight;
    if (r === 'ok') obtained += c.weight;
    else { observations++; if (c.weight >= 500) critical++; }
  }
  const percent = applicable ? Math.round((obtained / applicable) * 1000) / 10 : 0;
  return { obtained, applicable, percent, observations, critical };
}

export function validateResults(results) {
  if (!results || typeof results !== 'object') return 'Faltan las respuestas del checklist';
  for (const c of CHECKLIST) {
    if (!['ok', 'no', 'na'].includes(results[c.n])) return `Falta responder el criterio ${c.n}`;
  }
  return null;
}

export async function insertAudit(a) {
  await query(
    `insert into quality_audits (id, store_id, day, auditor_id, auditor_name, results, percent, observations, critical, notes)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10)`,
    [a.id, a.storeId, a.day, a.auditorId, a.auditorName, JSON.stringify(a.results), a.percent, a.observations, a.critical, a.notes],
  );
}

export async function listAudits({ storeId, from, to } = {}) {
  const where = [];
  const params = [];
  if (storeId) { params.push(storeId); where.push(`store_id = $${params.length}`); }
  if (from) { params.push(from); where.push(`day >= $${params.length}`); }
  if (to) { params.push(to); where.push(`day <= $${params.length}`); }
  const rows = await query(
    `select a.*, s.name as store_name from quality_audits a join stores s on s.id = a.store_id
     ${where.length ? `where ${where.join(' and ')}` : ''} order by a.day desc, a.created_at desc limit 200`,
    params,
  );
  return rows.map((r) => ({
    id: r.id,
    storeId: r.store_id,
    storeName: r.store_name,
    day: String(r.day),
    auditorName: r.auditor_name,
    percent: Number(r.percent),
    observations: r.observations,
    critical: r.critical,
    notes: r.notes || '',
    results: r.results,
  }));
}
export const SECTION_NAMES = SECTIONS.map((s) => s.name);
