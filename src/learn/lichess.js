// Statistiques de l'explorateur d'ouvertures de Lichess (parties réelles), en complément facultatif.
//
// Depuis 2025, l'explorateur exige un compte Lichess : l'utilisateur se connecte une fois
// (OAuth avec PKCE, sans serveur ni secret : https://lichess.org/api#tag/OAuth). Le jeton est gardé
// dans le navigateur. Sans connexion ou sans réseau, l'appli utilise uniquement sa base locale.
import * as store from '../ui/store.js';

const LICHESS = 'https://lichess.org';
const EXPLORER = 'https://explorer.lichess.org/lichess';
const CLIENT_ID = 'dargis-chess-trainer';
const TIMEOUT_MS = 4000;
const PAUSE_429_MS = 60_000; // trop de requêtes : Lichess demande d'attendre une minute

const cache = new Map();
let pausedUntil = 0;

function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function randomString(n = 48) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return b64url(a);
}
const redirectUri = () => location.origin + location.pathname;

export const isConnected = () => !!store.load('lichessToken');
export const accountName = () => store.load('lichessUser') || '';

/** Redirige vers Lichess pour autoriser l'appli (aucune permission demandée : lecture publique). */
export async function connect() {
  const verifier = randomString(64);
  const state = randomString(16);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem('lichess:pkce', JSON.stringify({ verifier, state }));
  const q = new URLSearchParams({
    response_type: 'code', client_id: CLIENT_ID, redirect_uri: redirectUri(),
    code_challenge_method: 'S256', code_challenge: challenge, state,
  });
  location.assign(`${LICHESS}/oauth?${q}`);
}

/** Au retour de Lichess (?code=…&state=…) : échange le code contre un jeton. Renvoie true si connecté. */
export async function completeLogin() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code'), state = params.get('state'), error = params.get('error');
  if (!code && !error) return null;
  history.replaceState(null, '', location.pathname);
  if (error) return false;
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('lichess:pkce')); } catch { /* ignore */ }
  sessionStorage.removeItem('lichess:pkce');
  if (!saved || saved.state !== state) return false;
  try {
    const r = await fetch(`${LICHESS}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: saved.verifier, redirect_uri: redirectUri(), client_id: CLIENT_ID }),
    });
    if (!r.ok) return false;
    const { access_token: token } = await r.json();
    store.save('lichessToken', token);
    try {
      const me = await fetch(`${LICHESS}/api/account`, { headers: { Authorization: `Bearer ${token}` } });
      if (me.ok) store.save('lichessUser', (await me.json()).username);
    } catch { /* nom facultatif */ }
    return true;
  } catch { return false; }
}

export async function disconnect() {
  const token = store.load('lichessToken');
  store.remove('lichessToken');
  store.remove('lichessUser');
  cache.clear();
  if (token) fetch(`${LICHESS}/api/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
}

/**
 * Statistiques des parties Lichess (blitz, rapide, classique ; 1400 à 2200 Elo) pour une position.
 * @returns {Promise<null | {total:number, moves: Array<{san, uci, games, white, draws, black}>, opening}>}
 *   null : non connecté, hors ligne, délai dépassé ou erreur (l'appli se rabat sur la base locale).
 */
export async function explorer(fen) {
  const token = store.load('lichessToken');
  if (!token || (typeof navigator !== 'undefined' && navigator.onLine === false)) return null;
  if (cache.has(fen)) return cache.get(fen);
  if (Date.now() < pausedUntil) return null;
  const q = new URLSearchParams({ variant: 'standard', fen, speeds: 'blitz,rapid,classical', ratings: '1400,1600,1800,2000,2200', moves: '6', topGames: '0', recentGames: '0' });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${EXPLORER}?${q}`, { headers: { Authorization: `Bearer ${token}` }, signal: ctl.signal });
    if (store.load('lichessToken') !== token) return null; // déconnecté entre-temps
    if (r.status === 401) { store.remove('lichessToken'); store.remove('lichessUser'); return null; }
    if (r.status === 429) { pausedUntil = Date.now() + PAUSE_429_MS; return null; }
    if (!r.ok) return null;
    const d = await r.json();
    const res = {
      total: d.white + d.draws + d.black,
      opening: d.opening,
      moves: (d.moves || []).map((m) => ({ san: m.san, uci: m.uci, games: m.white + m.draws + m.black, white: m.white, draws: m.draws, black: m.black })),
    };
    cache.set(fen, res);
    return res;
  } catch { return null; } finally { clearTimeout(timer); }
}

/**
 * Problème Lichess par thème (fork, pin, skewer, discoveredAttack). Connexion facultative :
 * connecté, Lichess évite les problèmes déjà vus. Renvoie { id, fen, moves, rating } ou null.
 * La partie fournie s'arrête à la position du problème : son dernier coup est le coup adverse
 * qui ouvre l'exercice, puis viennent les coups de la solution.
 */
export async function puzzle(angle, { Chess }) {
  const token = store.load('lichessToken');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS + 2000);
  try {
    const r = await fetch(`${LICHESS}/api/puzzle/next?angle=${encodeURIComponent(angle)}`, {
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: ctl.signal,
    });
    if (!r.ok) return null;
    const d = await r.json();
    const c = new Chess();
    c.loadPgn(d.game.pgn);
    const last = c.undo();
    if (!last) return null;
    const fen = c.fen();
    const moves = [last.lan, ...d.puzzle.solution];
    // Vérifie que toute la solution est jouable.
    const v = new Chess(fen);
    for (const u of moves) v.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    return { id: d.puzzle.id, fen, moves, rating: d.puzzle.rating, online: true };
  } catch { return null; } finally { clearTimeout(timer); }
}
