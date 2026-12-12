// The exhibition in 3D (three.js): the plan's walls raised with their doors, openings and windows cut out, each side in
// its colour; works hung at their real size in a thin frame, room texts and labels as panels, plinths with their work,
// vitrines under glass. Light: an overall light in the chosen warmth, daylight at an hour that falls in only through the
// windows (walls and ceiling cast shadows), spotlights on the works that ask for one. Orbit around the rooms, or walk
// through them at eye height (WASD / arrows, drag to look) without passing through walls. A click on a wall or the floor
// places what is waiting to be placed; works on walls drag along their wall, plinths and vitrines across the floor.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  along, bounds, CEILING_COLOR, FLOOR_COLOR, frame, isWallItem, len, LIGHT, snap, WALL_COLOR, wallHeight,
  type FloorItem, type Item, type Plan, type Pt, type Wall, type WallItem,
} from './plan';

export type Hit = { kind: 'wall'; wall: string; side: 1 | -1; at: number; y: number } | { kind: 'floor'; x: number; y: number };
export interface SceneOptions {
  plan: () => Plan;
  readOnly?: boolean;
  onChange(done: boolean): void;
  onSelect(id: string | null): void;
  /** a click on a wall or the floor while something waits to be placed */
  onPlace(hit: Hit): void;
}
export interface Scene3D {
  rebuild(): void; setMode(m: 'orbit' | 'walk'): void; select(id: string | null): void; arm(what: 'wall' | 'floor' | null): void;
  mode(): 'orbit' | 'walk'; destroy(): void;
}

const EYE = 1.6;
const textures = new Map<string, THREE.Texture>();
const loader = new THREE.TextureLoader();
loader.setCrossOrigin('anonymous');
function picture(url: string, onLoad: () => void): THREE.Texture {
  let t = textures.get(url);
  if (!t) {
    t = loader.load(url, () => onLoad(), undefined, () => undefined);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    textures.set(url, t);
  }
  return t;
}

/** a colour temperature in kelvin as a light's colour (Tanner Helland's fit) */
export function kelvinColor(k: number): THREE.Color {
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = (v: number) => Math.min(255, Math.max(0, v)) / 255;
  return new THREE.Color(c(r), c(g), c(b));
}

/** a wall's face outline in its own coordinates (u along, v up) with doors and openings cut from below, windows as holes */
function wallShape(p: Plan, w: Wall): THREE.Shape {
  const l = len(w); const H = wallHeight(p, w);
  const ops = p.openings.filter((o) => o.wall === w.id).map((o) => {
    const bottom = o.kind === 'window' ? o.sill ?? 0.9 : 0;
    return { u0: Math.max(0.01, o.at - o.w / 2), u1: Math.min(l - 0.01, o.at + o.w / 2), v0: bottom, v1: Math.min(H - 0.05, bottom + o.h), floor: bottom < 0.01 };
  }).filter((o) => o.u1 > o.u0 && o.v1 > o.v0).sort((a, b) => a.u0 - b.u0);
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  for (const o of ops.filter((x) => x.floor)) { s.lineTo(o.u0, 0); s.lineTo(o.u0, o.v1); s.lineTo(o.u1, o.v1); s.lineTo(o.u1, 0); }
  s.lineTo(l, 0); s.lineTo(l, H); s.lineTo(0, H); s.lineTo(0, 0);
  for (const o of ops.filter((x) => !x.floor)) {
    const h = new THREE.Path(); h.moveTo(o.u0, o.v0); h.lineTo(o.u0, o.v1); h.lineTo(o.u1, o.v1); h.lineTo(o.u1, o.v0); h.lineTo(o.u0, o.v0);
    s.holes.push(h);
  }
  return s;
}
/** the matrix from a wall's own coordinates (u along, v up, z out of side 1) into the room, `off` metres out */
function wallMatrix(w: Wall, off: number): THREE.Matrix4 {
  const f = frame(w);
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(f.ux, 0, f.uy), new THREE.Vector3(0, 1, 0), new THREE.Vector3(f.nx, 0, f.ny))
    .setPosition(w.a.x + f.nx * off, 0, w.a.y + f.ny * off);
}

/** a panel of text (a room text or a label) drawn onto a canvas */
function textTexture(it: WallItem): THREE.CanvasTexture {
  const ppm = Math.min(600, 2048 / Math.max(it.w, it.h));   // pixels per metre
  const c = document.createElement('canvas');
  c.width = Math.max(64, Math.round(it.w * ppm)); c.height = Math.max(64, Math.round(it.h * ppm));
  const g = c.getContext('2d')!;
  g.fillStyle = it.color ?? '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  const pad = c.width * 0.06; const small = it.kind === 'label';
  let y = pad;
  const lines = (s: string, px: number, weight: string) => {
    g.font = `${weight} ${px}px Georgia, 'Times New Roman', serif`; g.fillStyle = '#1d1d1f'; g.textBaseline = 'top';
    for (const para of s.split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        const t = line ? `${line} ${word}` : word;
        if (g.measureText(t).width > c.width - 2 * pad && line) { g.fillText(line, pad, y); y += px * 1.3; line = word; } else line = t;
      }
      g.fillText(line, pad, y); y += px * 1.3;
    }
  };
  const base = c.width / (small ? 16 : 24);
  if (it.title) { lines(it.title, base * (small ? 1.1 : 1.7), '600'); y += base * 0.5; }
  if (it.text) lines(it.text, base, '400');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function mountScene(host: HTMLElement, o: SceneOptions): Scene3D {
  host.classList.add('xp-3d');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  host.appendChild(renderer.domElement);
  renderer.domElement.tabIndex = 0;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#d9dde3');
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495;
  let mode: 'orbit' | 'walk' = 'orbit';
  let world = new THREE.Group(); scene.add(world);
  let selected: string | null = null;
  let armed: 'wall' | 'floor' | null = null;
  const objects = new Map<string, THREE.Object3D>();   // item id → its object (to move it while dragging)
  let raf = 0; let dirty = true;
  const P = () => o.plan();

  // ---- building the world -----------------------------------------------------------------------------------
  function rebuild() {
    scene.remove(world);
    world.traverse((x) => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); const ms = Array.isArray(x.material) ? x.material : [x.material]; ms.forEach((m) => { if (m.map && !(m.map instanceof THREE.CanvasTexture)) m.map = null; m.map?.dispose(); m.dispose(); }); } });
    world = new THREE.Group(); scene.add(world); objects.clear();
    const p = P(); const L = { ...LIGHT, ...p.light };
    const b = bounds(p); const cx = (b.x0 + b.x1) / 2; const cz = (b.y0 + b.y1) / 2;
    const size = Math.max(b.x1 - b.x0, b.y1 - b.y0, 4);
    // floor and ceiling (the ceiling seen from below only, but it casts shadows: daylight comes in through the windows)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(size + 40, size + 40), new THREE.MeshStandardMaterial({ color: p.floorColor ?? FLOOR_COLOR, roughness: 0.85 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0, cz); floor.receiveShadow = true; floor.userData = { kind: 'floor' };
    world.add(floor);
    if (p.walls.length) {
      const ceil = new THREE.Mesh(new THREE.PlaneGeometry(b.x1 - b.x0 + 0.6, b.y1 - b.y0 + 0.6),
        new THREE.MeshStandardMaterial({ color: p.ceilingColor ?? CEILING_COLOR, roughness: 0.95, side: THREE.FrontSide, shadowSide: THREE.DoubleSide }));
      ceil.rotation.x = Math.PI / 2; ceil.position.set(cx, p.wallHeight, cz); ceil.castShadow = true; ceil.receiveShadow = true;
      world.add(ceil);
    }
    // walls: each side its own face (and colour), the edges and reveals between them
    const edge = new THREE.MeshStandardMaterial({ color: '#e8e6e1', roughness: 0.9 });
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    for (const w of p.walls) {
      if (len(w) < 0.01) continue;
      const shape = wallShape(p, w);
      for (const side of [1, -1] as const) {
        const face = new THREE.Mesh(new THREE.ShapeGeometry(shape),
          new THREE.MeshStandardMaterial({ color: (side === 1 ? w.color : w.color2) ?? WALL_COLOR, roughness: 0.92, side: side === 1 ? THREE.FrontSide : THREE.BackSide }));
        face.applyMatrix4(wallMatrix(w, (side * w.t) / 2));
        face.castShadow = true; face.receiveShadow = true; face.userData = { kind: 'wall', wall: w.id, side };
        world.add(face);
      }
      const band = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: w.t, bevelEnabled: false }), [hidden, edge]);
      band.applyMatrix4(wallMatrix(w, -w.t / 2));
      band.castShadow = true; band.receiveShadow = true;
      world.add(band);
    }
    // windows: a pane of glass and a slim frame
    const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe3f0', transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0, depthWrite: false });
    for (const op of p.openings.filter((x) => x.kind === 'window')) {
      const w = p.walls.find((x) => x.id === op.wall); if (!w) continue;
      const sill = op.sill ?? 0.9; const h = Math.min(op.h, wallHeight(p, w) - sill - 0.05);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(op.w, h), glass);
      pane.applyMatrix4(wallMatrix(w, 0).multiply(new THREE.Matrix4().makeTranslation(op.at, sill + h / 2, 0)));
      pane.userData = { kind: 'wall', wall: w.id }; // a click on the glass counts as the wall (side from the view)
      world.add(pane);
      const sillMesh = new THREE.Mesh(new THREE.BoxGeometry(op.w + 0.04, 0.03, w.t + 0.08), edge);
      sillMesh.applyMatrix4(wallMatrix(w, 0).multiply(new THREE.Matrix4().makeTranslation(op.at, sill - 0.015, 0)));
      world.add(sillMesh);
    }
    // the light
    const warm = kelvinColor(L.kelvin);
    world.add(new THREE.HemisphereLight(warm, new THREE.Color(p.floorColor ?? FLOOR_COLOR), 0.55 * L.ambient));
    for (const r of p.rooms.slice(0, 12)) {
      const lamp = new THREE.PointLight(warm, 6 * L.ambient * p.wallHeight, 0, 1.6);
      lamp.position.set(r.x, p.wallHeight - 0.3, r.y);
      world.add(lamp);
    }
    if (!p.rooms.length && p.walls.length) { const lamp = new THREE.PointLight(warm, 6 * L.ambient * p.wallHeight, 0, 1.6); lamp.position.set(cx, p.wallHeight - 0.3, cz); world.add(lamp); }
    // daylight at the hour: the sun rises in the east (right of the plan), stands in the south (below) at noon
    const el = Math.sin(((L.hour - 6) / 12) * Math.PI);
    if (L.daylight > 0 && el > 0.02) {
      const az = ((L.hour - 12) / 12) * Math.PI;
      const elev = el * (Math.PI / 3);
      const sun = new THREE.DirectionalLight(new THREE.Color('#fff4e0').lerp(new THREE.Color('#ffb070'), 1 - el), 3.2 * L.daylight * (0.4 + 0.6 * el));
      const dist = size * 1.5 + 10;
      sun.position.set(cx - Math.sin(az) * Math.cos(elev) * dist, Math.sin(elev) * dist, cz + Math.cos(az) * Math.cos(elev) * dist);
      sun.target.position.set(cx, 0, cz);
      sun.castShadow = true;
      const half = size / 2 + 4;
      Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: dist * 2 });
      sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
      world.add(sun, sun.target);
      scene.background = new THREE.Color('#cfdcea');
    } else scene.background = new THREE.Color(L.daylight > 0 ? '#1d2433' : '#d9dde3');
    // what is placed
    let spots = 0;
    for (const it of p.items) {
      const obj = isWallItem(it) ? wallObject(p, it) : floorObject(it);
      if (!obj) continue;
      objects.set(it.id, obj); world.add(obj);
      if (it.spot && L.spots > 0 && spots < 24) { world.add(...spotOn(p, it, warm, L.spots)); spots++; }
    }
    dirty = true;
  }

  const frameMat = new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.6 });
  const greyMat = new THREE.MeshStandardMaterial({ color: '#b9b4ad', roughness: 0.9 });
  function wallObject(p: Plan, it: WallItem): THREE.Object3D | null {
    const w = p.walls.find((x) => x.id === it.wall); if (!w) return null;
    const g = new THREE.Group(); g.userData = { kind: 'item', id: it.id };
    const sel = it.id === selected;
    if (it.kind === 'work') {
      const fr = new THREE.Mesh(new THREE.BoxGeometry(it.w + 0.05, it.h + 0.05, 0.035), frameMat);
      fr.position.z = 0.0175; fr.castShadow = true;
      const img = it.entry?.image ? picture(it.entry.image, () => { dirty = true; }) : null;
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(it.w, it.h), img ? new THREE.MeshStandardMaterial({ map: img, roughness: 0.7 }) : greyMat);
      pic.position.z = 0.036;
      g.add(fr, pic);
    } else {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(it.w, it.h, 0.01), [greyMat, greyMat, greyMat, greyMat, new THREE.MeshStandardMaterial({ map: textTexture(it), roughness: 0.9 }), greyMat]);
      panel.position.z = 0.005;
      g.add(panel);
    }
    if (sel) g.add(outline(it.w + 0.1, it.h + 0.1));
    g.traverse((x) => { x.userData = { kind: 'item', id: it.id }; });
    placeOnWall(g, w, it);
    return g;
  }
  function placeOnWall(g: THREE.Object3D, w: Wall, it: WallItem) {
    const m = wallMatrix(w, (it.side * w.t) / 2);
    if (it.side === -1) m.multiply(new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, 0));
    const local = new THREE.Vector3(it.side === 1 ? it.at : -it.at, it.y, 0);
    g.matrixAutoUpdate = false;
    g.matrix.copy(m).multiply(new THREE.Matrix4().makeTranslation(local.x, local.y, local.z));
    g.matrixWorldNeedsUpdate = true;
  }
  function floorObject(it: FloorItem): THREE.Object3D {
    const g = new THREE.Group(); g.userData = { kind: 'item', id: it.id };
    const white = new THREE.MeshStandardMaterial({ color: it.color ?? '#f6f5f2', roughness: 0.8 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(it.w, it.h, it.d), white);
    base.position.y = it.h / 2; base.castShadow = true; base.receiveShadow = true;
    g.add(base);
    if (it.kind === 'plinth' && it.entry) {
      const ww = it.work ?? { w: Math.min(it.w * 0.8, 0.5), h: 0.6, d: Math.min(it.d * 0.8, 0.4) };
      const img = it.entry.image ? picture(it.entry.image, () => { dirty = true; }) : null;
      const front = img ? new THREE.MeshStandardMaterial({ map: img, roughness: 0.6 }) : greyMat;
      const stone = new THREE.MeshStandardMaterial({ color: '#8d877f', roughness: 0.7 });
      const work = new THREE.Mesh(new THREE.BoxGeometry(ww.w, ww.h, Math.max(0.02, ww.d)), [stone, stone, stone, stone, front, stone]);
      work.position.y = it.h + ww.h / 2; work.castShadow = true;
      g.add(work);
    }
    if (it.kind === 'vitrine') {
      const hood = 0.55;
      const glassBox = new THREE.Mesh(new THREE.BoxGeometry(it.w, hood, it.d),
        new THREE.MeshPhysicalMaterial({ color: '#e6f0f5', transparent: true, opacity: 0.15, roughness: 0.05, depthWrite: false }));
      glassBox.position.y = it.h + hood / 2;
      g.add(glassBox);
      const list = it.entries ?? [];
      const each = Math.min(0.32, (it.w - 0.1) / Math.max(list.length, 1));
      list.forEach((e, i) => {
        const img = e.image ? picture(e.image, () => { dirty = true; }) : null;
        const leaf = new THREE.Mesh(new THREE.PlaneGeometry(each * 0.9, each * 1.2), img ? new THREE.MeshStandardMaterial({ map: img, roughness: 0.8 }) : greyMat);
        leaf.rotation.x = -Math.PI / 2 + 0.35;
        leaf.position.set(-it.w / 2 + 0.05 + each * (i + 0.5), it.h + 0.04, 0);
        g.add(leaf);
      });
    }
    if (it.id === selected) { const ol = outline(it.w + 0.1, it.d + 0.1); ol.rotation.x = -Math.PI / 2; ol.position.y = 0.01; g.add(ol); }
    g.traverse((x) => { x.userData = { kind: 'item', id: it.id }; });
    g.position.set(it.x, 0, it.y); g.rotation.y = (-(it.rot ?? 0) * Math.PI) / 180;
    return g;
  }
  function outline(w: number, h: number) {
    const geo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, h));
    const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#3b6fe0' }));
    l.position.z = 0.04;
    return l;
  }
  function spotOn(p: Plan, it: Item, color: THREE.Color, k: number): THREE.Object3D[] {
    let target: THREE.Vector3; let from: THREE.Vector3;
    if (isWallItem(it)) {
      const w = p.walls.find((x) => x.id === it.wall); if (!w) return [];
      const face = along(w, it.at, it.side, w.t / 2);
      const out = along(w, it.at, it.side, w.t / 2 + 1.6);
      target = new THREE.Vector3(face.x, it.y, face.y); from = new THREE.Vector3(out.x, wallHeight(p, w) - 0.15, out.y);
    } else {
      target = new THREE.Vector3(it.x, it.h + 0.3, it.y); from = new THREE.Vector3(it.x + 1, p.wallHeight - 0.15, it.y + 1);
    }
    const s = new THREE.SpotLight(color, 40 * k, 0, Math.PI / 9, 0.45, 1.5);
    s.position.copy(from); s.target.position.copy(target);
    return [s, s.target];
  }

  // ---- looking around ---------------------------------------------------------------------------------------
  function home() {
    const p = P(); const b = bounds(p);
    const cx = (b.x0 + b.x1) / 2; const cz = (b.y0 + b.y1) / 2; const size = Math.max(b.x1 - b.x0, b.y1 - b.y0, 6);
    if (mode === 'orbit') {
      camera.position.set(cx + size * 0.35, size * 0.9, cz + size * 0.95); controls.target.set(cx, 0.8, cz); controls.update();
    } else {
      const r = p.rooms[0] ?? { x: cx, y: cz };
      camera.position.set(r.x, EYE, r.y); yaw = 0; pitch = 0; look();
    }
  }
  let yaw = 0; let pitch = 0;
  const look = () => { camera.rotation.set(0, 0, 0); camera.rotation.order = 'YXZ'; camera.rotation.y = yaw; camera.rotation.x = pitch; };
  const keys = new Set<string>();
  /** a step that would pass through a wall stops at it — except through a door or an opening */
  function walkTo(from: Pt, to: Pt): Pt {
    const p = P();
    for (const w of p.walls) {
      const f = frame(w);
      const side = (q: Pt) => (q.x - w.a.x) * f.nx + (q.y - w.a.y) * f.ny;
      const s0 = side(from); const s1 = side(to); const pad = w.t / 2 + 0.25;
      if (Math.abs(s1) >= pad) continue;
      const at = (to.x - w.a.x) * f.ux + (to.y - w.a.y) * f.uy;
      if (at < -0.2 || at > f.l + 0.2) continue;
      const through = p.openings.some((op) => op.wall === w.id && op.kind !== 'window' && op.h > 1.8 && Math.abs(at - op.at) < op.w / 2 - 0.2);
      // closer to the wall (or across it) than allowed: stay; stepping away from it is always fine
      if (!through && (Math.abs(s1) <= Math.abs(s0) || Math.sign(s0) !== Math.sign(s1))) return from;
    }
    return to;
  }
  let last = performance.now();
  function tick() {
    raf = requestAnimationFrame(tick);
    const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (mode === 'walk' && keys.size) {
      const v = 2.2 * dt * (keys.has('shift') ? 2 : 1);
      let fx = 0; let fz = 0;
      if (keys.has('w') || keys.has('arrowup')) fz -= 1;
      if (keys.has('s') || keys.has('arrowdown')) fz += 1;
      if (keys.has('a')) fx -= 1;
      if (keys.has('d')) fx += 1;
      if (keys.has('arrowleft')) yaw += 1.6 * dt;
      if (keys.has('arrowright')) yaw -= 1.6 * dt;
      const sin = Math.sin(yaw); const cos = Math.cos(yaw);
      const dx = (fx * cos + fz * sin) * v; const dz = (-fx * sin + fz * cos) * v;
      const to = walkTo({ x: camera.position.x, y: camera.position.z }, { x: camera.position.x + dx, y: camera.position.z + dz });
      camera.position.x = to.x; camera.position.z = to.y; look(); dirty = true;
    }
    if (mode === 'orbit' && controls.update()) dirty = true;
    if (dirty) { renderer.render(scene, camera); dirty = false; }
  }
  const resize = () => {
    const w = host.clientWidth || 800; const h = host.clientHeight || 500;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true;
  };
  const ro = new ResizeObserver(resize); ro.observe(host);
  controls.addEventListener('change', () => { dirty = true; });

  // ---- picking, placing, dragging -----------------------------------------------------------------------------
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  function pick(e: PointerEvent): { obj: THREE.Intersection | null } {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(world.children, true).filter((h) => h.object.userData?.kind && h.object.visible);
    return { obj: hits[0] ?? null };
  }
  function hitOf(h: THREE.Intersection): Hit | null {
    const d = h.object.userData as { kind: string; wall?: string; side?: 1 | -1 };
    if (d.kind === 'floor') return { kind: 'floor', x: snap(h.point.x, 0.05), y: snap(h.point.z, 0.05) };
    if (d.kind === 'wall') {
      const w = P().walls.find((x) => x.id === d.wall)!; const f = frame(w);
      const at = (h.point.x - w.a.x) * f.ux + (h.point.z - w.a.y) * f.uy;
      const side = d.side ?? ((h.point.x - camera.position.x) * f.nx + (h.point.z - camera.position.z) * f.ny > 0 ? -1 : 1);
      return { kind: 'wall', wall: w.id, side, at: snap(at, 0.05), y: snap(h.point.y, 0.05) };
    }
    return null;
  }
  let down: { x: number; y: number; id: string | null; plane?: THREE.Plane; moved: boolean } | null = null;
  const onDown = (e: PointerEvent) => {
    renderer.domElement.focus();
    const { obj } = pick(e);
    const id = obj && obj.object.userData.kind === 'item' ? (obj.object.userData.id as string) : null;
    down = { x: e.clientX, y: e.clientY, id, moved: false };
    if (id && id === selected && !o.readOnly && !armed) {
      const it = P().items.find((x) => x.id === id)!;
      // drag on its wall's face, or across the floor
      if (isWallItem(it)) {
        const w = P().walls.find((x) => x.id === it.wall)!; const f = frame(w);
        const face = along(w, 0, it.side, w.t / 2);
        down.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(f.nx * it.side, 0, f.ny * it.side), new THREE.Vector3(face.x, 0, face.y));
      } else down.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      controls.enabled = false;
      renderer.domElement.setPointerCapture(e.pointerId);
    }
  };
  const onMove = (e: PointerEvent) => {
    if (!down) return;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return;
    down.moved = true;
    if (down.plane && down.id) {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const pt = new THREE.Vector3();
      if (!ray.ray.intersectPlane(down.plane, pt)) return;
      const it = P().items.find((x) => x.id === down!.id)!;
      if (isWallItem(it)) {
        const w = P().walls.find((x) => x.id === it.wall)!; const f = frame(w);
        it.at = Math.min(Math.max(snap((pt.x - w.a.x) * f.ux + (pt.z - w.a.y) * f.uy, 0.01), it.w / 2), len(w) - it.w / 2);
        it.y = Math.min(Math.max(snap(pt.y, 0.01), it.h / 2), wallHeight(P(), w) - it.h / 2);
        placeOnWall(objects.get(it.id)!, w, it);
      } else { it.x = snap(pt.x, 0.02); it.y = snap(pt.z, 0.02); objects.get(it.id)!.position.set(it.x, 0, it.y); }
      o.onChange(false); dirty = true;
      return;
    }
    if (mode === 'walk' && e.buttons) { yaw -= e.movementX * 0.004; pitch = Math.max(-1.2, Math.min(1.2, pitch - e.movementY * 0.004)); look(); dirty = true; }
  };
  const onUp = (e: PointerEvent) => {
    const d = down; down = null; controls.enabled = mode === 'orbit';
    if (!d) return;
    if (d.moved) { if (d.plane) { o.onChange(true); rebuild(); } return; }
    const { obj } = pick(e);
    if (armed && obj) {
      const hit = hitOf(obj);
      if (hit && (armed === 'wall' ? hit.kind === 'wall' : true)) { o.onPlace(hit); return; }
      return;
    }
    const id = obj && obj.object.userData.kind === 'item' ? (obj.object.userData.id as string) : null;
    o.onSelect(id);
  };
  const onKeyDown = (e: KeyboardEvent) => { if (mode === 'walk') { keys.add(e.key.toLowerCase()); if (e.key.startsWith('Arrow')) e.preventDefault(); } };
  const onKeyUp = (e: KeyboardEvent) => { keys.delete(e.key.toLowerCase()); };
  const el = renderer.domElement;
  el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp);
  el.addEventListener('keydown', onKeyDown); el.addEventListener('keyup', onKeyUp); el.addEventListener('blur', () => keys.clear());

  rebuild(); resize(); home(); tick();
  return {
    rebuild, mode: () => mode,
    setMode(m) { mode = m; controls.enabled = m === 'orbit'; host.dataset.mode = m; home(); dirty = true; },
    select(id) { selected = id; rebuild(); },
    arm(what) { armed = what; host.dataset.armed = what ?? ''; },
    destroy() {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose();
      world.traverse((x) => { if (x instanceof THREE.Mesh) x.geometry.dispose(); });
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
