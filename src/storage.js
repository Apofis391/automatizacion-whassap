const path = require('path');
const fs = require('fs/promises');

const DATA_DIR = path.join(__dirname, '..', 'data');
const TASKS_PATH = path.join(DATA_DIR, 'tasks.json');
const STATE_PATH = path.join(DATA_DIR, 'state.json');

async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

function getDateInTimeZone(timeZone) {
  // en-CA => YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

async function loadTasks() {
  await ensureDataDir();
  const raw = await fs.readFile(TASKS_PATH, 'utf8');
  const tasks = JSON.parse(raw);
  if (!Array.isArray(tasks)) throw new Error('tasks.json debe ser un array');
  return tasks
    .map(t => ({ id: Number(t.id), title: String(t.title ?? '').trim() }))
    .filter(t => Number.isFinite(t.id) && t.id > 0 && t.title.length > 0);
}

async function loadState(timeZone) {
  await ensureDataDir();
  try {
    const raw = await fs.readFile(STATE_PATH, 'utf8');
    const state = JSON.parse(raw);
    return normalizeState(state, timeZone);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return normalizeState({}, timeZone);
    }
    throw err;
  }
}

function normalizeState(state, timeZone) {
  const today = getDateInTimeZone(timeZone);
  const checked = (state && typeof state === 'object' && state.checked && typeof state.checked === 'object') ? state.checked : {};

  const normalized = {
    date: typeof state.date === 'string' ? state.date : today,
    checked: {},
    lastListSentAt: typeof state.lastListSentAt === 'string' ? state.lastListSentAt : null,
    lastReminderSentAt: typeof state.lastReminderSentAt === 'string' ? state.lastReminderSentAt : null
  };

  for (const [key, value] of Object.entries(checked)) {
    const id = Number(key);
    if (!Number.isFinite(id) || id <= 0) continue;
    normalized.checked[String(id)] = Boolean(value);
  }

  if (normalized.date !== today) {
    normalized.date = today;
    normalized.checked = {};
    normalized.lastListSentAt = null;
    normalized.lastReminderSentAt = null;
  }

  return normalized;
}

async function saveState(state) {
  await ensureDataDir();
  await fs.writeFile(STATE_PATH, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

function setChecked(state, taskId, isChecked) {
  const id = Number(taskId);
  if (!Number.isFinite(id) || id <= 0) return state;
  state.checked[String(id)] = Boolean(isChecked);
  return state;
}

function resetChecked(state) {
  state.checked = {};
  state.lastReminderSentAt = null;
  return state;
}

module.exports = {
  getDateInTimeZone,
  loadTasks,
  loadState,
  saveState,
  setChecked,
  resetChecked
};
