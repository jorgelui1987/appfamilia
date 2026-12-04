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

function config() {
  if (process.env.DATABASE_URL) return { ...base, uri: process.env.DATABASE_URL };
  return {
    ...base,
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'mi_iglesia'
  };
}

// Crea la base de datos si no existe (util en local con Laragon).
async function ensureDatabase() {
  const cfg = config();
  if (cfg.uri) return;
  const conn = await mysql.createConnection({
    host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password
  });
  await conn.query('CREATE DATABASE IF NOT EXISTS `' + cfg.database.replace(/`/g, '') + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await conn.end();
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

module.exports = { ensureDatabase, getPool, query, one };
