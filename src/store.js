// Persistance durable : base Postgres Neon (offerte par l'intégration Neon de Vercel) comme source de vérité.
//
// L'application continue d'utiliser une base SQLite locale, synchrone et rapide. Ce module la garde alignée sur Neon :
//  - des déclencheurs SQLite notent chaque ligne ajoutée, modifiée ou supprimée ;
//  - avant l'envoi de la réponse, l'état de ces lignes est enregistré sur Neon dans une transaction ;
//  - au début de chaque requête, un numéro de version permet de recharger la copie locale si une autre
//    instance du site a écrit entre-temps.
//
// Variable d'environnement : DATABASE_URL (postgres://…neon.tech/…), posée automatiquement par l'intégration
// Neon de Vercel. Sans elle, rien ne change : la base locale seule est utilisée (développement, serveur avec disque).

const CONN = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
export const remoteEnabled = /^postgres(ql)?:\/\//.test(CONN);
// Même règle que le pilote officiel @neondatabase/serverless : ep-xxx.region.aws.neon.tech → api.region.aws.neon.tech/sql
const ENDPOINT = process.env.NEON_FETCH_ENDPOINT || (remoteEnabled ? `https://${new URL(CONN).hostname.replace(/^[^.]+\./, 'api.')}/sql` : '');

let raw = null;
let localVersion = -1;
let stale = true;
let ready = null;
let schema = null; // { table: { cols: [{name, type}], pk: [...] } }

// ---------------------------------------------------------------- Client HTTP Neon
const param = (v) => (v === null || v === undefined ? null : typeof v === 'bigint' ? v.toString() : Buffer.isBuffer(v) ? `\\x${v.toString('hex')}` : String(v));

async function neon(body) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Neon-Connection-String': CONN, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 400) throw new Error(`Neon : ${(await res.json().catch(() => ({}))).message || 'requête refusée'}`);
  if (!res.ok) throw new Error(`Neon ${res.status} : ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
const toRows = (r) => r.rows.map((row) => Object.fromEntries(r.fields.map((f, i) => [f.name, row[i]])));
const query = async (sql, params = []) => toRows(await neon({ query: sql, params: params.map(param) }));
/** Plusieurs requêtes dans une seule transaction (annulée entièrement en cas d'erreur). */
const transaction = async (list) => (await neon({ queries: list.map(([sql, params = []]) => ({ query: sql, params: params.map(param) })) })).results.map(toRows);

// ---------------------------------------------------------------- Schéma local et suivi des modifications
const q = (s) => `"${s.replace(/"/g, '""')}"`;
const pgType = (t) => (/INT/i.test(t) ? 'BIGINT' : /REAL|FLOA|DOUB|NUMERIC/i.test(t) ? 'DOUBLE PRECISION' : 'TEXT');

function loadSchema() {
  schema = {};
  for (const { name } of raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\'").all()) {
    const info = raw.prepare(`PRAGMA table_info(${q(name)})`).all();
    const pk = info.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    schema[name] = { cols: info.map((c) => ({ name: c.name, type: c.type, notnull: !!c.notnull, dflt: c.dflt_value })), pk: pk.length ? pk : ['rowid'] };
  }
}

/** Déclencheurs qui notent chaque ligne modifiée dans _changes. */
function installTriggers() {
  raw.exec('CREATE TABLE IF NOT EXISTS _changes (seq INTEGER PRIMARY KEY, tbl TEXT NOT NULL, pk TEXT NOT NULL)');
  for (const [t, { pk }] of Object.entries(schema)) {
    const key = (row) => `json_array(${pk.map((c) => `${row}.${q(c)}`).join(', ')})`;
    raw.exec(`
      CREATE TRIGGER IF NOT EXISTS ${q(`_ins_${t}`)} AFTER INSERT ON ${q(t)} BEGIN INSERT INTO _changes (tbl, pk) VALUES ('${t}', ${key('NEW')}); END;
      CREATE TRIGGER IF NOT EXISTS ${q(`_upd_${t}`)} AFTER UPDATE ON ${q(t)} BEGIN
        INSERT INTO _changes (tbl, pk) VALUES ('${t}', ${key('OLD')});
        INSERT INTO _changes (tbl, pk) SELECT '${t}', ${key('NEW')} WHERE ${key('NEW')} != ${key('OLD')};
      END;
      CREATE TRIGGER IF NOT EXISTS ${q(`_del_${t}`)} AFTER DELETE ON ${q(t)} BEGIN INSERT INTO _changes (tbl, pk) VALUES ('${t}', ${key('OLD')}); END;`);
  }
}

const fromText = (v, type) => (v === null ? null : /INT|REAL|FLOA|DOUB|NUMERIC/i.test(type) ? Number(v) : v);
/** Valeur par défaut SQLite utilisable telle quelle en Postgres (littéral texte ou nombre), sinon null. */
const literal = (d) => (d === null || d === undefined ? null : /^'([^']|'')*'$/.test(d) || /^-?\d+(\.\d+)?$/.test(d) ? d : null);
const localDefault = (c) => {
  const l = literal(c.dflt);
  if (l === null) return c.notnull ? (/INT|REAL/i.test(c.type) ? 0 : '') : null;
  return l.startsWith("'") ? l.slice(1, -1).replace(/''/g, "'") : Number(l);
};

// ---------------------------------------------------------------- Requêtes Postgres générées
const createSql = (t, { cols, pk }) =>
  `CREATE TABLE IF NOT EXISTS ${q(t)} (${cols.map((c) => `${q(c.name)} ${pgType(c.type)}${literal(c.dflt) !== null ? ` DEFAULT ${literal(c.dflt)}` : ''}`).join(', ')}, PRIMARY KEY (${pk.map(q).join(', ')}))`;
const addColSql = (t, c) => `ALTER TABLE ${q(t)} ADD COLUMN IF NOT EXISTS ${q(c.name)} ${pgType(c.type)}${literal(c.dflt) !== null ? ` DEFAULT ${literal(c.dflt)}` : ''}`;

function upsertSql(t) {
  const { cols, pk } = schema[t];
  const names = cols.map((c) => c.name);
  const rest = names.filter((n) => !pk.includes(n));
  return `INSERT INTO ${q(t)} (${names.map(q).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})
    ON CONFLICT (${pk.map(q).join(', ')}) ${rest.length ? `DO UPDATE SET ${rest.map((n) => `${q(n)} = EXCLUDED.${q(n)}`).join(', ')}` : 'DO NOTHING'}`;
}
const deleteSql = (t) => `DELETE FROM ${q(t)} WHERE ${schema[t].pk.map((c, i) => `${q(c)} = $${i + 1}`).join(' AND ')}`;

// ---------------------------------------------------------------- Synchronisation
async function pushAll() {
  const list = [['CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value BIGINT NOT NULL)']];
  for (const [t, s] of Object.entries(schema)) {
    list.push([createSql(t, s)]);
    const names = s.cols.map((c) => c.name);
    for (const row of raw.prepare(`SELECT * FROM ${q(t)}`).all()) list.push([upsertSql(t), names.map((n) => row[n])]);
  }
  list.push(["INSERT INTO _meta (key, value) VALUES ('version', 1) ON CONFLICT (key) DO UPDATE SET value = 1"]);
  await transaction(list);
  raw.exec('DELETE FROM _changes');
  localVersion = 1;
  stale = false;
}

async function migrateRemote() {
  const list = [];
  for (const [t, s] of Object.entries(schema)) {
    list.push([createSql(t, s)]);
    for (const c of s.cols) list.push([addColSql(t, c)]);
  }
  await transaction(list);
}

async function pullAll() {
  const tables = Object.keys(schema);
  const results = await transaction([...tables.map((t) => [`SELECT * FROM ${q(t)}`]), ["SELECT value FROM _meta WHERE key = 'version'"]]);
  // Section synchrone : aucune autre requête ne s'intercale pendant le remplacement des données locales.
  raw.exec('PRAGMA foreign_keys = OFF');
  raw.exec('BEGIN');
  try {
    tables.forEach((t, i) => {
      const { cols } = schema[t];
      raw.exec(`DELETE FROM ${q(t)}`);
      const rows = results[i];
      if (!rows.length) return;
      const use = cols.filter((c) => c.name in rows[0]);
      const ins = raw.prepare(`INSERT INTO ${q(t)} (${use.map((c) => q(c.name)).join(', ')}) VALUES (${use.map(() => '?').join(', ')})`);
      for (const row of rows) ins.run(...use.map((c) => (row[c.name] === null && c.notnull ? localDefault(c) : fromText(row[c.name], c.type))));
    });
    raw.exec('DELETE FROM _changes');
    raw.exec('COMMIT');
  } catch (e) {
    raw.exec('ROLLBACK');
    throw e;
  } finally {
    raw.exec('PRAGMA foreign_keys = ON');
  }
  localVersion = Number(results[tables.length][0]?.value ?? 0);
  stale = false;
}

/** Prélève (de façon synchrone) les lignes modifiées et prépare leur envoi vers Neon. */
function collectChanges() {
  const changes = raw.prepare('SELECT seq, tbl, pk FROM _changes ORDER BY seq').all();
  if (!changes.length) return null;
  raw.prepare('DELETE FROM _changes WHERE seq <= ?').run(changes[changes.length - 1].seq);
  const seen = new Set();
  const list = [];
  for (const { tbl, pk } of changes) {
    if (!schema[tbl] || seen.has(tbl + pk)) continue;
    seen.add(tbl + pk);
    const keys = JSON.parse(pk);
    const s = schema[tbl];
    const row = raw.prepare(`SELECT * FROM ${q(tbl)} WHERE ${s.pk.map((c) => `${q(c)} IS ?`).join(' AND ')}`).get(...keys);
    list.push(row ? [upsertSql(tbl), s.cols.map((c) => row[c.name])] : [deleteSql(tbl), keys]);
  }
  return list;
}

async function flush(list) {
  const expected = localVersion;
  const results = await transaction([...list, ["UPDATE _meta SET value = value + 1 WHERE key = 'version' RETURNING value"]]);
  const v = Number(results[results.length - 1][0]?.value);
  // Une autre instance a écrit entre-temps : la copie locale sera rechargée à la prochaine requête.
  if (v === expected + 1) localVersion = v; else stale = true;
}

// ---------------------------------------------------------------- API du module
/** Branche le suivi sur la base locale (appelé par db.js). */
export function wrap(database) {
  raw = database;
  return database;
}

/** Démarrage : crée la base Neon si elle est vide, sinon met son schéma à jour et charge les données. */
export function init() {
  if (!remoteEnabled) return Promise.resolve();
  ready ??= (async () => {
    loadSchema();
    installTriggers();
    const [m] = await transaction([["SELECT to_regclass('public._meta') IS NOT NULL AS ok"]]);
    if (m[0].ok !== 't' && m[0].ok !== 'true' && m[0].ok !== true) {
      console.log('Neon : base vide, initialisation avec les données de départ.');
      await pushAll();
    } else {
      await migrateRemote();
      await pullAll();
    }
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

async function refresh() {
  await init();
  if (stale) return pullAll();
  const [r] = await query("SELECT value FROM _meta WHERE key = 'version'");
  if (Number(r?.value) !== localVersion) await pullAll();
}

/**
 * Enveloppe un gestionnaire HTTP : synchronisation avant, enregistrement sur Neon avant la fin de la réponse.
 * La page n'est envoyée qu'une fois les modifications enregistrées.
 */
export function withStore(handler) {
  if (!remoteEnabled) return handler;
  return async (req, res) => {
    if (!req.url.startsWith('/assets/')) {
      try { await refresh(); } catch (e) {
        console.error('Neon indisponible :', e.message);
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '5' });
        return res.end('Service momentanément indisponible, merci de réessayer dans quelques secondes.');
      }
    }
    const end = res.end.bind(res);
    res.end = (...args) => {
      const list = collectChanges();
      if (!list) return end(...args);
      flush(list).catch((e) => { console.error('Neon, enregistrement impossible :', e.message); stale = true; }).finally(() => end(...args));
      return res;
    };
    return handler(req, res);
  };
}
