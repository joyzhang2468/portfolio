/* ------------------------------------------------------------------ */
/* Star sounds: quiet, warm, "frosted resin" sound design (Web Audio). */
/*                                                                    */
/* Audio only starts after a deliberate click/tap/key press, and the  */
/* mute setting is remembered in localStorage.                         */
/* ------------------------------------------------------------------ */

type Engine = {
  ctx: AudioContext;
  bus: GainNode; // all voices → bus → softening filter → compressor → master
  master: GainNode;
  sand: AudioBuffer;
};

let engine: Engine | null = null;
let activeVoices = 0;
const MAX_VOICES = 7;
const MASTER_LEVEL = 0.9;
const lastPlayed = new Map<string, number>();

/* ---------- mute store (for useSyncExternalStore) ---------- */

const STORAGE_KEY = "stars-sound-muted";
let muted = typeof window !== "undefined" && window.localStorage.getItem(STORAGE_KEY) === "1";
const listeners = new Set<() => void>();

export const muteStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => muted,
  getServer: () => false,
};

export function setMuted(value: boolean) {
  muted = value;
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {}
  if (engine) {
    const t = engine.ctx.currentTime;
    engine.master.gain.cancelScheduledValues(t);
    engine.master.gain.setTargetAtTime(value ? 0 : MASTER_LEVEL, t, 0.05);
  }
  listeners.forEach((fn) => fn());
}

/* ---------- engine ---------- */

/** Call from a real user gesture (pointerdown / keydown). */
export function enableAudio() {
  if (typeof window === "undefined") return;
  if (!engine) {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();

    const master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER_LEVEL;
    // Gentle glue so stacked sounds never get loud or harsh.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -26;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    // Roll off anything sharp.
    const soften = ctx.createBiquadFilter();
    soften.type = "lowpass";
    soften.frequency.value = 7000;
    soften.Q.value = 0.5;
    const bus = ctx.createGain();
    bus.connect(soften).connect(comp).connect(master).connect(ctx.destination);

    engine = { ctx, bus, master, sand: makeSandBuffer(ctx) };
  }
  if (engine.ctx.state === "suspended") engine.ctx.resume();
}

function ready() {
  return engine && engine.ctx.state === "running" && !muted ? engine : null;
}

/** Fine, crackly noise: a soft hiss plus sparse "grains", like sand on frosted glass. */
function makeSandBuffer(ctx: AudioContext) {
  const len = Math.floor(ctx.sampleRate * 2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let grain = 0;
  for (let i = 0; i < len; i++) {
    if (Math.random() < 0.0035) grain = (0.4 + Math.random() * 0.6) * (Math.random() < 0.5 ? -1 : 1);
    grain *= 0.94;
    d[i] = (Math.random() * 2 - 1) * 0.18 + grain * (Math.random() * 2 - 1);
  }
  return buf;
}

/** A voice slot with stereo position; returns null when too many sounds are already playing. */
function voice(e: Engine, pan: number, seconds: number, key?: string, minGap = 0) {
  const now = performance.now();
  if (key) {
    const prev = lastPlayed.get(key) ?? 0;
    if (now - prev < minGap) return null;
    lastPlayed.set(key, now);
  }
  if (activeVoices >= MAX_VOICES) return null;
  activeVoices++;
  const panner = e.ctx.createStereoPanner();
  panner.pan.value = Math.max(-0.7, Math.min(0.7, pan));
  panner.connect(e.bus);
  setTimeout(() => {
    activeVoices--;
    panner.disconnect();
  }, seconds * 1000 + 80);
  return panner;
}

const vary = (amount = 0.03) => 1 + (Math.random() * 2 - 1) * amount;

/** Partial with a smooth attack and natural exponential decay. */
function partial(
  e: Engine,
  out: AudioNode,
  freq: number,
  peak: number,
  attack: number,
  decay: number,
  type: OscillatorType = "sine",
  t = e.ctx.currentTime
) {
  const osc = e.ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setTargetAtTime(0, t + attack, decay / 4);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + attack + decay + 0.05);
}

/** Short filtered noise burst (used for grain and texture). */
function noiseBurst(
  e: Engine,
  out: AudioNode,
  t: number,
  dur: number,
  peak: number,
  freq: number,
  q: number
) {
  const src = e.ctx.createBufferSource();
  src.buffer = e.sand;
  const bp = e.ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + Math.min(0.004, dur / 3));
  g.gain.setTargetAtTime(0, t + Math.min(0.004, dur / 3), dur / 3);
  src.connect(bp).connect(g).connect(out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.05);
}

export type Tone = { pitch: number; ratio: number };

/* ---------- the five interaction sounds ---------- */

/** Hover: barely audible airy shimmer. */
export function playHover(tone: Tone, pan: number) {
  const e = ready();
  if (!e) return;
  const out = voice(e, pan, 0.9, `hover-${tone.pitch}`, 500);
  if (!out) return;
  const lp = e.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 3200;
  lp.connect(out);
  const f = tone.pitch * 4 * vary(0.02);
  const t = e.ctx.currentTime;
  partial(e, lp, f, 0.007, 0.05, 0.7, "sine", t);
  partial(e, lp, f * 1.5 * vary(0.01), 0.004, 0.07, 0.6, "sine", t + 0.02);
  partial(e, lp, f * 2.01, 0.0025, 0.09, 0.5, "sine", t + 0.04);
  noiseBurst(e, out, t, 0.3, 0.006, 2600, 1.2); // breath of air
}

/** Click: muted glass tap with a slightly granular, jelly-like body. */
export function playTap(tone: Tone, pan: number) {
  const e = ready();
  if (!e) return;
  const out = voice(e, pan, 0.4, "tap", 40);
  if (!out) return;
  const lp = e.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 2400;
  lp.Q.value = 0.4;
  lp.connect(out);
  const f = tone.pitch * 2 * vary();
  const t = e.ctx.currentTime;
  // inharmonic "glass" partials, damped so it sounds muted
  partial(e, lp, f, 0.07, 0.003, 0.16, "sine", t);
  partial(e, lp, f * tone.ratio, 0.026, 0.002, 0.09, "sine", t);
  partial(e, lp, f * tone.ratio * 1.93, 0.009, 0.002, 0.05, "sine", t);
  // a few tiny grains right after the tap: the "jelly" texture
  for (let g = 0; g < 4; g++) {
    noiseBurst(e, out, t + 0.006 + g * (0.007 + Math.random() * 0.005), 0.012, 0.022 * (1 - g * 0.2), 1500, 1.6);
  }
}

/** Release: gentle, cushioned pop with a short natural decay. `strength` 0…1. */
export function playRelease(tone: Tone, pan: number, strength: number) {
  const e = ready();
  if (!e) return;
  const out = voice(e, pan, 0.4, "release", 40);
  if (!out) return;
  const s = Math.max(0.15, Math.min(1, strength));
  const lp = e.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1200;
  lp.connect(out);
  const t = e.ctx.currentTime;
  const f = tone.pitch * vary();
  const osc = e.ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(f * 1.35, t);
  osc.frequency.exponentialRampToValueAtTime(f * 0.78, t + 0.07);
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.09 * s, t + 0.006);
  g.gain.setTargetAtTime(0, t + 0.006, 0.05);
  osc.connect(g).connect(lp);
  osc.start(t);
  osc.stop(t + 0.3);
  partial(e, lp, f * 0.5, 0.035 * s, 0.004, 0.12, "sine", t); // soft cushion underneath
  noiseBurst(e, out, t, 0.02, 0.012 * s, 900, 1); // tiny air release
}

/** Star-to-star contact: soft, hollow clink of two thick resin pieces. `strength` 0…1. */
export function playContact(a: Tone, b: Tone, pan: number, strength: number) {
  const e = ready();
  if (!e) return;
  const out = voice(e, pan, 0.5, `contact-${a.pitch}-${b.pitch}`, 260);
  if (!out) return;
  const s = Math.max(0.2, Math.min(1, strength));
  const lp = e.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 2200;
  lp.connect(out);
  const t = e.ctx.currentTime;
  const f = (a.pitch + b.pitch) * 1.05 * vary(0.02);
  partial(e, lp, f, 0.045 * s, 0.003, 0.26, "sine", t);
  partial(e, lp, f * ((a.ratio + b.ratio) / 2) * 0.86, 0.016 * s, 0.003, 0.14, "sine", t);
  // hollow body resonance
  noiseBurst(e, out, t, 0.03, 0.03 * s, 640, 5);
}

/** Dragging: delicate sandy friction whose loudness follows drag speed. */
export function startFriction(tone: Tone, pan: number) {
  const e = ready();
  if (!e) return null;
  const src = e.ctx.createBufferSource();
  src.buffer = e.sand;
  src.loop = true;
  src.playbackRate.value = 0.9 + (tone.pitch % 7) * 0.03; // each star sounds a touch different
  const bp = e.ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 2300;
  bp.Q.value = 0.7;
  const lp = e.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 5200;
  const g = e.ctx.createGain();
  g.gain.value = 0;
  const panner = e.ctx.createStereoPanner();
  panner.pan.value = pan;
  src.connect(bp).connect(lp).connect(g).connect(panner).connect(e.bus);
  src.start(e.ctx.currentTime, Math.random() * 1.5);

  let stopped = false;
  return {
    /** speed in px/s */
    update(speed: number, newPan: number) {
      if (stopped) return;
      const t = e.ctx.currentTime;
      const level = Math.min(1, speed / 1400);
      g.gain.setTargetAtTime(0.03 * Math.pow(level, 1.3), t, 0.06);
      bp.frequency.setTargetAtTime(1800 + level * 1400, t, 0.1);
      panner.pan.setTargetAtTime(Math.max(-0.7, Math.min(0.7, newPan)), t, 0.08);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      const t = e.ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, 0.05);
      src.stop(t + 0.4);
      setTimeout(() => panner.disconnect(), 600);
    },
  };
}
