import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js/chess.js';
import { newThreat, explainOpponent } from '../src/learn/opponent.js';

const after = (fen, san) => { const c = new Chess(fen); c.move(san); return c.fen(); };

test('menace de mat : Dh5 après 1.e4 e5 2.Fc4 Cc6 vise f7', () => {
  const c = new Chess();
  for (const s of ['e4', 'e5', 'Bc4', 'Nc6']) c.move(s);
  const before = c.fen();
  const th = newThreat(before, after(before, 'Qh5'));
  assert.equal(th.k, 'threatMate');
  assert.equal(th.p.move.$san, 'Qxf7#');
});

test('menace de gain : le pion attaque une pièce', () => {
  // 1.e4 Cf6 2.e5 menace le cavalier.
  const c = new Chess();
  c.move('e4'); c.move('Nf6');
  const before = c.fen();
  const th = newThreat(before, after(before, 'e5'));
  assert.equal(th.k, 'threatWin');
  assert.equal(th.p.sq, 'f6');
  assert.equal(th.p.piece.$t, 'piece.n');
});

test('pas de menace neuve : un coup de développement calme', () => {
  const c = new Chess();
  c.move('e4');
  const before = c.fen();
  assert.equal(newThreat(before, after(before, 'e5')), null);
});

test("une menace déjà présente avant le coup n'est pas répétée", () => {
  // 1.e4 d5 2.a3 : …dxe4 gagne déjà un pion ; après 2…a6, ce n'est pas une menace neuve.
  const c = new Chess();
  for (const s of ['e4', 'd5', 'a3']) c.move(s);
  const before = c.fen();
  assert.equal(newThreat(before, after(before, 'a6')), null);
  // …Cf6 ajoute une seconde attaque sur e4, sans gain plus grand.
  assert.equal(newThreat(before, after(before, 'Nf6')), null);
});

test("explication du coup adverse : la menace d'abord, puis ses idées", () => {
  const c = new Chess();
  for (const s of ['e4', 'e5', 'Bc4', 'Nc6']) c.move(s);
  const rs = explainOpponent(c.fen(), 'Qh5');
  assert.equal(rs[0].k, 'threatMate');
  assert.ok(rs.some((r) => r.k === 'earlyQueen'));
});

test("échec : pas de menace calculée (l'échec est déjà expliqué)", () => {
  const c = new Chess();
  for (const s of ['e4', 'f6', 'd4', 'g5']) c.move(s);
  const before = c.fen();
  assert.equal(newThreat(before, after(before, 'Qh5')), null);
});
