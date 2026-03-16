require('dotenv').config();

const { query, sql } = require('../src/db');

async function main() {
  const key = (process.argv[2] || 'IA1').trim();
  const adminPhone = (process.argv[3] || '0998012988').trim();

  const find = await query(process.env, (r) => {
    r.input('checklist_key', sql.NVarChar(80), key);
    r.input('poll_recipient_phone', sql.VarChar(20), adminPhone);
    return r.query(`
      SELECT TOP 1 checklist_id
      FROM wa.checklists
      WHERE checklist_key = @checklist_key AND poll_recipient_phone = @poll_recipient_phone AND active = 1
      ORDER BY checklist_id DESC;
    `);
  });

  const checklistId = find.recordset?.[0]?.checklist_id;
  if (!checklistId) {
    console.error('No se encontró checklist activo para:', { key, adminPhone });
    process.exit(1);
  }

  await query(process.env, (r) => {
    r.input('checklist_id', sql.Int, checklistId);
    return r.query(`
      DELETE FROM wa.checklist_item_status WHERE checklist_id = @checklist_id;
      DELETE FROM wa.checklist_state WHERE checklist_id = @checklist_id;
    `);
  });

  console.log('✅ Estado reseteado para checklist_id:', checklistId);
  console.log('Ahora al correr npm start, el bot reenviará un Poll nuevo con las opciones actualizadas.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
