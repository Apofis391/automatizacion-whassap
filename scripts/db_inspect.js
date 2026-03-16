require('dotenv').config();

const { query } = require('../src/db');

async function getColumns(tableName) {
  const result = await query(process.env, (r) =>
    r
      .input('schema', 'wa')
      .input('table', tableName)
      .query(
        `
        SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table
        ORDER BY ORDINAL_POSITION;
        `
      )
  );
  return result.recordset || [];
}

async function main() {
  const tables = await query(process.env, (r) =>
    r.query(
      `
      SELECT TABLE_NAME
      FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = 'wa' AND TABLE_TYPE = 'BASE TABLE'
      ORDER BY TABLE_NAME;
      `
    )
  );

  console.log('wa tables:', (tables.recordset || []).map((t) => t.TABLE_NAME).join(', '));

  for (const tableName of ['checklists', 'checklist_items', 'teachers', 'courses', 'admin_settings', 'admins', 'admin', 'checklist_state', 'checklist_item_status']) {
    try {
      const cols = await getColumns(tableName);
      if (!cols.length) continue;
      console.log(`\nwa.${tableName} columns:`);
      console.table(cols);
    } catch (err) {
      // ignore missing tables
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
