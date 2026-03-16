require('dotenv').config();

const { query } = require('../src/db');
const { loadRecipients } = require('../src/recipients');
const { loadState } = require('../src/pollState');

function pick(obj, keys) {
  const out = {};
  for (const k of keys) out[k] = obj?.[k];
  return out;
}

async function main() {
  console.log('DB_ENGINE:', process.env.DB_ENGINE);
  console.log('DB_HOST:', process.env.DB_HOST);
  console.log('DB_PORT:', process.env.DB_PORT);
  console.log('DB_NAME:', process.env.DB_NAME);

  const ping = await query(process.env, (r) => r.query('SELECT 1 AS ok'));
  console.log('Ping ok:', ping.recordset?.[0]?.ok);

  const counts = await query(process.env, (r) =>
    r.query(`
      SELECT
        (SELECT COUNT(1) FROM wa.admin_settings) AS admins,
        (SELECT COUNT(1) FROM wa.teachers) AS teachers,
        (SELECT COUNT(1) FROM wa.courses) AS courses,
        (SELECT COUNT(1) FROM wa.checklists WHERE active = 1) AS checklists_active,
        (SELECT COUNT(1) FROM wa.checklist_items) AS items
    `)
  );
  console.table(counts.recordset || []);

  const recipients = await loadRecipients(process.env);
  console.log('Recipients loaded:', recipients.length);
  if (recipients[0]) {
    console.log('First recipient:', pick(recipients[0], [
      'name',
      'chatId',
      'reminderChatId',
      'pollTitle',
      'key',
      'dailyReset',
      'teacherName',
      'courseName',
      'dueDate'
    ]));
    console.log('Tasks count:', (recipients[0].tasks || []).length);
  }

  const state = await loadState(process.env.TIMEZONE || 'America/Guayaquil');
  const chatsCount = Object.keys(state.chats || {}).length;
  let pollsCount = 0;
  for (const chatState of Object.values(state.chats || {})) {
    pollsCount += Object.keys(chatState.polls || {}).length;
  }
  console.log('State chats:', chatsCount, 'polls:', pollsCount);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
