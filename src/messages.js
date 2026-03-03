function formatChecklist(tasks, state) {
  const lines = [];
  lines.push('📋 Lista de tareas (responde: check <n>)');
  lines.push('');

  for (const task of tasks) {
    const checked = Boolean(state.checked[String(task.id)]);
    lines.push(`${checked ? '✅' : '⬜'} ${task.id}) ${task.title}`);
  }

  lines.push('');
  lines.push('Comandos:');
  lines.push('- lista');
  lines.push('- check 2');
  lines.push('- uncheck 2');
  lines.push('- reset');

  return lines.join('\n');
}

function formatReminder(tasks, state) {
  const pending = tasks.filter(t => !state.checked[String(t.id)]);
  const lines = [];
  lines.push('⏰ Recordatorio: tareas pendientes');
  lines.push('');

  for (const task of pending) {
    lines.push(`⬜ ${task.id}) ${task.title}`);
  }

  lines.push('');
  lines.push('Marca una como hecha respondiendo: check <n>');
  return lines.join('\n');
}

function parseCommand(bodyRaw) {
  const body = String(bodyRaw ?? '').trim();
  const lower = body.toLowerCase();

  if (lower === 'lista' || lower === 'list') return { type: 'list' };
  if (lower === 'reset') return { type: 'reset' };
  if (lower === '!debug') return { type: 'debug' };

  const checkMatch = lower.match(/^(check|ok|done)\s+(\d+)$/i);
  if (checkMatch) return { type: 'check', id: Number(checkMatch[2]) };

  const uncheckMatch = lower.match(/^(uncheck|undo)\s+(\d+)$/i);
  if (uncheckMatch) return { type: 'uncheck', id: Number(uncheckMatch[2]) };

  return { type: 'unknown' };
}

module.exports = {
  formatChecklist,
  formatReminder,
  parseCommand
};
