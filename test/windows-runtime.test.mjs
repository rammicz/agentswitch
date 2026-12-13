import assert from 'node:assert/strict';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { windowsNpmEntry } from '../dist/windows-runtime.js';
import { tempDir } from './fixtures/temp.mjs';

const npmCmdShim = target => [
  '@ECHO off',
  'GOTO start',
  ':find_dp0',
  'SET dp0=%~dp0',
  'EXIT /b',
  ':start',
  'SETLOCAL',
  'CALL :find_dp0',
  `"%dp0%\\${target}"   %*`,
  '',
].join('\r\n');

async function writePackage(modules, name, bin, entryContent = 'binary') {
  const root = join(modules, name);
  const binPath = typeof bin === 'string' ? bin : Object.values(bin)[0];
  const entry = join(root, binPath);
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify({ name, bin }));
  await writeFile(entry, entryContent);
  return realpath(entry);
}

test('windowsNpmEntry resolves OpenCode 2.x (@opencode/cli) and 1.x (opencode-ai) global shims', async () => {
  const v2Prefix = await realpath(await tempDir('agentswitch-win-oc2-'));
  const v2Entry = await writePackage(join(v2Prefix, 'node_modules'), '@opencode/cli', { opencode: 'bin/opencode.exe' });
  const v2Shim = join(v2Prefix, 'opencode.cmd');
  await writeFile(v2Shim, npmCmdShim('node_modules\\@opencode\\cli\\bin\\opencode.exe'));
  assert.equal(await windowsNpmEntry(v2Shim, 'opencode'), v2Entry);

  const v1Prefix = await realpath(await tempDir('agentswitch-win-oc1-'));
  const v1Entry = await writePackage(join(v1Prefix, 'node_modules'), 'opencode-ai', { opencode: 'bin/opencode.exe' });
  const v1Shim = join(v1Prefix, 'opencode.cmd');
  await writeFile(v1Shim, npmCmdShim('node_modules\\opencode-ai\\bin\\opencode.exe'));
  assert.equal(await windowsNpmEntry(v1Shim, 'opencode'), v1Entry);
});

test('windowsNpmEntry disambiguates when both @opencode/cli and opencode-ai exist in node_modules', async () => {
  const prefix = await realpath(await tempDir('agentswitch-win-oc-both-'));
  const modules = join(prefix, 'node_modules');
  const v2Entry = await writePackage(modules, '@opencode/cli', { opencode: 'bin/opencode.exe' });
  const v1Entry = await writePackage(modules, 'opencode-ai', { opencode: 'bin/opencode.exe' });
  const shim = join(prefix, 'opencode.cmd');

  await writeFile(shim, npmCmdShim('node_modules\\@opencode\\cli\\bin\\opencode.exe'));
  assert.equal(await windowsNpmEntry(shim, 'opencode'), v2Entry);

  await writeFile(shim, npmCmdShim('node_modules\\opencode-ai\\bin\\opencode.exe'));
  assert.equal(await windowsNpmEntry(shim, 'opencode'), v1Entry);
});

test('windowsNpmEntry resolves .bin shims, extensionless node entries, and rejects mismatched or escaping targets', async () => {
  const project = await realpath(await tempDir('agentswitch-win-oc-bin-'));
  const modules = join(project, 'node_modules');
  const binDir = join(modules, '.bin');
  await mkdir(binDir, { recursive: true });
  const entry = await writePackage(modules, '@opencode/cli', { opencode: 'bin/opencode.exe' });
  const binShim = join(binDir, 'opencode.cmd');
  await writeFile(binShim, npmCmdShim('..\\@opencode\\cli\\bin\\opencode.exe'));
  assert.equal(await windowsNpmEntry(binShim, 'opencode'), entry);

  // If the shim explicitly points to a missing known package, do not substitute a different package.
  await writeFile(binShim, npmCmdShim('..\\opencode-ai\\bin\\opencode.exe'));
  assert.equal(await windowsNpmEntry(binShim, 'opencode'), undefined);

  // Minimal shim without a package path falls back to checking known packages in order.
  await writeFile(binShim, '@exit /b 90\r\n');
  assert.equal(await windowsNpmEntry(binShim, 'opencode'), entry);

  // Extensionless Node entry point (e.g. older opencode-ai 1.x).
  const legacyPrefix = await realpath(await tempDir('agentswitch-win-oc-legacy-'));
  const legacyEntry = await writePackage(join(legacyPrefix, 'node_modules'), 'opencode-ai', { opencode: 'bin/opencode' }, '#!/usr/bin/env node\nconsole.log("ok");\n');
  const legacyShim = join(legacyPrefix, 'opencode.cmd');
  await writeFile(legacyShim, '@exit /b 90\r\n');
  assert.equal(await windowsNpmEntry(legacyShim, 'opencode'), legacyEntry);

  // Rejects escaping relative bin paths.
  const escapePrefix = await realpath(await tempDir('agentswitch-win-escape-'));
  const escapeRoot = join(escapePrefix, 'node_modules', '@opencode', 'cli');
  await mkdir(escapeRoot, { recursive: true });
  await writeFile(join(escapePrefix, 'outside.exe'), 'nope');
  await writeFile(join(escapeRoot, 'package.json'), JSON.stringify({ name: '@opencode/cli', bin: { opencode: '../../../outside.exe' } }));
  const escapeShim = join(escapePrefix, 'opencode.cmd');
  await writeFile(escapeShim, npmCmdShim('node_modules\\@opencode\\cli\\bin\\opencode.exe'));
  assert.equal(await windowsNpmEntry(escapeShim, 'opencode'), undefined);
});
