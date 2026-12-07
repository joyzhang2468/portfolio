/* ------------------------------------------------------------------ */
/* Shoreline sounds (Web Audio, fully procedural).                     */
/*  - Ambience: layered, seamlessly looping noise shaped into waves.   */
/*    Its swell follows the same wash curve the shader draws.          */
/*  - Droplet: a small rising "bloop" with a tiny splash tick.         */
/* Audio starts only after a user gesture; mute is remembered.         */
/* ------------------------------------------------------------------ */

type Engine = {
  ctx: AudioContext;
  master: GainNode;
  bus: GainNode;
  wave: { gain: GainNode; lp: BiquadFilterNode };
  foam: { gain: GainNode; bp: BiquadFilterNode };
  white: AudioBuffer;
};

let engine: Engine | null = null;
const MASTER = 0.8;
const STORAGE_KEY = "shoreline-sound-muted";

/* ---------- mute store (for useSyncExternalStore) ---------- */

let muted = typeof window !== "undefined" && window.localStorage.getItem(STORAGE_KEY) === "1";
const listeners = new Set<() => void>();

export const shoreMuteStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => muted,
  getServer: () => false,
};

export function setShoreMuted(value: boolean) {
  muted = value;
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {}
  if (engine) {
    const t = engine.ctx.currentTime;
    engine.master.gain.cancelScheduledValues(t);
    engine.master.gain.setTargetAtTime(value ? 0 : MASTER, t, 0.4);
  }
  listeners.forEach((fn) => fn());
}

/* ---------- seamless noise buffers ---------- */

/** Noise whose end crossfades into its start, so looping never clicks. */
function loopNoise(ctx: AudioContext, seconds: number, kind: "white" | "brown") {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const fade = Math.floor(sr * 0.75);
  const src = new Float32Array(len + fade);
  let last = 0;
  for (let i = 0; i < src.length; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === "white") src[i] = w * 0.5;
    else {
      last = (last + 0.02 * w) / 1.02;
      src[i] = last * 3.2;
    }
  }
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    if (i < fade) {
      const a = i / fade;
      // equal-power crossfade from the overflow tail into the head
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

/* ---------- engine ---------- */

/** Call from a real user gesture (pointerdown / keydown). */
export function enableShoreAudio() {
  if (typeof window === "undefined") return;
  if (!engine) {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();

    const master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 2.5;
    const bus = ctx.createGain();
    bus.connect(comp).connect(master).connect(ctx.destination);

    const brown = loopNoise(ctx, 9, "brown");
    const white = loopNoise(ctx, 7, "white");

    // 1) the body of the wave: brown noise through a moving lowpass
    const waveLp = ctx.createBiquadFilter();
    waveLp.type = "lowpass";
    waveLp.frequency.value = 400;
    waveLp.Q.value = 0.6;
    const waveGain = ctx.createGain();
    waveGain.gain.value = 0.1;
    loop(ctx, brown).connect(waveLp).connect(waveGain).connect(bus);

    // 2) foam / fizz as the water runs up the sand
    const foamBp = ctx.createBiquadFilter();
    foamBp.type = "bandpass";
    foamBp.frequency.value = 3000;
    foamBp.Q.value = 0.5;
    const foamHp = ctx.createBiquadFilter();
    foamHp.type = "highpass";
    foamHp.frequency.value = 900;
    const foamGain = ctx.createGain();
    foamGain.gain.value = 0;
    loop(ctx, white).connect(foamBp).connect(foamHp).connect(foamGain).connect(bus);

    // 3) a soft, constant distant-sea bed
    const bedLp = ctx.createBiquadFilter();
    bedLp.type = "lowpass";
    bedLp.frequency.value = 180;
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.18;
    loop(ctx, brown).connect(bedLp).connect(bedGain).connect(bus);

    engine = { ctx, master, bus, wave: { gain: waveGain, lp: waveLp }, foam: { gain: foamGain, bp: foamBp }, white };
    // fade the whole scene in gently
    master.gain.setTargetAtTime(muted ? 0 : MASTER, ctx.currentTime, 1.2);
  }
  if (engine.ctx.state === "suspended") engine.ctx.resume();
}

/**
 * Follow the visual waves. `wash` is 0 (receded) … 1 (fully in);
 * `rate` is how fast it is changing (positive = rushing in).
 */
export function updateShoreWaves(wash: number, rate: number) {
  const e = engine;
  if (!e || e.ctx.state !== "running") return;
  const t = e.ctx.currentTime;
  const surge = Math.max(0, rate);          // water running up the beach
  const drain = Math.max(0, -rate);         // water slipping back
  e.wave.gain.gain.setTargetAtTime(0.08 + 0.32 * Math.pow(wash, 1.2) + 0.25 * surge, t, 0.25);
  e.wave.lp.frequency.setTargetAtTime(260 + 900 * wash + 700 * surge, t, 0.3);
  e.foam.gain.gain.setTargetAtTime(0.004 + 0.05 * surge + 0.025 * drain * wash, t, 0.2);
  e.foam.bp.frequency.setTargetAtTime(2400 + 2200 * surge, t, 0.3);
}

/** A single water droplet. `pan` −1…1, `size` 0…1 (bigger = lower). */
export function playDroplet(pan: number, size = 0.5) {
  const e = engine;
  if (!e || e.ctx.state !== "running" || muted) return;
  const ctx = e.ctx;
  const t = ctx.currentTime;
  const out = ctx.createStereoPanner();
  out.pan.value = Math.max(-0.8, Math.min(0.8, pan));
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 5200;
  lp.connect(out).connect(e.bus);

  const bloop = (at: number, f0: number, peak: number, len: number) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    // a falling drop's air bubble resonates with a quickly rising pitch
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f0 * 2.6, at + len * 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.003);
    g.gain.setTargetAtTime(0, at + 0.006, len / 3.5);
    o.connect(g).connect(lp);
    o.start(at);
    o.stop(at + len + 0.1);
  };
  const vary = 0.9 + Math.random() * 0.2;
  const f = (560 - 220 * size) * vary;
  bloop(t, f, 0.2, 0.12);
  bloop(t + 0.07 + Math.random() * 0.04, f * 1.7, 0.05, 0.07); // a tiny secondary droplet

  // the splash tick at impact
  const n = ctx.createBufferSource();
  n.buffer = e.white;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 2500;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.12, t);
  ng.gain.setTargetAtTime(0, t + 0.002, 0.008);
  n.connect(hp).connect(ng).connect(lp);
  n.start(t, Math.random() * 5);
  n.stop(t + 0.08);

  setTimeout(() => out.disconnect(), 800);
}
