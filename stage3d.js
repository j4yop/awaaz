/* AWAAZ — stylised low-poly 3D cutscenes.
 *
 * Optional cinematic layer around the (unchanged) 2D game:
 *   intro          — chai stall, queue, three sips, QR scan, "Payment Successful", silent soundbox, title.
 *   sip            — genuine payment served: happy customer, three sips.
 *   caught         — fake caught ("Not received"): scammer bolts, police jeep skids in, arrest.
 *   served_fake    — wrong: fake served, scammer runs off with chai, money lost.
 *   rejected_genuine — wrong: honest customer turned away.
 *
 * Three.js r160 is vendored locally (vendor/three.module.min.js, MIT) and lazy-loaded only
 * when a cutscene actually plays. No WebGL, no network, reduced motion or a failed import all
 * resolve to "not played" so the game and Proof Checker stay fully usable.
 *
 * The module only reads what the caller passes in (outcome kind, amount, label); it never
 * decides verdicts, touches the engine, or makes claims different from the 2D UI.
 */

const PREF_KEY = "awaaz3d.cutscenes";
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

let threePromise = null;
let active = null;
let supportCache = null;

/* ---------------------------------------------------------------- prefs / capability */

function prefersReduced() {
  try {
    return window.matchMedia(REDUCED_QUERY).matches;
  } catch {
    return false;
  }
}

export function cutscenesSupported() {
  if (supportCache !== null) return supportCache;
  try {
    const c = document.createElement("canvas");
    const gl = window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"));
    supportCache = !!gl;
    // Free the probe context straight away so it never counts against the browser's limit.
    try {
      const lose = gl && gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
    } catch {}
  } catch {
    supportCache = false;
  }
  return supportCache;
}

export function cutscenesEnabled() {
  try {
    const v = localStorage.getItem(PREF_KEY);
    if (v === "1") return true;
    if (v === "0") return false;
  } catch {}
  return !prefersReduced();
}

export function setCutscenesEnabled(on) {
  try {
    localStorage.setItem(PREF_KEY, on ? "1" : "0");
  } catch {}
}

/** Auto-play path: WebGL + user preference + not reduced motion. */
export function cutsceneAutoOn() {
  return cutscenesSupported() && cutscenesEnabled() && !prefersReduced();
}

export function isActive() {
  return !!active;
}

export function skipActive() {
  if (active) active.skip();
}

function loadThree() {
  if (!threePromise) {
    threePromise = import("./vendor/three.module.min.js").catch((e) => {
      threePromise = null;
      throw e;
    });
  }
  return threePromise;
}

/* ---------------------------------------------------------------- small math helpers */

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeIn = (t) => Math.pow(clamp01(t), 2);
const span = (t, a, b) => clamp01((t - a) / (b - a));
/** 0→1 raise, hold, 1→0 lower inside a single sip cycle u∈[0,1). */
function sipLift(u) {
  if (u < 0.22) return smooth(u / 0.22);
  if (u < 0.58) return 1;
  if (u < 0.86) return 1 - smooth((u - 0.58) / 0.28);
  return 0;
}

/* ---------------------------------------------------------------- canvas textures */

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rrect(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

/** A deterministic, QR-looking pattern (not a real code — never claims to be scannable). */
function drawQR(g, x, y, size, seed = 7) {
  const n = 21;
  const c = size / n;
  g.fillStyle = "#ffffff";
  g.fillRect(x, y, size, size);
  g.fillStyle = "#0c1f16";
  const finder = (fx, fy) => {
    g.fillRect(x + fx * c, y + fy * c, 7 * c, 7 * c);
    g.fillStyle = "#ffffff";
    g.fillRect(x + (fx + 1) * c, y + (fy + 1) * c, 5 * c, 5 * c);
    g.fillStyle = "#0c1f16";
    g.fillRect(x + (fx + 2) * c, y + (fy + 2) * c, 3 * c, 3 * c);
  };
  const inFinder = (r, cc) => (r < 8 && cc < 8) || (r < 8 && cc > n - 9) || (r > n - 9 && cc < 8);
  for (let r = 0; r < n; r++) {
    for (let cc = 0; cc < n; cc++) {
      if (inFinder(r, cc)) continue;
      const v = Math.sin((r + 1) * 12.9898 + (cc + 1) * 78.233 + seed * 37.719) * 43758.5453;
      if (v - Math.floor(v) > 0.52) g.fillRect(x + cc * c, y + r * c, c + 0.4, c + 0.4);
    }
  }
  finder(0, 0);
  finder(n - 7, 0);
  finder(0, n - 7);
  // alignment square
  g.fillStyle = "#0c1f16";
  g.fillRect(x + 14 * c, y + 14 * c, 5 * c, 5 * c);
  g.fillStyle = "#ffffff";
  g.fillRect(x + 15 * c, y + 15 * c, 3 * c, 3 * c);
  g.fillStyle = "#0c1f16";
  g.fillRect(x + 16 * c, y + 16 * c, 1 * c, 1 * c);
}

/** Draws the phone screen. mode: "scan" | "paid". Returns nothing; caller flags texture. */
function drawPhone(g, w, h, mode, amount, scanP) {
  if (mode === "paid") {
    g.fillStyle = "#f2f8f1";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#0f5132";
    g.fillRect(0, 0, w, 104);
    g.fillStyle = "#f4ecdc";
    g.font = '600 22px "IBM Plex Mono", monospace';
    g.textAlign = "left";
    g.fillText("UPI  ·  AWAAZ CHAI", 24, 44);
    g.fillStyle = "#ffd27a";
    g.font = '500 18px "IBM Plex Mono", monospace';
    g.fillText("PAYMENT RECEIPT", 24, 78);
    // tick
    g.beginPath();
    g.arc(w / 2, 210, 66, 0, Math.PI * 2);
    g.fillStyle = "#dff4e5";
    g.fill();
    g.strokeStyle = "#16a34a";
    g.lineWidth = 10;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(w / 2 - 28, 212);
    g.lineTo(w / 2 - 7, 234);
    g.lineTo(w / 2 + 32, 188);
    g.stroke();
    g.fillStyle = "#123c2a";
    g.textAlign = "center";
    g.font = '800 34px Fraunces, Georgia, serif';
    g.fillText("Payment", w / 2, 330);
    g.fillText("Successful", w / 2, 368);
    g.font = '800 54px Inter, sans-serif';
    g.fillStyle = "#0f5132";
    g.fillText(`₹${amount}`, w / 2, 444);
    g.font = '500 19px Inter, sans-serif';
    g.fillStyle = "#41544b";
    g.fillText("Paid to AWAAZ CHAI STALL", w / 2, 486);
    g.fillText("awaazchai@upi", w / 2, 512);
    g.fillStyle = "#7a8c82";
    g.font = '500 16px "IBM Plex Mono", monospace';
    g.fillText("UPI Ref 8821 4470 9912", w / 2, 556);
    g.fillText("23 Dec 2026, 9:14 AM", w / 2, 580);
    g.fillStyle = "#16a34a";
    rrect(g, 44, 604, w - 88, 24, 12);
    g.fill();
    return;
  }
  // scanner
  g.fillStyle = "#0c1411";
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#b9d7c5";
  g.font = '600 17px "IBM Plex Mono", monospace';
  g.textAlign = "center";
  g.fillText("AWAAZ CHAI · SCAN & PAY", w / 2, 46);
  g.fillStyle = "#f4ecdc";
  g.font = '700 30px Fraunces, Georgia, serif';
  g.fillText("Scan the QR", w / 2, 92);
  const qs = 226;
  const qx = (w - qs) / 2;
  const qy = 126;
  // viewfinder frame + QR with a soft dim over it
  g.save();
  g.shadowColor = "rgba(90, 255, 170, .45)";
  g.shadowBlur = 26;
  g.fillStyle = "#ffffff";
  rrect(g, qx - 12, qy - 12, qs + 24, qs + 24, 18);
  g.fill();
  g.restore();
  drawQR(g, qx, qy, qs, 11);
  g.fillStyle = "rgba(8, 18, 13, .28)";
  g.fillRect(qx, qy, qs, qs);
  // green scan line
  const ly = qy + scanP * qs;
  const gr = g.createLinearGradient(0, ly - 24, 0, ly + 4);
  gr.addColorStop(0, "rgba(84, 255, 166, 0)");
  gr.addColorStop(1, "rgba(84, 255, 166, .85)");
  g.fillStyle = gr;
  g.fillRect(qx, ly - 24, qs, 28);
  g.fillStyle = "#7dffb8";
  g.fillRect(qx, ly, qs, 3);
  // corner brackets
  g.strokeStyle = "#7dffb8";
  g.lineWidth = 6;
  g.lineCap = "round";
  const b = 26;
  const corners = [
    [qx - 20, qy - 20, 1, 1],
    [qx + qs + 20, qy - 20, -1, 1],
    [qx - 20, qy + qs + 20, 1, -1],
    [qx + qs + 20, qy + qs + 20, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    g.beginPath();
    g.moveTo(cx + sx * b, cy);
    g.lineTo(cx, cy);
    g.lineTo(cx, cy + sy * b);
    g.stroke();
  }
  g.fillStyle = "#f4ecdc";
  g.font = '700 26px Inter, sans-serif';
  g.textAlign = "center";
  g.fillText(`Paying ₹${amount}`, w / 2, qy + qs + 86);
  g.fillStyle = "#88a696";
  g.font = '500 17px Inter, sans-serif';
  g.fillText("awaazchai@upi", w / 2, qy + qs + 116);
}

function ctex(THREE, w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeTextures(THREE) {
  const sky = ctex(THREE, 32, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#6f9dab");
    gr.addColorStop(0.36, "#c9d7bd");
    gr.addColorStop(0.58, "#f6d49b");
    gr.addColorStop(0.8, "#f3b877");
    gr.addColorStop(1, "#e39a5d");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });

  const ground = ctex(THREE, 512, 512, (g, w, h) => {
    g.fillStyle = "#b88c62";
    g.fillRect(0, 0, w, h);
    const r = rng(41);
    for (let i = 0; i < 7; i++) {
      g.fillStyle = `rgba(84, 54, 34, ${0.04 + r() * 0.05})`;
      g.beginPath();
      g.ellipse(r() * w, r() * h, 40 + r() * 90, 18 + r() * 40, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 1500; i++) {
      const dark = r() > 0.45;
      g.fillStyle = dark ? `rgba(64, 42, 26, ${0.05 + r() * 0.14})` : `rgba(255, 232, 196, ${0.05 + r() * 0.16})`;
      const s = 1 + r() * 3.4;
      g.fillRect(r() * w, r() * h, s, s * (0.5 + r()));
    }
  });
  ground.wrapS = ground.wrapT = THREE.RepeatWrapping;
  ground.repeat.set(9, 7);
  ground.anisotropy = 4;

  const canopy = ctex(THREE, 512, 128, (g, w, h) => {
    const n = 8;
    const sw = w / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? "#f2e6cc" : "#0f5135";
      g.fillRect(i * sw, 0, sw + 1, h);
      g.fillStyle = i % 2 ? "rgba(120, 94, 55, .22)" : "rgba(0, 0, 0, .22)";
      g.fillRect(i * sw, 0, 5, h);
    }
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "rgba(255, 236, 190, .12)");
    gr.addColorStop(1, "rgba(20, 12, 4, .28)");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
  canopy.wrapS = THREE.RepeatWrapping;
  canopy.repeat.set(1, 1);

  const sign = ctex(THREE, 1024, 164, (g, w, h) => {
    g.fillStyle = "#0b3a26";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#d6ae64";
    g.lineWidth = 4;
    rrect(g, 9, 9, w - 18, h - 18, 14);
    g.stroke();
    g.textBaseline = "alphabetic";
    // Left block: AWAAZ CHAI, sized to fit in 560px whatever font actually rendered.
    let size = 86;
    g.font = `800 ${size}px Fraunces, Georgia, "Times New Roman", serif`;
    let w1 = g.measureText("AWAAZ").width;
    let w2 = g.measureText("CHAI").width;
    const fit = Math.min(1, 560 / (w1 + 16 + w2));
    if (fit < 1) {
      size = Math.floor(size * fit);
      g.font = `800 ${size}px Fraunces, Georgia, "Times New Roman", serif`;
      w1 = g.measureText("AWAAZ").width;
    }
    g.fillStyle = "#f6eedc";
    g.fillText("AWAAZ", 40, 116);
    g.fillStyle = "#f5b54d";
    g.fillText("CHAI", 40 + w1 + 16, 116);
    // Right block: tagline + price line, kept clear of the wordmark.
    g.textAlign = "right";
    g.fillStyle = "#f6eedc";
    g.font = '600 31px Fraunces, Georgia, "Times New Roman", serif';
    g.fillText("awaaz aayi? phir chai.", w - 40, 82);
    g.fillStyle = "#f5b54d";
    g.font = '500 17px "IBM Plex Mono", ui-monospace, monospace';
    g.fillText("CHAI · KULHAD · ₹10", w - 40, 122);
  });

  const menu = ctex(THREE, 512, 380, (g, w, h) => {
    g.fillStyle = "#14382a";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#e7dcc2";
    g.lineWidth = 4;
    rrect(g, 10, 10, w - 20, h - 20, 14);
    g.stroke();
    g.textAlign = "left";
    g.fillStyle = "#e2bb77";
    g.font = '600 21px "IBM Plex Mono", monospace';
    g.fillText("AWAAZ CHAI · MENU", 36, 56);
    g.fillStyle = "#f4ecdc";
    g.font = '800 76px Fraunces, Georgia, serif';
    g.fillText("Chai", 34, 142);
    g.fillStyle = "#f4ecdc";
    g.font = '800 64px Fraunces, Georgia, serif';
    g.textAlign = "right";
    g.fillText("₹10", w - 36, 142);
    g.textAlign = "left";
    g.strokeStyle = "rgba(231, 220, 194, .35)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(36, 170);
    g.lineTo(w - 36, 170);
    g.stroke();
    g.fillStyle = "#f4ecdc";
    g.font = '700 44px Fraunces, Georgia, serif';
    g.fillText("Kulhad", 36, 234);
    g.textAlign = "right";
    g.fillText("₹15", w - 36, 234);
    g.textAlign = "left";
    g.fillStyle = "#e2bb77";
    g.font = '600 27px Inter, sans-serif';
    g.fillText("Extra elaichi  ₹5", 36, 286);
    g.fillStyle = "rgba(244, 236, 220, .7)";
    g.font = '500 21px "IBM Plex Mono", monospace';
    g.fillText("awaazchai@upi", 36, 334);
  });

  const qr = ctex(THREE, 320, 420, (g, w, h) => {
    g.fillStyle = "#fbf8f0";
    rrect(g, 0, 0, w, h, 24);
    g.fill();
    g.fillStyle = "#0f5135";
    rrect(g, 18, 18, w - 36, 62, 14);
    g.fill();
    g.fillStyle = "#f6eedc";
    g.font = '700 24px "IBM Plex Mono", monospace';
    g.textAlign = "center";
    g.fillText("SCAN & PAY", w / 2, 58);
    drawQR(g, 48, 102, 224, 5);
    g.fillStyle = "#153a2a";
    g.font = '600 22px Inter, sans-serif';
    g.fillText("awaazchai@upi", w / 2, 372);
    g.fillStyle = "#7b8c82";
    g.font = '500 15px "IBM Plex Mono", monospace';
    g.fillText("AWAAZ CHAI STALL", w / 2, 398);
  });

  const steam = ctex(THREE, 96, 96, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, "rgba(255, 250, 240, .85)");
    gr.addColorStop(0.45, "rgba(255, 246, 230, .38)");
    gr.addColorStop(1, "rgba(255, 246, 230, 0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });

  const glow = ctex(THREE, 128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, "rgba(255, 236, 190, .95)");
    gr.addColorStop(0.32, "rgba(255, 196, 110, .55)");
    gr.addColorStop(1, "rgba(255, 170, 80, 0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });

  const police = ctex(THREE, 512, 96, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#163f86";
    g.font = '800 68px Inter, Arial, sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("POLICE", w / 2, h / 2 + 2);
    g.fillStyle = "#c22f2a";
    g.fillRect(10, 10, 56, 8);
    g.fillRect(w - 66, 10, 56, 8);
  });

  return { sky, ground, canopy, sign, menu, qr, steam, glow, police };
}

/* ---------------------------------------------------------------- character rig */

function makePerson(THREE, W, spec) {
  const root = new THREE.Group();
  const M = W.M;
  const top = M(spec.top);
  const bottom = spec.saree ? top : M(spec.bottom);
  const skin = M(spec.skin, { roughness: 0.86 });
  const hair = M(spec.hair ?? 0x1d130d, { roughness: 0.95 });
  const shoe = M(spec.shoe ?? 0x3a2a20);
  const legs = [];

  if (spec.saree) {
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.41, 0.9, 11), M(spec.top));
    skirt.position.y = 0.51;
    skirt.castShadow = true;
    root.add(skirt);
    const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.412, 0.415, 0.05, 11), M(spec.accent ?? 0xe0b055, { metalness: 0.35, roughness: 0.45 }));
    hem.position.y = 0.085;
    root.add(hem);
    const pallu = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.86, 0.035), M(spec.accent ?? 0xe0b055, { metalness: 0.25, roughness: 0.55 }));
    pallu.position.set(-0.095, 1.06, 0.218);
    pallu.rotation.z = 0.46;
    root.add(pallu);
  } else {
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.115, 0.82, 0);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.083, 0.55, 4, 8), bottom);
      leg.position.y = -0.38;
      leg.castShadow = true;
      pivot.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.085, 0.27), shoe);
      foot.position.set(0, -0.755, 0.055);
      foot.castShadow = true;
      pivot.add(foot);
      root.add(pivot);
      legs.push(pivot);
    }
  }

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(spec.saree ? 0.205 : 0.225, 0.42, 5, 10), top);
  torso.position.y = 1.04;
  torso.castShadow = true;
  root.add(torso);

  if (!spec.saree) {
    const hemK = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.265, 0.24, 10), top);
    hemK.position.y = 0.735;
    hemK.castShadow = true;
    root.add(hemK);
    const placket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.02), M(spec.button ?? 0xf4ecdc));
    placket.position.set(0, 1.18, 0.215);
    root.add(placket);
  }

  const arms = {};
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * (spec.saree ? 0.245 : 0.265), 1.275, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.3, 4, 8), spec.saree && spec.blouse ? M(spec.skin) : top);
    sleeve.position.y = -0.19;
    sleeve.castShadow = true;
    pivot.add(sleeve);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 6), skin);
    hand.position.y = -0.445;
    hand.castShadow = true;
    pivot.add(hand);
    root.add(pivot);
    arms[side] = pivot;
  }

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.072, 0.12, 8), skin);
  neck.position.y = 1.43;
  root.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 1.625, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.185, 12, 10), skin);
  skull.scale.set(0.92, 1.05, 0.94);
  skull.castShadow = true;
  head.add(skull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.075, 5), skin);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.005, 0.176);
  head.add(nose);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), hair);
  hairCap.scale.set(0.95, 0.72, 0.97);
  hairCap.position.set(0, 0.065, -0.022);
  head.add(hairCap);
  if (spec.bun) {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.088, 8, 6), hair);
    bun.position.set(0, 0.135, -0.135);
    head.add(bun);
  }
  if (spec.bindi) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 4), W.basic(0xc0392b));
    b.position.set(0, 0.05, 0.176);
    head.add(b);
  }
  if (spec.moustache) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.024, 0.02), hair);
    m.position.set(0, -0.048, 0.178);
    head.add(m);
  }
  if (spec.policeCap) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.205, 0.11, 12), M(0x5b5130));
    cap.position.y = 0.225;
    head.add(cap);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.026, 0.17), M(0x332e1d));
    brim.position.set(0, 0.185, 0.165);
    head.add(brim);
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.015), W.basic(0xe8c15a));
    badge.position.set(0, 0.215, 0.198);
    head.add(badge);
  }
  root.add(head);
  root.scale.setScalar(spec.scale ?? 0.94);
  root.userData = { arms, legs, head, torso, spec };
  return root;
}

function makePhone(THREE, W, amount) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.71, 0.036), W.M(0x12161a, { roughness: 0.35, metalness: 0.3 }));
  body.castShadow = true;
  g.add(body);
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 608;
  const ctx = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.61), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  screen.position.z = 0.0195;
  g.add(screen);
  g.userData = { canvas, ctx, tex, screen, mode: null, amount, lastScan: 0 };
  setPhoneMode(g, "scan", 0);
  return g;
}

function setPhoneMode(phone, mode, scanP = 0) {
  const u = phone.userData;
  if (u.mode === mode && mode !== "scan") return;
  u.mode = mode;
  drawPhone(u.ctx, u.canvas.width, u.canvas.height, mode, u.amount, scanP);
  u.tex.needsUpdate = true;
}

function updatePhoneScan(phone, t, scanP) {
  const u = phone.userData;
  if (u.mode !== "scan") return;
  if (t - u.lastScan < 0.07) return;
  u.lastScan = t;
  drawPhone(u.ctx, u.canvas.width, u.canvas.height, "scan", u.amount, scanP);
  u.tex.needsUpdate = true;
}

function makeCup(THREE, W) {
  const g = new THREE.Group();
  const clay = W.M(0xb56137, { roughness: 0.92 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.05, 0.115, 12), clay);
  body.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.067, 0.011, 6, 14), W.M(0xc97a4c, { roughness: 0.85 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.058;
  const tea = new THREE.Mesh(new THREE.CircleGeometry(0.058, 12), W.M(0x9c5a2b, { roughness: 0.3 }));
  tea.rotation.x = -Math.PI / 2;
  tea.position.y = 0.059;
  g.add(body, rim, tea);
  return g;
}

function makeJeep(THREE, W, T) {
  const g = new THREE.Group();
  const white = W.M(0xf1eee4, { roughness: 0.5, metalness: 0.12 });
  const blue = W.M(0x184a96, { roughness: 0.5 });
  const dark = W.M(0x1b242c, { roughness: 0.35, metalness: 0.25 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.52, 1.16), white);
  body.position.y = 0.66;
  body.castShadow = true;
  g.add(body);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.1, 1.1), white);
  hood.position.set(0.86, 0.94, 0);
  g.add(hood);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.56, 1.06), white);
  cabin.position.set(-0.28, 1.2, 0);
  cabin.castShadow = true;
  g.add(cabin);
  // windows
  const win = [
    [-0.28, 1.24, 0.535, 1.16, 0.34, 0.02],
    [-0.28, 1.24, -0.535, 1.16, 0.34, 0.02],
    [0.475, 1.24, 0, 0.02, 0.34, 0.86],
    [-1.035, 1.24, 0, 0.02, 0.34, 0.86],
  ];
  for (const [x, y, z, w, h, d] of win) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), dark);
    m.position.set(x, y, z);
    g.add(m);
  }
  // blue stripes + side POLICE decals
  for (const z of [0.586, -0.586]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.12, 0.02), blue);
    stripe.position.set(0, 0.76, z);
    g.add(stripe);
    const name = new THREE.Mesh(
      new THREE.PlaneGeometry(1.52, 0.285),
      new THREE.MeshBasicMaterial({ map: T.police, transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    name.position.set(0.05, 0.93, z + Math.sign(z) * 0.012);
    if (z < 0) name.rotation.y = Math.PI;
    g.add(name);
  }
  // wheels
  for (const x of [-0.86, 0.88]) {
    for (const z of [0.58, -0.58]) {
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 16), W.M(0x15181b, { roughness: 0.9 }));
      tyre.rotation.x = Math.PI / 2;
      tyre.position.set(x, 0.3, z);
      tyre.castShadow = true;
      g.add(tyre);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.21, 10), W.M(0x9aa2a8, { metalness: 0.6, roughness: 0.35 }));
      hub.rotation.x = Math.PI / 2;
      hub.position.set(x, 0.3, z);
      g.add(hub);
    }
  }
  // bull bar + bumper
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 1.1), dark);
  bar.position.set(1.42, 0.62, 0);
  g.add(bar);
  // light bar
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.075, 0.2), dark);
  rail.position.set(-0.28, 1.51, 0);
  g.add(rail);
  const redMat = new THREE.MeshBasicMaterial({ color: 0xff3b30, toneMapped: false });
  const blueMat = new THREE.MeshBasicMaterial({ color: 0x2f6bff, toneMapped: false });
  const red = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.17, 10), redMat);
  red.position.set(-0.5, 1.6, 0);
  const blueL = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.17, 10), blueMat);
  blueL.position.set(-0.06, 1.6, 0);
  g.add(red, blueL);
  const flash = new THREE.PointLight(0xff3b30, 0, 9, 2);
  flash.position.set(-0.28, 1.85, 0.7);
  g.add(flash);
  g.userData = { red, blue: blueL, redMat, blueMat, flash, redOn: true };
  return g;
}

/* ---------------------------------------------------------------- the diorama */

const STALL_X = -0.55;
const HERO_X = 2.45;
const HERO_Z = 0.78;
const HERO_ROT = -1.62;
const QR_X = STALL_X + 1.74;
const SOUND_X = STALL_X + 1.16;

/** Modest devices (coarse pointer / few cores / little memory) drop shadows and DPR. */
export function isLowPower() {
  try {
    const coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    const cores = Number(navigator.hardwareConcurrency) || 8;
    const mem = Number(navigator.deviceMemory) || 8;
    return coarse || cores <= 4 || mem <= 4;
  } catch {
    return false;
  }
}

function buildWorld(THREE, { kind, payload, T, lowPower }) {
  const scene = new THREE.Scene();
  scene.background = T.sky;
  scene.fog = new THREE.Fog(0xf0bd85, 11, 31);
  const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 90);
  const M = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.02, flatShading: true, ...extra });
  const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
  const W = { THREE, M, basic, basicMat: basic };
  const shadows = !lowPower;
  const root = new THREE.Group();
  scene.add(root);

  /* lights */
  scene.add(new THREE.HemisphereLight(0xfff0d2, 0x6e4c35, 2.15));
  const sun = new THREE.DirectionalLight(0xffd6a0, 3.1);
  sun.position.set(5.2, 8.6, 6.4);
  sun.target.position.set(0.4, 0.9, 0);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -6.6;
    sun.shadow.camera.right = 6.6;
    sun.shadow.camera.top = 6.2;
    sun.shadow.camera.bottom = -3.2;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 26;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.03;
  }
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(0xffe2ba, 0.85);
  rim.position.set(-5, 4, 5);
  scene.add(rim);
  const warm = new THREE.PointLight(0xffb264, 16, 7.5, 2);
  warm.position.set(STALL_X, 2.05, 0.95);
  scene.add(warm);

  /* sun glow sprite in the sky */
  const sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: T.glow, color: 0xffc987, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  sunSprite.scale.set(11, 11, 1);
  sunSprite.position.set(-5.8, 5.6, -16);
  scene.add(sunSprite);

  /* ground */
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 70), new THREE.MeshStandardMaterial({ map: T.ground, roughness: 0.96, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, -10);
  ground.receiveShadow = shadows;
  scene.add(ground);
  // sun-warmed patch + long soft contact shadow under the stall
  const shade = new THREE.Mesh(
    new THREE.CircleGeometry(3.5, 28),
    new THREE.MeshBasicMaterial({ color: 0x3a2414, transparent: true, opacity: 0.2, depthWrite: false }),
  );
  shade.rotation.x = -Math.PI / 2;
  shade.scale.set(1.35, 0.6, 1);
  shade.position.set(STALL_X + 0.2, 0.012, 0.45);
  scene.add(shade);

  /* distant buildings */
  function building(x, z, w, h, d, color, seed) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(color, { roughness: 0.93 }));
    b.position.set(x, h / 2, z);
    scene.add(b);
    const r = rng(seed);
    const cols = Math.max(2, Math.round(w / 1.15));
    const rows = Math.max(2, Math.round(h / 1.15));
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (r() < 0.25) continue;
        const lit = r() < 0.18;
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(0.44, 0.56, 0.06),
          lit ? basic(0xffd88a) : M(0x6a5849, { roughness: 0.6 }),
        );
        win.position.set(x - w / 2 + (col + 0.5) * (w / cols), 0.85 + row * 1.05, z + d / 2 + 0.035);
        scene.add(win);
      }
    }
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.12, d + 0.1), M(0xb78a6d, { roughness: 0.9 }));
    ledge.position.set(x, h + 0.03, z);
    scene.add(ledge);
  }
  building(-9.3, -9.2, 3.8, 5.4, 3, 0xcf9a7a, 13);
  building(-5.4, -8.7, 4.2, 4.1, 3, 0xd8a987, 3);
  building(-0.9, -9.1, 4.5, 3.3, 3, 0xc3c6a7, 5);
  building(3.3, -8.8, 4.2, 4.3, 3, 0xd9b38c, 8);
  building(7.6, -9.3, 4.2, 3.7, 3, 0xc2937d, 11);

  /* gulmohar-ish tree on the left */
  const tree = new THREE.Group();
  tree.position.set(-4.35, 0, -2.3);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.23, 2.6, 8), M(0x5d3f2b, { roughness: 0.95 }));
  trunk.position.y = 1.3;
  trunk.castShadow = shadows;
  tree.add(trunk);
  const leafMats = [M(0x2f6b3f), M(0x3a7d49), M(0x285d38)];
  const blobs = [
    [0, 3.25, 0, 1.28, 0],
    [-0.72, 3.55, -0.15, 0.86, 1],
    [0.75, 3.62, -0.2, 0.8, 2],
    [-0.1, 4.12, -0.1, 0.8, 1],
  ];
  for (const [x, y, z, s, mi] of blobs) {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), leafMats[mi]);
    b.position.set(x, y, z);
    b.castShadow = shadows;
    tree.add(b);
  }
  scene.add(tree);

  /* auto-rickshaw parked back-right */
  const auto = new THREE.Group();
  auto.position.set(5.55, 0, -3.25);
  auto.rotation.y = -0.55;
  const autoBody = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.55, 1.95), M(0xe4b133, { roughness: 0.55 }));
  autoBody.position.y = 0.6;
  autoBody.castShadow = shadows;
  auto.add(autoBody);
  const autoTop = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.5, 1.15), M(0x1f5a3a, { roughness: 0.6 }));
  autoTop.position.set(0, 1.08, -0.25);
  autoTop.castShadow = shadows;
  auto.add(autoTop);
  const autoGlass = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.36, 0.05), M(0x1b2a30, { roughness: 0.25, metalness: 0.3 }));
  autoGlass.position.set(0, 1.08, 0.34);
  auto.add(autoGlass);
  for (const [wx, wz] of [[0, 0.68], [0, -0.68], [0.62, -0.72]]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.16, 12), M(0x16191c, { roughness: 0.9 }));
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.25, wz);
    auto.add(wheel);
  }
  scene.add(auto);

  /* ---------------- the chai cart ---------------- */
  const cart = new THREE.Group();
  root.add(cart);
  const wood = M(0x7e4d2b, { roughness: 0.85 });
  const woodDark = M(0x5f3820, { roughness: 0.9 });
  const woodLight = M(0xab7342, { roughness: 0.8 });
  const brass = M(0xc89743, { roughness: 0.3, metalness: 0.78 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.45, 1.0, 1.15), wood);
  chassis.position.set(STALL_X, 0.62, -0.42);
  chassis.castShadow = shadows;
  chassis.receiveShadow = shadows;
  cart.add(chassis);
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(4.68, 0.09, 1.32), woodLight);
  counterTop.position.set(STALL_X, 1.165, -0.42);
  counterTop.castShadow = shadows;
  counterTop.receiveShadow = shadows;
  cart.add(counterTop);
  for (let i = 0; i < 5; i++) {
    const batten = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.96, 0.025), woodDark);
    batten.position.set(STALL_X - 1.85 + i * 0.925, 0.62, 0.163);
    cart.add(batten);
  }
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(4.48, 0.09, 1.17), woodDark);
  skirt.position.set(STALL_X, 0.15, -0.42);
  cart.add(skirt);
  // wheels
  for (const sx of [-2.08, 2.08]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.13, 18), M(0x3c2a1e, { roughness: 0.88 }));
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(STALL_X + sx, 0.42, 0.12);
    wheel.castShadow = shadows;
    cart.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.15, 12), brass);
    hub.rotation.x = Math.PI / 2;
    hub.position.set(STALL_X + sx, 0.42, 0.12);
    cart.add(hub);
  }
  // posts
  for (const sx of [-2.11, 2.11]) {
    const front = new THREE.Mesh(new THREE.BoxGeometry(0.075, 1.46, 0.075), woodDark);
    front.position.set(STALL_X + sx, 1.92, 0.2);
    front.castShadow = shadows;
    cart.add(front);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.075, 1.92, 0.075), woodDark);
    back.position.set(STALL_X + sx, 2.14, -0.98);
    back.castShadow = shadows;
    cart.add(back);
  }
  // striped canopy
  const canopyMat = new THREE.MeshStandardMaterial({ map: T.canopy, roughness: 0.86, metalness: 0, side: THREE.DoubleSide });
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.07, 1.8), canopyMat);
  canopy.position.set(STALL_X, 2.86, -0.37);
  canopy.rotation.x = 0.22;
  canopy.castShadow = shadows;
  cart.add(canopy);
  const valance = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.22, 0.045), canopyMat);
  valance.position.set(STALL_X, 2.56, 0.55);
  cart.add(valance);
  // signboard
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(4.22, 0.66, 0.06),
    [woodDark, woodDark, woodDark, woodDark, new THREE.MeshStandardMaterial({ map: T.sign, roughness: 0.8, metalness: 0 }), woodDark],
  );
  signBoard.position.set(STALL_X, 2.22, 0.575);
  signBoard.rotation.x = -0.045;
  signBoard.castShadow = shadows;
  cart.add(signBoard);
  // sign helper: BoxGeometry materials order is +x, -x, +y, -y, +z, -z — index 4 faces the camera.
  // scalloped edge under the valance
  for (let i = 0; i < 12; i++) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.1, 10, 0, Math.PI), i % 2 ? M(0xf2e6cc, { roughness: 0.86 }) : M(0x0f5135, { roughness: 0.86 }));
    d.position.set(STALL_X - 2.2 + 0.2 + i * 0.4, 2.45, 0.56);
    d.rotation.z = Math.PI;
    cart.add(d);
  }
  // menu board on the cart front
  const menuFrame = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.66, 0.035), woodDark);
  menuFrame.position.set(STALL_X - 1.3, 0.6, 0.185);
  cart.add(menuFrame);
  const menu = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.6), new THREE.MeshStandardMaterial({ map: T.menu, roughness: 0.88 }));
  menu.position.set(STALL_X - 1.3, 0.6, 0.208);
  cart.add(menu);

  /* string lights */
  const bulbMat = basic(0xffd98c, { toneMapped: false });
  const bulbs = [];
  for (let i = 0; i < 9; i++) {
    const u = i / 8;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), bulbMat);
    bulb.position.set(STALL_X - 1.92 + u * 3.84, 1.82 - 0.1 * Math.sin(Math.PI * u), 0.36);
    cart.add(bulb);
    bulbs.push(bulb);
  }

  /* stove + kettle + steam */
  const kettleX = STALL_X - 1.22;
  const kettleZ = -0.36;
  const stove = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.52), M(0x2a2927, { roughness: 0.7, metalness: 0.2 }));
  stove.position.set(kettleX, 1.255, kettleZ);
  cart.add(stove);
  const burner = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), basic(0xff8a3a, { toneMapped: false }));
  burner.rotation.x = -Math.PI / 2;
  burner.position.set(kettleX, 1.306, kettleZ);
  cart.add(burner);
  const kettle = new THREE.Group();
  kettle.position.set(kettleX, 1.3, kettleZ);
  const kBody = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.235, 0.35, 14), brass);
  kBody.position.y = 0.185;
  kBody.castShadow = shadows;
  const kLid = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.045, 14), brass);
  kLid.position.y = 0.38;
  const kKnob = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), brass);
  kKnob.position.y = 0.43;
  const kSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.055, 0.25, 8), brass);
  kSpout.position.set(0.235, 0.225, 0);
  kSpout.rotation.z = -0.92;
  const kHandle = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.028, 6, 16, Math.PI), brass);
  kHandle.position.y = 0.385;
  kettle.add(kBody, kLid, kKnob, kSpout, kHandle);
  cart.add(kettle);

  const steam = [];
  for (let i = 0; i < 9; i++) {
    const sm = new THREE.SpriteMaterial({ map: T.steam, transparent: true, opacity: 0, depthWrite: false });
    const sp = new THREE.Sprite(sm);
    sp.position.set(kettleX + 0.06, 1.75, kettleZ);
    sp.scale.set(0.3, 0.3, 1);
    scene.add(sp);
    steam.push({ sp, ph: i / 9, drift: Math.sin(i * 2.7) * 0.07 });
  }

  /* kulhad cups on the counter */
  for (let i = 0; i < 6; i++) {
    const cup = makeCup(THREE, W);
    cup.scale.setScalar(0.92);
    cup.position.set(STALL_X + 0.26 + (i % 3) * 0.17 + (i > 2 ? 0.04 : 0), 1.21 + 0.06, -0.38 + (i > 2 ? 0.2 : 0));
    cart.add(cup);
    const cup2 = makeCup(THREE, W);
    cup2.scale.setScalar(0.92);
    cup2.position.set(STALL_X + 0.26 + (i % 3) * 0.17 + (i > 2 ? 0.04 : 0), 1.21 + 0.06 + (i % 3 === 1 ? 0.1 : 0), -0.38 + (i > 2 ? 0.2 : 0));
    if (i % 3 === 1) cart.add(cup2);
  }

  /* QR standee */
  const qrStand = new THREE.Group();
  qrStand.position.set(QR_X, 1.21, 0.07);
  qrStand.rotation.x = -0.12;
  const qrBase = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.035, 0.2), M(0x24312c, { roughness: 0.4, metalness: 0.2 }));
  qrBase.position.set(0, 0.02, 0.02);
  qrStand.add(qrBase);
  const qrCard = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.48, 0.018), M(0xf3eee2, { roughness: 0.55 }));
  qrCard.position.set(0, 0.27, 0);
  qrCard.castShadow = shadows;
  qrStand.add(qrCard);
  const qrFace = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.46), new THREE.MeshBasicMaterial({ map: T.qr, toneMapped: true }));
  qrFace.position.set(0, 0.27, 0.0105);
  qrStand.add(qrFace);
  cart.add(qrStand);

  /* soundbox */
  const boxGroup = new THREE.Group();
  boxGroup.position.set(SOUND_X, 1.21 + 0.115, 0.015);
  boxGroup.rotation.y = -0.16;
  const boxBody = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.23, 0.24), M(0x1c2631, { roughness: 0.38, metalness: 0.3 }));
  boxBody.castShadow = shadows;
  boxGroup.add(boxBody);
  const boxFaceTex = ctex(THREE, 256, 128, (g, w, h) => {
    g.fillStyle = "#17212b";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#e9e2d0";
    g.font = '700 23px "IBM Plex Mono", monospace';
    g.textAlign = "left";
    g.fillText("SOUNDBOX", 20, 44);
    g.fillStyle = "#8ea0ad";
    g.font = '500 15px "IBM Plex Mono", monospace';
    g.fillText("AWAAZ PAY · 4G", 20, 70);
    g.fillStyle = "#0c1319";
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      g.beginPath();
      g.arc(24 + i * 20, 92 + j * 10, 3.2, 0, Math.PI * 2);
      g.fill();
    }
  });
  const boxFace = new THREE.Mesh(new THREE.PlaneGeometry(0.355, 0.185), new THREE.MeshBasicMaterial({ map: boxFaceTex, toneMapped: false }));
  boxFace.position.set(0, 0, 0.1208);
  boxGroup.add(boxFace);
  const ledMat = basic(0x4a2e1c, { toneMapped: false });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), ledMat);
  led.position.set(0.148, 0.012, 0.132);
  boxGroup.add(led);
  cart.add(boxGroup);

  /* street props: stool + matka */
  const stool = new THREE.Group();
  stool.position.set(-3.18, 0, 0.62);
  const stoolBody = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.26, 0.42, 10), M(0xb5382c, { roughness: 0.62 }));
  stoolBody.position.y = 0.21;
  stoolBody.castShadow = shadows;
  const stoolTop = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.035, 12), M(0x932a21, { roughness: 0.6 }));
  stoolTop.position.y = 0.435;
  stool.add(stoolBody, stoolTop);
  scene.add(stool);
  const matka = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), M(0x9d4d31, { roughness: 0.9 }));
  matka.scale.set(1, 1.06, 1);
  matka.position.set(-2.72, 0.285, 0.24);
  matka.castShadow = shadows;
  scene.add(matka);
  const matkaNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.1, 12), M(0x8a422a, { roughness: 0.9 }));
  matkaNeck.position.set(-2.72, 0.58, 0.24);
  scene.add(matkaNeck);

  /* ---------------- people ---------------- */
  const heroSpec = { top: 0xd96b27, bottom: 0xefe3c7, button: 0x0f5132, skin: 0xb9773f, bun: true, bindi: true, scale: 0.95 };
  const hero = makePerson(THREE, W, heroSpec);
  hero.position.set(HERO_X, 0, HERO_Z);
  hero.rotation.y = HERO_ROT;
  scene.add(hero);
  const heroArms = hero.userData.arms;
  const heroLegs = hero.userData.legs;

  const phone = makePhone(THREE, W, String(payload.amount ?? 40));
  phone.position.set(0.37, 1.5, 0.34);
  phone.rotation.set(0.02, Math.PI / 2, 0.1);
  hero.add(phone);
  phone.visible = false;

  const heroCup = makeCup(THREE, W);
  heroCup.position.set(0, -0.5, 0.01);
  heroCup.rotation.x = Math.PI / 2;
  heroArms[1].add(heroCup);
  heroCup.visible = false;

  const queueSpecs = [
    { top: 0xc2476d, accent: 0xf0c75e, skin: 0x8d5524, saree: true, bun: true, bindi: true, pos: [3.38, 0, 0.76], rot: -1.48 },
    { top: 0x3f7cac, bottom: 0x2e3946, button: 0xf4ecdc, skin: 0xd09a6a, pos: [3.92, 0, 0.56], rot: -1.38 },
    { top: 0x2f8f6b, bottom: 0xe6dcc8, button: 0xd8a44a, skin: 0x7a4a2b, moustache: true, pos: [4.38, 0, 0.36], rot: -1.3 },
    { top: 0xd9a23a, accent: 0x9c2f45, skin: 0xc68642, saree: true, bun: true, bindi: true, pos: [4.72, 0, 0.16], rot: -1.22 },
  ];
  const queue = queueSpecs.map((spec, i) => {
    const p = makePerson(THREE, W, spec);
    p.position.set(spec.pos[0], 0, spec.pos[1]);
    p.rotation.y = spec.rot;
    p.userData.baseRot = spec.rot;
    p.userData.ph = i * 1.7 + 0.4;
    scene.add(p);
    return p;
  });

  /* police jeep + officer (only in the "caught" cutscene) */
  let jeep = null;
  let officer = null;
  if (kind === "caught") {
    jeep = makeJeep(THREE, W, T);
    jeep.position.set(-9, 0, 1.42);
    jeep.visible = false;
    scene.add(jeep);
    officer = makePerson(THREE, W, {
      top: 0xb39a63,
      bottom: 0x8e7a4c,
      skin: 0x8d5524,
      moustache: true,
      policeCap: true,
      shoe: 0x2a1f16,
      scale: 0.94,
    });
    officer.rotation.y = -Math.PI / 2;
    officer.visible = false;
    scene.add(officer);
  }

  /* floating dust motes for depth */
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(34 * 3);
  const dr = rng(77);
  for (let i = 0; i < 34; i++) {
    dustPos[i * 3] = -3.6 + dr() * 9.2;
    dustPos[i * 3 + 1] = 0.5 + dr() * 3.1;
    dustPos[i * 3 + 2] = -1.2 + dr() * 3.4;
  }
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({ map: T.steam, color: 0xffe1ad, size: 0.075, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  scene.add(dust);

  /* camera framing: responsive to portrait & desktop */
  let viewW = 1;
  let viewH = 1;
  function aim(dx = 0, zoom = 1, lift = 0) {
    const aspect = viewW / viewH;
    const portrait = aspect < 0.82;
    const halfW = portrait ? 2.82 : 4.38;
    const cx = portrait ? 0.16 : 0.56;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max(portrait ? 13.5 : 7.4, halfW / Math.max(0.12, tan * aspect));
    const ox = dx * (portrait ? 0.35 : 1);
    camera.position.set(cx + ox, 2.0 + lift, dist * zoom);
    camera.lookAt(cx + ox, 1.34, 0);
  }
  function resize(w, h) {
    viewW = w;
    viewH = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    aim(0, 1, 0);
  }

  const LED_COLORS = {
    off: 0x4a2e1c,
    dim: 0x6b4a2a,
    green: 0x35e07f,
    red: 0xff3b30,
    amber: 0xffb347,
  };
  function setLed(color) {
    ledMat.color.setHex(typeof color === "string" ? LED_COLORS[color] ?? LED_COLORS.off : color);
  }

  function tick(t) {
    // steam loop
    for (const s of steam) {
      const p = (t * 0.34 + s.ph) % 1;
      s.sp.position.set(kettleX + 0.06 + Math.sin(t * 1.7 + s.ph * 9) * 0.06 + s.drift * p * 1.8, 1.7 + p * 1.15, kettleZ + 0.02);
      const sc = 0.24 + p * 0.62;
      s.sp.scale.set(sc, sc, 1);
      s.sp.material.opacity = Math.sin(Math.min(1, p * 1.25) * Math.PI) * 0.36;
    }
    // string light shimmer
    warm.intensity = 15 + Math.sin(t * 2.6) * 1.6;
    for (let i = 0; i < bulbs.length; i++) {
      const b = bulbs[i];
      const s = 1 + Math.sin(t * 3.1 + i * 1.3) * 0.07;
      b.scale.setScalar(s);
    }
    // queue idle sway
    for (const q of queue) {
      const { ph, baseRot, head } = q.userData;
      q.rotation.y = baseRot + Math.sin(t * 0.75 + ph) * 0.035;
      q.position.y = Math.sin(t * 1.15 + ph) * 0.007;
      head.rotation.y = Math.sin(t * 0.55 + ph * 1.3) * 0.16;
    }
    dust.rotation.y = t * 0.018;
    dust.position.y = Math.sin(t * 0.3) * 0.05;
  }

  return {
    THREE,
    scene,
    camera,
    root,
    W,
    hero,
    heroArms,
    heroLegs,
    phone,
    heroCup,
    queue,
    jeep,
    officer,
    steam,
    dust,
    bulbs,
    warm,
    shadow: shadows,
    resize,
    aim,
    tick,
    setLed,
    led,
  };
}

/* ---------------------------------------------------------------- stories (timelines) */

function resetHero(R) {
  const h = R.hero;
  const arms = R.heroArms;
  h.position.set(HERO_X, 0, HERO_Z);
  h.rotation.set(0, HERO_ROT, 0);
  h.userData.head.rotation.set(0, 0, 0);
  arms[-1].rotation.set(0, 0, 0.1);
  arms[1].rotation.set(0, 0, -0.1);
  for (const l of R.heroLegs) l.rotation.x = 0;
  R.phone.visible = false;
  R.heroCup.visible = false;
}

/** Poses the hero holding the phone up toward the QR while facing the stall. */
function phonePose(R) {
  R.phone.visible = true;
  R.heroCup.visible = false;
  R.heroArms[1].rotation.set(-1.12, 0, -0.36);
}

/** p ∈ [0,1] drives a three-sip beat; returns lift ∈ [0,1]. */
const sipLiftAt = (t, start, per, cycles) => {
  if (t < start || t >= start + per * cycles) return 0;
  return sipLift(((t - start) / per) % 1);
};

function storyIntro(R, payload) {
  const amount = payload.amount ?? 40;
  const beats = [
    { at: 0.0, text: "9:00 AM. The chai stall opens — and the queue forms." },
    { at: 1.15, text: "Cutting chai. Three sips — then, pay." },
    { at: 2.8, text: "Scan the stall's QR on the phone." },
    { at: 3.95, text: `“Payment Successful ✓ ₹${amount}.” The phone is sure.` },
    { at: 4.9, text: "The soundbox? Silent. No beep. No credit." },
  ];
  return {
    duration: 7.8,
    beats,
    titleAt: 5.95,
    stamp: null,
    update(t) {
      resetHero(R);
      let dx = 0;
      let zoom = 1;
      if (t < 1.05) {
        zoom = lerp(1.06, 1.01, smooth(t / 1.05));
      } else if (t < 2.75) {
        const p = smooth((t - 1.05) / 1.7);
        zoom = lerp(1.01, 0.97, p);
        dx = lerp(0, 0.3, p);
      } else if (t < 3.95) {
        const p = smooth((t - 2.75) / 1.2);
        zoom = lerp(0.97, 0.88, p);
        dx = lerp(0.3, 0.78, p);
      } else if (t < 5.15) {
        const p = smooth((t - 3.95) / 1.2);
        zoom = lerp(0.88, 0.8, p);
        dx = lerp(0.78, 0.42, p);
      } else {
        const p = smooth((t - 5.15) / 1.5);
        zoom = lerp(0.8, 1.0, p);
        dx = lerp(0.42, 0, p);
      }
      R.aim(dx, zoom, 0);

      const arms = R.heroArms;
      const head = R.hero.userData.head;
      if (t >= 1.18 && t < 2.78) {
        // three sips while the chai is hot
        R.heroCup.visible = true;
        const lift = sipLiftAt(t, 1.25, 0.5, 3);
        arms[1].rotation.x = lerp(-0.62, -2.24, lift);
        arms[1].rotation.z = lerp(-0.22, -0.62, lift);
        head.rotation.x = -0.13 * lift;
        head.rotation.y = -0.06 * lift;
        R.setLed("off");
      } else if (t >= 2.78) {
        // phone out: scan, then "Payment Successful"
        phonePose(R);
        if (t < 3.92) {
          R.setLed("off");
          const sp = ((t - 2.84) % 0.9) / 0.9;
          R.phone.userData.mode = "scan";
          updatePhoneScan(R.phone, t, clamp01(sp));
        } else {
          setPhoneMode(R.phone, "paid");
          // soundbox stays silent — no beep, LED dark
          R.setLed(t > 4.95 && t < 5.45 ? (Math.floor(t * 8) % 2 ? "dim" : "off") : "off");
        }
      } else {
        R.setLed("off");
      }
    },
  };
}

function storySip(R, payload) {
  const amount = payload.amount ?? 0;
  const beats = [{ at: 0.0, text: `Genuine payment · ₹${amount} collected — chai served.` }];
  return {
    duration: 2.7,
    beats,
    titleAt: null,
    stamp: { at: 0.2, text: "Genuine ✓", cls: "good" },
    update(t) {
      resetHero(R);
      R.heroCup.visible = true;
      const arms = R.heroArms;
      const head = R.hero.userData.head;
      const lift = sipLiftAt(t, 0.22, 0.56, 3);
      arms[1].rotation.x = lerp(-0.62, -2.24, lift);
      arms[1].rotation.z = lerp(-0.2, -0.62, lift);
      head.rotation.x = -0.13 * lift;
      // cheerful left-arm wave after the third sip
      const cheer = smooth(span(t, 2.02, 2.34));
      arms[-1].rotation.x = lerp(0, -2.0, cheer);
      arms[-1].rotation.z = lerp(0.1, 0.5, cheer) + Math.sin(t * 12) * 0.12 * cheer;
      head.rotation.y = 0.12 * Math.sin(t * 5.2) * cheer;
      R.hero.position.y = Math.abs(Math.sin(clamp01(span(t, 2.02, 2.42)) * Math.PI)) * 0.03;
      R.setLed(t < 2.1 ? (Math.floor(t * 7) % 2 ? "green" : 0x1f8f55) : "green");
      R.aim(0.52, lerp(1.0, 0.86, smooth(t / 1.25)), 0.02);
    },
  };
}

function storyCaught(R, payload) {
  const amount = payload.amount ?? 0;
  const beats = [{ at: 0.12, text: `Not received — scam caught before chai. ₹${amount} saved.` }];
  return {
    duration: 2.75,
    beats,
    titleAt: null,
    stamp: { at: 0.92, text: "Caught", cls: "cool" },
    update(t) {
      resetHero(R);
      const arms = R.heroArms;
      const head = R.hero.userData.head;
      const legs = R.heroLegs;
      const hero = R.hero;

      // scammer bolts right, freezes hands-up, then cuffed
      if (t < 0.62) {
        const p = smooth(span(t, 0.08, 0.62));
        hero.position.x = HERO_X + 0.95 * p;
        hero.position.y = Math.abs(Math.sin(p * Math.PI * 3)) * 0.045;
        hero.rotation.y = lerp(HERO_ROT, 0.95, smooth(span(t, 0.08, 0.3)));
        const run = p * Math.PI * 4;
        if (legs[0]) legs[0].rotation.x = Math.sin(run) * 0.85;
        if (legs[1]) legs[1].rotation.x = -Math.sin(run) * 0.85;
        arms[-1].rotation.set(-Math.sin(run) * 0.75, 0, 0.12);
        arms[1].rotation.set(Math.sin(run) * 0.75, 0, -0.12);
        head.rotation.y = -0.3;
      } else if (t < 1.18) {
        const turn = smooth(span(t, 0.62, 0.84));
        const up = smooth(span(t, 0.64, 0.88));
        hero.position.x = HERO_X + 0.95;
        hero.rotation.y = lerp(0.95, -1.38, turn);
        arms[-1].rotation.set(0, 0, -(0.1 + 2.45 * up));
        arms[1].rotation.set(0, 0, 0.1 + 2.45 * up);
        head.rotation.x = 0.05;
      } else {
        const cuffed = smooth(span(t, 1.16, 1.48));
        hero.position.x = HERO_X + 0.95;
        hero.rotation.y = -1.38;
        arms[-1].rotation.set(0.85 * cuffed, 0, lerp(-2.55, 0.14, cuffed));
        arms[1].rotation.set(0.85 * cuffed, 0, lerp(2.55, -0.14, cuffed));
        head.rotation.x = 0.24 * cuffed;
        head.rotation.y = 0.12;
      }

      // police jeep skids in from the left
      const jeep = R.jeep;
      if (jeep) {
        jeep.visible = true;
        const jp = easeOut(span(t, 0.0, 0.52));
        jeep.position.x = lerp(-8.6, 0.62, jp);
        jeep.position.y = Math.abs(Math.sin(jp * Math.PI * 2)) * 0.07 * (1 - jp);
        jeep.rotation.z = -0.07 * (1 - jp);
        jeep.rotation.y = 0.08 * (1 - jp);
        const flashOn = Math.floor(t * 9) % 2 === 0;
        const u = jeep.userData;
        u.redMat.color.setHex(flashOn ? 0xff5a4f : 0x5a1713);
        u.blueMat.color.setHex(flashOn ? 0x173069 : 0x5b8cff);
        u.flash.color.setHex(flashOn ? 0xff3b30 : 0x2f6bff);
        u.flash.intensity = 24;
      }

      // officer walks over and points
      if (R.officer) {
        const off = R.officer;
        off.visible = t >= 0.5;
        if (off.visible) {
          const walk = smooth(span(t, 0.55, 1.2));
          off.position.set(lerp(1.1, 2.72, walk), Math.abs(Math.sin(walk * Math.PI * 4)) * 0.035, 1.22);
          const swing = Math.sin(walk * Math.PI * 4) * 0.55 * (1 - walk);
          if (off.userData.legs[0]) off.userData.legs[0].rotation.x = swing;
          if (off.userData.legs[1]) off.userData.legs[1].rotation.x = -swing;
          const point = smooth(span(t, 1.12, 1.36));
          off.userData.arms[1].rotation.set(-1.66 * point, 0, -0.12);
          off.userData.arms[-1].rotation.set(swing * 0.7, 0, 0.1);
          off.userData.head.rotation.y = 0.08 * Math.sin(t * 2.2);
        }
      }

      // LED on the soundbox flashes red (no credit)
      R.setLed(Math.floor(t * 8) % 2 ? "red" : "off");
      R.aim(0.25, lerp(1.0, 0.9, smooth(t / 0.9)), 0);
    },
  };
}

function storyServedFake(R, payload) {
  const amount = payload.amount ?? 0;
  const beats = [{ at: 0.08, text: `Wrong — you served a fake. ₹${amount} lost from the till.` }];
  return {
    duration: 2.2,
    beats,
    titleAt: null,
    stamp: { at: 0.18, text: `−₹${amount} lost`, cls: "bad" },
    update(t) {
      resetHero(R);
      R.heroCup.visible = true;
      const arms = R.heroArms;
      const legs = R.heroLegs;
      const hero = R.hero;
      const head = R.hero.userData.head;
      R.setLed(Math.floor(t * 10) % 2 ? "red" : "off");

      const p = clamp01(span(t, 0.2, 1.95));
      hero.position.x = HERO_X + p * 3.9;
      hero.position.y = Math.abs(Math.sin(p * Math.PI * 5)) * 0.065;
      hero.rotation.y = lerp(HERO_ROT, 1.25, smooth(span(t, 0.05, 0.32)));
      const run = p * Math.PI * 10;
      if (legs[0]) legs[0].rotation.x = Math.sin(run) * 0.95;
      if (legs[1]) legs[1].rotation.x = -Math.sin(run) * 0.95;
      // dangling cup in the right hand, other arm pumping
      arms[1].rotation.set(-1.4 + Math.sin(run) * 0.3, 0, -0.28);
      arms[-1].rotation.set(-Math.sin(run) * 0.8, 0, 0.14);
      head.rotation.x = -0.08;
      head.rotation.y = 0.25 * Math.sin(run * 0.5);
      R.aim(0.3, lerp(1.0, 0.94, smooth(t / 1.2)), 0);
    },
  };
}

function storyRejectedGenuine(R, payload) {
  const amount = payload.amount ?? 0;
  const beats = [{ at: 0.05, text: `Wrong — an honest customer turned away. ₹${amount} missed.` }];
  return {
    duration: 2.35,
    beats,
    titleAt: null,
    stamp: { at: 0.24, text: `−₹${amount} missed`, cls: "bad" },
    update(t) {
      resetHero(R);
      phonePose(R);
      setPhoneMode(R.phone, "paid");
      // the soundbox really did beep — credit is sitting there
      R.setLed(Math.floor(t * 6) % 2 ? "green" : 0x1f8f55);
      const arms = R.heroArms;
      const legs = R.heroLegs;
      const hero = R.hero;
      const head = R.hero.userData.head;
      const sad = smooth(span(t, 0.2, 0.58));
      head.rotation.x = 0.28 * sad;
      head.rotation.y = -0.12 * sad;
      arms[1].rotation.x = lerp(-1.12, -0.35, sad);
      arms[1].rotation.z = lerp(-0.36, -0.16, sad);
      const p = smooth(span(t, 0.56, 2.15));
      hero.position.x = HERO_X + 2.55 * p;
      hero.rotation.y = lerp(HERO_ROT, 1.35, smooth(span(t, 0.42, 0.86)));
      const step = p * Math.PI * 5;
      if (legs[0]) legs[0].rotation.x = Math.sin(step) * 0.4;
      if (legs[1]) legs[1].rotation.x = -Math.sin(step) * 0.4;
      arms[-1].rotation.set(Math.sin(step) * 0.3, 0, 0.1);
      R.aim(0.45, lerp(1.0, 0.9, smooth(t / 1.2)), 0);
    },
  };
}

const STORIES = {
  intro: storyIntro,
  sip: storySip,
  caught: storyCaught,
  served_fake: storyServedFake,
  rejected_genuine: storyRejectedGenuine,
};

const META = {
  intro: { label: "Awaaz 3D intro: a customer scans, sips chai and the soundbox stays silent", kicker: "3D cold open · 9:00 AM", skip: "Skip intro", title: true },
  sip: { label: "3D cutscene: genuine payment, happy sips", kicker: "3D cutscene · payment real", skip: "Skip", title: false },
  caught: { label: "3D cutscene: fake caught, police jeep arrives", kicker: "3D cutscene · scam caught", skip: "Skip", title: false },
  served_fake: { label: "3D cutscene: fake served, scammer runs off", kicker: "3D cutscene · money lost", skip: "Skip", title: false },
  rejected_genuine: { label: "3D cutscene: honest customer turned away", kicker: "3D cutscene · honest customer turned away", skip: "Skip", title: false },
};

/* ---------------------------------------------------------------- playback */

let sessionSeq = 0;

function localEsc(s) {
  return String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
}

function makeOverlay(kind) {
  const meta = META[kind];
  const el = document.createElement("div");
  el.id = "cine";
  el.className = `cine cine-${kind}`;
  el.dataset.kind = kind;
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", meta.label);
  el.innerHTML = `
    <canvas class="cine-canvas" aria-hidden="true"></canvas>
    <div class="cine-vignette" aria-hidden="true"></div>
    <div class="cine-top">
      <span class="cine-kicker"><i aria-hidden="true"></i>${localEsc(meta.kicker)}</span>
      <button class="cine-skip" id="cineSkip" type="button">${localEsc(meta.skip)} <kbd>Esc</kbd></button>
    </div>
    <div class="cine-stamp" aria-hidden="true"></div>
    <div class="cine-title" aria-hidden="true"><span>Awaaz aayi?</span><b>Phir chai.</b></div>
    <div class="cine-bottom">
      <p class="cine-caption" id="cineCaption" aria-live="polite"></p>
      <div class="cine-bar" aria-hidden="true"><i></i></div>
    </div>`;
  return el;
}

function disposeScene(scene) {
  const seen = new Set();
  const free = (o) => {
    if (!o || seen.has(o) || typeof o.dispose !== "function") return;
    seen.add(o);
    try {
      o.dispose();
    } catch {}
  };
  scene.traverse((obj) => {
    free(obj.geometry);
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (!seen.has(m)) {
        for (const k of ["map", "alphaMap", "emissiveMap", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "lightMap"]) {
          if (m[k]) free(m[k]);
        }
      }
      free(m);
    }
  });
}

function finishSession(session, ok) {
  if (!session || session.done) return;
  session.done = true;
  if (active === session) active = null;
  if (session.raf) {
    try {
      cancelAnimationFrame(session.raf);
    } catch {}
  }
  if (session.scene) {
    try {
      disposeScene(session.scene);
    } catch {}
  }
  if (session.renderer) {
    try {
      session.renderer.setAnimationLoop(null);
    } catch {}
    try {
      session.renderer.dispose();
    } catch {}
    try {
      if (!session.renderer.getContext().isContextLost()) session.renderer.forceContextLoss();
    } catch {}
  }
  for (const fn of session.cleanup.splice(0).reverse()) {
    try {
      fn();
    } catch {}
  }
  try {
    session.resolve(ok);
  } catch {}
}

/**
 * Play a cutscene. Resolves true when it finished or was skipped by the player,
 * false when it could not play (no WebGL, WebGL failed, Three.js failed to load,
 * reduced motion, or 3D switched off). Never rejects.
 */
export function play(kind, payload = {}) {
  if (!STORIES[kind]) return Promise.resolve(false);
  if (active) active.skip();
  if (!cutscenesSupported() || prefersReduced() || !cutscenesEnabled()) return Promise.resolve(false);

  return new Promise((resolve) => {
    const session = {
      id: ++sessionSeq,
      kind,
      done: false,
      resolve,
      cleanup: [],
      raf: 0,
      renderer: null,
      scene: null,
    };
    active = session;

    const meta = META[kind];
    const el = makeOverlay(kind);
    const appEl = document.getElementById("app");
    const prevFocus = document.activeElement && typeof document.activeElement.focus === "function" ? document.activeElement : null;

    document.body.appendChild(el);
    document.body.classList.add("cine-on");
    try {
      if (appEl) appEl.inert = true;
    } catch {}

    const skipBtn = el.querySelector("#cineSkip");
    try {
      skipBtn.focus({ preventScroll: true });
    } catch {}

    session.skip = () => finishSession(session, true);

    session.cleanup.push(() => {
      try {
        el.remove();
      } catch {}
      document.body.classList.remove("cine-on");
      try {
        if (appEl) appEl.inert = false;
      } catch {}
      try {
        if (prevFocus && prevFocus.isConnected) prevFocus.focus({ preventScroll: true });
      } catch {}
    });

    // Click or tap anywhere skips (the Skip button is inside the overlay too).
    el.addEventListener("click", () => session.skip());

    // Capture-phase keys: skip on Enter / Space / → / Esc; never let the game react to them.
    const onKey = (e) => {
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === "Escape" || e.key === "Enter" || e.key === " " || e.key === "Spacebar" || e.key === "ArrowRight") {
        e.preventDefault();
        session.skip();
      } else if (e.key === "Tab") {
        e.preventDefault();
        try {
          skipBtn.focus({ preventScroll: true });
        } catch {}
      }
    };
    window.addEventListener("keydown", onKey, true);
    session.cleanup.push(() => window.removeEventListener("keydown", onKey, true));

    // A hidden tab should never hold the game hostage; bail out when the tab is backgrounded.
    const onVis = () => {
      if (document.hidden) session.skip();
    };
    document.addEventListener("visibilitychange", onVis);
    session.cleanup.push(() => document.removeEventListener("visibilitychange", onVis));

    (async () => {
      const THREE = await loadThree();
      if (session.done) return;

      const lowPower = isLowPower();
      const canvas = el.querySelector(".cine-canvas");
      let renderer;
      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: !lowPower,
          alpha: false,
          stencil: false,
          powerPreference: "high-performance",
        });
      } catch {
        finishSession(session, false);
        return;
      }
      session.renderer = renderer;

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowPower ? 1.25 : 1.5));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.shadowMap.enabled = !lowPower;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      let world;
      let story;
      try {
        const T = makeTextures(THREE);
        world = buildWorld(THREE, { kind, payload: payload || {}, T, lowPower });
        session.scene = world.scene;
        story = STORIES[kind](world, payload || {});
      } catch {
        finishSession(session, false);
        return;
      }

      const onLost = (e) => {
        try {
          e.preventDefault();
        } catch {}
        finishSession(session, true);
      };
      canvas.addEventListener("webglcontextlost", onLost);
      session.cleanup.push(() => canvas.removeEventListener("webglcontextlost", onLost));

      function layout() {
        const de = document.documentElement;
        const w = Math.max(1, Math.round(de.clientWidth || window.innerWidth));
        const h = Math.max(1, Math.round(de.clientHeight || window.innerHeight));
        // Pin the overlay + canvas to the real layout viewport even if the page behind has odd metrics.
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        renderer.setSize(w, h, false);
        world.resize(w, h);
      }
      window.addEventListener("resize", layout);
      session.cleanup.push(() => window.removeEventListener("resize", layout));
      layout();

      const capEl = el.querySelector("#cineCaption");
      const stampEl = el.querySelector(".cine-stamp");
      const titleEl = el.querySelector(".cine-title");
      const barEl = el.querySelector(".cine-bar i");
      const showTitle = !!(meta.title && story.titleAt != null);

      let beatIdx = -1;
      function setBeat(i) {
        if (i === beatIdx) return;
        beatIdx = i;
        const b = story.beats[i];
        capEl.textContent = b ? b.text : "";
        capEl.classList.remove("in");
        if (b) {
          void capEl.offsetWidth;
          capEl.classList.add("in");
        }
      }

      const dur = story.duration;
      let stampShown = false;
      let first = true;
      let prev = null;
      let t = 0;

      function frame(ms) {
        if (session.done) return;
        try {
          if (first) {
            // First real frame is ready: fade the overlay in over the live page.
            first = false;
            el.classList.add("on");
          }
          if (prev == null) prev = ms;
          const dt = Math.max(0, Math.min(0.05, (ms - prev) / 1000));
          prev = ms;
          t = Math.min(dur, t + dt);

          world.tick(t);
          story.update(t);

          let bi = 0;
          for (let i = 0; i < story.beats.length; i++) if (t >= story.beats[i].at) bi = i;
          setBeat(bi);

          if (story.stamp && !stampShown && t >= story.stamp.at) {
            stampShown = true;
            stampEl.textContent = story.stamp.text;
            stampEl.className = `cine-stamp on ${story.stamp.cls || ""}`;
          }
          if (showTitle && t >= story.titleAt) {
            titleEl.classList.add("on");
            el.classList.add("titled");
          }
          barEl.style.transform = `scaleX(${Math.max(0, Math.min(1, t / dur)).toFixed(3)})`;

          renderer.render(world.scene, world.camera);

          if (t >= dur) {
            finishSession(session, true);
            return;
          }
          session.raf = requestAnimationFrame(frame);
        } catch {
          finishSession(session, false);
        }
      }
      session.raf = requestAnimationFrame(frame);
    })().catch(() => finishSession(session, false));
  });
}

export function activeKind() {
  return active ? active.kind : null;
}

export function reducedMotion() {
  return prefersReduced();
}

/* Small public hook for tests and for anyone poking at the console. */
if (typeof window !== "undefined") {
  window.__awaaz3d = {
    play,
    skip: skipActive,
    isActive,
    activeKind,
    supported: cutscenesSupported,
    enabled: cutscenesEnabled,
    setEnabled: setCutscenesEnabled,
    autoOn: cutsceneAutoOn,
    reducedMotion,
    isLowPower,
  };
}
