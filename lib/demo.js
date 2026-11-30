// Datos de demostración: se cargan y borran desde Configuración > Plataforma (solo admin).
// Todo lo creado se identifica por ids 'demo-…', usuarios 'demo.…' o nombres que empiezan por 'Demo '.
import crypto from 'node:crypto';
import { query } from './db.js';
import { insertUser, updateStore, saveCheck, saveApproval, insertEvents } from './db.js';
import { insertContact, insertOpportunity } from './comercial.js';
import { insertField } from './settings.js';
import { insertOrder } from './orders.js';
import { uploadPhoto } from './storage.js';

const uid = () => crypto.randomUUID();
const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { pinSalt: salt, pinHash: crypto.scryptSync(pin, salt, 32).toString('hex') };
}

const DEMO_USERS = [
  { key: 'comercial', name: 'Demo Comercial', role: 'comercial' },
  { key: 'tostaduria', name: 'Demo Logística', role: 'tostaduria' },
  { key: 'administrativo', name: 'Demo Administrativa', role: 'administrativo' },
  { key: 'lider1', name: 'Demo Líder Miraflores', role: 'leader' },
  { key: 'barista1', name: 'Demo Barista Miraflores', role: 'barista' },
  { key: 'lider2', name: 'Demo Líder Tienda 02', role: 'leader' },
  { key: 'barista2', name: 'Demo Barista Tienda 02', role: 'barista' },
];

const PHOTO_PATH = 'demo/foto-demo.svg';
const PHOTO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
  <defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#d9d4c7"/><stop offset="1" stop-color="#8f8a7d"/></linearGradient></defs>
  <rect width="640" height="480" fill="url(#g)"/>
  <rect x="120" y="150" width="400" height="200" rx="18" fill="#3b3a36" opacity=".85"/>
  <text x="320" y="260" font-family="Arial" font-size="28" text-anchor="middle" fill="#f4f1ea">Foto de demostración</text>
</svg>`;

// Limpia todo lo de demostración (no toca datos reales)
export async function clearDemo() {
  await query(`delete from order_items where order_id like 'demo-%'`);
  await query(`delete from orders where id like 'demo-%'`);
  await query(`delete from crm_opportunities where id like 'demo-%'`);
  await query(`delete from crm_contacts where id like 'demo-%'`);
  await query(`delete from notifications where id like 'demo-%'`);
  await query(`delete from approvals where by_name like 'Demo %'`);
  await query(`delete from checks where items::text like '%Demo %' or photos::text like '%Demo %'`);
  await query(`delete from events where id like 'demo-%' or user_name like 'Demo %'`);
  await query(`delete from crm_fields where id = 'demo-f-canal'`);
  const users = await query(`select id from users where username like 'demo.%'`);
  for (const u of users) {
    await query(`update stores set leader_id = null where leader_id = $1`, [u.id]);
    await query(`update stores set barista_ids = array_remove(barista_ids, $1)`, [u.id]);
  }
  await query(`delete from users where username like 'demo.%'`);
  return { removedUsers: users.length };
}

// Carga la demostración y devuelve las credenciales (se muestran una sola vez)
export async function seedDemo() {
  await clearDemo();
  const today = todayISO();
  const now = new Date().toISOString();

  // Usuarios de demostración con PIN aleatorio
  const created = {};
  const credentials = [];
  for (const d of DEMO_USERS) {
    const pin = String(crypto.randomInt(1000, 9999));
    const id = uid();
    const username = `demo.${d.key}`;
    await insertUser({ id, name: d.name, username, role: d.role, active: true, ...hashPin(pin) });
    created[d.key] = id;
    credentials.push({ name: d.name, username, role: d.role, pin });
  }

  // Tiendas con personal asignado
  await updateStore('tienda-01', { name: 'Miraflores', openBy: '07:00', lat: null, lng: null, radius: 150, leaderId: created.lider1, baristaIds: [created.barista1] });
  await updateStore('tienda-02', { name: 'Tienda 02', openBy: '07:30', lat: null, lng: null, radius: 150, leaderId: created.lider2, baristaIds: [created.barista2] });

  // Foto de demostración
  await uploadPhoto(PHOTO_PATH, Buffer.from(PHOTO_SVG), 'image/svg+xml').catch(() => {});

  const photo = (itemId, by) => ({ id: uid(), itemId, file: PHOTO_PATH, by, caption: '', at: now });
  const done = (by) => (itemId) => ({ done: true, by, note: '', at: now });

  // Apertura completa en tienda 01 (aprobada) y tienda 02 (por aprobar)
  const openingItems = ['caja-apertura', 'tablet-rappi', 'vitrina', 'fachada', 'calib-inicio', 'equipos-on', 'personal'];
  const photoIds = ['caja-apertura', 'tablet-rappi', 'vitrina', 'fachada', 'calib-inicio'];
  for (const storeId of ['tienda-01', 'tienda-02']) {
    const by = storeId === 'tienda-01' ? 'Demo Líder Miraflores' : 'Demo Líder Tienda 02';
    const items = {};
    for (const it of openingItems.filter((i) => !photoIds.includes(i))) items[it] = done(by)(it);
    const photos = photoIds.map((p) => photo(p, by));
    await saveCheck(today, storeId, 'opening', { items, photos });
    await insertEvents([{ type: 'moment.completed', date: today, storeId, moment: 'opening', userId: created[storeId === 'tienda-01' ? 'lider1' : 'lider2'], userName: by }]);
  }
  await saveApproval(today, 'tienda-01', {
    status: 'approved', by: null, byName: 'Demo Administrativa', role: 'administrativo', at: now, note: '',
  });
  await insertEvents([
    { type: 'approval.approved', date: today, storeId: 'tienda-01', moment: 'opening', userId: null, userName: 'Demo Administrativa', detail: { note: '', role: 'administrativo' } },
    { type: 'presence.in', date: today, storeId: 'tienda-01', userId: created.lider1, userName: 'Demo Líder Miraflores', detail: { method: 'ubicación', distance: 12, accuracy: 9, photoPath: null } },
    { type: 'presence.in', date: today, storeId: 'tienda-01', userId: created.barista1, userName: 'Demo Barista Miraflores', detail: { method: 'foto', distance: null, accuracy: null, photoPath: PHOTO_PATH } },
  ]);

  // Mediodía parcial en tienda 01
  await saveCheck(today, 'tienda-01', 'midday', {
    items: { limpieza: done('Demo Barista Miraflores')('limpieza'), insumos: done('Demo Barista Miraflores')('insumos') },
    photos: [photo('calib-medio', 'Demo Barista Miraflores')],
  });

  // Campo personalizado del CRM
  await insertField({ id: 'demo-f-canal', key: 'canal', label: 'Canal', type: 'select', options: ['Feria', 'Referido', 'Web'], position: 50 });

  // CRM: contactos y oportunidades
  const contacts = [
    { id: 'demo-c-marco', name: 'Marco Rivas', company: 'Feria Gastro Lima', roleTitle: 'Coordinador de stands', phone: '+51 999 111 222', email: 'marco@gastrolima.example', source: 'evento', tags: ['feria', 'demo'], notes: 'Quiere café de especialidad para 6 stands.' },
    { id: 'demo-c-rosa', name: 'Rosa Quispe', company: 'Cafetería Los Andes', roleTitle: 'Dueña', phone: '+51 988 777 666', email: 'rosa@losandes.example', source: 'referido', tags: ['cliente', 'demo'], notes: 'Compra cada 2 semanas.' },
    { id: 'demo-c-diego', name: 'Diego Ramírez', company: 'Hotel Miraflores Suites', roleTitle: 'Gerente de alimentos y bebidas', phone: '+51 977 333 444', email: 'diego@hotelmiraflores.example', source: 'web', tags: ['hotel', 'demo'], notes: 'Evalúa proveedor para desayunos.' },
    { id: 'demo-c-carla', name: 'Carla Ponce', company: 'Lima Coffee Week', roleTitle: 'Productora', phone: '+51 966 555 888', email: 'carla@limacoffeeweek.example', source: 'evento', tags: ['evento', 'demo'], notes: 'Barra de café para 800 asistentes.' },
  ];
  for (const c of contacts) await insertContact({ ...c, createdBy: created.comercial });
  const opps = [
    { id: 'demo-o-feria', title: 'Café para 6 stands en Feria Gastro Lima', contactId: 'demo-c-marco', eventName: 'Feria Gastro Lima', eventDate: '2026-12-12', stage: 'propuesta', estimatedValue: 2400, probability: 60, expectedClose: '2026-12-03', nextAction: 'Confirmar cantidades por stand', nextActionDate: '2026-11-28', notes: '', extra: { canal: 'Feria' } },
    { id: 'demo-o-hotel', title: 'Desayunos y eventos del Hotel Miraflores', contactId: 'demo-c-diego', eventName: 'Eventos del salón', eventDate: null, stage: 'negociacion', estimatedValue: 3800, probability: 40, expectedClose: '2026-12-10', nextAction: 'Enviar propuesta de precios por volumen', nextActionDate: '2026-12-01', notes: '', extra: { canal: 'Web' } },
    { id: 'demo-o-andes', title: 'Recompra quincenal Cafetería Los Andes', contactId: 'demo-c-rosa', eventName: '', eventDate: null, stage: 'ganada', estimatedValue: 1300, probability: 100, expectedClose: '2026-11-20', nextAction: 'Programar siguiente pedido', nextActionDate: '2026-12-05', notes: '', extra: { canal: 'Referido' } },
    { id: 'demo-o-coffeeweek', title: 'Barra de café para Lima Coffee Week', contactId: 'demo-c-carla', eventName: 'Lima Coffee Week', eventDate: '2027-02-14', stage: 'contactado', estimatedValue: 9000, probability: 25, expectedClose: '2027-01-15', nextAction: 'Visita para ver el espacio', nextActionDate: '2026-11-25', notes: '', extra: { canal: 'Feria' } },
    { id: 'demo-o-catering', title: 'Catering para oficina (abril)', contactId: null, eventName: 'Evento corporativo', eventDate: '2027-04-10', stage: 'lead', estimatedValue: 1500, probability: 15, expectedClose: null, nextAction: 'Llamar para entender el alcance', nextActionDate: '2026-12-02', notes: '', extra: { canal: 'Web' } },
    { id: 'demo-o-perdido', title: 'Pedido para evento de universidad', contactId: null, eventName: 'Feria universitaria', eventDate: '2026-11-18', stage: 'rechazada', estimatedValue: 800, probability: 0, expectedClose: null, nextAction: '', nextActionDate: null, notes: 'Se fueron con otro proveedor por precio.', extra: { canal: 'Referido' } },
  ];
  for (const o of opps) await insertOpportunity({ ...o, ownerId: created.comercial });

  // Pedidos B2B y pedido de insumos desde tienda 01
  const orders = [
    { id: 'demo-p-andes', source: 'b2b', customer: 'Cafetería Los Andes', storeId: null, contactName: 'Rosa Quispe', phone: '+51 988 777 666', address: 'Av. Larco 123, Miraflores', status: 'preparando', deliveryDate: '2026-12-01', deliveryWindow: '9:00–11:00', assignedTo: 'Demo Logística', notes: 'Pedido quincenal habitual.', items: [{ product: 'Café de especialidad 1 kg (grano)', qty: 2, unitPrice: 65 }, { product: 'Filtro V60 (caja de 100)', qty: 4, unitPrice: 12.5 }] },
    { id: 'demo-p-feria', source: 'b2b', customer: 'Feria Gastro Lima', storeId: null, contactName: 'Marco Rivas', phone: '+51 999 111 222', address: 'Centro de Exposiciones, Jesús María', status: 'pendiente', deliveryDate: '2026-12-02', deliveryWindow: '14:00–16:00', assignedTo: '', notes: 'Primera entrega: 3 stands.', items: [{ product: 'Café de especialidad 250 g (molido)', qty: 15, unitPrice: 22 }, { product: 'Vasos 12 oz (paquete de 50)', qty: 10, unitPrice: 18 }] },
    { id: 'demo-p-hotel', source: 'b2b', customer: 'Hotel Miraflores Suites', storeId: null, contactName: 'Diego Ramírez', phone: '+51 977 333 444', address: 'Av. Malecón 800, Miraflores', status: 'en_ruta', deliveryDate: today, deliveryWindow: '7:00–8:30', assignedTo: 'Demo Logística', notes: 'Entrega de muestras de café.', items: [{ product: 'Café de especialidad 250 g (molido)', qty: 4, unitPrice: 22 }, { product: 'Filtro V60 (caja de 100)', qty: 1, unitPrice: 12.5 }] },
    { id: 'demo-p-tienda', source: 'tienda', customer: 'Miraflores', storeId: 'tienda-01', contactName: 'Demo Barista Miraflores', phone: '', address: '', status: 'pendiente', deliveryDate: '2026-12-01', deliveryWindow: '', assignedTo: '', notes: 'Bajo stock de vasos.', items: [{ product: 'Vasos 12 oz (paquete de 50)', qty: 5, unitPrice: 18 }, { product: 'Café de especialidad 1 kg (grano)', qty: 3, unitPrice: 65 }] },
    { id: 'demo-p-tienda2', source: 'tienda', customer: 'Tienda 02', storeId: 'tienda-02', contactName: 'Demo Barista Tienda 02', phone: '', address: '', status: 'entregado', deliveryDate: today, deliveryWindow: '', assignedTo: 'Demo Logística', notes: 'Filtros para el turno de la tarde.', items: [{ product: 'Filtro V60 (caja de 100)', qty: 2, unitPrice: 12.5 }] },
  ];
  for (const o of orders) {
    const total = o.items.reduce((n, i) => n + i.qty * i.unitPrice, 0);
    await insertOrder({ ...o, total: Math.round(total * 100) / 100, requestedBy: o.source === 'tienda' ? created.barista1 : null, createdBy: created.comercial });
  }

  // Avisos para la central
  const notes = [
    { id: 'demo-n-1', audience: ['tostaduria', 'admin'], kind: 'b2b.nuevo', title: 'Nuevo pedido B2B: Feria Gastro Lima', body: 'Entrega 2026-12-02 · S/ 510' },
    { id: 'demo-n-2', audience: ['tostaduria', 'admin'], kind: 'tienda.insumos', title: 'Pedido de insumos: Miraflores', body: '2 producto(s) · entrega 2026-12-01' },
    { id: 'demo-n-3', audience: ['comercial', 'admin'], kind: 'order.status', title: 'Cafetería Los Andes: Preparando', body: 'Cambió de Pendiente a Preparando · por Demo Logística' },
  ];
  for (const n of notes) {
    await query(
      `insert into notifications (id, audience, kind, title, body, order_id) values ($1, $2, $3, $4, $5, null) on conflict (id) do nothing`,
      [n.id, n.audience, n.kind, n.title, n.body],
    );
  }

  return { users: credentials };
}
