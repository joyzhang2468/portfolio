"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { ambienceStore, ambienceWanted, playFluidDroplet, setAmbience } from "./fluidAudio";

/* ------------------------------------------------------------------ */
/* Living iridescent fluid.                                            */
/* The two PNG artworks are sampled as textures and continuously       */
/* re-shaped by slow, non-repeating domain warping (3D noise with time */
/* as the third axis). A second artwork drifts through each formation  */
/* on its own warp field and fades in/out by a noise mask, so new      */
/* curves emerge and dissolve. White stays transparent ("un-composited"*/
/* from white), so the fluid melts into the page with no boundaries.   */
/* ------------------------------------------------------------------ */

const MAX_RIPPLES = 8;
const RIPPLE_LIFE = 3.2;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uDpr;
uniform float uFade;
uniform vec2 uPointer;
uniform float uHover;
uniform vec4 uRip[${MAX_RIPPLES}];
uniform int uRipN;
uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform sampler2D uTexC;
uniform vec4 uInst[2];   // centre.xy (device px, bottom-left), size (px), rotation
uniform vec4 uAttr[2];   // attractor.xy (device px), reach 0..1, -
out vec4 outColor;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
                 mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                 mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / 0.875;
}
vec2 warp2(vec3 p) {
  return vec2(fbm(p), fbm(p + vec3(5.2, 1.3, 7.7))) - 0.5;
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// premultiplied texel composited over white (clean at every mip level)
vec3 art(sampler2D tex, vec2 uv, float lod) {
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  vec4 t = textureLod(tex, uv, lod) * inside;
  return vec3(1.0 - t.a) + t.rgb;
}

// ink = how far from white; tint keeps the artwork's own colours
vec3 inkMul(vec3 c, float k) { return vec3(1.0) - (vec3(1.0) - c) * k; }

vec4 fluid(sampler2D texMain, sampler2D texOther, vec4 inst, vec4 attr, vec2 px, float seed, float glow, out vec2 slope) {
  slope = vec2(0.0);
  float t = uTime;
  vec2 C = inst.xy;

  // reaching toward the cursor: the body stretches along centre -> attractor,
  // like ink drawn out across glass (attr.z builds up and relaxes slowly)
  if (attr.z > 0.002) {
    vec2 ca = attr.xy - C;
    float L2 = dot(ca, ca) + 1.0;
    float s = dot(px - C, ca) / L2;
    vec2 onSeg = C + ca * clamp(s, 0.0, 1.0);
    float Rw = inst.z * (0.14 + 0.12 * attr.z) * (0.8 + 0.4 * noise(vec3(s * 3.0, seed, t * 0.4)));
    vec2 off = px - onSeg;
    float lat = exp(-dot(off, off) / (Rw * Rw));
    float along = smoothstep(-0.2, 0.45, s) * (1.0 - smoothstep(1.05, 1.8, s));
    float g = attr.z * 1.1;
    px -= ca * clamp(s, 0.0, 1.6) * (g / (1.0 + g)) * along * lat;
  }

  vec2 q = rot(inst.w) * (px - C) / inst.z;
  if (length(q) > 1.0) return vec4(1.0, 1.0, 1.0, 0.0);

  // organic growth: the silhouette spreads and retracts, lobe by lobe
  float ang = atan(q.y, q.x);
  vec2 dir = vec2(cos(ang), sin(ang));
  float lobes = fbm(vec3(dir * 1.15 + seed * 3.1, t * 0.11 + seed));
  float pulse = fbm(vec3(seed * 7.0, 2.0, t * 0.065));      // expansion <-> contraction
  float grow = clamp(0.98 + 0.7 * (pulse - 0.45) + 0.5 * (lobes - 0.5), 0.72, 1.35);
  vec2 sc = vec2(1.0 + 0.09 * sin(t * 0.13 + seed), 1.0 + 0.09 * sin(t * 0.1 + seed * 2.3));
  vec2 base = 0.5 + (q / grow) * sc;

  // two-level domain warp; time is a noise axis, so it never loops
  vec2 w1 = warp2(vec3(base * 1.35 + seed, t * 0.11));
  vec2 w2 = warp2(vec3(base * 2.8 + w1 * 1.6 + seed * 1.7, t * 0.18 + 10.0));
  vec2 uvA = base + w1 * 0.17 + w2 * 0.045;

  // a second artwork flows through on its own currents
  vec2 bq = rot(seed * 2.1 + 0.9 + 0.4 * sin(t * 0.045 + seed)) * (base - 0.5) * 1.12;
  vec2 v1 = warp2(vec3(base * 1.2 - seed, t * 0.09 + 40.0));
  vec2 v2 = warp2(vec3(base * 2.5 + v1 * 1.8, t * 0.15 + 70.0));
  vec2 uvB = 0.5 + bq + v1 * 0.2 + v2 * 0.05;

  // where the second formation emerges / dissolves
  float m = fbm(vec3(base * 1.05 + 3.0 + seed, t * 0.07 + 20.0));
  float wB = smoothstep(0.5, 0.72, m) * 0.5;
  float wA = 1.0 - 0.6 * wB;

  vec3 a = inkMul(art(texMain, uvA, 0.0), wA);
  vec3 b = inkMul(art(texOther, uvB, 0.0), wB);
  vec3 c = a * b;   // multiply keeps both sets of contours crisp

  // a smooth "body" field (blurred artwork) = the liquid's thickness
  vec3 blur = art(texMain, uvA, 3.5) * inkMul(art(texOther, uvB, 3.5), wB);
  float body = 1.0 - min(blur.r, min(blur.g, blur.b));

  // smooth surface slope from the blurred body (central differences)
  const float E = 0.022;
  #define BODY(o) (1.0 - dot(art(texMain, uvA + o, 4.0) * inkMul(art(texOther, uvB + o, 4.0), wB), vec3(0.333)))
  vec2 gq = vec2(BODY(vec2(E, 0.0)) - BODY(vec2(-E, 0.0)), BODY(vec2(0.0, E)) - BODY(vec2(0.0, -E))) / (2.0 * E);
  #undef BODY

  // near the cursor the contours gain a little more presence
  float hot = clamp(glow + attr.z * 0.35, 0.0, 1.0);
  c = inkMul(c, 1.0 + 0.3 * hot);

  // feather into the page; the soft edge travels with the growth
  float edge = 1.0 - smoothstep(0.33, 0.52, length(base - 0.5) + 0.06 * (m - 0.5));
  slope = (transpose(rot(inst.w)) * gq) * edge;   // back to screen orientation
  return vec4(inkMul(c, edge), body * edge);
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 disp = vec2(0.0);
  float ring = 0.0;
  float rippleH = 0.0;

  // click ripples: travelling wave packets that push through the fluid
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    if (i >= uRipN) break;
    vec4 rp = uRip[i];
    float age = uTime - rp.z;
    if (age < 0.0 || age > ${RIPPLE_LIFE.toFixed(1)}) continue;
    vec2 d = px - rp.xy;
    float dist = length(d);
    float front = age * 260.0 * uDpr;
    float width = (30.0 + age * 34.0) * uDpr;
    float pk = exp(-pow((dist - front) / width, 2.0));
    float fade = (1.0 - age / ${RIPPLE_LIFE.toFixed(1)});
    fade *= fade;
    float wave = sin((dist - front) / (10.0 * uDpr)) * pk * fade * rp.w;
    disp += (d / max(dist, 1.0)) * wave * 22.0 * uDpr;
    rippleH += wave;
    ring += pk * fade * rp.w * (0.5 + 0.5 * cos((dist - front) / (6.0 * uDpr)));
  }

  // hover: a gentle lens around the cursor
  vec2 dp = px - uPointer;
  float R = 220.0 * uDpr;
  float near = exp(-dot(dp, dp) / (R * R)) * uHover;
  disp -= dp * 0.06 * near;
  vec2 sp = px + disp;

  vec2 s0, s1;
  vec4 f0 = fluid(uTexA, uTexC, uInst[0], uAttr[0], sp, 1.3, near, s0);
  vec4 f1 = fluid(uTexB, uTexC, uInst[1], uAttr[1], sp, 4.7, near, s1);
  vec3 artC = f0.rgb * f1.rgb;                          // the PNGs' own colours & contours
  float body = 1.0 - (1.0 - f0.a) * (1.0 - f1.a);       // smooth liquid thickness
  float lines = 1.0 - min(artC.r, min(artC.g, artC.b)); // thin contours
  float t = uTime;

  // ---- light: everything below only brightens / intensifies the PNGs' own
  // colours. No new hues are introduced, so it always looks like the artwork.
  vec2 tilt = (s0 + s1) * 0.22 + disp / (22.0 * uDpr) * 0.9;
  vec3 N = normalize(vec3(-tilt, 1.0));
  // a slowly wandering sun: a soft band of extra vividness glides over the fluid
  vec3 L1 = normalize(vec3(0.6 * sin(t * 0.05), 0.4 * sin(t * 0.037 + 1.0), 1.0));
  float glide = 0.5 + 0.5 * sin(dot(gl_FragCoord.xy / (420.0 * uDpr), vec2(0.8, 0.6)) * 3.0
                             + dot(N.xy - L1.xy, vec2(5.0, 3.0)) - t * 0.35);
  // the cursor as a lamp: contours near it get richer and brighter
  vec2 dl = (sp - uPointer) / (340.0 * uDpr);
  float lamp = exp(-dot(dl, dl)) * uHover;

  vec3 c = inkMul(artC, 0.9 + 0.22 * glide + 0.55 * lamp);
  float l = dot(c, vec3(0.333));
  c = clamp(mix(vec3(l), c, 1.0 + 0.35 * lamp), 0.0, 1.0);
  // a white, glassy glint where the surface faces the light
  float spec = pow(max(dot(N, normalize(L1 + vec3(0.0, 0.0, 1.0))), 0.0), 60.0) * body;
  c = mix(c, vec3(1.0), clamp(spec * 0.5, 0.0, 0.5));

  // click ripples: a travelling ring in the artwork's palette (cyan, butter, pink)
  if (ring > 0.001) {
    float ph = fract(rippleH * 0.6 + t * 0.05);
    vec3 pal = mix(mix(vec3(0.62, 0.93, 1.0), vec3(1.0, 0.95, 0.62), smoothstep(0.0, 0.5, ph)),
                   vec3(0.98, 0.82, 0.95), smoothstep(0.5, 1.0, ph));
    float onFluid = clamp(lines * 3.0, 0.0, 1.0);
    c *= mix(vec3(1.0), pal, clamp(ring, 0.0, 1.0) * (0.25 + 0.45 * onFluid));
  }

  c = inkMul(c, uFade);
  // un-composite from white: identical on the white page, transparent elsewhere
  float alpha = clamp(1.0 - min(c.r, min(c.g, c.b)), 0.0, 1.0);
  outColor = vec4(c - (1.0 - alpha), alpha);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
  return s;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export default function FluidBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false, alpha: true });
    if (!gl) return;

    let prog: WebGLProgram;
    try {
      prog = gl.createProgram()!;
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
    } catch (err) {
      console.error(err);
      return;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const U = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = U("uRes"), uTime = U("uTime"), uDpr = U("uDpr"), uFade = U("uFade");
    const uPointer = U("uPointer"), uHover = U("uHover");
    const uRip = U("uRip"), uRipN = U("uRipN"), uInst = U("uInst"), uAttr = U("uAttr");
    gl.uniform1i(U("uTexA"), 0);
    gl.uniform1i(U("uTexB"), 1);
    gl.uniform1i(U("uTexC"), 2);

    let dpr = 1;
    let W = 0, H = 0;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    window.addEventListener("resize", resize);

    // where the formations live: hugging the viewport edges, like the reference
    // (they drift gently upward as the page scrolls away from the hero)
    const inst = new Float32Array(8);
    const instances = (lift: number) => {
      const s = Math.min(Math.max(W * 0.5, 400), 820);
      const s2 = Math.min(Math.max(W * 0.41, 330), 660);
      inst.set([
        // top-right
        (W - s * 0.14) * dpr, (H - s * 0.13 + lift) * dpr, s * dpr, 2.75,
        // left edge
        (W < 768 ? -s2 * 0.25 : -s2 * 0.08) * dpr, (H - Math.max(H * 0.43, 360) + lift * 0.8) * dpr, s2 * dpr, -1.35,
      ]);
      return inst;
    };

    let ready = false;
    Promise.all(["/fluid/fluid-a.png", "/fluid/fluid-b.png", "/fluid/fluid-c.png"].map(loadImage))
      .then((imgs) => {
        imgs.forEach((img, i) => {
          const tex = gl.createTexture();
          gl.activeTexture(gl.TEXTURE0 + i);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        });
        ready = true;
      })
      .catch((err) => console.error("fluid textures", err));

    // pointer + ripples
    const ptr = { x: -9999, y: -9999, tx: -9999, ty: -9999 };
    let hover = 0, hoverTarget = 0, lastMove = 0, inside = false;
    // each formation has an attractor that follows the cursor on a soft,
    // slightly under-damped spring, and a "reach" that builds up gradually
    const attr = [0, 1].map(() => ({ x: NaN, y: NaN, vx: 0, vy: 0, reach: 0 }));
    const attrData = new Float32Array(8);
    let heroVis = 1;
    const ripples: number[][] = [];
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const speed = reduced ? 0.35 : 1.6;
    let sim = Math.random() * 500; // every visit starts somewhere new
    let readyAt = 0;

    const onMove = (e: PointerEvent) => {
      ptr.tx = e.clientX * dpr;
      ptr.ty = (H - e.clientY) * dpr;
      if (ptr.x < -9000) { ptr.x = ptr.tx; ptr.y = ptr.ty; }
      hoverTarget = 1;
      inside = true;
      lastMove = performance.now();
    };
    const onLeave = () => { hoverTarget = 0; inside = false; };
    const onDown = (e: PointerEvent) => {
      const onButton = (e.target as Element | null)?.closest?.("button");
      if (!onButton && ambienceWanted() && !ambienceStore.get()) setAmbience(true); // resume last choice
      ripples.push([e.clientX * dpr, (H - e.clientY) * dpr, sim, 1]);
      while (ripples.length > MAX_RIPPLES) ripples.shift();
      playFluidDroplet((e.clientX / W) * 2 - 1);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    let raf = 0, last = performance.now(), running = true, drawn = false;
    const ripData = new Float32Array(MAX_RIPPLES * 4);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const real = Math.min((now - last) / 1000, 0.5); // for UI easing
      const dt = Math.min(real, 0.05);
      last = now;
      sim += dt * speed;
      if (!ready) return;
      if (!readyAt) readyAt = now;
      const fadeIn = Math.min(1, (now - readyAt) / 1800);

      // dissolve away from the hero as the page scrolls, return on the way back
      const y = window.scrollY;
      const visTarget = 1 - smooth(H * 0.05, H * 0.9, y);
      heroVis += (visTarget - heroVis) * (1 - Math.exp(-real * 5));
      const vis = fadeIn * fadeIn * (3 - 2 * fadeIn) * heroVis;
      if (vis < 0.003 && !ripples.length) {
        if (drawn) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); drawn = false; }
        return;
      }
      drawn = true;

      if (hoverTarget > 0 && now - lastMove > 1400) hoverTarget = 0.5;
      hover += (hoverTarget - hover) * (1 - Math.exp(-dt * 2.5));
      const k = 1 - Math.exp(-dt * 6);
      ptr.x += (ptr.tx - ptr.x) * k;
      ptr.y += (ptr.ty - ptr.y) * k;

      const ins = instances(Math.min(y, H) * 0.35);
      attr.forEach((a, i) => {
        const cx = ins[i * 4], cy = ins[i * 4 + 1], size = ins[i * 4 + 2];
        if (Number.isNaN(a.x)) { a.x = cx; a.y = cy; }
        const dx = ptr.tx - cx, dy = ptr.ty - cy;
        const d = Math.hypot(dx, dy) || 1;
        const want = inside && ptr.tx > -9000 ? 1 - smooth(size * 0.45, size * 1.5, d) : 0;
        // build up slowly, relax even more slowly
        a.reach += (want - a.reach) * (1 - Math.exp(-real * (want > a.reach ? 1.1 : 0.45)));
        // the attractor trails the cursor (capped near the formation) with momentum
        const cap = Math.min(1, (size * 0.85) / d);
        const tx = a.reach > 0.01 ? cx + dx * cap : cx;
        const ty = a.reach > 0.01 ? cy + dy * cap : cy;
        for (let n = 0; n < 2; n++) {
          const h = dt / 2;
          a.vx += ((tx - a.x) * 9 - a.vx * 4) * h;
          a.vy += ((ty - a.y) * 9 - a.vy * 4) * h;
          a.x += a.vx * h;
          a.y += a.vy * h;
        }
        attrData.set([a.x, a.y, a.reach * (reduced ? 0.5 : 1), 0], i * 4);
      });

      while (ripples.length && sim - ripples[0][2] > RIPPLE_LIFE) ripples.shift();
      ripData.fill(0);
      ripples.forEach((r, i) => ripData.set(r, i * 4));

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, sim);
      gl.uniform1f(uDpr, dpr);
      gl.uniform1f(uFade, vis);
      gl.uniform2f(uPointer, ptr.x, ptr.y);
      gl.uniform1f(uHover, hover);
      gl.uniform4fv(uRip, ripData);
      gl.uniform1i(uRipN, ripples.length);
      gl.uniform4fv(uInst, ins);
      gl.uniform4fv(uAttr, attrData);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    raf = requestAnimationFrame(frame);

    const onVis = () => {
      if (document.hidden && running) { cancelAnimationFrame(raf); running = false; }
      else if (!document.hidden && !running) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 h-screen w-screen"
    />
  );
}

/** Minimal sound toggle for the ambience (off by default). */
export function AmbienceToggle({ className = "" }: { className?: string }) {
  const isOn = useSyncExternalStore(ambienceStore.subscribe, ambienceStore.get, ambienceStore.getServer);
  return (
    <button
      type="button"
      onClick={() => setAmbience(!isOn)}
      aria-pressed={isOn}
      className={`flex items-center gap-2 text-left transition-opacity hover:opacity-50 ${className}`}
    >
      <span
        aria-hidden
        className={`inline-block h-[7px] w-[7px] rounded-full transition-colors ${isOn ? "bg-[#9fd8e8]" : "bg-[#d4d4d4]"}`}
      />
      Sound {isOn ? "on" : "off"}
    </button>
  );
}
