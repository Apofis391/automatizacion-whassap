const path = require('path');
const fs = require('fs/promises');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STATE_PATH = path.join(DATA_DIR, 'state.json');

function getDateInTimeZone(timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

function makeEmptyState(date) {
  return {
    date,
    chats: {}
  };
}

function normalizeState(state, timeZone) {
  const today = getDateInTimeZone(timeZone);
  if (!state || typeof state !== 'object') return makeEmptyState(today);
  if (state.date !== today) return makeEmptyState(today);
  if (!state.chats || typeof state.chats !== 'object') state.chats = {};
  return state;
}

async function loadState(timeZone) {
  await ensureDataDir();
  try {
    const raw = await fs.readFile(STATE_PATH, 'utf8');
    return normalizeState(JSON.parse(raw), timeZone);
  } catch (err) {
    if (err && err.code === 'ENOENT') return makeEmptyState(getDateInTimeZone(timeZone));
    throw err;
  }
}

async function saveState(state) {
  await ensureDataDir();
  await fs.writeFile(STATE_PATH, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

function ensureChatState(rootState, chatId) {
  if (!rootState.chats[chatId]) {
    rootState.chats[chatId] = {
      pollMessageId: null,
      pollOptionCount: 0,
      adminSelectedLocalIds: [],
      completed: false,
      lastPollSentAt: null,
      lastReminderSentAt: null
    };
  }
  return rootState.chats[chatId];
}

function setPollInfo(chatState, pollMessageId, optionCount) {
  chatState.pollMessageId = pollMessageId;
  chatState.pollOptionCount = optionCount;
  chatState.adminSelectedLocalIds = [];
  chatState.completed = false;
}

function updateAdminSelection(chatState, selectedLocalIds) {
  const unique = Array.from(new Set((selectedLocalIds || []).map(Number).filter((n) => Number.isFinite(n))));
  unique.sort((a, b) => a - b);
  chatState.adminSelectedLocalIds = unique;

  if (chatState.pollOptionCount > 0 && unique.length >= chatState.pollOptionCount) {
    // si marcó todas
    chatState.completed = true;
  } else {
    chatState.completed = false;
  }
}

module.exports = {
  getDateInTimeZone,
  loadState,
  saveState,
  ensureChatState,
  setPollInfo,
  updateAdminSelection
};
