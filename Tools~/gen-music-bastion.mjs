// Synthesizes the placeholder music of the Veil Bastion into Assets/Audio/Music/Bastion.wav: a 48 s seamless loop
// (16-bit mono 22.05 kHz) — a low C-minor organ drone with a choir-like pad, a slow bell melody in C phrygian, distant
// war drums and a cold wind, through a long circular echo. Deterministic (fixed-seed noise).
//   node "Tools~/gen-music-bastion.mjs"
import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RATE = 22050;
const BPM = 60;
const BEAT = 60 / BPM;
const BARS = 12; // 4 chords × 3 bars of 4 s
const LEN = Math.round(BARS * 4 * BEAT * RATE);

let seed = 0x6d2b79f5;
function rnd() {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 0xffffffff;
}
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
const out = new Float32Array(LEN);

/** Adds a tone at time t0 (s) wrapped around the loop. */
function tone(t0, dur, freq, amp, shape) {
  const start = Math.round(t0 * RATE), n = Math.round(dur * RATE);
  for (let i = 0; i < n; i++) out[(((start + i) % LEN) + LEN) % LEN] += shape(i / RATE, dur, freq) * amp;
}

// chords (MIDI): Cm(add9), Ab, Fm, Db (phrygian colour) — 3 bars each
const CHORDS = [
  [48, 55, 60, 63, 62],
  [44, 51, 56, 60, 63],
  [41, 48, 53, 56, 60],
  [49, 56, 61, 65, 68],
];
const chordDur = 3 * 4 * BEAT;

// choir pad: vowel-ish (a few odd harmonics with a slow formant wobble), long swells
const choir = (t, dur, f) => {
  const env = Math.min(1, t / 3) * Math.min(1, (dur - t) / 3);
  const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5 * t);
  let v = 0;
  for (const d of [-0.003, 0.002, 0.006]) {
    const ff = f * (1 + d) * vib;
    v += Math.sin(2 * Math.PI * ff * t) + 0.5 * Math.sin(2 * Math.PI * 2 * ff * t) * (0.6 + 0.4 * Math.sin(t * 0.7)) + 0.25 * Math.sin(2 * Math.PI * 3 * ff * t);
  }
  return v * env;
};
// organ drone: the chord root two octaves down, square-ish
const organ = (t, dur, f) => {
  const env = Math.min(1, t / 1.5) * Math.min(1, (dur - t) / 1.5);
  return (Math.sin(2 * Math.PI * f * t) + 0.33 * Math.sin(6 * Math.PI * f * t) + 0.2 * Math.sin(10 * Math.PI * f * t)) * env;
};
CHORDS.forEach((chord, ci) => {
  for (const n of chord) tone(ci * chordDur - 1.5, chordDur + 3, midi(n), 0.03, choir);
  tone(ci * chordDur, chordDur, midi(chord[0] - 12), 0.08, organ);
});

// bells: a slow melody, inharmonic partials, long decay
const bell = (t, dur, f) => {
  const env = Math.exp(-t * 1.3) * Math.min(1, t / 0.003);
  return (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t * 2) + 0.3 * Math.sin(2 * Math.PI * f * 5.4 * t) * Math.exp(-t * 4)) * env;
};
const MELODY = [72, 0, 75, 73, 72, 0, 70, 68, 67, 0, 68, 70, 72, 0, 73, 0, 68, 0, 67, 65, 63, 0, 65, 67, 61, 0, 65, 68, 72, 0, 70, 0];
MELODY.forEach((n, i) => {
  if (n) tone(i * BEAT * 1.5, 4, midi(n), 0.06, bell);
});

// war drums: a low thud on beats 1 and 3 of each bar, a softer echo between, now and then a roll
const drum = (t) => Math.sin(2 * Math.PI * (55 + 50 * Math.exp(-t * 18)) * t) * Math.exp(-t * 6) + (rnd() * 2 - 1) * Math.exp(-t * 40) * 0.3;
for (let b = 0; b < BARS; b++) {
  const t = b * 4 * BEAT;
  tone(t, 0.9, 0, 0.32, drum);
  tone(t + 2 * BEAT, 0.9, 0, 0.22, drum);
  if (b % 3 === 2) for (let k = 0; k < 4; k++) tone(t + 3 * BEAT + k * 0.12, 0.5, 0, 0.1 + k * 0.03, drum);
}

// cold wind: band-limited noise with slow gusts
{
  let y = 0, y2 = 0;
  for (let i = 0; i < LEN; i++) {
    y += 0.05 * (rnd() * 2 - 1 - y);
    y2 += 0.3 * (y - y2);
    out[i] += (y - y2) * 1.4 * (0.5 + 0.5 * Math.sin((2 * Math.PI * i) / LEN * 4 + 1));
  }
}

// circular echo (two passes so the tail wraps into the loop start)
{
  const d = Math.round(BEAT * 1.5 * RATE);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < LEN; i++) out[i] += out[(i - d + LEN) % LEN] * 0.3 * (pass === 0 ? 1 : 0.5);
}

let peak = 0;
for (const v of out) peak = Math.max(peak, Math.abs(v));
const buf = Buffer.alloc(44 + LEN * 2);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + LEN * 2, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(LEN * 2, 40);
for (let i = 0; i < LEN; i++) buf.writeInt16LE(Math.round((out[i] / peak) * 0.8 * 32767), 44 + i * 2);
const file = join(ROOT, 'Assets/Audio/Music/Bastion.wav');
writeFileSync(file, buf);
if (!existsSync(file + '.meta')) writeFileSync(file + '.meta', JSON.stringify({ guid: randomBytes(16).toString('hex') }, null, 2) + '\n');
console.log(`wrote Bastion.wav ${(LEN / RATE).toFixed(1)} s, ${(buf.length / 1048576).toFixed(2)} MB`);
