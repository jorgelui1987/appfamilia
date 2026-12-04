'use strict';
/* Conexion a MySQL / MariaDB */
const mysql = require('mysql2/promise');

const base = {
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  timezone: 'Z',
  supportBigNumbers: true
};

const env = process.env;

// Acepta DATABASE_URL / MYSQL_URL (mysql://...) o datos sueltos.
// Tambien entiende los nombres antiguos (DB_DATABASE, DB_USERNAME) y los de MySQL (MYSQLHOST...).
function config() {
  const url = env.DATABASE_URL || env.MYSQL_URL || '';
  if (url) {
    if (!/^mysql2?:\/\//i.test(url)) {
      throw new Error('DATABASE_URL no es de MySQL (empieza con "' + url.split(':')[0] + '://"). Esta version necesita MySQL o MariaDB: mysql://usuario:clave@host:3306/base');
    }
    return { ...base, uri: url.replace(/^mysql2:/i, 'mysql:') };
  }
  return {
    ...base,
    host: env.DB_HOST || env.MYSQLHOST || '127.0.0.1',
    port: Number(env.DB_PORT || env.MYSQLPORT || 3306),
    user: env.DB_USER || env.DB_USERNAME || env.MYSQLUSER || 'root',
    password: env.DB_PASSWORD || env.MYSQLPASSWORD || '',
    database: env.DB_NAME || env.DB_DATABASE || env.MYSQLDATABASE || 'mi_iglesia'
  };
}

// Descripcion sin clave, para mostrar en errores.
function describe() {
  try {
    const c = config();
    if (c.uri) {
      const u = new URL(c.uri);
      return 'mysql://' + u.username + ':***@' + u.hostname + ':' + (u.port || 3306) + u.pathname;
    }
    return 'mysql://' + c.user + ':***@' + c.host + ':' + c.port + '/' + c.database;
  } catch (e) {
    return e.message;
  }
}

// Crea la base de datos si no existe (util en local con Laragon).
async function ensureDatabase() {
  const cfg = config();
  if (cfg.uri) return;
  const conn = await mysql.createConnection({
    host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password
  });
  try {
    await conn.query('CREATE DATABASE IF NOT EXISTS `' + cfg.database.replace(/`/g, '') + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  } catch (e) {
    // En hosting el usuario a veces no puede crear bases: se asume que ya existe.
    console.warn('No se pudo crear la base (se asume que existe):', e.message);
  } finally {
    await conn.end();
  }
}

let pool = null;
function getPool() {
  if (!pool) {
    pool = mysql.createPool(config());
    // Todas las fechas se guardan en UTC.
    pool.on('connection', (c) => c.query("SET time_zone = '+00:00'"));
  }
  return pool;
}

async function query(sql, params) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

async function one(sql, params) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

module.exports = { ensureDatabase, getPool, query, one, describe };
