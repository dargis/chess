import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, getLevel, levelOptions, goCommand, humanize } from '../src/engine/levels.js';

test('six niveaux de force croissante', () => {
  assert.equal(LEVELS.length, 6);
  for (let i = 1; i < LEVELS.length; i++) assert.ok(LEVELS[i].elo > LEVELS[i - 1].elo);
  assert.equal(getLevel('inconnu').id, 'medium');
});

test('réglages UCI : Elo limité au-dessus de 1320 seulement (minimum de Stockfish)', () => {
  for (const l of LEVELS) {
    const opts = levelOptions(l.id).join('\n');
    if (l.limitElo) {
      assert.ok(l.limitElo >= 1320);
      assert.match(opts, /UCI_LimitStrength value true/);
      assert.match(opts, new RegExp(`UCI_Elo value ${l.limitElo}`));
    } else assert.match(opts, /UCI_LimitStrength value false/);
    assert.match(goCommand(l.id), /^go (depth|movetime) \d+$/);
  }
  assert.match(levelOptions('master').join(), /Skill Level value 20/);
});

test('humanize : coup du moteur conservé au-delà de la probabilité, jamais quand un mat en un existe', () => {
  const legal = [{ lan: 'e2e4', san: 'e4' }, { lan: 'd1h5', san: 'Qh5', captured: 'p' }];
  assert.equal(humanize('beginner', legal, 'g1f3', 0.99, 0.1), 'g1f3');
  assert.equal(humanize('master', legal, 'g1f3', 0, 0), 'g1f3');
  assert.equal(humanize('beginner', legal, 'g1f3', 0, 0.1), 'd1h5'); // préfère une prise
  assert.ok(['e2e4', 'd1h5'].includes(humanize('beginner', legal, 'g1f3', 0, 0.7)));
  assert.equal(humanize('beginner', [...legal, { lan: 'f3f7', san: 'Qxf7#' }], 'f3f7', 0, 0), 'f3f7');
});
