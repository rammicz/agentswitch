// Node 22 flags node:sqlite as experimental and prints a warning on every CLI run. Imported first by the CLI
// entry so the filter is in place before any module loads node:sqlite. Every other warning still reaches
// Node's own handlers unchanged.
const handlers = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', warning => {
  if (warning.name === 'ExperimentalWarning' && /\bSQLite\b/.test(warning.message)) return;
  for (const handler of handlers) handler.call(process, warning);
});
