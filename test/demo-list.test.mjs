import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tempDir } from './fixtures/temp.mjs';
import { scaled } from './fixtures/timeouts.mjs';

// The demo's session list in a real PTY (#37): words stay whole in the details pane, wide terminals show whole
// titles, and an empty result lists only keys that work.
const repo = resolve('.');
const timeout = scaled(120_000);
async function demo(columns, rows, actions, now) {
  const root = await tempDir('agentswitch-demo-');
  const cwd = join(root, 'workspace');
  await mkdir(cwd);
  const env = { AGENTSWITCH_STATE_DIR: join(root, 'state'), AGENTSWITCH_NO_UPDATE_CHECK: '1', NODE_NO_WARNINGS: '1', CLI_TEST_NOW: now };
  const child = spawnSync('python3', ['test/fixtures/drive-integration.py'], { encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024,
    input: JSON.stringify({ node: process.execPath, runner: join(repo, 'test/fixtures/integration-runner.mjs'), cwd, env, actions: [...actions, { send: '\x03' }], args: ['--demo'], columns, rows }) });
  if (child.error) throw new Error(`PTY driver failed: ${child.error.message}\n${child.stderr?.slice(-4096) ?? ''}`, { cause: child.error });
  assert.equal(child.status, 0, child.stderr);
  const [{ output }] = JSON.parse(child.stdout);
  // Frames as rows without the one-cell margin and the terminal modes set on exit.
  return output.split('\x1b[2J\x1b[H').slice(1).map(frame => frame.split(/\r?\n/).map(row => row.replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '').slice(1).trimEnd()));
}
const lastWith = (frames, text) => frames.findLast(rows => rows.some(row => row.includes(text)));
// Rows from the one holding `first` on, joined by spaces as word-wrapped rows read.
const joined = (rows, first) => rows.slice(rows.findIndex(row => row.includes(first))).join(' ');
// The details text from the excerpt to the end of the pane, its rows joined by spaces: a word cut across rows breaks it.
function excerptText(rows) {
  const start = rows.findIndex(row => row.includes('Opening request:'));
  assert.ok(start >= 0, JSON.stringify(rows));
  const pane = rows.slice(start).map(row => row.includes('│ ') ? row.slice(row.indexOf('│ ') + 2) : row);
  return pane.slice(0, pane.findIndex(text => !text || text.startsWith('↑↓'))).join(' ');
}

const noRowWider = (frames, columns) => { for (const row of frames.flat()) assert.ok(Array.from(row).length <= columns - 2, JSON.stringify(row)); };

for (const [columns, rows] of [[40, 24], [80, 24], [100, 30]]) {
  test(`#37 demo at ${columns} columns: whole titles, whole words, working and visible keys, one session ID, other folders marked`, async () => {
    const frames = await demo(columns, rows, [{ wait: 'Opening request: Build' }, { send: '\x1b[B' }, { wait: 'Opening request: Preserve' },
      // The demo also searches folder paths; a long test folder can contain any letters, but not this '#'.
      { send: 'none #37' }, { wait: 'Search: none #37' }, { wait: 'No matching sessions' },
      { send: '\x15\t' }, { wait: 'Scope: global' }, { wait: 'Fix Unicod' }, { wait: 'Enter preview' },
      { send: '\r' }, { wait: 'Enter choose target' }, { send: '\r' }, { wait: 'Enter review' }, { send: '\r' }, { wait: 'Enter confirm continuation' },
      { send: '\x1b' }, { wait: 'Enter review' }, { send: 'w' }, { wait: 'Explicit workspace override' }], '2026-11-30T14:00:00Z');
    noRowWider(frames, columns);
    // Text wraps instead of being cut. Only a one-row result and the one-row folder are shortened with …; the other …
    // belong to the search placeholder and progress messages.
    for (const part of frames.flat().flatMap(row => row.split(' │ '))) {
      if (/^[›↳ ] (codex|claude) |^Folder:? /u.test(part)) continue;
      assert.ok(!part.replace(/(type to search history|Finding local sessions|Searching history|Loading)…/gu, '').includes('…'), JSON.stringify(part));
    }
    for (const [title, excerpt] of [['Finish the session picker', 'Opening request: Build a quiet session picker with keyboard navigation.'],
      ['Investigate context handoff', 'Opening request: Preserve constraints and show omitted history during transfer.']]) {
      const screen = lastWith(frames, excerpt.slice(0, 22));
      // The scope stays in view at every width.
      assert.ok(screen.some(row => row.includes('Tab Scope: folder')), JSON.stringify(screen));
      if (columns >= 80) {
        assert.ok(screen.some(row => /^. codex  Finish the session picker +9d ago/.test(row)), JSON.stringify(screen));
        assert.ok(screen.some(row => /^. claude Investigate context handoff +10d ago/.test(row)), JSON.stringify(screen));
      }
      assert.ok(screen.some(row => row.endsWith(title)), 'the details title');
      assert.ok(excerptText(screen).startsWith(excerpt), JSON.stringify(screen));
      const divider = screen.find(row => row.includes(' │ '));
      // Side by side, the details pane keeps at least 40 cells.
      if (divider) assert.ok(columns - 2 - (Array.from(divider).indexOf('│') + 2) >= 40, divider);
    }
    const empty = lastWith(frames, 'No matching sessions');
    assert.ok(joined(empty, 'No matching sessions').startsWith('No matching sessions. Clear the search or change scope.'), JSON.stringify(empty));
    assert.ok(joined(empty, 'agentswitch').startsWith('agentswitch / DEMO — synthetic sessions'), JSON.stringify(empty));
    assert.equal(empty.find(row => row.endsWith('Esc quit')), 'Ctrl+U clear search  Esc quit', JSON.stringify(empty));
    assert.ok(!empty.some(row => /Enter preview|↑↓ select/.test(row)), JSON.stringify(empty));
    // Global scope: only the result from another folder names that folder in its row.
    const global = lastWith(frames, 'Fix Unicod');
    assert.ok(global.some(row => row.includes('Tab Scope: global')), JSON.stringify(global));
    assert.match(global.find(row => row.includes('Fix Unicod')), /Fix Unicod.* another.*11d ago/u, JSON.stringify(global));
    assert.ok(global.filter(row => /^. (codex|claude) /u.test(row) && row.includes('another')).length === 1, JSON.stringify(global));
    // Short screens offer no scrolling.
    const preview = lastWith(frames, 'Enter choose target');
    for (const text of ['Last used: 9d ago (2026-11-21 10:00 UTC)', '2 items · 1 user · 1 assistant · 0 tool']) assert.ok(joined(preview, text.slice(0, 10)).startsWith(text), JSON.stringify(preview));
    assert.ok(!preview.some(row => row.includes('scroll')), JSON.stringify(preview));
    const target = lastWith(frames, 'Enter review');
    for (const key of ['Enter review', 'Esc back', 'W change workspace']) assert.ok(target.some(row => row.includes(key)), `${key}: ${JSON.stringify(target)}`);
    const summary = lastWith(frames, 'Enter confirm continuation');
    assert.ok(summary.includes('  From  codex/demo-codex'), JSON.stringify(summary));
    // The summary holds the test folder's full path, which can make it scroll; tui.test.mjs covers its scroll hint.
    assert.ok(!summary.some(row => row.includes('(demo-codex)')), JSON.stringify(summary));
  });
}

for (const [now, age] of [['2026-11-25T14:00:00Z', '6d ago'], ['2027-03-02T14:00:00Z', '103d ago']]) {
  test(`#37 the other-folder marker fits with an age of ${age} at 40 columns`, async () => {
    const frames = await demo(40, 24, [{ wait: 'Opening request: Build' }, { send: '\t' },
      { wait: 'Scope: global' }, { wait: age }], now);
    noRowWider(frames, 40);
    const row = lastWith(frames, age).find(row => row.includes(age));
    assert.match(row, /^. claude Fix Unico.* another.* ago$/u);
  });
}
