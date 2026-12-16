// Le coup de l'adversaire : ce qu'il fait (raisons, comme pour tes coups) et ce qu'il menace.
// La menace est ce que l'adversaire jouerait s'il rejouait tout de suite (« coup nul ») :
// un mat en 1, ou une prise qui gagne du matériel, qui n'existait pas avant son coup.
// Fonctions pures, testées sans navigateur. Messages { k, p, tone } traduits par l'interface (why.*).
import { Chess } from '../../vendor/chess.js/chess.js';
import { explainMove } from './explain.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** Même position, trait à l'autre camp (sans prise en passant). null si illégal (roi en échec). */
function passTurn(fen) {
  const f = fen.split(' ');
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  try {
    const c = new Chess(f.join(' '));
    return c;
  } catch { return null; }
}

/**
 * Menaces du camp au trait dans `c` : mats en 1 et prises qui gagnent du matériel.
 * @returns {{ mate: object|null, wins: Map<string, {gain, move}> }} wins : par case visée, la meilleure prise
 */
function threats(c) {
  const out = { mate: null, wins: new Map() };
  const me = c.turn(), opp = me === 'w' ? 'b' : 'w';
  for (const m of c.moves({ verbose: true })) {
    if (m.san.endsWith('#')) { if (!out.mate) out.mate = m; continue; }
    if (!m.captured) continue;
    const defended = c.attackers(m.to, opp).length > 0;
    const gain = defended ? VALUE[m.captured] - VALUE[m.piece] : VALUE[m.captured];
    if (gain < 1) continue;
    const prev = out.wins.get(m.to);
    if (!prev || gain > prev.gain) out.wins.set(m.to, { gain, move: m });
  }
  return out;
}

/**
 * Ce que menace le coup qui vient d'être joué (nouvelle menace seulement), ou null.
 * @param {string} fenBefore position avant le coup de l'adversaire (trait à lui)
 * @param {string} fenAfter position après son coup (trait au joueur)
 */
export function newThreat(fenBefore, fenAfter) {
  const after = passTurn(fenAfter);
  if (!after || new Chess(fenAfter).inCheck()) return null; // l'échec est déjà expliqué
  const t1 = threats(after);
  let t0;
  try { t0 = threats(new Chess(fenBefore)); } catch { t0 = { mate: null, wins: new Map() }; }
  if (t1.mate && !t0.mate) return { k: 'threatMate', p: { move: { $san: t1.mate.san } }, tone: 'warn' };
  let best = null;
  for (const [sq, w] of t1.wins) {
    const old = t0.wins.get(sq);
    if (old && old.gain >= w.gain) continue;
    if (!best || w.gain > best.gain) best = w;
  }
  if (!best) return null;
  return { k: 'threatWin', p: { piece: { $t: `piece.${best.move.captured}` }, sq: best.move.to, move: { $san: best.move.san } }, tone: 'warn' };
}

/**
 * Explication du coup de l'adversaire : sa menace d'abord, puis ses raisons.
 * @param {string} fenBefore position avant son coup
 * @param {string} mv son coup (SAN, UCI ou objet)
 * @param {object} [ctx] { lastMove }
 */
export function explainOpponent(fenBefore, mv, ctx = {}) {
  const rs = explainMove(fenBefore, mv, ctx);
  const c = new Chess(fenBefore);
  let m;
  try { m = c.move(typeof mv === 'string' && /^[a-h][1-8][a-h][1-8]/.test(mv) ? { from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] } : mv); } catch { return rs; }
  const th = newThreat(fenBefore, c.fen());
  // La menace précise remplace l'« attaque » générique sur la même case.
  return th ? [th, ...rs.filter((r) => !(r.k === 'threat' && r.p.sq === th.p.sq))] : rs;
}
