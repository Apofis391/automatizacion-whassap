function formatReminderForPoll(pollTitle, tasks, selectedNames) {
  const title = String(pollTitle ?? '').trim() || 'Checklist';
  const selectedSet = new Set((selectedNames || []).map((s) => String(s).trim()).filter(Boolean));

  const pending = (tasks || [])
    .map((t) => String(t ?? '').trim())
    .filter(Boolean)
    .filter((t) => !selectedSet.has(t));

  if (pending.length === 0) {
    return `✅ ${title}\nTodo completo.`;
  }

  // Formato solicitado: título + lista en texto (solo lo que falta).
  return [title, ...pending].join('\n');
}

module.exports = {
  formatReminderForPoll
};
