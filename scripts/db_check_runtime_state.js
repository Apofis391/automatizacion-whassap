require('dotenv').config();

const { query } = require('../src/db');

async function main() {
  const rows = await query(process.env, (r) =>
    r.query(`
      SELECT
        c.checklist_id,
        c.checklist_key,
        c.poll_recipient_phone,
        c.reminder_target_phone,
        s.poll_message_id,
        s.poll_option_count,
        s.last_poll_sent_at,
        s.last_reminder_at,
        s.completed_at
      FROM wa.checklists c
      LEFT JOIN wa.checklist_state s ON s.checklist_id = c.checklist_id
      WHERE c.active = 1
      ORDER BY c.checklist_id;
    `)
  );

  console.table(rows.recordset || []);

  const status = await query(process.env, (r) =>
    r.query(`
      SELECT
        checklist_id,
        SUM(CASE WHEN is_done = 1 THEN 1 ELSE 0 END) AS done,
        COUNT(1) AS total
      FROM wa.checklist_item_status
      GROUP BY checklist_id
      ORDER BY checklist_id;
    `)
  );

  console.table(status.recordset || []);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
