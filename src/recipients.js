const path = require('path');
const fs = require('fs/promises');

const DATA_DIR = path.join(__dirname, '..', 'data');
const RECIPIENTS_PATH = path.join(DATA_DIR, 'recipients.json');
const TASKS_PATH = path.join(DATA_DIR, 'tasks.json');

function toChatId(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (raw.includes('@')) return raw;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  // Atajo común en Ecuador: números móviles empiezan con 09xxxxxxxx.
  // Si viene con 0 inicial (10 dígitos), lo normalizamos a 593 + 9 dígitos.
  const normalizedDigits = (digits.length === 10 && digits.startsWith('0'))
    ? `593${digits.slice(1)}`
    : digits;
  return `${normalizedDigits}@c.us`;
}

async function loadRecipientsFromFile() {
  const raw = await fs.readFile(RECIPIENTS_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('recipients.json debe ser un array');

  const recipients = parsed
    .map((r) => {
      const name = String(r.name ?? '').trim();
      const chatId = toChatId(r.chat);
      const reminderChatId = toChatId(r.reminderChat);
      const pollTitle = String(r.pollTitle ?? '').trim() || (name ? `Tareas ${name} (hoy)` : 'Tareas (hoy)');
      const tasks = Array.isArray(r.tasks) ? r.tasks.map((t) => String(t ?? '').trim()).filter(Boolean) : [];
      return { name, chatId, reminderChatId, pollTitle, tasks };
    })
    .filter((r) => r.chatId && r.tasks.length > 0);

  return recipients;
}

async function loadRecipients(env) {
  try {
    return await loadRecipientsFromFile();
  } catch (err) {
    // fallback: single chat + tasks.json (modo antiguo)
    if (env && env.TARGET_CHAT) {
      const chatId = toChatId(env.TARGET_CHAT);
      if (chatId) {
        let tasks = [];
        try {
          const rawTasks = await fs.readFile(TASKS_PATH, 'utf8');
          const parsedTasks = JSON.parse(rawTasks);
          if (Array.isArray(parsedTasks)) {
            tasks = parsedTasks
              .map((t) => String(t.title ?? t ?? '').trim())
              .filter(Boolean);
          }
        } catch (_) {
          // ignore
        }

        return [{ name: '', chatId, pollTitle: 'Tareas (hoy)', tasks }];
      }
    }
    throw err;
  }
}

module.exports = {
  toChatId,
  loadRecipients,
  RECIPIENTS_PATH
};
