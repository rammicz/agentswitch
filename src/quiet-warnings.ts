// Node 22 flags node:sqlite as experimental and prints a warning on every CLI run. The CLI entry imports this
// before it loads any module that uses node:sqlite. Every other warning still reaches
// Node's own handlers unchanged.
const handlers = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', warning => {
  if (warning.name === 'ExperimentalWarning' && /\bSQLite\b/.test(warning.message)) return;
  for (const handler of handlers) handler.call(process, warning);
});
