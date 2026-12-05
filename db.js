'use strict';
/* Conexion a la base de datos: MySQL/MariaDB o PostgreSQL.
   El resto del codigo escribe SQL estilo MySQL (con ?); aqui se traduce a
   PostgreSQL cuando hace falta. */
const env = process.env;

const URL_VAR = env.DATABASE_URL || env.MYSQL_URL || '';

// PostgreSQL si la URL empieza con postgres://, si DB_CLIENT lo indica,
// o si se usan datos sueltos con el puerto 5432.
const IS_PG = /^postgres(ql)?:\/\//i.test(URL_VAR) ||
  /^(pg|postgres)/i.test(env.DB_CLIENT || '') ||
  (!URL_VAR && !env.DB_CLIENT && String(env.DB_PORT || env.PGPORT || '') === '5432');

// En PostgreSQL las tablas van en un schema propio para no chocar con
// tablas antiguas que existan en la misma base.
const PG_SCHEMA = String(env.DB_SCHEMA || 'iglesia').replace(/[^a-z0-9_]/gi, '') || 'iglesia';

function parts() {
  return {
    host: env.DB_HOST || (IS_PG ? env.PGHOST : env.MYSQLHOST) || '127.0.0.1',
    port: Number(env.DB_PORT || (IS_PG ? env.PGPORT : env.MYSQLPORT) || (IS_PG ? 5432 : 3306)),
    user: env.DB_USER || env.DB_USERNAME || (IS_PG ? env.PGUSER : env.MYSQLUSER) || (IS_PG ? 'postgres' : 'root'),
    password: env.DB_PASSWORD || (IS_PG ? env.PGPASSWORD : env.MYSQLPASSWORD) || '',
    database: env.DB_NAME || env.DB_DATABASE || (IS_PG ? env.PGDATABASE : env.MYSQLDATABASE) || 'mi_iglesia'
  };
}

function describe() {
  const kind = IS_PG ? 'postgresql' : 'mysql';
  try {
    if (URL_VAR) {
      const u = new URL(URL_VAR);
      return kind + '://' + decodeURIComponent(u.username) + ':***@' + u.hostname + ':' + (u.port || (IS_PG ? 5432 : 3306)) + u.pathname;
    }
    const p = parts();
    return kind + '://' + p.user + ':***@' + p.host + ':' + p.port + '/' + p.database;
  } catch (e) {
    return kind + ' (URL mal escrita: ' + e.message + ')';
  }
}

/* ------------------------------------------------------------- MySQL */

let mysqlPool = null;
function mysqlConfig() {
  const base = { waitForConnections: true, connectionLimit: 10, charset: 'utf8mb4', timezone: 'Z', supportBigNumbers: true };
  if (URL_VAR) {
    if (!/^mysql2?:\/\//i.test(URL_VAR)) {
      throw new Error('DATABASE_URL debe empezar con mysql:// o postgresql://');
    }
    return { ...base, uri: URL_VAR.replace(/^mysql2:/i, 'mysql:') };
  }
  return { ...base, ...parts() };
}
function getMysql() {
  if (!mysqlPool) {
    const mysql = require('mysql2/promise');
    mysqlPool = mysql.createPool(mysqlConfig());
    mysqlPool.on('connection', (c) => c.query("SET time_zone = '+00:00'"));
  }
  return mysqlPool;
}

/* -------------------------------------------------------- PostgreSQL */

let pgPool = null;
function getPg() {
  if (!pgPool) {
    const { Pool, types } = require('pg');
    // COUNT(*) devuelve bigint: se entrega como numero.
    types.setTypeParser(20, (v) => Number(v));
    const ssl = env.PGSSL === 'true' || /sslmode=require/i.test(URL_VAR) ? { rejectUnauthorized: false } : false;
    const cfg = URL_VAR ? { connectionString: URL_VAR } : parts();
    pgPool = new Pool({
      ...cfg,
      ssl,
      max: 10,
      connectionTimeoutMillis: 10000,
      options: '-c search_path=' + PG_SCHEMA + ' -c timezone=UTC'
    });
    pgPool.on('error', (e) => console.error('PostgreSQL:', e.message));
  }
  return pgPool;
}

// Traduce SQL estilo MySQL a PostgreSQL.
function toPg(sql, params) {
  const values = [];
  let n = 0;
  let i = 0;
  let text = sql.replace(/\?/g, () => {
    const v = params ? params[i++] : undefined;
    if (Array.isArray(v)) {
      return v.map((x) => { values.push(x); return '$' + (++n); }).join(', ');
    }
    values.push(v);
    return '$' + (++n);
  });
  text = text
    .replace(/UTC_TIMESTAMP\(\)/g, 'NOW()')
    .replace(/INTERVAL (\d+) HOUR/g, "INTERVAL '$1 hours'")
    .replace(/TABLE_SCHEMA = DATABASE\(\)/g, 'table_schema = current_schema()');
  const isInsert = /^\s*INSERT\s/i.test(text);
  if (/^\s*INSERT\s+IGNORE\s/i.test(text)) {
    text = text.replace(/INSERT\s+IGNORE/i, 'INSERT') + ' ON CONFLICT DO NOTHING';
  }
  if (isInsert && !/RETURNING/i.test(text)) text += ' RETURNING *';
  return { text, values };
}

async function pgQuery(sql, params) {
  const { text, values } = toPg(sql, params);
  const r = await getPg().query(text, values);
  if (r.command === 'SELECT') return r.rows;
  return { insertId: r.rows && r.rows[0] ? r.rows[0].id : undefined, affectedRows: r.rowCount, rows: r.rows };
}

/* ------------------------------------------------------------ comun */

// Crea la base (MySQL local) o el schema (PostgreSQL) si no existen.
async function ensureDatabase() {
  if (IS_PG) {
    await getPg().query('CREATE SCHEMA IF NOT EXISTS ' + PG_SCHEMA);
    return;
  }
  const cfg = mysqlConfig();
  if (cfg.uri) return;
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password });
  try {
    await conn.query('CREATE DATABASE IF NOT EXISTS `' + cfg.database.replace(/`/g, '') + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  } catch (e) {
    // En hosting el usuario a veces no puede crear bases: se asume que ya existe.
    console.warn('No se pudo crear la base (se asume que existe):', e.message);
  } finally {
    await conn.end();
  }
}

async function query(sql, params) {
  if (IS_PG) return pgQuery(sql, params);
  const [rows] = await getMysql().query(sql, params);
  return rows;
}

async function one(sql, params) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

module.exports = { ensureDatabase, query, one, describe, IS_PG, schemaFile: IS_PG ? 'schema.pg.sql' : 'schema.sql' };
