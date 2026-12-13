// Synthesizes the placeholder sound effects of the world features (phase 4) into Assets/Audio/Sfx/*.wav
// (16-bit mono 44.1 kHz). Deterministic: a fixed-seed noise generator, so re-running writes identical files.
//   node "Tools~/gen-sfx.mjs"
import { writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'Assets/Audio/Sfx');
const RATE = 44100;

let seed = 0x9e3779b9;
function noise() {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5; seed >>>= 0;
  return (seed / 0xffffffff) * 2 - 1;
}

/** A one-pole low-pass filter over a sample stream. */
function lowpass(cut) {
  let y = 0;
  const a = Math.min(1, (2 * Math.PI * cut) / RATE);
  return (x) => (y += a * (x - y));
}

function render(seconds, fn) {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / RATE, i / n);
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) for (let i = 0; i < n; i++) out[i] *= 0.85 / peak;
  return out;
}

function wav(name, data) {
  const buf = Buffer.alloc(44 + data.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + data.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(data.length * 2, 40);
  for (let i = 0; i < data.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, data[i])) * 32767), 44 + i * 2);
  const file = join(OUT, name);
  writeFileSync(file, buf);
  if (!existsSync(file + '.meta')) writeFileSync(file + '.meta', JSON.stringify({ guid: randomBytes(16).toString('hex') }, null, 2) + '\n');
  console.log('wrote', name, (data.length / RATE).toFixed(2) + ' s');
}

const env = (t, attack, decay) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

// water: a noise burst falling from bright to dull, with a few bubbles
{
  const lp = lowpass(4000);
  const lp2 = lowpass(900);
  wav('Splash.wav', render(0.7, (t) => {
    const n = noise();
    const bright = lp(n) * env(t, 0.005, 0.08);
    const body = lp2(n) * env(t, 0.02, 0.25) * 1.6;
    const bubble = Math.sin(2 * Math.PI * (500 + 900 * t) * t) * env((t * 7) % 1, 0.01, 0.04) * 0.25 * Math.max(0, 1 - t * 1.6);
    return bright + body + bubble;
  }));
}

// crate: a low wooden scrape and thump
{
  const lp = lowpass(500);
  wav('CratePush.wav', render(0.35, (t) => {
    const scrape = lp(noise()) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 38 * t)) * env(t, 0.02, 0.12) * 2.2;
    const thump = Math.sin(2 * Math.PI * 85 * t) * env(t, 0.002, 0.06);
    return scrape + thump;
  }));
}

// pressure plate: a stone click and a short low tone
{
  const lp = lowpass(2500);
  wav('PlateClick.wav', render(0.3, (t) => lp(noise()) * env(t, 0.001, 0.015) * 1.4 + Math.sin(2 * Math.PI * 140 * t) * env(t, 0.004, 0.07) * 0.8));
}

// gate: a rumble with a grinding stone layer, then a settling knock
{
  const lp = lowpass(180);
  const lp2 = lowpass(1200);
  wav('GateRumble.wav', render(1.1, (t) => {
    const rumble = lp(noise()) * env(t, 0.15, 0.45) * 3;
    const grind = lp2(noise()) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 23 * t)) * env(t, 0.1, 0.3) * 0.5;
    const knock = t > 0.78 ? Math.sin(2 * Math.PI * 70 * (t - 0.78)) * env(t - 0.78, 0.002, 0.08) : 0;
    return rumble + grind + knock;
  }));
}

// lever: a ratchet of clicks, then a clunk
{
  const lp = lowpass(3500);
  wav('Lever.wav', render(0.45, (t) => {
    const tick = t < 0.2 ? lp(noise()) * env((t * 30) % 1, 0.001, 0.08) * 0.7 : 0;
    const clunk = t > 0.22 ? Math.sin(2 * Math.PI * 110 * (t - 0.22)) * env(t - 0.22, 0.002, 0.06) + lp(noise()) * env(t - 0.22, 0.001, 0.02) : 0;
    return tick + clunk;
  }));
}

// waypoint attuned: a rising shimmer of fifths with a soft noise breath
{
  const lp = lowpass(6000);
  const notes = [523.25, 783.99, 1046.5, 1567.98];
  wav('Attune.wav', render(1.6, (t) => {
    let v = 0;
    for (let i = 0; i < notes.length; i++) {
      const start = i * 0.09;
      if (t < start) continue;
      const u = t - start;
      v += (Math.sin(2 * Math.PI * notes[i] * u) + 0.3 * Math.sin(2 * Math.PI * notes[i] * 2.01 * u)) * env(u, 0.01, 0.5) * 0.4;
    }
    return v + lp(noise()) * env(t, 0.3, 0.4) * 0.15;
  }));
}
