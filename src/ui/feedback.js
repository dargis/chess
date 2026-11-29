// Retour sensoriel : sons synthétisés (Web Audio, aucun fichier) et vibrations.
let ctx = null;
let enabled = { sound: true, haptics: true };
export function configureFeedback(settings) { enabled = { sound: settings.sound, haptics: settings.haptics }; }

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(freq, { at = 0, dur = 0.12, type = 'sine', gain = 0.08 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}
// Bruit court filtré : imite le « toc » d'une pièce posée sur le bois.
function knock({ at = 0, freq = 900, gain = 0.25, dur = 0.07 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

export const feedback = {
  /** Unlocks audio on the first user gesture (iOS). */
  unlock() { if (enabled.sound) audio(); },
  tap() { vibrate(5); },
  move() { if (enabled.sound) knock(); vibrate(8); },
  capture() { if (enabled.sound) { knock({ freq: 700, gain: 0.35 }); knock({ at: 0.05, freq: 1100, gain: 0.2 }); } vibrate([10, 30, 10]); },
  check() { if (enabled.sound) { knock(); tone(880, { at: 0.03, dur: 0.18, type: 'triangle', gain: 0.05 }); } vibrate([15, 40, 15]); },
  illegal() { if (enabled.sound) tone(200, { dur: 0.15, type: 'sawtooth', gain: 0.03 }); vibrate(30); },
  win() {
    if (enabled.sound) [523.25, 659.25, 783.99, 1046.5].forEach((f, n) => tone(f, { at: n * 0.1, dur: 0.5, type: 'triangle', gain: 0.06 }));
    vibrate([20, 60, 20, 60, 60]);
  },
  draw() { if (enabled.sound) [659.25, 659.25].forEach((f, n) => tone(f, { at: n * 0.15, dur: 0.3, type: 'triangle', gain: 0.05 })); vibrate(20); },
  lose() {
    if (enabled.sound) [392, 329.63, 261.63].forEach((f, n) => tone(f, { at: n * 0.14, dur: 0.4, type: 'sine', gain: 0.06 }));
    vibrate([60, 80, 120]);
  },
};
function vibrate(p) {
  if (enabled.haptics && navigator.vibrate) { try { navigator.vibrate(p); } catch { /* ignore */ } }
}
