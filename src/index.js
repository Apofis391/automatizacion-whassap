const dotenv = require('dotenv');
const cron = require('node-cron');
const qrcode = require('qrcode-terminal');
const { Client, LocalAuth, Poll } = require('whatsapp-web.js');

const { loadRecipients } = require('./recipients');
const { formatReminderForPoll } = require('./pollMessages');
const {
  loadState,
  saveState,
  ensureChatState,
  setPollInfo,
  updateAdminSelection,
  getDateInTimeZone
} = require('./pollState');

dotenv.config();

function nowIso() {
  return new Date().toISOString();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHourInTimeZone(timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hour12: false
  }).formatToParts(new Date());
  const hourPart = parts.find((p) => p.type === 'hour');
  return hourPart ? Number(hourPart.value) : new Date().getHours();
}

function makeCronForReminders(startHour, endHour, everyHours) {
  return `0 ${startHour}-${endHour}/${everyHours} * * *`;
}

function makeCronForEverySeconds(seconds) {
  const s = Math.max(1, Math.min(59, Number(seconds)));
  return `*/${s} * * * * *`;
}

function normalizeTasks(tasks) {
  return (tasks || []).map((t) => String(t ?? '').trim()).filter(Boolean);
}

function chunk(array, size) {
  const out = [];
  for (let i = 0; i < array.length; i += size) {
    out.push(array.slice(i, i + size));
  }
  return out;
}

async function sendPollForRecipient(client, recipient, tasks, rootState) {
  const chatState = ensureChatState(rootState, recipient.chatId);
  const pollTitle = recipient.pollTitle || (recipient.name ? `Tareas ${recipient.name} (hoy)` : 'Tareas (hoy)');

  const options = tasks.slice(0, 12);
  if (options.length === 0) return;

  const poll = new Poll(pollTitle, options, { allowMultipleAnswers: true });
  const sent = await client.sendMessage(recipient.chatId, poll);

  setPollInfo(chatState, sent.id?._serialized || null, options.length);
  chatState.lastPollSentAt = nowIso();
}

async function sendReminderIfNeeded(client, recipient, tasks, rootState) {
  const chatState = ensureChatState(rootState, recipient.chatId);
  if (chatState.completed) return;

  const selectedNames = Array.isArray(chatState.adminSelectedNames) ? chatState.adminSelectedNames : [];
  const pollTitle = recipient.pollTitle || (recipient.name ? `Tareas ${recipient.name} (hoy)` : 'Tareas (hoy)');
  const text = formatReminderForPoll(pollTitle, tasks, selectedNames);
  const reminderTarget = recipient.reminderChatId || recipient.chatId;
  await client.sendMessage(reminderTarget, text);
  chatState.lastReminderSentAt = nowIso();
}

async function main() {
  const timeZone = (process.env.TIMEZONE || 'America/Guayaquil').trim();
  const reminderEveryHours = Number(process.env.REMINDER_EVERY_HOURS || 3);
  const testEverySeconds = Number(process.env.TEST_EVERY_SECONDS || 0);
  const startHour = Number(process.env.START_HOUR || 9);
  const endHour = Number(process.env.END_HOUR || 21);
  const batchSize = Number(process.env.BATCH_SIZE || 5);
  const batchDelaySeconds = Number(process.env.BATCH_DELAY_SECONDS || 60);
  const headless = String(process.env.HEADLESS || '0').trim() === '1';
  const sendOnStart = String(process.env.SEND_LIST_ON_START || '1').trim() === '1';

  if (!Number.isFinite(reminderEveryHours) || reminderEveryHours <= 0) throw new Error('REMINDER_EVERY_HOURS inválido');
  if (!Number.isFinite(startHour) || !Number.isFinite(endHour) || startHour < 0 || endHour > 23 || startHour >= endHour) {
    throw new Error('START_HOUR / END_HOUR inválidos');
  }

  const client = new Client({
    authStrategy: new LocalAuth({ dataPath: 'data/.wwebjs_auth' }),
    puppeteer: {
      headless,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    }
  });

  client.on('qr', (qr) => {
    console.log('Escanea este QR con WhatsApp (Dispositivos vinculados):');
    qrcode.generate(qr, { small: true });
  });

  client.on('auth_failure', (msg) => {
    console.error('Fallo de autenticación:', msg);
  });

  client.on('ready', async () => {
    console.log('✅ Cliente listo');

    const adminWid = client.info?.wid?._serialized;
    if (adminWid) console.log(`Admin WID: ${adminWid}`);

    const recipientsRaw = await loadRecipients(process.env);
    const recipients = recipientsRaw
      .map((r) => ({
        name: String(r.name ?? '').trim(),
        chatId: String(r.chatId ?? '').trim(),
        reminderChatId: String(r.reminderChatId ?? '').trim(),
        pollTitle: String(r.pollTitle ?? '').trim(),
        tasks: normalizeTasks(r.tasks)
      }))
      .filter((r) => r.chatId && r.tasks.length > 0);

    if (recipients.length === 0) {
      throw new Error('No hay destinatarios válidos en data/recipients.json');
    }

    const effectiveBatchSize = (Number.isFinite(batchSize) && batchSize > 0) ? Math.floor(batchSize) : 5;
    const effectiveBatchDelayMs = (Number.isFinite(batchDelaySeconds) && batchDelaySeconds >= 0)
      ? Math.floor(batchDelaySeconds * 1000)
      : 60000;

    let isSendingPolls = false;
    let isSendingReminders = false;

    // Enviar encuestas al iniciar (opcional)
    if (sendOnStart) {
      if (!isSendingPolls) {
        isSendingPolls = true;
        try {
          const state = await loadState(timeZone);
          const batches = chunk(recipients, effectiveBatchSize);
          for (let idx = 0; idx < batches.length; idx++) {
            const batch = batches[idx];
            for (const recipient of batch) {
              ensureChatState(state, recipient.chatId);
              await sendPollForRecipient(client, recipient, recipient.tasks, state);
            }
            await saveState(state);
            if (idx < batches.length - 1 && effectiveBatchDelayMs > 0) {
              await sleep(effectiveBatchDelayMs);
            }
          }
        } finally {
          isSendingPolls = false;
        }
      }
    }

    // Envío diario 09:00 Ecuador: reset + nuevas encuestas
    cron.schedule('0 9 * * *', async () => {
      try {
        if (isSendingPolls) return;
        isSendingPolls = true;

        const state = await loadState(timeZone);
        state.date = getDateInTimeZone(timeZone);
        state.chats = {};

        const batches = chunk(recipients, effectiveBatchSize);
        for (let idx = 0; idx < batches.length; idx++) {
          const batch = batches[idx];
          for (const recipient of batch) {
            ensureChatState(state, recipient.chatId);
            await sendPollForRecipient(client, recipient, recipient.tasks, state);
          }
          await saveState(state);
          if (idx < batches.length - 1 && effectiveBatchDelayMs > 0) {
            await sleep(effectiveBatchDelayMs);
          }
        }
      } catch (err) {
        console.error('Error en envío diario:', err);
      } finally {
        isSendingPolls = false;
      }
    }, { timezone: timeZone });

    const scheduleSpec = (Number.isFinite(testEverySeconds) && testEverySeconds > 0)
      ? makeCronForEverySeconds(testEverySeconds)
      : makeCronForReminders(startHour, endHour, reminderEveryHours);

    cron.schedule(scheduleSpec, async () => {
      try {
        if (isSendingReminders) return;
        isSendingReminders = true;

        // Si estamos usando el modo normal (horas), igual evitamos salirnos de la ventana
        // por el batching (podría tardar minutos).
        if (!(Number.isFinite(testEverySeconds) && testEverySeconds > 0)) {
          const hourNow = getHourInTimeZone(timeZone);
          if (hourNow < startHour || hourNow > endHour) return;
        }

        const state = await loadState(timeZone);
        const batches = chunk(recipients, effectiveBatchSize);
        for (let idx = 0; idx < batches.length; idx++) {
          // En cada batch, volvemos a validar la ventana horaria (por si se extendió)
          if (!(Number.isFinite(testEverySeconds) && testEverySeconds > 0)) {
            const hourNow = getHourInTimeZone(timeZone);
            if (hourNow < startHour || hourNow > endHour) break;
          }

          const batch = batches[idx];
          for (const recipient of batch) {
            ensureChatState(state, recipient.chatId);
            const chatState = state.chats[recipient.chatId];

            // si no hay encuesta activa, créala
            if (!chatState.pollMessageId) {
              await sendPollForRecipient(client, recipient, recipient.tasks, state);
              continue;
            }

            if (!chatState.completed) {
              await sendReminderIfNeeded(client, recipient, recipient.tasks, state);
            }
          }

          await saveState(state);
          if (idx < batches.length - 1 && effectiveBatchDelayMs > 0) {
            await sleep(effectiveBatchDelayMs);
          }
        }
      } catch (err) {
        console.error('Error en recordatorio:', err);
      } finally {
        isSendingReminders = false;
      }
    }, { timezone: timeZone });

    console.log(`⏱️ Recordatorios programados: ${scheduleSpec} (${timeZone})`);

    // Votos en encuestas: solo cuentan los votos del admin
    client.on('vote_update', async (vote) => {
      try {
        const voter = vote?.voter;
        if (adminWid && voter !== adminWid) return;

        const chatId = vote?.parentMessage?.from;
        if (!chatId) return;

        const parentOptionsCount = Array.isArray(vote?.parentMessage?.pollOptions)
          ? vote.parentMessage.pollOptions.length
          : 0;

        const state = await loadState(timeZone);
        const chatState = ensureChatState(state, chatId);

        if (parentOptionsCount > 0) {
          chatState.pollOptionCount = parentOptionsCount;
        }

        const selectedLocalIds = (vote.selectedOptions || []).map((o) => o.localId);
        updateAdminSelection(chatState, selectedLocalIds);

        chatState.adminSelectedNames = (vote.selectedOptions || []).map((o) => o.name).filter(Boolean);
        await saveState(state);

        if (chatState.completed) {
          await client.sendMessage(chatId, '✅ Listo: ya marcaste todas las opciones. Se detienen recordatorios para hoy.');
        }
      } catch (err) {
        console.error('Error procesando vote_update:', err);
      }
    });
  });

  // Debug opcional: escribe !debug en un chat para que responda con el id (útil en grupos)
  client.on('message_create', async (msg) => {
    try {
      if (!msg.fromMe) return;
      if (String(msg.body || '').trim() !== '!debug') return;
      await client.sendMessage(msg.to, `debug: to=${msg.to} fromMe=1 author=${msg.author || 'n/a'}`);
    } catch (err) {
      console.error('Error en debug:', err);
    }
  });

  await client.initialize();
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
