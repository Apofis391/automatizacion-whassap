const sql = require('mssql');

let poolPromise = null;

function clean(value) {
  const text = String(value ?? '').trim();
  return text.length ? text : null;
}

function normalizePhoneDigits(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return null;
  // Ecuador shortcut: 09xxxxxxxx -> 593 + 9 digits
  if (digits.length === 10 && digits.startsWith('0')) return `593${digits.slice(1)}`;
  return digits;
}

function parseSqlServerHost(rawHost) {
  const raw = clean(rawHost);
  if (!raw) return { server: null, instanceName: null };

  // Accept inputs like:
  // - tcp:DESKTOP\\SQLEXPRESS
  // - DESKTOP\\SQLEXPRESS
  // - DESKTOP
  const withoutTcp = raw.startsWith('tcp:') ? raw.slice(4) : raw;
  const parts = withoutTcp.split('\\');
  if (parts.length >= 2) {
    return { server: parts[0], instanceName: parts.slice(1).join('\\') };
  }
  return { server: withoutTcp, instanceName: null };
}

function shouldUseDbFromEnv(env) {
  const engine = String(env?.DB_ENGINE ?? '').trim().toLowerCase();
  const name = clean(env?.DB_NAME);
  return engine === 'mssql' && Boolean(name);
}

function getMssqlConfigFromEnv(env) {
  const { server, instanceName } = parseSqlServerHost(env?.DB_HOST);
  const port = Number(env?.DB_PORT || 1433);

  const config = {
    user: clean(env?.DB_USER) || 'sa',
    password: String(env?.DB_PASSWORD ?? ''),
    database: clean(env?.DB_NAME),
    server: server || 'localhost',
    port: Number.isFinite(port) ? port : 1433,
    options: {
      encrypt: String(env?.DB_ENCRYPT ?? '0').trim() === '1',
      trustServerCertificate: String(env?.DB_TRUST_CERT ?? '1').trim() !== '0',
      enableArithAbort: true
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000
    }
  };

  // If instanceName exists, mssql ignores port in some cases; leave both.
  if (instanceName) config.options.instanceName = instanceName;

  return config;
}

async function getPool(env = process.env) {
  if (!poolPromise) {
    const config = getMssqlConfigFromEnv(env);
    poolPromise = sql.connect(config);
  }
  return poolPromise;
}

async function query(env, build) {
  const pool = await getPool(env);
  const request = pool.request();
  return build(request);
}

module.exports = {
  sql,
  shouldUseDbFromEnv,
  getPool,
  query,
  normalizePhoneDigits
};
