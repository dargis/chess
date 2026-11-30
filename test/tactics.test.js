import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectMotif, pvGain, findTactic, pvSan, MOTIFS } from '../src/learn/tactics.js';
import { annotate } from '../src/learn/review.js';

const short = (d) => d && [d.motif, d.targets.map((x) => x.type + x.sq).join(',')];

test('les quatre motifs', () => assert.deepEqual(MOTIFS, ['fork', 'pin', 'skewer', 'discovery']));

test('fourchette de cavalier sur le roi et la tour', () => {
  const d = detectMotif('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7');
  assert.deepEqual(short(d), ['fork', 'ke8,ra8']);
  assert.equal(d.check, true);
  assert.equal(d.san, 'Nc7+');
});

test('fourchette de pion sur deux pièces', () => {
  const d = detectMotif('4k3/8/8/2n1b3/8/3P4/8/4K3 w - - 0 1', 'd3d4');
  assert.deepEqual(short(d), ['fork', 'nc5,be5']);
});

test('pas de fourchette sur deux pièces défendues de même valeur', () => {
  // Le cavalier attaque deux cavaliers défendus : rien à gagner.
  assert.equal(detectMotif('4k3/3p1p2/2n1n3/8/8/8/8/1N2K3 w - - 0 1', 'b1d4'), null);
});

test('clouage absolu du cavalier contre le roi', () => {
  const d = detectMotif('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5');
  assert.deepEqual(short(d), ['pin', 'nc6,ke8']);
  assert.equal(d.absolute, true);
});

test('enfilade : roi devant la dame', () => {
  assert.deepEqual(short(detectMotif('1q6/8/1k6/8/8/8/8/2R1K3 w - - 0 1', 'c1b1')), ['skewer', 'kb6,qb8']);
});

test('attaque à la découverte : le cavalier démasque le fou', () => {
  const d = detectMotif('6k1/6q1/8/8/3N4/8/1B6/4K3 w - - 0 1', 'd4f5');
  assert.equal(d.motif, 'discovery');
  assert.deepEqual(d.slider, { sq: 'b2', type: 'b' });
  assert.deepEqual(d.targets, [{ sq: 'g7', type: 'q' }]);
});

test('coup ordinaire : aucun motif', () => {
  assert.equal(detectMotif('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4'), null);
});

test('gain de matériel le long de la variante', () => {
  const fen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  assert.equal(pvGain(fen, ['b5c7', 'e8d7', 'c7a8', 'd7c8']), 5);
  assert.equal(pvGain(fen, ['b5c7', 'e8d7']), 0);
});

test('tactique retenue seulement si elle gagne et reste proche du meilleur coup', () => {
  const fen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  const good = { move: 'b5c7', cp: 520, mate: null, pv: ['b5c7', 'e8d7', 'c7a8', 'd7c8'] };
  const tac = findTactic(fen, [good]);
  assert.equal(tac.motif, 'fork');
  assert.equal(tac.gain, 5);
  // Le motif existe mais le coup est bien pire que le meilleur : ignoré.
  assert.equal(findTactic(fen, [{ move: 'e1d2', cp: 900, mate: null, pv: ['e1d2'] }, good]), null);
  // Le motif ne rapporte rien : ignoré.
  assert.equal(findTactic(fen, [{ ...good, pv: ['b5c7', 'e8d7'] }]), null);
  assert.deepEqual(pvSan(fen, good.pv).map((m) => m.san), ['Nc7+', 'Kd7', 'Nxa8', 'Kc8']);
});

test('retour sur les coups : motif permis et motif raté', () => {
  // Les Noirs jouent ...Rd8 ? et permettent Cc7+ ... (fourchette du roi et de la tour)
  const fen = 'r3k3/8/8/1N6/8/8/8/4K3 b - - 0 1';
  const n = annotate(fen, 'e8f8', { move: 'e8d7', cp: -300, mate: null }, { move: 'b5d6', cp: 600, mate: null, pv: ['b5d6'] });
  assert.ok(['mistake', 'blunder', 'inaccuracy'].includes(n.cls));
  const fork = annotate('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'e1d2', { move: 'b5c7', cp: 520, mate: null }, { move: 'a8a2', cp: -20, mate: null });
  assert.ok(fork.why.some((w) => w.k === 'missedMotif' && w.p.motif.$t === 'motif.fork.name'));
});

test('exercices embarqués : 4 motifs, coups légaux, difficulté croissante', async () => {
  const { readFileSync } = await import('node:fs');
  const { Chess } = await import('../vendor/chess.js/chess.js');
  const data = JSON.parse(readFileSync(new URL('../data/puzzles.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(data), MOTIFS);
  for (const k of MOTIFS) {
    assert.ok(data[k].length >= 30, k);
    let prev = 0;
    for (const [id, fen, moves, rating] of data[k]) {
      assert.ok(id && rating >= prev, `${k} ${id}`);
      prev = rating;
      const c = new Chess(fen);
      for (const u of moves.split(' ')) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    }
  }
});
