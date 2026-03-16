const dotenv = require('dotenv');
const cron = require('node-cron');
const qrcode = require('qrcode-terminal');
const { Client, LocalAuth, Poll } = require('whatsapp-web.js');
const puppeteer = require('puppeteer');
const { LoadUtils } = require('whatsapp-web.js/src/util/Injected/Utils');
const { ExposeStore } = require('whatsapp-web.js/src/util/Injected/Store');

const { loadRecipients } = require('./recipients');
const { formatReminderForPoll } = require('./pollMessages');
const { formatDidacticRequestMessage } = require('./didacticTemplate');
const {
  loadState,
  saveState,
  ensureChatState,
  ensurePollState,
  findPollStateByMessageId,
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

async function hasWWebJS(client) {
  try {
    return Boolean(await client.pupPage?.evaluate(
      'window.WWebJS && typeof window.WWebJS.getChat === "function"'
    ));
  } catch (_) {
    return false;
  }
}

async function hasStore(client) {
  try {
    return Boolean(await client.pupPage?.evaluate('window.Store != undefined'));
  } catch (_) {
    return false;
  }
}

async function ensureWWebJS(client, { retries = 40, delayMs = 250 } = {}) {
  for (let attempt = 0; attempt < retries; attempt++) {
    if (await hasWWebJS(client)) return true;

    // Si WhatsApp Web recargó, puede perderse Store/WWebJS; re-inyectamos.
    const storeOk = await hasStore(client);
    if (!storeOk) {
      try {
        // En versiones modernas (Comet >= 2.3000.x) esto vuelve a exponer window.Store.
        await client.pupPage.evaluate(ExposeStore);
      } catch (_) {
        // ignore; fallbacks below
      }
    }

    if (await hasStore(client)) {
      try {
        await client.pupPage.evaluate(LoadUtils);
      } catch (_) {
        // ignore; we'll retry
      }
      if (await hasWWebJS(client)) return true;
    }

    try {
      if (typeof client.inject === 'function') {
        await client.inject();
      }
    } catch (_) {
      // ignore; we'll retry
    }
    await sleep(delayMs);
  }
  return await hasWWebJS(client);
}

async function safeSendMessage(client, chatId, content, { label = 'mensaje', retryOnce = true } = {}) {
  const rawTarget = String(chatId ?? '').trim();
  if (!rawTarget) return undefined;

  let target = rawTarget;

  // Si es un contacto, valida que exista en WhatsApp para evitar fallos raros del lado web.
  if (target.endsWith('@c.us')) {
    try {
      const digits = target.replace(/@c\.us$/i, '');
      const wid = await client.getNumberId(digits);
      if (!wid) {
        console.warn(`⚠️ ${label}: número no registrado en WhatsApp: ${target}`);
        return undefined;
      }

      // Usa el id serializado que WhatsApp devuelve (más estable que asumir el sufijo).
      const serialized = wid?._serialized || wid?.id?._serialized;
      if (serialized && typeof serialized === 'string') {
        target = serialized;
      }
    } catch (_) {
      // ignore; no bloqueamos el envío si falla el check
    }
  }

  try {
    // Intento “optimista”: a veces la sonda falla pero sendMessage funciona.
    await ensureWWebJS(client);
    return await client.sendMessage(target, content);
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.includes('Invariant Violation')) {
      console.warn(`⚠️ ${label}: WhatsApp no pudo resolver chat para ${target}. Se omite.`);
      return undefined;
    }
    const looksLikeMissingInjection = msg.includes('getChat') || msg.includes('WWebJS');
    if (retryOnce && looksLikeMissingInjection) {
      await sleep(750);
      await ensureWWebJS(client, { retries: 80, delayMs: 250 });
      return await safeSendMessage(client, target, content, { label, retryOnce: false });
    }
    throw err;
  }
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

function getTimePartsInTimeZone(timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(new Date());
  const hourPart = parts.find((p) => p.type === 'hour');
  const minutePart = parts.find((p) => p.type === 'minute');
  return {
    hour: hourPart ? Number(hourPart.value) : new Date().getHours(),
    minute: minutePart ? Number(minutePart.value) : new Date().getMinutes()
  };
}

function isWithinWindowStrict(timeZone, startHour, endHour) {
  const { hour, minute } = getTimePartsInTimeZone(timeZone);
  if (hour < startHour) return false;
  if (hour > endHour) return false;
  // Corte estricto: después de END_HOUR:00 ya no envía
  if (hour === endHour && minute > 0) return false;
  return true;
}

function makeCronForReminders(startHour, endHour, everyHours) {
  return `0 ${startHour}-${endHour}/${everyHours} * * *`;
}

function normalizeTasks(tasks) {
  return (tasks || []).map((t) => String(t ?? '').trim()).filter(Boolean);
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

function chunk(array, size) {
  const out = [];
  for (let i = 0; i < array.length; i += size) {
    out.push(array.slice(i, i + size));
  }
  return out;
}

async function sendIntroIfNeeded(client, recipient, rootState) {
  const chatState = ensureChatState(rootState, recipient.chatId);
  const pollState = ensurePollState(chatState, recipient.pollKey);

  const shouldSendIntro = Boolean(recipient.introMessage)
    || Boolean(recipient.didacticRequest)
    || Boolean(recipient.courseName)
    || Boolean(recipient.teacherName);

  if (!shouldSendIntro) return;

  const introKey = String(recipient.pollKey || 'default');
  const introTarget = recipient.reminderChatId || recipient.chatId;
  const hasAnyIntroStamp = Boolean(chatState.introSentKeys && chatState.introSentKeys[introKey]);
  const lastTarget = String(pollState.lastIntroTarget || '').trim();

  // Si ya enviamos intro a este mismo destino, no repetir.
  // Si no tenemos lastIntroTarget (estado viejo), asumimos que si el destino es el mismo chat,
  // ya se envió; si el destino ahora es distinto (reminderChat), permitimos 1 reenvío.
  if (hasAnyIntroStamp) {
    if (lastTarget && lastTarget === introTarget) return;
    if (!lastTarget && introTarget === recipient.chatId) return;
  }

  const introText = String(recipient.introMessage || '').trim() || formatDidacticRequestMessage({
    instituteName: process.env.INSTITUTE_NAME,
    teacherName: recipient.teacherName,
    courseName: recipient.courseName,
    uploadLink: recipient.uploadLink || process.env.UPLOAD_LINK,
    presentationTemplateLink: recipient.presentationTemplateLink || process.env.PRESENTATION_TEMPLATE_LINK,
    dueDate: recipient.dueDate || process.env.DUE_DATE,
    senderName: process.env.SENDER_NAME,
    senderRole: process.env.SENDER_ROLE,
    senderPhone: process.env.SENDER_PHONE
  });

  await safeSendMessage(client, introTarget, introText, { label: 'intro' });
  pollState.lastIntroSentAt = nowIso();
  pollState.lastIntroTarget = introTarget;
  if (chatState.introSentKeys) {
    chatState.introSentKeys[introKey] = pollState.lastIntroSentAt;
  }
}

async function sendPollForRecipient(client, recipient, tasks, rootState) {
  const chatState = ensureChatState(rootState, recipient.chatId);
  const pollState = ensurePollState(chatState, recipient.pollKey);
  const pollTitle = recipient.pollTitle || (recipient.name ? `Tareas ${recipient.name} (hoy)` : 'Tareas (hoy)');

  await sendIntroIfNeeded(client, recipient, rootState);

  const options = tasks.slice(0, 12);
  if (options.length === 0) return;

  const poll = new Poll(pollTitle, options, { allowMultipleAnswers: true });
  const sent = await safeSendMessage(client, recipient.chatId, poll, { label: 'poll' });
  if (!sent) return;

  setPollInfo(pollState, sent.id?._serialized || null, options.length);
  pollState.lastPollSentAt = nowIso();
}

async function sendReminderIfNeeded(client, recipient, tasks, rootState) {
  const chatState = ensureChatState(rootState, recipient.chatId);
  const pollState = ensurePollState(chatState, recipient.pollKey);
  if (pollState.completed) return;

  // Asegura que el docente reciba el mensaje largo la primera vez,
  // incluso si la encuesta ya existía.
  await sendIntroIfNeeded(client, recipient, rootState);

  const selectedNames = Array.isArray(pollState.adminSelectedNames) ? pollState.adminSelectedNames : [];
  const pollTitle = recipient.pollTitle || (recipient.name ? `Tareas ${recipient.name} (hoy)` : 'Tareas (hoy)');
  const text = formatReminderForPoll(pollTitle, tasks, selectedNames);
  const reminderTarget = recipient.reminderChatId || recipient.chatId;

  const sent = await safeSendMessage(client, reminderTarget, text, { label: 'recordatorio' });
  if (!sent) return;
  pollState.lastReminderSentAt = nowIso();
}

async function main() {
  const timeZone = (process.env.TIMEZONE || 'America/Guayaquil').trim();
  const reminderEveryHours = Number(process.env.REMINDER_EVERY_HOURS || 2);
  const startHour = Number(process.env.START_HOUR || 9);
  const endHour = Number(process.env.END_HOUR || 21);
  const batchSize = Number(process.env.BATCH_SIZE || 5);
  const batchDelaySeconds = Number(process.env.BATCH_DELAY_SECONDS || 60);
  const headless = String(process.env.HEADLESS || '0').trim() === '1';
  const sendOnStart = String(process.env.SEND_LIST_ON_START || '1').trim() === '1';

  const executablePath = String(process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH || '').trim()
    || puppeteer.executablePath();

  if (!Number.isFinite(reminderEveryHours) || ![2, 3].includes(Math.floor(reminderEveryHours))) {
    throw new Error('REMINDER_EVERY_HOURS inválido (solo 2 o 3)');
  }
  if (!Number.isFinite(startHour) || !Number.isFinite(endHour) || startHour < 0 || endHour > 23 || startHour >= endHour) {
    throw new Error('START_HOUR / END_HOUR inválidos');
  }

  const client = new Client({
    authStrategy: new LocalAuth({ dataPath: 'data/.wwebjs_auth' }),
    puppeteer: {
      headless,
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu'
      ]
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
        pollKey: slugifyKey(r.key ?? r.courseName ?? r.pollTitle ?? r.name ?? 'default'),
        dailyReset: (r.dailyReset === undefined) ? true : Boolean(r.dailyReset),
        tasks: normalizeTasks(r.tasks),
        introMessage: String(r.introMessage ?? '').trim(),
        didacticRequest: Boolean(r.didacticRequest),
        teacherName: String(r.teacherName ?? '').trim(),
        courseName: String(r.courseName ?? '').trim(),
        uploadLink: String(r.uploadLink ?? '').trim(),
        presentationTemplateLink: String(r.presentationTemplateLink ?? '').trim(),
        dueDate: String(r.dueDate ?? '').trim()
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
              const chatState = ensureChatState(state, recipient.chatId);
              const pollState = ensurePollState(chatState, recipient.pollKey);
              if (!pollState.pollMessageId) {
                await sendPollForRecipient(client, recipient, recipient.tasks, state);
              }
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
        // Reseteo selectivo por destinatario
        for (const recipient of recipients) {
          if (!recipient.dailyReset) continue;
          const chatState = ensureChatState(state, recipient.chatId);
          // borra solo el pollKey de este destinatario
          if (chatState.polls && chatState.polls[recipient.pollKey]) {
            delete chatState.polls[recipient.pollKey];
          }
        }

        const batches = chunk(recipients, effectiveBatchSize);
        for (let idx = 0; idx < batches.length; idx++) {
          const batch = batches[idx];
          for (const recipient of batch) {
            const chatState = ensureChatState(state, recipient.chatId);
            const pollState = ensurePollState(chatState, recipient.pollKey);
            if (!pollState.pollMessageId) {
              await sendPollForRecipient(client, recipient, recipient.tasks, state);
            }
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

    const scheduleSpec = makeCronForReminders(startHour, endHour, reminderEveryHours);

    cron.schedule(scheduleSpec, async () => {
      try {
        if (isSendingReminders) return;
        isSendingReminders = true;

        // Evita salirnos de la ventana por el batching (podría tardar minutos).
        if (!isWithinWindowStrict(timeZone, startHour, endHour)) return;

        const state = await loadState(timeZone);
        let stopDueToWindow = false;
        const batches = chunk(recipients, effectiveBatchSize);
        for (let idx = 0; idx < batches.length; idx++) {
          // En cada batch, volvemos a validar la ventana horaria (por si se extendió)
          if (!isWithinWindowStrict(timeZone, startHour, endHour)) {
            stopDueToWindow = true;
            break;
          }

          const batch = batches[idx];
          for (const recipient of batch) {
            if (!isWithinWindowStrict(timeZone, startHour, endHour)) {
              stopDueToWindow = true;
              break;
            }

            const chatState = ensureChatState(state, recipient.chatId);
            const pollState = ensurePollState(chatState, recipient.pollKey);

            // si no hay encuesta activa, créala
            if (!pollState.pollMessageId) {
              await sendPollForRecipient(client, recipient, recipient.tasks, state);
              continue;
            }

            if (!pollState.completed) {
              await sendReminderIfNeeded(client, recipient, recipient.tasks, state);
            }
          }

          await saveState(state);

          if (stopDueToWindow) break;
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

        const pollMessageId = vote?.parentMessage?.id?._serialized
          || vote?.parentMessage?.id?.id
          || null;

        const parentOptionsCount = Array.isArray(vote?.parentMessage?.pollOptions)
          ? vote.parentMessage.pollOptions.length
          : 0;

        const state = await loadState(timeZone);
        const chatState = ensureChatState(state, chatId);
        const pollState = findPollStateByMessageId(chatState, pollMessageId) || ensurePollState(chatState, 'default');

        if (parentOptionsCount > 0) {
          pollState.pollOptionCount = parentOptionsCount;
        }

        const selectedLocalIds = (vote.selectedOptions || []).map((o) => o.localId);
        updateAdminSelection(pollState, selectedLocalIds);

        pollState.adminSelectedNames = (vote.selectedOptions || []).map((o) => o.name).filter(Boolean);
        await saveState(state);

        if (pollState.completed) {
          const title = String(vote?.parentMessage?.body || '').trim();
          const suffix = title ? ` (${title})` : '';
          await safeSendMessage(
            client,
            chatId,
            `✅ Listo: ya marcaste todas las opciones${suffix}. Se detienen recordatorios para hoy.`,
            { label: 'confirmación' }
          );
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
      await safeSendMessage(client, msg.to, `debug: to=${msg.to} fromMe=1 author=${msg.author || 'n/a'}`, { label: 'debug' });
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
