const { query, sql, normalizePhoneDigits } = require('./db');

function toChatId(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (raw.includes('@')) return raw;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  const normalizedDigits = (digits.length === 10 && digits.startsWith('0'))
    ? `593${digits.slice(1)}`
    : digits;
  return `${normalizedDigits}@c.us`;
}

function formatDateDdMmYyyy(value) {
  if (!value) return '';

  // SQL Server DATE puede llegar como string 'YYYY-MM-DD' o como Date.
  // Evitamos desfase por zona horaria formateando con UTC o parse literal.
  if (typeof value === 'string') {
    const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const yyyy = m[1];
      const mm = m[2];
      const dd = m[3];
      return `${dd}/${mm}/${yyyy}`;
    }
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getUTCFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

function slugifyKey(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return 'default';
  const slug = raw
    .normalize('NFKD')
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'default';
}

async function loadRecipientsFromDb(env = process.env) {
  const result = await query(env, (request) =>
    request.query(`
      SELECT
        c.checklist_id,
        c.checklist_key,
        c.poll_title,
        c.poll_recipient_phone,
        c.reminder_target_phone,
        c.upload_link,
        c.template_link,
        c.due_date,
        c.daily_reset,
        t.full_name AS teacher_name,
        cr.course_name,
        i.item_order,
        i.title AS item_title
      FROM wa.checklists c
      INNER JOIN wa.teachers t ON t.teacher_id = c.teacher_id
      INNER JOIN wa.courses cr ON cr.course_id = c.course_id
      LEFT JOIN wa.checklist_items i ON i.checklist_id = c.checklist_id AND i.active = 1
      WHERE c.active = 1
      ORDER BY c.checklist_id, i.item_order;
    `)
  );

  const byId = new Map();

  for (const row of result.recordset || []) {
    const checklistId = Number(row.checklist_id);
    if (!Number.isFinite(checklistId)) continue;

    if (!byId.has(checklistId)) {
      const pollRecipientDigits = normalizePhoneDigits(row.poll_recipient_phone);
      const reminderDigits = normalizePhoneDigits(row.reminder_target_phone);

      const chatId = toChatId(pollRecipientDigits);
      const reminderChatId = toChatId(reminderDigits);

      byId.set(checklistId, {
        name: String(row.teacher_name ?? '').trim(),
        chatId,
        reminderChatId,
        pollTitle: String(row.poll_title ?? '').trim(),
        key: String(row.checklist_key ?? '').trim(),
        dailyReset: row.daily_reset === null || row.daily_reset === undefined ? true : Boolean(row.daily_reset),
        didacticRequest: true,
        teacherName: String(row.teacher_name ?? '').trim(),
        courseName: String(row.course_name ?? '').trim(),
        uploadLink: String(row.upload_link ?? '').trim(),
        presentationTemplateLink: String(row.template_link ?? '').trim(),
        dueDate: formatDateDdMmYyyy(row.due_date),
        tasks: []
      });
    }

    if (row.item_order && row.item_title) {
      byId.get(checklistId).tasks.push(String(row.item_title).trim());
    }
  }

  return Array.from(byId.values())
    .filter((r) => r.chatId && r.tasks.length > 0)
    .map((r) => ({
      ...r,
      // Mantener el mismo formato que el loader por JSON
      introMessage: '',
      presentationTemplateLink: r.presentationTemplateLink,
      pollKey: slugifyKey(r.key || r.courseName || r.pollTitle || r.name || 'default')
    }));
}

module.exports = {
  loadRecipientsFromDb
};
