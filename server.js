'use strict';
try { require('dotenv').config(); } catch (e) { /* opcional */ }

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');
const webpush = require('web-push');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const CHURCH_NAME = process.env.CHURCH_NAME || 'Dios es Amor';
let dbReady = false;
let dbError = 'Conectando...';

app.disable('x-powered-by');
app.use(express.json({ limit: '8mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

/* ---------------------------------------------------------------- utils */

/* Roles y permisos.
   - superadmin: uno solo. Tiene todo y es el unico que asigna roles y permisos.
   - pastor / lider / miembro: arrancan con los permisos de su rol y el
     Super Admin puede dar o quitar permisos persona por persona. */
const ROLES = ['miembro', 'lider', 'pastor'];
const PERMS = ['anuncios', 'eventos', 'predicas', 'grupos', 'moderar', 'oracion', 'telefonos', 'miembros', 'fotos'];
const ROLE_PERMS = {
  pastor: PERMS.slice(),
  lider: ['anuncios', 'eventos', 'predicas', 'grupos'],
  miembro: []
};
const isSuper = (u) => u.role === 'superadmin';
function permsOf(u) {
  if (isSuper(u)) return PERMS.slice();
  return String(u.perms || '').split(',').filter((p) => PERMS.includes(p));
}
const can = (u, perm) => isSuper(u) || permsOf(u).includes(perm);

function str(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max || 1000);
}

function normPhone(prefix, number) {
  const digits = (String(prefix || '') + String(number || '')).replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? '+' + digits : '';
}

function validDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
}

function youtubeId(url) {
  const s = String(url || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(s);
  return m ? m[1] : '';
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Envuelve handlers async para enviar errores como JSON.
const h = (fn) => (req, res) => {
  Promise.resolve(fn(req, res)).catch((e) => {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    console.error(req.method, req.path, e);
    res.status(500).json({ error: 'Error interno del servidor' });
  });
};

function publicUser(u) {
  return {
    id: u.id, name: u.name, avatar: u.avatar, ministry: u.ministry,
    role: u.role, birthdate: u.birthdate, phone: u.phone,
    status: u.status, perms: permsOf(u)
  };
}

/* ----------------------------------------------------------------- auth */

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.query('INSERT INTO sessions (token, user_id) VALUES (?, ?)', [token, userId]);
  return token;
}

async function userFromToken(token) {
  if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
  return db.one(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?',
    [token]
  );
}

function requireUser(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  userFromToken(token).then((u) => {
    if (!u) return res.status(401).json({ error: 'Sesion expirada. Vuelve a entrar.' });
    // Quien espera aprobacion solo puede ver su perfil o cerrar sesion.
    const allowed = ['/api/me', '/api/auth/logout'];
    if (u.status !== 'activo' && !allowed.includes(req.originalUrl.split('?')[0])) {
      return res.status(403).json({ error: 'Tu cuenta aun no esta aprobada.', status: u.status });
    }
    req.user = u;
    req.token = token;
    next();
  }, (e) => {
    console.error('auth', e);
    res.status(500).json({ error: 'Error interno del servidor' });
  });
}

const PERM_NAMES = {
  anuncios: 'publicar anuncios', eventos: 'gestionar eventos', predicas: 'gestionar predicas',
  grupos: 'gestionar grupos de chat', moderar: 'moderar el muro', oracion: 'gestionar peticiones de oracion',
  telefonos: 'ver telefonos', miembros: 'gestionar miembros', fotos: 'subir fotos al muro'
};
function requirePerm(perm) {
  return (req, res, next) => {
    if (!can(req.user, perm)) return res.status(403).json({ error: 'No tienes permiso para ' + PERM_NAMES[perm] + '. Pidelo al Super Admin.' });
    next();
  };
}

function requireSuper(req, res, next) {
  if (!isSuper(req.user)) return res.status(403).json({ error: 'Solo el Super Admin puede hacer esto.' });
  next();
}

// Para acciones sobre otro miembro: nunca sobre el Super Admin ni sobre uno mismo.
async function targetMember(req) {
  const id = Number(req.params.id);
  const t = await db.one('SELECT * FROM users WHERE id=?', [id]);
  if (!t) throw new HttpError(404, 'Miembro no encontrado.');
  if (t.id === req.user.id) throw new HttpError(400, 'No puedes hacer esto con tu propia cuenta.');
  if (isSuper(t)) throw new HttpError(403, 'No se puede modificar al Super Admin.');
  if (t.role === 'pastor' && !isSuper(req.user)) throw new HttpError(403, 'Solo el Super Admin puede gestionar a un pastor.');
  return t;
}

// Freno simple contra adivinar claves: 8 intentos fallidos por IP cada 15 min.
const failedLogins = new Map();
function tooManyAttempts(ip) {
  const f = failedLogins.get(ip);
  if (!f) return false;
  if (Date.now() - f.since > 15 * 60 * 1000) { failedLogins.delete(ip); return false; }
  return f.count >= 8;
}
function registerFailure(ip) {
  const f = failedLogins.get(ip) || { count: 0, since: Date.now() };
  f.count++;
  failedLogins.set(ip, f);
}

/* Verificacion del telefono por WhatsApp al registrarse.
   Se activa al definir WHATSAPP_TOKEN y WHATSAPP_PHONE_ID (WhatsApp Cloud API de Meta)
   y una plantilla de "Autenticacion" aprobada (WHATSAPP_TEMPLATE, por defecto "codigo_verificacion").
   PHONE_VERIFY_DEBUG=1 solo para pruebas: escribe el codigo en el log en vez de enviarlo. */
const WA = {
  token: process.env.WHATSAPP_TOKEN || '',
  phoneId: process.env.WHATSAPP_PHONE_ID || '',
  template: process.env.WHATSAPP_TEMPLATE || 'codigo_verificacion',
  lang: process.env.WHATSAPP_LANG || 'es',
  copyButton: process.env.WHATSAPP_COPY_BUTTON !== '0',
  debug: process.env.PHONE_VERIFY_DEBUG === '1'
};
const PHONE_VERIFY = !!(WA.token && WA.phoneId) || WA.debug;
const phoneCodes = new Map(); // telefono -> { hash, expires, attempts, sends: [fechas] }
const codeIps = new Map();    // ip -> [fechas]
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

async function sendWhatsAppCode(phone, code) {
  if (!WA.token || !WA.phoneId) {
    console.log('[verificacion] codigo para ' + phone + ': ' + code);
    return;
  }
  const components = [{ type: 'body', parameters: [{ type: 'text', text: code }] }];
  if (WA.copyButton) components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] });
  let r;
  try {
    r = await fetch('https://graph.facebook.com/v21.0/' + WA.phoneId + '/messages', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + WA.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone.replace(/\D/g, ''),
        type: 'template',
        template: { name: WA.template, language: { code: WA.lang }, components }
      }),
      signal: AbortSignal.timeout(15000)
    });
  } catch (e) {
    console.error('[whatsapp]', e.message);
    throw new HttpError(502, 'No se pudo enviar el codigo por WhatsApp. Intenta de nuevo en un momento.');
  }
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    console.error('[whatsapp]', r.status, JSON.stringify(j.error || j));
    throw new HttpError(502, 'WhatsApp no pudo entregar el codigo. Revisa que el numero tenga WhatsApp.');
  }
}

app.get('/api/config', (req, res) => res.json({ churchName: CHURCH_NAME, phoneVerify: PHONE_VERIFY }));

app.get('/api/health', (req, res) => {
  if (dbReady) return res.json({ ok: true, db: 'up' });
  res.status(503).json({ ok: false, db: 'down', error: dbError, connection: db.describe(), hint: dbHint() });
});

// Mientras la base de datos no responde, la API avisa en vez de caerse.
app.use('/api', (req, res, next) => {
  if (dbReady) return next();
  res.status(503).json({ error: 'El servidor no puede conectarse a la base de datos (' + db.describe() + '). Detalle: ' + dbError + '. ' + dbHint() });
});

// Consejo segun el tipo de error de conexion.
function dbHint() {
  if (/ETIMEDOUT|EHOSTUNREACH/.test(dbError)) return 'Ese host/puerto no responde: usa el "Internal Host" de tu base de datos y su puerto interno (PostgreSQL 5432, MySQL 3306), y revisa que la base este encendida.';
  if (/ENOTFOUND|EAI_AGAIN/.test(dbError)) return 'Ese nombre de host no existe: copia exactamente el "Internal Host" de tu base de datos.';
  if (/ECONNREFUSED/.test(dbError)) return 'El host existe pero no hay una base de datos en ese puerto: revisa el puerto (PostgreSQL 5432, MySQL 3306) y que la base este encendida.';
  if (/ER_ACCESS_DENIED|28P01/.test(dbError)) return 'Usuario o contrasena de la base incorrectos.';
  if (/ER_BAD_DB_ERROR|3D000/.test(dbError)) return 'La base de datos indicada no existe: crea la base o corrige su nombre.';
  return '';
}

app.post('/api/auth/send-code', h(async (req, res) => {
  if (!PHONE_VERIFY) throw new HttpError(400, 'La verificacion por WhatsApp no esta activada.');
  const b = req.body || {};
  const phone = normPhone(b.prefix, b.phone);
  if (!phone) throw new HttpError(400, 'Numero de telefono invalido.');
  if (await db.one('SELECT id FROM users WHERE phone = ?', [phone])) {
    throw new HttpError(409, 'Ese numero ya esta registrado. Inicia sesion.');
  }
  await issueCode(req, phone);
  res.json({ ok: true, phone });
}));

// Genera y envia un codigo por WhatsApp con limites contra abuso.
async function issueCode(req, phone) {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const ipSends = (codeIps.get(req.ip) || []).filter((t) => now - t < hour);
  if (ipSends.length >= 10) throw new HttpError(429, 'Demasiados codigos pedidos. Espera un rato.');
  const prev = phoneCodes.get(phone);
  const sends = prev ? prev.sends.filter((t) => now - t < hour) : [];
  if (sends.length && now - sends[sends.length - 1] < 60 * 1000) {
    throw new HttpError(429, 'Espera un minuto antes de pedir otro codigo.');
  }
  if (sends.length >= 5) throw new HttpError(429, 'Demasiados codigos para este numero. Espera una hora.');

  const code = String(crypto.randomInt(100000, 1000000));
  await sendWhatsAppCode(phone, code);
  sends.push(now);
  ipSends.push(now);
  codeIps.set(req.ip, ipSends);
  phoneCodes.set(phone, { hash: sha(phone + ':' + code), expires: now + 10 * 60 * 1000, attempts: 0, sends });
}

// Recuperar la contrasena: codigo por WhatsApp al numero registrado.
app.post('/api/auth/reset-code', h(async (req, res) => {
  if (!PHONE_VERIFY) throw new HttpError(400, 'La recuperacion por WhatsApp no esta activada. Pide una clave temporal a tu pastor.');
  const b = req.body || {};
  const phone = normPhone(b.prefix, b.phone);
  if (!phone) throw new HttpError(400, 'Numero de telefono invalido.');
  const user = await db.one('SELECT id, status FROM users WHERE phone = ?', [phone]);
  if (!user) throw new HttpError(404, 'Ese numero no esta registrado.');
  if (user.status === 'suspendido') throw new HttpError(403, 'Tu cuenta esta suspendida. Habla con tu pastor.');
  await issueCode(req, phone);
  res.json({ ok: true, phone });
}));

app.post('/api/auth/reset', h(async (req, res) => {
  if (!PHONE_VERIFY) throw new HttpError(400, 'La recuperacion por WhatsApp no esta activada.');
  const b = req.body || {};
  const phone = normPhone(b.prefix, b.phone);
  const password = String(b.password || '');
  if (password.length < 6) throw new HttpError(400, 'La contrasena debe tener al menos 6 caracteres.');
  const user = phone ? await db.one('SELECT * FROM users WHERE phone = ?', [phone]) : null;
  if (!user) throw new HttpError(404, 'Ese numero no esta registrado.');
  checkPhoneCode(phone, str(b.code, 10));
  phoneCodes.delete(phone);
  await db.query('UPDATE users SET pass_hash=? WHERE id=?', [await bcrypt.hash(password, 10), user.id]);
  // Cierra las sesiones viejas (por si alguien mas tenia la clave).
  await db.query('DELETE FROM sessions WHERE user_id=?', [user.id]);
  closeStreams(user.id);
  if (user.status === 'suspendido') throw new HttpError(403, 'Tu cuenta esta suspendida. Habla con tu pastor.');
  const token = await createSession(user.id);
  res.json({ token, user: publicUser(user) });
}));

// Revisa el codigo enviado por WhatsApp (5 intentos, vence en 10 minutos).
function checkPhoneCode(phone, code) {
  const e = phoneCodes.get(phone);
  if (!e || !e.hash) throw new HttpError(400, 'Primero pide el codigo de verificacion.');
  if (Date.now() > e.expires) throw new HttpError(400, 'El codigo vencio. Pide uno nuevo.');
  if (e.attempts >= 5) throw new HttpError(429, 'Demasiados intentos. Pide un codigo nuevo.');
  const ok = /^\d{6}$/.test(code) &&
    crypto.timingSafeEqual(Buffer.from(sha(phone + ':' + code)), Buffer.from(e.hash));
  if (!ok) {
    e.attempts++;
    throw new HttpError(400, 'Codigo incorrecto.');
  }
}

app.post('/api/auth/register', h(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 80);
  const phone = normPhone(b.prefix, b.phone);
  const password = String(b.password || '');
  const birthdate = str(b.birthdate, 10);
  const avatar = str(b.avatar, 255);

  if (name.length < 2) throw new HttpError(400, 'Escribe tu nombre completo.');
  if (!phone) throw new HttpError(400, 'Numero de telefono invalido.');
  if (password.length < 6) throw new HttpError(400, 'La contrasena debe tener al menos 6 caracteres.');
  if (birthdate && !validDate(birthdate)) throw new HttpError(400, 'Fecha de nacimiento invalida.');
  if (avatar && !/^\/img\/\d+$/.test(avatar)) throw new HttpError(400, 'Foto invalida.');

  if (await db.one('SELECT id FROM users WHERE phone = ?', [phone])) {
    throw new HttpError(409, 'Ese numero ya esta registrado. Inicia sesion.');
  }
  if (PHONE_VERIFY) checkPhoneCode(phone, str(b.code, 10));
  // La primera persona en registrarse es el Super Admin.
  // Los demas quedan en espera hasta que un pastor (o el Super Admin) los apruebe.
  const count = (await db.one('SELECT COUNT(*) AS n FROM users')).n;
  const first = Number(count) === 0;
  const hash = await bcrypt.hash(password, 10);
  const r = await db.query(
    'INSERT INTO users (name, phone, pass_hash, avatar, birthdate, ministry, role, perms, status) VALUES (?,?,?,?,?,?,?,?,?)',
    [name, phone, hash, avatar, birthdate, '', first ? 'superadmin' : 'miembro', '', first ? 'activo' : 'pendiente']
  );
  const user = await db.one('SELECT * FROM users WHERE id = ?', [r.insertId]);
  phoneCodes.delete(phone);
  const token = await createSession(user.id);
  if (!first) {
    broadcast({ type: 'pending', name }, (u) => can(u, 'miembros'));
    pushTo((u) => can(u, 'miembros'), { title: 'Nueva solicitud', body: name + ' pidio unirse a la comunidad', url: '/#miembros', tag: 'pending' });
  }
  res.status(201).json({ token, user: publicUser(user) });
}));

app.post('/api/auth/login', h(async (req, res) => {
  const ip = req.ip;
  if (tooManyAttempts(ip)) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos.');
  const b = req.body || {};
  const phone = normPhone(b.prefix, b.phone);
  const user = phone ? await db.one('SELECT * FROM users WHERE phone = ?', [phone]) : null;
  const ok = user && await bcrypt.compare(String(b.password || ''), user.pass_hash);
  if (!ok) {
    registerFailure(ip);
    throw new HttpError(401, 'Numero o contrasena incorrectos.');
  }
  failedLogins.delete(ip);
  if (user.status === 'suspendido') throw new HttpError(403, 'Tu cuenta esta suspendida. Habla con tu pastor.');
  const token = await createSession(user.id);
  res.json({ token, user: publicUser(user) });
}));

app.post('/api/auth/logout', requireUser, h(async (req, res) => {
  await db.query('DELETE FROM sessions WHERE token = ?', [req.token]);
  res.json({ ok: true });
}));

app.get('/api/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

app.put('/api/me', requireUser, h(async (req, res) => {
  const b = req.body || {};
  const name = b.name !== undefined ? str(b.name, 80) : req.user.name;
  // El ministerio lo asignan los pastores; uno mismo solo si gestiona miembros.
  const ministry = b.ministry !== undefined && can(req.user, 'miembros') ? await validMinistry(b.ministry) : req.user.ministry;
  const birthdate = b.birthdate !== undefined ? str(b.birthdate, 10) : req.user.birthdate;
  const avatar = b.avatar !== undefined ? str(b.avatar, 255) : req.user.avatar;
  if (name.length < 2) throw new HttpError(400, 'Escribe tu nombre completo.');
  if (birthdate && !validDate(birthdate)) throw new HttpError(400, 'Fecha de nacimiento invalida.');
  if (avatar && !/^\/img\/\d+$/.test(avatar)) throw new HttpError(400, 'Foto invalida.');
  await db.query('UPDATE users SET name=?, ministry=?, birthdate=?, avatar=? WHERE id=?',
    [name, ministry, birthdate, avatar, req.user.id]);
  const user = await db.one('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (ministry !== req.user.ministry) await refreshStreams(req.user.id);
  broadcast({ type: 'members' });
  res.json({ user: publicUser(user) });
}));

app.put('/api/me/password', requireUser, h(async (req, res) => {
  const b = req.body || {};
  const ok = await bcrypt.compare(String(b.current || ''), req.user.pass_hash);
  if (!ok) throw new HttpError(400, 'La contrasena actual no es correcta.');
  const next = String(b.password || '');
  if (next.length < 6) throw new HttpError(400, 'La nueva contrasena debe tener al menos 6 caracteres.');
  await db.query('UPDATE users SET pass_hash=? WHERE id=?', [await bcrypt.hash(next, 10), req.user.id]);
  // Cierra las demas sesiones abiertas.
  await db.query('DELETE FROM sessions WHERE user_id=? AND token<>?', [req.user.id, req.token]);
  res.json({ ok: true });
}));

/* --------------------------------------------------------------- images */

// Las fotos se guardan en la base de datos y se sirven en /img/:id.
// Se permite subir sin sesion solo para la foto de perfil del registro.
app.post('/api/images', h(async (req, res) => {
  const header = req.get('authorization') || '';
  const user = header.startsWith('Bearer ') ? await userFromToken(header.slice(7)) : null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).data || ''));
  if (!m) throw new HttpError(400, 'Formato de imagen no valido (usa JPG, PNG o WEBP).');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 4 * 1024 * 1024) throw new HttpError(413, 'La imagen pesa demasiado (max 4 MB).');
  if ((!user || user.status !== 'activo') && buf.length > 400 * 1024) throw new HttpError(413, 'La foto de perfil pesa demasiado.');
  const r = await db.query('INSERT INTO images (user_id, mime, data) VALUES (?,?,?)', [user ? user.id : null, m[1], buf]);
  res.status(201).json({ url: '/img/' + r.insertId });
}));

app.get('/img/:id', h(async (req, res) => {
  const img = await db.one('SELECT mime, data FROM images WHERE id = ?', [Number(req.params.id) || 0]);
  if (!img) return res.status(404).end();
  res.setHeader('Content-Type', img.mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.end(img.data);
}));

/* -------------------------------------------------------------- members */

app.get('/api/members', requireUser, h(async (req, res) => {
  const rows = await db.query('SELECT id, name, avatar, ministry, role, perms, status, birthdate, phone, family_id, created_at FROM users ORDER BY name');
  const seePhones = can(req.user, 'telefonos');
  const manager = can(req.user, 'miembros');
  // Los pendientes y suspendidos solo los ve quien gestiona miembros.
  res.json(rows.filter((u) => u.status === 'activo' || manager).map((u) => ({
    id: u.id, name: u.name, avatar: u.avatar, ministry: u.ministry, role: u.role, status: u.status, family_id: u.family_id || null,
    // Para el resto solo se comparte dia y mes del cumpleanos.
    birthday: u.birthdate ? u.birthdate.slice(5) : '',
    phone: seePhones || manager || u.id === req.user.id ? u.phone : '',
    perms: isSuper(req.user) ? permsOf(u) : undefined,
    created_at: manager ? u.created_at : undefined
  })));
}));

// Planilla de miembros para Excel (pastores con permiso "miembros").
// CSV con ";" y BOM UTF-8: Excel en espanol lo abre con tildes y columnas correctas.
app.get('/api/members/export', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const users = await db.query('SELECT id, name, phone, ministry, role, status, birthdate, family_id, created_at FROM users ORDER BY name');
  const fams = await db.query('SELECT id, name FROM families');
  const famName = Object.fromEntries(fams.map((f) => [f.id, f.name]));
  const since = new Date(Date.now() - 90 * 86400000);
  const att = await db.query(
    "SELECT a.user_id, COUNT(*) AS n, MAX(e.starts_at) AS last_at FROM attendance a JOIN events e ON e.id = a.event_id " +
    "WHERE e.kind = 'culto' GROUP BY a.user_id"
  );
  const recent = await db.query(
    "SELECT a.user_id, COUNT(*) AS n FROM attendance a JOIN events e ON e.id = a.event_id WHERE e.kind = 'culto' AND e.starts_at >= ? GROUP BY a.user_id",
    [since]
  );
  const lastAt = Object.fromEntries(att.map((r) => [r.user_id, r.last_at]));
  const n90 = Object.fromEntries(recent.map((r) => [r.user_id, Number(r.n)]));
  const ROLE_NAMES = { miembro: 'Miembro', lider: 'Lider', pastor: 'Pastor', superadmin: 'Super Admin' };
  const day = (d) => d ? new Date(d).toLocaleDateString('en-CA', { timeZone: TZ }) : '';
  // Evita que Excel interprete un valor como formula.
  const cell = (v) => {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s) && !/^\+\d+ \d+$/.test(s)) s = "'" + s;
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  // "+56 912345678": con el espacio Excel lo deja como texto (sin el, lo muestra como 5,69E+10).
  const CODES = ['591', '593', '595', '598', '502', '503', '504', '505', '506', '507', '56', '54', '55', '57', '34', '52', '51', '58', '1'];
  const phoneText = (p) => {
    const d = String(p || '').replace(/^\+/, '');
    const c = CODES.find((x) => d.startsWith(x));
    return c ? '+' + c + ' ' + d.slice(c.length) : String(p || '');
  };
  const rows = [['Nombre', 'Telefono', 'Ministerio', 'Familia', 'Rol', 'Estado', 'Fecha de nacimiento', 'Asistencias (90 dias)', 'Ultimo culto', 'Registrado']];
  for (const u of users) {
    rows.push([u.name, phoneText(u.phone), u.ministry, famName[u.family_id] || '', ROLE_NAMES[u.role] || u.role, u.status,
      u.birthdate, n90[u.id] || 0, day(lastAt[u.id]), day(u.created_at)]);
  }
  const csv = '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="miembros-' + todayStr() + '.csv"');
  res.send(csv);
}));

// Solo el Super Admin: rol y permisos de cada persona.
app.put('/api/members/:id/access', requireUser, requireSuper, h(async (req, res) => {
  const t = await targetMember(req);
  const b = req.body || {};
  const role = ROLES.includes(b.role) ? b.role : t.role;
  // Si cambia el rol sin enviar permisos, toma los del rol.
  const perms = Array.isArray(b.perms)
    ? b.perms.filter((p) => PERMS.includes(p))
    : (role !== t.role ? ROLE_PERMS[role] : permsOf(t));
  await db.query('UPDATE users SET role=?, perms=? WHERE id=?', [role, perms.join(','), t.id]);
  broadcast({ type: 'members' });
  await refreshStreams(t.id);
  broadcast({ type: 'me' }, (u) => u.id === t.id);
  broadcast({ type: 'channels' }, (u) => u.id === t.id);
  res.json({ ok: true });
}));

// Solo el Super Admin: traspasa el cargo. El anterior queda como pastor.
app.post('/api/members/:id/transfer', requireUser, requireSuper, h(async (req, res) => {
  const t = await targetMember(req);
  if (t.status !== 'activo') throw new HttpError(400, 'El nuevo Super Admin debe tener la cuenta activa.');
  const ok = await bcrypt.compare(String((req.body || {}).password || ''), req.user.pass_hash);
  if (!ok) throw new HttpError(400, 'Confirma con tu contrasena.');
  await db.query("UPDATE users SET role='superadmin', perms='' WHERE id=?", [t.id]);
  await db.query("UPDATE users SET role='pastor', perms=? WHERE id=?", [ROLE_PERMS.pastor.join(','), req.user.id]);
  broadcast({ type: 'members' });
  await refreshStreams(t.id);
  await refreshStreams(req.user.id);
  broadcast({ type: 'me' }, (u) => u.id === t.id || u.id === req.user.id);
  res.json({ ok: true });
}));

// Aprobar, suspender o reactivar (pastores con permiso "miembros").
app.put('/api/members/:id/status', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const t = await targetMember(req);
  const status = String((req.body || {}).status || '');
  if (!['activo', 'suspendido'].includes(status)) throw new HttpError(400, 'Estado invalido.');
  await db.query('UPDATE users SET status=? WHERE id=?', [status, t.id]);
  if (status === 'suspendido') {
    await db.query('DELETE FROM sessions WHERE user_id=?', [t.id]);
    closeStreams(t.id);
  } else {
    broadcast({ type: 'me' }, (u) => u.id === t.id);
  }
  broadcast({ type: 'members' }, (u) => can(u, 'miembros') || status === 'activo');
  res.json({ ok: true });
}));

// Asignar ministerio (pastores con permiso "miembros").
app.put('/api/members/:id/ministry', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const t = await targetMember(req);
  await db.query('UPDATE users SET ministry=? WHERE id=?', [await validMinistry((req.body || {}).ministry), t.id]);
  await refreshStreams(t.id);
  broadcast({ type: 'members' });
  broadcast({ type: 'me' }, (u) => u.id === t.id);
  broadcast({ type: 'channels' }, (u) => u.id === t.id);
  res.json({ ok: true });
}));

app.post('/api/members/:id/reset-password', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const t = await targetMember(req);
  const password = String((req.body || {}).password || '');
  if (password.length < 6) throw new HttpError(400, 'La clave temporal debe tener al menos 6 caracteres.');
  await db.query('UPDATE users SET pass_hash=? WHERE id=?', [await bcrypt.hash(password, 10), t.id]);
  await db.query('DELETE FROM sessions WHERE user_id=?', [t.id]);
  closeStreams(t.id);
  res.json({ ok: true });
}));

app.delete('/api/members/:id', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const t = await targetMember(req);
  const id = t.id;
  closeStreams(id);
  await db.query("DELETE FROM messages WHERE channel_id LIKE 'dm-%' AND (channel_id LIKE ? OR channel_id LIKE ?)", ['dm-' + id + '-%', 'dm-%-' + id]);
  await db.query("DELETE FROM channels WHERE kind='direct' AND (id LIKE ? OR id LIKE ?)", ['dm-' + id + '-%', 'dm-%-' + id]);
  await db.query('DELETE FROM users WHERE id=?', [id]);
  broadcast({ type: 'members' });
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------- stats */

// Estadisticas de la iglesia (solo el Super Admin).
app.get('/api/stats', requireUser, requireSuper, h(async (req, res) => {
  const num = async (sql, params) => Number(((await db.one(sql, params)) || {}).n || 0);
  const now = Date.now();
  const d7 = new Date(now - 7 * 86400000);
  const d30 = new Date(now - 30 * 86400000);
  const users = await db.query('SELECT status, ministry, created_at FROM users');
  const active = users.filter((u) => u.status === 'activo');

  // Nuevos hermanos por mes (ultimos 6 meses, hora de la iglesia).
  const monthKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7);
  const months = [];
  const base = new Date(new Date().toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7) + '-15T12:00:00Z');
  for (let i = 5; i >= 0; i--) {
    const d = new Date(base); d.setUTCMonth(d.getUTCMonth() - i);
    months.push({ key: d.toISOString().slice(0, 7), count: 0 });
  }
  for (const u of users) {
    if (u.status === 'pendiente') continue;
    const m = months.find((x) => x.key === monthKey(u.created_at));
    if (m) m.count++;
  }

  const byMinistry = {};
  for (const u of active) { const k = u.ministry || ''; byMinistry[k] = (byMinistry[k] || 0) + 1; }

  // Asistencia de los ultimos 8 cultos con registro.
  const cultos = await db.query(
    "SELECT e.id, e.title, e.starts_at, (SELECT COUNT(*) FROM attendance a WHERE a.event_id = e.id) AS n " +
    "FROM events e WHERE e.kind = 'culto' AND e.starts_at < UTC_TIMESTAMP() " +
    'AND EXISTS(SELECT 1 FROM attendance a WHERE a.event_id = e.id) ORDER BY e.starts_at DESC LIMIT 8'
  );

  res.json({
    members: {
      active: active.length,
      pending: users.filter((u) => u.status === 'pendiente').length,
      suspended: users.filter((u) => u.status === 'suspendido').length,
      new30: users.filter((u) => u.status !== 'pendiente' && new Date(u.created_at) >= d30).length
    },
    months,
    ministries: Object.entries(byMinistry).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    attendance: cultos.reverse().map((c) => ({ id: c.id, title: c.title, starts_at: c.starts_at, count: Number(c.n) })),
    activity: {
      posts30: await num('SELECT COUNT(*) AS n FROM posts WHERE created_at >= ?', [d30]),
      prayers30: await num('SELECT COUNT(*) AS n FROM prayers WHERE created_at >= ?', [d30]),
      messages7: await num('SELECT COUNT(*) AS n FROM messages WHERE created_at >= ?', [d7]),
      activeChat7: await num('SELECT COUNT(DISTINCT user_id) AS n FROM messages WHERE created_at >= ?', [d7])
    },
    push: await num('SELECT COUNT(DISTINCT user_id) AS n FROM push_subs'),
    families: await num('SELECT COUNT(*) AS n FROM families')
  });
}));

/* ------------------------------------------------------------- families */

// Familias: agrupa a los hermanos de un mismo hogar y registra a los hijos sin cuenta.
app.get('/api/families', requireUser, h(async (req, res) => {
  const fams = await db.query('SELECT id, name FROM families ORDER BY name');
  const kids = await db.query('SELECT id, family_id, name, birthdate FROM family_children ORDER BY birthdate, name');
  const manager = can(req.user, 'miembros');
  res.json(fams.map((f) => ({
    id: f.id, name: f.name,
    // Los demas solo ven dia y mes del cumpleanos de los ninos.
    children: kids.filter((k) => k.family_id === f.id).map((k) => ({
      id: k.id, name: k.name,
      birthday: k.birthdate ? k.birthdate.slice(5) : '',
      birthdate: manager ? k.birthdate : undefined
    }))
  })));
}));

async function targetFamily(req) {
  const f = await db.one('SELECT id, name FROM families WHERE id=?', [Number(req.params.id) || 0]);
  if (!f) throw new HttpError(404, 'Familia no encontrada.');
  return f;
}

app.post('/api/families', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const name = str((req.body || {}).name, 80);
  if (!name) throw new HttpError(400, 'Escribe el nombre de la familia.');
  const r = await db.query('INSERT INTO families (name) VALUES (?)', [name]);
  broadcast({ type: 'families' });
  res.json({ id: r.insertId });
}));

app.put('/api/families/:id', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const f = await targetFamily(req);
  const name = str((req.body || {}).name, 80);
  if (!name) throw new HttpError(400, 'Escribe el nombre de la familia.');
  await db.query('UPDATE families SET name=? WHERE id=?', [name, f.id]);
  broadcast({ type: 'families' });
  res.json({ ok: true });
}));

app.delete('/api/families/:id', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const f = await targetFamily(req);
  await db.query('UPDATE users SET family_id=NULL WHERE family_id=?', [f.id]);
  await db.query('DELETE FROM family_children WHERE family_id=?', [f.id]);
  await db.query('DELETE FROM families WHERE id=?', [f.id]);
  broadcast({ type: 'families' });
  broadcast({ type: 'members' });
  res.json({ ok: true });
}));

app.put('/api/members/:id/family', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const t = await targetMember(req);
  const fid = Number((req.body || {}).family_id) || null;
  if (fid && !await db.one('SELECT id FROM families WHERE id=?', [fid])) throw new HttpError(400, 'Familia no encontrada.');
  await db.query('UPDATE users SET family_id=? WHERE id=?', [fid, t.id]);
  broadcast({ type: 'members' });
  res.json({ ok: true });
}));

app.post('/api/families/:id/children', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const f = await targetFamily(req);
  const b = req.body || {};
  const name = str(b.name, 80);
  const birthdate = str(b.birthdate, 10);
  if (!name) throw new HttpError(400, 'Escribe el nombre del hijo o hija.');
  if (birthdate && !validDate(birthdate)) throw new HttpError(400, 'Fecha de nacimiento invalida.');
  const r = await db.query('INSERT INTO family_children (family_id, name, birthdate) VALUES (?,?,?)', [f.id, name, birthdate]);
  broadcast({ type: 'families' });
  res.json({ id: r.insertId });
}));

app.delete('/api/children/:id', requireUser, requirePerm('miembros'), h(async (req, res) => {
  await db.query('DELETE FROM family_children WHERE id=?', [Number(req.params.id) || 0]);
  broadcast({ type: 'families' });
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------- posts */

app.get('/api/posts', requireUser, h(async (req, res) => {
  const before = Number(req.query.before) || 2147483647;
  const posts = await db.query(
    `SELECT p.id, p.kind, p.text, p.image, p.created_at, p.user_id,
            u.name, u.avatar, u.ministry, u.role,
            (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS likes,
            EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked
       FROM posts p JOIN users u ON u.id = p.user_id
      WHERE p.id < ?
      ORDER BY p.id DESC LIMIT 15`,
    [req.user.id, before]
  );
  const ids = posts.map((p) => p.id);
  const comments = ids.length ? await db.query(
    `SELECT c.id, c.post_id, c.text, c.created_at, c.user_id, u.name, u.avatar
       FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.post_id IN (?) ORDER BY c.id`, [ids]) : [];
  res.json(posts.map((p) => ({
    id: p.id, kind: p.kind, text: p.text, image: p.image, created_at: p.created_at,
    author: { id: p.user_id, name: p.name, avatar: p.avatar, ministry: p.ministry, role: p.role },
    likes: Number(p.likes), liked: !!Number(p.liked),
    comments: comments.filter((c) => c.post_id === p.id).map((c) => ({
      id: c.id, text: c.text, created_at: c.created_at,
      author: { id: c.user_id, name: c.name, avatar: c.avatar }
    }))
  })));
}));

app.post('/api/posts', requireUser, h(async (req, res) => {
  const b = req.body || {};
  const text = str(b.text, 2000);
  const image = str(b.image, 255);
  let kind = ['anuncio', 'testimonio', 'foto'].includes(b.kind) ? b.kind : 'foto';
  if (kind === 'anuncio' && !can(req.user, 'anuncios')) kind = 'testimonio';
  if (kind === 'foto' && !can(req.user, 'fotos')) kind = 'testimonio';
  if (!text && !image) throw new HttpError(400, 'Escribe algo o agrega una foto.');
  if (image && !/^\/img\/\d+$/.test(image)) throw new HttpError(400, 'Foto invalida.');
  if (image && !can(req.user, 'fotos')) throw new HttpError(403, 'Solo los pastores (o quien autorice el Super Admin) pueden subir fotos al muro.');
  const r = await db.query('INSERT INTO posts (user_id, kind, text, image) VALUES (?,?,?,?)',
    [req.user.id, kind, text, image]);
  broadcast({ type: 'posts', by: req.user.id });
  if (kind === 'anuncio') pushTo(null, { title: '📢 Anuncio · ' + req.user.name, body: short(text, 140) || 'Nuevo anuncio', url: '/#inicio', tag: 'post' }, req.user.id);
  if (kind === 'foto') pushTo(null, { title: '📷 ' + req.user.name + ' compartio una foto', body: short(text, 140), url: '/#inicio', tag: 'post' }, req.user.id);
  res.status(201).json({ id: r.insertId });
}));

app.delete('/api/posts/:id', requireUser, h(async (req, res) => {
  const post = await db.one('SELECT user_id FROM posts WHERE id=?', [Number(req.params.id)]);
  if (!post) throw new HttpError(404, 'Publicacion no encontrada.');
  if (post.user_id !== req.user.id && !can(req.user, 'moderar')) throw new HttpError(403, 'No puedes borrar esta publicacion.');
  await db.query('DELETE FROM posts WHERE id=?', [Number(req.params.id)]);
  broadcast({ type: 'posts' });
  res.json({ ok: true });
}));

app.post('/api/posts/:id/like', requireUser, h(async (req, res) => {
  const id = Number(req.params.id);
  const del = await db.query('DELETE FROM post_likes WHERE post_id=? AND user_id=?', [id, req.user.id]);
  if (!del.affectedRows) await db.query('INSERT IGNORE INTO post_likes (post_id, user_id) VALUES (?,?)', [id, req.user.id]);
  const n = (await db.one('SELECT COUNT(*) AS n FROM post_likes WHERE post_id=?', [id])).n;
  res.json({ liked: !del.affectedRows, likes: Number(n) });
}));

app.post('/api/posts/:id/comments', requireUser, h(async (req, res) => {
  const text = str((req.body || {}).text, 500);
  if (!text) throw new HttpError(400, 'Escribe un comentario.');
  const id = Number(req.params.id);
  if (!await db.one('SELECT id FROM posts WHERE id=?', [id])) throw new HttpError(404, 'Publicacion no encontrada.');
  const r = await db.query('INSERT INTO comments (post_id, user_id, text) VALUES (?,?,?)', [id, req.user.id, text]);
  broadcast({ type: 'posts', by: req.user.id });
  res.status(201).json({ id: r.insertId });
}));

app.delete('/api/comments/:id', requireUser, h(async (req, res) => {
  const c = await db.one('SELECT user_id FROM comments WHERE id=?', [Number(req.params.id)]);
  if (!c) throw new HttpError(404, 'Comentario no encontrado.');
  if (c.user_id !== req.user.id && !can(req.user, 'moderar')) throw new HttpError(403, 'No puedes borrar este comentario.');
  await db.query('DELETE FROM comments WHERE id=?', [Number(req.params.id)]);
  broadcast({ type: 'posts' });
  res.json({ ok: true });
}));

/* ----------------------------------------------------------- ministerios */

// Los ministerios los crea cada iglesia (pastores o quien tenga el permiso "miembros").
async function ministryList() {
  return (await db.query('SELECT name FROM ministries ORDER BY name')).map((r) => r.name);
}
async function validMinistry(value) {
  const name = str(value, 60);
  if (!name) return '';
  if (!(await ministryList()).includes(name)) throw new HttpError(400, 'Ese ministerio no existe.');
  return name;
}

app.get('/api/ministries', requireUser, h(async (req, res) => res.json(await ministryList())));

app.post('/api/ministries', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 40).replace(/\s+/g, ' ');
  if (name.length < 2) throw new HttpError(400, 'Escribe el nombre del ministerio.');
  const list = await ministryList();
  if (list.some((m) => m.toLowerCase() === name.toLowerCase())) throw new HttpError(409, 'Ese ministerio ya existe.');
  if (list.length >= 40) throw new HttpError(400, 'Llegaste al maximo de 40 ministerios.');
  await db.query('INSERT INTO ministries (name) VALUES (?)', [name]);
  let group = null;
  if (b.group) {
    group = 'g-' + crypto.randomBytes(5).toString('hex');
    await db.query("INSERT INTO channels (id, name, description, icon, kind, ministry) VALUES (?,?,?,?, 'group', ?)",
      [group, name, 'Grupo del ministerio ' + name, 'fa-users', name]);
    broadcast({ type: 'channels' });
  }
  broadcast({ type: 'ministries' });
  res.status(201).json({ ok: true, group });
}));

// Borra el ministerio: sus miembros quedan "sin asignar" y su grupo de chat
// (si tiene) se conserva pero solo lo ven los pastores, para no exponer mensajes.
app.delete('/api/ministries/:name', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const name = String(req.params.name);
  const r = await db.query('DELETE FROM ministries WHERE name=?', [name]);
  if (!r.affectedRows) throw new HttpError(404, 'Ministerio no encontrado.');
  const affected = await db.query('SELECT id FROM users WHERE ministry=?', [name]);
  await db.query("UPDATE users SET ministry='' WHERE ministry=?", [name]);
  for (const u of affected) await refreshStreams(u.id);
  broadcast({ type: 'ministries' });
  broadcast({ type: 'members' });
  broadcast({ type: 'channels' });
  res.json({ ok: true });
}));

/* ------------------------------------------------------ plan de lectura */

// El contenido de cada plan (que capitulos tocan cada dia) se calcula en el navegador;
// aqui solo se guarda que plan sigue cada uno y que dias ya leyo.
const READING_PLANS = { evangelios30: 30, salmos60: 60, nt90: 90, biblia365: 365 };

app.get('/api/reading', requireUser, h(async (req, res) => {
  const p = await db.one('SELECT plan, started_at FROM reading_plans WHERE user_id=?', [req.user.id]);
  if (!p) return res.json({ plan: null });
  const done = (await db.query('SELECT day FROM reading_done WHERE user_id=? ORDER BY day', [req.user.id])).map((r) => r.day);
  res.json({ plan: p.plan, started_at: p.started_at, done });
}));

app.put('/api/reading', requireUser, h(async (req, res) => {
  const plan = String((req.body || {}).plan || '');
  if (!READING_PLANS[plan]) throw new HttpError(400, 'Plan invalido.');
  await db.query('DELETE FROM reading_done WHERE user_id=?', [req.user.id]);
  await db.query('DELETE FROM reading_plans WHERE user_id=?', [req.user.id]);
  await db.query('INSERT INTO reading_plans (user_id, plan) VALUES (?,?)', [req.user.id, plan]);
  res.json({ plan, done: [] });
}));

app.delete('/api/reading', requireUser, h(async (req, res) => {
  await db.query('DELETE FROM reading_done WHERE user_id=?', [req.user.id]);
  await db.query('DELETE FROM reading_plans WHERE user_id=?', [req.user.id]);
  res.json({ ok: true });
}));

app.post('/api/reading/day', requireUser, h(async (req, res) => {
  const p = await db.one('SELECT plan FROM reading_plans WHERE user_id=?', [req.user.id]);
  if (!p) throw new HttpError(400, 'Primero elige un plan de lectura.');
  const day = Number((req.body || {}).day);
  if (!Number.isInteger(day) || day < 1 || day > READING_PLANS[p.plan]) throw new HttpError(400, 'Dia invalido.');
  if ((req.body || {}).done) await db.query('INSERT IGNORE INTO reading_done (user_id, day) VALUES (?,?)', [req.user.id, day]);
  else await db.query('DELETE FROM reading_done WHERE user_id=? AND day=?', [req.user.id, day]);
  res.json({ ok: true });
}));

/* ---------------------------------------------------------- devocionales */

// Un devocional por dia, escrito por los pastores (permiso "predicas").
const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const devoOut = (d) => d && { id: d.id, day: d.day, title: d.title, verse_ref: d.verse_ref, text: d.text, author: d.author || '' };

app.get('/api/devotionals/today', requireUser, h(async (req, res) => {
  const d = await db.one('SELECT d.*, u.name AS author FROM devotionals d LEFT JOIN users u ON u.id = d.user_id WHERE d.day = ?', [todayStr()]);
  res.json(devoOut(d) || null);
}));

app.get('/api/devotionals', requireUser, requirePerm('predicas'), h(async (req, res) => {
  const rows = await db.query('SELECT d.*, u.name AS author FROM devotionals d LEFT JOIN users u ON u.id = d.user_id WHERE d.day >= ? ORDER BY d.day LIMIT 120',
    [new Date(Date.now() - 7 * 86400000).toLocaleDateString('en-CA', { timeZone: TZ })]);
  res.json({ today: todayStr(), items: rows.map(devoOut) });
}));

app.post('/api/devotionals', requireUser, requirePerm('predicas'), h(async (req, res) => {
  const b = req.body || {};
  const day = str(b.day, 10);
  const title = str(b.title, 160);
  const text = str(b.text, 8000);
  if (!validDate(day)) throw new HttpError(400, 'Elige la fecha.');
  if (title.length < 3) throw new HttpError(400, 'Escribe el titulo.');
  if (text.length < 10) throw new HttpError(400, 'Escribe la reflexion.');
  if (await db.one('SELECT id FROM devotionals WHERE day=?', [day])) throw new HttpError(409, 'Ya hay un devocional para ese dia.');
  await db.query('INSERT INTO devotionals (day, title, verse_ref, text, user_id) VALUES (?,?,?,?,?)', [day, title, str(b.verse_ref, 80), text, req.user.id]);
  broadcast({ type: 'devotional' });
  res.status(201).json({ ok: true });
}));

app.delete('/api/devotionals/:id', requireUser, requirePerm('predicas'), h(async (req, res) => {
  await db.query('DELETE FROM devotionals WHERE id=?', [Number(req.params.id)]);
  broadcast({ type: 'devotional' });
  res.json({ ok: true });
}));

/* ------------------------------------------------- transmision en vivo */

// El pastor avisa que estan transmitiendo (YouTube, Facebook...) y aparece un aviso en Inicio.
async function metaGet(k) { const r = await db.one('SELECT v FROM app_meta WHERE k=?', [k]); return r ? r.v : ''; }
async function metaSet(k, v) {
  await db.query('DELETE FROM app_meta WHERE k=?', [k]);
  await db.query('INSERT INTO app_meta (k, v) VALUES (?,?)', [k, String(v).slice(0, 255)]);
}

app.get('/api/live', requireUser, h(async (req, res) => {
  res.json({ on: (await metaGet('live_on')) === '1', url: await metaGet('live_url'), title: await metaGet('live_title') });
}));

app.put('/api/live', requireUser, requirePerm('anuncios'), h(async (req, res) => {
  const b = req.body || {};
  const on = !!b.on;
  const url = str(b.url, 255);
  const title = str(b.title, 100) || 'Culto en vivo';
  if (on && !/^https?:\/\/\S+$/.test(url)) throw new HttpError(400, 'Pega el enlace de la transmision (YouTube, Facebook...).');
  const wasOn = (await metaGet('live_on')) === '1';
  await metaSet('live_on', on ? '1' : '0');
  if (url) await metaSet('live_url', url);
  await metaSet('live_title', title);
  broadcast({ type: 'live' });
  if (on && !wasOn) pushTo(null, { title: '🔴 Estamos en vivo', body: title + ' · Toca para verlo', url: '/#inicio', tag: 'live' }, req.user.id);
  res.json({ ok: true });
}));

/* ------------------------------------------------------------- encuestas */

async function pollsFor(userId) {
  const polls = await db.query(
    `SELECT * FROM polls WHERE closed = 0 AND (closes_at IS NULL OR closes_at > UTC_TIMESTAMP())
        OR created_at > UTC_TIMESTAMP() - INTERVAL 336 HOUR
      ORDER BY id DESC LIMIT 10`);
  if (!polls.length) return [];
  const ids = polls.map((p) => p.id);
  const opts = await db.query('SELECT id, poll_id, text FROM poll_options WHERE poll_id IN (?) ORDER BY pos, id', [ids]);
  const counts = await db.query('SELECT option_id, COUNT(*) AS n FROM poll_votes WHERE poll_id IN (?) GROUP BY option_id', [ids]);
  const voters = await db.query('SELECT poll_id, COUNT(DISTINCT user_id) AS n FROM poll_votes WHERE poll_id IN (?) GROUP BY poll_id', [ids]);
  const mine = await db.query('SELECT option_id FROM poll_votes WHERE poll_id IN (?) AND user_id = ?', [ids, userId]);
  const cnt = {}; counts.forEach((c) => { cnt[c.option_id] = Number(c.n); });
  const vt = {}; voters.forEach((v) => { vt[v.poll_id] = Number(v.n); });
  const my = new Set(mine.map((m) => m.option_id));
  const now = Date.now();
  return polls.map((p) => ({
    id: p.id, question: p.question, multi: !!Number(p.multi), closes_at: p.closes_at, created_at: p.created_at,
    open: !Number(p.closed) && (!p.closes_at || new Date(p.closes_at).getTime() > now),
    voters: vt[p.id] || 0,
    options: opts.filter((o) => o.poll_id === p.id).map((o) => ({ id: o.id, text: o.text, votes: cnt[o.id] || 0, mine: my.has(o.id) }))
  }));
}

app.get('/api/polls', requireUser, h(async (req, res) => res.json(await pollsFor(req.user.id))));

app.post('/api/polls', requireUser, requirePerm('anuncios'), h(async (req, res) => {
  const b = req.body || {};
  const question = str(b.question, 200);
  const options = (Array.isArray(b.options) ? b.options : []).map((o) => str(o, 100)).filter(Boolean);
  if (question.length < 5) throw new HttpError(400, 'Escribe la pregunta.');
  if (options.length < 2) throw new HttpError(400, 'Agrega al menos 2 opciones.');
  if (options.length > 8) throw new HttpError(400, 'Maximo 8 opciones.');
  const days = Math.min(Math.max(Number(b.days) || 0, 0), 60);
  const closes = days ? new Date(Date.now() + days * 86400000) : null;
  const r = await db.query('INSERT INTO polls (question, multi, closes_at, user_id) VALUES (?,?,?,?)', [question, b.multi ? 1 : 0, closes, req.user.id]);
  for (let i = 0; i < options.length; i++) await db.query('INSERT INTO poll_options (poll_id, text, pos) VALUES (?,?,?)', [r.insertId, options[i], i]);
  broadcast({ type: 'polls', by: req.user.id });
  pushTo(null, { title: '📊 Nueva encuesta', body: question, url: '/#inicio', tag: 'poll' }, req.user.id);
  res.status(201).json({ id: r.insertId });
}));

app.post('/api/polls/:id/vote', requireUser, h(async (req, res) => {
  const id = Number(req.params.id);
  const p = (await pollsFor(req.user.id)).find((x) => x.id === id);
  if (!p) throw new HttpError(404, 'Encuesta no encontrada.');
  if (!p.open) throw new HttpError(400, 'Esta encuesta ya cerro.');
  const valid = new Set(p.options.map((o) => o.id));
  let chosen = [...new Set((Array.isArray((req.body || {}).options) ? req.body.options : []).map(Number))].filter((o) => valid.has(o));
  if (!p.multi) chosen = chosen.slice(0, 1);
  await db.query('DELETE FROM poll_votes WHERE poll_id=? AND user_id=?', [id, req.user.id]);
  for (const o of chosen) await db.query('INSERT INTO poll_votes (poll_id, option_id, user_id) VALUES (?,?,?)', [id, o, req.user.id]);
  broadcast({ type: 'polls', by: req.user.id });
  res.json((await pollsFor(req.user.id)).find((x) => x.id === id));
}));

app.put('/api/polls/:id/close', requireUser, requirePerm('anuncios'), h(async (req, res) => {
  await db.query('UPDATE polls SET closed=1 WHERE id=?', [Number(req.params.id)]);
  broadcast({ type: 'polls' });
  res.json({ ok: true });
}));

app.delete('/api/polls/:id', requireUser, requirePerm('anuncios'), h(async (req, res) => {
  await db.query('DELETE FROM polls WHERE id=?', [Number(req.params.id)]);
  broadcast({ type: 'polls' });
  res.json({ ok: true });
}));

/* ------------------------------------------------------- galeria de fotos */

// Albumes por evento. Solo quien tiene el permiso "fotos" (pastores) crea y sube.
const imageId = (url) => Number((/^\/img\/(\d+)$/.exec(url || '') || [])[1] || 0);

app.get('/api/albums', requireUser, h(async (req, res) => {
  const rows = await db.query(
    `SELECT a.*, (SELECT COUNT(*) FROM album_photos p WHERE p.album_id = a.id) AS n,
            (SELECT p.image FROM album_photos p WHERE p.album_id = a.id ORDER BY p.id LIMIT 1) AS cover
       FROM albums a ORDER BY a.day DESC, a.id DESC LIMIT 200`);
  res.json(rows.map((a) => ({ id: a.id, title: a.title, description: a.description, day: a.day, count: Number(a.n), cover: a.cover || '' })));
}));

app.get('/api/albums/:id', requireUser, h(async (req, res) => {
  const a = await db.one('SELECT * FROM albums WHERE id=?', [Number(req.params.id)]);
  if (!a) throw new HttpError(404, 'Album no encontrado.');
  const photos = await db.query('SELECT id, image FROM album_photos WHERE album_id=? ORDER BY id', [a.id]);
  res.json({ id: a.id, title: a.title, description: a.description, day: a.day, photos });
}));

app.post('/api/albums', requireUser, requirePerm('fotos'), h(async (req, res) => {
  const b = req.body || {};
  const title = str(b.title, 120);
  const day = str(b.day, 10);
  if (title.length < 3) throw new HttpError(400, 'Escribe el nombre del album.');
  if (day && !validDate(day)) throw new HttpError(400, 'Fecha invalida.');
  const r = await db.query('INSERT INTO albums (title, description, day, user_id) VALUES (?,?,?,?)', [title, str(b.description, 500), day, req.user.id]);
  broadcast({ type: 'albums', by: req.user.id });
  res.status(201).json({ id: r.insertId });
}));

app.post('/api/albums/:id/photos', requireUser, requirePerm('fotos'), h(async (req, res) => {
  const a = await db.one('SELECT id, title FROM albums WHERE id=?', [Number(req.params.id)]);
  if (!a) throw new HttpError(404, 'Album no encontrado.');
  const images = (Array.isArray((req.body || {}).images) ? req.body.images : []).filter((u) => imageId(u)).slice(0, 50);
  if (!images.length) throw new HttpError(400, 'No hay fotos para agregar.');
  const before = Number((await db.one('SELECT COUNT(*) AS n FROM album_photos WHERE album_id=?', [a.id])).n);
  for (const img of images) await db.query('INSERT INTO album_photos (album_id, image, user_id) VALUES (?,?,?)', [a.id, img, req.user.id]);
  broadcast({ type: 'albums', by: req.user.id });
  // Avisa solo la primera vez que el album recibe fotos, para no llenar de notificaciones.
  if (!before) pushTo(null, { title: '📷 Nuevas fotos: ' + a.title, body: images.length + (images.length === 1 ? ' foto' : ' fotos') + ' en la galeria', url: '/#fotos', tag: 'album-' + a.id }, req.user.id);
  res.status(201).json({ ok: true, added: images.length });
}));

app.delete('/api/photos/:id', requireUser, requirePerm('fotos'), h(async (req, res) => {
  const p = await db.one('SELECT id, image FROM album_photos WHERE id=?', [Number(req.params.id)]);
  if (!p) throw new HttpError(404, 'Foto no encontrada.');
  await db.query('DELETE FROM album_photos WHERE id=?', [p.id]);
  if (imageId(p.image)) await db.query('DELETE FROM images WHERE id=?', [imageId(p.image)]);
  broadcast({ type: 'albums' });
  res.json({ ok: true });
}));

app.delete('/api/albums/:id', requireUser, requirePerm('fotos'), h(async (req, res) => {
  const id = Number(req.params.id);
  const photos = await db.query('SELECT image FROM album_photos WHERE album_id=?', [id]);
  const ids = photos.map((p) => imageId(p.image)).filter(Boolean);
  await db.query('DELETE FROM albums WHERE id=?', [id]);
  if (ids.length) await db.query('DELETE FROM images WHERE id IN (?)', [ids]);
  broadcast({ type: 'albums' });
  res.json({ ok: true });
}));

/* -------------------------------------------------------------- prayers */

/* Estados de una peticion:
   - aprobada: la ve toda la iglesia.
   - pendiente: la envio un miembro y espera que un pastor la revise.
   - privada: solo la ven quien la escribio y los pastores (permiso "oracion"). */
const isPrayerAdmin = (u) => can(u, 'oracion');

app.get('/api/prayers', requireUser, h(async (req, res) => {
  const admin = isPrayerAdmin(req.user);
  const rows = await db.query(
    `SELECT p.id, p.text, p.anonymous, p.answered, p.status, p.created_at, p.user_id, u.name, u.avatar,
            (SELECT COUNT(*) FROM prayer_supports s WHERE s.prayer_id = p.id) AS supports,
            EXISTS(SELECT 1 FROM prayer_supports s WHERE s.prayer_id = p.id AND s.user_id = ?) AS supported
       FROM prayers p JOIN users u ON u.id = p.user_id
      ${admin ? '' : "WHERE p.status = 'aprobada' OR p.user_id = ?"}
      ORDER BY p.answered ASC, p.id DESC LIMIT 150`, admin ? [req.user.id] : [req.user.id, req.user.id]);
  res.json(rows.map((p) => {
    const mine = p.user_id === req.user.id;
    // Los pastores ven el nombre aunque sea anonima, para poder acompanar a la persona.
    const hidden = p.anonymous && !mine && !admin;
    return {
      id: p.id, text: p.text, anonymous: !!p.anonymous, answered: !!p.answered, status: p.status,
      created_at: p.created_at, mine, canManage: mine || admin,
      author: hidden ? null : { id: p.user_id, name: p.name, avatar: p.avatar },
      supports: Number(p.supports), supported: !!Number(p.supported)
    };
  }));
}));

app.post('/api/prayers', requireUser, h(async (req, res) => {
  const b = req.body || {};
  const text = str(b.text, 1000);
  if (text.length < 5) throw new HttpError(400, 'Cuentanos un poco mas sobre tu peticion.');
  const admin = isPrayerAdmin(req.user);
  let status = 'aprobada';
  if (b.private) status = 'privada';
  else if (!admin) {
    // Freno: un miembro puede tener como maximo 2 peticiones esperando revision.
    const waiting = (await db.one("SELECT COUNT(*) AS n FROM prayers WHERE user_id=? AND status='pendiente'", [req.user.id])).n;
    if (Number(waiting) >= 2) throw new HttpError(429, 'Ya tienes peticiones esperando revision. Espera a que un pastor las revise.');
    status = 'pendiente';
  }
  await db.query('INSERT INTO prayers (user_id, text, anonymous, status) VALUES (?,?,?,?)', [req.user.id, text, b.anonymous ? 1 : 0, status]);
  if (status === 'aprobada') {
    broadcast({ type: 'prayers', by: req.user.id });
    pushTo(null, { title: '🙏 Peticion de oracion', body: short(text, 140), url: '/#oracion', tag: 'prayer' }, req.user.id);
  } else {
    broadcast({ type: 'prayers', by: req.user.id, review: status === 'pendiente' }, isPrayerAdmin);
    pushTo(isPrayerAdmin, { title: status === 'pendiente' ? '🙏 Peticion por revisar' : '🔒 Peticion privada para pastores', body: short(text, 140), url: '/#oracion', tag: 'prayer-review' }, req.user.id);
  }
  res.status(201).json({ ok: true, status });
}));

app.post('/api/prayers/:id/pray', requireUser, h(async (req, res) => {
  const id = Number(req.params.id);
  const p = await db.one('SELECT user_id, status FROM prayers WHERE id=?', [id]);
  if (!p || (p.status !== 'aprobada' && p.user_id !== req.user.id && !isPrayerAdmin(req.user))) {
    throw new HttpError(404, 'Peticion no encontrada.');
  }
  const del = await db.query('DELETE FROM prayer_supports WHERE prayer_id=? AND user_id=?', [id, req.user.id]);
  if (!del.affectedRows) await db.query('INSERT IGNORE INTO prayer_supports (prayer_id, user_id) VALUES (?,?)', [id, req.user.id]);
  const n = (await db.one('SELECT COUNT(*) AS n FROM prayer_supports WHERE prayer_id=?', [id])).n;
  res.json({ supported: !del.affectedRows, supports: Number(n) });
}));

async function managePrayer(req) {
  const p = await db.one('SELECT user_id FROM prayers WHERE id=?', [Number(req.params.id)]);
  if (!p) throw new HttpError(404, 'Peticion no encontrada.');
  if (p.user_id !== req.user.id && !can(req.user, 'oracion')) throw new HttpError(403, 'No puedes modificar esta peticion.');
}

app.put('/api/prayers/:id/answered', requireUser, h(async (req, res) => {
  await managePrayer(req);
  await db.query('UPDATE prayers SET answered=? WHERE id=?', [(req.body || {}).answered ? 1 : 0, Number(req.params.id)]);
  broadcast({ type: 'prayers' });
  res.json({ ok: true });
}));

// Un pastor publica una peticion pendiente (o la deja solo para pastores).
app.put('/api/prayers/:id/status', requireUser, requirePerm('oracion'), h(async (req, res) => {
  const status = (req.body || {}).status;
  if (!['aprobada', 'privada'].includes(status)) throw new HttpError(400, 'Estado invalido.');
  const p = await db.one('SELECT id, text, status, user_id FROM prayers WHERE id=?', [Number(req.params.id)]);
  if (!p) throw new HttpError(404, 'Peticion no encontrada.');
  await db.query('UPDATE prayers SET status=? WHERE id=?', [status, p.id]);
  broadcast({ type: 'prayers' });
  if (status === 'aprobada' && p.status !== 'aprobada') {
    pushTo(null, { title: '🙏 Peticion de oracion', body: short(p.text, 140), url: '/#oracion', tag: 'prayer' }, req.user.id);
  }
  res.json({ ok: true });
}));

app.delete('/api/prayers/:id', requireUser, h(async (req, res) => {
  await managePrayer(req);
  await db.query('DELETE FROM prayers WHERE id=?', [Number(req.params.id)]);
  broadcast({ type: 'prayers' });
  res.json({ ok: true });
}));

/* --------------------------------------------------------------- events */

app.get('/api/events', requireUser, h(async (req, res) => {
  const past = req.query.past === '1';
  const me = req.user.id;
  const rows = await db.query(
    `SELECT e.*,
       (SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id = e.id AND r.answer = 'si') AS going,
       (SELECT answer FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = ?) AS my_rsvp,
       (SELECT COUNT(*) FROM attendance a WHERE a.event_id = e.id) AS present,
       EXISTS(SELECT 1 FROM attendance a WHERE a.event_id = e.id AND a.user_id = ?) AS here
     FROM events e ` +
    (past
      ? 'WHERE e.starts_at < UTC_TIMESTAMP() ORDER BY e.starts_at DESC LIMIT 50'
      : 'WHERE e.starts_at >= UTC_TIMESTAMP() - INTERVAL 4 HOUR ORDER BY e.starts_at ASC LIMIT 100'),
    [me, me]
  );
  const pastoral = can(req.user, 'miembros');
  res.json(rows.map((e) => ({
    id: e.id, title: e.title, description: e.description, place: e.place,
    kind: e.kind, starts_at: e.starts_at,
    going: Number(e.going), myRsvp: e.my_rsvp || '', here: !!Number(e.here),
    present: pastoral ? Number(e.present) : undefined
  })));
}));

// "Voy" / "No puedo" a un evento.
app.post('/api/events/:id/rsvp', requireUser, h(async (req, res) => {
  const id = Number(req.params.id);
  const answer = (req.body || {}).answer;
  const ev = await db.one('SELECT id FROM events WHERE id=?', [id]);
  if (!ev) throw new HttpError(404, 'Evento no encontrado.');
  await db.query('DELETE FROM event_rsvps WHERE event_id=? AND user_id=?', [id, req.user.id]);
  if (answer === 'si' || answer === 'no') {
    await db.query('INSERT INTO event_rsvps (event_id, user_id, answer) VALUES (?,?,?)', [id, req.user.id, answer]);
  }
  const going = (await db.one("SELECT COUNT(*) AS n FROM event_rsvps WHERE event_id=? AND answer='si'", [id])).n;
  res.json({ myRsvp: answer === 'si' || answer === 'no' ? answer : '', going: Number(going) });
}));

// Asistencia: cada uno marca "Estoy presente" desde 1 hora antes hasta 4 horas despues del inicio.
app.post('/api/events/:id/checkin', requireUser, h(async (req, res) => {
  const ev = await db.one('SELECT id, starts_at FROM events WHERE id=?', [Number(req.params.id)]);
  if (!ev) throw new HttpError(404, 'Evento no encontrado.');
  const diff = Date.now() - new Date(ev.starts_at).getTime();
  if (diff < -3600000 || diff > 4 * 3600000) throw new HttpError(400, 'La asistencia se marca durante el evento (desde 1 hora antes).');
  await db.query('INSERT IGNORE INTO attendance (event_id, user_id) VALUES (?,?)', [ev.id, req.user.id]);
  res.json({ here: true });
}));

// Pastores: quienes van, quienes asistieron, y marcar asistencia a mano.
app.get('/api/events/:id/people', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const id = Number(req.params.id);
  const rsvps = await db.query('SELECT user_id, answer FROM event_rsvps WHERE event_id=?', [id]);
  const present = await db.query('SELECT user_id FROM attendance WHERE event_id=?', [id]);
  res.json({ rsvps: rsvps.map((r) => ({ id: r.user_id, answer: r.answer })), present: present.map((r) => r.user_id) });
}));

app.put('/api/events/:id/attendance/:userId', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const id = Number(req.params.id);
  const uid = Number(req.params.userId);
  if (!await db.one('SELECT id FROM events WHERE id=?', [id])) throw new HttpError(404, 'Evento no encontrado.');
  if ((req.body || {}).present) await db.query('INSERT IGNORE INTO attendance (event_id, user_id) VALUES (?,?)', [id, uid]);
  else await db.query('DELETE FROM attendance WHERE event_id=? AND user_id=?', [id, uid]);
  res.json({ ok: true });
}));

// Pastores: hermanos que no vienen a los cultos hace 3 semanas o mas.
app.get('/api/attendance/absent', requireUser, requirePerm('miembros'), h(async (req, res) => {
  const since = new Date(Date.now() - 21 * 86400000);
  const cultos = await db.query(
    "SELECT e.id FROM events e WHERE e.kind = 'culto' AND e.starts_at < UTC_TIMESTAMP() AND e.starts_at >= ? AND EXISTS(SELECT 1 FROM attendance a WHERE a.event_id = e.id)",
    [since]
  );
  const rows = await db.query(
    `SELECT u.id, u.name, u.avatar, u.phone,
       (SELECT MAX(e.starts_at) FROM attendance a JOIN events e ON e.id = a.event_id WHERE a.user_id = u.id AND e.kind = 'culto') AS last_at
     FROM users u WHERE u.status = 'activo' ORDER BY u.name`
  );
  const absent = rows.filter((u) => !u.last_at || new Date(u.last_at) < since);
  res.json({ cultosConAsistencia: cultos.length, absent: absent.map((u) => ({ id: u.id, name: u.name, avatar: u.avatar, phone: u.phone, last_at: u.last_at })) });
}));

app.post('/api/events', requireUser, requirePerm('eventos'), h(async (req, res) => {
  const b = req.body || {};
  const title = str(b.title, 120);
  const start = new Date(b.starts_at);
  const kind = ['culto', 'actividad', 'reunion', 'especial'].includes(b.kind) ? b.kind : 'culto';
  if (title.length < 3) throw new HttpError(400, 'Escribe el nombre del evento.');
  if (isNaN(start.getTime())) throw new HttpError(400, 'Fecha y hora invalidas.');
  const repeat = Math.min(Math.max(Number(b.repeatWeeks) || 1, 1), 26);
  for (let i = 0; i < repeat; i++) {
    const d = new Date(start.getTime() + i * 7 * 24 * 3600 * 1000);
    await db.query('INSERT INTO events (title, description, place, kind, starts_at, user_id) VALUES (?,?,?,?,?,?)',
      [title, str(b.description, 2000), str(b.place, 160), kind, d, req.user.id]);
  }
  broadcast({ type: 'events', by: req.user.id });
  pushTo(null, { title: '📅 Nuevo evento: ' + title, body: fmtWhen(start) + (b.place ? ' · ' + str(b.place, 160) : ''), url: '/#agenda', tag: 'event' }, req.user.id);
  res.status(201).json({ ok: true, created: repeat });
}));

app.delete('/api/events/:id', requireUser, requirePerm('eventos'), h(async (req, res) => {
  await db.query('DELETE FROM events WHERE id=?', [Number(req.params.id)]);
  broadcast({ type: 'events' });
  res.json({ ok: true });
}));

/* -------------------------------------------------------------- sermons */

app.get('/api/sermons', requireUser, h(async (req, res) => {
  const rows = await db.query(
    'SELECT s.*, n.text AS my_note FROM sermons s LEFT JOIN sermon_notes n ON n.sermon_id = s.id AND n.user_id = ? ORDER BY s.preached_on DESC, s.id DESC LIMIT 100',
    [req.user.id]);
  res.json(rows.map((s) => ({
    id: s.id, title: s.title, preacher: s.preacher, preached_on: s.preached_on,
    bible_ref: s.bible_ref, youtube_id: s.youtube_id, notes: s.notes, myNote: s.my_note || ''
  })));
}));

// Apuntes personales de cada hermano sobre una predica (solo los ve el).
app.put('/api/sermons/:id/note', requireUser, h(async (req, res) => {
  const id = Number(req.params.id);
  const text = String((req.body || {}).text || '').slice(0, 20000);
  if (!await db.one('SELECT id FROM sermons WHERE id=?', [id])) throw new HttpError(404, 'Predica no encontrada.');
  await db.query('DELETE FROM sermon_notes WHERE user_id=? AND sermon_id=?', [req.user.id, id]);
  if (text.trim()) await db.query('INSERT INTO sermon_notes (user_id, sermon_id, text) VALUES (?,?,?)', [req.user.id, id, text]);
  res.json({ ok: true });
}));

app.post('/api/sermons', requireUser, requirePerm('predicas'), h(async (req, res) => {
  const b = req.body || {};
  const title = str(b.title, 160);
  const preachedOn = str(b.preached_on, 10);
  const yt = b.youtube ? youtubeId(b.youtube) : '';
  if (title.length < 3) throw new HttpError(400, 'Escribe el titulo de la predica.');
  if (preachedOn && !validDate(preachedOn)) throw new HttpError(400, 'Fecha invalida.');
  if (b.youtube && !yt) throw new HttpError(400, 'El enlace de YouTube no es valido.');
  await db.query('INSERT INTO sermons (title, preacher, preached_on, bible_ref, youtube_id, notes, user_id) VALUES (?,?,?,?,?,?,?)',
    [title, str(b.preacher, 80), preachedOn, str(b.bible_ref, 80), yt, str(b.notes, 5000), req.user.id]);
  broadcast({ type: 'sermons', by: req.user.id });
  pushTo(null, { title: '🎙️ Nueva predica', body: title + (b.preacher ? ' · ' + str(b.preacher, 80) : ''), url: '/#predicas', tag: 'sermon' }, req.user.id);
  res.status(201).json({ ok: true });
}));

app.delete('/api/sermons/:id', requireUser, requirePerm('predicas'), h(async (req, res) => {
  await db.query('DELETE FROM sermons WHERE id=?', [Number(req.params.id)]);
  broadcast({ type: 'sermons' });
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------- biblia */

// Reina-Valera 1909 (dominio publico) desde api.getbible.net.
// Se guarda en memoria para no pedir el mismo capitulo dos veces.
const bibleCache = new Map();
app.get('/api/bible/:book/:chapter', requireUser, h(async (req, res) => {
  const book = Number(req.params.book);
  const chapter = Number(req.params.chapter);
  if (!Number.isInteger(book) || book < 1 || book > 66 || !Number.isInteger(chapter) || chapter < 1 || chapter > 150) {
    throw new HttpError(400, 'Libro o capitulo invalido.');
  }
  const key = book + '/' + chapter;
  let data = bibleCache.get(key);
  if (!data) {
    let r;
    try {
      r = await fetch('https://api.getbible.net/v2/valera/' + book + '/' + chapter + '.json', { signal: AbortSignal.timeout(10000) });
    } catch (e) {
      throw new HttpError(502, 'No se pudo cargar la Biblia. Intenta de nuevo en un momento.');
    }
    if (r.status === 404) throw new HttpError(404, 'Ese capitulo no existe.');
    if (!r.ok) throw new HttpError(502, 'No se pudo cargar la Biblia. Intenta de nuevo en un momento.');
    const j = await r.json();
    data = {
      book: j.book_name,
      chapter: j.chapter,
      verses: (j.verses || []).map((v) => ({ n: v.verse, t: String(v.text || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() }))
    };
    bibleCache.set(key, data);
    if (bibleCache.size > 500) bibleCache.delete(bibleCache.keys().next().value);
  }
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.json(data);
}));

/* ----------------------------------------------------------------- chat */

function dmMembers(channelId) {
  const m = /^dm-(\d+)-(\d+)$/.exec(channelId);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

// Un grupo con ministerio solo lo ven los de ese ministerio, los pastores y el Super Admin.
// Los grupos sin ministerio (General, etc.) son para todos.
const seesAllGroups = (u) => isSuper(u) || u.role === 'pastor';
function canSeeGroup(user, channel) {
  return !channel.ministry || seesAllGroups(user) || channel.ministry === user.ministry;
}

function canAccessChannel(user, channel) {
  if (!channel) return false;
  if (channel.kind === 'group') return canSeeGroup(user, channel);
  const ids = dmMembers(channel.id);
  return !!ids && ids.includes(user.id);
}

async function getChannel(req) {
  const ch = await db.one('SELECT * FROM channels WHERE id=?', [String(req.params.id)]);
  if (!canAccessChannel(req.user, ch)) throw new HttpError(404, 'Chat no encontrado.');
  return ch;
}

app.get('/api/channels', requireUser, h(async (req, res) => {
  const me = req.user.id;
  const rows = await db.query(
    `SELECT c.*, m.id AS last_id, m.text AS last_text, m.image AS last_image, m.created_at AS last_at, u.name AS last_name
       FROM channels c
       LEFT JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE channel_id = c.id)
       LEFT JOIN users u ON u.id = m.user_id
      WHERE c.kind = 'group' OR c.id LIKE ? OR c.id LIKE ?
      ORDER BY (c.kind = 'group') DESC, (c.id = 'general') DESC, COALESCE(m.id, 0) DESC, c.created_at`,
    ['dm-' + me + '-%', 'dm-%-' + me]
  );
  const peers = {};
  const peerIds = rows.filter((c) => c.kind === 'direct').map((c) => dmMembers(c.id).find((x) => x !== me));
  if (peerIds.length) {
    (await db.query('SELECT id, name, avatar FROM users WHERE id IN (?)', [peerIds])).forEach((u) => { peers[u.id] = u; });
  }
  const list = [];
  for (const c of rows) {
    if (c.kind === 'group' && !canSeeGroup(req.user, c)) continue;
    const item = {
      id: c.id, kind: c.kind, name: c.name, description: c.description, icon: c.icon, avatar: '', ministry: c.ministry || '',
      last: c.last_id ? { id: c.last_id, text: c.last_text, image: !!c.last_image, at: c.last_at, name: c.last_name } : null
    };
    if (c.kind === 'direct') {
      const ids = dmMembers(c.id);
      if (!ids || !ids.includes(me)) continue;
      const peer = peers[ids.find((x) => x !== me)];
      if (!peer) continue;
      item.name = peer.name;
      item.avatar = peer.avatar;
      item.peerId = peer.id;
      item.description = 'Mensaje privado';
    }
    list.push(item);
  }
  res.json(list);
}));

app.post('/api/channels', requireUser, requirePerm('grupos'), h(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 80);
  if (name.length < 3) throw new HttpError(400, 'Escribe el nombre del grupo.');
  const id = 'g-' + crypto.randomBytes(5).toString('hex');
  const icon = /^fa-[a-z0-9-]+$/.test(b.icon || '') ? b.icon : 'fa-users';
  await db.query("INSERT INTO channels (id, name, description, icon, kind, ministry) VALUES (?,?,?,?, 'group', ?)",
    [id, name, str(b.description, 160), icon, await validMinistry(b.ministry)]);
  broadcast({ type: 'channels' });
  res.status(201).json({ id });
}));

app.delete('/api/channels/:id', requireUser, requirePerm('grupos'), h(async (req, res) => {
  const ch = await getChannel(req);
  if (ch.kind !== 'group') throw new HttpError(400, 'Solo se pueden borrar grupos.');
  if (ch.id === 'general') throw new HttpError(400, 'El grupo General no se puede borrar.');
  await db.query('DELETE FROM channels WHERE id=?', [ch.id]);
  broadcast({ type: 'channels' });
  res.json({ ok: true });
}));

app.post('/api/channels/dm', requireUser, h(async (req, res) => {
  const peerId = Number((req.body || {}).userId);
  if (!peerId || peerId === req.user.id) throw new HttpError(400, 'Miembro invalido.');
  const peer = await db.one('SELECT id FROM users WHERE id=?', [peerId]);
  if (!peer) throw new HttpError(404, 'Miembro no encontrado.');
  const a = Math.min(peerId, req.user.id);
  const b = Math.max(peerId, req.user.id);
  const id = 'dm-' + a + '-' + b;
  await db.query("INSERT IGNORE INTO channels (id, name, kind, icon) VALUES (?, 'Privado', 'direct', '')", [id]);
  res.json({ id });
}));

app.get('/api/channels/:id/messages', requireUser, h(async (req, res) => {
  const ch = await getChannel(req);
  const after = Number(req.query.after) || 0;
  const rows = await db.query(
    `SELECT * FROM (
       SELECT m.id, m.text, m.image, m.created_at, m.user_id, u.name, u.avatar
         FROM messages m JOIN users u ON u.id = m.user_id
        WHERE m.channel_id = ? AND m.id > ?
        ORDER BY m.id DESC LIMIT 200
     ) t ORDER BY id ASC`, [ch.id, after]);
  res.json(rows.map((m) => ({
    id: m.id, text: m.text, image: m.image, created_at: m.created_at,
    author: { id: m.user_id, name: m.name, avatar: m.avatar }
  })));
}));

app.post('/api/channels/:id/messages', requireUser, h(async (req, res) => {
  const ch = await getChannel(req);
  const b = req.body || {};
  const text = str(b.text, 1000);
  const image = str(b.image, 255);
  if (!text && !image) throw new HttpError(400, 'Mensaje vacio.');
  if (image && !/^\/img\/\d+$/.test(image)) throw new HttpError(400, 'Foto invalida.');
  const r = await db.query('INSERT INTO messages (channel_id, user_id, text, image) VALUES (?,?,?,?)',
    [ch.id, req.user.id, text, image]);
  const payload = { type: 'message', channel: ch.id, id: r.insertId, by: req.user.id, name: req.user.name, text: text || '📷 Foto' };
  const members = ch.kind === 'direct' ? dmMembers(ch.id) : null;
  broadcast(payload, members ? (u) => members.includes(u.id) : (u) => canSeeGroup(u, ch));
  pushTo(members ? (u) => members.includes(u.id) : (u) => canSeeGroup(u, ch), {
    title: ch.kind === 'group' ? req.user.name + ' · ' + ch.name : req.user.name,
    body: short(text, 140) || '📷 Foto', url: '/#chat', tag: 'chat-' + ch.id, channel: ch.id
  }, req.user.id);
  res.status(201).json({ id: r.insertId });
}));

/* --------------------------------------------------- tiempo real (SSE) */

const streams = new Set();

function broadcast(data, filter) {
  const msg = 'data: ' + JSON.stringify(data) + '\n\n';
  for (const s of streams) {
    if (filter && !filter(s.user)) continue;
    try { s.res.write(msg); } catch (e) { streams.delete(s); }
  }
}

// EventSource no permite cabeceras, por eso el token va en la URL.
app.get('/api/stream', h(async (req, res) => {
  const user = await userFromToken(String(req.query.token || ''));
  if (!user || user.status !== 'activo') return res.status(401).end();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 5000\n\n');
  const s = { res, user: { id: user.id, role: user.role, perms: user.perms } };
  streams.add(s);
  broadcastOnline();
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => {
    clearInterval(ping);
    streams.delete(s);
    broadcastOnline();
  });
}));

// Corta la conexion en vivo de alguien (suspendido, eliminado o clave cambiada).
function closeStreams(userId) {
  for (const s of streams) {
    if (s.user.id !== userId) continue;
    try { s.res.write('data: ' + JSON.stringify({ type: 'logout' }) + '\n\n'); s.res.end(); } catch (e) { /* ya cerrada */ }
    streams.delete(s);
  }
  broadcastOnline();
}

// Actualiza rol y permisos de las conexiones en vivo de alguien.
async function refreshStreams(userId) {
  const u = await db.one('SELECT role, perms, ministry FROM users WHERE id=?', [userId]);
  if (!u) return;
  for (const s of streams) if (s.user.id === userId) Object.assign(s.user, u);
}

function onlineIds() {
  return [...new Set([...streams].map((s) => s.user.id))];
}
function broadcastOnline() {
  broadcast({ type: 'online', ids: onlineIds() });
}

/* ------------------------------------------- notificaciones push (celular) */

// Llegan aunque la app este cerrada. Las claves VAPID se crean solas la primera vez
// y se guardan en la base (o se pueden fijar con VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).
let vapidPublic = '';
async function setupPush() {
  let pub = process.env.VAPID_PUBLIC_KEY || '';
  let priv = process.env.VAPID_PRIVATE_KEY || '';
  if (!pub || !priv) {
    const a = await db.one("SELECT v FROM app_meta WHERE k='vapid_public'");
    const b = await db.one("SELECT v FROM app_meta WHERE k='vapid_private'");
    if (a && b) { pub = a.v; priv = b.v; } else {
      const keys = webpush.generateVAPIDKeys();
      pub = keys.publicKey; priv = keys.privateKey;
      await db.query("INSERT INTO app_meta (k, v) VALUES ('vapid_public', ?)", [pub]);
      await db.query("INSERT INTO app_meta (k, v) VALUES ('vapid_private', ?)", [priv]);
    }
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', pub, priv);
  vapidPublic = pub;
}

app.get('/api/push/key', requireUser, (req, res) => res.json({ key: vapidPublic }));

app.post('/api/push/subscribe', requireUser, h(async (req, res) => {
  const s = (req.body || {}).subscription || {};
  const endpoint = String(s.endpoint || '');
  const keys = s.keys || {};
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 2000 || !keys.p256dh || !keys.auth) throw new HttpError(400, 'Suscripcion invalida.');
  const hash = crypto.createHash('sha256').update(endpoint).digest('hex');
  await db.query('DELETE FROM push_subs WHERE endpoint_hash=?', [hash]);
  await db.query('INSERT INTO push_subs (user_id, endpoint_hash, endpoint, p256dh, auth) VALUES (?,?,?,?,?)',
    [req.user.id, hash, endpoint, str(keys.p256dh, 255), str(keys.auth, 255)]);
  res.json({ ok: true });
}));

app.post('/api/push/unsubscribe', requireUser, h(async (req, res) => {
  const endpoint = String((req.body || {}).endpoint || '');
  const hash = crypto.createHash('sha256').update(endpoint).digest('hex');
  await db.query('DELETE FROM push_subs WHERE endpoint_hash=? AND user_id=?', [hash, req.user.id]);
  res.json({ ok: true });
}));

// Envia una notificacion a los miembros activos que cumplan "filter" (menos "except").
// No bloquea la respuesta: los errores solo se anotan en el log.
function pushTo(filter, payload, except) {
  if (!vapidPublic) return;
  (async () => {
    const subs = await db.query(
      "SELECT s.id, s.endpoint, s.p256dh, s.auth, u.id AS uid, u.role, u.perms, u.ministry FROM push_subs s JOIN users u ON u.id = s.user_id WHERE u.status = 'activo'"
    );
    const body = JSON.stringify(payload);
    await Promise.all(subs.map(async (s) => {
      const u = { id: s.uid, role: s.role, perms: s.perms, ministry: s.ministry };
      if (u.id === except || (filter && !filter(u))) return;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 86400 });
      } catch (e) {
        // 404/410: el celular ya no acepta notificaciones (se desinstalo o se revoco el permiso).
        if (e.statusCode === 404 || e.statusCode === 410) await db.query('DELETE FROM push_subs WHERE id=?', [s.id]);
        else console.error('[push]', e.statusCode || '', e.body || e.message);
      }
    }));
  })().catch((e) => console.error('[push]', e.message));
}
const short = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const TZ = process.env.TZ || 'America/Santiago';
const fmtWhen = (d) => new Date(d).toLocaleString('es-CL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

// Recordatorio: un dia antes del evento, aviso a quienes dijeron "Voy".
async function sendReminders() {
  if (!dbReady) return;
  const due = await db.query(
    'SELECT id, title, place, starts_at FROM events WHERE reminded = 0 AND starts_at > UTC_TIMESTAMP() AND starts_at <= UTC_TIMESTAMP() + INTERVAL 24 HOUR'
  );
  for (const e of due) {
    await db.query('UPDATE events SET reminded = 1 WHERE id = ?', [e.id]);
    const going = new Set((await db.query("SELECT user_id FROM event_rsvps WHERE event_id=? AND answer='si'", [e.id])).map((r) => r.user_id));
    if (going.size) pushTo((u) => going.has(u.id), { title: '⏰ Recordatorio: ' + e.title, body: fmtWhen(e.starts_at) + (e.place ? ' · ' + e.place : ''), url: '/#agenda', tag: 'remind-' + e.id });
  }
}
setInterval(() => sendReminders().catch((e) => console.error('[recordatorios]', e.message)), 10 * 60 * 1000);

/* -------------------------------------------------------------- estatico */

const PUBLIC = path.join(__dirname, 'public');
app.use(express.static(PUBLIC, {
  setHeaders(res, file) {
    if (file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    if (file.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
  }
}));
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use((req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));

/* ---------------------------------------------------------- arranque DB */

function nextWeekday(weekday, hour, minute) {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  let add = (weekday - d.getDay() + 7) % 7;
  if (add === 0 && d < new Date()) add = 7;
  d.setDate(d.getDate() + add);
  return d;
}

// Agrega una columna si la base es de una version anterior (MySQL y PostgreSQL).
async function ensureColumn(table, column, ddl) {
  const found = await db.query(
    'SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  if (!found.length) await db.query('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + ddl);
}

// Actualiza bases creadas con la version anterior (roles fijos con "admin").
async function migrateUsers() {
  const cols = (await db.query(
    "SELECT COLUMN_NAME AS c, DATA_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'"
  )).reduce((acc, r) => { acc[r.c] = r.t; return acc; }, {});
  if (cols.role === 'enum') await db.query("ALTER TABLE users MODIFY role VARCHAR(20) NOT NULL DEFAULT 'miembro'");
  if (!cols.perms) {
    await db.query("ALTER TABLE users ADD COLUMN perms VARCHAR(255) NOT NULL DEFAULT ''");
    // Da a cada persona los permisos de su rol actual.
    for (const role of ROLES) await db.query('UPDATE users SET perms=? WHERE role=?', [ROLE_PERMS[role].join(','), role]);
  }
  if (!cols.status) await db.query("ALTER TABLE users ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'activo'");

  // Debe existir exactamente un Super Admin.
  const supers = await db.query("SELECT id FROM users WHERE role='superadmin' ORDER BY id");
  if (!supers.length) {
    const first = await db.one("SELECT id FROM users ORDER BY (role='admin') DESC, id LIMIT 1");
    if (first) await db.query("UPDATE users SET role='superadmin', perms='', status='activo' WHERE id=?", [first.id]);
  }
  // Los antiguos "admin" pasan a pastor.
  await db.query("UPDATE users SET role='pastor', perms=? WHERE role='admin'", [ROLE_PERMS.pastor.join(',')]);

  // Peticiones de oracion con estado (aprobada / pendiente / privada).
  const pcols = await db.query(
    "SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'prayers' AND COLUMN_NAME = 'status'"
  );
  if (!pcols.length) await db.query("ALTER TABLE prayers ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'aprobada'");

  // Grupos de chat ligados a un ministerio.
  const ccols = await db.query(
    "SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'channels' AND COLUMN_NAME = 'ministry'"
  );
  if (!ccols.length) await db.query("ALTER TABLE channels ADD COLUMN ministry VARCHAR(60) NOT NULL DEFAULT ''");

  await ensureColumn('events', 'reminded', 'SMALLINT NOT NULL DEFAULT 0');
  await ensureColumn('users', 'family_id', 'INT NULL');

  // Una sola vez: los pastores que ya existian reciben el permiso nuevo "fotos".
  if (!await db.one("SELECT k FROM app_meta WHERE k='perm_fotos'")) {
    const pastors = await db.query("SELECT id, perms FROM users WHERE role='pastor'");
    for (const p of pastors) {
      const perms = String(p.perms || '').split(',').filter(Boolean);
      if (!perms.includes('fotos')) await db.query('UPDATE users SET perms=? WHERE id=?', [perms.concat('fotos').join(','), p.id]);
    }
    await db.query("INSERT INTO app_meta (k, v) VALUES ('perm_fotos', 'ok')");
  }
}

async function initDb() {
  await db.ensureDatabase();
  const schema = fs.readFileSync(path.join(__dirname, db.schemaFile), 'utf8');
  for (const stmt of schema.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) {
    await db.query(stmt);
  }
  await migrateUsers();
  await setupPush();
  const ch = await db.one('SELECT COUNT(*) AS n FROM channels');
  if (Number(ch.n) === 0) {
    await db.query(
      "INSERT INTO channels (id, name, description, icon, kind) VALUES ('general', 'General', 'Toda la congregacion', 'fa-church', 'group')"
    );
  }
  // Una sola vez: los grupos de ministerio quedan solo para los de ese ministerio.
  if (!await db.one("SELECT k FROM app_meta WHERE k='chan_ministry'")) {
    const map = { jovenes: 'Jovenes', alabanza: 'Alabanza', damas: 'Damas', varones: 'Varones', intercesion: 'Intercesion' };
    for (const id of Object.keys(map)) await db.query("UPDATE channels SET ministry=? WHERE id=? AND ministry=''", [map[id], id]);
    await db.query("INSERT INTO app_meta (k, v) VALUES ('chan_ministry', 'ok')");
  }
  // Una sola vez: se quitan los grupos de ejemplo que nadie uso (sin mensajes)
  // y los ministerios que ya estaban asignados pasan a la lista de la iglesia.
  if (!await db.one("SELECT k FROM app_meta WHERE k='ministries_v1'")) {
    for (const id of ['jovenes', 'alabanza', 'damas', 'varones', 'intercesion']) {
      const used = await db.one('SELECT id FROM messages WHERE channel_id=? LIMIT 1', [id]);
      if (!used) await db.query('DELETE FROM channels WHERE id=?', [id]);
    }
    const names = await db.query(
      "SELECT DISTINCT ministry AS m FROM users WHERE ministry <> '' UNION SELECT DISTINCT ministry AS m FROM channels WHERE ministry <> ''"
    );
    for (const r of names) await db.query('INSERT IGNORE INTO ministries (name) VALUES (?)', [String(r.m).slice(0, 60)]);
    await db.query("INSERT INTO app_meta (k, v) VALUES ('ministries_v1', 'ok')");
  }
  const ev = await db.one('SELECT COUNT(*) AS n FROM events');
  if (Number(ev.n) === 0) {
    const seeds = [
      ['Culto dominical', 'Adoracion, palabra y comunion. Trae a tu familia.', 'Templo principal', 'culto', nextWeekday(0, 11, 0)],
      ['Estudio biblico', 'Estudio del libro de Juan.', 'Salon 2', 'reunion', nextWeekday(3, 19, 30)],
      ['Reunion de jovenes', 'Alabanza, juegos y palabra.', 'Salon de jovenes', 'actividad', nextWeekday(5, 20, 0)]
    ];
    for (const s of seeds) {
      await db.query('INSERT INTO events (title, description, place, kind, starts_at) VALUES (?,?,?,?,?)', s);
    }
  }
}

// El servidor arranca siempre (asi el proxy no da "Bad Gateway")
// y reintenta la base de datos cada 10 segundos hasta que responda.
async function connectDb() {
  try {
    await initDb();
    dbReady = true;
    dbError = '';
    console.log('Base de datos lista (' + db.describe() + ')');
    sendReminders().catch((e) => console.error('[recordatorios]', e.message));
  } catch (e) {
    dbError = (e.code ? e.code + ': ' : '') + (e.message || String(e));
    console.error('Base de datos no disponible (' + db.describe() + '): ' + dbError + ' — reintento en 10 s');
    setTimeout(connectDb, 10000);
  }
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(CHURCH_NAME + ' escuchando en el puerto ' + PORT);
  console.log('Verificacion por WhatsApp: ' + (PHONE_VERIFY ? (WA.token ? 'activada' : 'modo prueba (codigo en el log)') : 'desactivada'));
  connectDb();
});
