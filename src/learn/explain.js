// Pourquoi jouer ce coup ? Explications fondées sur les principes d'ouverture :
// développement, contrôle du centre, sécurité du roi, structure de pions, menaces.
// Renvoie des messages { k, p, tone } traduits par l'interface (clés reason.* de locales).
//   tone : 'good' (principe respecté), 'info' (idée), 'warn' (mise en garde)
import { Chess } from '../../vendor/chess.js/chess.js';

const CENTER = ['d4', 'e4', 'd5', 'e5'];
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const FILES = 'abcdefgh';
const piece = (t) => ({ $t: `piece.${t}` });

/** Cases attaquées par la pièce posée en `sq` (pions : diagonales). */
function attacksFrom(c, sq) {
  const p = c.get(sq);
  if (!p) return [];
  const out = [];
  for (const f of FILES) for (let r = 1; r <= 8; r++) {
    const t = f + r;
    if (t !== sq && c.attackers(t, p.color).includes(sq)) out.push(t);
  }
  return out;
}

/** Clouage : la pièce en `sq` attaque une pièce adverse derrière laquelle se trouve le roi ou la dame. */
function findPin(c, sq) {
  const p = c.get(sq);
  if (!p || !'brq'.includes(p.type)) return null;
  const dirs = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
  const ds = p.type === 'q' ? [...dirs.b, ...dirs.r] : dirs[p.type];
  const f0 = FILES.indexOf(sq[0]), r0 = Number(sq[1]);
  for (const [df, dr] of ds) {
    let f = f0 + df, r = r0 + dr, first = null;
    while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
      const t = FILES[f] + r, q = c.get(t);
      if (q) {
        if (!first) { if (q.color === p.color) break; first = { sq: t, type: q.type }; }
        else {
          if (q.color !== p.color && (q.type === 'k' || (q.type === 'q' && p.type !== 'q')) && VALUE[first.type] < VALUE[q.type]) {
            return { pinned: first, behind: { sq: t, type: q.type } };
          }
          break;
        }
      }
      f += df; r += dr;
    }
  }
  return null;
}

/**
 * Raisons d'un coup.
 * @param {string} fen position avant le coup
 * @param {string|object} mv coup (SAN, UCI ou objet)
 * @param {object} [ctx] { lastMove } coup précédent (pour reconnaître une reprise)
 */
export function explainMove(fen, mv, ctx = {}) {
  const c = new Chess(fen);
  let m;
  try {
    m = c.move(typeof mv === 'string' && /^[a-h][1-8][a-h][1-8]/.test(mv) ? { from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] } : mv);
  } catch { return []; }
  const me = m.color, opp = me === 'w' ? 'b' : 'w';
  const back = me === 'w' ? '1' : '8';
  const moveNo = Number(fen.split(' ')[5]) || 1;
  const R = [];
  const add = (k, p = {}, tone = 'good') => R.push({ k, p, tone });

  // Roque
  if (m.flags.includes('k') || m.flags.includes('q')) {
    add('castle');
    return R;
  }
  // Prise / reprise / échec
  if (m.captured) {
    if (ctx.lastMove?.captured && ctx.lastMove.to === m.to) add('recapture', { piece: piece(m.captured) }, 'info');
    else add('capture', { piece: piece(m.captured) }, 'info');
  }
  if (m.san.includes('+')) add('check', {}, 'info');

  // Développement des pièces mineures
  if ('nb'.includes(m.piece) && m.from[1] === back) add('develop', { piece: piece(m.piece) });

  // Fianchetto
  const fianchettoSq = me === 'w' ? ['g2', 'b2'] : ['g7', 'b7'];
  if (m.piece === 'b' && fianchettoSq.includes(m.to)) add('fianchetto');
  if (m.piece === 'p' && (me === 'w' ? ['g3', 'b3'] : ['g6', 'b6']).includes(m.to)) add('fianchettoPrep', {}, 'info');

  // Centre
  if (m.piece === 'p' && CENTER.includes(m.to)) add('centerPawn', { sq: m.to });
  else {
    const ctl = attacksFrom(c, m.to).filter((s) => CENTER.includes(s));
    if (ctl.length && m.piece !== 'k') add('centerControl', { squares: ctl });
  }
  // Coups de pion qui frappent la chaîne adverse (rupture)
  if (m.piece === 'p' && !m.captured) {
    const hits = attacksFrom(c, m.to).filter((s) => { const q = c.get(s); return q && q.color === opp && q.type === 'p'; });
    if (hits.length) add('de'.includes(m.to[0]) ? 'centerBreak' : 'flankStrike', { sq: hits[0] });
    else if (['c3', 'c6'].includes(m.to)) add('prepare', { sq: me === 'w' ? 'd4' : 'd5' }, 'info');
  }

  // Viser le point faible f7 / f2 (protégé seulement par le roi au début)
  const weak = me === 'w' ? 'f7' : 'f2';
  if ('bqn'.includes(m.piece) && attacksFrom(c, m.to).includes(weak)) add('weakPoint', { sq: weak }, 'info');

  // Clouage
  const pin = findPin(c, m.to);
  if (pin) add('pin', { piece: piece(pin.pinned.type), behind: piece(pin.behind.type) }, 'info');

  // Menace sur une pièce adverse (non défendue ou de plus grande valeur)
  if (!pin && !m.san.includes('+')) {
    for (const s of attacksFrom(c, m.to)) {
      const q = c.get(s);
      if (!q || q.color !== opp || q.type === 'k') continue;
      const defended = c.attackers(s, opp).length > 0;
      if (VALUE[q.type] > VALUE[m.piece] || !defended) { add('threat', { piece: piece(q.type), sq: s }, 'info'); break; }
    }
  }

  // Pression sur un défenseur : la pièce attaquée est seule à protéger un pion ou une pièce que l'on vise
  if (!pin && !R.some((r) => r.k === 'threat')) {
    outer: for (const s of attacksFrom(c, m.to)) {
      const q = c.get(s);
      if (!q || q.color !== opp || q.type === 'k') continue;
      for (const t of attacksFrom(c, s)) {
        const q2 = c.get(t);
        if (q2 && q2.color === opp && c.attackers(t, me).length && c.attackers(t, opp).length === 1) {
          add('defenderPressure', { piece: piece(q.type), sq: t }, 'info');
          break outer;
        }
      }
    }
  }

  // Gambit : le pion avancé peut être pris et n'est pas défendu
  if (m.piece === 'p' && !m.captured && c.attackers(m.to, opp).length && !c.attackers(m.to, me).length) add('gambit', {}, 'info');

  // Mises en garde
  if (m.piece === 'q' && moveNo <= 5 && !m.captured) add('earlyQueen', {}, 'warn');
  if (m.piece === 'k') add('kingMove', {}, 'warn');
  if (m.piece === 'p' && m.from[0] === 'f' && !m.captured && !R.some((r) => r.k === 'flankStrike' || r.k === 'gambit')) add('kingPawns', {}, 'warn');
  if ('nb'.includes(m.piece) && m.from[1] !== back && moveNo <= 8 && !m.captured && !R.some((r) => ['pin', 'threat', 'check'].includes(r.k))) add('sameTwice', {}, 'warn');
  if (m.piece === 'n' && 'ah'.includes(m.to[0])) add('knightRim', {}, 'warn');
  if (m.piece === 'p' && 'ah'.includes(m.from[0]) && moveNo <= 8 && !m.captured && !R.some((r) => r.tone !== 'warn')) add('edgePawn', {}, 'warn');

  if (!R.length) add('flexible', {}, 'info');
  return R;
}
