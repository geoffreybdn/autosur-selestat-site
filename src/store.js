// Persistance durable : base Turso (libSQL, même dialecte que SQLite) utilisée comme source de vérité.
//
// Le code de l'application continue d'utiliser une base SQLite locale, synchrone et rapide.
// Ce module la garde alignée sur Turso :
//  - au début de chaque requête, il compare le numéro de version distant et recharge la copie locale si besoin ;
//  - chaque écriture (INSERT / UPDATE / DELETE) est rejouée sur Turso, dans une transaction, avant l'envoi de la réponse.
//
// Variables d'environnement : TURSO_DATABASE_URL (libsql://…turso.io) et TURSO_AUTH_TOKEN.
// Sans elles, rien ne change : la base locale seule est utilisée (développement, serveur avec disque).
import { AsyncLocalStorage } from 'node:async_hooks';

const URL_ = (process.env.TURSO_DATABASE_URL || '').replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
const TOKEN = process.env.TURSO_AUTH_TOKEN || '';
export const remoteEnabled = !!(URL_ && TOKEN);

const als = new AsyncLocalStorage();
const WRITE_RE = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;

let raw = null; // DatabaseSync local
let localVersion = -1;
let stale = true;
let ready = null;

// ---------------------------------------------------------------- Client HTTP Turso (protocole Hrana v2)
const toArg = (v) => {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'bigint') return { type: 'integer', value: v.toString() };
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  if (v instanceof Uint8Array) return { type: 'blob', base64: Buffer.from(v).toString('base64') };
  return { type: 'text', value: String(v) };
};
const fromVal = (c) => (c.type === 'null' ? null : c.type === 'integer' ? Number(c.value) : c.type === 'blob' ? Buffer.from(c.base64, 'base64') : c.value);

async function pipeline(stmts) {
  const res = await fetch(`${URL_}/v2/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [...stmts.map(({ sql, args = [] }) => ({ type: 'execute', stmt: { sql, args: args.map(toArg) } })), { type: 'close' }],
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Turso ${res.status} : ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return data.results.slice(0, stmts.length).map((r, i) => {
    if (r.type !== 'ok') throw new Error(`Turso : ${r.error?.message || 'erreur'} (${stmts[i].sql.slice(0, 60)})`);
    const x = r.response.result;
    return {
      rows: x.rows.map((row) => Object.fromEntries(x.cols.map((c, k) => [c.name, fromVal(row[k])]))),
      affected: x.affected_row_count,
    };
  });
}

// ---------------------------------------------------------------- Enveloppe de la base locale
/** Remplace db.prepare / db.exec pour journaliser les écritures faites pendant une requête. */
export function wrap(database) {
  raw = database;
  if (!remoteEnabled) return database;
  return {
    exec(sql) {
      const store = als.getStore();
      const t = sql.trim().toUpperCase();
      if (store) {
        if (t.startsWith('BEGIN')) store.marks.push(store.log.length);
        else if (t.startsWith('ROLLBACK')) store.log.length = store.marks.pop() ?? store.log.length;
        else if (t.startsWith('COMMIT')) store.marks.pop();
        else if (WRITE_RE.test(sql)) store.log.push({ sql, args: [] });
      }
      return database.exec(sql);
    },
    prepare(sql) {
      const stmt = database.prepare(sql);
      if (!WRITE_RE.test(sql)) return stmt;
      return new Proxy(stmt, {
        get(target, prop) {
          if (prop === 'run') {
            return (...args) => {
              const r = target.run(...args);
              const store = als.getStore();
              if (store) store.log.push({ sql, args });
              return r;
            };
          }
          const v = target[prop];
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
    },
    close: () => database.close(),
  };
}

// ---------------------------------------------------------------- Schéma et synchronisation
const localTables = () => raw.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
const localCols = (t) => raw.prepare(`PRAGMA table_info("${t}")`).all().map((c) => c.name);
const localIndexes = () => raw.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL").all().map((r) => r.sql);

async function remoteVersion() {
  const [r] = await pipeline([{ sql: "SELECT value FROM _meta WHERE key = 'version'" }]);
  return Number(r.rows[0]?.value ?? 0);
}

/** Copie toute la base locale vers Turso (première mise en service). */
async function pushAll() {
  const stmts = [{ sql: 'BEGIN' }];
  for (const { name, sql } of localTables()) {
    stmts.push({ sql: sql.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ') });
    const cols = localCols(name);
    for (const row of raw.prepare(`SELECT * FROM "${name}"`).all()) {
      stmts.push({ sql: `INSERT OR REPLACE INTO "${name}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, args: cols.map((c) => row[c]) });
    }
  }
  for (const sql of localIndexes()) stmts.push({ sql: sql.replace(/^CREATE (UNIQUE )?INDEX\s+(IF NOT EXISTS\s+)?/i, (m, u) => `CREATE ${u || ''}INDEX IF NOT EXISTS `) });
  stmts.push({ sql: 'CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)' });
  stmts.push({ sql: "INSERT OR REPLACE INTO _meta (key, value) VALUES ('version', '1')" });
  stmts.shift(); // BEGIN : géré par batch()
  await batch(stmts);
  localVersion = 1;
  stale = false;
}

/** Ajoute sur Turso les tables et colonnes apparues dans le code depuis la mise en service. */
async function migrateRemote() {
  const [tabs] = await pipeline([{ sql: "SELECT name FROM sqlite_master WHERE type = 'table'" }]);
  const remote = new Set(tabs.rows.map((r) => r.name));
  const stmts = [];
  for (const { name, sql } of localTables()) {
    if (!remote.has(name)) { stmts.push({ sql: sql.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ') }); continue; }
    const [info] = await pipeline([{ sql: `PRAGMA table_info("${name}")` }]);
    const have = new Set(info.rows.map((r) => r.name));
    for (const c of raw.prepare(`PRAGMA table_info("${name}")`).all()) {
      if (!have.has(c.name)) stmts.push({ sql: `ALTER TABLE "${name}" ADD COLUMN "${c.name}" ${c.type || 'TEXT'}${c.dflt_value !== null ? ` DEFAULT ${c.dflt_value}` : ''}` });
    }
  }
  for (const sql of localIndexes()) stmts.push({ sql: sql.replace(/^CREATE (UNIQUE )?INDEX\s+(IF NOT EXISTS\s+)?/i, (m, u) => `CREATE ${u || ''}INDEX IF NOT EXISTS `) });
  if (stmts.length) await pipeline(stmts);
}

/** Recharge la copie locale depuis Turso. */
async function pullAll() {
  const tables = localTables().map((t) => t.name);
  const results = await pipeline([...tables.map((t) => ({ sql: `SELECT * FROM "${t}"` })), { sql: "SELECT value FROM _meta WHERE key = 'version'" }]);
  raw.exec('PRAGMA foreign_keys = OFF');
  raw.exec('BEGIN');
  try {
    tables.forEach((t, i) => {
      const cols = localCols(t);
      raw.exec(`DELETE FROM "${t}"`);
      const rows = results[i].rows;
      if (!rows.length) return;
      const use = cols.filter((c) => c in rows[0]);
      const ins = raw.prepare(`INSERT INTO "${t}" (${use.map((c) => `"${c}"`).join(', ')}) VALUES (${use.map(() => '?').join(', ')})`);
      for (const row of rows) ins.run(...use.map((c) => row[c]));
    });
    raw.exec('COMMIT');
  } catch (e) {
    raw.exec('ROLLBACK');
    throw e;
  } finally {
    raw.exec('PRAGMA foreign_keys = ON');
  }
  localVersion = Number(results[tables.length].rows[0]?.value ?? 0);
  stale = false;
}

/** Démarrage : crée la base distante si elle est vide, sinon met son schéma à jour et charge les données. */
export function init() {
  if (!remoteEnabled) return Promise.resolve();
  ready ??= (async () => {
    const [m] = await pipeline([{ sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_meta'" }]);
    if (!m.rows.length) {
      console.log('Turso : base vide, initialisation avec les données de départ.');
      await pushAll();
    } else {
      await migrateRemote();
      await pullAll();
    }
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

/** Début de requête : recharge la copie locale si une autre instance a écrit entre-temps. */
async function refresh() {
  await init();
  if (stale || (await remoteVersion()) !== localVersion) await pullAll();
}

/** Lot transactionnel : chaque étape ne s'exécute que si la précédente a réussi, sinon ROLLBACK. */
async function batch(stmts) {
  const all = [{ sql: 'BEGIN' }, ...stmts, { sql: 'COMMIT' }];
  const steps = all.map(({ sql, args = [] }, i) => ({
    stmt: { sql, args: args.map(toArg) },
    ...(i ? { condition: { type: 'ok', step: i - 1 } } : {}),
  }));
  steps.push({ stmt: { sql: 'ROLLBACK' }, condition: { type: 'not', cond: { type: 'ok', step: all.length - 1 } } });
  const res = await fetch(`${URL_}/v2/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: [{ type: 'batch', batch: { steps } }, { type: 'close' }] }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Turso ${res.status} : ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const r = data.results[0];
  if (r.type !== 'ok') throw new Error(`Turso : ${r.error?.message || 'erreur'}`);
  const { step_results: sr, step_errors: se } = r.response.result;
  const failed = se.findIndex((e) => e);
  if (failed >= 0 || !sr[all.length - 1]) throw new Error(`Turso, transaction annulée : ${se[failed]?.message || 'échec'} (${all[failed]?.sql.slice(0, 60)})`);
  return sr.slice(1, all.length - 1).map((x) => ({ rows: x.rows.map((row) => Object.fromEntries(x.cols.map((c, k) => [c.name, fromVal(row[k])]))), affected: x.affected_row_count }));
}

/** Fin de requête : rejoue les écritures sur Turso dans une transaction et incrémente la version. */
async function flush(log) {
  const expected = localVersion;
  const results = await batch([
    ...log,
    { sql: "UPDATE _meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'version'" },
    { sql: "SELECT value FROM _meta WHERE key = 'version'" },
  ]);
  const v = Number(results[results.length - 1].rows[0]?.value);
  // Si une autre instance a écrit entre-temps, la copie locale sera rechargée à la prochaine requête.
  if (v === expected + 1) localVersion = v; else stale = true;
}

/**
 * Enveloppe un gestionnaire HTTP : synchronisation avant, envoi des écritures avant la fin de la réponse.
 * La réponse n'est envoyée qu'une fois les écritures enregistrées sur Turso.
 */
export function withStore(handler) {
  if (!remoteEnabled) return handler;
  return async (req, res) => {
    const store = { log: [], marks: [] };
    if (!req.url.startsWith('/assets/')) {
      try { await refresh(); } catch (e) {
        console.error('Turso indisponible :', e.message);
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '5' });
        return res.end('Service momentanément indisponible, merci de réessayer dans quelques secondes.');
      }
    }
    const end = res.end.bind(res);
    res.end = (...args) => {
      if (!store.log.length) return end(...args);
      const log = store.log.splice(0);
      flush(log).catch((e) => { console.error('Turso, écriture perdue :', e.message); stale = true; }).finally(() => end(...args));
      return res;
    };
    return als.run(store, () => handler(req, res));
  };
}
