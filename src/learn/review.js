// Retour sur les coups : classement (excellent, bon, imprécision, erreur, gaffe), explication,
// précision de la partie. Fonctions pures, testées sans navigateur.
//
// Méthode (celle de Lichess) : l'évaluation du moteur est convertie en chances de gain (0-100 %).
// La perte de chances causée par un coup décide de son classement.
import { Chess } from '../../vendor/chess.js/chess.js';
import { explainMove } from './explain.js';
import { detectMotif } from './tactics.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Chances de gain (0-100) du camp au trait, à partir d'un score en centipions ou d'un mat. */
export function winPct({ cp = null, mate = null }) {
  if (mate !== null && mate !== undefined) return mate > 0 ? 100 : 0;
  const c = Math.max(-1000, Math.min(1000, cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

/** Inverse le point de vue d'une évaluation (trait à l'adversaire). */
export const flip = (e) => ({ cp: e.cp === null || e.cp === undefined ? null : -e.cp, mate: e.mate === null || e.mate === undefined ? null : -e.mate });

export const CLASSES = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'book'];
export const SYMBOL = { inaccuracy: '?!', mistake: '?', blunder: '??' };

/**
 * Classe un coup.
 * @param {number} loss perte de chances de gain (points de %)
 * @param {object} o { isBest, isBook, missedMate }
 */
export function classify(loss, { isBest = false, isBook = false, missedMate = false } = {}) {
  if (isBook) return 'book';
  if (isBest) return 'best';
  if (loss >= 30 || (missedMate && loss >= 15)) return 'blunder';
  if (loss >= 20) return 'mistake';
  if (loss >= 10) return 'inaccuracy';
  if (loss < 2) return 'excellent';
  return 'good';
}

/** Précision d'un coup (formule Lichess) à partir de la perte de chances de gain. */
export const moveAccuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669));

/** Précision moyenne d'une liste d'annotations. */
export function gameAccuracy(notes) {
  const xs = notes.filter((n) => n && typeof n.loss === 'number');
  if (!xs.length) return null;
  return xs.reduce((a, n) => a + moveAccuracy(n.loss), 0) / xs.length;
}

/** Coup UCI → coup chess.js (ou null). */
function play(c, uci) {
  try { return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; }
}

/**
 * Annote le coup du joueur.
 * @param {string} fenBefore position avant le coup
 * @param {string} played coup joué (UCI)
 * @param {object} before analyse de la position avant : { move, cp, mate, pv } (trait au joueur)
 * @param {object} after analyse de la position après : { move, cp, mate, pv } (trait à l'adversaire)
 * @param {object} [o] { isBook }
 */
export function annotate(fenBefore, played, before, after, { isBook = false } = {}) {
  const wBefore = winPct(before);
  const wAfter = 100 - winPct(after); // du point de vue du joueur
  const loss = Math.max(0, wBefore - wAfter);
  const isBest = before.move === played;
  const missedMate = before.mate !== null && before.mate !== undefined && before.mate > 0 && !(after.mate !== null && after.mate !== undefined && after.mate <= 0); // mate 0 : l'adversaire est mat
  const cls = classify(loss, { isBest, isBook, missedMate });
  const note = { cls, loss, wBefore, wAfter, best: before.move, bestPv: before.pv || [], reply: after.move, replyPv: after.pv || [], why: [] };
  if (['inaccuracy', 'mistake', 'blunder'].includes(cls)) note.why = whyBad(fenBefore, played, before, after);
  return note;
}

/**
 * Pourquoi le coup est mauvais : ce que permet la meilleure réponse adverse,
 * puis ce qu'apportait le meilleur coup.
 */
export function whyBad(fenBefore, played, before, after) {
  const out = [];
  const c = new Chess(fenBefore);
  const pm = play(c, played);
  if (!pm) return out;
  const fenMid = c.fen();
  // Mat imminent permis
  if (after.mate !== null && after.mate !== undefined && after.mate > 0) {
    out.push({ k: 'allowsMate', p: { n: after.mate }, tone: 'warn' });
  }
  // La réponse adverse gagne du matériel ? forme un motif tactique ? crée une menace ?
  const reply = after.move && play(c, after.move);
  if (reply) {
    const replySan = { $san: reply.san };
    c.undo();
    const motif = reply.captured ? null : detectMotif(fenMid, after.move);
    if (reply.captured) {
      const hung = reply.to === pm.to ? 'hangs' : 'loses';
      out.push({ k: hung, p: { piece: { $t: `piece.${reply.captured}` }, move: replySan }, tone: 'warn' });
    } else if (motif) {
      out.push({ k: 'allowsMotif', p: { move: replySan, motif: { $t: `motif.${motif.motif}.name` } }, tone: 'warn' });
    } else if (!out.length) {
      const threats = explainMove(fenMid, after.move).filter((r) => ['threat', 'pin', 'check'].includes(r.k));
      out.push({ k: 'allowsReply', p: { move: replySan }, tone: 'warn' });
      for (const r of threats.slice(0, 1)) out.push({ ...r, tone: 'info' });
    }
  }
  // Ce que le meilleur coup faisait
  c.undo();
  const bm = before.move && play(c, before.move);
  if (bm) {
    out.push({ k: 'better', p: { move: { $san: bm.san } }, tone: 'good' });
    const motif = detectMotif(fenBefore, before.move);
    if (motif) out.push({ k: 'missedMotif', p: { motif: { $t: `motif.${motif.motif}.name` } }, tone: 'good' });
    const rs = explainMove(fenBefore, before.move).filter((r) => r.tone !== 'warn');
    if (bm.captured) out.push({ k: 'bestWins', p: { piece: { $t: `piece.${bm.captured}` } }, tone: 'good' });
    else if (rs.length) out.push({ ...rs[0], tone: 'good' });
    // Le meilleur coup mène à un mat ?
    if (before.mate !== null && before.mate !== undefined && before.mate > 0) out.push({ k: 'missedMate', p: { n: before.mate }, tone: 'good' });
  }
  return out;
}

/** Bilan de partie pour le joueur. */
export function summary(notes) {
  const counts = { best: 0, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  for (const n of notes) if (n) counts[n.cls]++;
  const key = notes.map((n, i) => ({ n, i })).filter((x) => x.n && ['mistake', 'blunder'].includes(x.n.cls)).sort((a, b) => b.n.loss - a.n.loss).slice(0, 3);
  return { counts, accuracy: gameAccuracy(notes), key };
}

/** Valeur matérielle d'une pièce (pour les explications). */
export const pieceValue = (t) => VALUE[t] ?? 0;
