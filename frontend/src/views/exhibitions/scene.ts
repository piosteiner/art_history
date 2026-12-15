// The exhibition in 3D (three.js): the plan's walls raised with their doors, openings and windows cut out, each side in
// its colour; works hung at their real size in their frame and mount (on wires from a picture rail where the wall has
// one), room texts and labels as panels, plinths with their work, vitrines with their contents at real size, benches,
// barriers, skylights, visitors. Light: an overall light in the chosen warmth, ceiling lamps per room, daylight at an hour
// that falls in only through the windows and skylights (walls and ceilings cast shadows), each spotlit work given its lux
// (plan.ts luxOf / spotLux) as light of its own plus a soft pool on the wall — no light per work, so no shader recompiles. Outside: a sky for the hour and a park, a city, a courtyard or sky
// only. Orbit around the rooms, or walk through them at eye height (WASD / arrows, drag to look) without passing through
// walls, or follow the visitors' route. A click on a wall or the floor places what is waiting to be placed; works on
// walls drag along their wall, objects across the floor.
import * as THREE from 'three';
import { museumCat, type MuseumCat, type PetResult } from './cat';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  along, bounce, bounds, wallColour, whoOf, WHO, strollSpots, walkable, project, type Who, CEILING_COLOR, FLOOR_COLOR, frame, FRAME_COLOR, frameOf, isWallItem, lamps, LAMP_DECAY, layoutVitrine, len,
  inkOn, LIGHT, LUX_K, onCeiling, outerOf, partCorners, textFont, textLayout, roofParts, ROOF, roomAt, roomHeight, routePath, snap, spotLux, wallSnap, sunDir, wallEnds, wallHeight,
  arrivalsOf, floorOfWall, GROUND, levelAbove, levelPlan, levels, levelZ, MAX_LAMPS, minusHoles, stairOf, stairVoids,
  type FloorItem, type Item, type Plan, type PlanEntry, type Pt, type Wall, type WallItem,
} from './plan';
import { crossesEdge, inPoly, RAIL_H, railEdges, toLocal, toPlan, treadAt, voidEdges } from './stairs';

export type Hit = { kind: 'wall'; wall: string; side: 1 | -1; at: number; y: number; level?: string } | { kind: 'floor'; x: number; y: number; level?: string };
export interface SceneOptions {
  /** the whole plan, every floor */
  plan: () => Plan;
  /** the floor being worked on (owner 2026-12-14: floors): the orbit view's cutaway opens it, the floors above hidden */
  level?(): string;
  /** walking took one up or down a stair onto another floor */
  onLevel?(id: string): void;
  readOnly?: boolean;
  onChange(done: boolean): void;
  /** the eraser (armed 'erase'): what was clicked */
  onErase?(what: { kind: 'item' | 'wall' | 'opening'; id: string }): void;
  onSelect(id: string | null): void;
  /** a click on a wall or the floor while something waits to be placed */
  onPlace(hit: Hit): void;
  /** sat down on a bench (its id) or stood up (null) */
  onSeat?(bench: string | null): void;
  /** the museum cat was clicked: stroked, called over, had enough, or it just looks */
  onCat?(what: PetResult): void;
  /** the plan's id: the cat's coat */
  seed?: string;
  /** a distance measured (metres), or the first point set (null) */
  onMeasure?(d: number | null): void;
  /** the viewer's own reference image of a work without a public picture (owner 2026-12-12: "show it to me but not to
   *  others") — asked while drawing, never written into the plan */
  ownImage?(ref: string): string | null;
}
export interface Scene3D {
  rebuild(full?: boolean): void; setMode(m: 'orbit' | 'walk'): void; select(id: string | null): void; arm(what: 'wall' | 'floor' | 'erase' | null): void;
  mode(): 'orbit' | 'walk'; destroy(): void;
  /** the floor worked on changed (o.level()): the route, the cutaway and the lamps follow — nothing is built again */
  levelChanged(): void;
  /** items with a finding: outlined red */
  warn(ids: Set<string>): void;
  /** where a point of the screen falls (something dropped there): a wall or the floor, else null */
  hitAt(x: number, y: number): Hit | null;
  /** walk the route (points of the plan; `stops` = indexes where it pauses and looks around), or stop */
  tour(pts: Pt[] | null, stops?: number[], onEnd?: () => void): void;
  /** walk as an adult, a child or a wheelchair user: their eye height */
  walkAs(who: Who): void;
  /** visitors stroll from work to work (true), or stand where they were placed */
  stroll(on: boolean): void;
  /** the walls between the camera and the rooms lowered in the orbit view (a dollhouse cutaway) — on by default */
  cutaway(on: boolean): void;
  /** measuring: two clicks on any surface, the distance between them (onMeasure) */
  measure(on: boolean): void;
  /** where one stands and looks, as text for a link (?view=), and going there */
  view(): string; setView(v: string): boolean;
  /** the picture as a video stream (recording the route), when the browser can */
  stream(fps?: number): MediaStream | null;
}

const EYE = 1.6;
const JUMP = 3.1;      // m/s up: Space jumps about half a metre (owner 2026-12-12)
const GRAVITY = 9.81;
const SEATED_EYE = 0.75;   // eyes above the seat, sitting (owner 2026-12-12: "sit on benches")
const textures = new Map<string, THREE.Texture>();
const loader = new THREE.TextureLoader();
loader.setCrossOrigin('anonymous');
/** the viewer's own reference images come from the admin host with the login's cookie (a texture needs CORS) */
const ownLoader = new THREE.TextureLoader();
ownLoader.setCrossOrigin('use-credentials');
function picture(url: string, onLoad: () => void, own = false): THREE.Texture {
  let t = textures.get(url);
  if (!t) {
    t = (own ? ownLoader : loader).load(url, () => onLoad(), undefined, () => undefined);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16;
    textures.set(url, t);
  }
  return t;
}

/** a colour temperature in kelvin as a light's colour (Tanner Helland's fit) */
/** pointer capture, quietly skipped when the browser has no such pointer (an event made by a script) */
function capture(el: Element, id: number) { try { el.setPointerCapture(id); } catch { /* not a live pointer */ } }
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

/** a panel of text (a room text or a label) drawn onto a canvas; a panel about an entry (a person, an institution, an
 *  event …) shows its picture above the text once it has loaded (`onLoad`: draw again) */
/** a figure's leg length, for sitting it down (userData is overwritten for picking) */
const legOf = new WeakMap<THREE.Object3D, number>();

function textTexture(it: WallItem, onLoad?: () => void): THREE.CanvasTexture {
  // pixels per metre: 5,000 (a label 20 cm wide = 1,000 px, sharp from a step away), the longer side at most 2,048
  const ppm = Math.min(5000, 2048 / Math.max(it.w, it.h));
  const c = document.createElement('canvas');
  c.width = Math.max(64, Math.round(it.w * ppm)); c.height = Math.max(64, Math.round(it.h * ppm));
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;   // three.js keeps to what the GPU allows
  const draw = (img: HTMLImageElement | null) => {
    g.fillStyle = it.color ?? '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    const pad = c.width * 0.06; const small = it.kind === 'label';
    let y = pad;
    if (it.entry?.image) {
      // the picture's place: the upper part (at most 45 % of the panel), the picture fitted into it, centred
      const boxW = c.width - 2 * pad; const boxH = c.height * 0.45;
      if (img && img.naturalWidth) {
        const k = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight); const iw = img.naturalWidth * k; const ih = img.naturalHeight * k;
        g.drawImage(img, pad + (boxW - iw) / 2, y, iw, ih); y += ih + pad * 0.6;
      } else { g.fillStyle = '#ecebe8'; g.fillRect(pad, y, boxW, boxH); y += boxH + pad * 0.6; }
    }
    const base = c.width / (small ? 16 : 24);
    g.fillStyle = it.ink ?? inkOn(it.color); g.textBaseline = 'top';
    for (const l of textLayout(it, c.width, c.height, (font, s) => { g.font = font; return g.measureText(s).width; }, y - pad).lines) {
      g.font = textFont(l.px, l.weight); g.fillText(l.s, l.x, l.y);
    }
    if (it.draft) {
      // a text written from the records and not yet checked: marked as a draft in the corner
      const px = base * 0.8; g.font = `700 ${px}px system-ui, sans-serif`; const label = 'DRAFT';
      const tw = g.measureText(label).width + px; g.fillStyle = '#c0392b'; g.fillRect(c.width - tw - pad / 2, pad / 3, tw, px * 1.5);
      g.fillStyle = '#ffffff'; g.textBaseline = 'middle'; g.fillText(label, c.width - tw - pad / 2 + px / 2, pad / 3 + px * 0.78);
    }
    t.needsUpdate = true;
  };
  draw(null);
  if (it.entry?.image) {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => { draw(img); onLoad?.(); };
    img.src = it.entry.image;
  }
  return t;
}

export function mountScene(host: HTMLElement, o: SceneOptions): Scene3D {
  host.classList.add('xp-3d');
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
  // smoother edges (owner 2026-12-12: "antialiasing to smoothen stairs on lines"): besides the GPU's multisampling, the
  // picture is drawn at 1.5× the screen's pixels and scaled down (supersampling) — up to 2.5×; when frames get slow it
  // goes back to the screen's own resolution (tick())
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  let ssaa = Math.min(2.5, dpr * 1.5) / dpr; let slow = 0;
  // the sun's shadow map: 4096² on a desk, 2048² on phones and tablets and once frames got slow (a quarter of the work)
  const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
  const shadowPx = () => (coarse || ssaa <= 1 ? 2048 : 4096);
  let sunRef: THREE.DirectionalLight | null = null;
  renderer.setPixelRatio(dpr * ssaa);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;   // PCFSoftShadowMap was removed from three.js (it fell back to this with a warning)
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  host.appendChild(renderer.domElement);
  renderer.domElement.tabIndex = 0;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1000);   // near 0.1 (was 0.05): four times the depth precision far off — no flicker between ground and floors
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495;
  let mode: 'orbit' | 'walk' = 'orbit';
  let world = new THREE.Group(); scene.add(world);
  let selected: string | null = null;
  let armed: 'wall' | 'floor' | 'erase' | null = null;
  const objects = new Map<string, THREE.Object3D>();   // item id → its object (to move it while dragging)
  let raf = 0; let dirty = true;
  const P = () => o.plan();
  // floors (owner 2026-12-14): each a plan of its own (levelPlan) — made at every rebuild; the floor each item is on;
  // each floor's group (raised to its height) and its ceiling's slab or roof (lifted off in the cutaway)
  let views = new Map<string, Plan>();
  const itemLevel = new Map<string, string>();
  const levelGroups = new Map<string, THREE.Group>();
  const slabGroups = new Map<string, THREE.Group>();
  const lv = (id: string): Plan => views.get(id) ?? levelPlan(P(), id);
  const activeLevel = () => { const a = o.level?.() ?? GROUND; return views.size && !views.has(a) ? GROUND : a; };
  const zOf = (id: string) => levelZ(P(), id);
  const railGlass = new THREE.MeshPhysicalMaterial({ color: '#d6e6ee', transparent: true, opacity: 0.22, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }); railGlass.userData.keep = true;
  const railSteel = new THREE.MeshStandardMaterial({ color: '#b9bcbf', roughness: 0.35, metalness: 0.7 }); railSteel.userData.keep = true;

  // ---- building the world -----------------------------------------------------------------------------------
  let warned = new Set<string>();
  const wallGroups = new Map<string, { g: THREE.Group; w: Wall; h: number; lv: string }>();
  const cutScale = new Map<string, number>();   // how far each wall is lowered now (kept across rebuilds)
  let cutOn = true;
  let roofGroup = new THREE.Group();
  function disposeTree(root: THREE.Object3D) {
    root.traverse((x) => {
      if (x instanceof THREE.Mesh || x instanceof THREE.Line) {
        x.geometry.dispose();
        const ms = Array.isArray(x.material) ? x.material : [x.material];
        ms.forEach((m) => { if (m.map && !(m.map instanceof THREE.CanvasTexture) && !m.userData.keep) m.map = null; if (!m.userData.keep) { m.map?.dispose(); m.dispose(); } });
      }
    });
  }
  // what the rest of the world is built from: the plan without its items (skylights belong to the ceilings and the
  // light) — while it stays the same, a change rebuilds only the items that changed (itemKeys), not the whole scene
  let planVer = 0;   // counted up at every (partial) rebuild: the mini plan redraws
  let baseKey = ''; const itemKeys = new Map<string, string>(); let routeObj: THREE.Object3D | null = null;
  // lights: the rooms' lamps; stairs: their holes in floors and ceilings; the floor looked at: which lamps are lit first
  const baseKeyOf = (p: Plan) => `${JSON.stringify({ ...p, items: p.items.filter((x) => x.kind === 'skylight' || x.kind === 'light' || x.kind === 'stair'), underlay: null })}`;   // not the floor one is on: changing floors rebuilds nothing (levelChanged)
  const itemKeyOf = (it: Item) => JSON.stringify(it);
  function addItem(p: Plan, it: Item, warm: THREE.Color, level = itemLevel.get(it.id) ?? GROUND) {
    const obj = isWallItem(it) ? wallObject(p, it) : floorObject(p, it);
    if (!obj) return;
    if (it.spot) lightUp(p, it, obj, warm);
    objects.set(it.id, obj); (levelGroups.get(level) ?? world).add(obj); itemKeys.set(it.id, itemKeyOf(it));
    if (isWallItem(it) && (cutScale.get(it.wall) ?? 1) <= 0.97) obj.visible = false;   // on a lowered wall (cutaway)
  }
  function dropItem(id: string) {
    const obj = objects.get(id); if (obj) { obj.parent?.remove(obj); disposeTree(obj); }
    objects.delete(id); itemKeys.delete(id);
  }
  /** the visitors' route on the floor being worked on */
  function drawRoute() {
    if (routeObj) { routeObj.parent?.remove(routeObj); disposeTree(routeObj); routeObj = null; }
    const p = lv(activeLevel());
    routeLine = p.showRoute ? routePath(p) : null;
    if (routeLine && routeLine.length > 1) {
      const geo = new THREE.BufferGeometry().setFromPoints(routeLine.map((q) => new THREE.Vector3(q.x, 0.03, q.y)));
      const line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: '#b0472b', dashSize: 0.35, gapSize: 0.2 }));
      line.computeLineDistances(); (levelGroups.get(activeLevel()) ?? world).add(line); routeObj = line;
    }
  }
  /** which floors show: in the orbit view with the cutaway, the floor worked on is opened (its ceiling and the floors
   *  above off); walking or without the cutaway, all */
  function applyLevels(): boolean {
    const cut = cutOn && mode === 'orbit' && !touring; const ls = levels(P()); const k = Math.max(0, ls.findIndex((l) => l.id === activeLevel()));
    let changed = false;
    ls.forEach((l, i) => {
      const g = levelGroups.get(l.id); const sg = slabGroups.get(l.id);
      const show = !cut || i <= k; const slab = !(cut && i === k);
      if (g && g.visible !== show) { g.visible = show; changed = true; }
      if (sg && sg.visible !== slab) { sg.visible = slab; changed = true; }
    });
    return changed;
  }
  // ---- the lamp pool (2026-12-14) ------------------------------------------------------------------------------
  let allLamps: { id: string; z: number; lamps: ReturnType<typeof lamps> }[] = [];
  let lampPool: THREE.PointLight[] = [];
  let lampFloor: string | null = null;
  /** the floor one is on (walking) or looks at: its lamps lit first, then the floors next to it, then the others; the
   *  lamps of a floor hidden by the cutaway dark */
  const hereLevel = () => (mode === 'walk' ? walkLevel : activeLevel());
  function assignLamps() {
    const here = hereLevel(); const ls = levels(P()); const k = Math.max(0, ls.findIndex((l) => l.id === here));
    const key = `${here}|${String(lampPool.length)}|${mode}|${cutOn ? 1 : 0}|${touring ? 1 : 0}`;
    if (key === lampFloor) return;
    lampFloor = key;
    const shown = (id: string) => levelGroups.get(id)?.visible !== false;
    const order = [...allLamps].sort((a, b) => Math.abs(ls.findIndex((l) => l.id === a.id) - k) - Math.abs(ls.findIndex((l) => l.id === b.id) - k));
    const lit = order.flatMap((f) => (shown(f.id) ? f.lamps.map((l) => ({ ...l, z: f.z + l.z })) : []));
    lampPool.forEach((lamp, i) => {
      const l = lit[i];
      if (l) { lamp.position.set(l.x, l.z, l.y); lamp.intensity = l.i; } else lamp.intensity = 0;
    });
    dirty = true;
  }
  /** another floor walked onto or chosen: the route, what shows, the lamps — nothing built again */
  function levelChanged() { drawRoute(); applyLevels(); assignLamps(); planVer++; dirty = true; }
  function rebuild(full = false) {
    const p = P(); planVer++;
    // each floor as a plan of its own (levelPlan): its walls, rooms and objects
    views = new Map(levels(p).map((l) => [l.id, levelPlan(p, l.id)]));
    itemLevel.clear(); for (const [id, v] of views) for (const it of v.items) itemLevel.set(it.id, id);
    const bk = baseKeyOf(p);
    if (!full && bk === baseKey) {
      const warm = kelvinColor({ ...LIGHT, ...p.light }.kelvin);
      const ids = new Set(p.items.map((x) => x.id));
      for (const id of [...objects.keys()]) if (!ids.has(id)) dropItem(id);
      for (const it of p.items) if (itemKeys.get(it.id) !== itemKeyOf(it) || !objects.has(it.id)) { dropItem(it.id); addItem(lv(itemLevel.get(it.id) ?? GROUND), it, warm); }
      strollInit(); drawRoute(); dirty = true;
      return;
    }
    baseKey = bk; host.dataset.builds = String(Number(host.dataset.builds ?? 0) + 1);   // whole builds (for the tests)
    scene.remove(world); disposeTree(world);
    world = new THREE.Group(); scene.add(world); objects.clear(); itemKeys.clear(); wallGroups.clear(); levelGroups.clear(); slabGroups.clear(); routeObj = null; sunRef = null;
    const L = { ...LIGHT, ...p.light };
    const b = bounds(p); const cx = (b.x0 + b.x1) / 2; const cz = (b.y0 + b.y1) / 2;
    const size = Math.max(b.x1 - b.x0, b.y1 - b.y0, 4);
    const sun = sunDir(L.hour); const day = L.daylight > 0 && sun.up > 0.02;
    outside(p, L, sun, b);
    const warm = kelvinColor(L.kelvin);
    const floorMat = new THREE.MeshStandardMaterial({ color: p.floorColor ?? FLOOR_COLOR, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const ceilMat = new THREE.MeshStandardMaterial({ color: p.ceilingColor ?? CEILING_COLOR, roughness: 0.95, side: THREE.FrontSide, shadowSide: THREE.DoubleSide });
    const T = p.roof ?? ROOF;
    const roofTop = new THREE.MeshStandardMaterial({ color: '#8f8b84', roughness: 0.95, shadowSide: THREE.DoubleSide });
    const roofEdge = new THREE.MeshStandardMaterial({ color: '#e8e6e1', roughness: 0.9 });
    const edge = new THREE.MeshStandardMaterial({ color: '#e8e6e1', roughness: 0.9, shadowSide: THREE.DoubleSide });
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const railMat = new THREE.MeshStandardMaterial({ color: '#c8c6c2', roughness: 0.4, metalness: 0.5 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe3f0', transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0, depthWrite: false });
    // a flat outline as a mesh facing up (y turned: a shape lies in x/y, turned −90° about x its y becomes −z) or down
    const flat = (poly: Pt[], up: boolean, m: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(poly.map((q) => new THREE.Vector2(q.x, up ? -q.y : q.y)))), m);
      mesh.rotation.x = up ? -Math.PI / 2 : Math.PI / 2; return mesh;
    };
    const ls = levels(p);
    // the lamps (2026-12-14): every floor's, as a pool of at most MAX_LAMPS lights in the world — a fixed number, so going
    // to another floor only moves them (assignLamps) and no shader is compiled again
    allLamps = ls.map((l) => ({ id: l.id, z: levelZ(p, l.id), lamps: lamps(views.get(l.id)!) }));
    const n = Math.min(MAX_LAMPS, allLamps.reduce((a, f) => a + f.lamps.length, 0));
    lampPool = Array.from({ length: n }, () => { const lamp = new THREE.PointLight(warm, 0, 0, LAMP_DECAY); world.add(lamp); return lamp; });
    lampFloor = null;
    ls.forEach((lvl, k) => {
      const q = views.get(lvl.id)!; const z0 = levelZ(p, lvl.id); const top = k === ls.length - 1;
      const lg = new THREE.Group(); lg.position.y = z0; lg.userData.level = lvl.id; world.add(lg); levelGroups.set(lvl.id, lg);
      // the floor inside, over the building's footprint (roofParts) — less the holes of the stairs coming up from below;
      // pushed forward in depth so the ground never wins. The ground floor with nothing drawn yet: a floor all round
      const holesBelow = arrivalsOf(q).flatMap((st) => stairVoids(st));
      const parts = q.walls.length ? roofParts(q, false) : [];
      const floorPolys = parts.length ? minusHoles(parts.map((c) => ({ poly: partCorners({ ...c, h: 0 }) })), holesBelow).map((x) => x.poly)
        : lvl.id === GROUND ? [partCorners({ x0: cx - (b.x1 - b.x0 + 30) / 2, x1: cx + (b.x1 - b.x0 + 30) / 2, y0: cz - (b.y1 - b.y0 + 30) / 2, y1: cz + (b.y1 - b.y0 + 30) / 2, h: 0 })] : [];
      for (const poly of floorPolys) {
        const floor = flat(poly, true, floorMat);
        floor.position.y = 0.002; floor.receiveShadow = true; floor.userData = { kind: 'floor', level: lvl.id };
        lg.add(floor);
      }
      // ceilings, seen from below only; they cast shadows (daylight comes in through windows and skylights only). Over
      // them the roof (the top floor) or the floor between storeys up to the next floor — both less this floor's own
      // stairwells, lifted off in the orbit view while one looks into this floor (cutaway)
      const sg = new THREE.Group(); lg.add(sg); slabGroups.set(lvl.id, sg);
      const holesHere = q.items.filter((x): x is FloorItem => x.kind === 'stair').flatMap((st) => stairVoids(st));
      const nextZ = top ? 0 : levelZ(p, ls[k + 1].id) - z0;
      const ceilParts = minusHoles(roofParts(q).map((c) => ({ poly: partCorners(c), h: c.h })), holesHere);
      for (const c of ceilParts) {
        const ceil = flat(c.poly, false, ceilMat);
        ceil.position.y = c.h; ceil.castShadow = true; ceil.receiveShadow = true;
        lg.add(ceil);
        const depth = top ? T : Math.max(0.02, nextZ - c.h);
        if (depth > 0) {
          const geo = new THREE.ExtrudeGeometry(new THREE.Shape(c.poly.map((v) => new THREE.Vector2(v.x, -v.y))), { depth, bevelEnabled: false });
          const slab = new THREE.Mesh(geo, [roofTop, roofEdge]);
          slab.rotation.x = -Math.PI / 2; slab.position.y = c.h + 0.002; slab.castShadow = true; slab.receiveShadow = true;
          sg.add(slab);
        }
      }
      if (top) roofGroup = sg;
      // walls: each side its own face (and colour), the edges and reveals between them; a picture rail where asked
      for (const w of q.walls) {
        if (len(w) < 0.01) continue;
        const shape = wallShape(q, w); const ends = wallEnds(q, w); const l = len(w);
        // each wall in a group of its own: lowered as a whole when it stands between the camera and the rooms (cutaway)
        const wg = new THREE.Group(); lg.add(wg);
        const was = cutScale.get(w.id) ?? 1; wg.scale.y = was;
        wallGroups.set(w.id, { g: wg, w, h: wallHeight(q, w), lv: lvl.id });
        // the ends mitred where walls meet: vertices at u = 0 / u = l moved along the wall, per face
        const mitre = (g: THREE.BufferGeometry, at: (z: number) => [number, number]) => {
          const pos = g.getAttribute('position') as THREE.BufferAttribute;
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i); const [ea, eb] = at(pos.getZ(i));
            if (x < 1e-4) pos.setX(i, x - ea); else if (x > l - 1e-4) pos.setX(i, x + eb);
          }
          pos.needsUpdate = true; g.computeVertexNormals(); return g;
        };
        for (const side of [1, -1] as const) {
          const face = new THREE.Mesh(mitre(new THREE.ShapeGeometry(shape), () => [ends.a[side], ends.b[side]]),
            new THREE.MeshStandardMaterial({ color: wallColour(q, w, side as 1 | -1), roughness: 0.92, side: side === 1 ? THREE.FrontSide : THREE.BackSide, shadowSide: THREE.DoubleSide }));   // casting from both sides: a one-sided face let the sun leak through in dashes where walls meet
          face.applyMatrix4(wallMatrix(w, (side * w.t) / 2));
          face.castShadow = true; face.receiveShadow = true; face.userData = { kind: 'wall', wall: w.id, side, level: lvl.id };
          wg.add(face);
          if (w.rail) {
            const rl = l + ends.a[side] + ends.b[side];
            const rail = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.01, rl), 0.025, 0.012), railMat);
            rail.applyMatrix4(wallMatrix(w, side * (w.t / 2 + 0.006)).multiply(new THREE.Matrix4().makeTranslation(-ends.a[side] + rl / 2, wallHeight(q, w) - 0.12, 0)));
            wg.add(rail);
          }
        }
        const band = new THREE.Mesh(mitre(new THREE.ExtrudeGeometry(shape, { depth: w.t, bevelEnabled: false }), (z) => {
          const kk = Math.min(1, Math.max(0, z / w.t));   // z = 0 is side −1, z = t side 1
          return [ends.a[-1] + (ends.a[1] - ends.a[-1]) * kk, ends.b[-1] + (ends.b[1] - ends.b[-1]) * kk];
        }), [hidden, edge]);
        band.applyMatrix4(wallMatrix(w, -w.t / 2));
        band.castShadow = true; band.receiveShadow = true;
        wg.add(band);
      }
      // windows: a pane of glass and a sill
      for (const op of q.openings.filter((x) => x.kind === 'window')) {
        const w = q.walls.find((x) => x.id === op.wall); if (!w) continue;
        const sill = op.sill ?? 0.9; const h = Math.min(op.h, wallHeight(q, w) - sill - 0.05);
        const pane = new THREE.Mesh(new THREE.PlaneGeometry(op.w, h), glass);
        pane.applyMatrix4(wallMatrix(w, 0).multiply(new THREE.Matrix4().makeTranslation(op.at, sill + h / 2, 0)));
        pane.userData = { kind: 'wall', wall: w.id, opening: op.id, level: lvl.id }; // a click on the glass counts as the wall (side from the view); the eraser takes the window
        (wallGroups.get(w.id)?.g ?? lg).add(pane);
        const sillMesh = new THREE.Mesh(new THREE.BoxGeometry(op.w + 0.04, 0.03, w.t + 0.08), edge);
        // its top 3 mm above the opening's foot: level with it, the two faces flickered against each other (owner 2026-12-13)
        sillMesh.applyMatrix4(wallMatrix(w, 0).multiply(new THREE.Matrix4().makeTranslation(op.at, sill - 0.012, 0)));
        (wallGroups.get(w.id)?.g ?? lg).add(sillMesh);
      }
      // the balustrade round the holes of the stairs coming up from below: glass with a handrail, open where one steps off
      for (const st of arrivalsOf(q)) {
        const s3 = stairOf(st); const sgrp = new THREE.Group();
        for (const e of voidEdges(s3)) balustrade(sgrp, e.a, e.b, 0, 0);
        sgrp.position.set(st.x, 0, st.y); sgrp.rotation.y = (-(st.rot ?? 0) * Math.PI) / 180;
        lg.add(sgrp);
      }
      if (day) {
        // the sky's own light down through each skylight — in the world, not the floor's group: hiding a floor (the
        // cutaway) never changes how many lights there are
        for (const sk of q.items.filter((x): x is FloorItem => x.kind === 'skylight').slice(0, 8)) {
          const h = roomHeight(q, roomAt(q, sk));
          const sp = new THREE.SpotLight(new THREE.Color('#e8f0ff'), 70 * L.daylight * (0.3 + 0.7 * sun.el) * Math.min(3, sk.w * sk.d) / 2, 0, Math.PI / 3.2, 0.9, 2);
          sp.position.set(sk.x, z0 + h + 1, sk.y); sp.target.position.set(sk.x, z0, sk.y);
          world.add(sp, sp.target);
        }
      }
    });
    roofGroup.visible = !(cutOn && mode === 'orbit' && !touring);
    // the light: soft overall light, the sun — what bounces measured on the ground floor
    const g0 = views.get(GROUND)!;
    // from below: the floor and the walls around (a ceiling sees mostly walls) — the floor's colour alone left ceilings dark
    const below = new THREE.Color(p.floorColor ?? FLOOR_COLOR).multiplyScalar(0.35).add(new THREE.Color(wallColour(p)).multiplyScalar(0.65));
    world.add(new THREE.HemisphereLight(warm, below.multiply(warm), 0.55 * L.ambient));
    // light bounced between the surfaces (plan.ts bounce()): a ceiling gets what floor and walls send up, a floor what
    // ceiling and walls send down — in their colours, so no surface away from a lamp goes black
    const bo = bounce(g0.walls.length ? g0 : p);
    if (bo.e > 0) {
      // what a ceiling or a floor sees is mostly walls (two thirds in rooms as high as these)
      const mean = (a: THREE.Color, b2: THREE.Color, rho: number) => a.clone().multiplyScalar(0.35).add(b2.clone().multiplyScalar(0.65)).multiplyScalar(1 / Math.max(0.05, rho)).multiply(warm);
      const wallC = new THREE.Color(wallColour(p)); const rho = (bo.floor + bo.wall + bo.ceiling) / 3;
      world.add(new THREE.HemisphereLight(mean(new THREE.Color(p.ceilingColor ?? CEILING_COLOR), wallC, rho),
        mean(new THREE.Color(p.floorColor ?? FLOOR_COLOR), wallC, rho), bo.e));
    }
    if (day) {
      const sunLight = new THREE.DirectionalLight(new THREE.Color('#fff4e0').lerp(new THREE.Color('#ffb070'), 1 - Math.min(1, sun.el * 1.6)), 3.2 * L.daylight * (0.4 + 0.6 * sun.el));
      const dist = size * 1.5 + 10;
      sunLight.position.set(cx + sun.x * dist, sun.up * dist, cz + sun.y * dist);
      sunLight.target.position.set(cx, 0, cz);
      sunLight.castShadow = true;
      // wide enough for the longest shadow (the top of the building at this sun): a cut-off shadow ended in ragged patches
      const topL = ls[ls.length - 1]; const qt = views.get(topL.id)!;
      const tallest = levelZ(p, topL.id) + Math.max(qt.wallHeight, ...qt.walls.map((w) => wallHeight(qt, w))) + (p.roof ?? ROOF);
      const half = size / 2 + Math.min(30, 4 + tallest / Math.max(0.15, Math.tan(Math.asin(Math.min(1, sun.up)))));
      Object.assign(sunLight.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: dist * 2 + tallest });
      sunLight.shadow.mapSize.set(shadowPx(), shadowPx()); sunRef = sunLight; sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 0.03;
      world.add(sunLight, sunLight.target);
    }
    // what is placed
    for (const [id, q] of views) for (const it of q.items) addItem(q, it, warm, id);
    strollInit();
    drawRoute();   // the visitors' route on the floor
    applyLevels(); assignLamps();
    dirty = true;
  }
  /** a glass balustrade with a handrail from a to b (local to `g`), standing on heights za and zb */
  function balustrade(g: THREE.Object3D, a: Pt, b: Pt, za: number, zb: number) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([a.x, za, a.y, b.x, zb, b.y, b.x, zb + RAIL_H, b.y, a.x, za + RAIL_H, a.y], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]); geo.computeVertexNormals();
    const pane = new THREE.Mesh(geo, railGlass); pane.userData.rail = true; g.add(pane);
    const A = new THREE.Vector3(a.x, za + RAIL_H, a.y); const B = new THREE.Vector3(b.x, zb + RAIL_H, b.y);
    const l = A.distanceTo(B); if (l < 0.005) return;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, l + 0.02, 8), railSteel);
    bar.position.copy(A).add(B).multiplyScalar(0.5); bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    bar.castShadow = true; g.add(bar);
  }
  let routeLine: Pt[] | null = null;

  // ---- outside: the sky at the hour, and what the windows look out on --------------------------------------------
  const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false }));
  sky.renderOrder = -1; scene.add(sky);
  let outsideKey = '';
  let outsideGroup = new THREE.Group(); scene.add(outsideGroup);
  let groundMesh: THREE.Mesh | null = null;   // the ground outside: a floor to place on (pick)
  function outside(p: Plan, L: Required<NonNullable<Plan['light']>>, sun: ReturnType<typeof sunDir>, b: ReturnType<typeof bounds>) {
    // sky colours: night, dusk, day — a neutral grey when daylight is off
    const C = (h: string) => new THREE.Color(h);
    let top: THREE.Color; let horizon: THREE.Color;
    if (L.daylight <= 0) { top = C('#c9ced6'); horizon = C('#e3e6ea'); }
    else if (sun.el <= 0) { const t = Math.min(1, -sun.el * 4); top = C('#2a3550').lerp(C('#0b1020'), t); horizon = C('#d98c5f').lerp(C('#26304a'), t); }
    else if (sun.el < 0.3) { const t = sun.el / 0.3; top = C('#4a6fa5').lerp(C('#5b93d1'), t); horizon = C('#f4b183').lerp(C('#dfeaf2'), t); }
    else { top = C('#5b93d1'); horizon = C('#dfeaf2'); }
    const kind = p.outside ?? 'park';
    const ground = kind === 'park' ? C('#6d8f4e') : kind === 'city' ? C('#77797c') : kind === 'court' ? C('#c2b59d') : horizon.clone();
    const pos = sky.geometry.attributes.position; const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 450; const c = y >= 0 ? horizon.clone().lerp(top, Math.pow(y, 0.55)) : horizon.clone().lerp(ground.clone().multiplyScalar(0.8), Math.min(1, -y * 6));
      cols.set([c.r, c.g, c.b], i * 3);
    }
    sky.geometry.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    scene.background = horizon;
    // the ground and what stands on it: rebuilt only when the plan's outline or the kind changes
    const key = `${kind}|${b.x0.toFixed(1)},${b.y0.toFixed(1)},${b.x1.toFixed(1)},${b.y1.toFixed(1)}|${p.walls.length ? 1 : 0}`;
    const groundMat = outsideGroup.userData.ground as THREE.MeshStandardMaterial | undefined;
    if (key === outsideKey) { groundMat?.color.copy(ground); return; }
    outsideKey = key;
    scene.remove(outsideGroup);
    outsideGroup.traverse((x) => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); (Array.isArray(x.material) ? x.material : [x.material]).forEach((m) => { m.map?.dispose(); m.dispose(); }); } });
    outsideGroup = new THREE.Group(); scene.add(outsideGroup);
    const cx = (b.x0 + b.x1) / 2; const cz = (b.y0 + b.y1) / 2; const R0 = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 + 1;
    const gm = new THREE.MeshStandardMaterial({ color: ground, roughness: 1 });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), gm);
    g.rotation.x = -Math.PI / 2; g.position.set(cx, -0.01, cz); g.receiveShadow = true; g.userData = { kind: 'floor' };
    outsideGroup.add(g); outsideGroup.userData.ground = gm; groundMesh = g;
    if (kind === 'sky') { g.visible = false; return; }
    // a seed in 1 … 2³¹−2 whatever the plan's coordinates: a negative or zero one made negative "random" numbers, which put
    // the trees inside the path, on the building (owner 2026-12-15)
    let seed = ((Math.round(b.x0 * 13 + b.y1 * 7 + 101) % 2147483646) + 2147483646) % 2147483646 + 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const ring = (r0: number, r1: number) => { const a = rnd() * Math.PI * 2; const r = r0 + rnd() * (r1 - r0); return { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r }; };
    if (kind === 'park') {
      const trunk = new THREE.MeshStandardMaterial({ color: '#5a4030', roughness: 1 });
      const greens = ['#4c6e36', '#5f8040', '#3f5e2e', '#6f8c47'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
      const tg = new THREE.CylinderGeometry(0.14, 0.22, 2.6, 7);
      for (let i = 0; i < 60; i++) {
        const q = ring(R0 + 4, R0 + 55); const s = 0.8 + rnd() * 0.9;
        const t = new THREE.Mesh(tg, trunk); t.position.set(q.x, 1.3 * s, q.z); t.scale.setScalar(s);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 + rnd() * 1.2, 1), greens[i % greens.length]);
        crown.position.set(q.x, 2.6 * s + 1.4, q.z); crown.scale.set(s, s * (0.9 + rnd() * 0.5), s); crown.castShadow = true;
        outsideGroup.add(t, crown);
      }
      // a path around the building
      const path = new THREE.Mesh(new THREE.RingGeometry(R0 + 1.2, R0 + 3, 48), new THREE.MeshStandardMaterial({ color: '#b9ab95', roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      path.rotation.x = -Math.PI / 2; path.position.set(cx, -0.005, cz); outsideGroup.add(path);
    } else {
      // façades with rows of windows (one picture, repeated)
      const c = document.createElement('canvas'); c.width = 64; c.height = 64;
      const x = c.getContext('2d')!; x.fillStyle = '#ffffff'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#56606b'; x.fillRect(18, 14, 28, 34);
      const facade = (w: number, h: number, color: string) => {
        const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(Math.max(1, Math.round(w / 3.5)), Math.max(1, Math.round(h / 3.4))); t.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshStandardMaterial({ map: t, color, roughness: 0.9 });
      };
      const tones = ['#d8d1c4', '#c9c2b5', '#b7a48c', '#a9a39a', '#e0d6c2', '#9c968e'];
      if (kind === 'city') {
        for (let i = 0; i < 40; i++) {
          const q = ring(R0 + 14, R0 + 90); const w = 8 + rnd() * 14; const d = 8 + rnd() * 14; const h = 9 + rnd() * 36;
          const mat = facade(w, h, tones[i % tones.length]); const roof = new THREE.MeshStandardMaterial({ color: '#6c6a66', roughness: 1 });
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [mat, mat, roof, roof, mat, mat]);
          m.position.set(q.x, h / 2, q.z); m.rotation.y = rnd() * 0.4 - 0.2; outsideGroup.add(m);
        }
      } else {
        // a courtyard: four wings 9 m out, 14 m high
        const pad = 9; const H = 14; const x0 = b.x0 - pad; const x1 = b.x1 + pad; const z0 = b.y0 - pad; const z1 = b.y1 + pad;
        const wings: [number, number, number, number][] = [[(x0 + x1) / 2, z0 - 5, x1 - x0 + 20, 10], [(x0 + x1) / 2, z1 + 5, x1 - x0 + 20, 10], [x0 - 5, (z0 + z1) / 2, 10, z1 - z0], [x1 + 5, (z0 + z1) / 2, 10, z1 - z0]];
        for (const [wx, wz, w, d] of wings) {
          const mat = facade(Math.max(w, d), H, '#e0d4bb'); const roof = new THREE.MeshStandardMaterial({ color: '#8a5a44', roughness: 1 });
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), [mat, mat, roof, roof, mat, mat]); m.position.set(wx, H / 2, wz); outsideGroup.add(m);
        }
      }
    }
  }

  const greyMat = new THREE.MeshStandardMaterial({ color: '#b9b4ad', roughness: 0.9 }); greyMat.userData.keep = true;
  /** an entry's picture: its public one, else the viewer's own reference image (only in this browser), else none */
  const pictureOf = (e: PlanEntry | null | undefined): THREE.Texture | null => {
    if (!e) return null;
    if (e.image) return picture(e.image, () => { dirty = true; });
    const own = o.ownImage?.(e.ref);
    return own ? picture(own, () => { dirty = true; }, true) : null;
  };
  const frameMats = new Map<string, THREE.MeshStandardMaterial>();
  const frameMat = (style: keyof typeof FRAME_COLOR) => {
    let m = frameMats.get(style);
    if (!m) {
      const metal = style === 'gold' || style === 'silver';
      m = new THREE.MeshStandardMaterial({ color: FRAME_COLOR[style], roughness: metal ? 0.35 : style === 'wood' ? 0.7 : 0.55, metalness: metal ? 0.7 : 0 });
      m.userData.keep = true; frameMats.set(style, m);
    }
    return m;
  };
  function wallObject(p: Plan, it: WallItem): THREE.Object3D | null {
    const w = p.walls.find((x) => x.id === it.wall); if (!w) return null;
    const g = new THREE.Group();
    const o = outerOf(it);
    if (it.kind === 'work') {
      const f = frameOf(it); const fw = f.style === 'none' ? 0 : f.w; const mat = f.mat ?? 0;
      let z = 0;
      if (fw > 0) {
        const fr = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, 0.045), frameMat(f.style));
        fr.position.z = 0.0225; fr.castShadow = true; g.add(fr); z = 0.046;
      }
      if (mat > 0) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(it.w + 2 * mat, it.h + 2 * mat), new THREE.MeshStandardMaterial({ color: f.matColor ?? '#f7f4ec', roughness: 0.95 }));
        m.position.z = z + 0.001; g.add(m); z += 0.002;
      }
      const img = pictureOf(it.entry);
      const face = img ? new THREE.MeshStandardMaterial({ map: img, roughness: 0.7 }) : greyMat;
      if (!fw && !mat) {
        // unframed: the canvas on its stretcher
        const side = new THREE.MeshStandardMaterial({ color: '#e9e4da', roughness: 0.9 });
        const cv = new THREE.Mesh(new THREE.BoxGeometry(it.w, it.h, 0.03), [side, side, side, side, face, side]);
        cv.position.z = 0.015; cv.castShadow = true; g.add(cv);
      } else {
        const pic = new THREE.Mesh(new THREE.PlaneGeometry(it.w, it.h), face);
        pic.position.z = z + 0.001; g.add(pic);
      }
      // on wires from the rail
      if (w.rail) {
        const top = wallHeight(p, w) - 0.12 - it.y;
        const pts = [-1, 1].flatMap((s) => [new THREE.Vector3(s * o.w * 0.3, o.h / 2, 0.004), new THREE.Vector3(s * o.w * 0.18, top, 0.004)]);
        g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#8d8d8d' })));
      }
    } else {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(it.w, it.h, 0.01), [greyMat, greyMat, greyMat, greyMat, new THREE.MeshStandardMaterial({ map: textTexture(it, () => { dirty = true; }), roughness: 0.9 }), greyMat]);
      panel.position.z = 0.005;
      g.add(panel);
    }
    g.traverse((x) => { x.userData = { kind: 'item', id: it.id }; });
    markOutline(g, it);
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
  /** where an object stands within its floor (lights and skylights: at the ceiling) — and above the ground */
  const floorY = (p: Plan, it: FloorItem) => (it.kind === 'skylight' || it.kind === 'light' ? roomHeight(p, roomAt(p, it)) : 0);
  const worldY = (it: FloorItem) => { const id = itemLevel.get(it.id) ?? GROUND; return zOf(id) + floorY(lv(id), it); };
  function floorObject(p: Plan, it: FloorItem): THREE.Object3D {
    const g = new THREE.Group();
    const mat = (c: string, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    const box = (w: number, h: number, d: number, m: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true; g.add(b); return b;
    };
    if (it.kind === 'plinth' || it.kind === 'vitrine') box(it.w, it.h, it.d, mat(it.color ?? '#f6f5f2'), 0, it.h / 2, 0);
    if (it.kind === 'stair') {
      // the steps in stone, each a block under its tread — a thick stepped underside on straight, turning and imperial
      // stairs, thin cantilevered treads on curved and spiral ones; glass balustrades with a handrail on every open edge
      const s = stairOf(it); const thin = it.stair === 'spiral' || it.stair === 'curved';
      const stone = mat(it.color ?? '#ddd6ca', 0.75); const nose = mat('#c9c1b3', 0.7);
      for (const t of s.treads) {
        const depth = thin ? 0.08 : Math.min(t.z, t.landing ? 0.35 : 0.42);
        if (depth <= 0.005) continue;
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(t.poly.map((v) => new THREE.Vector2(v.x, -v.y))), { depth, bevelEnabled: false });
        const m = new THREE.Mesh(geo, [nose, stone]);
        m.rotation.x = -Math.PI / 2; m.position.y = t.z - depth; m.castShadow = true; m.receiveShadow = true; g.add(m);
      }
      if (s.column && s.columnAt) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(s.column, s.column, s.rise + RAIL_H, 20), mat('#b9b2a6', 0.6));
        col.position.set(s.columnAt.x, (s.rise + RAIL_H) / 2, s.columnAt.y); col.castShadow = true; g.add(col);
      }
      for (const e of railEdges(s)) balustrade(g, e.a, e.b, e.za, e.zb);
    }
    if (it.kind === 'plinth' && it.entry) {
      const ww = it.work ?? { w: Math.min(it.w * 0.8, 0.5), h: 0.6, d: Math.min(it.d * 0.8, 0.4) };
      const img = pictureOf(it.entry);
      const front = img ? new THREE.MeshStandardMaterial({ map: img, roughness: 0.6 }) : greyMat;
      const stone = mat('#8d877f', 0.7);
      box(ww.w, ww.h, Math.max(0.02, ww.d), [stone, stone, stone, stone, front, stone], 0, it.h + ww.h / 2, 0);
    }
    if (it.kind === 'vitrine') {
      const v = layoutVitrine(it);
      const hood = Math.max(0.4, v.tallest + 0.12);
      const glassBox = new THREE.Mesh(new THREE.BoxGeometry(it.w, hood, it.d),
        new THREE.MeshPhysicalMaterial({ color: '#e6f0f5', transparent: true, opacity: 0.15, roughness: 0.05, depthWrite: false }));
      glassBox.position.y = it.h + hood / 2;
      g.add(glassBox);
      for (const q of v.placed) {
        const img = pictureOf(q.e);
        const face = img ? new THREE.MeshStandardMaterial({ map: img, roughness: 0.8 }) : greyMat;
        const side = mat('#d8d2c6');
        // flat things lie with the picture up; objects stand with it to the front
        const m = q.flat ? [side, side, face, side, side, side] : [side, side, side, side, face, side];
        box(q.w, q.h, q.d, m, q.x, it.h + q.h / 2 + 0.002, q.z);
      }
    }
    if (it.kind === 'bench') {
      const wood = mat(it.color ?? '#8a6a4a', 0.6);
      box(it.w, 0.06, it.d, wood, 0, it.h - 0.03, 0);
      for (const s of [-1, 1]) box(0.06, it.h - 0.06, it.d * 0.85, mat('#3a3a3a', 0.5), s * (it.w / 2 - 0.12), (it.h - 0.06) / 2, 0);
    }
    if (it.kind === 'barrier') {
      const n = Math.max(1, Math.round(it.w / 2)); const metal = new THREE.MeshStandardMaterial({ color: '#b9a46a', roughness: 0.35, metalness: 0.7 });
      const rope = mat(it.color ?? '#7a1f1f', 0.7);
      for (let i = 0; i <= n; i++) {
        const x = -it.w / 2 + (it.w * i) / n;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, it.h, 10), metal); post.position.set(x, it.h / 2, 0); post.castShadow = true; g.add(post);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.03, 18), metal); foot.position.set(x, 0.015, 0); g.add(foot);
        if (i < n) {
          const x2 = -it.w / 2 + (it.w * (i + 1)) / n; const top = it.h - 0.05;
          const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, top, 0), new THREE.Vector3((x + x2) / 2, top - 0.25, 0), new THREE.Vector3(x2, top, 0));
          const r = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.014, 6), rope); r.castShadow = true; g.add(r);
        }
      }
      // something to click on
      const hit = new THREE.Mesh(new THREE.BoxGeometry(it.w, it.h, 0.2), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = it.h / 2; g.add(hit);
    }
    if (it.kind === 'light') {
      // a ceiling light: a glowing disc in a rim flush with the ceiling, or a shade on a cable hanging lower (the light
      // itself is the room's lamp, lamps() — this is what one sees of it)
      const r = it.w / 2; const drop = Math.max(0.05, it.h);
      const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff6e4').multiplyScalar(Math.min(1.6, 0.8 + 0.4 * (it.power ?? 1))) });
      const rim = mat('#e9e7e2', 0.6);
      if (drop <= 0.15) {
        const body = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.05, 32), rim); body.position.y = -0.025; g.add(body);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 32), glow); disc.rotation.x = Math.PI / 2; disc.position.y = -0.052; g.add(disc);
      } else {
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, drop - 0.12, 6), mat('#2a2a2a')); cable.position.y = -(drop - 0.12) / 2; g.add(cable);
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.04, r, 0.14, 32, 1, true), new THREE.MeshStandardMaterial({ color: '#2b2b2d', roughness: 0.5, side: THREE.DoubleSide }));
        shade.position.y = -drop + 0.07; g.add(shade);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(r * 0.96, 32), glow); disc.rotation.x = Math.PI / 2; disc.position.y = -drop + 0.005; g.add(disc);
      }
      // something to click on
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.05, r + 0.05, drop + 0.02, 12), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = -drop / 2; g.add(hit);
    }
    if (it.kind === 'skylight') {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(it.w, it.d), new THREE.MeshPhysicalMaterial({ color: '#dfeaf5', transparent: true, opacity: 0.25, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }));
      pane.rotation.x = -Math.PI / 2; pane.position.y = 0.25; g.add(pane);
      const rim = mat('#e8e6e1', 0.9);
      for (const [w, d, x, z] of [[it.w + 0.1, 0.05, 0, -it.d / 2], [it.w + 0.1, 0.05, 0, it.d / 2], [0.05, it.d, -it.w / 2, 0], [0.05, it.d, it.w / 2, 0]] as const) {
        const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), rim); r.position.set(x, 0.12, z); r.castShadow = true; g.add(r);
      }
    }
    if (it.kind === 'visitor') {
      // a figure it.h tall: legs, body, arms, head (no faces — a scale figure as architects draw them)
      const H = it.h; const cloth = mat(it.color ?? '#3c4a63', 0.9); const dark = mat('#2c2c30', 0.9); const skin = mat('#d6b596', 0.8);
      const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z = 0, sx = 1, sz = 1) => {
        const o2 = new THREE.Mesh(geo, m); o2.position.set(x, y, z); o2.scale.set(sx, 1, sz); o2.castShadow = true; g.add(o2);
      };
      const who = whoOf(it);
      if (who === 'wheelchair') {
        // a wheelchair (seat 0.5 m, big wheels at the sides, casters in front, a back) and someone sitting in it,
        // facing +z like the standing figures (local front = +z)
        const metal = new THREE.MeshStandardMaterial({ color: '#8d9096', roughness: 0.35, metalness: 0.7 });
        const tyre = mat('#1f1f22', 0.8);
        const seatY = 0.5; const sw = 0.46;
        part(new THREE.BoxGeometry(sw, 0.05, 0.44), dark, 0, seatY, 0.02);
        part(new THREE.BoxGeometry(sw, 0.42, 0.04), dark, 0, seatY + 0.24, -0.2);
        for (const sx of [-1, 1]) {
          const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.025, 8, 28), tyre); wheel.rotation.y = Math.PI / 2; wheel.position.set(sx * (sw / 2 + 0.05), 0.31, -0.08); wheel.castShadow = true; g.add(wheel);
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.008, 6, 24), metal); rim.rotation.y = Math.PI / 2; rim.position.set(sx * (sw / 2 + 0.08), 0.31, -0.08); g.add(rim);
          const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), tyre); caster.rotation.z = Math.PI / 2; caster.position.set(sx * (sw / 2 - 0.03), 0.06, 0.3); g.add(caster);
          part(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 6), metal, sx * (sw / 2 - 0.03), 0.3, 0.3);
          part(new THREE.BoxGeometry(0.03, 0.03, 0.18), dark, sx * (sw / 2 - 0.04), 0.1, 0.42);   // footrests
        }
        // the person: thighs forward on the seat, shins down, a body and head above the seat (it.h = to the top of the head)
        const top = Math.max(1.0, H); const body = (top - seatY) * 0.55; const head = (top - seatY) * 0.12;
        for (const sx of [-1, 1]) {
          part(new THREE.BoxGeometry(0.13, 0.13, 0.42), dark, sx * 0.09, seatY + 0.09, 0.14);
          part(new THREE.BoxGeometry(0.11, 0.42, 0.11), dark, sx * 0.09, seatY - 0.17, 0.36);
          part(new THREE.CylinderGeometry(0.035, 0.03, body * 0.85, 8), cloth, sx * 0.2, seatY + 0.05 + body * 0.5, 0.02);
        }
        part(new THREE.CylinderGeometry(0.16, 0.14, body, 14), cloth, 0, seatY + 0.05 + body / 2, -0.08, 1.1, 0.7);
        const hd = new THREE.Mesh(new THREE.SphereGeometry(head, 16, 12), skin); hd.position.set(0, top - head, -0.06); hd.scale.set(0.9, 1.08, 0.95); hd.castShadow = true; g.add(hd);
      } else {
        // a child: shorter legs and a larger head for its height
        // in three groups (2026-12-13: visitors sit down on benches — figurePose()): the legs standing, the legs seated
        // (thighs forward, shins down; hidden while standing) and the rest, lowered onto the seat when sitting
        const kid = who === 'child';
        const leg = H * (kid ? 0.42 : 0.47); const body = H * (kid ? 0.33 : 0.32); const head = H * (kid ? 0.09 : 0.065);
        const legs = new THREE.Group(); legs.name = 'legs'; const upper = new THREE.Group(); upper.name = 'upper'; legOf.set(upper, leg);
        const sitLegs = new THREE.Group(); sitLegs.name = 'sitlegs'; sitLegs.visible = false;
        const into = (grp: THREE.Group, fn: () => void) => { const before = g.children.length; fn(); for (const c of g.children.slice(before)) grp.add(c); };
        into(legs, () => { for (const s of [-1, 1]) part(new THREE.CylinderGeometry(H * 0.042, H * 0.036, leg, 10), dark, s * H * 0.055, leg / 2); });
        into(upper, () => {
          part(new THREE.CylinderGeometry(H * 0.12, H * 0.1, body, 14), cloth, 0, leg + body / 2, 0, 1.15, 0.62);
          for (const s of [-1, 1]) part(new THREE.CylinderGeometry(H * 0.032, H * 0.028, body * 1.05, 8), cloth, s * H * 0.155, leg + body * 0.48, 0);
          part(new THREE.CylinderGeometry(H * 0.03, H * 0.03, H * 0.05, 8), skin, 0, leg + body + H * 0.02);
          const hd = new THREE.Mesh(new THREE.SphereGeometry(head, 16, 12), skin); hd.position.set(0, leg + body + H * 0.045 + head, 0); hd.scale.set(0.9, 1.08, 0.95); hd.castShadow = true; g.add(hd);
        });
        // seated on a seat 1 m up (figurePose scales it to the bench): thighs forward from the hips, shins down to the floor
        const thigh = leg * 0.5;
        into(sitLegs, () => {
          for (const s of [-1, 1]) {
            part(new THREE.BoxGeometry(H * 0.075, H * 0.075, thigh), dark, s * H * 0.055, 0, thigh / 2);
            const shin = new THREE.Mesh(new THREE.BoxGeometry(H * 0.065, 1, H * 0.065), dark); shin.name = 'shin'; shin.position.set(s * H * 0.055, -0.5, thigh); shin.castShadow = true; g.add(shin);
          }
        });
        g.add(legs, upper, sitLegs);
      }
    }
    g.traverse((x) => { x.userData = { kind: 'item', id: it.id }; });
    markOutline(g, it);
    g.position.set(it.x, floorY(p, it), it.y); g.rotation.y = (-(it.rot ?? 0) * Math.PI) / 180;
    return g;
  }
  function outline(w: number, h: number, color: string) {
    const geo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, h));
    const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color }));
    l.position.z = 0.05;
    return l;
  }
  /** the selection's blue outline or a check's red one — swapped on the item's object alone (no rebuild) */
  function markOutline(g: THREE.Object3D, it: Item) {
    for (const c of [...g.children]) if (c.userData.outline) { g.remove(c); disposeTree(c); }
    const col = it.id === selected ? '#3b6fe0' : warned.has(it.id) ? '#d0342c' : null;
    if (!col) return;
    let ol: THREE.LineSegments;
    if (isWallItem(it)) { const pad = it.id === selected ? 0.1 : 0.06; const o2 = outerOf(it); ol = outline(o2.w + pad, o2.h + pad, col); }
    else { ol = outline(it.w + 0.1, it.d + 0.1, col); ol.rotation.x = -Math.PI / 2; ol.position.y = it.kind === 'skylight' ? -0.02 : it.kind === 'light' ? -Math.max(0.05, it.h) - 0.01 : 0.01; }
    ol.userData = { kind: 'item', id: it.id, outline: true }; g.add(ol);
  }
  function reOutline(ids: Iterable<string | null>) {
    for (const id of ids) {
      if (!id) continue;
      const g = objects.get(id); const it = P().items.find((x) => x.id === id);
      if (g && it) markOutline(g, it);
    }
    dirty = true;
  }
  /** a soft round light, white in the middle (shared by every pool) */
  let poolTex: THREE.Texture | null = null;
  const poolMats = new Map<string, THREE.MeshBasicMaterial>();
  function poolMat(c: THREE.Color) {
    const key = c.getHexString() + c.r.toFixed(3);
    let m = poolMats.get(key);
    if (!m) {
      if (!poolTex) {
        const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
        if (g) { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, '#d8d8d8'); gr.addColorStop(0.8, '#3a3a3a'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
        poolTex = new THREE.CanvasTexture(cv); poolTex.colorSpace = THREE.SRGBColorSpace;
      }
      m = new THREE.MeshBasicMaterial({ map: poolTex, color: c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });   // no polygon offset: on a wall seen at a slant it pushed the pool through the work in front
      m.userData.keep = true; poolMats.set(key, m);
    }
    return m;
  }
  /**
   * a spotlit item without a light of its own (owner 2026-12-13, speed: up to 24 spotlights meant a shader recompile at
   * every change and a slow frame on phones). What the spot gave it — E = spotLux lux, seen as colour·E·LUX_K/π on a
   * matt surface — becomes the item's own glow (emissive = its colour and picture), and the spill around it a soft pool
   * of the same light on the wall (or the floor around a plinth or vitrine), added on top of what is there.
   */
  function lightUp(p: Plan, it: Item, g: THREE.Object3D, warm: THREE.Color) {
    const lux = spotLux(p, it); if (lux <= 0) return;
    // the beam meets a work steeply (from the ceiling 1.8 m out) and the room's light is in the picture already: the
    // work's own glow a third of the lux's full value (tried on screenshots against the spotlights, 2026-12-13)
    const k = (lux * LUX_K) / Math.PI; const kw = k * 0.3;
    const done = new Map<THREE.Material, THREE.Material>();
    g.traverse((x) => {
      if (!(x instanceof THREE.Mesh) || x.userData.pool) return;
      if (!isWallItem(it) && x.position.y < it.h) return;   // the plinth or the vitrine's base: only what stands on it is lit
      const one = (m: THREE.Material) => {
        if (!(m instanceof THREE.MeshStandardMaterial) || !m.visible || m.transparent) return m;
        let c = done.get(m);
        if (!c) {
          const n = m.userData.keep ? m.clone() : m; n.userData = { ...n.userData, keep: false };
          n.emissive.copy(n.color).multiply(warm); n.emissiveMap = n.map; n.emissiveIntensity = kw;
          done.set(m, n); c = n;
        }
        return c;
      };
      x.material = Array.isArray(x.material) ? x.material.map(one) : one(x.material);
    });
    const geo = new THREE.PlaneGeometry(1, 1);
    let pool: THREE.Mesh;
    if (isWallItem(it)) {
      const w = p.walls.find((x) => x.id === it.wall); if (!w) return;
      const o2 = outerOf(it); const reach = Math.max(o2.w, o2.h) / 2 + 0.25;
      // the beam aimed at the work: a pool centred on it, a little taller than wide (owner 2026-12-13: it sat too high
      // and glared white) — what it adds kept below the wall's own colour, so the wall never burns out
      pool = new THREE.Mesh(geo, poolMat(new THREE.Color(wallColour(p, w, it.side)).multiply(warm).multiplyScalar(Math.min(0.28, k * 0.14))));
      pool.scale.set(2 * reach + 0.3, 2 * reach + 0.5, 1);
      pool.position.set(0, 0.06, 0.004);
    } else {
      const reach = Math.max(it.w, it.d) / 2 + 0.9;
      pool = new THREE.Mesh(geo, poolMat(new THREE.Color(p.floorColor ?? FLOOR_COLOR).multiply(warm).multiplyScalar(Math.min(0.3, k * 0.12))));
      pool.scale.set(2 * reach, 2 * reach, 1); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.02;
    }
    pool.raycast = () => {}; pool.userData = { kind: 'item', id: it.id, pool: true }; pool.renderOrder = 1;
    g.add(pool);
  }

  // ---- looking around ---------------------------------------------------------------------------------------
  function home() {
    const act = activeLevel(); const p = lv(act); const b = bounds(p.walls.length ? p : P()); const z = zOf(act);
    const cx = (b.x0 + b.x1) / 2; const cz = (b.y0 + b.y1) / 2; const size = Math.max(b.x1 - b.x0, b.y1 - b.y0, 6);
    if (mode === 'orbit') {
      camera.position.set(cx + size * 0.35, z + size * 0.9, cz + size * 0.95); controls.target.set(cx, z + 0.8, cz); controls.update();
    } else {
      const r = p.rooms[0] ?? { x: cx, y: cz };
      walkLevel = act; onStair = null;
      camera.position.set(r.x, z + eye, r.y); yaw = 0; pitch = 0; look();
    }
  }
  // ---- walking between floors (owner 2026-12-14): the floor one is on, and the stair and step one stands on ------
  let walkLevel = GROUND;
  let onStair: { id: string; step: number; branch: number; z: number } | null = null;
  /** the height one stands at: the floor's, plus the step's while on a stair */
  const groundZ = () => zOf(walkLevel) + (onStair?.z ?? 0);
  const stairItem = (id: string) => P().items.find((x): x is FloorItem => x.id === id && !isWallItem(x) && x.kind === 'stair') ?? null;
  /** onto another floor (up or down a stair): the panel follows */
  const toLevel = (id: string) => { if (id === walkLevel) return; walkLevel = id; o.onLevel?.(id); levelChanged(); };
  /**
   * A step on or near a stair: onto its first step across its foot (the way on), up and down its steps — each step one
   * may reach from the last, a spiral's turns lying over each other —, off at the top onto the floor above (the way off)
   * or at the foot back onto this floor; its sides and the balustrade round its hole in the floor above hold one back
   * (sliding along them). Anywhere else the step is left as it was.
   */
  function stairStep(from: Pt, to: Pt): Pt {
    const slide = (ok: (q: Pt) => boolean): Pt => { for (const c of [{ x: to.x, y: from.y }, { x: from.x, y: to.y }]) if (ok(c)) return c; return from; };
    if (onStair) {
      const st = stairItem(onStair.id); if (!st) { onStair = null; return to; }
      const s = stairOf(st); const lf = toLocal(st, from); const lt = toLocal(st, to);
      const t = treadAt(s, lt, onStair);
      if (t) { onStair = { ...onStair, step: t.step, branch: t.branch || onStair.branch, z: t.z }; return to; }
      if (onStair.step <= 2 && s.entries.some((e) => crossesEdge(lf, lt, e.a, e.b))) { onStair = null; return to; }
      const off = s.exits.find((x) => (!x.branch || !onStair!.branch || x.branch === onStair!.branch) && crossesEdge(lf, lt, x.a, x.b));
      if (off && onStair.step >= s.n - 3) { const up = levelAbove(P(), walkLevel); onStair = null; if (up) toLevel(up.id); return to; }
      const near = onStair;
      return slide((q) => { const tc = treadAt(s, toLocal(st, q), near); if (tc) onStair = { ...near, step: tc.step, z: tc.z }; return !!tc; });
    }
    const here = lv(walkLevel);
    const inStair = (st: FloorItem, q: Pt) => { const s = stairOf(st); const l = toLocal(st, q); return s.voids.some((v) => inPoly(l, v)) || s.treads.some((t) => inPoly(l, t.poly)); };
    for (const st of here.items) {
      if (isWallItem(st) || st.kind !== 'stair' || !inStair(st, to)) continue;
      const s = stairOf(st); const lf = toLocal(st, from); const lt = toLocal(st, to);
      const e = s.entries.find((w) => crossesEdge(lf, lt, w.a, w.b));
      const t = e ? treadAt(s, lt, { step: 1, branch: e.branch }) : null;
      if (t) { onStair = { id: st.id, step: t.step, branch: t.branch, z: t.z }; return to; }
      return slide((q) => !inStair(st, q));
    }
    for (const st of arrivalsOf(here)) {
      const s = stairOf(st); const lt = toLocal(st, to);
      if (!s.voids.some((v) => inPoly(lt, v))) continue;
      const lf = toLocal(st, from);
      const x = s.exits.find((w) => crossesEdge(lf, lt, w.a, w.b));
      const t = x ? treadAt(s, lt, { step: s.n - 1, branch: x.branch }) : null;
      if (t) { onStair = { id: st.id, step: t.step, branch: t.branch, z: t.z }; toLevel(st.floor ?? GROUND); return to; }
      return slide((q) => !s.voids.some((v) => inPoly(toLocal(st, q), v)));
    }
    return to;
  }
  let yaw = 0; let pitch = 0;
  const look = () => { camera.rotation.set(0, 0, 0); camera.rotation.order = 'YXZ'; camera.rotation.y = yaw; camera.rotation.x = pitch; };
  const keys = new Set<string>();
  let rise = 0;          // vertical speed while in a jump
  // who walks (owner 2026-12-12: "walk around the exhibition as a child or a wheelchair user"): their eye height;
  // in a wheelchair no jumps, no windows, no benches
  let walker: Who = 'adult'; let eye = EYE;
  let seat: { id: string; stand: Pt } | null = null;   // the bench sat on, and where one stands up again
  /** sit on a bench: on its middle line where one is nearest, facing the side one looks towards */
  function sit(id: string) {
    const it = P().items.find((x) => x.id === id);
    if (!it || isWallItem(it) || it.kind !== 'bench' || walker === 'wheelchair') return;
    const a = ((it.rot ?? 0) * Math.PI) / 180; const ux = Math.cos(a); const uy = Math.sin(a);
    const nx = -uy; const ny = ux;
    const along = Math.max(-(it.w / 2 - 0.3), Math.min(it.w / 2 - 0.3, (camera.position.x - it.x) * ux + (camera.position.z - it.y) * uy));
    const fx = -Math.sin(yaw); const fz = -Math.cos(yaw);
    const k = fx * nx + fz * ny >= 0 ? 1 : -1;     // facing the side one looks towards
    const px = it.x + ux * along; const pz = it.y + uy * along;
    toLevel(itemLevel.get(it.id) ?? GROUND); onStair = null;
    camera.position.set(px, worldY(it) + it.h + SEATED_EYE, pz);
    yaw = Math.atan2(-nx * k, -ny * k); pitch = 0; rise = 0; keys.clear(); look(); dirty = true;
    seat = { id, stand: { x: px + nx * k * (it.d / 2 + 0.35), y: pz + ny * k * (it.d / 2 + 0.35) } };
    o.onSeat?.(id);
  }
  function standUp() {
    if (!seat) return;
    camera.position.set(seat.stand.x, groundZ() + eye, seat.stand.y); look(); dirty = true;
    seat = null; o.onSeat?.(null);
  }
  /** a step against a wall slides along it (owner 2026-12-13: "slide off walls"), round a door's jamb into the door
   *  instead of sticking: one is a circle 25 cm across the middle, each wall the solid stretches between the openings
   *  one may pass (doors and openings; a window too while in a jump — owner 2026-12-12: "jump out of windows" — one
   *  that one can climb, its sill at most 1.2 m up and the opening at least 60 cm high and wide — on the ground floor
   *  only), and the point is
   *  pushed out of every stretch it came too close to: the jambs' ends are round, so a step off the middle of a door
   *  is led into it */
  function walkTo(from: Pt, to: Pt): Pt {
    // near the top of a stair one is up among the walls of the floor above, not those below: a wall below the doorway
    // the stair leads into held one back short of its last step (owner 2026-12-15: up impossible, down possible)
    const climbing = onStair ? stairItem(onStair.id) : null;
    const above = climbing && onStair && onStair.step >= stairOf(climbing).n - 3 ? levelAbove(P(), walkLevel) : null;
    const p = lv(above ? above.id : walkLevel); const R = 0.25;
    const inAir = walker !== 'wheelchair' && (rise !== 0 || camera.position.y > groundZ() + eye + 0.02);
    const q = { ...to };
    for (let round = 0; round < 3; round++) {
      let moved = false;
      for (const w of p.walls) {
        const f = frame(w); const half = w.t / 2 + R;
        const off = (q.x - w.a.x) * f.nx + (q.y - w.a.y) * f.ny;
        if (Math.abs(off) >= half) continue;
        const at = (q.x - w.a.x) * f.ux + (q.y - w.a.y) * f.uy;
        if (at < -half || at > f.l + half) continue;
        // out of a window only on the ground floor (owner 2026-12-14: never from a floor above)
        const gaps = p.openings.filter((op) => op.wall === w.id && (op.kind !== 'window' ? op.h > 1.8 : inAir && walkLevel === GROUND && !above && (op.sill ?? 0.9) <= 1.2 && op.h >= 0.6 && op.w >= 0.6))
          .map((op) => [op.at - op.w / 2, op.at + op.w / 2] as const).sort((a, b) => a[0] - b[0]);
        // the solid stretches: the wall less its gaps
        const solid: [number, number][] = []; let u = 0;
        for (const [g0, g1] of gaps) { if (g0 > u) solid.push([u, g0]); u = Math.max(u, g1); }
        if (u < f.l) solid.push([u, f.l]);
        for (const [u0, u1] of solid) {
          const c = Math.min(u1, Math.max(u0, at));
          const cx = w.a.x + f.ux * c; const cy = w.a.y + f.uy * c;
          let dx = q.x - cx; let dy = q.y - cy; let d = Math.hypot(dx, dy);
          if (d >= half) continue;
          if (d < 1e-6) {
            // right on the wall's line: back out to the side one came from
            const s0 = (from.x - w.a.x) * f.nx + (from.y - w.a.y) * f.ny || 1;
            dx = f.nx * Math.sign(s0); dy = f.ny * Math.sign(s0); d = 1;
          } else if (c > u0 && c < u1 && Math.sign((from.x - w.a.x) * f.nx + (from.y - w.a.y) * f.ny) !== Math.sign(off)) {
            // the step crossed the wall's middle (a thin wall): back to the side one came from
            dx = -dx; dy = -dy;
          }
          q.x = cx + (dx / d) * half; q.y = cy + (dy / d) * half; moved = true;
        }
      }
      if (!moved) break;
    }
    return stairStep(from, q);
  }
  let last = performance.now();
  /** following the route: the points, where it is, a pause to look around at the rooms */
  let touring: { pts: Pt[]; stops: Set<number>; i: number; look: number; onEnd?: () => void } | null = null;
  function stopTour() { const t = touring; touring = null; t?.onEnd?.(); }
  function tourStep(dt: number) {
    const t = touring!;
    if (t.look > 0) {
      // looking around in a room: a slow full turn
      const turn = Math.min(t.look, dt * (Math.PI / 4)); yaw += turn; t.look -= turn; look(); dirty = true; return;
    }
    const q = t.pts[t.i]; if (!q) { stopTour(); return; }
    const dx = q.x - camera.position.x; const dz = q.y - camera.position.z; const d = Math.hypot(dx, dz);
    // face the way: yaw 0 looks toward −z
    const want = Math.atan2(-dx, -dz); let dy = want - yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    yaw += dy * Math.min(1, dt * 3); pitch += (0 - pitch) * Math.min(1, dt * 3);
    const step = 1.1 * dt;
    if (d <= step) { camera.position.x = q.x; camera.position.z = q.y; if (t.stops.has(t.i)) t.look = Math.PI * 2; t.i++; }
    else { camera.position.x += (dx / d) * step; camera.position.z += (dz / d) * step; }
    look(); dirty = true;
  }
  // ---- visitors strolling (owner 2026-12-12: "placed visitors should move around a bit and look at placed entries") --
  // only in the 3D view, the plan keeps where they were placed: from there each walks to a spot in front of a work, a
  // plinth or a vitrine it can reach (through doors, round objects), looks at it a while, and goes on
  interface Stroller {
    x: number; y: number; a: number; px: number; py: number; look: number; key: string;
    to: { x: number; y: number; face: Pt; key: string; seat?: { x: number; y: number; a: number; h: number } } | null;
    /** sitting on a bench (owner 2026-12-13): how high, where to stand up to */
    sit?: { h: number; stand: Pt } | null;
    /** works looked at since the last rest */
    seen?: number;
  }
  const strollers = new Map<string, Stroller>();
  let strolling = true;
  const SPEED: Record<Who, number> = { adult: 0.75, child: 0.95, wheelchair: 0.65 };
  const faceAngle = (from: Pt, to: Pt) => Math.atan2(-(to.x - from.x), to.y - from.y);
  function strollInit() {
    const keep = new Map(strollers); strollers.clear();
    for (const it of P().items) {
      if (it.kind !== 'visitor' || isWallItem(it)) continue;
      const was = keep.get(it.id);
      // kept where it had got to unless it was moved in the plan meanwhile
      if (was && was.px === it.x && was.py === it.y) strollers.set(it.id, was);
      else strollers.set(it.id, { x: it.x, y: it.y, a: ((it.rot ?? 0) * Math.PI) / 180, px: it.x, py: it.y, look: 2 + Math.random() * 6, to: null, key: '' });
    }
    for (const [id, st] of strollers) placeStroller(id, st);
  }
  function placeStroller(id: string, st: Stroller) {
    const g = objects.get(id); if (!g) return;
    g.position.x = st.x; g.position.z = st.y; g.rotation.y = -st.a;
    figurePose(g, st.sit ? st.sit.h : null);
  }
  /** a figure standing, or sitting on a seat `seat` m high: the upper body lowered onto it, the seated legs shown */
  function figurePose(g: THREE.Object3D, seat: number | null) {
    const upper = g.getObjectByName('upper'); const legs = g.getObjectByName('legs'); const sit = g.getObjectByName('sitlegs');
    if (!upper || !legs || !sit) return;
    const leg = legOf.get(upper); if (leg === undefined) return;
    legs.visible = seat === null; sit.visible = seat !== null;
    upper.position.y = seat === null ? 0 : seat + 0.04 - leg;
    if (seat !== null) {
      sit.position.y = seat + 0.04;
      sit.traverse((x) => { if (x.name === 'shin') { x.scale.y = seat + 0.04; x.position.y = -(seat + 0.04) / 2; } });
    }
  }
  /** the places on the benches (one every 60 cm, on both sides): where one sits, where one stands to sit down, facing out */
  function benchSeats(p: Plan): { key: string; seat: Pt; stand: Pt; a: number; h: number }[] {
    const out: { key: string; seat: Pt; stand: Pt; a: number; h: number }[] = [];
    for (const b of p.items) {
      if (b.kind !== 'bench' || isWallItem(b)) continue;
      const r = ((b.rot ?? 0) * Math.PI) / 180; const ux = Math.cos(r); const uy = Math.sin(r); const nx = -uy; const ny = ux;
      const n = Math.max(1, Math.floor(b.w / 0.6));
      for (let k = 0; k < n; k++) for (const side of [1, -1]) {
        const u = -b.w / 2 + ((k + 0.5) * b.w) / n;
        const seat = { x: b.x + ux * u - nx * side * 0.05, y: b.y + uy * u - ny * side * 0.05 };
        const stand = { x: b.x + ux * u + nx * side * (b.d / 2 + 0.35), y: b.y + uy * u + ny * side * (b.d / 2 + 0.35) };
        out.push({ key: `bench:${b.id}:${String(k)}:${String(side)}`, seat, stand, a: faceAngle(seat, stand), h: b.h });
      }
    }
    return out;
  }
  function nextSpot(id: string, st: Stroller) {
    const p = lv(itemLevel.get(id) ?? GROUND); const taken = new Set([...strollers.values()].flatMap((x) => [x.key, x.to?.key ?? '']));
    const here = { x: st.x, y: st.y };
    // now and then a rest on a bench (owner 2026-12-13) — more likely the more one has looked at; not in a wheelchair
    const it = p.items.find((x) => x.id === id);
    const rest = () => {
      if (!it || isWallItem(it) || whoOf(it) === 'wheelchair') return false;
      const seats = benchSeats(p).filter((b) => !taken.has(b.key) && walkable(p, here, b.stand) && Math.hypot(b.stand.x - st.x, b.stand.y - st.y) < 25);
      if (!seats.length) return false;
      const b = seats.sort((x, y) => Math.hypot(x.stand.x - st.x, x.stand.y - st.y) - Math.hypot(y.stand.x - st.x, y.stand.y - st.y))[Math.floor(Math.random() * Math.min(3, seats.length))];
      st.to = { x: b.stand.x, y: b.stand.y, face: b.seat, key: b.key, seat: { x: b.seat.x, y: b.seat.y, a: b.a, h: b.h } };
      return true;
    };
    if (Math.random() < Math.min(0.6, 0.08 * (st.seen ?? 0)) && rest()) return;
    const options = strollSpots(p).map((q) => ({ q, key: `${q.id}:${q.x.toFixed(1)},${q.y.toFixed(1)}`, d: Math.hypot(q.x - st.x, q.y - st.y) }))
      .filter((o) => !taken.has(o.key) && o.key.split(':')[0] !== st.key.split(':')[0] && o.d > 0.3 && o.d < 25 && walkable(p, here, o.q));
    if (options.length) {
      // nearer works more likely
      const wts = options.map((o) => 1 / (1 + o.d)); let r = Math.random() * wts.reduce((a, b) => a + b, 0);
      const o = options[wts.findIndex((wt) => (r -= wt) <= 0)] ?? options[0];
      st.to = { x: o.q.x, y: o.q.y, face: o.q.at, key: o.key };
      return;
    }
    // nothing to look at within reach: a few steps somewhere free
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2; const r = 0.8 + Math.random() * 1.5;
      const q = { x: st.x + Math.cos(a) * r, y: st.y + Math.sin(a) * r };
      if (walkable(p, here, q) && !p.walls.some((w) => Math.abs((q.x - w.a.x) * frame(w).nx + (q.y - w.a.y) * frame(w).ny) < w.t / 2 + 0.4 && project(w, q).at > -0.3 && project(w, q).at < len(w) + 0.3)) {
        st.to = { x: q.x, y: q.y, face: { x: q.x + Math.cos(a), y: q.y + Math.sin(a) }, key: '' }; return;
      }
    }
    // nothing to look at, nowhere to step: a seat if there is one, else a while longer here
    if (rest()) return;
    st.look = 3 + Math.random() * 4;
  }
  function strollStep(dt: number) {
    const p = P();
    for (const [id, st] of strollers) {
      if (id === selected) continue;   // a chosen visitor waits to be moved or changed
      const it = p.items.find((x) => x.id === id); if (!it || isWallItem(it)) continue;
      const who = whoOf(it);
      if (!st.to) {
        st.look -= dt;
        if (st.look <= 0) {
          // rested enough: up from the bench first
          if (st.sit) { st.x = st.sit.stand.x; st.y = st.sit.stand.y; st.sit = null; st.seen = 0; placeStroller(id, st); dirty = true; host.dataset.sitting = String([...strollers.values()].filter((x) => x.sit).length); }
          nextSpot(id, st);
        }
        continue;
      }
      const dx = st.to.x - st.x; const dy = st.to.y - st.y; const d = Math.hypot(dx, dy);
      const want = d > 0.05 ? faceAngle(st, st.to) : faceAngle(st, st.to.face);
      let turn = Math.atan2(Math.sin(want - st.a), Math.cos(want - st.a));
      turn = Math.max(-3 * dt, Math.min(3 * dt, turn)); st.a += turn;
      if (d > 0.05) {
        const step = Math.min(d, SPEED[who] * dt * (Math.abs(turn) > 2.5 * dt ? 0.4 : 1));
        st.x += (dx / d) * step; st.y += (dy / d) * step;
      } else if (st.to.seat) {
        // at the bench: sit down and stay a good while longer than in front of a work
        const sv = st.to.seat;
        st.sit = { h: sv.h, stand: { x: st.x, y: st.y } }; st.x = sv.x; st.y = sv.y; st.a = sv.a;
        st.key = st.to.key; st.to = null; st.look = 15 + Math.random() * 20;
        host.dataset.sitting = String([...strollers.values()].filter((x) => x.sit).length);   // for the tests
      } else {
        // arrived: turn to the work and look at it a while (children for a shorter time)
        const off = Math.atan2(Math.sin(faceAngle(st, st.to.face) - st.a), Math.cos(faceAngle(st, st.to.face) - st.a));
        if (Math.abs(off) < 0.05) { st.key = st.to.key; st.to = null; st.seen = (st.seen ?? 0) + 1; st.look = who === 'child' ? 2 + Math.random() * 4 : 4 + Math.random() * 8; }
      }
      placeStroller(id, st); dirty = true;
    }
  }
  /** the cutaway (owner 2026-12-12: the orbit view opened on a wall): in the orbit view, a wall whose line runs between
   *  the camera and the point looked at comes down to 30 cm — what hangs on it hidden meanwhile; walking, all stand */
  function cutStep(dt: number): boolean {
    let moved = false; let cut = 0;
    const cam = camera.position; const tg = controls.target;
    for (const [id, x] of wallGroups) {
      const w = x.w; const ux = w.b.x - w.a.x; const uy = w.b.y - w.a.y;
      const s1 = ux * (cam.z - w.a.y) - uy * (cam.x - w.a.x); const s2 = ux * (tg.z - w.a.y) - uy * (tg.x - w.a.x);
      const down = cutOn && mode === 'orbit' && !touring && s1 * s2 < 0 && x.lv === activeLevel();   // only the floor looked at
      const goal = down ? Math.min(1, 0.3 / x.h) : 1;
      const now = cutScale.get(id) ?? 1;
      const next = Math.abs(goal - now) < 0.004 ? goal : now + (goal - now) * Math.min(1, dt * 8);
      if (next !== now) { cutScale.set(id, next); x.g.scale.y = next; moved = true; }
      if (next < 0.98) cut++;
    }
    if (moved) {
      for (const it of P().items) if (isWallItem(it)) { const ob = objects.get(it.id); if (ob) ob.visible = (cutScale.get(it.wall) ?? 1) > 0.97; }
    }
    host.dataset.cut = String(cut);
    if (applyLevels()) { moved = true; assignLamps(); }
    return moved;
  }
  // ---- touch (owner 2026-12-12: phones and tablets): a stick to walk with, a jump button; a tap on the floor walks
  // there (a double click with a mouse), dragging looks around
  // (owner 2026-12-12: not on a PC) — shown when the main pointer is a finger, else from the first touch on; a mouse
  // hides it again (touch laptops: maxTouchPoints > 0 even while the mouse is used)
  let touchy = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
  const joy = { on: false, x: 0, y: 0, id: -1 };
  const pad = document.createElement('div'); pad.className = 'xp-touchpad'; pad.hidden = true;
  pad.innerHTML = '<div class="xp-joy" aria-label="Walk: drag the stick" role="application"><div class="xp-joy-knob"></div></div><button type="button" class="xp-jump">Jump</button>';
  host.appendChild(pad);
  host.addEventListener('pointerdown', (e) => {
    const t = e.pointerType === 'touch' || e.pointerType === 'pen' ? true : e.pointerType === 'mouse' ? false : touchy;
    if (t !== touchy) { touchy = t; showPad(); }
  }, true);
  const stick = pad.querySelector<HTMLElement>('.xp-joy')!; const knob = pad.querySelector<HTMLElement>('.xp-joy-knob')!;
  const showPad = () => { host.dataset.touch = touchy ? '1' : ''; pad.hidden = !touchy || mode !== 'walk' || !!touring; };
  const joyMove = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect(); const R = r.width / 2;
    let dx = e.clientX - (r.left + R); let dy = e.clientY - (r.top + R); const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    joy.x = dx / R; joy.y = dy / R; knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  stick.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); capture(stick, e.pointerId); joy.on = true; joy.id = e.pointerId; autoWalk = null; if (seat) standUp(); joyMove(e); });
  stick.addEventListener('pointermove', (e) => { if (joy.on && e.pointerId === joy.id) joyMove(e); });
  const joyEnd = (e: PointerEvent) => { if (e.pointerId !== joy.id) return; joy.on = false; joy.x = 0; joy.y = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerup', joyEnd); stick.addEventListener('pointercancel', joyEnd);
  pad.querySelector('.xp-jump')!.addEventListener('click', () => {
    if (seat) { standUp(); return; }
    if (walker !== 'wheelchair' && !onStair && camera.position.y <= groundZ() + eye + 1e-3) rise = JUMP;
  });
  /** walking by itself to a point (a tap on the floor): turning toward it, round nothing — a wall stops it */
  let autoWalk: Pt | null = null;
  function autoStep(dt: number) {
    const q = autoWalk!; const from = { x: camera.position.x, y: camera.position.z };
    const dx = q.x - from.x; const dz = q.y - from.y; const d = Math.hypot(dx, dz);
    if (d < 0.08) { autoWalk = null; return; }
    const want = Math.atan2(-dx, -dz); let dy = want - yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    yaw += dy * Math.min(1, dt * 4);
    const step = Math.min(d, 1.6 * dt);
    const to = walkTo(from, { x: from.x + (dx / d) * step, y: from.y + (dz / d) * step });
    if (Math.hypot(to.x - from.x, to.y - from.y) < step * 0.25) { autoWalk = null; return; }   // held up by a wall (sliding along it barely gets on): stop
    camera.position.x = to.x; camera.position.z = to.y; look(); dirty = true;
    host.dataset.at = `${to.x.toFixed(2)},${to.y.toFixed(2)}`;
  }
  // ---- measuring (owner 2026-12-12): two clicks, a line and its length ----------------------------------------------
  let measuring = false; let mFrom: THREE.Vector3 | null = null;
  const mGroup = new THREE.Group(); scene.add(mGroup);
  const mMat = new THREE.LineBasicMaterial({ color: '#d0402a', depthTest: false });
  const dotMat = new THREE.MeshBasicMaterial({ color: '#d0402a', depthTest: false });
  function clearMeasure() {
    mGroup.traverse((x) => { if (x instanceof THREE.Mesh || x instanceof THREE.Line || x instanceof THREE.Sprite) { x.geometry.dispose(); if (x instanceof THREE.Sprite) { x.material.map?.dispose(); x.material.dispose(); } } });
    mGroup.clear(); dirty = true;
  }
  const dot = (v: THREE.Vector3) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), dotMat); m.position.copy(v); m.renderOrder = 10; m.raycast = () => {}; mGroup.add(m); };
  function measureAt(v: THREE.Vector3) {
    if (!mFrom) { clearMeasure(); mFrom = v.clone(); dot(v); o.onMeasure?.(null); dirty = true; return; }
    const a = mFrom; mFrom = null; dot(v);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, v]), mMat); line.renderOrder = 10; line.raycast = () => {}; mGroup.add(line);
    const d = a.distanceTo(v);
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    if (g) { g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#b0301e'; g.font = 'bold 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(`${d.toFixed(2)} m`, 128, 33); }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    sp.position.copy(a).lerp(v, 0.5).add(new THREE.Vector3(0, 0.12, 0)); sp.scale.set(0.5, 0.125, 1); sp.renderOrder = 11; sp.raycast = () => {}; mGroup.add(sp);
    o.onMeasure?.(d); dirty = true;
  }
  // ---- a small floor plan in a corner (2026-12-13): the walls, what stands on the floor, where one is and which way
  // one looks — drawn only with a frame that was drawn anyway, and only when something on it changed
  const mini = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); mini.classList.add('xp-mini');
  mini.setAttribute('viewBox', '0 0 160 120'); mini.setAttribute('aria-hidden', 'true'); host.appendChild(mini);
  let miniKey = ''; let miniPlan = -1;
  function drawMini() {
    if (!(mini as unknown as HTMLElement).getBoundingClientRect().width) return;
    const p = lv(mode === 'walk' ? walkLevel : activeLevel()); const dir = camera.getWorldDirection(new THREE.Vector3());
    const key = `${camera.position.x.toFixed(2)},${camera.position.z.toFixed(2)}|${Math.atan2(dir.x, dir.z).toFixed(2)}|${mode === 'walk' ? walkLevel : activeLevel()}`;
    if (key === miniKey && miniPlan === planVer * 64 + levels(P()).findIndex((l) => l.id === (mode === 'walk' ? walkLevel : activeLevel()))) return;
    const W = 160; const H = 120; const pad = 8;
    // the walls and anything standing outside them (a statue in the garden)
    const b = { ...bounds(p) };
    for (const it of p.items) if (!isWallItem(it) && it.kind !== 'visitor' && !onCeiling(it)) { const r = Math.max(it.w, it.d) / 2; b.x0 = Math.min(b.x0, it.x - r); b.x1 = Math.max(b.x1, it.x + r); b.y0 = Math.min(b.y0, it.y - r); b.y1 = Math.max(b.y1, it.y + r); }
    const s = Math.min((W - 2 * pad) / Math.max(1, b.x1 - b.x0), (H - 2 * pad) / Math.max(1, b.y1 - b.y0));
    const ox = (W - (b.x1 - b.x0) * s) / 2 - b.x0 * s; const oy = (H - (b.y1 - b.y0) * s) / 2 - b.y0 * s;
    const X = (x: number) => (ox + x * s).toFixed(1); const Y = (y: number) => (oy + y * s).toFixed(1);
    const lk = planVer * 64 + levels(P()).findIndex((l) => l.id === (mode === 'walk' ? walkLevel : activeLevel()));
    if (miniPlan !== lk) {
      // the plan: what stands on the floor, the walls, the works on them
      miniPlan = lk; const out: string[] = [];
      for (const st of arrivalsOf(p)) for (const v of stairOf(st).voids) out.push(`<path class="mini-obj" d="M${v.map((q) => { const w = toPlan(st, q); return `${X(w.x)} ${Y(w.y)}`; }).join('L')}Z"/>`);
      for (const it of p.items) if (!isWallItem(it) && it.kind !== 'visitor' && !onCeiling(it)) out.push(`<rect class="mini-obj" x="${X(it.x - it.w / 2)}" y="${Y(it.y - it.d / 2)}" width="${(it.w * s).toFixed(1)}" height="${(it.d * s).toFixed(1)}"/>`);
      for (const w of p.walls) out.push(`<line class="mini-wall" x1="${X(w.a.x)}" y1="${Y(w.a.y)}" x2="${X(w.b.x)}" y2="${Y(w.b.y)}" stroke-width="${Math.max(1, w.t * s).toFixed(1)}"/>`);
      for (const it of p.items) if (it.kind === 'work') { const w = p.walls.find((x) => x.id === it.wall); if (w) { const q = along(w, it.at, it.side, w.t / 2 + 0.15); out.push(`<circle class="mini-work" cx="${X(q.x)}" cy="${Y(q.y)}" r="1.8"/>`); } }
      out.push('<g class="mini-me"><path/><circle r="3.5"/></g>');
      mini.innerHTML = out.join('');
    }
    // where one is (kept on the edge when the camera is outside, looking in) and a wedge for the view
    miniKey = key;
    const cx = Math.min(W - 4, Math.max(4, ox + camera.position.x * s)); const cy = Math.min(H - 4, Math.max(4, oy + camera.position.z * s));
    const a = Math.atan2(dir.z, dir.x); const r = 24;
    const pt = (t: number) => `${(cx + r * Math.cos(t)).toFixed(1)} ${(cy + r * Math.sin(t)).toFixed(1)}`;
    const me = mini.querySelector('.mini-me');
    me?.querySelector('path')?.setAttribute('d', `M${cx.toFixed(1)} ${cy.toFixed(1)}L${pt(a - 0.5)}A${r} ${r} 0 0 1 ${pt(a + 0.5)}Z`);
    const dot = me?.querySelector('circle'); dot?.setAttribute('cx', cx.toFixed(1)); dot?.setAttribute('cy', cy.toFixed(1));
    host.dataset.mini = `${cx.toFixed(0)},${cy.toFixed(0)}`;
  }
  let catSeen = 0;
  function tick() {
    raf = requestAnimationFrame(tick);
    const now = performance.now(); const raw = (now - last) / 1000; const dt = Math.min(0.05, raw); last = now;
    // a frame slower than 1/25 s while something moves, for a second or so: no more supersampling
    if (ssaa > 1 && raw < 0.5) {
      slow = raw > 0.04 && (keys.size || joy.on || touring || autoWalk || controls.enabled) ? slow + raw : Math.max(0, slow - raw * 0.25);
      if (slow > 1.2) {
        ssaa = 1; renderer.setPixelRatio(dpr); resize(); host.dataset.ssaa = '1';
        if (sunRef && sunRef.shadow.mapSize.x > shadowPx()) { sunRef.shadow.mapSize.set(shadowPx(), shadowPx()); sunRef.shadow.map?.dispose(); sunRef.shadow.map = null; }
      }
    }
    if (touring) tourStep(dt);
    if (strolling && strollers.size) strollStep(dt);
    if (cutStep(dt)) dirty = true;
    if (autoWalk && mode === 'walk' && !touring && !seat) autoStep(dt);
    if (cat && cat.step(dt, camera.position)) {
      dirty = true;
      // where the cat is on the screen, now and then (for the tests: they click it to pet it)
      if ((catSeen += dt) > 0.2) {
        catSeen = 0; const v = new THREE.Vector3(0, 0.25, 0).applyMatrix4(cat.group.matrixWorld).project(camera);
        host.dataset.cat = `${Math.round((v.x + 1) / 2 * host.clientWidth)},${Math.round((1 - v.y) / 2 * host.clientHeight)},${v.z < 1 ? 1 : 0}`;
      }
    }
    if (mode === 'walk' && (keys.size || joy.on) && !seat) {
      if (keys.size) autoWalk = null;
      const v = 2.2 * dt * (keys.has('shift') ? 2 : 1);
      let fx = joy.on ? joy.x : 0; let fz = joy.on ? joy.y : 0;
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
      host.dataset.at = `${to.x.toFixed(2)},${to.y.toFixed(2)}`;   // where one stands (for the tests)
    }
    if (mode === 'walk' && !seat) {
      // the height one stands at: up and down the steps smoothly, falling when above it (a jump)
      const g = groundZ() + eye; const y = camera.position.y;
      if (rise !== 0 || y > g + 0.3) {
        camera.position.y += rise * dt; rise -= GRAVITY * dt;
        if (camera.position.y <= g) { camera.position.y = g; rise = 0; }
        dirty = true;
      } else if (Math.abs(y - g) > 1e-3) { camera.position.y = y + (g - y) * Math.min(1, dt * 12); dirty = true; }
      host.dataset.level = walkLevel; host.dataset.z = (camera.position.y - eye).toFixed(2);
    }
    if (mode === 'orbit' && controls.update()) dirty = true;
    if (dirty) { sky.position.copy(camera.position); renderer.render(scene, camera); drawMini(); dirty = false; }
  }
  const resize = () => {
    const w = host.clientWidth || 800; const h = host.clientHeight || 500;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true;
  };
  const ro = new ResizeObserver(resize); ro.observe(host);
  controls.addEventListener('change', () => { dirty = true; });

  // ---- picking, placing, dragging -----------------------------------------------------------------------------
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  function pick(e: { clientX: number; clientY: number }): { obj: THREE.Intersection | null } {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    // a rebuild (a click selecting something) may come before the next frame: positions as they are now
    scene.updateMatrixWorld();
    ray.setFromCamera(ndc, camera);
    // the ground outside counts as floor too (owner 2026-12-13: a statue in the garden) — also under "only the sky"
    const hits = ray.intersectObjects([...world.children, ...(cat ? [cat.group] : []), ...(groundMesh ? [groundMesh] : [])], true)
      .filter((h) => h.object.userData?.kind && (shown(h.object) || h.object === groundMesh));
    return { obj: hits[0] ?? null };
  }
  /** seen: itself and everything it hangs in visible (a lowered wall's works are hidden) */
  function shown(x: THREE.Object3D | null): boolean { for (; x; x = x.parent) if (!x.visible) return false; return true; }
  function hitOf(h: THREE.Intersection): Hit | null {
    const d = h.object.userData as { kind: string; wall?: string; side?: 1 | -1; level?: string };
    if (d.kind === 'floor') return { kind: 'floor', x: snap(h.point.x, 0.05), y: snap(h.point.z, 0.05), level: d.level ?? GROUND };
    if (d.kind === 'wall') {
      const w = P().walls.find((x) => x.id === d.wall)!; const f = frame(w); const level = floorOfWall(w);
      const at = (h.point.x - w.a.x) * f.ux + (h.point.z - w.a.y) * f.uy;
      const side = d.side ?? ((h.point.x - camera.position.x) * f.nx + (h.point.z - camera.position.z) * f.ny > 0 ? -1 : 1);
      return { kind: 'wall', wall: w.id, side, at: snap(at, 0.05), y: snap(h.point.y - zOf(level), 0.05), level };
    }
    return null;
  }
  let down: { x: number; y: number; id: string | null; plane?: THREE.Plane; moved: boolean; lx: number; ly: number; touch: boolean; z?: number } | null = null;
  const onDown = (e: PointerEvent) => {
    renderer.domElement.focus();
    if (touring) { stopTour(); return; }
    const touch = e.pointerType === 'touch';
    if (e.button !== 0) { down = { x: e.clientX, y: e.clientY, id: null, moved: true, lx: e.clientX, ly: e.clientY, touch }; capture(renderer.domElement, e.pointerId); return; }   // other buttons only look
    const { obj } = pick(e);
    const id = obj && obj.object.userData.kind === 'item' ? (obj.object.userData.id as string) : null;
    down = { x: e.clientX, y: e.clientY, id, moved: false, lx: e.clientX, ly: e.clientY, touch };
    if (mode === 'walk') capture(renderer.domElement, e.pointerId);
    if (id && id === selected && !o.readOnly && !armed && !measuring) {
      const it = P().items.find((x) => x.id === id)!;
      // drag on its wall's face, or across the floor
      if (isWallItem(it)) {
        const w = P().walls.find((x) => x.id === it.wall)!; const f = frame(w);
        const face = along(w, 0, it.side, w.t / 2); down.z = zOf(floorOfWall(w));
        down.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(f.nx * it.side, 0, f.ny * it.side), new THREE.Vector3(face.x, 0, face.y));
      } else down.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -worldY(it as FloorItem));   // lights and skylights: along the ceiling
      controls.enabled = false;
      capture(renderer.domElement, e.pointerId);
    }
  };
  // snap guides while a work is dragged on its wall: a line across the wall at the height it snapped to, one up the
  // wall where it snapped along — in front of everything
  const guides = new THREE.Group(); guides.renderOrder = 12; scene.add(guides);
  const guideMat = new THREE.LineDashedMaterial({ color: '#e0457b', dashSize: 0.12, gapSize: 0.06, depthTest: false, transparent: true });
  function showGuides(w: Wall | null, side: 1 | -1, z0: number, at: number | null, y: number | null) {
    for (const c of [...guides.children]) { guides.remove(c); (c as THREE.Line).geometry.dispose(); }
    if (w) {
      const off = w.t / 2 + 0.02; const H = wallHeight(lv(floorOfWall(w)), w);
      const seg = (a: THREE.Vector3, b: THREE.Vector3) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), guideMat); l.computeLineDistances(); l.renderOrder = 12; l.raycast = () => {}; guides.add(l); };
      if (y !== null) { const a = along(w, 0, side, off); const b = along(w, len(w), side, off); seg(new THREE.Vector3(a.x, z0 + y, a.y), new THREE.Vector3(b.x, z0 + y, b.y)); }
      if (at !== null) { const a = along(w, at, side, off); seg(new THREE.Vector3(a.x, z0, a.y), new THREE.Vector3(a.x, z0 + H, a.y)); }
    }
    host.dataset.guides = `${at !== null ? 'at' : ''}${y !== null ? 'y' : ''}`;
    dirty = true;
  }
  let moved = false;   // a dragged work went onto another wall: rebuilt once there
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
        // onto another wall (or the other side of this one) when the pointer is over it (owner 2026-12-13: "only on the
        // same wall") — the first wall face under the pointer, the work itself and the others left out
        const over = ray.intersectObjects(world.children, true).find((h) => h.object.userData?.kind === 'wall' && shown(h.object));
        const to = over ? hitOf(over) : null;
        const was = P().walls.find((x) => x.id === it.wall);
        if (to?.kind === 'wall' && (to.wall !== it.wall || to.side !== it.side) && was && to.level === floorOfWall(was)) {   // on the same floor
          const nw = P().walls.find((x) => x.id === to.wall)!;
          if (len(nw) >= outerOf(it).w + 0.1) {
            it.wall = nw.id; it.side = to.side; pt.copy(over!.point);
            const f2 = frame(nw); const face = along(nw, 0, it.side, nw.t / 2);
            down.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(f2.nx * it.side, 0, f2.ny * it.side), new THREE.Vector3(face.x, 0, face.y));
            moved = true;
          }
        }
        const w = P().walls.find((x) => x.id === it.wall)!; const f = frame(w);
        // snapped to the neighbours' height, 1.55 m, the wall's middle, equal gaps (plan.ts wallSnap) — with guides
        const z0 = zOf(floorOfWall(w));
        const sn = wallSnap(lv(floorOfWall(w)), it, (pt.x - w.a.x) * f.ux + (pt.z - w.a.y) * f.uy, pt.y - z0);
        it.at = Math.min(Math.max(sn.guideAt ?? snap(sn.at, 0.01), it.w / 2), len(w) - it.w / 2);
        it.y = Math.min(Math.max(sn.guideY ?? snap(sn.y, 0.01), it.h / 2), wallHeight(lv(floorOfWall(w)), w) - it.h / 2);
        if (moved) { moved = false; rebuild(); } else placeOnWall(objects.get(it.id)!, w, it);
        showGuides(w, it.side, z0, sn.guideAt !== null && it.at === sn.guideAt ? it.at : null, sn.guideY !== null && it.y === sn.guideY ? it.y : null);
      } else { it.x = snap(pt.x, 0.02); it.y = snap(pt.z, 0.02); const o3 = objects.get(it.id)!; o3.position.x = it.x; o3.position.z = it.y; }
      o.onChange(false); dirty = true;
      return;
    }
    // looking around: by how far the pointer went since the last move (touch pointers carry no movementX everywhere)
    const mx = e.clientX - down.lx; const my = e.clientY - down.ly; down.lx = e.clientX; down.ly = e.clientY;
    if (mode === 'walk' && e.buttons) { const k = down.touch ? 0.006 : 0.004; yaw -= mx * k; pitch = Math.max(-1.2, Math.min(1.2, pitch - my * k)); look(); dirty = true; }
  };
  const onUp = (e: PointerEvent) => {
    const d = down; down = null; controls.enabled = mode === 'orbit' && !touring;
    if (!d) return;
    if (d.moved) { if (d.plane) { showGuides(null, 1, 0, null, null); o.onChange(true); rebuild(); } return; }
    const { obj } = pick(e);
    if (armed === 'erase') {
      const d = obj?.object.userData as { kind?: string; id?: string; wall?: string; opening?: string } | undefined;
      if (d?.kind === 'item' && d.id) o.onErase?.({ kind: 'item', id: d.id });
      else if (d?.kind === 'wall' && d.opening) o.onErase?.({ kind: 'opening', id: d.opening });
      else if (d?.kind === 'wall' && d.wall) o.onErase?.({ kind: 'wall', id: d.wall });
      return;
    }
    if (armed && obj) {
      const hit = hitOf(obj);
      if (hit && (armed === 'wall' ? hit.kind === 'wall' : true)) { o.onPlace(hit); return; }
      return;
    }
    if (measuring) { if (obj) measureAt(obj.point); return; }
    if (obj?.object.userData.kind === 'cat' && cat) { o.onCat?.(cat.pet(mode !== 'walk')); return; }
    // a tap on the floor while walking on a touch screen: walk there
    if (d.touch && mode === 'walk' && obj?.object.userData.kind === 'floor' && (obj.object.userData.level ?? GROUND) === walkLevel) { autoWalk = { x: obj.point.x, y: obj.point.z }; if (seat) standUp(); return; }
    const id = obj && obj.object.userData.kind === 'item' ? (obj.object.userData.id as string) : null;
    o.onSelect(id);
  };
  // walking keys belong to the view: the browser doesn't get them (find-as-you-type, scrolling, a focused button)
  const WALK_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' ']);
  const onKeyDown = (e: KeyboardEvent) => {
    if (touring) { stopTour(); if (e.key === ' ') { e.preventDefault(); return; } }   // Space ends a tour without a jump
    if (mode !== 'walk' || e.ctrlKey || e.metaKey || e.altKey) { keys.clear(); return; }
    const k = e.key.toLowerCase();
    if (WALK_KEYS.has(k)) { keys.add(k); e.preventDefault(); e.stopPropagation(); }
    if (seat && WALK_KEYS.has(k) && k !== 'shift') { standUp(); if (k === ' ') keys.delete(' '); return; }   // a step or Space: up again
    if (k === ' ' && !e.repeat && !seat && !onStair && walker !== 'wheelchair' && camera.position.y <= groundZ() + eye + 1e-3) rise = JUMP;   // only from the floor (seated: Space stands up)
  };
  const onKeyUp = (e: KeyboardEvent) => { const k = e.key.toLowerCase(); keys.delete(k); if (k === 'shift') keys.delete('shift'); if (WALK_KEYS.has(k)) e.preventDefault(); };
  // a double click on a bench while walking: sit down on it
  const onDbl = (e: MouseEvent) => {
    if (mode !== 'walk' || armed || touring) return;
    const { obj } = pick(e as PointerEvent);
    const id = obj && obj.object.userData.kind === 'item' ? (obj.object.userData.id as string) : null;
    if (id) sit(id);
    else if (obj?.object.userData.kind === 'floor' && !seat && !measuring) autoWalk = { x: obj.point.x, y: obj.point.z };   // a double click on the floor: walk there
  };
  const el = renderer.domElement;
  el.addEventListener('dblclick', onDbl);
  el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp);
  el.addEventListener('keydown', onKeyDown); el.addEventListener('keyup', onKeyUp); el.addEventListener('blur', () => keys.clear());
  // the right button looks around too: no context menu; the middle button doesn't start the browser's autoscroll
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  el.addEventListener('auxclick', (e) => e.preventDefault());
  const onWinBlur = () => keys.clear();
  window.addEventListener('blur', onWinBlur);

  rebuild(); resize(); home();
  // the museum cat (cat.ts) — an easter egg, in the scene itself so that rebuilding the rooms leaves it where it is
  const cat: MuseumCat | null = museumCat(() => lv(GROUND), o.seed ?? 'cat');
  scene.add(cat.group);
  tick();
  return {
    rebuild, mode: () => mode, levelChanged,
    setMode(m) { mode = m; rise = 0; autoWalk = null; if (seat) { seat = null; o.onSeat?.(null); } controls.enabled = m === 'orbit'; host.dataset.mode = m; keys.clear(); home(); levelChanged(); showPad(); dirty = true; if (m === 'walk') renderer.domElement.focus(); },
    cutaway(on) { cutOn = on; dirty = true; },
    measure(on) { measuring = on; mFrom = null; if (!on) clearMeasure(); host.dataset.measuring = on ? '1' : ''; },
    view() {
      const r = (n: number) => String(Math.round(n * 100) / 100);
      // walking on an upper floor: its id last
      return mode === 'walk' ? ['w', camera.position.x, camera.position.z, yaw, pitch, ...(walkLevel ? [walkLevel] : [])].map((x) => (typeof x === 'number' ? r(x) : x)).join(',')
        : ['o', camera.position.x, camera.position.y, camera.position.z, controls.target.x, controls.target.y, controls.target.z].map((x) => (typeof x === 'number' ? r(x) : x)).join(',');
    },
    setView(v) {
      const [k, ...rest] = v.split(',');
      const lvl = k === 'w' && rest.length === 5 ? rest.pop()! : GROUND;
      const n = rest.map(Number);
      if (n.some((x) => !Number.isFinite(x))) return false;
      if (k === 'w' && n.length === 4) {
        touring = null; mode = 'walk'; controls.enabled = false; host.dataset.mode = 'walk';
        onStair = null; walkLevel = levels(P()).some((l) => l.id === lvl) ? lvl : GROUND; o.onLevel?.(walkLevel);
        camera.position.set(n[0], groundZ() + eye, n[1]); yaw = n[2]; pitch = Math.max(-1.2, Math.min(1.2, n[3])); look();
        host.dataset.at = `${n[0].toFixed(2)},${n[1].toFixed(2)}`;
      } else if (k === 'o' && n.length === 6) {
        mode = 'orbit'; controls.enabled = true; host.dataset.mode = 'orbit';
        camera.position.set(n[0], n[1], n[2]); controls.target.set(n[3], n[4], n[5]); controls.update();
      } else return false;
      levelChanged(); showPad(); dirty = true; return true;
    },
    stream(fps = 30) { const c = renderer.domElement as HTMLCanvasElement & { captureStream?: (f?: number) => MediaStream }; return c.captureStream ? c.captureStream(fps) : null; },
    hitAt(x, y) { const { obj } = pick({ clientX: x, clientY: y }); return obj ? hitOf(obj) : null; },
    select(id) { const was = selected; selected = id; if (was !== id) reOutline([was, id]); },
    warn(ids) { const was = warned; warned = ids; reOutline([...was, ...ids].filter((x) => was.has(x) !== ids.has(x))); },
    stroll(on) { strolling = on; if (!on) { strollers.clear(); rebuild(true); } },
    walkAs(w) {
      walker = w; eye = w === 'adult' ? EYE : WHO[w].eye;
      if (seat && w === 'wheelchair') standUp();
      if (!seat && mode === 'walk') {   // the orbit view stays where it is (it used to drop to eye height on opening)
        camera.position.y = groundZ() + eye; rise = 0; look(); dirty = true; }
    },
    tour(pts, stops = [], onEnd) {
      if (!pts || pts.length < 1) { stopTour(); return; }
      mode = 'walk'; controls.enabled = false; host.dataset.mode = 'walk';
      if (seat) { seat = null; o.onSeat?.(null); }
      onStair = null; walkLevel = activeLevel(); levelChanged();   // the route of the floor looked at
      camera.position.set(pts[0].x, groundZ() + eye, pts[0].y); yaw = 0; pitch = 0; look();
      touring = { pts, stops: new Set(stops), i: 1, look: stops.includes(0) ? Math.PI * 2 : 0, onEnd: () => { showPad(); onEnd?.(); } }; showPad(); dirty = true;
    },
    arm(what) { armed = what; host.dataset.armed = what ?? ''; },
    destroy() {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); window.removeEventListener('blur', onWinBlur);
      world.traverse((x) => { if (x instanceof THREE.Mesh) x.geometry.dispose(); });
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
