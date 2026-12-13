// Audio of the game: sounds copied from the old Unity prototype (renamed), its music converted to MP3 (needs
// ffmpeg), and placeholder sounds synthesized here for what the prototype doesn't have (jump, land, dash,
// impacts, chimes). Writes Assets/Audio/** + .meta files.
//
//   node Tools~/import-audio.mjs [prototypeAssetsDir] [ffmpeg]
//     defaults: D:/sanbox/2D-Action-platformer/Assets, E:/App/ffmpeg/bin/ffmpeg.exe (else `ffmpeg` on PATH)
//
// Safe to re-run: GUIDs derive from the paths, the synthesized sounds are deterministic (seeded noise).
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const proto = process.argv[2] ?? 'D:/sanbox/2D-Action-platformer/Assets';
const ffmpeg = process.argv[3] ?? (fs.existsSync('E:/App/ffmpeg/bin/ffmpeg.exe') ? 'E:/App/ffmpeg/bin/ffmpeg.exe' : 'ffmpeg');

const guidOf = (rel) => crypto.createHash('md5').update(`lumera:${rel}`).digest('hex').slice(0, 32);
function meta(rel) {
  fs.writeFileSync(path.join(root, rel) + '.meta', JSON.stringify({ guid: guidOf(rel), importer: {} }, null, 2) + '\n');
}
function out(rel) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  return p;
}

// ------------------------------------------------------------------------------------ copied from the prototype
const COPIES = [
  ['Sounds/SFX/SwordSFX_0.mp3', 'Assets/Audio/Sfx/Slash1.mp3'],
  ['Sounds/SFX/SwordSFX_1.mp3', 'Assets/Audio/Sfx/Slash2.mp3'],
  ['Sounds/SFX/SwordSFX_2.mp3', 'Assets/Audio/Sfx/Slash3.mp3'],
  ['Sounds/SFX/SwordSwoosh.mp3', 'Assets/Audio/Sfx/AirSlash.mp3'],
  ['Sounds/SFX/PlayerDamaged.wav', 'Assets/Audio/Sfx/PlayerHurt.wav'],
  ['Sounds/SFX/ShieldGuard.mp3', 'Assets/Audio/Sfx/ShieldGuard.mp3'],
  ['Sounds/SFX/Item.mp3', 'Assets/Audio/Sfx/Item.mp3'],
  ['Sounds/SFX/Click.mp3', 'Assets/Audio/Sfx/UiClick.mp3'],
];
for (const [from, to] of COPIES) {
  fs.copyFileSync(path.join(proto, from), out(to));
  meta(to);
}

// music: the prototype's 28 MB WAV → 96 kbps MP3
{
  const to = 'Assets/Audio/Music/Oakwood.mp3';
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', path.join(proto, 'Resources/Musics/MenuBgMG.wav'), '-codec:a', 'libmp3lame', '-b:a', '96k', out(to)]);
  meta(to);
}

// ------------------------------------------------------------------------------------ synthesized placeholders
const RATE = 44100;
let seed = 1;
const noise = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 0xffffffff) * 2 - 1;

/** Renders `seconds` of mono audio from f(t, i) and writes a 16-bit WAV (peak-normalized to `peak`). */
function wav(rel, seconds, f, peak = 0.8) {
  seed = 1;
  const n = Math.round(seconds * RATE);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = f(i / RATE, i);
  let max = 1e-9;
  for (const v of s) max = Math.max(max, Math.abs(v));
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, (n - i) / (RATE * 0.004)); // no click at the end
    buf.writeInt16LE(Math.round((s[i] / max) * peak * fade * 32767), 44 + i * 2);
  }
  fs.writeFileSync(out(rel), buf);
  meta(rel);
}

/** One-pole low-pass state for filtered noise. */
function lowpass() {
  let y = 0;
  return (x, cutoff) => {
    const a = 1 - Math.exp((-2 * Math.PI * cutoff) / RATE);
    return (y += a * (x - y));
  };
}
const sweep = () => {
  let phase = 0;
  return (freq) => Math.sin((phase += (2 * Math.PI * freq) / RATE));
};
const env = (t, attack, decay) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

{
  const lp = lowpass(), osc = sweep();
  wav('Assets/Audio/Sfx/Jump.wav', 0.18, (t) => {
    const k = t / 0.18;
    return (lp(noise(), 1500 + 3500 * k) * 0.7 + osc(260 + 420 * k) * 0.25) * env(t, 0.01, 0.06);
  }, 0.55);
}
{
  const lp = lowpass(), osc = sweep();
  wav('Assets/Audio/Sfx/Land.wav', 0.16, (t) => (osc(110 - 260 * t) * 0.8 + lp(noise(), 600) * 0.9) * env(t, 0.002, 0.04), 0.6);
}
// footsteps on the forest floor: a soft thud + a short crunch of leaves, two takes so runs don't sound looped
for (const [name, thudHz, crunchHz, crunchDecay] of [['Step1', 95, 2600, 0.022], ['Step2', 80, 3400, 0.03]]) {
  const lp = lowpass(), lp2 = lowpass(), osc = sweep();
  wav(`Assets/Audio/Sfx/${name}.wav`, 0.12, (t) => {
    const thud = osc(thudHz - 200 * t) * env(t, 0.002, 0.025);
    const crunch = (lp(noise(), crunchHz) - lp2(noise(), 500)) * env(t, 0.004, crunchDecay);
    return thud * 0.7 + crunch;
  }, 0.5);
}
{
  // skeleton steps: a dry bony clack
  const lp = lowpass(), osc = sweep();
  wav('Assets/Audio/Sfx/StepBone.wav', 0.1, (t) => {
    const clack = osc(900 - 2500 * t) * env(t, 0.0005, 0.012);
    return clack * 0.8 + lp(noise(), 5000) * env(t, 0.0005, 0.008);
  }, 0.5);
}
{
  const lp = lowpass(), lp2 = lowpass();
  wav('Assets/Audio/Sfx/Dash.wav', 0.26, (t) => {
    const k = t / 0.26;
    const cutoff = 800 + 5200 * Math.sin(Math.PI * Math.min(1, k * 1.3));
    return (lp(noise(), cutoff) - lp2(noise(), 300) * 0.5) * env(t, 0.03, 0.08);
  }, 0.6);
}
{
  const lp = lowpass(), osc = sweep();
  wav('Assets/Audio/Sfx/Impact.wav', 0.2, (t) => {
    const thump = osc(170 - 400 * t) * env(t, 0.001, 0.05);
    const crack = lp(noise(), 4200) * env(t, 0.0005, 0.018);
    return thump * 0.9 + crack * 1.2;
  }, 0.75);
}
{
  const lp = lowpass(), osc = sweep();
  wav('Assets/Audio/Sfx/ImpactCrit.wav', 0.3, (t) => {
    const thump = osc(140 - 260 * t) * env(t, 0.001, 0.08);
    const crack = lp(noise(), 6000) * env(t, 0.0005, 0.03);
    const ring = Math.sin(2 * Math.PI * 1320 * t) * env(t, 0.002, 0.07) * 0.3;
    return thump + crack * 1.3 + ring;
  }, 0.8);
}
{
  const lp = lowpass(), osc = sweep();
  wav('Assets/Audio/Sfx/EnemyDeath.wav', 0.45, (t) => {
    const blip = Math.sign(osc(520 * Math.exp(-t * 4.5))) * 0.25 * env(t, 0.005, 0.18);
    return blip + lp(noise(), 1800 * Math.exp(-t * 3)) * env(t, 0.01, 0.15);
  }, 0.6);
}
{
  const lp = lowpass();
  wav('Assets/Audio/Sfx/LedgeGrab.wav', 0.08, (t) => lp(noise(), 2500) * env(t, 0.001, 0.015) + Math.sin(2 * Math.PI * 220 * t) * env(t, 0.001, 0.02) * 0.5, 0.45);
}
/** Bell-like note: a few inharmonic partials with their own decays. */
const bell = (t, f) => (Math.sin(2 * Math.PI * f * t) + 0.45 * Math.sin(2 * Math.PI * f * 2.01 * t) * Math.exp(-t * 3) + 0.2 * Math.sin(2 * Math.PI * f * 3.02 * t) * Math.exp(-t * 6)) * env(t, 0.004, 0.55);
wav('Assets/Audio/Sfx/Rest.wav', 1.8, (t) => [523.25, 659.25, 783.99, 1046.5].reduce((a, f, i) => a + (t >= i * 0.12 ? bell(t - i * 0.12, f) : 0), 0), 0.5);
wav('Assets/Audio/Sfx/LevelComplete.wav', 2.4, (t) => [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].reduce((a, f, i) => a + (t >= i * 0.1 ? bell(t - i * 0.1, f) : 0), 0), 0.5);
wav('Assets/Audio/Sfx/RoomEnter.wav', 0.9, (t) => bell(t, 392) * 0.6 + (t > 0.09 ? bell(t - 0.09, 587.33) * 0.5 : 0), 0.35);

console.log('audio written to Assets/Audio');
