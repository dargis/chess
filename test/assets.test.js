// Le service worker doit mettre en cache tout ce que l'appli charge, pour fonctionner hors ligne.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path/posix';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const list = sw.slice(sw.indexOf('const ASSETS'), sw.indexOf('];'));
const ASSETS = new Set([...list.matchAll(/'([^']+)'/g)].map((m) => m[1]));

function walk(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  const src = readFileSync(join(root, file), 'utf8');
  for (const m of src.matchAll(/(?:import|export)[^'"]*?from\s*["']([^"']+)["']/g)) {
    if (m[1].startsWith('.')) walk(normalize(join(dirname(file), m[1])), seen);
  }
  return seen;
}

test('tous les modules importés existent et sont mis en cache', () => {
  for (const f of walk('src/main.js')) {
    assert.ok(existsSync(join(root, f)), f);
    assert.ok(ASSETS.has(f), `absent de sw.js : ${f}`);
  }
});

test('feuilles de style, moteur, pièces et icônes en cache', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  for (const m of html.matchAll(/href="((?:src|vendor)\/[^"]+)"/g)) assert.ok(ASSETS.has(m[1]), m[1]);
  for (const f of ['vendor/stockfish/stockfish-19-lite-single.js', 'vendor/stockfish/stockfish-19-lite-single.wasm',
    'vendor/cm-chessboard/assets/pieces/standard.svg', 'vendor/cm-chessboard/assets/pieces/staunty.svg',
    'vendor/cm-chessboard/assets/extensions/markers/markers.svg', 'vendor/cm-chessboard/assets/extensions/arrows/arrows.svg']) {
    assert.ok(ASSETS.has(f), f);
  }
  for (const f of ASSETS) if (f !== './') assert.ok(existsSync(join(root, f)), `fichier manquant : ${f}`);
});
