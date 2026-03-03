function formatReminderForPoll(pollTitle, tasks, selectedNames) {
  const selectedSet = new Set(selectedNames || []);
  const pending = tasks.filter((t) => !selectedSet.has(t));

  if (pending.length === 0) {
    return `✅ "${pollTitle}": todo marcado. Gracias.`;
  }

  const lines = [];
  lines.push(`⏰ Recordatorio: marca en la encuesta -> ${pollTitle}`);
  lines.push('Pendientes:');
  for (const task of pending) lines.push(`- ${task}`);
  return lines.join('\n');
}

module.exports = {
  formatReminderForPoll
};
