"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  enableShoreAudio,
  playDroplet,
  setShoreMuted,
  shoreMuteStore,
  updateShoreWaves,
} from "./shorelineAudio";

/* ------------------------------------------------------------------ */
/* Holographic shoreline: a beach made of light and liquid opal.       */
/*                                                                    */
/* - Sand: warm ivory paper with fine grain.                          */
/* - Water: a flowing height field. The sand is seen *through* it     */
/*   (refraction), with chromatic caustics on the sand and thin-film  */
/*   interference on the surface: colour comes from light, not paint. */
/* - Hover: an opal halo that follows the cursor and lenses the water.*/
/* - Click: droplets whose ripples interfere, refract and diffract.   */
/* ------------------------------------------------------------------ */

const MAX_RIPPLES = 10;
const RIPPLE_LIFE = 6.5; // seconds
const WAVE_SPEED = 0.28; // keep in sync with the shader's wash()

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;   // device px, bottom-left origin
uniform float uHover;    // 0…1, eased
uniform vec4 uRip[${MAX_RIPPLES}]; // x, y (px), start time, strength
uniform int uRipN;
out vec4 outColor;

const vec3 IVORY = vec3(0.937, 0.906, 0.847);
const vec3 PEARL = vec3(0.831, 0.824, 0.800);
const vec3 STONE = vec3(0.714, 0.706, 0.686);
const vec3 MIST  = vec3(0.905, 0.918, 0.925);

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x),
             mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
const mat2 ROT = mat2(1.6, 1.2, -1.2, 1.6);
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = ROT * p; a *= 0.5; }
  return s;
}

// Thin-film interference: reflected intensity per wavelength (R, G, B ≈ 650/540/460 nm)
// for a film of optical thickness d. Gives soap-bubble pinks, golds, cyans and lavenders.
vec3 thinFilm(float d) {
  vec3 lam = vec3(0.65, 0.54, 0.46);
  return 0.5 + 0.5 * cos(6.2831 * 2.0 * 1.33 * d / lam);
}
// Luminous, pastel "opal" version of it.
vec3 opal(float d) {
  // keep the hue, lift it to full brightness: light, never murky
  vec3 c = thinFilm(d);
  c /= max(max(c.r, max(c.g, c.b)), 0.08);
  return clamp(mix(vec3(1.0), c, 0.42), 0.0, 1.0);
}
vec3 screen(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - b); }

float wash(float t, float x) { return pow(0.5 + 0.5 * sin(t * ${WAVE_SPEED} - x * 0.5), 1.6); }

vec3 sandColor(vec2 p, vec2 frag) {
  float grain = hash12(floor(frag));
  vec3 s = IVORY * (0.97 + 0.05 * fbm(p * 16.0));
  s = mix(s, PEARL, 0.18 * fbm(p * 4.0 + 3.0));
  s += (grain - 0.5) * 0.035;
  return s;
}

// Flowing water surface height (stretched along the shore).
float waterH(vec2 p, float t) {
  vec2 q = vec2(p.x, p.y * 2.2);
  q += 0.3 * vec2(fbm(q * 1.2 + vec2(t * 0.05, 0.0)), fbm(q * 1.2 + vec2(3.0, -t * 0.04)));
  return fbm(q * 3.2 + vec2(t * 0.05, -t * 0.09));
}

// Caustic web: sharp ridges of warped noise.
float caustic(vec2 q, float t) {
  q *= vec2(6.0, 9.0);
  q += 0.7 * vec2(noise(q * 0.4 + t * 0.15), noise(q * 0.4 - t * 0.12 + 5.0));
  float a = 1.0 - abs(2.0 * noise(q + vec2(t * 0.25, 0.0)) - 1.0);
  float b = 1.0 - abs(2.0 * noise(q * 1.7 - vec2(0.0, t * 0.2) + 9.0) - 1.0);
  return pow(a, 7.0) + 0.6 * pow(b, 9.0);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;
  float asp = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * asp, uv.y);
  float t = uTime;
  float px = 1.0 / uRes.y;                 // one pixel in p units

  // ---------- shoreline & wave cycle (sea at the top) ----------
  float base = 0.52 + 0.14 * (uv.x - 0.5) + 0.045 * sin(p.x * 2.1 + 1.0)
             + 0.1 * (fbm(vec2(p.x * 0.9, 3.1)) - 0.5);
  float w = wash(t, p.x);
  float wLag = pow(0.5 + 0.5 * sin(t * ${WAVE_SPEED} - p.x * 0.5 - 1.1), 1.6);
  float edgeN = 0.05 * sin(p.x * 3.4 + 2.0 * fbm(vec2(p.x * 1.3, 9.0)) + t * 0.05)
              + (fbm(vec2(p.x * 3.2, t * 0.07)) - 0.5) * 0.07
              + (fbm(p * 10.0 + vec2(0.0, t * 0.05)) - 0.5) * 0.018;
  float reach = 0.22;
  float edge = base - reach * w + edgeN;
  float dy = p.y - edge;                                   // > 0 in the water
  float water = smoothstep(-0.002, 0.012, dy);             // translucent leading edge
  float depth = smoothstep(0.0, 0.35, dy);

  // ---------- surface slope: flow + ripples + cursor lens ----------
  float h0 = waterH(p, t);
  vec2 grad = vec2(waterH(p + vec2(2.0 * px, 0.0), t) - h0,
                   waterH(p + vec2(0.0, 2.0 * px), t) - h0) / (2.0 * px);
  grad *= 0.012;
  float h = h0 * 0.012;

  // droplet ripples (they simply add, so they interfere naturally)
  float ripH = 0.0;
  float ripRing = 0.0;
  float splash = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    if (i >= uRipN) break;
    vec4 R = uRip[i];
    float age = t - R.z;
    if (age < 0.0 || age > ${RIPPLE_LIFE.toFixed(1)}) continue;
    vec2 d = (frag - R.xy) * px;
    float r = length(d) + 1e-4;
    float front = age * 0.17;
    float env = R.w * exp(-age * 0.75) / (1.0 + r * 5.0);
    // a packet of a few crests trailing the leading edge
    float x = r - front;
    float k = 6.2831 / 0.028;
    float g = exp(-x * x / 0.0016) * smoothstep(0.03, -0.01, x);
    float wv = sin(x * k) * g * env;
    ripH += wv;
    grad += (d / r) * cos(x * k) * k * g * env * 0.0045;
    ripRing += abs(wv);
    splash += exp(-r * r / 0.0004) * exp(-age * 7.0) * R.w;
  }
  h += ripH * 0.006;

  vec2 dp = (frag - uPointer) * px;
  float pr2 = dot(dp, dp);
  float lens = uHover * exp(-pr2 / 0.012);
  grad += dp * lens * 0.9;                                 // a gentle bulge under the cursor

  vec3 N = normalize(vec3(-grad * 1.6, 1.0));
  float facing = N.z;                                      // 1 = looking straight down

  // ---------- what you see through the water ----------
  vec2 refr = grad * (0.03 + 0.09 * depth);
  vec2 ps = p - refr * water;
  vec3 sand = sandColor(ps, frag - refr * uRes.y * water);

  // wet sand behind the receding wave
  float wetEdge = base - reach * max(w, wLag) + edgeN;
  float wet = smoothstep(-0.05, 0.0, p.y - wetEdge) * (1.0 - water);
  wet = max(wet, 0.3 * smoothstep(-0.1, 0.0, p.y - (base - reach)) * (1.0 - water));
  vec3 beach = mix(sand, mix(STONE, PEARL, 0.45), wet * 0.4);
  // wet sand faintly mirrors the opal light
  beach = mix(beach, opal(0.42 + 0.3 * fbm(p * vec2(2.0, 8.0) + t * 0.02)), wet * 0.06);

  // seabed under the water: sand, cooled and softened with depth
  vec3 under = mix(sand * vec3(0.97, 0.985, 1.0), MIST, 0.35 + 0.4 * depth);

  // chromatic caustics (each channel offset along the slope → aberration)
  vec2 ca = normalize(grad + 1e-5) * 0.004 + vec2(0.0025, 0.0);
  vec3 caus = vec3(caustic(ps + ca, t), caustic(ps, t), caustic(ps - ca, t));
  under += caus * (0.22 - 0.12 * depth) * vec3(1.0, 0.98, 1.05);

  // ---------- surface: thin-film iridescence ----------
  // holographic streaks, like brushed foil, flowing with the water
  vec2 sp = vec2(p.x * 2.2 + 0.15 * h0, p.y * 9.0 - t * 0.12 + 0.5 * w);
  float streak = fbm(sp + 0.6 * fbm(sp * 0.5 + t * 0.03));
  float sheen = smoothstep(0.42, 0.78, streak);
  float graze = clamp((1.0 - facing) * 9.0, 0.0, 1.0);     // stronger at grazing slopes
  float thick = 0.32 + 0.55 * streak + 9.0 * h + 3.5 * (1.0 - facing) + t * 0.015 + 0.6 * dy;
  vec3 film = opal(thick);

  float iri = (0.06 + 0.4 * sheen + 0.3 * graze) * (0.55 + 0.45 * depth);
  vec3 sea = mix(under, film, clamp(iri, 0.0, 0.7));

  // fine holographic glitter in the foil streaks
  float gl = hash12(floor(frag * 0.5));
  float glit = step(0.985 - 0.03 * sheen, gl) * (0.5 + 0.5 * sin(t * 2.0 + gl * 60.0));
  sea = screen(sea, opal(thick + gl) * glit * 0.5 * sheen);

  // soft specular glints with a spectral tint
  vec3 L = normalize(vec3(-0.3 + 0.2 * sin(t * 0.1), 0.5, 0.8));
  float spec = pow(max(dot(reflect(-L, N), vec3(0, 0, 1)), 0.0), 60.0);
  sea = screen(sea, opal(thick + 0.25) * spec * 0.6);

  // ---------- foam lip & lace with chromatic fringes ----------
  float lipBreak = smoothstep(0.3, 0.6, fbm(vec2(p.x * 16.0, t * 0.15)));
  vec3 lip = vec3(
    exp(-pow((dy - 0.0075) / 0.007, 2.0)),
    exp(-pow((dy - 0.006) / 0.007, 2.0)),
    exp(-pow((dy - 0.0045) / 0.007, 2.0))) * lipBreak;
  float lacePos = 0.04 + 0.025 * (1.0 - w);
  float laceN = smoothstep(0.45, 0.7, fbm(vec2(p.x * 22.0, 7.0 + t * 0.1)));
  vec3 lace = vec3(
    exp(-pow((dy - lacePos - 0.0012) / 0.004, 2.0)),
    exp(-pow((dy - lacePos) / 0.004, 2.0)),
    exp(-pow((dy - lacePos + 0.0012) / 0.004, 2.0))) * laceN;

  vec3 col = mix(beach, sea, water);
  col = screen(col, (lip * 0.55 + lace * 0.35) * mix(vec3(1.0), opal(p.x * 0.6 + t * 0.03), 0.4));

  // ---------- droplet ripples: diffraction colours along the crests ----------
  vec3 ringCol = opal(0.5 + ripH * 14.0 + length(grad) * 3.0);
  col = mix(col, ringCol, clamp(ripRing * 1.6, 0.0, 0.55) * mix(0.35, 1.0, water));
  col = screen(col, vec3(splash * 0.6));

  // ---------- cursor halo: concentric opal rings + soft glow ----------
  float pr = sqrt(pr2);
  float haloRings = (0.55 + 0.45 * cos(pr * 95.0 - t * 1.2)) * exp(-pr2 / 0.02);
  vec3 halo = opal(pr * 7.0 - t * 0.06 + h * 8.0);
  col = mix(col, halo, uHover * clamp(haloRings * 0.32 + exp(-pr2 / 0.05) * 0.18, 0.0, 0.6));
  col = screen(col, vec3(1.0) * uHover * exp(-pr2 / 0.0015) * 0.35);

  // ---------- paper fibres and grain ----------
  float fibre = fbm(frag * vec2(0.35, 0.08));
  col *= 0.975 + 0.04 * fibre;
  col += (hash12(frag + fract(t) * 37.0) - 0.5) * 0.018;
  col *= 1.0 - 0.06 * pow(length(uv - 0.5) * 1.2, 2.0);

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

/** Same curve the shader uses, so the sound swells with the picture. */
const washAt = (t: number, x: number) => Math.pow(0.5 + 0.5 * Math.sin(t * WAVE_SPEED - x * 0.5), 1.6);

export default function HoloShoreline() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fallbackRef = useRef<HTMLParagraphElement>(null);
  const muted = useSyncExternalStore(shoreMuteStore.subscribe, shoreMuteStore.get, shoreMuteStore.getServer);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl2", { antialias: false });
    if (!gl) {
      fallbackRef.current?.removeAttribute("hidden");
      return;
    }

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const U = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = U("uRes"), uTime = U("uTime"), uPointer = U("uPointer"), uHover = U("uHover");
    const uRip = U("uRip"), uRipN = U("uRipN");

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const speed = reduced ? 0.3 : 1; // calmer, not frozen, when reduced motion is on
    let simTime = 6;
    let last = performance.now();

    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    /* ---------- pointer ---------- */
    const pointer = { x: -9999, y: -9999, tx: -9999, ty: -9999, inside: false, lastMove: 0 };
    let hover = 0;
    const toCanvas = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * dpr, y: (r.bottom - e.clientY) * dpr };
    };
    const onMove = (e: PointerEvent) => {
      const c = toCanvas(e);
      pointer.tx = c.x;
      pointer.ty = c.y;
      if (!pointer.inside) {
        pointer.x = c.x;
        pointer.y = c.y;
      }
      pointer.inside = true;
      pointer.lastMove = performance.now();
    };
    const onLeave = () => {
      pointer.inside = false;
    };

    /* ---------- ripples ---------- */
    const ripples: { x: number; y: number; t: number; s: number }[] = [];
    const ripData = new Float32Array(MAX_RIPPLES * 4);
    const onDown = (e: PointerEvent) => {
      enableShoreAudio();
      if (e.button !== 0) return;
      const c = toCanvas(e);
      ripples.push({ x: c.x, y: c.y, t: simTime, s: 0.8 + Math.random() * 0.4 });
      if (ripples.length > MAX_RIPPLES) ripples.shift();
      const r = canvas.getBoundingClientRect();
      playDroplet(((e.clientX - r.left) / r.width) * 2 - 1, Math.random());
    };
    const onKey = () => enableShoreAudio();

    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerleave", onLeave);
    window.addEventListener("keydown", onKey);

    /* ---------- frame ---------- */
    let raf = 0;
    let audioTick = 0;
    let prevWash = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      simTime += dt * speed;

      // the halo glides after the cursor, eases in on movement and fades when idle or away
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 7);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 7);
      const idle = (now - pointer.lastMove) / 1000;
      const target = pointer.inside ? (idle < 0.6 ? 1 : 0.45) : 0;
      hover += (target - hover) * Math.min(1, dt * (target > hover ? 3 : 1.2));

      for (let i = ripples.length - 1; i >= 0; i--) if (simTime - ripples[i].t > RIPPLE_LIFE) ripples.splice(i, 1);
      ripData.fill(0);
      ripples.forEach((r, i) => ripData.set([r.x, r.y, r.t, r.s], i * 4));

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, simTime);
      gl.uniform2f(uPointer, pointer.x, pointer.y);
      gl.uniform1f(uHover, hover);
      gl.uniform4fv(uRip, ripData);
      gl.uniform1i(uRipN, ripples.length);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // keep the ocean sound in step with the wave at the centre of the view
      audioTick += dt;
      if (audioTick > 0.1) {
        const wv = washAt(simTime, (canvas.width / canvas.height) * 0.5);
        const rate = ((wv - prevWash) / audioTick) * 2.5;
        prevWash = wv;
        audioTick = 0;
        updateShoreWaves(wv, rate);
      }
    };
    raf = requestAnimationFrame(frame);

    // pause when the tab is hidden
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVis);
      gl.deleteProgram(prog);
      gl.deleteBuffer(buf);
    };
  }, []);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden className="block h-full w-full cursor-pointer touch-none" />
      <p
        ref={fallbackRef}
        hidden
        className="absolute inset-0 flex items-center justify-center bg-[#efe7d8] text-[15px] text-foreground/60 [&[hidden]]:hidden"
      >
        This experiment needs WebGL 2.
      </p>

      {/* Minimal sound toggle */}
      <button
        type="button"
        onClick={() => {
          enableShoreAudio();
          setShoreMuted(!muted);
        }}
        aria-pressed={!muted}
        aria-label={muted ? "Turn beach sounds on" : "Turn beach sounds off"}
        title={muted ? "Sound off" : "Sound on"}
        className="absolute right-5 bottom-5 flex h-9 w-9 items-center justify-center rounded-full bg-white/40 text-foreground/55 backdrop-blur-sm transition-colors hover:bg-white/70 hover:text-foreground/85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/40"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 9.5h3l4.5-3.5v12L7 14.5H4z" />
          {muted ? (
            <path d="M16 9.5l5 5m0-5l-5 5" />
          ) : (
            <>
              <path d="M15.5 9.2a4 4 0 0 1 0 5.6" />
              <path d="M18.2 6.8a7.5 7.5 0 0 1 0 10.4" />
            </>
          )}
        </svg>
      </button>
    </>
  );
}
