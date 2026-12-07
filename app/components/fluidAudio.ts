/* ------------------------------------------------------------------ */
/* A gentle, watery soundscape for the fluid backdrop (Web Audio).     */
/*  - a soft underwater bed (deep, slowly breathing)                   */
/*  - irregular lapping: small sloshes of filtered water, left & right */
/*  - sparse bubbles rising, sometimes in little clusters              */
/*  - a clear droplet "plink" in a small watery space on click         */
/* No hiss, no wind, no crashing waves. Off by default; turning it on  */
/* is itself the user gesture that unlocks audio. Fades are gradual.   */
/* ------------------------------------------------------------------ */

type Engine = {
  ctx: AudioContext;
  master: GainNode;
  dry: GainNode;
  space: GainNode; // input to a small, damped echo "pool"
  brown: AudioBuffer;
  suspendTimer: number;
};

let engine: Engine | null = null;
const LEVEL = 0.7;
const STORAGE_KEY = "fluid-ambience-on";

/* ---------- on/off store (for useSyncExternalStore) ---------- */

let on = false;
const listeners = new Set<() => void>();

export const ambienceStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => on,
  getServer: () => false,
};

/** Was the ambience left on last visit? (It still waits for a gesture.) */
export function ambienceWanted() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAmbience(value: boolean) {
  if (on === value) return;
  on = value;
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {}
  if (value) start();
  const e = engine;
  if (e) {
    const t = e.ctx.currentTime;
    e.master.gain.cancelScheduledValues(t);
    e.master.gain.setValueAtTime(e.master.gain.value, t);
    // slow, breathing fade in; a calm fade out
    e.master.gain.setTargetAtTime(value ? LEVEL : 0, t, value ? 0.9 : 0.45);
    window.clearTimeout(e.suspendTimer);
    if (!value) {
      loopsRunning = false;
      gen++;
    }
    if (!value) e.suspendTimer = window.setTimeout(() => !on && e.ctx.suspend(), 3500);
    else scheduleLoops();
  }
  listeners.forEach((fn) => fn());
}

/* ---------- building blocks ---------- */

function loopNoise(ctx: AudioContext, seconds: number) {
  // brown noise only: warm and watery, never hissy
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const fade = Math.floor(sr * 0.75);
  const src = new Float32Array(len + fade);
  let last = 0;
  for (let i = 0; i < src.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    src[i] = last * 3.2;
  }
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    if (i < fade) {
      const a = i / fade;
      d[i] = src[i] * Math.sin((a * Math.PI) / 2) + src[len + i] * Math.cos((a * Math.PI) / 2);
    } else d[i] = src[i];
  }
  return buf;
}

function loop(ctx: AudioContext, buf: AudioBuffer) {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.start(ctx.currentTime, Math.random() * buf.duration);
  return s;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/* ---------- engine ---------- */

type Lapper = { gain: GainNode; bp: BiquadFilterNode };
let lappers: Lapper[] = [];
let loopsRunning = false;
let gen = 0; // bumps when the soundscape stops, retiring pending timers

function start() {
  if (typeof window === "undefined") return;
  if (!engine) {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const master = ctx.createGain();
    master.gain.value = 0;
    const tone = ctx.createBiquadFilter(); // final gentle top-end roll-off
    tone.type = "lowpass";
    tone.frequency.value = 3200;
    master.connect(tone).connect(ctx.destination);

    const dry = ctx.createGain();
    dry.connect(master);

    // a small, soft "pool": damped feedback echoes for droplets & bubbles
    const space = ctx.createGain();
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.11;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const damp = ctx.createBiquadFilter();
    damp.type = "lowpass";
    damp.frequency.value = 1500;
    const wet = ctx.createGain();
    wet.gain.value = 0.45;
    space.connect(delay).connect(damp).connect(fb).connect(delay);
    damp.connect(wet).connect(master);

    const brown = loopNoise(ctx, 11);

    // 1) underwater bed: deep and slowly breathing
    const bedLp = ctx.createBiquadFilter();
    bedLp.type = "lowpass";
    bedLp.frequency.value = 210;
    bedLp.Q.value = 0.7;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.061;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 70;
    lfo.connect(lfoAmt).connect(bedLp.frequency);
    lfo.start();
    const bed = ctx.createGain();
    bed.gain.value = 0.2;
    loop(ctx, brown).connect(bedLp).connect(bed).connect(dry);

    // 2) two lapping voices, left and right
    lappers = [-0.45, 0.45].map((pan) => {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 480;
      bp.Q.value = 0.9;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1300;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      loop(ctx, brown).connect(bp).connect(lp).connect(gain).connect(p).connect(dry);
      return { gain, bp };
    });

    engine = { ctx, master, dry, space, brown, suspendTimer: 0 };
  }
  if (engine.ctx.state === "suspended") engine.ctx.resume();
  scheduleLoops();
}

/** Lapping and bubbling, at irregular moments so nothing repeats. */
function scheduleLoops() {
  if (loopsRunning || !engine) return;
  loopsRunning = true;
  const g = gen;

  const lap = (i: number) => {
    const e = engine;
    if (!e || !on || g !== gen) return;
    const L = lappers[i];
    const t = e.ctx.currentTime + 0.05;
    const peak = rand(0.1, 0.24);
    const rise = rand(0.35, 0.8);
    const fall = rand(0.5, 1.1);
    const f0 = rand(300, 420);
    L.gain.gain.cancelScheduledValues(t);
    L.gain.gain.setTargetAtTime(peak, t, rise / 3);
    L.gain.gain.setTargetAtTime(0, t + rise, fall / 2.5);
    // the slosh: pitch of the water rises as it laps, then settles
    L.bp.frequency.cancelScheduledValues(t);
    L.bp.frequency.setTargetAtTime(f0 * rand(1.6, 2.2), t, rise / 2);
    L.bp.frequency.setTargetAtTime(f0, t + rise, fall / 2);
    if (Math.random() < 0.35) window.setTimeout(() => bubbleCluster(2 + Math.floor(Math.random() * 3)), (rise + 0.2) * 1000);
    window.setTimeout(() => lap(i), rand(1.6, 4.2) * 1000 + rise * 1000);
  };

  const bubbles = () => {
    if (!engine || !on || g !== gen) return;
    bubbleCluster(Math.random() < 0.3 ? 3 : 1);
    window.setTimeout(bubbles, rand(0.6, 3.2) * 1000);
  };

  window.setTimeout(() => lap(0), 400);
  window.setTimeout(() => lap(1), 1900);
  window.setTimeout(bubbles, 1200);
}

function bubble(at: number, f0: number, peak: number, len: number, pan: number) {
  const e = engine;
  if (!e) return;
  const ctx = e.ctx;
  const o = ctx.createOscillator();
  o.type = "sine";
  // a bubble's resonance rises quickly as it shrinks and surfaces
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(f0 * rand(1.7, 2.4), at + len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + 0.006);
  g.gain.setTargetAtTime(0, at + 0.01, len / 3);
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  o.connect(g).connect(p);
  p.connect(e.dry);
  p.connect(e.space);
  o.start(at);
  o.stop(at + len * 2 + 0.1);
  o.onended = () => p.disconnect();
}

function bubbleCluster(n: number) {
  const e = engine;
  if (!e || !on) return;
  let t = e.ctx.currentTime + 0.02;
  const pan = rand(-0.7, 0.7);
  for (let i = 0; i < n; i++) {
    bubble(t, rand(380, 900), rand(0.012, 0.035), rand(0.04, 0.09), pan + rand(-0.15, 0.15));
    t += rand(0.05, 0.22);
  }
}

/** A delicate water droplet on click (only when the soundscape is on). `pan` −1…1. */
export function playFluidDroplet(pan: number) {
  const e = engine;
  if (!e || !on || e.ctx.state !== "running") return;
  const t = e.ctx.currentTime;
  const p = Math.max(-0.8, Math.min(0.8, pan));
  const f = rand(720, 980);
  bubble(t, f, 0.12, 0.1, p);                                 // the plink
  bubble(t + rand(0.08, 0.13), f * rand(1.4, 1.8), 0.035, 0.06, p); // a tiny rebound drop
  if (Math.random() < 0.6) bubble(t + rand(0.25, 0.4), rand(420, 600), 0.02, 0.08, p * 0.6); // a bubble after
}
