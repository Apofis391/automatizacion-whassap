require('dotenv').config();

const sql = require('mssql');

function clean(value) {
  const text = String(value ?? '').trim();
  return text.length ? text : null;
}

function baseConfig() {
  return {
    user: clean(process.env.DB_USER) || 'sa',
    password: String(process.env.DB_PASSWORD ?? ''),
    database: clean(process.env.DB_NAME),
    options: {
      encrypt: String(process.env.DB_ENCRYPT ?? '0').trim() === '1',
      trustServerCertificate: String(process.env.DB_TRUST_CERT ?? '1').trim() !== '0',
      enableArithAbort: true
    },
    pool: { max: 1, min: 0, idleTimeoutMillis: 5000 },
    connectionTimeout: 5000,
    requestTimeout: 5000
  };
}

async function tryConfig(name, cfg) {
  const pool = new sql.ConnectionPool(cfg);
  try {
    await pool.connect();
    const res = await pool.request().query('SELECT 1 AS ok');
    await pool.close();
    console.log(`✅ ${name}: connected (ok=${res.recordset?.[0]?.ok})`);
    return true;
  } catch (err) {
    try { await pool.close(); } catch (_) {}
    console.log(`❌ ${name}: ${err?.code || ''} ${err?.message || err}`);
    return false;
  }
}

async function main() {
  const db = clean(process.env.DB_NAME);
  if (!db) throw new Error('DB_NAME vacío en .env');

  const hostRaw = clean(process.env.DB_HOST) || '';
  const hostNoTcp = hostRaw.startsWith('tcp:') ? hostRaw.slice(4) : hostRaw;
  const instance = hostNoTcp.includes('\\') ? hostNoTcp.split('\\').slice(1).join('\\') : 'SQLEXPRESS';
  const desktop = hostNoTcp.includes('\\') ? hostNoTcp.split('\\')[0] : hostNoTcp;

  const tests = [
    {
      name: `localhost\\${instance} (sin port)`,
      cfg: { ...baseConfig(), server: 'localhost', options: { ...baseConfig().options, instanceName: instance } }
    },
    {
      name: `127.0.0.1\\${instance} (sin port)`,
      cfg: { ...baseConfig(), server: '127.0.0.1', options: { ...baseConfig().options, instanceName: instance } }
    },
    {
      name: `${desktop || 'DESKTOP'}\\${instance} (sin port)`,
      cfg: { ...baseConfig(), server: desktop || 'DESKTOP', options: { ...baseConfig().options, instanceName: instance } }
    },
    {
      name: `localhost:1433 (sin instance)`,
      cfg: { ...baseConfig(), server: 'localhost', port: 1433 }
    },
    {
      name: `${desktop || 'DESKTOP'}:1433 (sin instance)`,
      cfg: { ...baseConfig(), server: desktop || 'DESKTOP', port: 1433 }
    }
  ];

  for (const t of tests) {
    const ok = await tryConfig(t.name, t.cfg);
    if (ok) {
      console.log('\nUsa esta config (equivalente en .env):');
      if (t.cfg.options?.instanceName) {
        console.log(`DB_HOST=${t.cfg.server}\\\\${t.cfg.options.instanceName}`);
        console.log('DB_PORT= (déjalo vacío o quítalo)');
      } else {
        console.log(`DB_HOST=${t.cfg.server}`);
        console.log(`DB_PORT=${t.cfg.port}`);
      }
      return;
    }
  }

  console.log('\nNinguna config conectó. Revisa: TCP/IP habilitado, SQL Browser, firewall, usuario/clave, y que la DB exista.');
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
