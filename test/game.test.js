import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, resolveColor } from '../src/game/game.js';

const play = (g, moves) => moves.forEach((m) => assert.ok(g.move(m), m));

test('coups légaux et illégaux', () => {
  const g = new Game();
  assert.ok(g.move('e2e4'));
  assert.equal(g.move('e2e4'), null);
  assert.equal(g.move({ from: 'a7', to: 'a3' }), null);
  assert.equal(g.turn, 'b');
});

test('mat du berger : victoire du joueur blanc, PGN', () => {
  const g = new Game({ playerColor: 'w' });
  play(g, ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7']);
  assert.deepEqual(g.outcome(), { result: 'win', reason: 'checkmate' });
  assert.ok(g.isOver);
  assert.match(g.pgn(), /4\. Qxf7# 1-0$/);
});

test('même mat vu par les noirs : défaite', () => {
  const g = new Game({ playerColor: 'b', moves: ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'] });
  assert.deepEqual(g.outcome(), { result: 'loss', reason: 'checkmate' });
});

test('roque, prise en passant et promotion', () => {
  const g = new Game();
  play(g, ['e2e4', 'a7a6', 'g1f3', 'a6a5', 'f1c4', 'a5a4', 'e1g1']);
  assert.equal(g.history().at(-1).san, 'O-O');
  const ep = new Game();
  play(ep, ['e2e4', 'a7a6', 'e4e5', 'd7d5']);
  assert.equal(ep.move('e5d6').san, 'exd6');
  const p = new Game();
  play(p, ['a2a4', 'h7h5', 'a4a5', 'h5h4', 'a5a6', 'h4h3', 'a6b7', 'h3g2']);
  assert.ok(p.isPromotion('b7', 'a8'));
  assert.equal(p.move('b7a8n').san, 'bxa8=N');
});

test('pat et matériel insuffisant : nulle', () => {
  // Pat rapide connu (Sam Loyd, 10 coups).
  const g = new Game({ moves: ['e2e3', 'a7a5', 'd1h5', 'a8a6', 'h5a5', 'h7h5', 'h2h4', 'a6h6', 'a5c7', 'f7f6', 'c7d7', 'e8f7', 'd7b7', 'd8d3', 'b7b8', 'd3h7', 'b8c8', 'f7g6', 'c8e6'] });
  assert.deepEqual(g.outcome(), { result: 'draw', reason: 'stalemate' });
});

test('annuler retire le coup du joueur et la réponse de l’ordinateur', () => {
  const g = new Game({ playerColor: 'w', moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] });
  assert.equal(g.undo(), 2);
  assert.equal(g.ply, 2);
  assert.ok(g.isPlayerTurn);
  // Joueur noir : le premier coup de l'ordinateur n'est jamais annulé seul.
  const b = new Game({ playerColor: 'b', moves: ['e2e4'] });
  assert.equal(b.canUndo(), false);
  const b2 = new Game({ playerColor: 'b', moves: ['e2e4', 'e7e5', 'g1f3'] });
  assert.equal(b2.undo(), 2);
  assert.equal(b2.ply, 1);
  assert.ok(b2.isPlayerTurn);
});

test('abandon, matériel, position à un coup donné, sauvegarde', () => {
  const g = new Game({ playerColor: 'w', moves: ['e2e4', 'd7d5', 'e4d5'] });
  assert.deepEqual(g.material().captured, { w: ['p'], b: [] });
  assert.equal(g.material().diff, 1);
  assert.equal(g.fenAt(0).split(' ')[0], 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR');
  const copy = Game.fromJSON(JSON.parse(JSON.stringify(g)));
  assert.equal(copy.fen, g.fen);
  assert.equal(copy.playerColor, 'w');
  g.resign();
  assert.deepEqual(g.outcome(), { result: 'loss', reason: 'resign' });
  assert.equal(Game.fromJSON({ v: 99 }), null);
});

test('couleur au hasard', () => {
  assert.equal(resolveColor('w'), 'w');
  assert.equal(resolveColor('random', 0.2), 'w');
  assert.equal(resolveColor('random', 0.8), 'b');
});
