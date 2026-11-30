import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectLanguage, resolveLanguage, registerLocale, setLanguage, t, FALLBACK } from '../src/i18n.js';
import { LEVELS } from '../src/engine/levels.js';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const INDEX = JSON.parse(read('locales/index.json'));
const CODES = INDEX.map((l) => l.code);
const LOCALES = Object.fromEntries(CODES.map((c) => [c, JSON.parse(read(`locales/${c}.json`))]));
for (const meta of INDEX) registerLocale(meta.code, LOCALES[meta.code], meta);

const PLURAL = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
function flatten(o, pre = '', out = {}) {
  for (const [k, v] of Object.entries(o)) {
    const key = pre ? `${pre}.${k}` : k;
    if (v && typeof v === 'object' && !Object.keys(v).every((x) => PLURAL.has(x))) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}
const placeholders = (v) => new Set((typeof v === 'string' ? [v] : Object.values(v)).flatMap((s) => [...s.matchAll(/\{([a-zA-Z]\w*)\}/g)].map((m) => m[1])));
const FLAT = Object.fromEntries(CODES.map((c) => [c, flatten(LOCALES[c])]));

test('langues : français et anglais, anglais en repli', () => {
  assert.ok(CODES.includes('fr') && CODES.includes(FALLBACK));
});

test('mêmes clés et mêmes paramètres dans toutes les langues, aucune valeur vide', () => {
  const ref = FLAT[FALLBACK];
  for (const code of CODES) {
    const d = FLAT[code];
    assert.deepEqual(Object.keys(ref).filter((k) => !(k in d)), [], `${code} : clés manquantes`);
    assert.deepEqual(Object.keys(d).filter((k) => !(k in ref)), [], `${code} : clés en trop`);
    for (const [k, v] of Object.entries(d)) {
      assert.ok(typeof v === 'string' ? v.trim() : Object.values(v).every((x) => x.trim()), `${code}.${k} vide`);
      assert.deepEqual([...placeholders(v)].sort(), [...placeholders(ref[k])].sort(), `${code}.${k} : paramètres`);
    }
  }
});

test('chaque clé utilisée par l’interface existe', () => {
  const html = read('index.html');
  const js = read('src/main.js');
  const keys = new Set([
    ...[...html.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)].map((m) => m[1]),
    ...[...js.matchAll(/\bt\('([a-zA-Z.]+)'/g)].map((m) => m[1]),
  ]);
  for (const l of LEVELS) keys.add(`level.${l.id}.name`).add(`level.${l.id}.desc`);
  for (const r of ['win', 'draw', 'loss']) keys.add(`result.${r}`);
  for (const k of ['castle', 'capture', 'recapture', 'check', 'develop', 'fianchetto', 'fianchettoPrep', 'centerPawn', 'centerControl', 'centerBreak', 'flankStrike', 'prepare', 'weakPoint', 'pin', 'threat', 'defenderPressure', 'gambit', 'earlyQueen', 'kingMove', 'kingPawns', 'sameTwice', 'knightRim', 'edgePawn', 'flexible', 'allowsMate', 'hangs', 'loses', 'allowsReply', 'better', 'bestWins', 'missedMate', 'allowsMotif', 'missedMotif']) keys.add(`why.${k}`);
  for (const k of ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'book']) keys.add(`review.class.${k}`);
  for (const k of ['p', 'n', 'b', 'r', 'q', 'k']) keys.add(`piece.${k}`);
  for (const k of ['fork', 'pin', 'skewer', 'discovery']) for (const f of ['name', 'idea', 'spot', 'find', 'step1', 'step2']) keys.add(`motif.${k}.${f}`);
  keys.add('motif.pin.step2Abs');
  for (const k of ['fork', 'pin', 'skewer', 'discovery']) keys.add(`lesson.${k}`);
  for (const k of ['online', 'allDone']) keys.add(`puzzle.${k}`);
  for (const k of ['book', 'leftBook', 'free']) keys.add(`learn.status.${k}`);
  for (const r of ['checkmate', 'stalemate', 'material', 'repetition', 'fifty', 'resign']) keys.add(`reason.${r}`).add(`reason.${r}Long`);
  for (const code of CODES) {
    const flat = FLAT[code];
    const missing = [...keys].filter((k) => !(k in flat) && !Object.keys(flat).some((f) => f.startsWith(k + '.')));
    assert.deepEqual(missing, [], code);
  }
});

test('détection de la langue et pluriels', async () => {
  assert.equal(detectLanguage(['fr-CA'], CODES), 'fr');
  assert.equal(resolveLanguage({ preferred: ['de-DE'], supported: CODES }), 'en');
  assert.equal(resolveLanguage({ url: 'fr', preferred: ['en'], supported: CODES }), 'fr');
  await setLanguage('fr', { persist: false, silent: true });
  assert.equal(t('home.continueMeta', { count: 1 }), '1 coup joué');
  assert.equal(t('home.continueMeta', { count: 12 }), '12 coups joués');
  await setLanguage('en', { persist: false, silent: true });
  assert.equal(t('home.continueMeta', { count: 3 }), '3 moves played');
});
