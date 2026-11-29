// Persistance locale (localStorage) avec repli en mémoire si indisponible.
const PREFIX = 'chess:';
const memory = new Map();
let ls = null;
try {
  ls = globalThis.localStorage;
  ls.setItem(PREFIX + 'probe', '1');
  ls.removeItem(PREFIX + 'probe');
} catch { ls = null; }

export function load(key, fallback = null) {
  try {
    const raw = ls ? ls.getItem(PREFIX + key) : memory.get(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
}
export function save(key, value) {
  const raw = JSON.stringify(value);
  try { if (ls) ls.setItem(PREFIX + key, raw); else memory.set(key, raw); } catch { memory.set(key, raw); }
}
export function remove(key) {
  try { if (ls) ls.removeItem(PREFIX + key); } catch { /* ignore */ }
  memory.delete(key);
}

// ---------- Réglages ----------
export const DEFAULT_SETTINGS = {
  theme: 'auto',        // auto | light | dark | contrast
  boardTheme: 'wood',   // wood | green | blue | gray
  pieces: 'standard',   // standard | staunty
  showLegal: true,      // points sur les cases accessibles
  showLastMove: true,
  showCoords: true,
  autoQueen: false,     // promotion automatique en dame
  sound: true,
  haptics: true,
  reduceMotion: false,
  lastLevel: 'medium',
  lastColor: 'w',       // w | b | random
  learn: true,          // mode Apprendre (ouvertures, conseils, retour sur les coups)
};
export function loadSettings() { return { ...DEFAULT_SETTINGS, ...load('settings', {}) }; }
export const saveSettings = (s) => save('settings', s);

// ---------- Statistiques ----------
const emptyLevelStats = () => ({ played: 0, won: 0, drawn: 0, lost: 0, streak: 0, bestStreak: 0 });
export function loadStats() {
  const s = load('stats', {});
  return { levels: s.levels || {} };
}
export function levelStats(stats, level) {
  return (stats.levels[level] ||= emptyLevelStats());
}
/** Enregistre une fin de partie : result = 'win' | 'draw' | 'loss'. */
export function recordEnd(level, result) {
  const stats = loadStats();
  const s = levelStats(stats, level);
  s.played++;
  if (result === 'win') { s.won++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak); }
  else if (result === 'draw') { s.drawn++; }
  else { s.lost++; s.streak = 0; }
  save('stats', stats);
  return stats;
}
