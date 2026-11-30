import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js/chess.js';
import { winPct, flip, classify, moveAccuracy, gameAccuracy, annotate, summary, SYMBOL } from '../src/learn/review.js';
import { parseInfo } from '../src/engine/stockfish.js';
import { Game } from '../src/game/game.js';

const fenAfter = (sans) => { const c = new Chess(); for (const s of sans) c.move(s); return c.fen(); };

test('chances de gain : symétriques, bornées, mats', () => {
  assert.equal(winPct({ cp: 0 }), 50);
  assert.ok(Math.abs(winPct({ cp: 300 }) + winPct({ cp: -300 }) - 100) < 1e-9);
  assert.ok(winPct({ cp: 100 }) > 58 && winPct({ cp: 100 }) < 60);
  assert.equal(winPct({ mate: 3 }), 100);
  assert.equal(winPct({ mate: -2 }), 0);
  assert.equal(winPct({ mate: 0 }), 0); // le camp au trait est mat
  assert.deepEqual(flip({ cp: 40, mate: null }), { cp: -40, mate: null });
});

test('classement selon la perte de chances de gain', () => {
  assert.equal(classify(0, { isBest: true }), 'best');
  assert.equal(classify(50, { isBook: true }), 'book');
  assert.equal(classify(1), 'excellent');
  assert.equal(classify(5), 'good');
  assert.equal(classify(12), 'inaccuracy');
  assert.equal(classify(22), 'mistake');
  assert.equal(classify(35), 'blunder');
  assert.equal(classify(16, { missedMate: true }), 'blunder');
  assert.deepEqual(SYMBOL, { inaccuracy: '?!', mistake: '?', blunder: '??' });
});

test('précision : 100 sans perte, décroissante, moyenne de partie', () => {
  assert.ok(moveAccuracy(0) > 99.9);
  assert.ok(moveAccuracy(10) < moveAccuracy(5));
  assert.equal(moveAccuracy(1000), 0);
  assert.equal(gameAccuracy([]), null);
  assert.ok(Math.abs(gameAccuracy([{ loss: 0 }, null, { loss: 0 }]) - moveAccuracy(0)) < 1e-9);
});

test('gaffe : la dame en prise est expliquée, avec le meilleur coup', () => {
  // 1.e4 e5 2.Nf3 et les Noirs jouent 2...Qh4?? (le cavalier prend la dame)
  const before = fenAfter(['e4', 'e5', 'Nf3']);
  const n = annotate(before, 'd8h4', { move: 'b8c6', cp: -20, mate: null, pv: ['b8c6'] }, { move: 'f3h4', cp: 850, mate: null, pv: ['f3h4'] });
  assert.equal(n.cls, 'blunder');
  assert.ok(n.loss > 30);
  assert.equal(n.best, 'b8c6');
  const ks = n.why.map((w) => w.k);
  assert.equal(ks[0], 'hangs');
  assert.deepEqual(n.why[0].p, { piece: { $t: 'piece.q' }, move: { $san: 'Nxh4' } });
  assert.ok(ks.includes('better'));
});

test('meilleur coup, théorie, mat raté, mat donné', () => {
  const start = new Chess().fen();
  const best = annotate(start, 'e2e4', { move: 'e2e4', cp: 30, mate: null }, { move: 'e7e5', cp: -30, mate: null });
  assert.equal(best.cls, 'best');
  assert.equal(annotate(start, 'a2a3', { move: 'e2e4', cp: 30 }, { move: 'e7e5', cp: 0 }, { isBook: true }).cls, 'book');
  // Mat du berger : 4.Qxf7# est le coup du moteur ; le jouer donne mat (mate 0 pour l'adversaire).
  const pre = fenAfter(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6']);
  const mate = annotate(pre, 'h5f7', { move: 'h5f7', cp: null, mate: 1 }, { move: null, cp: null, mate: 0 });
  assert.equal(mate.cls, 'best');
  assert.equal(mate.loss, 0);
  // Rater le mat en 1 pour un coup simplement bon : gaffe, avec « il y avait un mat ».
  const miss = annotate(pre, 'h5h4', { move: 'h5f7', cp: null, mate: 1 }, { move: 'd7d5', cp: -150, mate: null });
  assert.equal(miss.cls, 'blunder');
  assert.ok(miss.why.some((w) => w.k === 'missedMate'));
});

test('bilan : comptes, précision, moments clés triés', () => {
  const notes = [{ cls: 'book', loss: 0 }, null, { cls: 'blunder', loss: 40, why: [] }, null, { cls: 'mistake', loss: 25, why: [] }, null, { cls: 'excellent', loss: 1 }];
  const s = summary(notes);
  assert.equal(s.counts.blunder, 1);
  assert.equal(s.counts.mistake, 1);
  assert.deepEqual(s.key.map((k) => k.i), [2, 4]);
  assert.ok(s.accuracy > 0 && s.accuracy < 100);
});

test('lecture des lignes « info » de Stockfish', () => {
  const l = parseInfo('info depth 14 seldepth 20 multipv 1 score cp 34 nodes 1000 nps 1 pv e2e4 e7e5 g1f3');
  assert.deepEqual([l.depth, l.multipv, l.cp, l.mate, l.move, l.pv.length], [14, 1, 34, null, 'e2e4', 3]);
  assert.equal(parseInfo('info depth 9 multipv 2 score mate -3 pv h7h6').mate, -3);
  assert.equal(parseInfo('info depth 9 score cp 10 lowerbound pv e2e4'), null);
});

test('partie : verdicts sauvegardés, retirés à l’annulation', () => {
  const g = new Game({ playerColor: 'w' });
  g.move('e2e4'); g.notes[0] = { cls: 'best', loss: 0 };
  g.move('e7e5');
  g.move('d1h5'); g.notes[2] = { cls: 'inaccuracy', loss: 11 };
  g.hints = 2;
  const back = Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON())));
  assert.equal(back.notes[2].cls, 'inaccuracy');
  assert.equal(back.hints, 2);
  back.undo();
  assert.deepEqual(Object.keys(back.notes), ['0']);
});
