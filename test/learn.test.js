import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chess } from '../vendor/chess.js/chess.js';
import { loadOpenings, identify, lookup, bookMoves, guideFor, splitName } from '../src/learn/openings.js';
import { explainMove } from '../src/learn/explain.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}.json`, import.meta.url), 'utf8'));
await loadOpenings({ book: read('openings'), guide: read('openings-guide') });
const fensOf = (sans) => { const c = new Chess(); return sans.map((s) => c.move(s).after); };
const START = new Chess().fen();
const keys = (rs) => rs.map((r) => r.k);

test('reconnaissance : partie italienne, sicilienne Najdorf, ouverture la plus précise', () => {
  assert.equal(identify(fensOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])).name, 'Italian Game');
  const n = identify(fensOf(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']));
  assert.equal(n.eco, 'B90');
  assert.match(n.name, /Najdorf/);
  assert.equal(n.inBook, true);
});

test('transposition : même position par un autre ordre de coups', () => {
  const a = identify(fensOf(['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4']));
  const b = identify(fensOf(['c4', 'e6', 'Nc3', 'Nf6', 'd4', 'Bb4']));
  assert.equal(a.name, b.name);
  assert.match(a.name, /Nimzo-Indian/);
});

test('hors théorie : on garde la dernière ouverture connue', () => {
  const o = identify(fensOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Qe7', 'a3', 'h6']));
  assert.equal(o.inBook, false);
  assert.ok(o.ply >= 5);
  assert.equal(identify([]), null);
});

test('coups de théorie classés par popularité', () => {
  assert.deepEqual(bookMoves(START).map((m) => m.san), ['e4', 'd4', 'c4']);
  const it = bookMoves(fensOf(['e4', 'e5', 'Nf3', 'Nc6']).at(-1)).map((m) => m.san);
  assert.ok(it.includes('Bb5') && it.includes('Bc4'));
  for (const m of bookMoves(START, 5)) assert.ok(lookup(new Chess(START).move(m.san).after));
});

test('fiches : la variante précise l’emporte sur la famille, FR et EN', () => {
  assert.equal(guideFor("Queen's Pawn Game: London System", 'fr').name, 'Système de Londres');
  assert.equal(guideFor('Sicilian Defense: Najdorf Variation, English Attack', 'en').name, 'Najdorf Sicilian');
  assert.equal(guideFor("King's Gambit Accepted: Allgaier Gambit", 'fr').name, 'Gambit du roi');
  assert.equal(guideFor("Queen's Indian Defense", 'fr').name, 'Défense ouest-indienne');
  assert.equal(guideFor('Amar Opening', 'fr'), null);
  assert.deepEqual(splitName('Ruy Lopez: Berlin Defense, Rio Gambit'), { family: 'Ruy Lopez', variation: 'Berlin Defense, Rio Gambit' });
});

test('fiches complètes et bilingues', () => {
  const g = read('openings-guide');
  for (const [k, v] of Object.entries(g)) for (const lang of ['fr', 'en']) {
    const f = v[lang];
    assert.ok(f.name && f.idea && f.tip && f.white.length && f.black.length, `${k} ${lang}`);
  }
  // Chaque fiche correspond à au moins une ouverture de la base.
  const names = Object.values(read('openings')).map((e) => e[1]);
  for (const k of Object.keys(g)) assert.ok(names.some((n) => n.startsWith(k) || n.includes(k)), k);
});

test('explications : principes d’ouverture', () => {
  assert.deepEqual(keys(explainMove(START, 'e4')), ['centerPawn']);
  assert.deepEqual(keys(explainMove(START, 'Nf3')), ['develop', 'centerControl']);
  const it = fensOf(['e4', 'e5', 'Nf3', 'Nc6']).at(-1);
  assert.ok(keys(explainMove(it, 'Bc4')).includes('weakPoint'));
  assert.ok(keys(explainMove(it, 'Bb5')).includes('defenderPressure'));
  assert.ok(keys(explainMove(it, 'd4')).includes('centerBreak'));
  const castle = fensOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']).at(-1);
  assert.deepEqual(keys(explainMove(castle, 'O-O')), ['castle']);
  // Clouage : Fg5 cloue le cavalier f6 devant la dame
  const pin = fensOf(['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6']).at(-1);
  assert.ok(keys(explainMove(pin, 'Bg5')).includes('pin'));
  // Mises en garde
  assert.ok(keys(explainMove(fensOf(['e4', 'e5']).at(-1), 'Qh5')).includes('earlyQueen'));
  assert.ok(keys(explainMove(START, 'Na3')).includes('knightRim'));
  assert.ok(keys(explainMove(fensOf(['e4', 'e5']).at(-1), 'Ke2')).includes('kingMove'));
  assert.deepEqual(keys(explainMove(START, 'a4')), ['edgePawn']);
  // Gambit dame : c4 offre un pion
  assert.ok(keys(explainMove(fensOf(['d4', 'd5']).at(-1), 'c4')).includes('flankStrike'));
});
