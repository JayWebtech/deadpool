// The graveyard: a Three.js night scene where every headstone is a dead Solana token.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CAUSE_COLOR = { rug: 0xff5a47, whale: 0x6fb7ff, ghost: 0xbdf3ff, bleed: 0xd2a66b };
const DISTRICT = { rug: [-1, 1], bleed: [1, 1], whale: [-1, -1], ghost: [1, -1] }; // [x side, z side]
const COLS = 5, DX = 3.1, DZ = 4.0, PATH = 2.2;

const usd = (x) => (x >= 1e9 ? (x / 1e9).toFixed(1) + 'B' : x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(0) + 'K' : Math.round(x) + '');
const ymd = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const yr = (t) => new Date(t * 1000).toISOString().slice(0, 7);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const glowTex = canvasTex(128, 128, (x) => {
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
});
const fogTex = canvasTex(128, 128, (x) => {
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
});
const stoneTex = canvasTex(256, 256, (x, w, h) => {
  const r = rng(7);
  x.fillStyle = "#c4c3bb"; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    const v = 150 + r() * 90 | 0;
    x.fillStyle = `rgba(${v},${v},${v - 6},${0.18 + r() * 0.2})`;
    x.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
  }
  for (let i = 0; i < 40; i++) { // lichen
    x.fillStyle = `rgba(${90 + r() * 40},${110 + r() * 40},60,${0.15 + r() * 0.2})`;
    x.beginPath(); x.arc(r() * w, r() * h, 2 + r() * 10, 0, 7); x.fill();
  }
});
stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
const ghostTex = canvasTex(128, 160, (x) => {
  x.shadowColor = 'rgba(190,255,230,.9)'; x.shadowBlur = 18;
  x.fillStyle = 'rgba(235,255,248,.92)';
  x.beginPath(); x.moveTo(24, 150); x.lineTo(24, 64); x.bezierCurveTo(24, 10, 104, 10, 104, 64); x.lineTo(104, 150);
  for (let i = 0; i < 5; i++) x.quadraticCurveTo(104 - i * 16 - 8, 132 + (i % 2 ? 12 : -12), 104 - (i + 1) * 16, 150);
  x.closePath(); x.fill();
  x.shadowBlur = 0; x.fillStyle = 'rgba(10,20,20,.9)';
  x.beginPath(); x.ellipse(50, 66, 8, 12, 0, 0, 7); x.ellipse(78, 66, 8, 12, 0, 0, 7); x.fill();
  x.beginPath(); x.ellipse(64, 98, 7, 10, 0, 0, 7); x.fill();
});

function epitaph(g) {
  if (g.cause === 'rug') return `Fell ${(g.maxDrop * 100).toFixed(0)}% in two days`;
  if (g.cause === 'whale') return `Top 10 held ${g.top10?.toFixed(0)}%`;
  if (g.cause === 'ghost') return `Silent ${Math.round(g.daysDead)} days`;
  return `Bled out over ${Math.max(1, Math.round(g.bleedDays))} days`;
}

function engraving(lines, { w = 256, h = 320 } = {}) {
  return canvasTex(w, h, (x) => {
    x.textAlign = 'center';
    for (const [txt, y, font, col] of lines) {
      let size = parseFloat(font.match(/(\d+)px/)[1]);
      const fam = font.replace(/^.*?\d+px\s*/, ''), pre = font.match(/^(.*?)\d+px/)[1];
      do { x.font = `${pre}${size}px ${fam}`; size -= 2; } while (x.measureText(txt).width > w - 30 && size > 10);
      x.fillStyle = 'rgba(255,255,255,.22)'; x.fillText(txt, w / 2, y + 1.6);
      x.fillStyle = col || 'rgba(22,24,24,.88)'; x.fillText(txt, w / 2, y);
    }
  });
}

function graveTex(g) {
  return engraving([
    ['R · I · P', 44, '28px "IM Fell English SC", serif'],
    ['$' + g.symbol, 102, '46px "IM Fell English SC", serif'],
    [`${yr(g.bornT)} – ${ymd(g.deathT)}`, 140, '19px "IBM Plex Mono", monospace'],
    [`-${(g.drawdown * 100).toFixed(1)}%`, 196, '600 34px "IBM Plex Mono", monospace', 'rgba(110,18,12,.9)'],
    [`best day $${usd(g.peakVol)}`, 232, '19px "IBM Plex Mono", monospace'],
    [epitaph(g), 280, 'italic 21px "IM Fell English", serif'],
  ]);
}

export function createWorld(canvas, { onPick, onHover }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.55;

  const scene = new THREE.Scene();
  const FOG = 0x101c20;
  scene.fog = new THREE.FogExp2(FOG, 0.016);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 700);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 3;
  controls.maxDistance = 90;

  // Sky, stars, moon
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, fog: false, depthWrite: false,
      uniforms: { top: { value: new THREE.Color(0x02050a) }, mid: { value: new THREE.Color(0x0c1a22) }, bottom: { value: new THREE.Color(FOG) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top, mid, bottom; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.08 ? mix(mid, top, smoothstep(.08,.6,h)) : mix(bottom, mid, smoothstep(-.05,.08,h)); gl_FragColor = vec4(c,1.); }',
    }),
  );
  scene.add(sky);
  {
    const r = rng(3), pos = [];
    for (let i = 0; i < 2500; i++) {
      const th = r() * Math.PI * 2, ph = Math.acos(0.15 + r() * 0.85);
      pos.push(450 * Math.sin(ph) * Math.cos(th), 450 * Math.cos(ph), 450 * Math.sin(ph) * Math.sin(th));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 1.3, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));
  }
  const moonPos = new THREE.Vector3(-90, 85, -230);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 16), new THREE.MeshBasicMaterial({ color: 0xf2eedc, fog: false }));
  moon.position.copy(moonPos);
  scene.add(moon);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x9fc4ff, fog: false, transparent: true, opacity: 0.55, depthWrite: false }));
  halo.scale.setScalar(80); halo.position.copy(moonPos); scene.add(halo);

  const hemi = new THREE.HemisphereLight(0x7a9cc0, 0x1a2416, 1.5);
  scene.add(hemi);
  const moonLight = new THREE.DirectionalLight(0xb8ceff, 2.8);
  moonLight.position.copy(moonPos).normalize().multiplyScalar(60);
  moonLight.castShadow = true;
  Object.assign(moonLight.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 160 });
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.bias = -0.0005;
  scene.add(moonLight);

  // State
  const graves = new Map(); // id -> {g, group, mats, H, pos}
  const pickables = [];
  const animated = { wisps: [], cracks: [], lanterns: [], fog: [], beams: [] };
  let bounds = { x: 20, zFront: 20, zBack: -20 };
  let tween = null, flash = 0, hovered = null;
  const world = new THREE.Group();
  scene.add(world);
  const yardStuff = new THREE.Group();
  world.add(yardStuff);

  const stoneBase = new THREE.MeshStandardMaterial({ map: stoneTex, bumpMap: stoneTex, bumpScale: 0.6, roughness: 0.96, metalness: 0 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x15181a, roughness: 0.55, metalness: 0.7 });
  const bark = new THREE.MeshStandardMaterial({ color: 0x1b1612, roughness: 1 });

  function buildGrave(g) {
    const r = rng(hash(g.id));
    const grp = new THREE.Group();
    const mat = stoneBase.clone();
    const tint = { rug: 0xa49c95, whale: 0x98a4ad, ghost: 0xb3b9b2, bleed: 0xaaa392 }[g.cause];
    mat.color = new THREE.Color(tint).offsetHSL(0, 0, (r() - 0.5) * 0.08);
    const H = 1.25 + Math.max(0, Math.log10(Math.max(g.peakVol, 1)) - 4) * 0.5;
    const add = (geo, m = mat, p = [0, 0, 0], rot = [0, 0, 0]) => {
      const me = new THREE.Mesh(geo, m);
      me.position.set(...p); me.rotation.set(...rot);
      me.castShadow = me.receiveShadow = true;
      me.userData.id = g.id;
      grp.add(me); pickables.push(me);
      return me;
    };
    let face;
    if (g.cause === 'whale') {
      add(new THREE.BoxGeometry(1.6, 0.4, 1.6), mat, [0, 0.2, 0]);
      add(new THREE.BoxGeometry(1.2, 1.05, 1.2), mat, [0, 0.92, 0]);
      const sh = new THREE.CylinderGeometry(0.32, 0.5, H * 1.5, 4, 1); sh.rotateY(Math.PI / 4);
      add(sh, mat, [0, 1.45 + H * 0.75, 0]);
      const tip = new THREE.ConeGeometry(0.32, 0.45, 4); tip.rotateY(Math.PI / 4);
      add(tip, mat, [0, 1.45 + H * 1.5 + 0.22, 0]);
      face = { y: 0.92, z: 0.601, h: 1.0 };
      g._top = 1.45 + H * 1.5 + 0.5;
    } else if (g.cause === 'rug') {
      const lower = H * 0.6;
      add(new THREE.BoxGeometry(1.3, lower, 0.3), mat, [0, lower / 2, 0]);
      const crack = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.05, 0.32), new THREE.MeshStandardMaterial({ color: 0x220400, emissive: 0xff3b1f, emissiveIntensity: 1.6 }));
      crack.position.y = lower; grp.add(crack); animated.cracks.push(crack);
      add(new THREE.BoxGeometry(1.3, H * 0.42, 0.3), mat, [0.55 * (r() > 0.5 ? 1 : -1), 0.17, -0.75], [-Math.PI / 2 + 0.12, 0, (r() - 0.5) * 0.7]);
      face = { y: lower / 2, z: 0.151, h: lower * 0.95 };
      g._top = lower + 0.3;
    } else if (g.cause === 'ghost') {
      add(new THREE.BoxGeometry(1.25, 1.05, 0.5), mat, [0, 0.52, 0]);
      add(new THREE.BoxGeometry(0.3, H * 1.1, 0.26), mat, [0, 1.05 + H * 0.55, 0]);
      add(new THREE.BoxGeometry(1.05, 0.26, 0.26), mat, [0, 1.05 + H * 0.8, 0]);
      face = { y: 0.52, z: 0.251, h: 1.0 };
      g._top = 1.05 + H * 1.1;
      const w = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x9ff7ff, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
      w.scale.setScalar(0.9); w.position.set(0, g._top + 0.8, 0.2); w.userData.base = w.position.y; w.userData.phase = r() * 6;
      grp.add(w); animated.wisps.push(w);
    } else {
      const body = H - 0.65;
      add(new THREE.BoxGeometry(1.3, body, 0.3), mat, [0, body / 2, 0]);
      const top = new THREE.CylinderGeometry(0.65, 0.65, 0.3, 28, 1, false, Math.PI / 2, Math.PI); top.rotateX(Math.PI / 2);
      add(top, mat, [0, body, 0]);
      face = { y: body / 2 + 0.25, z: 0.151, h: Math.min(body + 0.45, 1.5) };
      g._top = H;
      grp.position.y = -0.12;
      grp.rotation.x = -0.06 - r() * 0.08;
    }
    // engraved face
    const fh = face.h, fw = Math.min(1.15, fh * 0.8);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(fw, fw / 0.8), new THREE.MeshStandardMaterial({ map: graveTex(g), transparent: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
    plate.position.set(0, face.y, face.z);
    plate.userData.id = g.id; grp.add(plate); pickables.push(plate);
    // burial mound: fresh dirt for the recently dead, grass for the old
    const fresh = g.daysDead < 45;
    const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10), new THREE.MeshStandardMaterial({ color: fresh ? 0x3a281b : 0x1f2b1c, roughness: 1 }));
    mound.scale.set(0.72, 0.17, 1.2); mound.position.set(0, 0, 1.4); mound.receiveShadow = true; grp.add(mound);
    grp.rotation.y = (r() - 0.5) * 0.18;
    grp.rotation.z = (r() - 0.5) * (g.cause === 'bleed' ? 0.12 : 0.05);
    return { group: grp, mat, H };
  }

  function signpost(text, color, x, z) {
    const grp = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x2b2117, roughness: 1 });
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.6, 0.14), wood); post.position.y = 1.3; post.castShadow = true; grp.add(post);
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.62, 0.08), wood); board.position.set(0, 2.25, 0.08); board.castShadow = true; grp.add(board);
    const tex = engraving([[text.toUpperCase(), 44, '38px "IM Fell English SC", serif', '#' + color.toString(16).padStart(6, '0')]], { w: 512, h: 72 });
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.4), new THREE.MeshStandardMaterial({ map: tex, transparent: true, emissive: color, emissiveIntensity: 0.25, emissiveMap: tex }));
    lbl.position.set(0, 2.25, 0.13); grp.add(lbl);
    grp.position.set(x, 0, z); grp.rotation.y = (x > 0 ? -1 : 1) * 0.25;
    return grp;
  }

  function tree(seed, x, z, s = 1) {
    const r = rng(seed), root = new THREE.Object3D(), meshes = [];
    const branch = (parent, len, rad, depth) => {
      const o = new THREE.Object3D(); parent.add(o);
      const geo = new THREE.CylinderGeometry(rad * 0.55, rad, len, 5); geo.translate(0, len / 2, 0);
      meshes.push([geo, o]);
      if (!depth) return;
      const n = depth > 3 ? 2 : 3;
      for (let i = 0; i < n; i++) {
        const c = new THREE.Object3D(); o.add(c);
        c.position.y = len * (0.55 + r() * 0.4);
        c.rotation.set((r() - 0.5) * 1.6, r() * Math.PI * 2, 0.35 + r() * 0.6);
        branch(c, len * (0.62 + r() * 0.15), rad * 0.6, depth - 1);
      }
    };
    branch(root, 3.2 * s, 0.32 * s, 5);
    root.updateMatrixWorld(true);
    const merged = mergeGeometries(meshes.map(([g, o]) => g.applyMatrix4(o.matrixWorld)));
    const m = new THREE.Mesh(merged, bark); m.castShadow = true; m.position.set(x, -0.1, z); m.rotation.y = r() * 6;
    return m;
  }

  function lantern(x, z, h = 2.4) {
    const grp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, h, 6), iron); pole.position.y = h / 2; grp.add(pole);
    const cage = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.32), new THREE.MeshStandardMaterial({ color: 0x332211, emissive: 0xffa64d, emissiveIntensity: 1.4, transparent: true, opacity: 0.9 }));
    cage.position.y = h + 0.2; grp.add(cage);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffaa55, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(2.2); glow.position.y = h + 0.2; grp.add(glow);
    const light = new THREE.PointLight(0xff9a40, 9, 16, 1.8); light.position.y = h + 0.2; grp.add(light);
    animated.lanterns.push({ light, glow, seed: Math.random() * 10 });
    grp.position.set(x, 0, z);
    return grp;
  }

  function ground() {
    const geo = new THREE.PlaneGeometry(320, 320, 220, 220); geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position, col = [];
    const grassA = new THREE.Color(0x1a2618), grassB = new THREE.Color(0x27331f), dirt = new THREE.Color(0x3b3226), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const dx = Math.max(0, Math.abs(x) - bounds.x - 4), dz = Math.max(0, z - bounds.zFront - 14, bounds.zBack - 4 - z);
      const d = Math.hypot(dx, dz);
      const n = Math.sin(x * 0.09 + Math.sin(z * 0.05) * 2) * Math.cos(z * 0.08) + 0.5 * Math.sin(x * 0.27 + z * 0.19);
      const hill = Math.min(1, d / 40);
      p.setY(i, 0.05 * Math.sin(x * 1.3) * Math.cos(z * 1.1) + hill * hill * (6 + 7 * n));
      const inYard = Math.abs(x) < bounds.x && z < bounds.zFront + 10 && z > bounds.zBack;
      const path = inYard && (Math.abs(x) < PATH * 0.75 || Math.abs(z) < PATH * 0.6);
      c.copy(grassA).lerp(grassB, 0.5 + 0.5 * Math.sin(x * 0.7 + z * 0.4) * Math.cos(z * 0.33));
      if (path) c.copy(dirt).offsetHSL(0, 0, (Math.sin(x * 3 + z * 5) * 0.02));
      col.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    m.receiveShadow = true;
    return m;
  }

  function grass() {
    const N = 9000, geo = new THREE.ConeGeometry(0.025, 0.26, 3); geo.translate(0, 0.13, 0);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x3a4a2c, roughness: 1 }), N);
    const r = rng(11), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    let k = 0;
    while (k < N) {
      const x = (r() - 0.5) * (bounds.x * 2 + 10), z = bounds.zBack - 3 + r() * (bounds.zFront - bounds.zBack + 16);
      if (Math.abs(x) < PATH * 0.85 || Math.abs(z) < PATH * 0.7) continue;
      e.set((r() - 0.5) * 0.5, r() * 6, (r() - 0.5) * 0.5); q.setFromEuler(e);
      const s = 0.5 + r() * 0.6;
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * (0.6 + r() * 0.6), s));
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, c.setHSL(0.22 + r() * 0.08, 0.3, 0.12 + r() * 0.12));
      k++;
    }
    return mesh;
  }

  function fence() {
    const grp = new THREE.Group();
    const { x: X, zFront: ZF, zBack: ZB } = bounds;
    const pts = [];
    const seg = (ax, az, bx, bz, gap) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / 0.42);
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (gap && Math.abs(x) < 2.9) continue;
        pts.push([x, z]);
      }
      const rails = gap ? [[ax, -2.9], [2.9, bx]] : [[0, 1]];
      for (const [s, e] of rails) {
        for (const y of [0.35, 1.45]) {
          const [x0, z0, x1, z1] = gap ? [s, az, e, bz] : [ax, az, bx, bz];
          const L = Math.hypot(x1 - x0, z1 - z0);
          const rail = new THREE.Mesh(new THREE.BoxGeometry(L, 0.05, 0.05), iron);
          rail.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); rail.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
          grp.add(rail);
        }
      }
    };
    seg(-X, ZF, X, ZF, true); seg(-X, ZB, X, ZB); seg(-X, ZB, -X, ZF); seg(X, ZB, X, ZF);
    const bar = new THREE.CylinderGeometry(0.025, 0.025, 1.7, 5); bar.translate(0, 0.85, 0);
    const spike = new THREE.ConeGeometry(0.06, 0.22, 4); spike.translate(0, 1.8, 0);
    const bars = new THREE.InstancedMesh(mergeGeometries([bar, spike]), iron, pts.length);
    const m = new THREE.Matrix4();
    pts.forEach(([x, z], i) => { m.makeRotationZ(Math.sin(x * 3.1 + z) * 0.04); m.setPosition(x, 0, z); bars.setMatrixAt(i, m); });
    bars.castShadow = true;
    grp.add(bars);
    // gate
    const pillar = new THREE.BoxGeometry(0.9, 3.6, 0.9);
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(pillar, stoneBase.clone()); p.material.color.set(0x77756f);
      p.position.set(s * 3.35, 1.8, ZF); p.castShadow = true; grp.add(p);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.6, 4), p.material); cap.rotation.y = Math.PI / 4; cap.position.set(s * 3.35, 3.9, ZF); grp.add(cap);
      grp.add(lantern(s * 3.35, ZF + 0.7, 2.2));
    }
    const arch = new THREE.Mesh(new THREE.TorusGeometry(3.35, 0.09, 8, 48, Math.PI), iron); arch.position.set(0, 3.6, ZF); grp.add(arch);
    const tex = engraving([['DEADPOOL', 58, '68px "IM Fell English SC", serif', '#e8e2d0']], { w: 512, h: 84 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.75), new THREE.MeshStandardMaterial({ map: tex, transparent: true, emissive: 0xe8e2d0, emissiveMap: tex, emissiveIntensity: 0.35, side: THREE.DoubleSide }));
    sign.position.set(0, 5.35, ZF); grp.add(sign);
    return grp;
  }

  function fogBank() {
    const r = rng(21);
    for (let i = 0; i < 46; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fogTex, color: 0x9fb6b4, transparent: true, opacity: 0.05 + r() * 0.07, depthWrite: false }));
      const sc = 12 + r() * 18; s.scale.set(sc, sc * 0.4, 1);
      s.position.set((r() - 0.5) * 110, 0.6 + r() * 1.8, bounds.zBack - 10 + r() * (bounds.zFront - bounds.zBack + 40));
      s.userData.v = 0.2 + r() * 0.4;
      world.add(s); animated.fog.push(s);
    }
  }

  function fireflies() {
    const N = 260, r = rng(5), pos = [], seed = [];
    for (let i = 0; i < N; i++) { pos.push((r() - 0.5) * (bounds.x * 2 + 16), 0.3 + r() * 3.5, bounds.zBack - 6 + r() * (bounds.zFront - bounds.zBack + 18)); seed.push(r()); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xb8ff7a) } },
      vertexShader: `uniform float uTime; attribute float aSeed; varying float vA;
        void main(){ vec3 p = position; p.y += sin(uTime*.7 + aSeed*40.)*.5; p.x += sin(uTime*.25 + aSeed*61.)*1.2; p.z += cos(uTime*.21 + aSeed*17.)*1.2;
        vec4 mv = modelViewMatrix * vec4(p,1.); gl_PointSize = 70. / -mv.z; gl_Position = projectionMatrix * mv;
        vA = pow(.5 + .5*sin(uTime*1.6 + aSeed*90.), 3.); }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, 0., d) * vA; gl_FragColor = vec4(uColor * a, a); }`,
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    world.add(pts);
    return mat;
  }

  // Candle that burns with the token's volume during Death Replay.
  const candle = new THREE.Group();
  {
    const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.32, 10), new THREE.MeshStandardMaterial({ color: 0xe8e0c8, roughness: 0.6 }));
    wax.position.y = 0.16; candle.add(wax);
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffb860, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    flame.position.y = 0.42; flame.scale.set(0.35, 0.6, 1); candle.add(flame);
    const light = new THREE.PointLight(0xffa040, 6, 7, 1.6); light.position.y = 0.5; candle.add(light);
    candle.userData = { flame, light, life: 1 };
    candle.visible = false;
    scene.add(candle);
  }
  const ghost = new THREE.Sprite(new THREE.SpriteMaterial({ map: ghostTex, transparent: true, opacity: 0, depthWrite: false }));
  ghost.scale.set(1.3, 1.6, 1); ghost.visible = false; scene.add(ghost);
  let ghostAnim = null;

  let fireflyMat = null;
  const reserved = new THREE.Group();
  scene.add(reserved);

  function setGraves(list) {
    // layout by cause district
    const byCause = { rug: [], bleed: [], whale: [], ghost: [] };
    for (const g of list) (byCause[g.cause] || byCause.bleed).push(g);
    const rows = (n) => Math.max(1, Math.ceil(n / COLS));
    const frontRows = Math.max(rows(byCause.rug.length), rows(byCause.bleed.length));
    const backRows = Math.max(rows(byCause.whale.length), rows(byCause.ghost.length));
    bounds = { x: PATH + COLS * DX + 1.6, zFront: PATH + frontRows * DZ + 1.8, zBack: -(PATH + backRows * DZ + 1.8) };

    for (const [cause, arr] of Object.entries(byCause)) {
      const [sx, sz] = DISTRICT[cause];
      arr.sort((a, b) => b.peakVol - a.peakVol).forEach((g, i) => {
        const col = i % COLS, row = Math.floor(i / COLS);
        const r = rng(hash(g.id) + 1);
        const x = sx * (PATH + DX / 2 + col * DX) + (r() - 0.5) * 0.5;
        const z = sz > 0 ? PATH + DZ * 0.35 + row * DZ + (r() - 0.5) * 0.4 : -(PATH + DZ * 0.95 + row * DZ) + (r() - 0.5) * 0.4;
        const built = buildGrave(g);
        built.group.position.x = x; built.group.position.z = z;
        yardStuff.add(built.group);
        graves.set(g.id, { g, ...built, pos: new THREE.Vector3(x, 0, z) });
      });
      if (arr.length) {
        const cx = sx * (PATH + 0.9), cz = sz > 0 ? PATH + 0.9 : -PATH - 0.9;
        yardStuff.add(signpost(`${{ rug: 'Sudden Collapse', bleed: 'Slow Bleed', whale: 'Choked by Whales', ghost: 'Ghost Pools' }[cause]}`, CAUSE_COLOR[cause], cx + sx * 1.6, cz));
      }
    }
    world.add(ground(), grass(), fence());
    yardStuff.add(lantern(-PATH * 0.95, PATH * 0.95), lantern(PATH * 0.95, -PATH * 0.95), lantern(-bounds.x + 1, bounds.zBack + 1, 2.6), lantern(bounds.x - 1, bounds.zFront - 1, 2.6));
    const r = rng(42);
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (bounds.x + 3 + r() * 16), z = bounds.zBack - 4 + r() * (bounds.zFront - bounds.zBack + 8);
      world.add(tree(100 + i, x, z, 0.8 + r() * 0.6));
    }
    world.add(tree(7, -bounds.x + 2.5, bounds.zBack + 2.5, 1.3), tree(9, bounds.x - 2.2, -1.5, 1.0));
    fogBank();
    fireflyMat = fireflies();
    home(true);
  }

  function home(instant) {
    const pos = new THREE.Vector3(0, 13, bounds.zFront + 24), target = new THREE.Vector3(0, 0.5, (bounds.zFront + bounds.zBack) / 2 + 4);
    if (instant) { camera.position.copy(pos); controls.target.copy(target); } else flyTo(pos, target);
  }

  function flyTo(pos, target, dur = 1.6) {
    tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: target, start: performance.now(), dur: dur * 1000 };
  }

  function focus(id) {
    const v = graves.get(id);
    if (!v) return;
    const t = v.pos.clone().setY(v.g._top * 0.45);
    const panelShift = innerWidth > 900 ? 1.9 : 0;
    flyTo(t.clone().add(new THREE.Vector3(panelShift, 1.9 + v.g._top * 0.2, 6.2)), t.clone().add(new THREE.Vector3(panelShift, 0, 0)));
    // candle on the mound
    candle.position.copy(v.pos).add(new THREE.Vector3(0.42, 0.1, 1.15));
    candle.visible = true;
    setLife(1);
  }

  function setLife(life) {
    const { flame, light } = candle.userData;
    candle.userData.life = life;
    const l = Math.max(0, Math.min(1, life));
    flame.visible = l > 0.01;
    flame.scale.set(0.18 + 0.3 * l, 0.25 + 0.55 * l, 1);
    light.intensity = 0.4 + 9 * l;
  }

  function raiseGhost(id) {
    const v = graves.get(id);
    if (!v) return;
    ghost.position.copy(v.pos).setY(0.4).add(new THREE.Vector3(0, 0, 1.0));
    ghost.visible = true;
    ghostAnim = { start: performance.now() };
    flash = 1;
  }

  function filter(fn) {
    for (const v of graves.values()) v.group.visible = fn ? fn(v.g) : true;
  }

  function setHover(id) {
    if (hovered === id) return;
    if (hovered && graves.get(hovered)) graves.get(hovered).mat.emissive.set(0x000000);
    hovered = id;
    if (id && graves.get(id)) graves.get(id).mat.emissive.set(0x1c2a20);
  }

  // A plot reserved outside the gate for a living token, joined by ghost-light to the deaths it resembles.
  function reservePlot(token, matches, risk) {
    clearPlot();
    const color = risk >= 65 ? 0xff5a47 : risk >= 45 ? 0xffb347 : 0xa8ff60;
    const z = bounds.zFront + 5.5, x = -5.5; // left of the gate, clear of the side panel
    const pit = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 2.3), new THREE.MeshBasicMaterial({ color: 0x050403 }));
    pit.position.set(x, 0.03, z + 1.4); reserved.add(pit);
    const pile = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), new THREE.MeshStandardMaterial({ color: 0x3a281b, roughness: 1 }));
    pile.scale.set(0.8, 0.45, 1.1); pile.position.set(x - 1.5, 0, z + 1.3); reserved.add(pile);
    const mat = stoneBase.clone(); mat.color.set(0xa9a59a);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.8, 0.3), mat); slab.position.set(x, 0.9, z); slab.castShadow = true; reserved.add(slab);
    const tex = engraving([
      ['RESERVED', 50, '34px "IM Fell English SC", serif'],
      ['$' + token.symbol, 112, '44px "IM Fell English SC", serif'],
      [`${risk}/100 resemblance`, 170, '600 24px "IBM Plex Mono", monospace', risk >= 65 ? 'rgba(110,18,12,.9)' : undefined],
      [`to $${matches[0]?.symbol || '?'}`, 206, '20px "IBM Plex Mono", monospace'],
      ['still breathing', 268, 'italic 24px "IM Fell English", serif'],
    ]);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.44), new THREE.MeshStandardMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));
    plate.position.set(x, 0.9, z + 0.151); reserved.add(plate);
    const l = new THREE.PointLight(color, 14, 10, 1.6); l.position.set(x, 2.4, z + 1.5); reserved.add(l);
    const from = new THREE.Vector3(x, 1.9, z);
    matches.slice(0, 3).forEach((m, i) => {
      const v = graves.get(m.id);
      if (!v) return;
      const to = v.pos.clone().setY(v.g._top + 0.2);
      const mid = from.clone().lerp(to, 0.5).setY(9 + i * 2);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), 64, 0.045 + 0.03 * (3 - i), 6),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      reserved.add(tube); animated.beams.push(tube);
    });
    flyTo(new THREE.Vector3(x + 4, 7, z + 15), new THREE.Vector3(x + 7, 1, z - 8));
  }
  function clearPlot() {
    reserved.clear();
    animated.beams.length = 0;
  }

  // Interaction
  // Keyboard walking: WASD / arrows move, Q/E turn, Shift runs, H returns to the gate.
  const keys = new Set();
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  addEventListener('keydown', (e) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'h') return home();
    if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
      keys.add(k);
      if (k.startsWith('arrow')) e.preventDefault();
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  const fwd = new THREE.Vector3(), side = new THREE.Vector3(), step = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function walk(dt) {
    if (!keys.size) return;
    const f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    const r = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
    const turn = (keys.has('e') || keys.has('arrowright') ? 1 : 0) - (keys.has('q') || keys.has('arrowleft') ? 1 : 0);
    if (!f && !r && !turn) return;
    tween = null;
    if (turn) { // orbit the view around the camera itself, like turning your head
      const off = controls.target.clone().sub(camera.position).applyAxisAngle(UP, -turn * dt * 1.6);
      controls.target.copy(camera.position).add(off);
    }
    camera.getWorldDirection(fwd).setY(0).normalize();
    side.crossVectors(fwd, UP);
    const speed = (keys.has('shift') ? 25 : 10) * dt;
    step.copy(fwd).multiplyScalar(f * speed).addScaledVector(side, r * speed);
    // stay inside the hills around the yard
    const nx = THREE.MathUtils.clamp(camera.position.x + step.x, -bounds.x - 20, bounds.x + 20);
    const nz = THREE.MathUtils.clamp(camera.position.z + step.z, bounds.zBack - 20, bounds.zFront + 40);
    step.set(nx - camera.position.x, 0, nz - camera.position.z);
    camera.position.add(step);
    controls.target.add(step);
  }

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null, pending = null;
  const pickAt = (cx, cy) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, false).find((h) => h.object.parent.visible);
    return hit?.object.userData.id || null;
  };
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) {
      const id = pickAt(e.clientX, e.clientY);
      if (id) onPick(graves.get(id).g);
    }
    down = null;
  });
  canvas.addEventListener('pointermove', (e) => { pending = e; });
  canvas.addEventListener('pointerleave', () => { setHover(null); onHover(null); });

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  let lastT = performance.now() / 1000;
  renderer.setAnimationLoop(() => {
    const t = performance.now() / 1000, dt = Math.min(t - lastT, 0.05);
    lastT = t;
    if (pending) {
      const id = pickAt(pending.clientX, pending.clientY);
      setHover(id);
      canvas.classList.toggle('pointing', !!id);
      onHover(id ? graves.get(id).g : null, pending.clientX, pending.clientY);
      pending = null;
    }
    if (tween) {
      const k = Math.min(1, (performance.now() - tween.start) / tween.dur), e = ease(k);
      camera.position.lerpVectors(tween.p0, tween.p1, e);
      controls.target.lerpVectors(tween.t0, tween.t1, e);
      if (k >= 1) tween = null;
    }
    walk(dt);
    controls.update();
    if (fireflyMat) fireflyMat.uniforms.uTime.value = t;
    for (const w of animated.wisps) { w.position.y = w.userData.base + Math.sin(t * 1.3 + w.userData.phase) * 0.25; w.material.opacity = 0.5 + 0.35 * Math.sin(t * 2 + w.userData.phase); }
    for (const c of animated.cracks) c.material.emissiveIntensity = 1.1 + 0.8 * Math.sin(t * 3 + c.position.y * 9);
    for (const l of animated.lanterns) { const f = 0.85 + 0.15 * Math.sin(t * 13 + l.seed) * Math.sin(t * 7.3 + l.seed * 2); l.light.intensity = 9 * f; l.glow.material.opacity = 0.6 * f; }
    for (const f of animated.fog) { f.position.x += f.userData.v * dt; if (f.position.x > 60) f.position.x = -60; }
    for (const b of animated.beams) b.material.opacity = 0.45 + 0.3 * Math.sin(t * 3);
    if (candle.visible) { const fl = candle.userData.flame; if (fl.visible) fl.position.x = Math.sin(t * 9) * 0.015; }
    if (ghostAnim) {
      const k = (performance.now() - ghostAnim.start) / 3800;
      ghost.position.y = 0.6 + k * 4;
      ghost.position.x += Math.sin(t * 2) * 0.004;
      ghost.material.opacity = k < 0.2 ? k / 0.2 : Math.max(0, 1 - (k - 0.2) / 0.8);
      if (k >= 1) { ghostAnim = null; ghost.visible = false; }
    }
    if (flash > 0) flash = Math.max(0, flash - dt * 1.8);
    hemi.intensity = 1.5 + flash * 5 * (Math.random() > 0.3 ? 1 : 0.2);
    renderer.render(scene, camera);
  });

  return { setGraves, focus, home, filter, setLife, raiseGhost, reservePlot, clearPlot, hideCandle: () => (candle.visible = false), get graves() { return graves; } };
}
