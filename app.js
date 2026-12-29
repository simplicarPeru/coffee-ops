import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STORES as SEED_STORES, MOMENTS, MOMENT_ORDER, TIMEZONE } from './config.js';
import {
  loadContext, findStoreForUser, getSessionUser, createSession, deleteSession, deleteSessionsForUser,
  insertUser, updateUser, insertStore, updateStore, setSupplyDays, countRows,
  getCheckRow, saveCheck, getApproval, saveApproval, deleteApproval,
  insertEvents, listStoreEvents,
  findStoreRowForUser, listUsersByIds, findUserByUsername,
} from './lib/db.js';
import { uploadPhoto, removePhoto, signUrls, LOCAL_UPLOADS_DIR, storageMode } from './lib/storage.js';
import {
  listContacts, insertContact, updateContact,
  listOpportunities, insertOpportunity, updateOpportunity, getOpportunity,
} from './lib/comercial.js';
import {
  ensureMandatoryStages, MANDATORY_IDS,
  listStages, insertStage, updateStage, deleteStage, listFields, insertField, updateField, getSettings, setSetting,
} from './lib/settings.js';
import { seedDemo, clearDemo } from './lib/demo.js';
import { timing, query } from './lib/db.js';
import { CHECKLIST, SECTION_NAMES, scoreAudit, validateResults, insertAudit, listAudits } from './lib/calidad.js';
import { ensureStoreDocuments, storeDocuments, documentsSummary, renewDocument, getStoreDocument, listDocTypes } from './lib/documentos.js';
import {
  normalizeSchema, scoreRun, validateAnswers, insertTemplate, newVersion, listTemplates, getTemplate, getVersion,
  setTemplateStatus, insertRun, updateRun, getRun, listRuns, dashboardFor, seedQualityTemplate, migrateQualityAudits,
} from './lib/checklists.js';
import {
  listWeekEntries, insertEntry, updateEntry, deleteEntry, deleteRangeEntries, userDayEntries, listAllStoresEntries, getMinStaff, setMinStaff,
} from './lib/schedule.js';
import {
  listTypes, insertType, listProducts, insertProduct, updateProduct,
  listOrders, getOrder, insertOrder, updateOrder,
  insertNotification, listNotifications, markNotificationsRead,
} from './lib/orders.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
const DEFAULT_RADIUS = 150; // metros

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PIN_RE = /^\d{4,6}$/;
const USERNAME_RE = /^[a-z0-9._-]{3,30}$/i;
// admin: administración del sistema. administrativo: rol que aprueba aperturas (cualquier persona con ese rol).
const ROLES = ['admin', 'administrativo', 'comercial', 'tostaduria', 'calidad', 'leader', 'barista'];
const ROLE_LABEL = { admin: 'Administrador', administrativo: 'Administrativo', comercial: 'Comercial', tostaduria: 'Tostaduría y logística', leader: 'Líder', barista: 'Barista' };
const ALLOWED_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
};
const STATUS_LABEL = {
  approved: 'Aprobada',
  awaiting: 'Por aprobar',
  rejected: 'Rechazada',
  in_progress: 'En curso',
  late: 'Atrasada',
  not_opened: 'No abierta',
  pending: 'Pendiente',
};

// ---------- Utilidades ----------
const uid = () => crypto.randomUUID();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');

// Hora y fecha en la zona de la operación
function lima(d = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { today: `${parts.year}-${parts.month}-${parts.day}`, hhmm: `${parts.hour}:${parts.minute}` };
}

const hhmmOf = (iso) => lima(new Date(iso)).hhmm;

// Distancia en metros (Haversine)
function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// PIN con scrypt
function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  return { pinSalt: salt, pinHash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
}

function verifyPin(user, pin) {
  if (!user.pinSalt || !user.pinHash) return false;
  const { pinHash } = hashPin(pin, user.pinSalt);
  return crypto.timingSafeEqual(Buffer.from(pinHash, 'hex'), Buffer.from(user.pinHash, 'hex'));
}

// ---------- Arranque: tiendas semilla y admin inicial (una sola vez por instancia) ----------
let bootPromise = null;
function ensureBootstrap() {
  if (!bootPromise) {
    bootPromise = (async () => {
      if ((await countRows('stores')) === 0) {
        for (const s of SEED_STORES) {
          await insertStore({
            id: s.id,
            name: s.name,
            openBy: MOMENTS.opening.deadline,
            lat: null,
            lng: null,
            radius: DEFAULT_RADIUS,
            leaderId: null,
            baristaIds: [],
          });
        }
      }
      await ensureMandatoryStages();
      await seedQualityTemplate(CHECKLIST, SECTION_NAMES);
      await migrateQualityAudits();
      for (const st of await query('select id from stores')) await ensureStoreDocuments(st.id);
      if ((await countRows('users')) === 0) {
        await insertUser({ id: uid(), name: 'Administrador', username: ADMIN_USER, role: 'admin', active: true, ...hashPin(ADMIN_PIN) });
        console.warn(`Usuario admin creado: "${ADMIN_USER}". Cambia el PIN con ADMIN_PIN antes de usarlo.`);
      }
      if ((await countRows('product_types')) === 0) {
        // Catálogo de ejemplo: editar desde el catálogo con los productos reales
        const types = [
          { id: uid(), name: 'Café en grano', description: 'Para tostar' },
          { id: uid(), name: 'Café molido', description: '' },
          { id: uid(), name: 'Accesorios', description: '' },
          { id: uid(), name: 'Insumos de tienda', description: 'Vasos, tapas, servilletas' },
        ];
        for (const t of types) await insertType(t);
        const typeId = (name) => types.find((t) => t.name === name).id;
        const samples = [
          { name: 'Café de especialidad 1 kg (grano)', type: 'Café en grano', unit: 'kg', price: 65 },
          { name: 'Café de especialidad 250 g (molido)', type: 'Café molido', unit: 'unidad', price: 22 },
          { name: 'Filtro V60 (caja de 100)', type: 'Accesorios', unit: 'caja', price: 12.5 },
          { name: 'Vasos 12 oz (paquete de 50)', type: 'Insumos de tienda', unit: 'paquete', price: 18 },
        ];
        for (const p of samples) {
          await insertProduct({ id: uid(), sku: '', name: p.name, typeId: typeId(p.type), unit: p.unit, price: p.price });
        }
      }
    })().catch((err) => {
      bootPromise = null; // reintentar en la siguiente petición
      throw err;
    });
  }
  return bootPromise;
}

// ---------- Helpers de dominio (funciones puras sobre el contexto cargado) ----------
const pub = (u) => ({ id: u.id, name: u.name, username: u.username, role: u.role, active: u.active });

function cleanText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function validDate(value, fallback) {
  return DATE_RE.test(value || '') ? value : fallback;
}

function membersOf(ctx, store) {
  return [store.leaderId, ...store.baristaIds]
    .filter(Boolean)
    .map((id) => ctx.users.find((u) => u.id === id))
    .filter((u) => u && u.active);
}

function storeOfUser(ctx, userId) {
  return ctx.stores.find((s) => s.leaderId === userId || s.baristaIds.includes(userId));
}

function canAccessStore(ctx, user, storeId) {
  if (user.role === 'admin' || user.role === 'administrativo') return true;
  const store = ctx.stores.find((s) => s.id === storeId);
  return !!store && (store.leaderId === user.id || store.baristaIds.includes(user.id));
}

function getCheck(ctx, date, storeId, m) {
  return ctx.checks[`${date}|${storeId}|${m}`] || { items: {}, photos: [] };
}

function isItemDone(check, item) {
  if (item.type === 'check') return !!check.items?.[item.id]?.done;
  return (check.photos || []).some((p) => p.itemId === item.id);
}

function momentComplete(check, m) {
  return MOMENTS[m].items.every((i) => isItemDone(check, i));
}

function deadlineFor(store, m) {
  return m === 'opening' ? store.openBy : MOMENTS[m].deadline;
}

function momentSummary(check, m, deadline, date, today, hhmm) {
  const moment = MOMENTS[m];
  const total = moment.items.length;
  const done = moment.items.filter((i) => isItemDone(check, i)).length;

  let state;
  if (done === total) state = 'complete';
  else if (date < today) state = 'incomplete';
  else if (date === today && hhmm > deadline) state = 'late';
  else if (done > 0) state = 'in_progress';
  else state = 'pending';

  const times = [...Object.values(check.items || {}).map((x) => x.at), ...(check.photos || []).map((p) => p.at)]
    .filter(Boolean)
    .sort();

  return {
    label: moment.label,
    state,
    done,
    total,
    lastAt: times.at(-1) || null,
    deadline,
    pending: moment.items.filter((i) => !isItemDone(check, i)).map((i) => i.label),
  };
}

function itemsView(check, m) {
  return MOMENTS[m].items.map((item) => ({
    id: item.id,
    label: item.label,
    type: item.type,
    done: isItemDone(check, item),
    by: check.items?.[item.id]?.by || null,
    at: check.items?.[item.id]?.at || null,
    note: check.items?.[item.id]?.note || '',
    photos: (check.photos || []).filter((p) => p.itemId === item.id),
  }));
}

// Índices de eventos para consultas rápidas
function buildIndex(events) {
  const idx = { completed: new Map(), firstIn: new Map(), lastPresence: new Map() };
  for (const e of events) {
    const momentKey = `${e.date}|${e.storeId}|${e.moment}`;
    if (e.type === 'moment.completed') idx.completed.set(momentKey, e.at);
    else if (e.type === 'moment.reopened') idx.completed.delete(momentKey);
    else if (e.type === 'presence.in' || e.type === 'presence.out') {
      const k = `${e.date}|${e.storeId}|${e.userId}`;
      const entry = {
        type: e.type === 'presence.in' ? 'in' : 'out',
        at: e.at,
        method: e.detail?.method || null,
        distance: e.detail?.distance ?? null,
        photoPath: e.detail?.photoPath || null,
      };
      idx.lastPresence.set(k, entry);
      if (entry.type === 'in' && !idx.firstIn.has(k)) idx.firstIn.set(k, entry);
    }
  }
  return idx;
}

// Estado de la apertura: completa = lista para aprobar; aprobada = abierta OK
function openingState(ctx, store, date, sumOpening) {
  const approval = ctx.approvals[`${date}|${store.id}`] || null;
  let status;
  if (approval?.status === 'approved') status = 'approved';
  else if (approval?.status === 'rejected') status = 'rejected';
  else if (sumOpening.state === 'complete') status = 'awaiting';
  else if (sumOpening.state === 'incomplete') status = 'not_opened';
  else status = sumOpening.state; // in_progress | late | pending
  return { status, approval };
}

function storeDayView(ctx, idx, store, date, today, hhmm) {
  const moments = {};
  for (const m of MOMENT_ORDER) {
    moments[m] = momentSummary(getCheck(ctx, date, store.id, m), m, deadlineFor(store, m), date, today, hhmm);
  }
  const { status, approval } = openingState(ctx, store, date, moments.opening);
  const openedIso = idx.completed.get(`${date}|${store.id}|opening`) || null;
  const openedAt = openedIso ? hhmmOf(openedIso) : null;

  const members = membersOf(ctx, store).map((u) => {
    const last = idx.lastPresence.get(`${date}|${store.id}|${u.id}`);
    const present = last?.type === 'in';
    return {
      id: u.id,
      name: u.name,
      role: u.id === store.leaderId ? 'leader' : 'barista',
      present,
      since: present ? hhmmOf(last.at) : null,
      method: present ? last.method : null,
      photoPath: present ? last.photoPath : null,
    };
  });

  return {
    id: store.id,
    name: store.name,
    openBy: store.openBy,
    leader: ctx.users.find((u) => u.id === store.leaderId)?.name || null,
    baristas: store.baristaIds.map((id) => ctx.users.find((u) => u.id === id)?.name).filter(Boolean),
    status,
    statusLabel: ORDER_STATUS_LABEL[status],
    approval: approval
      ? { status: approval.status, byName: approval.byName, role: approval.role, at: approval.at, note: approval.note || '' }
      : null,
    openedAt,
    onTime: openedAt ? openedAt <= store.openBy : null,
    moments,
    presence: {
      total: members.length,
      present: members.filter((m) => m.present).length,
      members,
    },
  };
}

// Convierte rutas de fotos en URLs (firmadas en producción) sin tocar el resto de la respuesta
async function attachPhotoUrls(payload) {
  const paths = new Set();
  const visit = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(visit);
    if (typeof o.file === 'string') paths.add(o.file);
    if (typeof o.photoPath === 'string') paths.add(o.photoPath);
    Object.values(o).forEach(visit);
  };
  visit(payload);
  const urls = await signUrls([...paths]);
  const apply = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(apply);
    if (typeof o.file === 'string') o.url = urls.get(o.file) || null;
    if ('photoPath' in o) o.photoUrl = typeof o.photoPath === 'string' ? urls.get(o.photoPath) || null : null;
    Object.values(o).forEach(apply);
  };
  apply(payload);
  return payload;
}

// Aplica un cambio en un momento del día, guarda el registro y emite eventos
async function applyChange(actor, { date, storeId, m, type, detail, mutate }) {
  const check = await getCheckRow(date, storeId, m);
  const before = momentComplete(check, m);
  const result = mutate(check);
  await saveCheck(date, storeId, m, check);

  const base = { date, storeId, moment: m, userId: actor.id, userName: actor.name };
  const events = [{ ...base, type, detail }];
  const after = momentComplete(check, m);
  if (!before && after) events.push({ ...base, type: 'moment.completed' });
  if (before && !after) events.push({ ...base, type: 'moment.reopened' });

  // Cualquier cambio en la apertura invalida la aprobación anterior
  if (m === 'opening' && (await getApproval(date, storeId))) {
    await deleteApproval(date, storeId);
    events.push({ ...base, type: 'approval.invalidated' });
  }
  await insertEvents(events);
  return result;
}

function validateStoreInput(ctx, body, selfId) {
  const name = cleanText(body.name, 60);
  if (name.length < 2) return { error: 'El nombre de la tienda es obligatorio' };
  const openBy = String(body.openBy || '');
  if (!TIME_RE.test(openBy)) return { error: 'La hora de apertura debe ser HH:MM' };

  // Ubicación: opcional, pero si se pone, deben ser ambas coordenadas válidas
  const latRaw = body.lat ?? null;
  const lngRaw = body.lng ?? null;
  const hasLat = latRaw !== null && latRaw !== '';
  const hasLng = lngRaw !== null && lngRaw !== '';
  if (hasLat !== hasLng) return { error: 'Pon latitud y longitud, o deja ambas vacías' };
  const lat = hasLat ? Number(latRaw) : null;
  const lng = hasLng ? Number(lngRaw) : null;
  if (hasLat && (!Number.isFinite(lat) || lat < -90 || lat > 90)) return { error: 'Latitud no válida' };
  if (hasLng && (!Number.isFinite(lng) || lng < -180 || lng > 180)) return { error: 'Longitud no válida' };
  const radius = Number(body.radius ?? DEFAULT_RADIUS);
  if (!Number.isFinite(radius) || radius < 30 || radius > 1000) return { error: 'El radio debe estar entre 30 y 1000 metros' };

  const leaderId = body.leaderId || null;
  const baristaIds = Array.isArray(body.baristaIds) ? [...new Set(body.baristaIds.filter(Boolean))] : [];
  const assigned = new Set();
  if (leaderId) {
    const leader = ctx.users.find((u) => u.id === leaderId && u.active);
    if (!leader) return { error: 'El líder no existe o está inactivo' };
    assigned.add(leaderId);
  }
  for (const id of baristaIds) {
    if (assigned.has(id)) return { error: 'Una persona no puede ser líder y barista a la vez' };
    const user = ctx.users.find((u) => u.id === id && u.active);
    if (!user) return { error: 'Algún barista no existe o está inactivo' };
    assigned.add(id);
  }
  for (const other of ctx.stores) {
    if (other.id === selfId) continue;
    const taken = [other.leaderId, ...other.baristaIds];
    if ([...assigned].some((id) => taken.includes(id))) {
      return { error: `Alguna persona ya está asignada a ${other.name}` };
    }
  }
  // Días de entrega de almacén: 1 = lunes ... 7 = domingo
  const supplyDays = Array.isArray(body.supplyDays) ? [...new Set(body.supplyDays.map(Number))].sort() : [1];
  if (!supplyDays.length || supplyDays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
    return { error: 'Elige al menos un día de entrega' };
  }
  return { data: { name, openBy, lat, lng, radius, leaderId, baristaIds, supplyDays } };
}

function storeOut(ctx, s) {
  return {
    id: s.id,
    name: s.name,
    openBy: s.openBy,
    lat: s.lat ?? null,
    lng: s.lng ?? null,
    radius: s.radius ?? DEFAULT_RADIUS,
    leaderId: s.leaderId,
    leader: ctx.users.find((u) => u.id === s.leaderId)?.name || null,
    baristaIds: s.baristaIds,
    supplyDays: s.supplyDays || [1],
    baristas: s.baristaIds.map((id) => ctx.users.find((u) => u.id === id)).filter(Boolean).map((u) => ({ id: u.id, name: u.name })),
  };
}

function userOut(ctx, u) {
  const store = storeOfUser(ctx, u.id);
  return { ...pub(u), storeId: store?.id || null, storeName: store?.name || null };
}

// ---------- Middlewares ----------
const auth = wrap(async (req, res, next) => {
  const token = bearer(req);
  const user = token ? await getSessionUser(token) : null;
  if (!user) return res.status(401).json({ error: 'Inicia sesión para continuar' });
  req.user = pub(user);
  req.token = token;
  next();
});

const requireRoles = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'No tienes permiso para esto' });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED_MIME[file.mimetype] !== undefined),
});

// Ruta relativa de la foto en el almacenamiento: fecha/tienda/archivo
function newPhotoPath(date, storeId, mimetype, prefix = '') {
  const id = uid();
  return { id, relPath: `${date}/${storeId}/${prefix}${id}${ALLOWED_MIME[mimetype]}` };
}

// ---------- App ----------
const app = express();
app.use(express.json({ limit: '100kb' }));
// Medición de latencia: Server-Timing en cada respuesta de la API y registro de las lentas
app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) return next();
  const store = { queries: 0, dbMs: 0 };
  const start = performance.now();
  timing.run(store, () => {
    const origWriteHead = res.writeHead;
    res.writeHead = function (...args) {
      const total = performance.now() - start;
      const dur = (n) => n.toFixed(1);
      res.setHeader('Server-Timing', `db;dur=${dur(store.dbMs)}, total;dur=${dur(total)}, queries;desc="${store.queries}"`);
      if (total > 400) console.warn(`lenta ${req.method} ${req.path} total=${dur(total)}ms db=${dur(store.dbMs)}ms queries=${store.queries}`);
      return origWriteHead.apply(this, args);
    };
    next();
  });
});
app.use(wrap(async (req, res, next) => {
  await ensureBootstrap();
  next();
}));

// Páginas (en Vercel las sirve el CDN desde public/; aquí quedan como respaldo para local)
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'landing.html')));
app.get('/app', (req, res) => res.redirect('/login'));
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get('/tienda', (req, res) => res.redirect('/mitienda?tab=apertura'));
app.get('/mitienda', (req, res) => res.sendFile(path.join(__dirname, 'public', 'mitienda.html')));
app.get('/comercial', (req, res) => res.sendFile(path.join(__dirname, 'public', 'comercial.html')));
app.get('/logistica', (req, res) => res.redirect(301, '/avisos'));
app.get('/tiendas/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'store-detail.html')));
app.get('/operaciones', (req, res) => res.sendFile(path.join(__dirname, 'public', 'operaciones.html')));
app.get('/avisos', (req, res) => res.sendFile(path.join(__dirname, 'public', 'avisos.html')));
app.get('/calidad', (req, res) => res.redirect('/checklists?tab=ejecutar&template=calidad-tienda'));
app.get('/landing', (req, res) => res.sendFile(path.join(__dirname, 'public', 'landing.html')));
app.get('/documentos', (req, res) => res.sendFile(path.join(__dirname, 'public', 'documentos.html')));
app.get('/checklists', (req, res) => res.sendFile(path.join(__dirname, 'public', 'checklists.html')));
app.get('/configuracion', (req, res) => res.sendFile(path.join(__dirname, 'public', 'configuracion.html')));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
if (storageMode === 'local') app.use('/uploads', express.static(LOCAL_UPLOADS_DIR));

app.get('/api/config', (req, res) => {
  res.json({
    moments: MOMENTS,
    momentOrder: MOMENT_ORDER,
    timezone: TIMEZONE,
    statusLabel: STATUS_LABEL,
    roleLabel: ROLE_LABEL,
  });
});

// ---------- Sesión ----------
app.post('/api/login', wrap(async (req, res) => {
  const username = cleanText(req.body.username, 60).toLowerCase();
  const pin = String(req.body.pin ?? '');
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const user = ctx.users.find((u) => u.username.toLowerCase() === username && u.active);
  if (!user || !verifyPin(user, pin)) return res.status(401).json({ error: 'Usuario o PIN incorrecto' });

  const token = crypto.randomBytes(32).toString('hex');
  await createSession(token, user.id);
  res.json({ token, user: pub(user) });
}));

app.post('/api/logout', wrap(async (req, res) => {
  const token = bearer(req);
  if (token) await deleteSession(token);
  res.json({ ok: true });
}));

app.get('/api/me', auth, wrap(async (req, res) => {
  const store = await findStoreForUser(req.user.id);
  res.json({ user: req.user, store });
}));

// ---------- Usuarios (admin) ----------
app.get('/api/users', auth, requireRoles('admin'), wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.json({ users: ctx.users.map((u) => userOut(ctx, u)) });
}));

app.post('/api/users', auth, requireRoles('admin'), wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const name = cleanText(req.body.name, 60);
  const username = cleanText(req.body.username, 30).toLowerCase();
  const role = req.body.role;
  const pin = String(req.body.pin ?? '');
  if (name.length < 2) return res.status(400).json({ error: 'El nombre es obligatorio' });
  if (!USERNAME_RE.test(username)) return res.status(400).json({ error: 'Usuario: 3–30 letras, números, punto, guion o guion bajo' });
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Rol no válido' });
  if (!PIN_RE.test(pin)) return res.status(400).json({ error: 'El PIN debe tener de 4 a 6 números' });
  if (ctx.users.some((u) => u.username.toLowerCase() === username)) return res.status(409).json({ error: 'Ese usuario ya existe' });

  const user = { id: uid(), name, username, role, active: true, ...hashPin(pin) };
  await insertUser(user);
  await insertEvents([{ type: 'user.created', userId: req.user.id, userName: req.user.name, detail: { name, role, createdUserId: user.id } }]);
  res.status(201).json({ user: { ...pub(user), storeId: null, storeName: null } });
}));

app.patch('/api/users/:id', auth, requireRoles('admin'), wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const user = ctx.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  const b = req.body;
  const patch = {};

  if (b.name !== undefined) {
    const name = cleanText(b.name, 60);
    if (name.length < 2) return res.status(400).json({ error: 'El nombre es obligatorio' });
    patch.name = name;
  }
  if (b.role !== undefined) {
    if (!ROLES.includes(b.role)) return res.status(400).json({ error: 'Rol no válido' });
    patch.role = b.role;
  }
  if (b.pin) {
    const pin = String(b.pin);
    if (!PIN_RE.test(pin)) return res.status(400).json({ error: 'El PIN debe tener de 4 a 6 números' });
    Object.assign(patch, hashPin(pin));
    await deleteSessionsForUser(user.id);
  }
  if (b.active !== undefined) {
    if (user.id === req.user.id && !b.active) return res.status(400).json({ error: 'No puedes desactivar tu propio usuario' });
    patch.active = !!b.active;
    if (!patch.active) await deleteSessionsForUser(user.id);
  }
  await updateUser(user.id, patch);

  const fresh = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.json({ user: userOut(fresh, fresh.users.find((u) => u.id === user.id)) });
}));

// ---------- Tiendas ----------
app.get('/api/stores', auth, requireRoles('admin', 'administrativo'), wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.json({ stores: ctx.stores.map((s) => storeOut(ctx, s)) });
}));

app.post('/api/stores', auth, requireRoles('admin'), wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const v = validateStoreInput(ctx, req.body, null);
  if (v.error) return res.status(400).json({ error: v.error });
  const store = { id: `tienda-${uid().slice(0, 8)}`, ...v.data };
  await insertStore(store);
  await ensureStoreDocuments(store.id);
  await insertEvents([{ type: 'store.created', storeId: store.id, userId: req.user.id, userName: req.user.name, detail: { name: store.name } }]);
  const fresh = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.status(201).json({ store: storeOut(fresh, fresh.stores.find((s) => s.id === store.id)) });
}));

app.get('/api/logistics/stores', auth, requireRoles('admin', 'administrativo', 'tostaduria'), wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.json({ stores: ctx.stores.map((s) => ({ id: s.id, name: s.name, supplyDays: s.supplyDays || [1] })) });
}));

app.patch('/api/logistics/stores/:id/supply-days', auth, requireRoles('admin', 'tostaduria'), wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const store = ctx.stores.find((s) => s.id === req.params.id);
  if (!store) return res.status(404).json({ error: 'Tienda no encontrada' });
  const v = validateStoreInput(ctx, { ...store, supplyDays: req.body.supplyDays }, store.id);
  if (v.error) return res.status(400).json({ error: v.error });
  await setSupplyDays(store.id, v.data.supplyDays);
  await insertEvents([{ type: 'store.supply_days', storeId: store.id, userId: req.user.id, userName: req.user.name, detail: { supplyDays: v.data.supplyDays } }]);
  res.json({ ok: true, supplyDays: v.data.supplyDays });
}));

app.patch('/api/stores/:id', auth, requireRoles('admin'), wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const store = ctx.stores.find((s) => s.id === req.params.id);
  if (!store) return res.status(404).json({ error: 'Tienda no encontrada' });
  const b = req.body;
  const merged = {
    name: b.name ?? store.name,
    openBy: b.openBy ?? store.openBy,
    lat: b.lat !== undefined ? b.lat : store.lat,
    lng: b.lng !== undefined ? b.lng : store.lng,
    radius: b.radius ?? store.radius ?? DEFAULT_RADIUS,
    leaderId: b.leaderId !== undefined ? b.leaderId : store.leaderId,
    baristaIds: b.baristaIds ?? store.baristaIds,
    supplyDays: b.supplyDays ?? store.supplyDays,
  };
  const v = validateStoreInput(ctx, merged, store.id);
  if (v.error) return res.status(400).json({ error: v.error });
  await updateStore(store.id, v.data);
  await insertEvents([{ type: 'store.updated', storeId: store.id, userId: req.user.id, userName: req.user.name, detail: v.data }]);
  const fresh = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.json({ store: storeOut(fresh, fresh.stores.find((s) => s.id === store.id)) });
}));

// ---------- Vista del día (admin y administrativo) ----------
app.get('/api/overview', auth, requireRoles('admin', 'administrativo'), wrap(async (req, res) => {
  const { today, hhmm } = lima();
  const date = validDate(req.query.date, today);
  const ctx = await loadContext({ from: date, to: date });
  const idx = buildIndex(ctx.events);
  const stores = ctx.stores.map((s) => storeDayView(ctx, idx, s, date, today, hhmm));

  const count = (fn) => stores.filter(fn).length;
  res.json(await attachPhotoUrls({
    date,
    today,
    now: hhmm,
    stores,
    summary: {
      total: stores.length,
      approved: count((s) => s.status === 'approved'),
      awaiting: count((s) => s.status === 'awaiting'),
      rejected: count((s) => s.status === 'rejected'),
      late: count((s) => s.status === 'late'),
      notOpened: count((s) => s.status === 'not_opened'),
      middayDone: count((s) => s.moments.midday.state === 'complete'),
      closingDone: count((s) => s.moments.closing.state === 'complete'),
      presentNow: stores.reduce((n, s) => n + s.presence.present, 0),
      expectedStaff: stores.reduce((n, s) => n + s.presence.total, 0),
    },
  }));
}));

// Detalle de una tienda en un día
app.get('/api/stores/:id/checks', auth, wrap(async (req, res) => {
  const { today, hhmm } = lima();
  const date = validDate(req.query.date, today);
  const ctx = await loadContext({ from: date, to: date });
  const store = ctx.stores.find((s) => s.id === req.params.id);
  if (!store) return res.status(404).json({ error: 'Tienda no encontrada' });
  if (!canAccessStore(ctx, req.user, store.id)) return res.status(403).json({ error: 'Esta tienda no es tuya' });

  const idx = buildIndex(ctx.events);
  const view = storeDayView(ctx, idx, store, date, today, hhmm);
  const moments = {};
  for (const m of MOMENT_ORDER) {
    moments[m] = { ...view.moments[m], items: itemsView(getCheck(ctx, date, store.id, m), m) };
  }
  res.json(await attachPhotoUrls({ ...view, moments, date, today, now: hhmm }));
}));

// Marcar punto de tipo "check"
app.put('/api/stores/:id/items/:moment/:itemId', auth, wrap(async (req, res) => {
  const { id, moment: m, itemId } = req.params;
  const item = MOMENTS[m]?.items.find((i) => i.id === itemId);
  const { today } = lima();
  const date = validDate(req.body.date, today);
  const ctx = await loadContext({ from: date, to: date });
  if (!ctx.stores.some((s) => s.id === id)) return res.status(404).json({ error: 'Tienda no encontrada' });
  if (!canAccessStore(ctx, req.user, id)) return res.status(403).json({ error: 'Esta tienda no es tuya' });
  if (!item) return res.status(404).json({ error: 'Punto no encontrado' });
  if (item.type !== 'check') return res.status(400).json({ error: 'Este punto se completa con foto' });

  const done = !!req.body.done;
  const note = cleanText(req.body.note, 500);
  const actor = req.user;
  await applyChange(actor, {
    date,
    storeId: id,
    m,
    type: 'item.checked',
    detail: { itemId, label: item.label, done, note },
    mutate: (check) => {
      check.items[itemId] = { done, by: actor.name, note, at: new Date().toISOString() };
    },
  });
  res.json({ ok: true });
}));

// Subir foto de un punto
app.post('/api/stores/:id/photos/:moment/:itemId', auth, upload.single('photo'), wrap(async (req, res) => {
  const { id, moment: m, itemId } = req.params;
  const item = MOMENTS[m]?.items.find((i) => i.id === itemId);
  if (!req.file) return res.status(400).json({ error: 'Formato de imagen no válido' });

  const { today } = lima();
  const date = validDate(req.body.date, today);
  const ctx = await loadContext({ from: date, to: date });
  if (!ctx.stores.some((s) => s.id === id) || !item) return res.status(404).json({ error: 'Tienda o punto no encontrado' });
  if (!canAccessStore(ctx, req.user, id)) return res.status(403).json({ error: 'Esta tienda no es tuya' });

  const { id: photoId, relPath } = newPhotoPath(date, id, req.file.mimetype);
  await uploadPhoto(relPath, req.file.buffer, req.file.mimetype);

  const photo = {
    id: photoId,
    itemId,
    file: relPath,
    by: req.user.name,
    caption: cleanText(req.body.caption, 200),
    at: new Date().toISOString(),
  };
  await applyChange(req.user, {
    date,
    storeId: id,
    m,
    type: 'photo.added',
    detail: { itemId, label: item.label, photoId },
    mutate: (check) => check.photos.push(photo),
  });
  res.status(201).json(await attachPhotoUrls({ ok: true, photo: { ...photo } }));
}));

// Eliminar foto de un punto
app.delete('/api/stores/:id/photos/:moment/:photoId', auth, wrap(async (req, res) => {
  const { id, moment: m, photoId } = req.params;
  const date = validDate(req.query.date, lima().today);
  const ctx = await loadContext({ from: date, to: date });
  if (!canAccessStore(ctx, req.user, id)) return res.status(403).json({ error: 'Esta tienda no es tuya' });

  const existing = (await getCheckRow(date, id, m)).photos.find((p) => p.id === photoId);
  if (!existing) return res.status(404).json({ error: 'Foto no encontrada' });

  await applyChange(req.user, {
    date,
    storeId: id,
    m,
    type: 'photo.deleted',
    detail: { photoId, itemId: existing.itemId },
    mutate: (check) => {
      check.photos = check.photos.filter((p) => p.id !== photoId);
    },
  });
  await removePhoto(existing.file);
  res.json({ ok: true });
}));

// Entrada y salida del personal.
// Entrada: se verifica por ubicación (dentro del radio de la tienda). Si no hay ubicación o está fuera,
// se pide una foto de la entrada, que queda como respaldo.
app.post('/api/stores/:id/presence', auth, upload.single('photo'), wrap(async (req, res) => {
  const { today } = lima();
  const ctx = await loadContext({ from: today, to: today });
  const store = ctx.stores.find((s) => s.id === req.params.id);
  if (!store) return res.status(404).json({ error: 'Tienda no encontrada' });
  if (!membersOf(ctx, store).some((u) => u.id === req.user.id)) {
    return res.status(403).json({ error: 'Solo el personal asignado a esta tienda puede marcar entrada' });
  }

  if (req.body.type === 'out') {
    await insertEvents([{ type: 'presence.out', date: today, storeId: store.id, userId: req.user.id, userName: req.user.name }]);
    return res.json({ ok: true });
  }

  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  const accuracy = Number(req.body.accuracy);
  const hasGeo = req.body.lat !== undefined && req.body.lat !== '' && Number.isFinite(lat) && Number.isFinite(lng);
  const hasStoreGeo = store.lat != null && store.lng != null;
  const distance = hasGeo && hasStoreGeo ? Math.round(distanceMeters(lat, lng, store.lat, store.lng)) : null;
  const inRange = distance !== null && distance <= (store.radius ?? DEFAULT_RADIUS);

  if (!inRange && !req.file) {
    const error = distance === null
      ? 'No pudimos verificar tu ubicación. Toma una foto de la entrada.'
      : `Estás a ${distance} m de la tienda. Toma una foto de la entrada para registrarla.`;
    return res.status(422).json({ code: 'NEED_PHOTO', error, distance });
  }

  let photoPath = null;
  if (req.file) {
    const p = newPhotoPath(today, store.id, req.file.mimetype, 'entrada-');
    await uploadPhoto(p.relPath, req.file.buffer, req.file.mimetype);
    photoPath = p.relPath;
  }

  const method = inRange ? 'ubicación' : 'foto';
  await insertEvents([{
    type: 'presence.in',
    date: today,
    storeId: store.id,
    userId: req.user.id,
    userName: req.user.name,
    detail: {
      method,
      distance,
      accuracy: Number.isFinite(accuracy) ? Math.round(accuracy) : null,
      photoPath,
    },
  }]);
  res.json({ ok: true, method, distance });
}));

// Aprobación de la apertura: solo el rol administrativo
app.post('/api/stores/:id/approval', auth, requireRoles('administrativo'), wrap(async (req, res) => {
  const { today } = lima();
  const date = validDate(req.body.date, today);
  const ctx = await loadContext({ from: date, to: date });
  const store = ctx.stores.find((s) => s.id === req.params.id);
  if (!store) return res.status(404).json({ error: 'Tienda no encontrada' });

  if (!momentComplete(await getCheckRow(date, store.id, 'opening'), 'opening')) {
    return res.status(409).json({ error: 'La apertura aún no está completa' });
  }

  const decision = req.body.decision;
  if (decision !== 'approve' && decision !== 'reject') return res.status(400).json({ error: 'Decisión no válida' });
  const note = cleanText(req.body.note, 500);
  if (decision === 'reject' && !note) return res.status(400).json({ error: 'Explica el motivo del rechazo' });

  const status = decision === 'approve' ? 'approved' : 'rejected';
  await saveApproval(date, store.id, {
    status,
    by: req.user.id,
    byName: req.user.name,
    role: req.user.role,
    at: new Date().toISOString(),
    note,
  });
  await insertEvents([{
    type: status === 'approved' ? 'approval.approved' : 'approval.rejected',
    date,
    storeId: store.id,
    moment: 'opening',
    userId: req.user.id,
    userName: req.user.name,
    detail: { note, role: req.user.role },
  }]);
  res.json({ ok: true, status });
}));

// ---------- Reportes de apertura (basados en eventos) ----------
function openingRows(ctx, idx, today, nowHhmm, month) {
  const [y, mo] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const rows = [];
  for (let d = 1; d <= lastDay; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    if (date > today) break;
    for (const store of ctx.stores) {
      const moments = { opening: momentSummary(getCheck(ctx, date, store.id, 'opening'), 'opening', store.openBy, date, today, nowHhmm) };
      const { status, approval } = openingState(ctx, store, date, moments.opening);
      const openedIso = idx.completed.get(`${date}|${store.id}|opening`) || null;
      const openedAt = openedIso ? hhmmOf(openedIso) : '';
      const arrivals = membersOf(ctx, store)
        .map((u) => ({ u, e: idx.firstIn.get(`${date}|${store.id}|${u.id}`) }))
        .filter((x) => x.e)
        .sort((a, b) => (a.e.at < b.e.at ? -1 : 1));
      const first = arrivals[0];
      rows.push({
        date,
        storeId: store.id,
        store: store.name,
        openBy: store.openBy,
        openedAt,
        onTime: openedAt ? openedAt <= store.openBy : null,
        statusKey: status,
        status: ORDER_STATUS_LABEL[status],
        approvedBy: approval?.byName || '',
        approvedRole: approval ? ROLE_LABEL[approval.role] || '' : '',
        approvedAt: approval ? hhmmOf(approval.at) : '',
        firstArrival: first ? hhmmOf(first.e.at) : '',
        firstArrivalBy: first ? first.u.name : '',
        firstArrivalMethod: first ? first.e.method || '' : '',
      });
    }
  }
  return rows;
}

app.get('/api/reports/openings', auth, requireRoles('admin', 'administrativo'), wrap(async (req, res) => {
  const { today, hhmm } = lima();
  const month = MONTH_RE.test(req.query.month || '') ? req.query.month : today.slice(0, 7);
  const [y, mo] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const ctx = await loadContext({ from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` });
  const idx = buildIndex(ctx.events);
  const rows = openingRows(ctx, idx, today, hhmm, month);

  const perStore = ctx.stores.map((store) => {
    const rs = rows.filter((r) => r.storeId === store.id);
    const opened = rs.filter((r) => r.openedAt);
    const onTime = opened.filter((r) => r.onTime);
    const approved = rs.filter((r) => r.statusKey === 'approved');
    return {
      store: store.name,
      days: rs.length,
      opened: opened.length,
      onTime: onTime.length,
      approved: approved.length,
      pctOnTime: opened.length ? Math.round((onTime.length / opened.length) * 100) : null,
      pctApproved: rs.length ? Math.round((approved.length / rs.length) * 100) : null,
    };
  });

  if (req.query.format === 'csv') {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'Fecha', 'Tienda', 'Hora de apertura', 'Abrió', 'A tiempo', 'Estado',
      'Aprobada por', 'Rol que aprobó', 'Hora de aprobación',
      'Primera llegada', 'Quién llegó primero', 'Cómo se verificó la llegada',
    ];
    const lines = rows.map((r) => [
      r.date, r.store, r.openBy, r.openedAt,
      r.onTime === null ? '' : r.onTime ? 'Sí' : 'No',
      r.status, r.approvedBy, r.approvedRole, r.approvedAt,
      r.firstArrival, r.firstArrivalBy, r.firstArrivalMethod,
    ].map(esc).join(','));
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="aperturas-${month}.csv"`);
    return res.send('﻿' + [header.map(esc).join(','), ...lines].join('\n'));
  }

  res.json({ month, rows: rows.map(({ storeId, statusKey, ...r }) => r), perStore });
}));

// Historial de eventos de una tienda (auditoría)
app.get('/api/stores/:id/events', auth, requireRoles('admin', 'administrativo'), wrap(async (req, res) => {
  res.json({ events: await listStoreEvents(req.params.id) });
}));

// ---------- Comercial (CRM, pedidos B2B y resumen) ----------
const COMERCIAL = requireRoles('admin', 'administrativo', 'comercial');
const ORDER_STATUSES = ['pendiente', 'preparando', 'en_ruta', 'entregado', 'cancelado'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDER_STATUS_LABEL = { pendiente: 'Pendiente', preparando: 'Preparando', en_ruta: 'En ruta', entregado: 'Entregado', cancelado: 'Cancelado' };
const normName = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

const optDate = (v) => (v ? (DATE_RE.test(String(v)) ? String(v) : 'bad') : null);
const sum = (list, fn) => list.reduce((n, x) => n + fn(x), 0);

// Acepta líneas como "2 x Café de especialidad 1kg @ 65" y calcula el total en el servidor
function parseOrderItems(raw) {
  const lines = Array.isArray(raw) ? raw : String(raw || '').split('\n');
  const items = [];
  for (const line of lines) {
    if (typeof line === 'object' && line) {
      const qty = Number(line.qty);
      const unitPrice = Number(line.unitPrice ?? line.unit_price);
      const product = cleanText(line.product, 120);
      if (!product || !Number.isInteger(qty) || qty < 1 || !Number.isFinite(unitPrice) || unitPrice < 0) return { error: 'Revisa los productos del pedido' };
      items.push({ product, qty, unitPrice });
      continue;
    }
    const text = String(line).trim();
    if (!text) continue;
    const m = text.match(/^(\d+)\s*x\s*(.+?)\s*@\s*(\d+(?:[.,]\d+)?)$/i);
    if (!m) return { error: `Línea no válida: "${text}". Usa el formato: 2 x Producto @ 65` };
    items.push({ product: cleanText(m[2], 120), qty: Number(m[1]), unitPrice: Number(m[3].replace(',', '.')) });
  }
  if (!items.length) return { error: 'El pedido necesita al menos un producto' };
  const total = Math.round(sum(items, (i) => i.qty * i.unitPrice) * 100) / 100;
  return { items, total };
}

app.get('/api/comercial/summary', auth, COMERCIAL, wrap(async (req, res) => {
  const { today } = lima();
  const month = today.slice(0, 7);
  const [opps, orders, contacts, stageList] = await Promise.all([listOpportunities(), listOrders({ source: 'b2b' }), listContacts(), listStages()]);
  const openIds = stageList.filter((st) => st.kind === 'open').map((st) => st.id);
  const wonIds = stageList.filter((st) => st.kind === 'won').map((st) => st.id);
  const lostIds = stageList.filter((st) => st.kind === 'lost').map((st) => st.id);
  const contactName = new Map(contacts.map((c) => [c.id, c.name]));
  const oppView = (o) => ({ id: o.id, title: o.title, contact: contactName.get(o.contactId) || '', stage: o.stage, nextAction: o.nextAction, nextActionDate: o.nextActionDate, estimatedValue: o.estimatedValue, probability: o.probability });

  const open = opps.filter((o) => openIds.includes(o.stage));
  const weighted = (list) => sum(list, (o) => (o.estimatedValue * o.probability) / 100);
  const closeThisMonth = open.filter((o) => o.expectedClose && o.expectedClose.startsWith(month));
  const won = opps.filter((o) => wonIds.includes(o.stage) && o.updatedAt.slice(0, 7) === month);

  const openOrders = orders.filter((o) => !['entregado', 'cancelado'].includes(o.status));
  const delivered = orders.filter((o) => o.status === 'entregado' && (o.deliveredAt || '').slice(0, 7) === month);
  const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, orders.filter((o) => o.status === s).length]));

  res.json(await attachPhotoUrls({
    today,
    month,
    pipeline: {
      openCount: open.length,
      openValue: sum(open, (o) => o.estimatedValue),
      weightedValue: weighted(open),
      closeThisMonth: { count: closeThisMonth.length, value: sum(closeThisMonth, (o) => o.estimatedValue), weighted: weighted(closeThisMonth) },
      wonThisMonth: { count: won.length, value: sum(won, (o) => o.estimatedValue) },
      lostCount: opps.filter((o) => lostIds.includes(o.stage)).length,
    },
    byStage: stageList.map((st) => {
      const list = opps.filter((o) => o.stage === st.id);
      return { stage: st.id, label: st.label, kind: st.kind, color: st.color, count: list.length, value: sum(list, (o) => o.estimatedValue) };
    }),
    crm: {
      contacts: contacts.length,
      newContactsThisMonth: contacts.filter((c) => c.createdAt.slice(0, 7) === month).length,
      overdue: open.filter((o) => o.nextActionDate && o.nextActionDate < today).map(oppView),
      dueToday: open.filter((o) => o.nextActionDate === today).map(oppView),
    },
    orders: {
      openCount: openOrders.length,
      byStatus,
      today: orders.filter((o) => o.deliveryDate === today && o.status !== 'cancelado'),
      late: openOrders.filter((o) => o.deliveryDate && o.deliveryDate < today),
      deliveredThisMonth: { count: delivered.length, value: sum(delivered, (o) => o.total) },
    },
  }));
}));

// CRM: contactos
app.get('/api/comercial/contacts', auth, COMERCIAL, wrap(async (req, res) => {
  res.json({ contacts: await listContacts() });
}));

function contactFields(b, existing = {}) {
  const name = b.name !== undefined ? cleanText(b.name, 80) : existing.name;
  if (!name || name.length < 2) return { error: 'El nombre del contacto es obligatorio' };
  const email = b.email !== undefined ? cleanText(b.email, 120) : existing.email || '';
  if (email && !EMAIL_RE.test(email)) return { error: 'Correo no válido' };
  const tags = b.tags !== undefined
    ? (Array.isArray(b.tags) ? b.tags : String(b.tags).split(',')).map((t) => cleanText(t, 30)).filter(Boolean).slice(0, 10)
    : existing.tags || [];
  return {
    data: {
      name,
      company: b.company !== undefined ? cleanText(b.company, 120) : existing.company || '',
      roleTitle: b.roleTitle !== undefined ? cleanText(b.roleTitle, 80) : existing.roleTitle || '',
      phone: b.phone !== undefined ? cleanText(b.phone, 30) : existing.phone || '',
      email,
      source: b.source !== undefined ? cleanText(b.source, 40) : existing.source || '',
      tags,
      notes: b.notes !== undefined ? cleanText(b.notes, 2000) : existing.notes || '',
    },
  };
}

app.post('/api/comercial/contacts', auth, COMERCIAL, wrap(async (req, res) => {
  const v = contactFields(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  const contact = { id: uid(), ...v.data, createdBy: req.user.id };
  await insertContact(contact);
  await insertEvents([{ type: 'comercial.contact.created', userId: req.user.id, userName: req.user.name, detail: { id: contact.id, name: contact.name } }]);
  res.status(201).json({ ok: true, id: contact.id });
}));

app.patch('/api/comercial/contacts/:id', auth, COMERCIAL, wrap(async (req, res) => {
  const current = (await listContacts()).find((c) => c.id === req.params.id);
  if (!current) return res.status(404).json({ error: 'Contacto no encontrado' });
  const v = contactFields(req.body, current);
  if (v.error) return res.status(400).json({ error: v.error });
  await updateContact(current.id, v.data);
  await insertEvents([{ type: 'comercial.contact.updated', userId: req.user.id, userName: req.user.name, detail: { id: current.id } }]);
  res.json({ ok: true });
}));

// CRM: oportunidades (eventos y ventas)
app.get('/api/comercial/opportunities', auth, COMERCIAL, wrap(async (req, res) => {
  res.json({ opportunities: await listOpportunities() });
}));

function oppFields(b, existing = {}, cfg = { stageIds: [], fields: [] }) {
  const title = b.title !== undefined ? cleanText(b.title, 120) : existing.title;
  if (!title || title.length < 2) return { error: 'El título de la oportunidad es obligatorio' };
  const stage = b.stage !== undefined ? b.stage : existing.stage || 'lead';
  if (!cfg.stageIds.includes(stage)) return { error: 'Etapa no válida' };
  const estimatedValue = b.estimatedValue !== undefined ? Number(b.estimatedValue) : existing.estimatedValue ?? 0;
  if (!Number.isFinite(estimatedValue) || estimatedValue < 0) return { error: 'El valor estimado no es válido' };
  const probability = b.probability !== undefined ? Number(b.probability) : existing.probability ?? 20;
  if (!Number.isInteger(probability) || probability < 0 || probability > 100) return { error: 'La probabilidad debe estar entre 0 y 100' };
  const dates = {};
  for (const k of ['eventDate', 'expectedClose', 'nextActionDate']) {
    const value = b[k] !== undefined ? optDate(b[k]) : existing[k] ?? null;
    if (value === 'bad') return { error: 'Las fechas deben tener formato AAAA-MM-DD' };
    dates[k] = value;
  }
  const extraIn = b.extra && typeof b.extra === 'object' ? b.extra : {};
  const extra = { ...(existing.extra || {}) };
  for (const f of cfg.fields) {
    if (!(f.key in extraIn)) continue;
    const raw = extraIn[f.key];
    if (raw === '' || raw === null || raw === undefined) {
      delete extra[f.key];
      continue;
    }
    if (f.type === 'number') {
      const n = Number(raw);
      if (!Number.isFinite(n)) return { error: `${f.label}: número no válido` };
      extra[f.key] = n;
    } else if (f.type === 'date') {
      if (!DATE_RE.test(String(raw))) return { error: `${f.label}: fecha no válida` };
      extra[f.key] = String(raw);
    } else if (f.type === 'select') {
      if (!f.options.includes(String(raw))) return { error: `${f.label}: opción no válida` };
      extra[f.key] = String(raw);
    } else {
      extra[f.key] = cleanText(raw, 300);
    }
  }
  return {
    data: {
      title,
      contactId: b.contactId !== undefined ? b.contactId || null : existing.contactId || null,
      eventName: b.eventName !== undefined ? cleanText(b.eventName, 120) : existing.eventName || '',
      eventDate: dates.eventDate,
      stage,
      estimatedValue,
      probability,
      expectedClose: dates.expectedClose,
      nextAction: b.nextAction !== undefined ? cleanText(b.nextAction, 200) : existing.nextAction || '',
      nextActionDate: dates.nextActionDate,
      notes: b.notes !== undefined ? cleanText(b.notes, 2000) : existing.notes || '',
      extra,
    },
  };
}

app.post('/api/comercial/opportunities', auth, COMERCIAL, wrap(async (req, res) => {
  const v = oppFields(req.body, {}, await crmConfig());
  if (v.error) return res.status(400).json({ error: v.error });
  const opp = { id: uid(), ...v.data, ownerId: req.user.id };
  await insertOpportunity(opp);
  await insertEvents([{ type: 'comercial.opportunity.created', userId: req.user.id, userName: req.user.name, detail: { id: opp.id, title: opp.title, stage: opp.stage } }]);
  res.status(201).json({ ok: true, id: opp.id });
}));

app.patch('/api/comercial/opportunities/:id', auth, COMERCIAL, wrap(async (req, res) => {
  const current = await getOpportunity(req.params.id);
  if (!current) return res.status(404).json({ error: 'Oportunidad no encontrada' });
  const v = oppFields(req.body, current, await crmConfig());
  if (v.error) return res.status(400).json({ error: v.error });
  await updateOpportunity(current.id, v.data);
  const stageChanged = v.data.stage !== current.stage;
  await insertEvents([{
    type: stageChanged ? 'comercial.opportunity.stage' : 'comercial.opportunity.updated',
    userId: req.user.id,
    userName: req.user.name,
    detail: { id: current.id, from: current.stage, to: v.data.stage },
  }]);
  res.json({ ok: true });
}));

// Pedidos B2B
app.get('/api/comercial/orders', auth, COMERCIAL, wrap(async (req, res) => {
  res.json(await attachPhotoUrls({ orders: await listOrders({ source: 'b2b' }) }));
}));

function orderFields(b, existing = {}) {
  const customer = b.customer !== undefined ? cleanText(b.customer, 120) : existing.customer;
  if (!customer || customer.length < 2) return { error: 'El cliente es obligatorio' };
  let items = existing.items;
  let total = existing.total;
  if (b.items !== undefined) {
    const parsed = parseOrderItems(b.items);
    if (parsed.error) return { error: parsed.error };
    items = parsed.items;
    total = parsed.total;
  }
  const deliveryDate = b.deliveryDate !== undefined ? optDate(b.deliveryDate) : existing.deliveryDate ?? null;
  if (deliveryDate === 'bad') return { error: 'La fecha de entrega debe tener formato AAAA-MM-DD' };
  const status = b.status !== undefined ? b.status : existing.status || 'pendiente';
  if (!ORDER_STATUSES.includes(status)) return { error: 'Estado de pedido no válido' };
  return {
    data: {
      customer,
      contactName: b.contactName !== undefined ? cleanText(b.contactName, 120) : existing.contactName || '',
      phone: b.phone !== undefined ? cleanText(b.phone, 30) : existing.phone || '',
      address: b.address !== undefined ? cleanText(b.address, 300) : existing.address || '',
      items,
      total,
      status,
      deliveryDate,
      deliveryWindow: b.deliveryWindow !== undefined ? cleanText(b.deliveryWindow, 40) : existing.deliveryWindow || '',
      assignedTo: b.assignedTo !== undefined ? cleanText(b.assignedTo, 120) : existing.assignedTo || '',
      notes: b.notes !== undefined ? cleanText(b.notes, 2000) : existing.notes || '',
    },
  };
}

app.post('/api/comercial/orders', auth, COMERCIAL, wrap(async (req, res) => {
  const v = orderFields({ ...req.body, status: 'pendiente' });
  if (v.error) return res.status(400).json({ error: v.error });
  const order = { id: uid(), ...v.data, source: 'b2b', createdBy: req.user.id };
  await insertOrder(order);
  await insertNotification({
    audience: ['tostaduria', 'admin'],
    kind: 'b2b.nuevo',
    title: `Nuevo pedido B2B: ${order.customer}`,
    body: `Entrega ${order.deliveryDate || 'por definir'} ${order.deliveryWindow || ''} · S/ ${order.total}`.trim(),
    orderId: order.id,
  });
  await insertEvents([{ type: 'comercial.order.created', userId: req.user.id, userName: req.user.name, detail: { id: order.id, customer: order.customer, total: order.total } }]);
  res.status(201).json({ ok: true, id: order.id });
}));

app.patch('/api/comercial/orders/:id', auth, COMERCIAL, wrap(async (req, res) => {
  const current = await getOrder(req.params.id);
  if (!current || current.source !== 'b2b') return res.status(404).json({ error: 'Pedido no encontrado' });
  const v = orderFields(req.body, current);
  if (v.error) return res.status(400).json({ error: v.error });

  const patch = { ...v.data };
  if (req.body.items !== undefined) patch.total = v.data.total;
  if (v.data.status !== current.status) {
    patch.deliveredAt = v.data.status === 'entregado' ? new Date().toISOString() : null;
  }
  await updateOrder(current.id, patch);
  if (v.data.status !== current.status) {
    await insertEvents([{
      type: 'comercial.order.status',
      userId: req.user.id,
      userName: req.user.name,
      detail: { id: current.id, customer: current.customer, from: current.status, to: v.data.status },
    }]);
    await insertNotification({
      audience: ['tostaduria', 'admin'],
      kind: 'order.status',
      title: `${current.customer}: ${ORDER_STATUS_LABEL[v.data.status]}`,
      body: `Cambió de ${ORDER_STATUS_LABEL[current.status]} a ${ORDER_STATUS_LABEL[v.data.status]}`,
      orderId: current.id,
    });
  }
  res.json({ ok: true });
}));

// Foto de entrega (la toma el repartidor desde el celular)
app.post('/api/comercial/orders/:id/proof', auth, COMERCIAL, upload.single('photo'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Formato de imagen no válido' });
  const order = await getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });

  const id = uid();
  const relPath = `comercial/pedidos/${order.id}/${id}${ALLOWED_MIME[req.file.mimetype]}`;
  await uploadPhoto(relPath, req.file.buffer, req.file.mimetype);
  await updateOrder(order.id, { proof: { file: relPath, at: new Date().toISOString(), by: req.user.name } });
  await insertEvents([{ type: 'comercial.order.proof', userId: req.user.id, userName: req.user.name, detail: { id: order.id, customer: order.customer } }]);
  res.status(201).json({ ok: true });
}));

// ---------- Catálogo de productos ----------
const CATALOG = requireRoles('admin', 'comercial');

app.get('/api/catalog', auth, wrap(async (req, res) => {
  res.json({ types: await listTypes(), products: await listProducts() });
}));

app.post('/api/catalog/types', auth, CATALOG, wrap(async (req, res) => {
  const name = cleanText(req.body.name, 60);
  if (name.length < 2) return res.status(400).json({ error: 'El nombre del tipo es obligatorio' });
  try {
    await insertType({ id: uid(), name, description: cleanText(req.body.description, 200) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Ese tipo ya existe' });
    throw err;
  }
  res.status(201).json({ ok: true });
}));

function productFields(b, existing = {}) {
  const name = b.name !== undefined ? cleanText(b.name, 120) : existing.name;
  if (!name || name.length < 2) return { error: 'El nombre del producto es obligatorio' };
  const price = b.price !== undefined ? Number(b.price) : existing.price ?? 0;
  if (!Number.isFinite(price) || price < 0) return { error: 'El precio no es válido' };
  return {
    data: {
      name,
      sku: b.sku !== undefined ? cleanText(b.sku, 40) : existing.sku || '',
      typeId: b.typeId !== undefined ? b.typeId || null : existing.typeId || null,
      unit: b.unit !== undefined ? cleanText(b.unit, 20) || 'unidad' : existing.unit || 'unidad',
      price,
      active: b.active !== undefined ? !!b.active : existing.active ?? true,
    },
  };
}

app.post('/api/catalog/products', auth, CATALOG, wrap(async (req, res) => {
  const v = productFields(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  const product = { id: uid(), ...v.data };
  await insertProduct(product);
  res.status(201).json({ ok: true, id: product.id });
}));

app.patch('/api/catalog/products/:id', auth, CATALOG, wrap(async (req, res) => {
  const current = (await listProducts()).find((p) => p.id === req.params.id);
  if (!current) return res.status(404).json({ error: 'Producto no encontrado' });
  const v = productFields(req.body, current);
  if (v.error) return res.status(400).json({ error: v.error });
  await updateProduct(current.id, v.data);
  res.json({ ok: true });
}));

// ---------- Pedidos de insumos desde tiendas ----------
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

app.post('/api/stores/:id/supply-orders', auth, wrap(async (req, res) => {
  const { today } = lima();
  const ctx = await loadContext({ from: today, to: today });
  const store = ctx.stores.find((s) => s.id === req.params.id);
  if (!store) return res.status(404).json({ error: 'Tienda no encontrada' });
  const isStaff = membersOf(ctx, store).some((u) => u.id === req.user.id);
  if (!isStaff && req.user.role !== 'admin') return res.status(403).json({ error: 'Solo el personal de la tienda puede pedir insumos' });

  const deliveryDate = optDate(req.body.deliveryDate);
  if (deliveryDate === 'bad') return res.status(400).json({ error: 'La fecha de entrega debe tener formato AAAA-MM-DD' });
  const lines = Array.isArray(req.body.items) ? req.body.items : [];
  if (!lines.length) return res.status(400).json({ error: 'Agrega al menos un producto' });

  const catalog = await listProducts();
  const items = [];
  for (const line of lines) {
    const p = catalog.find((c) => c.id === line.productId && c.active);
    if (!p) return res.status(400).json({ error: 'Hay un producto que ya no está disponible' });
    const qty = Number(line.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) return res.status(400).json({ error: 'La cantidad debe ser entre 1 y 999' });
    items.push({ productId: p.id, product: p.name, qty, unitPrice: p.price });
  }
  const total = Math.round(sum(items, (i) => i.qty * i.unitPrice) * 100) / 100;
  const order = {
    id: uid(),
    source: 'tienda',
    customer: store.name,
    storeId: store.id,
    contactName: req.user.name,
    status: 'pendiente',
    deliveryDate,
    deliveryWindow: cleanText(req.body.deliveryWindow, 40),
    notes: cleanText(req.body.notes, 500),
    items,
    total,
    requestedBy: req.user.id,
    createdBy: req.user.id,
  };
  await insertOrder(order);
  await insertNotification({
    audience: ['tostaduria', 'admin'],
    kind: 'tienda.insumos',
    title: `Pedido de insumos: ${store.name}`,
    body: `${items.length} producto(s) · entrega ${deliveryDate || 'por definir'}`,
    orderId: order.id,
  });
  await insertEvents([{ type: 'order.created', userId: req.user.id, userName: req.user.name, detail: { id: order.id, source: 'tienda', storeId: store.id } }]);
  res.status(201).json({ ok: true, id: order.id });
}));

app.get('/api/stores/:id/supply-orders', auth, wrap(async (req, res) => {
  const { today } = lima();
  const ctx = await loadContext({ from: today, to: today });
  const store = ctx.stores.find((s) => s.id === req.params.id);
  if (!store) return res.status(404).json({ error: 'Tienda no encontrada' });
  const isStaff = membersOf(ctx, store).some((u) => u.id === req.user.id);
  if (!isStaff && !['admin', 'administrativo'].includes(req.user.role)) return res.status(403).json({ error: 'Esta tienda no es tuya' });
  res.json(await attachPhotoUrls({ orders: await listOrders({ source: 'tienda', storeId: store.id }) }));
}));

// ---------- Documentos municipales por tienda ----------
const DOC_VIEW = requireRoles('admin', 'administrativo', 'tostaduria');
const DOC_RENEW = requireRoles('admin');
const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype)),
});

app.get('/api/documentos/resumen', auth, DOC_VIEW, wrap(async (req, res) => {
  const today = lima().today;
  const rows = await documentsSummary(today);
  const count = (code) => rows.filter((r) => r.status.code === code).length;
  res.json({
    today,
    rows,
    counts: { vencido: count('vencido'), por_vencer: count('por_vencer'), sin_documento: count('sin_documento'), sin_fecha: count('sin_fecha'), vigente: count('vigente') },
    types: await listDocTypes(),
  });
}));

app.get('/api/stores/:id/documentos', auth, wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const store = ctx.stores.find((s) => s.id === req.params.id);
  if (!store) return res.status(404).json({ error: 'Tienda no encontrada' });
  if (!canAccessStore(ctx, req.user, store.id) && !['admin', 'administrativo', 'tostaduria'].includes(req.user.role)) return res.status(403).json({ error: 'Esta tienda no es tuya' });
  res.json({ store: { id: store.id, name: store.name }, documents: await storeDocuments(store.id, lima().today), canRenew: req.user.role === 'admin' });
}));

// Renovar: admin, una vez renovado el documento; queda el historial de versiones
app.post('/api/stores/:id/documentos/:docId/renovar', auth, DOC_RENEW, docUpload.single('file'), wrap(async (req, res) => {
  const doc = await getStoreDocument(req.params.docId);
  if (!doc || doc.store_id !== req.params.id) return res.status(404).json({ error: 'Documento no encontrado' });
  const b = req.body;
  const expires = b.expiresOn ? String(b.expiresOn) : null;
  if (expires && !DAY_OK(expires)) return res.status(400).json({ error: 'La fecha de vencimiento debe tener formato AAAA-MM-DD' });
  const issued = b.issuedOn ? String(b.issuedOn) : null;
  if (issued && !DAY_OK(issued)) return res.status(400).json({ error: 'La fecha de emisión debe tener formato AAAA-MM-DD' });
  let filePath = null;
  let fileName = null;
  if (req.file) {
    const ext = req.file.mimetype === 'application/pdf' ? '.pdf' : req.file.mimetype === 'image/png' ? '.png' : '.jpg';
    filePath = `documentos/${doc.store_id}/${doc.doc_type_id}/${crypto.randomUUID()}${ext}`;
    fileName = cleanText(req.file.originalname, 120) || `documento${ext}`;
    await uploadPhoto(filePath, req.file.buffer, req.file.mimetype);
  }
  const version = await renewDocument(
    { id: doc.id, version: doc.version },
    { number: cleanText(b.number, 80), issuer: cleanText(b.issuer, 120), issuedOn: issued, expiresOn: expires, filePath, fileName, byName: req.user.name },
  );
  await insertEvents([{ type: 'documento.renovado', storeId: doc.store_id, userId: req.user.id, userName: req.user.name, detail: { doc: doc.doc_type_id, version, expires } }]);
  res.json({ ok: true, version });
}));

app.get('/api/stores/:id/documentos/:docId/archivo', auth, DOC_VIEW, wrap(async (req, res) => {
  const doc = await getStoreDocument(req.params.docId);
  if (!doc || doc.store_id !== req.params.id || !doc.file_path) return res.status(404).json({ error: 'Este documento no tiene archivo' });
  const urls = await signUrls([doc.file_path]);
  res.redirect(urls.get(doc.file_path));
}));

// Alertas diarias: avisa a admin y administrativo de lo vencido o por vencer. Lo llama Vercel Cron con CRON_SECRET.
app.get('/api/cron/documentos', wrap(async (req, res) => {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'No autorizado' });
  const today = lima().today;
  const rows = (await documentsSummary(today)).filter((r) => ['vencido', 'por_vencer'].includes(r.status.code));
  for (const r of rows) {
    await insertNotification({
      audience: ['admin', 'administrativo'],
      kind: 'documento.vence',
      title: `${r.storeName}: ${r.typeName}`,
      body: r.status.label,
    });
  }
  res.json({ ok: true, avisos: rows.length });
}));

// ---------- Checklists configurables ----------
const CHK_READ = requireRoles('admin', 'administrativo', 'calidad');
const CHK_BUILD = requireRoles('admin', 'administrativo');

app.get('/api/checklists/templates', auth, CHK_READ, wrap(async (req, res) => {
  res.json({ templates: await listTemplates() });
}));

app.get('/api/checklists/templates/:id', auth, CHK_READ, wrap(async (req, res) => {
  const t = await getTemplate(req.params.id);
  if (!t) return res.status(404).json({ error: 'Plantilla no encontrada' });
  res.json({ template: t });
}));

app.post('/api/checklists/templates', auth, CHK_BUILD, wrap(async (req, res) => {
  const name = cleanText(req.body.name, 120);
  if (name.length < 3) return res.status(400).json({ error: 'El nombre de la plantilla es obligatorio' });
  const n = normalizeSchema(req.body.schema);
  if (n.error) return res.status(400).json({ error: n.error });
  const id = uid();
  await insertTemplate({ id, name, description: cleanText(req.body.description, 400), schema: n.schema, createdBy: req.user.name });
  await insertEvents([{ type: 'checklist.template_created', userId: req.user.id, userName: req.user.name, detail: { id, name } }]);
  res.status(201).json({ ok: true, id });
}));

// Editar crea una versión nueva: los registros anteriores conservan la suya
app.put('/api/checklists/templates/:id', auth, CHK_BUILD, wrap(async (req, res) => {
  const t = await getTemplate(req.params.id);
  if (!t) return res.status(404).json({ error: 'Plantilla no encontrada' });
  const n = normalizeSchema(req.body.schema);
  if (n.error) return res.status(400).json({ error: n.error });
  const name = req.body.name !== undefined ? cleanText(req.body.name, 120) : undefined;
  if (name !== undefined && name.length < 3) return res.status(400).json({ error: 'El nombre de la plantilla es obligatorio' });
  const version = await newVersion({ templateId: t.id, schema: n.schema, createdBy: req.user.name, name, description: req.body.description !== undefined ? cleanText(req.body.description, 400) : undefined });
  await insertEvents([{ type: 'checklist.template_updated', userId: req.user.id, userName: req.user.name, detail: { id: t.id, version } }]);
  res.json({ ok: true, version });
}));

app.patch('/api/checklists/templates/:id', auth, CHK_BUILD, wrap(async (req, res) => {
  const t = await getTemplate(req.params.id);
  if (!t) return res.status(404).json({ error: 'Plantilla no encontrada' });
  if (!['activa', 'archivada'].includes(req.body.status)) return res.status(400).json({ error: 'Estado no válido' });
  await setTemplateStatus(t.id, req.body.status);
  res.json({ ok: true });
}));

// Replicar: copia la plantilla (con su versión actual) para adaptarla sin tocar la original
app.post('/api/checklists/templates/:id/duplicar', auth, CHK_BUILD, wrap(async (req, res) => {
  const t = await getTemplate(req.params.id);
  if (!t) return res.status(404).json({ error: 'Plantilla no encontrada' });
  const id = uid();
  const name = `${t.name} (copia)`.slice(0, 120);
  await insertTemplate({ id, name, description: t.description, schema: t.schema, createdBy: req.user.name });
  res.status(201).json({ ok: true, id });
}));

app.get('/api/checklists/stores', auth, CHK_READ, wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.json({ stores: ctx.stores.map((s) => ({ id: s.id, name: s.name })) });
}));

app.post('/api/checklists/runs', auth, CHK_READ, wrap(async (req, res) => {
  const b = req.body;
  const t = await getTemplate(String(b.templateId || ''));
  if (!t) return res.status(400).json({ error: 'Elige una plantilla' });
  if (t.status !== 'activa') return res.status(400).json({ error: 'Esta plantilla está archivada' });
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const store = ctx.stores.find((s) => s.id === b.storeId);
  if (!store) return res.status(400).json({ error: 'Elige una tienda' });
  const day = b.day ? String(b.day) : lima().today;
  if (!DAY_OK(day)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });
  const status = b.status === 'borrador' ? 'borrador' : 'completa';
  const err = validateAnswers(t.schema, b.answers || {}, { complete: status === 'completa' });
  if (err) return res.status(400).json({ error: err });
  const answers = b.answers || {};
  const r = scoreRun(t.schema, answers);
  const run = {
    id: uid(), templateId: t.id, version: t.version, storeId: store.id, day, status, answers,
    percent: r.percent, obtained: r.obtained, applicable: r.applicable, observations: r.observations, criticals: r.criticals,
    notes: cleanText(b.notes, 1000), filledBy: req.user.id, filledByName: req.user.name,
  };
  await insertRun(run);
  await insertEvents([{ type: 'checklist.run', storeId: store.id, date: day, userId: req.user.id, userName: req.user.name, detail: { id: run.id, template: t.name, percent: r.percent, status } }]);
  res.status(201).json({ ok: true, id: run.id, percent: r.percent, observations: r.observations, criticals: r.criticals, status });
}));

// Completar un borrador o corregirlo (mismo esquema de versión)
app.put('/api/checklists/runs/:id', auth, CHK_READ, wrap(async (req, res) => {
  const run = await getRun(req.params.id);
  if (!run) return res.status(404).json({ error: 'Registro no encontrado' });
  if (run.filledBy !== req.user.id && !['admin', 'administrativo'].includes(req.user.role)) return res.status(403).json({ error: 'Solo quien lo llenó puede editarlo' });
  const schema = await getVersion(run.templateId, run.version);
  const status = req.body.status === 'borrador' ? 'borrador' : 'completa';
  const answers = req.body.answers ?? run.answers;
  const err = validateAnswers(schema, answers, { complete: status === 'completa' });
  if (err) return res.status(400).json({ error: err });
  const r = scoreRun(schema, answers);
  await updateRun({ id: run.id, day: req.body.day ? String(req.body.day) : run.day, status, answers, percent: r.percent, obtained: r.obtained, applicable: r.applicable, observations: r.observations, criticals: r.criticals, notes: req.body.notes !== undefined ? cleanText(req.body.notes, 1000) : run.notes });
  res.json({ ok: true, percent: r.percent, status });
}));

app.get('/api/checklists/runs', auth, CHK_READ, wrap(async (req, res) => {
  const from = optDate(req.query.from);
  const to = optDate(req.query.to);
  if (from === 'bad' || to === 'bad') return res.status(400).json({ error: 'Las fechas deben tener formato AAAA-MM-DD' });
  const runs = await listRuns({
    templateId: req.query.template ? String(req.query.template) : undefined,
    storeId: req.query.store ? String(req.query.store) : undefined,
    from: from || undefined, to: to || undefined,
    status: req.query.status ? String(req.query.status) : undefined,
  });
  res.json({ runs: runs.map(({ answers, ...rest }) => rest) });
}));

app.get('/api/checklists/runs/:id', auth, CHK_READ, wrap(async (req, res) => {
  const run = await getRun(req.params.id);
  if (!run) return res.status(404).json({ error: 'Registro no encontrado' });
  const schema = await getVersion(run.templateId, run.version);
  res.json({ run, schema, result: scoreRun(schema, run.answers) });
}));

app.get('/api/checklists/dashboard', auth, CHK_READ, wrap(async (req, res) => {
  const templateId = String(req.query.template || '');
  if (!templateId) return res.status(400).json({ error: 'Elige una plantilla para ver su dashboard' });
  const from = optDate(req.query.from);
  const to = optDate(req.query.to);
  if (from === 'bad' || to === 'bad') return res.status(400).json({ error: 'Las fechas deben tener formato AAAA-MM-DD' });
  res.json(await dashboardFor({ templateId, storeId: req.query.store ? String(req.query.store) : undefined, from: from || undefined, to: to || undefined }));
}));

// ---------- Calidad: auditorías de tienda ----------
const CALIDAD = requireRoles('calidad', 'admin');

app.get('/api/calidad/checklist', auth, CALIDAD, wrap(async (req, res) => {
  res.json({ items: CHECKLIST });
}));

app.get('/api/calidad/stores', auth, CALIDAD, wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.json({ stores: ctx.stores.map((s) => ({ id: s.id, name: s.name })) });
}));

app.get('/api/calidad/audits', auth, CALIDAD, wrap(async (req, res) => {
  const from = optDate(req.query.from);
  const to = optDate(req.query.to);
  if (from === 'bad' || to === 'bad') return res.status(400).json({ error: 'Las fechas deben tener formato AAAA-MM-DD' });
  const storeId = req.query.store ? String(req.query.store) : undefined;
  res.json({ audits: await listAudits({ storeId, from: from || undefined, to: to || undefined }) });
}));

app.post('/api/calidad/audits', auth, CALIDAD, wrap(async (req, res) => {
  const b = req.body;
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  const store = ctx.stores.find((s) => s.id === b.storeId);
  if (!store) return res.status(400).json({ error: 'Elige una tienda' });
  const day = b.day ? String(b.day) : lima().today;
  if (!DAY_OK(day)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });
  const err = validateResults(b.results);
  if (err) return res.status(400).json({ error: err });
  const score = scoreAudit(b.results);
  const audit = {
    id: uid(), storeId: store.id, day, auditorId: req.user.id, auditorName: req.user.name,
    results: b.results, percent: score.percent, observations: score.observations, critical: score.critical,
    notes: cleanText(b.notes, 1000),
  };
  await insertAudit(audit);
  await insertEvents([{ type: 'quality.audit', storeId: store.id, date: day, userId: req.user.id, userName: req.user.name, detail: { id: audit.id, percent: score.percent, observations: score.observations, critical: score.critical } }]);
  res.status(201).json({ ok: true, id: audit.id, percent: score.percent, observations: score.observations, critical: score.critical });
}));

// ---------- Mi tienda: líder y baristas ----------
// El administrador no entra a este módulo: solo el personal de la tienda.
const staffOnly = requireRoles('leader', 'barista');
const leaderOnly = requireRoles('leader');

const myStore = wrap(async (req, res, next) => {
  const store = await findStoreRowForUser(req.user.id);
  if (!store) return res.status(404).json({ error: 'No tienes una tienda asignada' });
  req.store = store;
  next();
});

const staffOut = (u, store) => ({
  id: u.id,
  name: u.name,
  username: u.username,
  role: store.leaderId === u.id ? 'leader' : 'barista',
  active: u.active,
});

app.get('/api/mi-tienda', auth, staffOnly, myStore, wrap(async (req, res) => {
  const store = req.store;
  const { today } = lima();
  const staff = (await listUsersByIds([store.leaderId, ...store.baristaIds].filter(Boolean)))
    .filter((u) => u.active)
    .map((u) => staffOut(u, store));
  const approval = await getApproval(today, store.id);
  res.json({
    store: { id: store.id, name: store.name, openBy: store.openBy },
    role: req.user.role,
    canManage: req.user.role === 'leader',
    today,
    approval: approval ? { status: approval.status, byName: approval.byName, at: approval.at, note: approval.note } : null,
    staff,
  });
}));

app.post('/api/mi-tienda/personal', auth, leaderOnly, myStore, wrap(async (req, res) => {
  const store = req.store;
  const name = cleanText(req.body.name, 60);
  const username = cleanText(req.body.username, 30).toLowerCase();
  const pin = String(req.body.pin ?? '');
  if (name.length < 2) return res.status(400).json({ error: 'El nombre es obligatorio' });
  if (!USERNAME_RE.test(username)) return res.status(400).json({ error: 'Usuario: 3–30 letras, números, punto, guion o guion bajo' });
  if (!PIN_RE.test(pin)) return res.status(400).json({ error: 'El PIN debe tener de 4 a 6 números' });
  if (await findUserByUsername(username)) return res.status(409).json({ error: 'Ese usuario ya existe' });

  const user = { id: uid(), name, username, role: 'barista', active: true, ...hashPin(pin) };
  await insertUser(user);
  await updateStore(store.id, { ...store, baristaIds: [...store.baristaIds, user.id] });
  await insertEvents([{ type: 'staff.added', storeId: store.id, userId: req.user.id, userName: req.user.name, detail: { name, username, createdUserId: user.id } }]);
  res.status(201).json({ user: staffOut(user, store) });
}));

app.patch('/api/mi-tienda/personal/:id', auth, leaderOnly, myStore, wrap(async (req, res) => {
  const store = req.store;
  if (!store.baristaIds.includes(req.params.id)) return res.status(404).json({ error: 'Esa persona no es parte de tu tienda' });
  const [target] = await listUsersByIds([req.params.id]);
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado' });
  const b = req.body;

  if (b.remove === true) {
    // Quitar de la tienda y desactivar: ya no puede entrar
    await updateStore(store.id, { ...store, baristaIds: store.baristaIds.filter((id) => id !== target.id) });
    await updateUser(target.id, { active: false });
    await deleteSessionsForUser(target.id);
    await insertEvents([{ type: 'staff.removed', storeId: store.id, userId: req.user.id, userName: req.user.name, detail: { name: target.name, removedUserId: target.id } }]);
    return res.json({ ok: true });
  }

  const patch = {};
  if (b.name !== undefined) {
    const name = cleanText(b.name, 60);
    if (name.length < 2) return res.status(400).json({ error: 'El nombre es obligatorio' });
    patch.name = name;
  }
  if (b.pin) {
    const pin = String(b.pin);
    if (!PIN_RE.test(pin)) return res.status(400).json({ error: 'El PIN debe tener de 4 a 6 números' });
    Object.assign(patch, hashPin(pin));
    await deleteSessionsForUser(target.id);
  }
  await updateUser(target.id, patch);
  res.json({ ok: true });
}));

// ---------- Horarios y capacidad ----------
// Lunes de la semana que contiene la fecha dada (zona Lima: se trabaja con fechas YYYY-MM-DD)
function mondayOf(dateStr) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const shift = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - shift);
  return d.toISOString().slice(0, 10);
}

function weekDays(monday) {
  const d = new Date(`${monday}T12:00:00Z`);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d);
    x.setUTCDate(d.getUTCDate() + i);
    return x.toISOString().slice(0, 10);
  });
}

// Compara el pico de personas trabajando a la vez con el mínimo de la tienda
const capacityStatus = (people, minStaff) => (people < minStaff ? 'corto' : people > minStaff ? 'sobra' : 'ok');

// Máximo de personas trabajando al mismo tiempo en un día
function peakPeople(entries) {
  const events = [];
  for (const e of entries) {
    events.push({ t: toMin(e.start), d: 1 });
    events.push({ t: toMin(e.end), d: -1 });
  }
  events.sort((a, b) => a.t - b.t || a.d - b.d); // primero salidas, luego entradas a la misma hora
  let cur = 0;
  let peak = 0;
  for (const ev of events) {
    cur += ev.d;
    if (cur > peak) peak = cur;
  }
  return peak;
}

function validWeekParam(raw) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(raw || '')) ? String(raw) : lima().today;
  return mondayOf(d);
}

// Reglas de un día para una persona: bloques de 8 h como máximo, sin solaparse,
// y sin más de 8 horas seguidas (dos bloques separados menos de 1 h cuentan como seguidos).
const MAX_BLOCK_MIN = 480;
const MAX_CONTINUOUS_MIN = 480;
const BREAK_MIN = 60;
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function checkShift(existing, cand) {
  const s = toMin(cand.start);
  const e = toMin(cand.end);
  if (!(s < e)) return 'La hora de salida debe ser posterior a la de entrada';
  if (s % 15 || e % 15) return 'Los turnos se marcan en tramos de 15 minutos';
  if (e - s > MAX_BLOCK_MIN) return 'Un bloque no puede durar más de 8 horas';
  const others = existing.filter((x) => x.id !== cand.id).map((x) => ({ id: x.id, s: toMin(x.start), e: toMin(x.end) }));
  if (others.some((o) => s < o.e && o.s < e)) return 'Ese horario se cruza con otro turno de la misma persona';
  const all = [...others, { id: cand.id || 'new', s, e }].sort((a, b) => a.s - b.s);
  // Agrupa bloques seguidos (pausa menor a 1 h) y revisa el tramo que contiene el candidato
  let group = [all[0]];
  const groups = [];
  for (let i = 1; i < all.length; i++) {
    if (all[i].s - group[group.length - 1].e < BREAK_MIN) group.push(all[i]);
    else { groups.push(group); group = [all[i]]; }
  }
  groups.push(group);
  const hit = groups.find((g) => g.some((b) => b.id === (cand.id || 'new')));
  const spanMin = hit[hit.length - 1].e - hit[0].s;
  if (spanMin > MAX_CONTINUOUS_MIN) return 'Más de 8 horas seguidas: deja al menos 1 hora de pausa entre bloques';
  return null;
}

const TIME_OK = (t) => TIME_RE.test(String(t || ''));
const DAY_OK = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

app.get('/api/mi-tienda/horarios', auth, leaderOnly, myStore, wrap(async (req, res) => {
  const store = req.store;
  const monday = validWeekParam(req.query.week);
  const days = weekDays(monday);
  const staff = (await listUsersByIds([store.leaderId, ...store.baristaIds].filter(Boolean)))
    .filter((u) => u.active)
    .map((u) => ({ id: u.id, name: u.name, role: store.leaderId === u.id ? 'leader' : 'barista' }));
  const entries = await listWeekEntries(store.id, days[0], days[6]);
  const minStaff = await getMinStaff(store.id);
  const summary = days.map((day) => {
    const people = peakPeople(entries.filter((e) => e.day === day));
    return { day, people, status: capacityStatus(people, minStaff) };
  });
  res.json({
    store: { id: store.id, name: store.name },
    canManage: true,
    weekStart: monday,
    days,
    staff,
    entries,
    minStaff,
    summary,
  });
}));

// Crea el mismo turno para una o varias personas. Si una no cumple, no se crea ninguno.
app.post('/api/mi-tienda/horarios', auth, leaderOnly, myStore, wrap(async (req, res) => {
  const store = req.store;
  const b = req.body;
  if (!DAY_OK(b.day)) return res.status(400).json({ error: 'Día no válido' });
  const members = [store.leaderId, ...store.baristaIds].filter(Boolean);
  const userIds = [...new Set(Array.isArray(b.userIds) ? b.userIds : [b.userId])].filter(Boolean);
  if (!userIds.length) return res.status(400).json({ error: 'Elige al menos una persona' });
  if (userIds.some((id) => !members.includes(id))) return res.status(400).json({ error: 'Esa persona no es parte de tu tienda' });
  if (!TIME_OK(b.start) || !TIME_OK(b.end)) return res.status(400).json({ error: 'Las horas deben tener formato HH:MM' });
  for (const userId of userIds) {
    const existing = await userDayEntries(store.id, userId, b.day);
    const problem = checkShift(existing, { start: b.start, end: b.end });
    if (problem) {
      const name = (await listUsersByIds([userId]))[0]?.name || '';
      return res.status(400).json({ error: name ? `${name}: ${problem}` : problem });
    }
  }
  const ids = [];
  for (const userId of userIds) {
    const id = uid();
    await insertEntry({ id, storeId: store.id, userId, day: b.day, start: b.start, end: b.end, createdBy: req.user.id });
    ids.push(id);
  }
  res.status(201).json({ ok: true, ids });
}));

app.put('/api/mi-tienda/horarios/:id', auth, leaderOnly, myStore, wrap(async (req, res) => {
  const store = req.store;
  const b = req.body;
  const current = (await listWeekEntries(store.id, '1970-01-01', '2999-12-31')).find((e) => e.id === req.params.id);
  if (!current) return res.status(404).json({ error: 'Turno no encontrado' });
  if (!TIME_OK(b.start) || !TIME_OK(b.end)) return res.status(400).json({ error: 'Las horas deben tener formato HH:MM' });
  // Se puede cambiar el día (arrastrar a otra columna) además de las horas
  const day = b.day === undefined ? current.day : String(b.day);
  if (!DAY_OK(day)) return res.status(400).json({ error: 'Día no válido' });
  const existing = await userDayEntries(store.id, current.userId, day);
  const problem = checkShift(existing, { id: current.id, start: b.start, end: b.end });
  if (problem) return res.status(400).json({ error: problem });
  await updateEntry(current.id, store.id, b.start, b.end, day);
  res.json({ ok: true });
}));

// Plantilla: copia los turnos de una semana a otra. Lo que no cumple las reglas se omite y se informa.
app.post('/api/mi-tienda/horarios/copiar', auth, leaderOnly, myStore, wrap(async (req, res) => {
  const store = req.store;
  if (!DAY_OK(req.body.from) || !DAY_OK(req.body.to)) return res.status(400).json({ error: 'Las semanas deben tener formato AAAA-MM-DD' });
  const from = mondayOf(req.body.from);
  const to = mondayOf(req.body.to);
  if (from === to) return res.status(400).json({ error: 'Elige una semana distinta a la de destino' });
  const offset = Math.round((new Date(`${to}T12:00:00Z`) - new Date(`${from}T12:00:00Z`)) / 86400000);
  const source = await listWeekEntries(store.id, from, addDays(from, 6));
  if (!source.length) return res.status(400).json({ error: 'La semana elegida no tiene turnos para copiar' });
  const targetDays = weekDays(to);
  if (req.body.replace) await deleteRangeEntries(store.id, targetDays[0], targetDays[6]);

  const names = new Map((await listUsersByIds([...new Set(source.map((e) => e.userId))])).map((u) => [u.id, u.name]));
  let created = 0;
  const skipped = [];
  for (const e of [...source].sort((a, b) => (a.day + a.start).localeCompare(b.day + b.start))) {
    const day = addDays(e.day, offset);
    const existing = await userDayEntries(store.id, e.userId, day);
    const problem = checkShift(existing, { start: e.start, end: e.end });
    if (problem) {
      skipped.push({ person: names.get(e.userId) || '', day, start: e.start, end: e.end, reason: problem });
      continue;
    }
    await insertEntry({ id: uid(), storeId: store.id, userId: e.userId, day, start: e.start, end: e.end, createdBy: req.user.id });
    created++;
  }
  res.json({ ok: true, created, skipped });
}));

app.delete('/api/mi-tienda/horarios/:id', auth, leaderOnly, myStore, wrap(async (req, res) => {
  await deleteEntry(req.params.id, req.store.id);
  res.json({ ok: true });
}));

app.patch('/api/mi-tienda/minimo', auth, leaderOnly, myStore, wrap(async (req, res) => {
  const n = Number(req.body.minStaff);
  if (!Number.isInteger(n) || n < 0 || n > 20) return res.status(400).json({ error: 'El mínimo debe ser un número entre 0 y 20' });
  await setMinStaff(req.store.id, n);
  res.json({ ok: true, minStaff: n });
}));

// Capacidad de todas las tiendas para quien gestiona eventos (solo lectura)
app.get('/api/capacidad', auth, COMERCIAL, wrap(async (req, res) => {
  const monday = validWeekParam(req.query.week);
  const days = weekDays(monday);
  const { stores, entries } = await listAllStoresEntries(days[0], days[6]);
  const stores_out = stores.map((st) => ({
    id: st.id,
    name: st.name,
    minStaff: st.minStaff,
    days: days.map((date) => {
      const people = peakPeople(entries.filter((e) => e.storeId === st.id && e.day === date));
      return { date, people, status: capacityStatus(people, st.minStaff) };
    }),
  }));
  res.json({ weekStart: monday, days, stores: stores_out });
}));

// ---------- Logística y tostaduría ----------
app.get('/api/orders', auth, requireRoles('admin', 'administrativo', 'tostaduria', 'comercial'), wrap(async (req, res) => {
  const filter = {};
  if (req.user.role === 'comercial') filter.source = 'b2b';
  else if (['b2b', 'tienda'].includes(req.query.source)) filter.source = req.query.source;
  if (ORDER_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  res.json(await attachPhotoUrls({ orders: await listOrders(filter) }));
}));

app.patch('/api/orders/:id/status', auth, requireRoles('admin', 'tostaduria', 'comercial'), wrap(async (req, res) => {
  const order = await getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (req.user.role === 'comercial' && order.source !== 'b2b') return res.status(403).json({ error: 'Solo logística cambia pedidos de tiendas' });
  const status = req.body.status;
  if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Estado no válido' });
  if (status === order.status) return res.json({ ok: true });

  await updateOrder(order.id, {
    status,
    deliveredAt: status === 'entregado' ? new Date().toISOString() : null,
  });
  await insertEvents([{
    type: 'order.status',
    userId: req.user.id,
    userName: req.user.name,
    detail: { id: order.id, source: order.source, customer: order.customer, from: order.status, to: status },
  }]);
  if (order.source === 'b2b') {
    await insertNotification({
      audience: req.user.role === 'comercial' ? ['tostaduria', 'admin'] : ['comercial', 'admin'],
      kind: 'order.status',
      title: `${order.customer}: ${ORDER_STATUS_LABEL[status]}`,
      body: `Cambió de ${ORDER_STATUS_LABEL[order.status]} a ${ORDER_STATUS_LABEL[status]} · por ${req.user.name}`,
      orderId: order.id,
    });
  }
  res.json({ ok: true });
}));

// Semana de almacén: por tienda, lo que debe entregar en cada día de entrega, y el acumulado para preparar
const isoWeekday = (dateStr) => ((new Date(`${dateStr}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const WEEKDAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

app.get('/api/logistics/semana', auth, requireRoles('admin', 'administrativo', 'tostaduria'), wrap(async (req, res) => {
  const monday = validWeekParam(req.query.week);
  const days = weekDays(monday);
  const [orders, ctx, products] = await Promise.all([
    listOrders({ from: days[0], to: days[6], source: 'tienda', excludeStatus: ['cancelado'] }),
    loadContext({ from: days[0], to: days[6] }),
    listProducts(),
  ]);

  const unitOf = (name) => products.find((p) => normName(p.name) === normName(name))?.unit || 'unidad';
  const accumulated = new Map();
  const stores = ctx.stores.map((st) => {
    const storeOrders = orders.filter((o) => o.storeId === st.id);
    const scheduled = days.filter((d) => (st.supplyDays || [1]).includes(isoWeekday(d)));
    const deliveries = scheduled.map((date) => {
      const dayOrders = storeOrders.filter((o) => o.deliveryDate === date);
      return {
        date,
        weekday: WEEKDAY_NAMES[isoWeekday(date) - 1],
        orders: dayOrders.map((o) => ({
          id: o.id,
          status: o.status,
          notes: o.notes || '',
          items: o.items.map((it) => ({ product: it.product, qty: it.qty })),
        })),
        missing: dayOrders.length === 0,
      };
    });
    for (const o of storeOrders) {
      for (const it of o.items) {
        const key = normName(it.product);
        if (!accumulated.has(key)) accumulated.set(key, { product: it.product, unit: unitOf(it.product), qty: 0, byStore: new Map() });
        const row = accumulated.get(key);
        row.qty += it.qty;
        row.byStore.set(st.name, (row.byStore.get(st.name) || 0) + it.qty);
      }
    }
    return {
      id: st.id,
      name: st.name,
      supplyDays: (st.supplyDays || [1]).map((d) => WEEKDAY_NAMES[d - 1]),
      deliveries,
      pending: deliveries.filter((d) => d.orders.some((o) => o.status !== 'entregado')).length,
    };
  });

  res.json({
    weekStart: monday,
    days,
    stores,
    accumulated: [...accumulated.values()]
      .map((r) => ({ product: r.product, unit: r.unit, qty: r.qty, byStore: [...r.byStore].map(([store, qty]) => ({ store, qty })) }))
      .sort((a, b) => a.product.localeCompare(b.product)),
    counts: {
      deliveries: stores.reduce((n, s) => n + s.deliveries.length, 0),
      missing: stores.reduce((n, s) => n + s.deliveries.filter((d) => d.missing).length, 0),
      pending: stores.reduce((n, s) => n + s.pending, 0),
    },
  });
}));

// Checklist de carga para la camioneta: productos totales y paradas de un día, en orden de ventana
app.get('/api/logistics/carga', auth, requireRoles('admin', 'administrativo', 'tostaduria'), wrap(async (req, res) => {
  const date = optDate(req.query.date) || lima().today;
  if (date === 'bad') return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });

  const [orders, products] = await Promise.all([
    listOrders({ from: date, to: date, excludeStatus: ['cancelado'] }),
    listProducts(),
  ]);

  const totalsMap = new Map();
  for (const o of orders) {
    for (const it of o.items) {
      const prod = products.find((p) => p.id === it.productId)
        || products.find((p) => normName(p.name) === normName(it.product));
      const key = prod ? `id:${prod.id}` : `nombre:${normName(it.product)}`;
      if (!totalsMap.has(key)) totalsMap.set(key, { product: prod?.name || it.product, unit: prod?.unit || 'unidad', qty: 0 });
      totalsMap.get(key).qty += it.qty;
    }
  }
  const totals = [...totalsMap.values()].sort((a, b) => a.product.localeCompare(b.product));

  const stops = orders
    .map((o) => ({
      id: o.id,
      source: o.source,
      customer: o.customer,
      address: o.address || '',
      phone: o.phone || '',
      deliveryWindow: o.deliveryWindow || '',
      notes: o.notes || '',
      status: o.status,
      items: o.items.map((it) => ({ product: it.product, qty: it.qty })),
      preparado: ['preparando', 'en_ruta', 'entregado'].includes(o.status),
      cargado: ['en_ruta', 'entregado'].includes(o.status),
    }))
    .sort((a, b) => (a.deliveryWindow || '~').localeCompare(b.deliveryWindow || '~') || a.customer.localeCompare(b.customer));

  res.json({
    date,
    totals,
    stops,
    counts: {
      stops: stops.length,
      preparados: stops.filter((s) => s.preparado).length,
      cargados: stops.filter((s) => s.cargado).length,
    },
  });
}));

// Consolidado para tostar y despachar: qué producir y cuánto, por fecha de entrega
app.get('/api/logistics/consolidated', auth, requireRoles('admin', 'administrativo', 'tostaduria'), wrap(async (req, res) => {
  const { today } = lima();
  const from = optDate(req.query.from);
  const to = optDate(req.query.to);
  if (from === 'bad' || to === 'bad') return res.status(400).json({ error: 'Las fechas deben tener formato AAAA-MM-DD' });
  const start = from || today;
  const end = to || addDays(start, 7);

  const [orders, products] = await Promise.all([
    listOrders({ from: start, to: end, excludeStatus: ['cancelado', 'entregado'] }),
    listProducts(),
  ]);

  const byProductMap = new Map();
  for (const o of orders) {
    for (const it of o.items) {
      const prod = products.find((p) => p.id === it.productId)
        || products.find((p) => normName(p.name) === normName(it.product));
      const key = prod ? `id:${prod.id}` : `nombre:${normName(it.product)}`;
      if (!byProductMap.has(key)) {
        byProductMap.set(key, {
          product: prod?.name || it.product,
          typeName: prod?.typeName || 'Sin tipo',
          unit: prod?.unit || 'unidad',
          qty: 0,
          orderIds: new Set(),
        });
      }
      const row = byProductMap.get(key);
      row.qty += it.qty;
      row.orderIds.add(o.id);
    }
  }
  const byProduct = [...byProductMap.values()]
    .map((r) => ({ product: r.product, typeName: r.typeName, unit: r.unit, qty: r.qty, orders: r.orderIds.size }))
    .sort((a, b) => a.typeName.localeCompare(b.typeName) || a.product.localeCompare(b.product));

  const byTypeMap = new Map();
  for (const r of byProduct) byTypeMap.set(r.typeName, (byTypeMap.get(r.typeName) || 0) + r.qty);
  const byType = [...byTypeMap.entries()].map(([typeName, qty]) => ({ typeName, qty }));

  const days = new Map();
  for (const o of orders) {
    const date = o.deliveryDate || 'Sin fecha';
    if (!days.has(date)) days.set(date, { date, orders: [], qty: 0 });
    const d = days.get(date);
    d.orders.push({ id: o.id, customer: o.customer, source: o.source, status: o.status, total: o.total, lines: o.items.length });
    d.qty += o.items.reduce((n, i) => n + i.qty, 0);
  }

  res.json({
    from: start,
    to: end,
    orderCount: orders.length,
    byProduct,
    byType,
    byDay: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  });
}));

// ---------- Notificaciones ----------
app.get('/api/notifications', auth, wrap(async (req, res) => {
  const notifications = await listNotifications(req.user.role, req.user.id);
  res.json({ notifications, unread: notifications.filter((n) => !n.read).length });
}));

app.post('/api/notifications/read', auth, wrap(async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.filter((x) => typeof x === 'string').slice(0, 200) : [];
  await markNotificationsRead(ids, req.user.id);
  res.json({ ok: true });
}));

// ---------- Configuración (etapas del CRM, campos personalizados y plataforma) ----------
async function crmConfig() {
  const [stages, fields] = await Promise.all([listStages(), listFields()]);
  return { stageIds: stages.map((st) => st.id), fields };
}

const CONFIG_ADMIN = requireRoles('admin');
const CRM_READ = requireRoles('admin', 'administrativo', 'comercial');
const CRM_EDIT = requireRoles('admin', 'administrativo', 'comercial');
const slugId = (label) => {
  const base = cleanText(label, 40).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
  return `${base}-${uid().slice(0, 6)}`;
};
const KINDS = ['open', 'won', 'lost'];
const FIELD_TYPES = ['text', 'number', 'date', 'select'];

app.get('/api/config/crm', auth, CRM_READ, wrap(async (req, res) => {
  res.json({ stages: await listStages(), fields: await listFields() });
}));

app.post('/api/config/crm/stages', auth, CRM_EDIT, wrap(async (req, res) => {
  const label = cleanText(req.body.label, 40);
  if (label.length < 2) return res.status(400).json({ error: 'El nombre de la etapa es obligatorio' });
  const kind = KINDS.includes(req.body.kind) ? req.body.kind : 'open';
  const color = /^#[0-9a-f]{6}$/i.test(req.body.color || '') ? req.body.color : '#635bff';
  const stages = await listStages();
  const position = stages.length ? Math.max(...stages.map((st) => st.position)) + 1 : 1;
  const id = slugId(label);
  await insertStage({ id, label, position, kind, color });
  res.status(201).json({ ok: true, id });
}));

app.patch('/api/config/crm/stages/:id', auth, CRM_EDIT, wrap(async (req, res) => {
  const patch = {};
  if (req.body.label !== undefined) {
    const label = cleanText(req.body.label, 40);
    if (label.length < 2) return res.status(400).json({ error: 'El nombre de la etapa es obligatorio' });
    patch.label = label;
  }
  if (req.body.kind !== undefined) {
    if (!KINDS.includes(req.body.kind)) return res.status(400).json({ error: 'Tipo de etapa no válido' });
    if (MANDATORY_IDS.includes(req.params.id) && req.body.kind !== (await listStages()).find((st) => st.id === req.params.id)?.kind) {
      return res.status(400).json({ error: 'Esta columna es obligatoria y no cambia de tipo' });
    }
    patch.kind = req.body.kind;
  }
  if (req.body.color !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(req.body.color)) return res.status(400).json({ error: 'Color no válido' });
    patch.color = req.body.color;
  }
  if (req.body.position !== undefined) {
    const position = Number(req.body.position);
    if (!Number.isInteger(position) || position < 1) return res.status(400).json({ error: 'Posición no válida' });
    patch.position = position;
  }
  await updateStage(req.params.id, patch);
  res.json({ ok: true });
}));

app.delete('/api/config/crm/stages/:id', auth, CRM_EDIT, wrap(async (req, res) => {
  const id = req.params.id;
  if (MANDATORY_IDS.includes(id)) return res.status(400).json({ error: 'Esta columna es obligatoria y no se puede borrar' });
  const stages = await listStages();
  if (!stages.some((st) => st.id === id)) return res.status(404).json({ error: 'Etapa no encontrada' });
  const moveTo = typeof req.body?.moveTo === 'string' ? req.body.moveTo : '';
  if (!moveTo || moveTo === id || !stages.some((st) => st.id === moveTo)) {
    return res.status(400).json({ error: 'Elige a qué etapa mover las oportunidades de esta columna' });
  }
  await deleteStage(id, moveTo);
  res.json({ ok: true });
}));

app.post('/api/config/crm/fields', auth, CRM_EDIT, wrap(async (req, res) => {
  const label = cleanText(req.body.label, 40);
  if (label.length < 2) return res.status(400).json({ error: 'El nombre del campo es obligatorio' });
  const type = req.body.type;
  if (!FIELD_TYPES.includes(type)) return res.status(400).json({ error: 'Tipo de campo no válido' });
  const options = type === 'select'
    ? (Array.isArray(req.body.options) ? req.body.options : String(req.body.options || '').split(','))
      .map((o) => cleanText(o, 40)).filter(Boolean).slice(0, 20)
    : [];
  if (type === 'select' && !options.length) return res.status(400).json({ error: 'Un campo de lista necesita opciones' });
  const fields = await listFields();
  const position = fields.length ? Math.max(...fields.map((f) => f.position)) + 1 : 1;
  const id = slugId(label);
  const key = id.replace(/-/g, '_');
  await insertField({ id, key, label, type, options, position });
  res.status(201).json({ ok: true, id, key });
}));

app.patch('/api/config/crm/fields/:id', auth, CRM_EDIT, wrap(async (req, res) => {
  const patch = {};
  if (req.body.label !== undefined) {
    const label = cleanText(req.body.label, 40);
    if (label.length < 2) return res.status(400).json({ error: 'El nombre del campo es obligatorio' });
    patch.label = label;
  }
  if (req.body.options !== undefined) {
    patch.options = (Array.isArray(req.body.options) ? req.body.options : String(req.body.options).split(','))
      .map((o) => cleanText(o, 40)).filter(Boolean).slice(0, 20);
  }
  if (req.body.position !== undefined) {
    const position = Number(req.body.position);
    if (!Number.isInteger(position) || position < 1) return res.status(400).json({ error: 'Posición no válida' });
    patch.position = position;
  }
  await updateField(req.params.id, patch);
  res.json({ ok: true });
}));

app.get('/api/config/platform', auth, CONFIG_ADMIN, wrap(async (req, res) => {
  res.json({ settings: await getSettings() });
}));

app.patch('/api/config/platform', auth, CONFIG_ADMIN, wrap(async (req, res) => {
  if (req.body.default_open_by !== undefined) {
    if (!TIME_RE.test(String(req.body.default_open_by))) return res.status(400).json({ error: 'La hora por defecto debe ser HH:MM' });
    await setSetting('default_open_by', String(req.body.default_open_by));
  }
  if (req.body.default_radius !== undefined) {
    const radius = Number(req.body.default_radius);
    if (!Number.isFinite(radius) || radius < 30 || radius > 1000) return res.status(400).json({ error: 'El radio debe estar entre 30 y 1000 metros' });
    await setSetting('default_radius', radius);
  }
  res.json({ ok: true });
}));

// ---------- Datos de demostración (solo admin) ----------
app.get('/api/demo/status', auth, CONFIG_ADMIN, wrap(async (req, res) => {
  const ctx = await loadContext({ from: '1970-01-01', to: '1970-01-01' });
  res.json({ active: ctx.users.some((u) => u.username.startsWith('demo.')) });
}));

app.post('/api/demo/seed', auth, CONFIG_ADMIN, wrap(async (req, res) => {
  const result = await seedDemo();
  res.status(201).json({ ok: true, users: result.users });
}));

app.post('/api/demo/clear', auth, CONFIG_ADMIN, wrap(async (req, res) => {
  await clearDemo();
  res.json({ ok: true });
}));

// ---------- Errores ----------
app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'La foto supera 15 MB' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Solicitud no válida' });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Error interno. Intenta de nuevo.' });
});

export default app;
