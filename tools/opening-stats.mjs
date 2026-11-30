// Statistiques Lichess embarquées : génère data/opening-stats.json pour les positions de la théorie.
// Usage : node tools/opening-stats.mjs        (--count : compte seulement les positions)
//
// Une autorisation Lichess est demandée dans le navigateur (OAuth avec PKCE, données publiques seulement).
// Le jeton reste en mémoire et est révoqué à la fin : rien de secret n'est écrit sur le disque.
// Requêtes une par une, comme Lichess le demande. Interrompu, l'outil reprend où il en était.
import { Chess } from '../vendor/chess.js/chess.js';
import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SRC = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const LICHESS = 'https://lichess.org';
const EXPLORER = 'https://explorer.lichess.org/lichess';
const CLIENT_ID = 'dargis-chess-stats-tool';
const PORT = 8765;
const REDIRECT = `http://localhost:${PORT}/`;
const PAUSE_MS = 2500;    // entre deux requêtes (à 700 ms, Lichess répond 429 toutes les 40 requêtes environ)
const MIN_GAMES = 100;    // en dessous, les pourcentages ne veulent rien dire
const MAX_MOVES = 3;
const PROGRESS = join(tmpdir(), 'chess-opening-stats.ndjson');
const OUT = new URL('../data/opening-stats.json', import.meta.url);
const UA = { 'User-Agent': 'chess-opening-stats' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');
const b64url = (b) => b.toString('base64url');

/** Toutes les positions rencontrées dans les lignes répertoriées, position de départ comprise. */
async function positions() {
  const map = new Map([[epd(new Chess().fen()), new Chess().fen()]]);
  for (const f of 'abcde') {
    const r = await fetch(`${SRC}${f}.tsv`);
    if (!r.ok) throw new Error(`${f}.tsv : ${r.status}`);
    for (const l of (await r.text()).trim().split('\n').slice(1)) {
      const c = new Chess();
      for (const s of l.split('\t')[2].replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/)) {
        const { after } = c.move(s);
        if (!map.has(epd(after))) map.set(epd(after), after);
      }
    }
  }
  return map;
}

async function login() {
  const verifier = b64url(randomBytes(48)), state = b64url(randomBytes(16));
  const q = new URLSearchParams({
    response_type: 'code', client_id: CLIENT_ID, redirect_uri: REDIRECT, state,
    code_challenge_method: 'S256', code_challenge: b64url(createHash('sha256').update(verifier).digest()),
  });
  const code = await new Promise((resolve, reject) => {
    const srv = createServer((req, res) => {
      const u = new URL(req.url, REDIRECT);
      if (u.pathname === '/connexion') { res.writeHead(302, { Location: `${LICHESS}/oauth?${q}` }).end(); return; }
      if (u.pathname !== '/' || u.searchParams.get('state') !== state) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Autorisation reçue, vous pouvez fermer cet onglet.');
      srv.close();
      srv.closeIdleConnections();
      if (u.searchParams.get('code')) resolve(u.searchParams.get('code'));
      else reject(new Error(`autorisation refusée : ${u.searchParams.get('error')}`));
    }).listen(PORT, 'localhost');
    console.log(`Ouvrir dans le navigateur : ${REDIRECT}connexion`);
  });
  const r = await fetch(`${LICHESS}/api/token`, {
    method: 'POST', headers: UA,
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT, client_id: CLIENT_ID }),
  });
  if (!r.ok) throw new Error(`api/token : ${r.status}`);
  return (await r.json()).access_token;
}

async function ask(fen, token) {
  // Mêmes filtres que src/learn/lichess.js (blitz, rapide, classique ; 1400 à 2200 Elo).
  const q = new URLSearchParams({ variant: 'standard', fen, speeds: 'blitz,rapid,classical', ratings: '1400,1600,1800,2000,2200', moves: '6', topGames: '0', recentGames: '0' });
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(`${EXPLORER}?${q}`, { headers: { ...UA, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
      if (r.ok) return await r.json();
      if (r.status === 401) throw Object.assign(new Error('jeton refusé (401)'), { fatal: true });
      if (r.status !== 429 && r.status < 500) throw Object.assign(new Error(`HTTP ${r.status}`), { fatal: true });
      console.log(`HTTP ${r.status}, pause de ${attempt} min`);
    } catch (e) {
      if (e.fatal) throw e;
      console.log(`${e.message}, pause de ${attempt} min`);
    }
    if (attempt >= 8) throw new Error('trop d’échecs, relancer plus tard');
    await sleep(attempt * 61_000);
  }
}

/** [parties, san, part ‰, victoires blanches ‰, nulles ‰, san, …] ou null s'il y a trop peu de parties. */
function pack(d) {
  const total = d.white + d.draws + d.black;
  if (total < MIN_GAMES) return null;
  const out = [total];
  for (const m of (d.moves || []).slice(0, MAX_MOVES)) {
    const n = m.white + m.draws + m.black;
    if (n) out.push(m.san, Math.round(n / total * 1000), Math.round(m.white / n * 1000), Math.round(m.draws / n * 1000));
  }
  return out.length > 1 ? out : null;
}

const pos = await positions();
console.log(`${pos.size} positions`);
if (process.argv.includes('--count')) process.exit(0);

const done = new Map();
if (existsSync(PROGRESS)) {
  for (const l of readFileSync(PROGRESS, 'utf8').split('\n')) { try { const [k, v] = JSON.parse(l); done.set(k, v); } catch { /* ligne coupée */ } }
}
const todo = [...pos].filter(([k]) => !done.has(k));
console.log(`${done.size} déjà collectées, ${todo.length} à faire`);
if (todo.length) {
  const token = await login();
  console.log('Autorisé, collecte en cours');
  try {
    let n = 0;
    for (const [k, fen] of todo) {
      const v = pack(await ask(fen, token));
      done.set(k, v);
      appendFileSync(PROGRESS, JSON.stringify([k, v]) + '\n');
      if (++n % 250 === 0) console.log(`${n}/${todo.length}`);
      await sleep(PAUSE_MS);
    }
  } finally {
    const r = await fetch(`${LICHESS}/api/token`, { method: 'DELETE', headers: { ...UA, Authorization: `Bearer ${token}` } }).catch(() => null);
    console.log(`Jeton révoqué : ${r?.status ?? 'échec'}`);
  }
}
const stats = {};
for (const k of pos.keys()) if (done.get(k)) stats[k] = done.get(k);
const json = JSON.stringify({ date: new Date().toISOString().slice(0, 10), positions: stats });
writeFileSync(OUT, json);
console.log(`${Object.keys(stats).length} positions gardées, ${(json.length / 1024).toFixed(0)} Ko`);
