import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathIgnored } from '../obsidian-import.mjs';
import { VaultWorkspace } from '../vault-workspace.mjs';
import { doorRoutes } from '../door.mjs';

test('pathIgnored honors Obsidian regex exclusion rules safely', () => {
  assert.equal(pathIgnored('private/notes.md', ['/^private\\//']), true);
  assert.equal(pathIgnored('docs/SECRET-key.png', ['/secret/i']), true);
  assert.equal(pathIgnored('public/readme.md', ['/^private\\//']), false);
  // Invalid regex does not throw
  assert.equal(pathIgnored('a.md', ['/[unclosed/']), false);
});

test('VaultWorkspace.assetFile blocks hidden folders, exclusions, and short names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-msa18-'));
  try {
    fs.mkdirSync(path.join(dir, '.obsidian'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.obsidian', 'app.json'), JSON.stringify({ userIgnoreFilters: ['/^secret\\//'] }));
    fs.mkdirSync(path.join(dir, 'secret'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'secret', 'a.png'), 'x');
    fs.writeFileSync(path.join(dir, '.obsidian', 'b.png'), 'x');
    fs.writeFileSync(path.join(dir, 'ok.png'), 'x');

    const ws = new VaultWorkspace(dir);
    assert.throws(() => ws.assetFile('.obsidian/b.png'), /Hidden/);
    assert.throws(() => ws.assetFile('secret/a.png'), /Excluded/);
    assert.ok(ws.assetFile('ok.png').endsWith('ok.png'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('POST /api/door/v1/ask requires owner/decision scope (not bare read)', () => {
  const askRoute = doorRoutes().find((r) => r.method === 'POST' && r.path.endsWith('/ask'));
  assert.ok(askRoute);
  assert.equal(askRoute.scope, 'owner');
});

test('door.mjs checks case-insensitive LOG_DIR on both raw and canonical paths and server.mjs checks realpath', () => {
  const doorSrc = fs.readFileSync(new URL('../door.mjs', import.meta.url), 'utf8');
  assert.match(doorSrc, /LOG_DIR_LOWER/);
  assert.match(doorSrc, /isOwnerRecordPath\(rawRelative\)\|\|isOwnerRecordPath\(relative\)/);
  const serverSrc = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.ok(serverSrc.includes("if(/^(\\\\\\\\|\\/\\/)/.test(real))"));
  assert.match(serverSrc, /workspace\.assetFile\(/);
});
