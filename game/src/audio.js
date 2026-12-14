// EMBERLINE COMMAND — tiny WebAudio synth: no audio files, every sound is
// generated (sword clink, bow thwip, ember whoomph, heal chime, victory horn).
let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensure() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
  const ac = ensure(); if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

function noise(dur, gain = 0.08, delay = 0) {
  const ac = ensure(); if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.floor(ac.sampleRate * dur);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource(); src.buffer = buffer;
  const g = ac.createGain(); g.gain.value = gain;
  src.connect(g).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  select: () => tone(660, 0.07, 'triangle', 0.06),
  move: () => { tone(220, 0.09, 'triangle', 0.05, 180); tone(196, 0.09, 'triangle', 0.04, 165, 0.09); },
  strike: () => { noise(0.12, 0.10); tone(1400, 0.16, 'square', 0.045, 700); },
  crit: () => { noise(0.18, 0.14); tone(1900, 0.25, 'square', 0.07, 500); tone(880, 0.3, 'triangle', 0.08, null, 0.05); },
  miss: () => tone(900, 0.14, 'sine', 0.05, 420),
  blast: () => { noise(0.4, 0.16); tone(120, 0.42, 'sine', 0.16, 45); },
  heal: () => { tone(784, 0.22, 'sine', 0.07); tone(1046, 0.3, 'sine', 0.07, null, 0.12); },
  ko: () => tone(320, 0.4, 'triangle', 0.11, 70),
  hurt: () => tone(180, 0.18, 'sawtooth', 0.06, 110),
  turn: () => { tone(523, 0.14, 'triangle', 0.08); tone(784, 0.2, 'triangle', 0.08, null, 0.13); },
  victory: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.34, 'triangle', 0.11, null, i * 0.15)),
  defeat: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'triangle', 0.10, null, i * 0.19)),
  draft: () => { tone(880, 0.18, 'sine', 0.08); tone(1318, 0.3, 'sine', 0.08, null, 0.1); },
};
