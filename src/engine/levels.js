// Niveaux de l'ordinateur et traduction en réglages UCI pour Stockfish.
// Fonctions pures : testées sans navigateur.
//
// Stockfish n'accepte pas d'Elo inférieur à 1320 (UCI_Elo). En dessous, on combine
// « Skill Level », une profondeur limitée et une part de coups choisis au hasard
// parmi les coups légaux, ce qui donne un adversaire vraiment abordable.

export const LEVELS = [
  { id: 'beginner', elo: 600, skill: 0, depth: 1, random: 0.35 },
  { id: 'easy', elo: 1000, skill: 2, depth: 3, random: 0.12 },
  { id: 'medium', elo: 1400, limitElo: 1400, movetime: 400 },
  { id: 'hard', elo: 1800, limitElo: 1800, movetime: 600 },
  { id: 'expert', elo: 2200, limitElo: 2200, movetime: 900 },
  { id: 'master', elo: 3000, movetime: 1500 },
];
export const LEVEL_IDS = LEVELS.map((l) => l.id);
export const getLevel = (id) => LEVELS.find((l) => l.id === id) || LEVELS[2];

/** Commandes « setoption » propres à un niveau (toujours toutes envoyées : pas d'état résiduel). */
export function levelOptions(id) {
  const l = getLevel(id);
  const cmds = [];
  if (l.limitElo) {
    cmds.push('setoption name Skill Level value 20');
    cmds.push('setoption name UCI_LimitStrength value true');
    cmds.push(`setoption name UCI_Elo value ${l.limitElo}`);
  } else {
    cmds.push('setoption name UCI_LimitStrength value false');
    cmds.push(`setoption name Skill Level value ${l.skill ?? 20}`);
  }
  return cmds;
}

/** Commande « go » d'un niveau. */
export function goCommand(id) {
  const l = getLevel(id);
  if (l.depth) return `go depth ${l.depth}`;
  return `go movetime ${l.movetime}`;
}

/**
 * Coup « humain » des petits niveaux : avec la probabilité du niveau, on remplace le coup du
 * moteur par un coup légal tiré au hasard, en préférant les prises (un débutant voit les prises).
 * Ne remplace jamais un mat en un.
 * @param {Array<{lan:string, captured?:string, san:string}>} legal coups légaux (verbose chess.js)
 * @param {string} engineMove coup du moteur en notation UCI (e2e4, e7e8q)
 * @param {number} rnd tirage dans [0, 1[
 * @param {number} rnd2 second tirage dans [0, 1[
 */
export function humanize(id, legal, engineMove, rnd = Math.random(), rnd2 = Math.random()) {
  const l = getLevel(id);
  if (!l.random || !legal.length || rnd >= l.random) return engineMove;
  if (legal.some((m) => m.san.endsWith('#'))) return engineMove;
  const captures = legal.filter((m) => m.captured);
  const pool = captures.length && rnd2 < 0.5 ? captures : legal;
  return pool[Math.floor(rnd2 * 997) % pool.length].lan;
}

/** Délai minimal de « réflexion » affiché, pour que l'ordinateur ne réponde pas instantanément. */
export const MIN_THINK_MS = 450;
