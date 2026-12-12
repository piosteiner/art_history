// The museum cat (owner 2026-12-12: "a museum cat as an easter egg … walk around the exhibition and outside … sit down,
// lay down and do other actions periodically"). Not announced anywhere: in the 3D view a cat goes its own ways — through
// doors and openings, leaping through low windows, under benches and onto them — and between walks sits, lies down as
// a loaf, grooms, stretches, looks around or sleeps. It never changes the plan.
// Petting (owner 2026-12-12: "you should be able to pet the cat"): a click on it from close by (or from above in the
// orbit view) strokes it — it sits up into the hand with its eyes shut, purrs, kneads, tail high, a heart rising; from
// farther away while walking it comes over. Too much at once and it has had enough and walks off.
import * as THREE from 'three';
import { bounds, catCanGo, catDoors, corners, isWallItem, roomAt, type FloorItem, type Plan, type Pt } from './plan';

type Act = 'walk' | 'sit' | 'loaf' | 'sleep' | 'groom' | 'stretch' | 'look' | 'pet';
export type PetResult = 'pet' | 'come' | 'look' | 'enough';
interface Pose { y: number; pitch: number; front: number; hind: number; fold: number; head: number; headYaw: number; tail: number; curl: number }
const POSES: Record<Exclude<Act, 'walk'> | 'stand', Pose> = {
  stand: { y: 0, pitch: 0, front: 0, hind: 0, fold: 0, head: 0, headYaw: 0, tail: 0.6, curl: 0 },
  sit: { y: -0.05, pitch: -0.55, front: -0.55, hind: 1.5, fold: 0, head: -0.45, headYaw: 0, tail: 0.1, curl: 1 },
  loaf: { y: -0.1, pitch: 0, front: 0, hind: 0, fold: 1, head: -0.1, headYaw: 0, tail: 0, curl: 1 },
  sleep: { y: -0.12, pitch: 0, front: 0, hind: 0, fold: 1, head: 0.55, headYaw: 0.9, tail: 0, curl: 1.4 },
  groom: { y: -0.05, pitch: -0.55, front: -0.55, hind: 1.5, fold: 0, head: 0.35, headYaw: 0.5, tail: 0.1, curl: 1 },
  stretch: { y: -0.03, pitch: 0.28, front: 1.0, hind: 0, fold: 0, head: -0.25, headYaw: 0, tail: 1.0, curl: 0 },
  look: { y: 0, pitch: -0.1, front: 0, hind: 0, fold: 0, head: -0.3, headYaw: 0, tail: 0.7, curl: 0 },
  pet: { y: -0.04, pitch: -0.5, front: -0.5, hind: 1.5, fold: 0, head: -0.75, headYaw: 0, tail: 1.1, curl: 0 },
};
const FUR = [['#c8813f', '#e6b27a'], ['#6f6a64', '#a9a39b'], ['#222222', '#3a3a3a'], ['#d9cbb7', '#f2ebe0']];

export interface MuseumCat {
  group: THREE.Group; step(dt: number, viewer: THREE.Vector3): boolean; reset(): void;
  /** a click on the cat; reach = the hand can get to it wherever it is (the orbit view) */
  pet(reach: boolean): PetResult;
}
const REACH = 1.7;   // m from the eye to the cat, on the floor plan: close enough to stroke it

export function museumCat(P: () => Plan, seed: string): MuseumCat {
  let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [furC, lightC] = FUR[h % FUR.length];
  const fur = new THREE.MeshStandardMaterial({ color: furC, roughness: 0.9 });
  const light = new THREE.MeshStandardMaterial({ color: lightC, roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.5 });
  const pink = new THREE.MeshStandardMaterial({ color: '#d98c8c', roughness: 0.7 });
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; o.userData = { kind: 'cat' }; return o; };

  // the cat faces +z; the body pivots round its hips so that sitting tilts the front up
  const group = new THREE.Group(); group.userData = { kind: 'cat' };
  const hips = new THREE.Group(); hips.position.set(0, 0.2, -0.13); group.add(hips);
  const body = mesh(new THREE.SphereGeometry(1, 18, 12), fur); body.scale.set(0.11, 0.1, 0.23); body.position.set(0, 0, 0.13); hips.add(body);
  const belly = mesh(new THREE.SphereGeometry(1, 14, 10), light); belly.scale.set(0.085, 0.07, 0.17); belly.position.set(0, -0.035, 0.15); hips.add(belly);
  const neck = new THREE.Group(); neck.position.set(0, 0.06, 0.32); hips.add(neck);
  const head = mesh(new THREE.SphereGeometry(0.072, 16, 12), fur); head.scale.set(1, 0.9, 0.95); head.position.set(0, 0.04, 0.03); neck.add(head);
  const muzzle = mesh(new THREE.SphereGeometry(0.035, 10, 8), light); muzzle.position.set(0, 0.015, 0.085); muzzle.scale.set(1.2, 0.8, 0.8); neck.add(muzzle);
  const nose = mesh(new THREE.SphereGeometry(0.009, 8, 6), pink); nose.position.set(0, 0.03, 0.108); neck.add(nose);
  const eyes: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.ConeGeometry(0.03, 0.06, 4), fur); ear.position.set(s * 0.04, 0.11, 0.01); ear.rotation.z = -s * 0.25; neck.add(ear);
    const eye = mesh(new THREE.SphereGeometry(0.011, 8, 6), dark); eye.position.set(s * 0.028, 0.055, 0.085); neck.add(eye); eyes.push(eye);
  }
  // legs: a pivot at the top of each, the leg hanging from it
  const legs: { pivot: THREE.Group; front: boolean; side: number }[] = [];
  for (const front of [true, false]) for (const side of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(side * 0.055, -0.03, front ? 0.27 : 0.02); hips.add(pivot);
    const leg = mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.17, 8), front ? light : fur); leg.position.y = -0.085; pivot.add(leg);
    const paw = mesh(new THREE.SphereGeometry(0.022, 8, 6), light); paw.position.set(0, -0.17, 0.01); paw.scale.set(1, 0.6, 1.3); pivot.add(paw);
    legs.push({ pivot, front, side });
  }
  // the tail: a chain of segments, each turned a little more
  const tailSegs: THREE.Group[] = [];
  let parent: THREE.Object3D = hips; const SEG = 0.055;
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Group(); seg.position.set(0, i ? SEG : 0.02, i ? 0 : -0.08); parent.add(seg);
    const m = mesh(new THREE.CylinderGeometry(0.016 - i * 0.0012, 0.018 - i * 0.0012, SEG + 0.01, 8), i === 5 ? light : fur); m.position.y = SEG / 2; seg.add(m);
    tailSegs.push(seg); parent = seg;
  }

  // ---- what it does ----------------------------------------------------------------------------------------------
  const pose: Pose = { ...POSES.stand };
  let x = 0; let z = 0; let a = 0; let lift = 0;   // position (plan x, y), heading (radians, 0 = +z), height above the floor
  let act: Act = 'look'; let left = 2; let t = 0;
  let to: { x: number; y: number; up: number } | null = null; let then: Act = 'sit';
  let viewer = new THREE.Vector3();
  let pets: number[] = [];   // when it was stroked lately (t)
  let sulk = 0;              // seconds it won't be petted again after having had enough

  // hearts rising from it while it is stroked: billboards, never hit by clicks
  const heartTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    if (g) {
      g.fillStyle = '#e0607e'; g.beginPath(); g.moveTo(32, 56);
      g.bezierCurveTo(4, 36, 6, 10, 22, 10); g.bezierCurveTo(28, 10, 32, 15, 32, 20);
      g.bezierCurveTo(32, 15, 36, 10, 42, 10); g.bezierCurveTo(58, 10, 60, 36, 32, 56); g.fill();
    }
    return new THREE.CanvasTexture(c);
  })();
  const hearts: { s: THREE.Sprite; age: number }[] = [];
  function heart() {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTex, transparent: true, depthWrite: false }));
    s.scale.setScalar(0.12); s.raycast = () => {};
    s.position.set(x + (Math.random() - 0.5) * 0.12, lift + 0.42, z + (Math.random() - 0.5) * 0.12);
    hearts.push({ s, age: 0 }); group.parent?.add(s);
  }

  const free = (p: Plan, q: Pt) => !p.walls.some((w) => {
    const dx = w.b.x - w.a.x; const dy = w.b.y - w.a.y; const l = Math.hypot(dx, dy) || 1;
    const u = ((q.x - w.a.x) * dx + (q.y - w.a.y) * dy) / l; const n = Math.abs((q.x - w.a.x) * dy - (q.y - w.a.y) * dx) / l;
    return u > -0.2 && u < l + 0.2 && n < w.t / 2 + 0.2;
  }) && !p.items.some((it) => (it.kind === 'plinth' || it.kind === 'vitrine') && pointIn(q, corners(it as FloorItem)));

  function reset() {
    const p = P(); const b = bounds(p); const r = p.rooms[h % Math.max(1, p.rooms.length)];
    const start = r ? { x: r.x + 1.2, y: r.y + 0.8 } : { x: b.x0 - 2, y: (b.y0 + b.y1) / 2 };
    x = start.x; z = start.y; a = (h % 628) / 100; lift = 0; act = 'loaf'; left = 4; to = null;
  }
  /** somewhere to go: a spot in a room, a door to pass, out on the grass, a bench to lie on — one it can reach straight */
  function pickTarget(): boolean {
    const p = P(); const b = bounds(p); const here = { x, y: z };
    const benches = p.items.filter((it): it is FloorItem => it.kind === 'bench');
    for (let k = 0; k < 24; k++) {
      const r = Math.random(); let q: Pt; let up = 0; let next: Act;
      if (r < 0.3 && catDoors(p).length) { const ds = catDoors(p); q = ds[Math.floor(Math.random() * ds.length)]; next = 'walk'; }
      else if (r < 0.4 && benches.length) {
        const bench = benches[Math.floor(Math.random() * benches.length)];
        if (isWallItem(bench)) continue;
        q = { x: bench.x, y: bench.y }; up = bench.h; next = Math.random() < 0.5 ? 'loaf' : 'sleep';
      } else if (r < 0.6) {
        // out on the grass round the building
        const side = Math.floor(Math.random() * 4); const m = 1 + Math.random() * 4;
        q = side === 0 ? { x: b.x0 + Math.random() * (b.x1 - b.x0), y: b.y0 - m } : side === 1 ? { x: b.x1 + m, y: b.y0 + Math.random() * (b.y1 - b.y0) }
          : side === 2 ? { x: b.x0 + Math.random() * (b.x1 - b.x0), y: b.y1 + m } : { x: b.x0 - m, y: b.y0 + Math.random() * (b.y1 - b.y0) };
        next = (['sit', 'loaf', 'groom', 'look', 'stretch'] as Act[])[Math.floor(Math.random() * 5)];
      } else {
        q = { x: b.x0 + Math.random() * (b.x1 - b.x0), y: b.y0 + Math.random() * (b.y1 - b.y0) };
        if (p.rooms.length && !roomAt(p, q)) continue;
        next = (['sit', 'loaf', 'groom', 'look', 'stretch', 'sleep', 'sit'] as Act[])[Math.floor(Math.random() * 7)];
      }
      const d = Math.hypot(q.x - x, q.y - z);
      if (d < 0.5 || d > 18 || (!up && !free(p, q)) || !catCanGo(p, here, q)) continue;
      to = { x: q.x, y: q.y, up }; then = next; act = 'walk'; return true;
    }
    return false;
  }
  function settle(next: Act) {
    act = next === 'walk' ? 'look' : next;
    left = { sit: 5 + Math.random() * 6, loaf: 8 + Math.random() * 10, sleep: 18 + Math.random() * 20, groom: 4 + Math.random() * 4, stretch: 1.8, look: 2 + Math.random() * 3, walk: 1, pet: 4 }[act];
  }

  function step(dt: number, eye: THREE.Vector3): boolean {
    viewer = eye; t += dt; sulk = Math.max(0, sulk - dt);
    for (let i = hearts.length - 1; i >= 0; i--) {
      const hh = hearts[i]; hh.age += dt; hh.s.position.y += dt * 0.22; hh.s.position.x += Math.sin(hh.age * 5 + i) * dt * 0.05;
      (hh.s.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - hh.age / 1.6);
      if (hh.age > 1.6) { hh.s.removeFromParent(); hh.s.material.dispose(); hearts.splice(i, 1); }
    }
    if (act === 'walk' && to) {
      const dx = to.x - x; const dz = to.y - z; const d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz); let turn = Math.atan2(Math.sin(want - a), Math.cos(want - a));
      turn = Math.max(-4 * dt, Math.min(4 * dt, turn)); a += turn;
      const speed = 0.55 * (Math.abs(turn) > 3.5 * dt ? 0.3 : 1);
      if (d > 0.04) { const s = Math.min(d, speed * dt); x += (dx / d) * s; z += (dz / d) * s; }
      // a leap onto the bench in the last stretch, down again when leaving it
      const near = Math.min(1, d / 0.5); lift = to.up ? to.up * (1 - near) : lift > 0 ? Math.max(0, lift - dt * 1.5) : 0;
      if (d <= 0.04) { lift = to.up; to = null; settle(then); }
    } else {
      left -= dt;
      if (act === 'pet' && Math.random() < dt * 0.9) heart();
      if (left <= 0) {
        // after being stroked it stays a while, content, before it goes its way
        if (act === 'pet') { settle(Math.random() < 0.6 ? 'loaf' : 'groom'); left += 4; }
        else if (!pickTarget()) settle('sit');
      }
    }
    // the pose: towards what it does, the legs walking, the tail swaying, breathing when asleep
    const goal = act === 'walk' ? POSES.stand : POSES[act];
    const k = Math.min(1, dt * 4);
    for (const key of Object.keys(goal) as (keyof Pose)[]) pose[key] += (goal[key] - pose[key]) * k;
    const stride = act === 'walk' ? Math.sin(t * 9) * 0.55 : 0;
    for (const l of legs) {
      const phase = (l.front ? 1 : -1) * l.side;
      const knead = act === 'pet' && l.front ? Math.max(0, Math.sin(t * 5 + (l.side > 0 ? 0 : Math.PI))) * 0.25 : 0;   // treading with the front paws
      l.pivot.rotation.x = (l.front ? -pose.front : pose.hind) + stride * phase - knead;
      l.pivot.scale.y = 1 - 0.75 * pose.fold;
    }
    hips.position.y = 0.2 + pose.y + (act === 'walk' ? Math.abs(Math.sin(t * 9)) * 0.008 : 0);
    hips.rotation.x = pose.pitch;
    neck.rotation.x = pose.head - pose.pitch + (act === 'groom' ? Math.sin(t * 6) * 0.25 : 0);
    let yaw = pose.headYaw * (act === 'sleep' ? 1 : act === 'groom' ? Math.sin(t * 0.7) : 0);
    if (act === 'look') yaw = Math.sin(t * 0.9) * 0.8;
    if (act === 'pet') yaw = Math.sin(t * 1.6) * 0.35;   // rubbing its head against the hand
    if (act === 'sit' && left > 0) {
      // sitting near the viewer: it watches them
      const vx = viewer.x - x; const vz = viewer.z - z;
      if (Math.hypot(vx, vz) < 4) yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(Math.atan2(vx, vz) - a), Math.cos(Math.atan2(vx, vz) - a))));
    }
    neck.rotation.y = yaw;
    const sway = Math.sin(t * (act === 'walk' ? 3 : 1.3)) * (act === 'sleep' ? 0.05 : 0.25);
    tailSegs.forEach((seg, i) => {
      seg.rotation.x = i === 0 ? -(1.2 + pose.tail) + pose.curl * 0.9 : (0.18 - pose.curl * 0.05) * (1 - pose.tail * 0.5);
      seg.rotation.z = i === 0 ? 0 : sway / 3 + pose.curl * 0.32;
    });
    body.scale.y = 0.1 * (act === 'sleep' ? 1 + Math.sin(t * 2.2) * 0.04 : act === 'pet' ? 1 + Math.sin(t * 160) * 0.012 : 1);   // breathing; purring
    if (act === 'pet') seg0Quiver(t);
    const shut = act === 'pet' ? 0.15 : act === 'sleep' ? 0.08 : 1;
    for (const e of eyes) e.scale.y += (shut - e.scale.y) * k;
    group.position.set(x, lift, z); group.rotation.y = a;
    return true;
  }
  // the tip of a happy tail held high quivers
  function seg0Quiver(time: number) { const tip = tailSegs[tailSegs.length - 1]; tip.rotation.x += Math.sin(time * 30) * 0.12; }
  const face = () => { a = Math.atan2(viewer.x - x, viewer.z - z); };

  function pet(reach: boolean): PetResult {
    const d = Math.hypot(viewer.x - x, viewer.z - z);
    if (sulk > 0) { face(); return 'look'; }
    if (!reach && d > REACH) {
      // too far for a hand: it comes over (if it can get there), else it just looks
      const p = P(); const k = Math.max(0, d - 0.55) / d;
      const q = { x: x + (viewer.x - x) * k, y: z + (viewer.z - z) * k };
      if (d < 14 && free(p, q) && catCanGo(p, { x, y: z }, q)) { to = { x: q.x, y: q.y, up: 0 }; then = 'sit'; act = 'walk'; return 'come'; }
      to = null; act = 'sit'; left = 6; face(); return 'look';
    }
    pets = pets.filter((p) => t - p < 8); pets.push(t);
    if (pets.length > 6) {
      // had enough: off it goes, and no more for a while
      pets = []; sulk = 20; act = 'look'; left = 0.6;
      return 'enough';
    }
    // stroked again while purring: it stays longer (up to 12 s)
    left = act === 'pet' ? Math.min(12, left + 3) : 4;
    to = null; act = 'pet'; face();
    heart();
    return 'pet';
  }
  reset();
  return { group, step, reset, pet };
}

function pointIn(q: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]; const b = poly[j];
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
