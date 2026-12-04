#!/usr/bin/env node
// Node 22.15 prints the SQLite ExperimentalWarning while it links any module graph that imports node:sqlite,
// before that graph's code runs. Install the warning filter first, then load the CLI dynamically.
import './quiet-warnings.js';
await import('./cli-main.js');
