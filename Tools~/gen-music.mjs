// Synthesizes the placeholder music of the Drowned Jungle into Assets/Audio/Music/Drowned.wav: a 48 s seamless loop
// (16-bit mono 22.05 kHz) — a slow D-dorian pad, a soft plucked arpeggio, water drips and a breath of wind, through a
// circular echo so the tail wraps into the start. Deterministic (fixed-seed noise).
//   node "Tools~/gen-music.mjs"
import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RATE = 22050;
const BPM = 80;
const BEAT = 60 / BPM;
const BARS = 16; // 4 chords × 4 bars of 3 s
const LEN = Math.round(BARS * 4 * BEAT * RATE);

let seed = 0x2545f491;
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
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    out[(start + i) % LEN] += shape(t, dur, freq) * amp;
  }
}

// chords (MIDI): Dm9, Bbmaj7, Gm9, Asus4 → A
const CHORDS = [
  [50, 57, 60, 64, 65],
  [46, 53, 57, 60, 62],
  [43, 50, 53, 57, 58],
  [45, 52, 55, 57, 62],
];
const chordDur = 4 * 4 * BEAT; // 4 bars

// pad: detuned soft saws (a few harmonics) with slow attack / release, overlapping the next chord
const pad = (t, dur, f) => {
  const env = Math.min(1, t / 2.2) * Math.min(1, (dur - t) / 2.5);
  let v = 0;
  for (const d of [-0.004, 0, 0.005]) {
    const ff = f * (1 + d);
    v += Math.sin(2 * Math.PI * ff * t) + 0.35 * Math.sin(4 * Math.PI * ff * t) + 0.12 * Math.sin(6 * Math.PI * ff * t);
  }
  return v * env * (0.85 + 0.15 * Math.sin(2 * Math.PI * 0.2 * t));
};
CHORDS.forEach((chord, ci) => {
  for (const n of chord) tone(ci * chordDur - 1, chordDur + 2, midi(n), 0.035, pad);
  // sub bass
  tone(ci * chordDur, chordDur, midi(chord[0] - 12), 0.09, (t, dur, f) => Math.sin(2 * Math.PI * f * t) * Math.min(1, t / 0.5) * Math.min(1, (dur - t) / 0.8));
});

// pluck arpeggio: eighth notes over the chord tones (an octave up), some rests
const pluck = (t, dur, f) => {
  const env = Math.exp(-t * 5) * Math.min(1, t / 0.004);
  return (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 9)) * env;
};
const steps = BARS * 8;
for (let s = 0; s < steps; s++) {
  const t = s * BEAT * 0.5;
  const chord = CHORDS[Math.floor(t / chordDur) % CHORDS.length];
  if (rnd() < 0.28) continue;
  const order = [1, 2, 3, 4, 3, 2, 4, 1];
  const note = chord[order[s % 8]] + 12;
  tone(t, 1.2, midi(note), 0.07 + rnd() * 0.03, pluck);
}

// water drips: short rising sine blips at random times
for (let i = 0; i < 46; i++) {
  const t = rnd() * (LEN / RATE);
  const f0 = 900 + rnd() * 900;
  tone(t, 0.12, f0, 0.05 + rnd() * 0.04, (tt) => Math.sin(2 * Math.PI * f0 * (1 + tt * 6) * tt) * Math.exp(-tt * 40));
}

// wind: low-passed noise with a slow swell
{
  let y = 0;
  for (let i = 0; i < LEN; i++) {
    y += 0.02 * (rnd() * 2 - 1 - y);
    out[i] += y * 0.5 * (0.6 + 0.4 * Math.sin((2 * Math.PI * i) / LEN * 3));
  }
}

// circular echo (two passes so the tail wraps into the loop start)
{
  const d = Math.round(BEAT * 0.75 * RATE);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < LEN; i++) out[i] += out[(i - d + LEN) % LEN] * 0.28 * (pass === 0 ? 1 : 0.5);
}

let peak = 0;
for (const v of out) peak = Math.max(peak, Math.abs(v));
const buf = Buffer.alloc(44 + LEN * 2);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + LEN * 2, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(LEN * 2, 40);
for (let i = 0; i < LEN; i++) buf.writeInt16LE(Math.round((out[i] / peak) * 0.8 * 32767), 44 + i * 2);
const file = join(ROOT, 'Assets/Audio/Music/Drowned.wav');
writeFileSync(file, buf);
if (!existsSync(file + '.meta')) writeFileSync(file + '.meta', JSON.stringify({ guid: randomBytes(16).toString('hex') }, null, 2) + '\n');
console.log(`wrote Drowned.wav ${(LEN / RATE).toFixed(1)} s, ${(buf.length / 1048576).toFixed(2)} MB`);
