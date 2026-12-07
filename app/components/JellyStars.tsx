"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  enableAudio,
  muteStore,
  playContact,
  playHover,
  playRelease,
  playTap,
  setMuted,
  startFriction,
  type Tone,
} from "./starAudio";

/* ------------------------------------------------------------------ */
/* Stars: outlines and artwork come from the SVGs in /public/stars.    */
/* (cx, cy) = star center as a fraction of the stars' area (0…1).     */
/* (sx, sy) = the star's center inside its SVG (for the 2D fallback).  */
/* tone     = each star's own pitch + timbre, so they sound musical.   */
/* ------------------------------------------------------------------ */

type StarConfig = {
  src: string;
  size: number;
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  outline: string;
  tone: Tone;
  delay: number; // ms before it drops in
};

// Ordered back → front. Pitches sit on a soft pentatonic (D, E, G, A, B).
const STARS: StarConfig[] = [
  {
    src: "/stars/star-light-pink.svg",
    size: 289, sx: 144, sy: 149, cx: 0.04, cy: 0.34, delay: 420,
    tone: { pitch: 293.7, ratio: 2.71 },
    outline: "M85.6697 179.149C69.4167 178.907 62.9692 158.008 76.2606 148.651L92.6482 137.114C98.5923 132.93 101.166 125.393 99.0227 118.447L93.1145 99.2964C88.3225 83.764 106.206 71.1739 119.212 80.9232L135.249 92.9437C141.065 97.3037 149.028 97.4224 154.972 93.2377L171.36 81.7008C184.651 72.3436 202.151 85.4612 196.898 100.844L190.422 119.81C188.073 126.689 190.42 134.299 196.237 138.659L212.273 150.679C225.28 160.429 218.212 181.126 201.959 180.883L181.92 180.585C174.651 180.476 168.14 185.06 165.791 191.94L159.314 210.906C154.061 226.288 132.193 225.962 127.401 210.43L121.493 191.279C119.35 184.333 112.977 179.557 105.709 179.448L85.6697 179.149Z",
  },
  {
    src: "/stars/star-mint.svg",
    size: 326, sx: 164, sy: 160, cx: 0.24, cy: 0.22, delay: 260,
    tone: { pitch: 329.6, ratio: 2.83 },
    outline: "M131.009 223.231C117.012 231.495 100.617 217.02 107.084 202.107L115.057 183.719C117.949 177.05 116.217 169.277 110.768 164.466L95.7445 151.201C83.5596 140.443 92.2604 120.377 108.442 121.919L128.393 123.82C135.629 124.509 142.487 120.46 145.379 113.791L153.352 95.4039C159.819 80.4907 181.591 82.5651 185.125 98.431L189.482 117.993C191.063 125.088 197.032 130.359 204.269 131.049L224.22 132.95C240.401 134.491 245.157 155.839 231.159 164.103L213.901 174.292C207.641 177.988 204.473 185.294 206.054 192.389L210.411 211.951C213.945 227.817 195.112 238.936 182.927 228.178L167.904 214.913C162.455 210.102 154.527 209.346 148.267 213.042L131.009 223.231Z",
  },
  {
    src: "/stars/star-pink-yellow.svg",
    size: 285, sx: 138, sy: 143, cx: 0.81, cy: 0.78, delay: 600,
    tone: { pitch: 440.0, ratio: 2.64 },
    outline: "M139.795 210.583C130.77 224.102 109.718 218.175 109.073 201.933L108.278 181.907C107.989 174.644 103.057 168.392 96.0594 166.422L76.7681 160.99C61.1217 156.584 60.2538 134.731 75.5015 129.098L94.3012 122.154C101.12 119.635 105.542 113.011 105.253 105.748L104.458 85.7221C103.813 69.4801 124.328 61.9016 134.397 74.6625L146.811 90.396C151.314 96.1028 158.98 98.2612 165.799 95.7422L184.598 88.7976C199.846 83.1651 213.393 100.335 204.368 113.854L193.241 130.522C189.205 136.568 189.521 144.526 194.024 150.232L206.438 165.966C216.507 178.727 204.364 196.917 188.717 192.511L169.426 187.079C162.429 185.109 154.959 187.869 150.923 193.915L139.795 210.583Z",
  },
  {
    src: "/stars/star-pink-blue.svg",
    size: 289, sx: 144, sy: 149, cx: 0.61, cy: 0.32, delay: 0,
    tone: { pitch: 392.0, ratio: 2.92 },
    outline: "M85.6698 179.149C69.4168 178.907 62.9692 158.008 76.2606 148.651L92.6482 137.114C98.5923 132.929 101.166 125.393 99.0228 118.447L93.1145 99.2961C88.3225 83.7637 106.206 71.1737 119.212 80.923L135.249 92.9434C141.066 97.3035 149.028 97.4222 154.972 93.2375L171.36 81.7005C184.651 72.3433 202.151 85.461 196.898 100.844L190.422 119.81C188.073 126.689 190.42 134.298 196.237 138.659L212.273 150.679C225.28 160.428 218.212 181.125 201.959 180.883L181.92 180.584C174.651 180.476 168.14 185.06 165.791 191.94L159.314 210.906C154.061 226.288 132.193 225.962 127.401 210.43L121.493 191.279C119.35 184.333 112.977 179.556 105.709 179.448L85.6698 179.149Z",
  },
  {
    src: "/stars/star-green-blue.svg",
    size: 242, sx: 117, sy: 120, cx: 0.7, cy: 0.88, delay: 130,
    tone: { pitch: 493.9, ratio: 2.57 },
    outline: "M53.7955 133.592C38.593 127.838 39.6342 105.993 55.315 101.711L74.6487 96.4326C81.6614 94.5179 86.6436 88.3054 86.9897 81.0443L87.9439 61.0257C88.7177 44.7893 109.816 39.0289 118.734 52.6192L129.728 69.3755C133.716 75.4533 141.164 78.2719 148.177 76.3572L167.511 71.0786C183.192 66.7973 195.19 85.083 185.02 97.7636L172.482 113.398C167.934 119.069 167.555 127.024 171.543 133.101L182.537 149.858C191.455 163.448 177.772 180.51 162.569 174.756L143.825 167.663C137.026 165.09 129.344 167.187 124.796 172.858L112.257 188.493C102.088 201.174 81.633 193.433 82.4069 177.196L83.361 157.178C83.7071 149.916 79.3383 143.258 72.5395 140.685L53.7955 133.592Z",
  },
];

/* ---------- shape ---------- */
const WALL = 20; // straight side wall height
const BEVEL = 10; // radius of the rounded bevel on the top and bottom edges
const HALF_T = WALL / 2 + BEVEL; // half the star's total thickness (40px thick overall)
const LAYER_GAP = 2 * HALF_T + 8; // z spacing between stacked stars
const LIFT = 220; // how far a grabbed star rises off the page
// Every star leans the same small amount so its thick side walls show (same angle → no overlaps).
const BASE_TILT_X = -0.27;
const BASE_TILT_Y = -0.2;

/* ---------- material ---------- */
const SIDE_SHADE = 0.26; // how much darker surfaces turned away from the light get
const EDGE_GLOW = 0.16; // light passing through the thin edges
const GRAIN = 0.32; // strength of the sugar-like grain

/* ------------------------------------------------------------------ */
/* Geometry: the SVG outline, extruded with straight walls and a       */
/* rounded bevel, with UVs mapping the SVG artwork onto the top face.  */
/* ------------------------------------------------------------------ */

function buildStarGeometry(outline: string, svgSize: number) {
  const parsed = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${outline}"/></svg>`);
  const shape2d = SVGLoader.createShapes(parsed.paths[0])[0];
  const raw = shape2d.extractPoints(12).shape;

  // Center on the outline's bounding box and flip y (SVG is y-down, 3D is y-up).
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of raw) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const ox = (minX + maxX) / 2;
  const oy = (minY + maxY) / 2;
  let pts = raw.map((p) => new THREE.Vector2(p.x - ox, -(p.y - oy)));
  if (THREE.ShapeUtils.isClockWise(pts)) pts = pts.reverse(); // top must face the viewer

  // Resample the outline evenly by length.
  const N = 220;
  const seg: number[] = [0];
  for (let i = 1; i <= pts.length; i++) seg.push(seg[i - 1] + pts[i % pts.length].distanceTo(pts[i - 1]));
  const total = seg[seg.length - 1];
  const B: THREE.Vector2[] = [];
  for (let k = 0, s = 0; k < N; k++) {
    const target = (k / N) * total;
    while (seg[s + 1] < target) s++;
    const a = pts[s], b = pts[(s + 1) % pts.length];
    B.push(a.clone().lerp(b, (target - seg[s]) / (seg[s + 1] - seg[s] || 1)));
  }
  const rOut = Math.max(...B.map((p) => p.length()));

  const edgeDist = (x: number, y: number) => {
    let best = Infinity;
    for (let k = 0; k < N; k++) {
      const a = B[k], b = B[(k + 1) % N];
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
    }
    return best;
  };

  // Rings from the center out to the outline, dense near the edge for a smooth bevel.
  // Points at the outline sample the artwork slightly inside it so the sides pick up the rim color.
  const M = 28;
  const flat: { x: number; y: number; d: number; u: number; v: number }[] = [];
  const addFlat = (x: number, y: number, d: number, sx: number, sy: number) =>
    flat.push({ x, y, d, u: (sx + ox) / svgSize, v: 1 - (oy - sy) / svgSize });
  addFlat(0, 0, edgeDist(0, 0), 0, 0);
  for (let j = 1; j <= M; j++) {
    const u = 1 - Math.pow(1 - j / M, 2.2);
    const us = Math.min(u, 0.955);
    for (let k = 0; k < N; k++) {
      const x = B[k].x * u, y = B[k].y * u;
      addFlat(x, y, j === M ? 0 : edgeDist(x, y), B[k].x * us, B[k].y * us);
    }
  }

  // Flat face, then a quarter-round bevel that meets a straight wall.
  const height = (d: number) => {
    const s = Math.min(1, d / BEVEL);
    return WALL / 2 + BEVEL * Math.sqrt(Math.max(0, 1 - (1 - s) * (1 - s)));
  };

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const top = (j: number, k: number) => (j === 0 ? 0 : 1 + (j - 1) * N + (k % N));
  for (const p of flat) {
    pos.push(p.x, p.y, height(p.d));
    uv.push(p.u, p.v);
  }
  const bottomStart = pos.length / 3;
  for (const p of flat) {
    pos.push(p.x, p.y, -height(p.d));
    uv.push(p.u, p.v);
  }
  const bot = (j: number, k: number) => bottomStart + top(j, k);

  for (let k = 0; k < N; k++) {
    idx.push(top(0, 0), top(1, k), top(1, k + 1));
    idx.push(bot(0, 0), bot(1, k + 1), bot(1, k));
    for (let j = 1; j < M; j++) {
      idx.push(top(j, k), top(j + 1, k), top(j + 1, k + 1), top(j, k), top(j + 1, k + 1), top(j, k + 1));
      idx.push(bot(j, k), bot(j + 1, k + 1), bot(j + 1, k), bot(j, k), bot(j, k + 1), bot(j + 1, k + 1));
    }
    // side wall
    idx.push(top(M, k), bot(M, k), bot(M, k + 1), top(M, k), bot(M, k + 1), top(M, k + 1));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, rOut };
}

/* Rasterize an SVG (with all its blurs and inner shadows) into a texture. */
function loadSvgTexture(src: string, size: number, maxAnisotropy: number) {
  return new Promise<THREE.CanvasTexture>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = size * 3;
      const g = c.getContext("2d")!;
      // Some fills are semi-transparent; composite them over white, as they appear on the page.
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAnisotropy;
      resolve(tex);
    };
    img.onerror = reject;
    img.src = src;
  });
}

/* Fine sugar-like grain as a tiling normal map. It's in the star's own
   texture space, so the grain stays put as the star tilts and turns. */
function makeGrainNormalMap() {
  const S = 256;
  const h = new Float32Array(S * S);
  for (let i = 0; i < h.length; i++) h[i] = Math.random();
  // soften to rounded "crystals" a couple of texels wide
  const soft = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let sum = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      sum += h[((y + oy + S) % S) * S + ((x + ox + S) % S)];
    }
    soft[y * S + x] = sum / 9;
  }
  const data = new Uint8Array(S * S * 4);
  const k = 6;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (soft[y * S + ((x + 1) % S)] - soft[y * S + ((x - 1 + S) % S)]) * k;
    const dy = (soft[((y + 1) % S) * S + x] - soft[((y - 1 + S) % S) * S + x]) * k;
    const len = Math.hypot(dx, dy, 1);
    const o = (y * S + x) * 4;
    data[o] = ((-dx / len) * 0.5 + 0.5) * 255;
    data[o + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
    data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
    data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 2.4);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/* Frosted resin: matte and velvety (sheen, no clearcoat), sugar grain,
   directional shading that follows the star as it rotates, and a little
   light passing through the thin edges. */
function buildResinMaterial(grain: THREE.Texture, keyDir: THREE.Vector3) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    roughness: 0.62,
    metalness: 0,
    specularIntensity: 0.4,
    sheen: 1,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0.55, 0.55, 0.55),
    normalMap: grain,
    normalScale: new THREE.Vector2(GRAIN, GRAIN),
    envMapIntensity: 0.45,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uKeyDir = { value: keyDir };
    shader.fragmentShader =
      "uniform vec3 uKeyDir;\n" +
      shader.fragmentShader.replace(
        "vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;",
        `// The camera never rotates, so view space shares the world's axes.
        float facing = clamp(normalize(vNormal).z, 0.0, 1.0);
        float ndl = dot(normal, uKeyDir);
        float wrapLight = clamp((ndl + 0.45) / 1.45, 0.0, 1.0); // soft wrap, like light inside resin
        vec3 base = diffuseColor.rgb * mix(1.0 - ${SIDE_SHADE.toFixed(3)}, 1.0, wrapLight);
        // light passing through the thin, rounded edges picks up the color
        float edge = 1.0 - facing;
        base += pow(diffuseColor.rgb, vec3(1.8)) * ${EDGE_GLOW.toFixed(3)} * edge;
        // frosted veil, a touch stronger where the surface turns away
        base = mix(base, vec3(0.975, 0.98, 0.985), 0.04 + 0.12 * edge * edge);
        // keep reflections soft and mostly on the bevel
        vec3 outgoingLight = base + totalSpecular * mix(0.9, 0.25, facing);`
      );
  };
  return mat;
}

/* ------------------------------------------------------------------ */
/* Physics                                                             */
/* ------------------------------------------------------------------ */

type Body = {
  mode: "wait" | "fall" | "drag" | "free";
  startAt: number;
  px: number; // offset from home, page px (y down)
  py: number;
  vx: number;
  vy: number;
  dy: number; // falling offset (negative = above)
  vdy: number;
  s: number; // stretch (+) / squash (-)
  vs: number;
  phi: number; // stretch direction (radians, page space)
  rz: number;
  vrz: number;
  rx: number;
  vrx: number;
  ry: number;
  vry: number;
  lift: number;
  vlift: number;
  layer: number;
};

const GRAVITY = 3200;
const RESTITUTION = 0.32;

const spring = (x: number, v: number, target: number, k: number, c: number, dt: number) => {
  const nv = v + (-k * (x - target) - c * v) * dt;
  return [x + nv * dt, nv] as const;
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function JellyStars() {
  const anchorRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fallbackRefs = useRef<(HTMLImageElement | null)[]>([]);
  const muted = useSyncExternalStore(muteStore.subscribe, muteStore.get, muteStore.getServer);

  useEffect(() => {
    const anchor = anchorRef.current;
    const canvas = canvasRef.current;
    if (!anchor || !canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      fallbackRefs.current.forEach((img) => img && (img.style.visibility = "visible"));
      return;
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.NoToneMapping; // keep the SVG colors true
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    // Orthographic camera: 1 world unit = 1 CSS pixel. World y = -page y.
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 2000);
    camera.position.z = 1000;

    scene.add(new THREE.HemisphereLight("#ffffff", "#eef2f8", 0.6));
    const KEY_DIR = new THREE.Vector3(-0.22, 0.3, 0.93).normalize(); // light from the upper left
    const key = new THREE.DirectionalLight("#fffaf3", 1.4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 16;
    key.shadow.blurSamples = 24;
    key.shadow.bias = -0.0004;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 3000;
    scene.add(key, key.target);
    // The shadow-casting light sits a bit more head-on so shadows stay close and soft.
    const SHADOW_DIR = new THREE.Vector3(-0.12, 0.17, 1).normalize();

    // Invisible "page" that only shows the stars' soft shadows.
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShadowMaterial({ opacity: 0.08, color: "#33402f" })
    );
    shadowPlane.position.z = -HALF_T - 24;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    const grain = makeGrainNormalMap();
    const disposables: { dispose: () => void }[] = [
      envTex, pmrem, grain, shadowPlane.geometry, shadowPlane.material as THREE.Material,
    ];
    let disposed = false;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // outer (position + tilt) → stretch frame → mesh (spin)
    const stars = STARS.map((cfg, i) => {
      const { geo, rOut } = buildStarGeometry(cfg.outline, cfg.size);
      const mat = buildResinMaterial(grain, KEY_DIR);
      disposables.push(geo, mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.userData.index = i;
      mesh.visible = false; // until its artwork has loaded
      loadSvgTexture(cfg.src, cfg.size, maxAniso).then((tex) => {
        if (disposed) return tex.dispose();
        disposables.push(tex);
        mat.map = tex;
        mat.needsUpdate = true;
        mesh.visible = true;
      });
      const stretch = new THREE.Group();
      const outer = new THREE.Group();
      stretch.add(mesh);
      outer.add(stretch);
      scene.add(outer);
      return { outer, stretch, mesh, radius: rOut * 0.62 };
    });
    const meshes = stars.map((s) => s.mesh);

    const t0 = performance.now();
    const bodies: Body[] = STARS.map((cfg, i) => ({
      mode: "free", // stars rest in place; they dissolve in/out with scroll instead of dropping
      startAt: t0,
      px: 0, py: 0, vx: 0, vy: 0,
      dy: 0,
      vdy: 0,
      s: 0, vs: 0, phi: Math.PI / 2,
      rz: 0, vrz: 0, rx: 0, vrx: 0, ry: 0, vry: 0,
      lift: 0, vlift: 0,
      layer: i,
    }));

    /* ---------- sizing & positions ---------- */
    let vw = 0, vh = 0;
    const resize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      renderer.setSize(vw, vh, false);
      camera.left = -vw / 2;
      camera.right = vw / 2;
      camera.top = vh / 2;
      camera.bottom = -vh / 2;
      camera.updateProjectionMatrix();
      const sc = key.shadow.camera;
      sc.left = -vw / 2 - 300;
      sc.right = vw / 2 + 300;
      sc.top = vh / 2 + 300;
      sc.bottom = -vh / 2 - 300;
      sc.updateProjectionMatrix();
      shadowPlane.scale.set(vw + 1200, vh + 1200, 1);
    };
    resize();
    window.addEventListener("resize", resize);

    const homeOf = (i: number) => {
      const r = anchor.getBoundingClientRect();
      return {
        x: r.left + window.scrollX + STARS[i].cx * r.width,
        y: r.top + window.scrollY + STARS[i].cy * r.height,
      };
    };
    // current star center in page coordinates
    const centerOf = (i: number) => {
      const h = homeOf(i);
      const b = bodies[i];
      return { x: h.x + b.px, y: h.y + b.py + b.dy };
    };
    const panOf = (i: number) => ((centerOf(i).x - window.scrollX) / Math.max(1, vw)) * 2 - 1;

    /* ---------- dissolve in/out with scroll ---------- */
    // Visibility follows how far the stars' area has scrolled into view,
    // eased with damping so it never pops. Scrolling back up fades them out.
    let vis = 0;
    let shownOpacity = -1;
    const visTarget = () => {
      const r = anchor.getBoundingClientRect();
      const x = (window.innerHeight - r.top) / Math.max(1, r.height * 0.8);
      const c = Math.min(1, Math.max(0, x));
      return c * c * (3 - 2 * c);
    };
    vis = visTarget();

    /* ---------- star-to-star contact ---------- */
    const touching = STARS.map(() => STARS.map(() => false));
    const overlaps = (a: number, b: number) => {
      const ca = centerOf(a), cb = centerOf(b);
      return Math.hypot(ca.x - cb.x, ca.y - cb.y) < stars[a].radius + stars[b].radius;
    };
    for (let a = 0; a < STARS.length; a++) for (let b = a + 1; b < STARS.length; b++) {
      touching[a][b] = touching[b][a] = overlaps(a, b);
    }

    /* ---------- picking, hover & drag ---------- */
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const pick = (clientX: number, clientY: number) => {
      ndc.set((clientX / vw) * 2 - 1, -(clientY / vh) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObjects(meshes.filter((m) => m.visible), false)[0];
      return hit ? (hit.object.userData.index as number) : -1;
    };

    let hovered = -1;
    let pointer = { x: 0, y: 0 }; // page coords

    let drag: {
      i: number;
      grabX: number;
      grabY: number;
      pageX: number;
      pageY: number;
      downX: number;
      downY: number;
      downAt: number;
      moved: boolean;
      pointerId: number;
      friction: ReturnType<typeof startFriction>;
    } | null = null;

    const setCursor = (c: string) => {
      document.documentElement.style.cursor = c;
    };

    const bringToFront = (i: number) => {
      bodies[i].layer = Math.max(...bodies.map((b) => b.layer)) + 1;
      [...bodies].sort((a, b) => a.layer - b.layer).forEach((b, n) => (b.layer = n));
    };

    const onPointerDown = (e: PointerEvent) => {
      enableAudio(); // a deliberate click/tap unlocks sound
      if (e.button !== 0) return;
      if ((e.target as Element | null)?.closest?.("a, button, summary, input, textarea")) return;
      const i = pick(e.clientX, e.clientY);
      if (i < 0) return;
      e.preventDefault();
      const b = bodies[i];
      const home = homeOf(i);
      const pageX = e.clientX + window.scrollX;
      const pageY = e.clientY + window.scrollY;
      b.py += b.dy;
      b.dy = 0;
      b.vdy = 0;
      b.vx = b.vy = 0;
      b.mode = "drag";
      bringToFront(i);
      b.vs -= 1.2; // gives a little under your finger
      playTap(STARS[i].tone, panOf(i));
      drag = {
        i,
        grabX: pageX - (home.x + b.px),
        grabY: pageY - (home.y + b.py),
        pageX, pageY,
        downX: e.clientX, downY: e.clientY,
        downAt: performance.now(),
        moved: false,
        pointerId: e.pointerId,
        friction: startFriction(STARS[i].tone, panOf(i)),
      };
      setCursor("grabbing");
    };

    const onPointerMove = (e: PointerEvent) => {
      pointer = { x: e.clientX + window.scrollX, y: e.clientY + window.scrollY };
      if (drag && e.pointerId === drag.pointerId) {
        drag.pageX = pointer.x;
        drag.pageY = pointer.y;
        if (Math.hypot(e.clientX - drag.downX, e.clientY - drag.downY) > 5) drag.moved = true;
        return;
      }
      if (e.pointerType !== "mouse") return;
      const i = pick(e.clientX, e.clientY);
      if (i !== hovered && i >= 0) playHover(STARS[i].tone, panOf(i));
      hovered = i;
      setCursor(i >= 0 ? "grab" : "");
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const { i, moved, downAt, friction } = drag;
      const b = bodies[i];
      friction?.stop();
      drag = null;
      hovered = e.pointerType === "mouse" ? pick(e.clientX, e.clientY) : -1;
      setCursor(hovered >= 0 ? "grab" : "");

      if (!moved && performance.now() - downAt < 300) {
        // A tap: hop up and settle back down.
        b.mode = "fall";
        b.vdy = -(620 + Math.random() * 180);
        b.dy = -0.01;
        b.vs += 1.4;
        b.vrz += (Math.random() < 0.5 ? -1 : 1) * 2.5;
        return;
      }
      b.mode = "free";
      const speed = Math.hypot(b.vx, b.vy);
      b.vs -= 1.6 + Math.min(2, speed * 0.0015);
      b.vrz += (Math.random() < 0.5 ? -1 : 1) * (1 + speed * 0.0015);
      playRelease(STARS[i].tone, panOf(i), 0.5 + speed / 2000);
    };

    const onTouch = (e: TouchEvent) => {
      if (drag) e.preventDefault(); // don't scroll the page while dragging a star
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("touchstart", onTouch, { passive: false });
    window.addEventListener("touchmove", onTouch, { passive: false });
    window.addEventListener("keydown", enableAudio);

    /* ---------- animation loop ---------- */
    let raf = 0;
    let last = performance.now();

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.033, (t - last) / 1000);
      last = t;

      bodies.forEach((b, i) => {
        if (b.mode === "wait") {
          if (t >= b.startAt) b.mode = "fall";
          else return;
        }

        let stretchTarget = 0;
        let tiltX = 0;
        let tiltY = 0;

        if (b.mode === "fall") {
          b.vdy += GRAVITY * dt;
          b.dy += b.vdy * dt;
          b.phi = Math.PI / 2;
          if (b.dy < 0) stretchTarget = Math.min(0.06, Math.abs(b.vdy) * 0.00003);
          if (b.dy >= 0 && b.vdy > 0) {
            const impact = b.vdy;
            b.dy = 0;
            if (impact > 260) {
              b.vdy = -impact * RESTITUTION;
              b.vs -= impact * 0.003;
              b.vrz += (Math.random() < 0.5 ? -1 : 1) * impact * 0.00015;
              b.vrx += impact * 0.001;
              playRelease(STARS[i].tone, panOf(i), impact / 2000);
            } else {
              b.vdy = 0;
              b.vs -= impact * 0.002;
              b.mode = "free";
            }
          }
        } else if (b.mode === "drag" && drag && drag.i === i) {
          const home = homeOf(i);
          const tx = drag.pageX - drag.grabX - home.x;
          const ty = drag.pageY - drag.grabY - home.y;
          [b.px, b.vx] = spring(b.px, b.vx, tx, 260, 20, dt);
          [b.py, b.vy] = spring(b.py, b.vy, ty, 260, 20, dt);
          const speed = Math.hypot(b.vx, b.vy);
          if (speed > 40) b.phi = Math.atan2(b.vy, b.vx);
          stretchTarget = Math.min(0.14, speed * 0.0001);
          tiltX = THREE.MathUtils.clamp(b.vy * 0.0006, -0.5, 0.5);
          tiltY = THREE.MathUtils.clamp(b.vx * 0.0006, -0.5, 0.5);
          drag.friction?.update(speed, panOf(i));
        } else {
          const f = Math.exp(-8 * dt);
          b.vx *= f;
          b.vy *= f;
          b.px += b.vx * dt;
          b.py += b.vy * dt;
        }

        // Hovered star leans gently toward the cursor so its depth shows.
        if (i === hovered && b.mode !== "drag") {
          const c = centerOf(i);
          const r = stars[i].radius * 1.6;
          tiltX += THREE.MathUtils.clamp((pointer.y - c.y) / r, -1, 1) * 0.28;
          tiltY += THREE.MathUtils.clamp((pointer.x - c.x) / r, -1, 1) * -0.28;
        }

        if (!reduced) {
          tiltX += Math.sin(t * 0.0007 + i * 1.7) * 0.06;
          tiltY += Math.cos(t * 0.0006 + i * 2.3) * 0.08;
        }

        [b.s, b.vs] = spring(b.s, b.vs, stretchTarget, 480, 10, dt);
        b.s = THREE.MathUtils.clamp(b.s, -0.25, 0.2);
        [b.rz, b.vrz] = spring(b.rz, b.vrz, 0, 240, 8, dt);
        [b.rx, b.vrx] = spring(b.rx, b.vrx, tiltX, 120, 10, dt);
        [b.ry, b.vry] = spring(b.ry, b.vry, tiltY, 120, 10, dt);
        [b.lift, b.vlift] = spring(b.lift, b.vlift, b.mode === "drag" ? LIFT : 0, 160, 16, dt);
      });

      // Star-to-star contact: a soft clink and a gentle nudge when one moves into another.
      for (let a = 0; a < STARS.length; a++) for (let c = a + 1; c < STARS.length; c++) {
        const now = overlaps(a, c);
        if (now && !touching[a][c]) {
          const moving = [a, c].filter((n) => {
            const bn = bodies[n];
            return bn.mode === "drag" || (bn.mode === "free" && Math.hypot(bn.vx, bn.vy) > 60);
          });
          if (moving.length) {
            const mover = moving[0];
            const other = mover === a ? c : a;
            const bm = bodies[mover], bo = bodies[other];
            const speed = Math.hypot(bm.vx, bm.vy);
            const pa = centerOf(mover), po = centerOf(other);
            const d = Math.max(1, Math.hypot(po.x - pa.x, po.y - pa.y));
            if (bo.mode === "free") {
              const push = Math.min(260, 60 + speed * 0.25);
              bo.vx += ((po.x - pa.x) / d) * push;
              bo.vy += ((po.y - pa.y) / d) * push;
            }
            bo.vs -= 0.9;
            bo.vrz += (Math.random() < 0.5 ? -1 : 1) * 1.2;
            playContact(STARS[a].tone, STARS[c].tone, (panOf(a) + panOf(c)) / 2, 0.35 + speed / 1600);
          }
        }
        touching[a][c] = touching[c][a] = now;
      }

      // Ease visibility toward the scroll position and dissolve the canvas.
      vis += (visTarget() - vis) * (1 - Math.exp(-dt * 4));
      const op = Math.round(vis * 1000) / 1000;
      if (op !== shownOpacity) {
        canvas.style.opacity = String(op);
        shownOpacity = op;
      }
      const grow = 0.92 + 0.08 * vis; // a slight settle as they appear

      // Apply to the 3D objects.
      bodies.forEach((b, i) => {
        const home = homeOf(i);
        const { outer, stretch, mesh } = stars[i];
        outer.position.set(home.x + b.px, -(home.y + b.py + b.dy), b.layer * LAYER_GAP + b.lift);
        outer.rotation.set(BASE_TILT_X + b.rx, BASE_TILT_Y + b.ry, 0);
        const ang = -b.phi;
        stretch.rotation.z = ang;
        stretch.scale.set((1 + b.s) * grow, (1 - b.s * 0.6) * grow, (1 - b.s * 0.3) * grow);
        mesh.rotation.z = -ang + b.rz;
      });

      // Follow the page scroll.
      camera.position.set(window.scrollX + vw / 2, -(window.scrollY + vh / 2), 1000);
      shadowPlane.position.x = camera.position.x;
      shadowPlane.position.y = camera.position.y;
      key.target.position.set(camera.position.x, camera.position.y, 0);
      key.position.copy(key.target.position).addScaledVector(SHADOW_DIR, 1200);

      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      drag?.friction?.stop();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("keydown", enableAudio);
      setCursor("");
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, []);

  return (
    <>
      {/* Reserves the stars' spot in the layout; the 3D stars are drawn on the canvas. */}
      <div ref={anchorRef} className="absolute inset-0" aria-hidden>
        {STARS.map((cfg, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- flat fallback when WebGL is unavailable
          <img
            key={cfg.src}
            ref={(el) => {
              fallbackRefs.current[i] = el;
            }}
            src={cfg.src}
            alt=""
            width={cfg.size}
            height={cfg.size}
            className="pointer-events-none absolute max-w-none select-none"
            style={{
              left: `calc(${cfg.cx * 100}% - ${cfg.sx}px)`,
              top: `calc(${cfg.cy * 100}% - ${cfg.sy}px)`,
              visibility: "hidden",
            }}
          />
        ))}
      </div>
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-10 h-screen w-screen" aria-hidden />

      {/* Discreet sound toggle */}
      <button
        type="button"
        onClick={() => {
          enableAudio();
          setMuted(!muted);
        }}
        aria-pressed={!muted}
        aria-label={muted ? "Turn star sounds on" : "Turn star sounds off"}
        title={muted ? "Sound off" : "Sound on"}
        className="fixed right-5 bottom-5 z-40 flex h-9 w-9 items-center justify-center rounded-full text-foreground/45 transition-colors hover:bg-black/[.04] hover:text-foreground/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/40"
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
