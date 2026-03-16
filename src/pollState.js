const path = require('path');
const fs = require('fs/promises');

const { shouldUseDbFromEnv, query, sql, normalizePhoneDigits } = require('./db');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STATE_PATH = path.join(DATA_DIR, 'state.json');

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

function chatIdToDigits(chatId) {
  const raw = String(chatId ?? '').trim();
  if (!raw) return null;
  if (raw.includes('@')) return normalizePhoneDigits(raw.split('@')[0]);
  return normalizePhoneDigits(raw);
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

function makeEmptyPollState() {
  return {
    pollMessageId: null,
    pollOptionCount: 0,
    adminSelectedLocalIds: [],
    adminSelectedNames: [],
    completed: false,
    lastPollSentAt: null,
    lastReminderSentAt: null,
    lastIntroSentAt: null,
    lastIntroTarget: null
  };
}

function normalizeState(state, timeZone) {
  const today = getDateInTimeZone(timeZone);
  if (!state || typeof state !== 'object') return makeEmptyState(today);
  // No borramos estado automáticamente al cambiar el día.
  // El reseteo (si aplica) se maneja en el cron diario, por destinatario.
  if (state.date !== today) state.date = today;
  if (!state.chats || typeof state.chats !== 'object') state.chats = {};

   // Migración: formato legacy (1 encuesta por chat) -> polls.default
  for (const [chatId, chatState] of Object.entries(state.chats)) {
    if (!chatState || typeof chatState !== 'object') {
      state.chats[chatId] = { polls: {}, introSentKeys: {} };
      continue;
    }

    if (!chatState.polls || typeof chatState.polls !== 'object') {
      chatState.polls = {};
    }

    if (!chatState.introSentKeys || typeof chatState.introSentKeys !== 'object') {
      chatState.introSentKeys = {};
    }

    const hasLegacy = Object.prototype.hasOwnProperty.call(chatState, 'pollMessageId');
    if (hasLegacy) {
      const legacy = makeEmptyPollState();
      legacy.pollMessageId = chatState.pollMessageId ?? null;
      legacy.pollOptionCount = Number(chatState.pollOptionCount || 0);
      legacy.adminSelectedLocalIds = Array.isArray(chatState.adminSelectedLocalIds) ? chatState.adminSelectedLocalIds : [];
      legacy.adminSelectedNames = Array.isArray(chatState.adminSelectedNames) ? chatState.adminSelectedNames : [];
      legacy.completed = Boolean(chatState.completed);
      legacy.lastPollSentAt = chatState.lastPollSentAt ?? null;
      legacy.lastReminderSentAt = chatState.lastReminderSentAt ?? null;
      legacy.lastIntroSentAt = chatState.lastIntroSentAt ?? null;
      legacy.lastIntroTarget = chatState.lastIntroTarget ?? null;

      if (!chatState.polls.default) {
        chatState.polls.default = legacy;
      }

      delete chatState.pollMessageId;
      delete chatState.pollOptionCount;
      delete chatState.adminSelectedLocalIds;
      delete chatState.adminSelectedNames;
      delete chatState.completed;
      delete chatState.lastPollSentAt;
      delete chatState.lastReminderSentAt;
      delete chatState.lastIntroSentAt;
      delete chatState.lastIntroTarget;
    }
  }

  return state;
}

async function loadState(timeZone) {
  if (shouldUseDbFromEnv(process.env)) {
    return await loadStateFromDb(timeZone);
  }

  await ensureDataDir();
  try {
    const raw = await fs.readFile(STATE_PATH, 'utf8');
    return normalizeState(JSON.parse(raw), timeZone);
  } catch (err) {
    if (err && err.code === 'ENOENT') return makeEmptyState(getDateInTimeZone(timeZone));

    // Si el JSON quedó corrupto (cortes, ediciones manuales, etc.), evitamos crashear.
    // Guardamos una copia para inspección y reconstruimos estado limpio.
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const brokenPath = path.join(DATA_DIR, `state.broken.${stamp}.json`);
      const raw = await fs.readFile(STATE_PATH, 'utf8');
      await fs.writeFile(brokenPath, raw, 'utf8');
    } catch (_) {
      // ignore: best effort
    }

    try {
      const empty = makeEmptyState(getDateInTimeZone(timeZone));
      await saveState(empty);
      return empty;
    } catch (_) {
      return makeEmptyState(getDateInTimeZone(timeZone));
    }
  }
}

async function loadStateFromDb(timeZone) {
  const state = normalizeState({}, timeZone);

  const result = await query(process.env, (request) =>
    request.query(`
      SELECT
        c.checklist_id,
        c.checklist_key,
        c.poll_recipient_phone,
        s.poll_message_id,
        s.poll_option_count,
        s.intro_sent_at,
        s.intro_target_phone,
        s.last_poll_sent_at,
        s.last_reminder_at,
        s.completed_at,
        i.item_id,
        i.item_order,
        i.title AS item_title,
        st.is_done
      FROM wa.checklists c
      LEFT JOIN wa.checklist_state s ON s.checklist_id = c.checklist_id
      LEFT JOIN wa.checklist_items i ON i.checklist_id = c.checklist_id AND i.active = 1
      LEFT JOIN wa.checklist_item_status st ON st.checklist_id = c.checklist_id AND st.item_id = i.item_id
      WHERE c.active = 1
      ORDER BY c.checklist_id, i.item_order;
    `)
  );

  const byChecklist = new Map();
  for (const row of result.recordset || []) {
    const checklistId = Number(row.checklist_id);
    if (!Number.isFinite(checklistId)) continue;

    if (!byChecklist.has(checklistId)) {
      const phoneDigits = normalizePhoneDigits(row.poll_recipient_phone);
      const chatId = toChatId(phoneDigits);
      const pollKey = slugifyKey(row.checklist_key);

      const chatState = ensureChatState(state, chatId);
      const pollState = ensurePollState(chatState, pollKey);

      pollState.pollMessageId = row.poll_message_id ? String(row.poll_message_id) : null;
      pollState.pollOptionCount = Number(row.poll_option_count || 0);
      pollState.lastPollSentAt = row.last_poll_sent_at ? new Date(row.last_poll_sent_at).toISOString() : null;
      pollState.lastReminderSentAt = row.last_reminder_at ? new Date(row.last_reminder_at).toISOString() : null;
      pollState.lastIntroSentAt = row.intro_sent_at ? new Date(row.intro_sent_at).toISOString() : null;
      pollState.lastIntroTarget = row.intro_target_phone ? toChatId(normalizePhoneDigits(row.intro_target_phone)) : null;
      pollState.completed = Boolean(row.completed_at);

      if (pollState.lastIntroSentAt) {
        chatState.introSentKeys[pollKey] = pollState.lastIntroSentAt;
      }

      byChecklist.set(checklistId, { chatId, pollKey });
    }

    const { chatId, pollKey } = byChecklist.get(checklistId);
    const chatState = ensureChatState(state, chatId);
    const pollState = ensurePollState(chatState, pollKey);

    if (row.item_order && row.item_title && row.is_done) {
      const order = Number(row.item_order);
      if (Number.isFinite(order) && order > 0) {
        pollState.adminSelectedLocalIds.push(order - 1);
        pollState.adminSelectedNames.push(String(row.item_title));
      }
    }

    if ((!pollState.pollOptionCount || pollState.pollOptionCount <= 0) && row.item_order) {
      const order = Number(row.item_order);
      if (Number.isFinite(order) && order > pollState.pollOptionCount) pollState.pollOptionCount = order;
    }
  }

  // Normaliza selección + completed por conteo
  for (const chatState of Object.values(state.chats)) {
    for (const pollState of Object.values(chatState.polls || {})) {
      const unique = Array.from(new Set((pollState.adminSelectedLocalIds || []).map(Number).filter((n) => Number.isFinite(n))));
      unique.sort((a, b) => a - b);
      pollState.adminSelectedLocalIds = unique;
      pollState.adminSelectedNames = Array.from(new Set((pollState.adminSelectedNames || []).map((s) => String(s))));

      if (!pollState.completed && pollState.pollOptionCount > 0 && unique.length >= pollState.pollOptionCount) {
        pollState.completed = true;
      }
    }
  }

  return state;
}

async function saveState(state) {
  if (shouldUseDbFromEnv(process.env)) {
    await saveStateToDb(state);
    return;
  }

  await ensureDataDir();
  const tmpPath = `${STATE_PATH}.tmp`;
  const payload = JSON.stringify(state, null, 2) + '\n';
  await fs.writeFile(tmpPath, payload, 'utf8');
  try {
    await fs.rename(tmpPath, STATE_PATH);
  } catch (err) {
    // En Windows puede fallar si el destino existe/está bloqueado momentáneamente.
    try {
      await fs.unlink(STATE_PATH);
    } catch (_) {
      // ignore
    }
    await fs.rename(tmpPath, STATE_PATH);
  }
}

async function saveStateToDb(state) {
  // Map chatId + pollKey -> checklist_id
  const mapping = await query(process.env, (request) =>
    request.query(`
      SELECT checklist_id, checklist_key, poll_recipient_phone
      FROM wa.checklists
      WHERE active = 1;
    `)
  );

  const map = new Map();
  for (const row of mapping.recordset || []) {
    const chatId = toChatId(normalizePhoneDigits(row.poll_recipient_phone));
    const pollKey = slugifyKey(row.checklist_key);
    const checklistId = Number(row.checklist_id);
    if (chatId && pollKey && Number.isFinite(checklistId)) {
      map.set(`${chatId}|${pollKey}`, checklistId);
    }
  }

  for (const [chatId, chatState] of Object.entries(state.chats || {})) {
    const polls = chatState?.polls || {};
    for (const [pollKeyRaw, pollState] of Object.entries(polls)) {
      const pollKey = String(pollKeyRaw || 'default');
      const checklistId = map.get(`${chatId}|${pollKey}`);
      if (!checklistId) continue;

      const completed = Boolean(pollState.completed);

      const pollMessageId = pollState.pollMessageId ? String(pollState.pollMessageId) : null;
      const pollOptionCount = Number(pollState.pollOptionCount || 0);
      const lastPollSentAt = pollState.lastPollSentAt ? new Date(pollState.lastPollSentAt) : null;
      const lastReminderAt = pollState.lastReminderSentAt ? new Date(pollState.lastReminderSentAt) : null;
      const introSentAt = pollState.lastIntroSentAt ? new Date(pollState.lastIntroSentAt) : null;
      const introTargetDigits = chatIdToDigits(pollState.lastIntroTarget);

      await query(process.env, (request) => {
        request.input('checklist_id', sql.Int, checklistId);
        request.input('poll_message_id', sql.NVarChar(120), pollMessageId);
        request.input('poll_option_count', sql.TinyInt, pollOptionCount);
        request.input('intro_sent_at', sql.DateTime2, introSentAt);
        request.input('intro_target_phone', sql.VarChar(20), introTargetDigits);
        request.input('last_poll_sent_at', sql.DateTime2, lastPollSentAt);
        request.input('last_reminder_at', sql.DateTime2, lastReminderAt);
        request.input('completed', sql.Bit, completed);

        return request.query(`
          MERGE wa.checklist_state AS t
          USING (SELECT @checklist_id AS checklist_id) AS s
          ON t.checklist_id = s.checklist_id
          WHEN MATCHED THEN
            UPDATE SET
              poll_message_id = @poll_message_id,
              poll_option_count = @poll_option_count,
              intro_sent_at = COALESCE(@intro_sent_at, t.intro_sent_at),
              intro_target_phone = COALESCE(@intro_target_phone, t.intro_target_phone),
              last_poll_sent_at = @last_poll_sent_at,
              last_reminder_at = @last_reminder_at,
              completed_at = CASE WHEN @completed = 1 THEN COALESCE(t.completed_at, SYSDATETIME()) ELSE NULL END
          WHEN NOT MATCHED THEN
            INSERT (checklist_id, poll_message_id, poll_option_count, intro_sent_at, intro_target_phone, last_poll_sent_at, last_reminder_at, completed_at)
            VALUES (
              @checklist_id,
              @poll_message_id,
              @poll_option_count,
              @intro_sent_at,
              @intro_target_phone,
              @last_poll_sent_at,
              @last_reminder_at,
              CASE WHEN @completed = 1 THEN SYSDATETIME() ELSE NULL END
            );
        `);
      });

      // Ensure item status rows exist, then update done items based on localIds (0-based) -> item_order (1-based)
      await query(process.env, (request) => {
        request.input('checklist_id', sql.Int, checklistId);
        return request.query(`
          MERGE wa.checklist_item_status AS t
          USING (
            SELECT @checklist_id AS checklist_id, item_id
            FROM wa.checklist_items
            WHERE checklist_id = @checklist_id
          ) AS s
          ON t.checklist_id = s.checklist_id AND t.item_id = s.item_id
          WHEN NOT MATCHED THEN
            INSERT (checklist_id, item_id, is_done)
            VALUES (s.checklist_id, s.item_id, 0);

          UPDATE st
          SET st.is_done = 0, st.done_at = NULL
          FROM wa.checklist_item_status st
          WHERE st.checklist_id = @checklist_id;
        `);
      });

      const localIds = Array.isArray(pollState.adminSelectedLocalIds) ? pollState.adminSelectedLocalIds : [];
      const orders = Array.from(new Set(localIds.map((n) => Number(n) + 1).filter((n) => Number.isFinite(n) && n > 0)));
      if (orders.length > 0) {
        await query(process.env, (request) => {
          request.input('checklist_id', sql.Int, checklistId);
          const params = [];
          for (let i = 0; i < orders.length; i++) {
            const name = `o${i}`;
            request.input(name, sql.TinyInt, orders[i]);
            params.push(`@${name}`);
          }
          return request.query(`
            UPDATE st
            SET st.is_done = 1, st.done_at = SYSDATETIME()
            FROM wa.checklist_item_status st
            INNER JOIN wa.checklist_items i ON i.item_id = st.item_id
            WHERE st.checklist_id = @checklist_id
              AND i.item_order IN (${params.join(', ')});
          `);
        });
      }
    }
  }
}

function ensureChatState(rootState, chatId) {
  if (!rootState.chats[chatId]) {
    rootState.chats[chatId] = { polls: {}, introSentKeys: {} };
  }
  if (!rootState.chats[chatId].polls || typeof rootState.chats[chatId].polls !== 'object') {
    rootState.chats[chatId].polls = {};
  }
  if (!rootState.chats[chatId].introSentKeys || typeof rootState.chats[chatId].introSentKeys !== 'object') {
    rootState.chats[chatId].introSentKeys = {};
  }
  return rootState.chats[chatId];
}

function ensurePollState(chatState, pollKey) {
  const key = String(pollKey ?? 'default').trim() || 'default';
  if (!chatState.polls[key]) {
    chatState.polls[key] = makeEmptyPollState();
  }
  return chatState.polls[key];
}

function findPollStateByMessageId(chatState, pollMessageId) {
  const id = String(pollMessageId ?? '').trim();
  if (!id) return null;
  const polls = chatState?.polls;
  if (!polls || typeof polls !== 'object') return null;
  for (const poll of Object.values(polls)) {
    if (poll && poll.pollMessageId === id) return poll;
  }
  return null;
}

function setPollInfo(pollState, pollMessageId, optionCount) {
  pollState.pollMessageId = pollMessageId;
  pollState.pollOptionCount = optionCount;
  pollState.adminSelectedLocalIds = [];
  pollState.adminSelectedNames = [];
  pollState.completed = false;
}

function updateAdminSelection(pollState, selectedLocalIds) {
  const unique = Array.from(new Set((selectedLocalIds || []).map(Number).filter((n) => Number.isFinite(n))));
  unique.sort((a, b) => a - b);
  pollState.adminSelectedLocalIds = unique;

  if (pollState.pollOptionCount > 0 && unique.length >= pollState.pollOptionCount) {
    // si marcó todas
    pollState.completed = true;
  } else {
    pollState.completed = false;
  }
}

module.exports = {
  getDateInTimeZone,
  loadState,
  saveState,
  ensureChatState,
  ensurePollState,
  findPollStateByMessageId,
  setPollInfo,
  updateAdminSelection
};
