const { formatReminderForPoll } = require('../src/pollMessages');

const tasks = Array.from({ length: 12 }, (_, i) => `Semana ${i + 1}: guía + ppt + recurso/actividad`);
const selectedNames = tasks.slice(0, 6);

console.log(
  formatReminderForPoll('Checklist Material Didáctico - Inteligencia Artificial 1 (FABRICIO BORJA)', tasks, selectedNames)
);
