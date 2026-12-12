import * as THREE from "three";
import { Pilot } from "./pilot.js";

/* Ground crew and base security: copies of the mocap soldier (the pilot's rig and clips), each with its own mixer,
   fatigues re-tinted, and the handlers in a skinned hi-vis vest (cut from the torso of the body mesh by its skin
   weights, pushed out 1.5 cm, so it moves with them). Roles:
     marshaller   on the apron edge with lit wands: "come ahead" while a jet taxis in, "stop" overhead, then rests
     patrol       two guards walking a beat either side of the taxi lane, turning at the ends
     idle/smoke   handlers at the parked jet, a smoker by the hangar mouth, the gate guard, the alert-pad crew and
                  the shelter crews out on the field (they replace the airbase's old box figures, cut out here)
   Crew beyond ~150 m of the camera are hidden; beyond 45 m they animate at a third of the rate. They cast no real
   shadows (each skinned figure would be drawn again into the sun's and three spot lights' shadow maps): a soft
   contact shadow under the feet grounds them for a fraction of the cost. */

const OLIVE = new THREE.Color(0.86, 0.84, 0.62);     // multiplies the grey digital camo toward olive/tan
const SECURITY = new THREE.Color(1, 1, 1);
const FAR = 150, MID = 45;
// [role, x, z, facing (deg, 0 = +z), vest]
const POSTS = [
  ["marshal", -9, 30, 180, true],
  ["idle", 2.8, -15.6, -90, true], ["idle", -7.6, -4.5, 90, true],
  ["smoke", 17, 14, -100, false],
  ["patrol", -54, 44, 90, false, -24], ["patrol", 24, 48, 90, false, 58],
  ["idle", -297, 86, -90, false],                                         // gate guard at the booth
  ["smoke", 54, 700, 200, true], ["idle", 70, 720, 160, true],           // alert pad
  ["idle", -108, 155, 80, true], ["smoke", -104, 165, 200, true], ["idle", -106, 306, 100, true],
  ["idle", 104, 420, 260, true], ["smoke", 100, 412, 300, true], ["idle", -64, 140, 170, true],
  ["idle", 58, 142, 10, true], ["smoke", 120, 176, 230, true],
];
// the airbase's old box figures (tools/blender/airbase_build.py person()): cut out where these crew now stand
const BOX_FIGURES = [[-108, 155], [-104, 165], [-106, 306], [104, 420], [100, 412], [-64, 140], [58, 142], [120, 176], [-30, 40], [26, 36]];

function vestTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#c9e62a"; g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#c4c8c8"; g.fillRect(0, 34, 128, 12); g.fillRect(0, 78, 128, 12);   // retro-reflective bands
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** A hi-vis vest that rides the body mesh's skeleton: the torso triangles, pushed out along their normals. */
function makeVest(body, mat) {
  const geo = body.geometry, pos = geo.attributes.position, nrm = geo.attributes.normal;
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const bones = body.skeleton.bones.map((b) => b.name.replace(/[:_]/g, "").replace(/^mixamorig/, ""));
  const torso = new Set(["Spine", "Spine1", "Spine2"].map((n) => bones.indexOf(n)).filter((i) => i >= 0));
  if (!torso.size) return null;
  const isTorso = (v) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (torso.has(si.getComponent(v, k))) w += sw.getComponent(v, k);
    return w > 0.72;
  };
  // metres per local unit, from the bind pose height (the figure stands 1.8 m)
  const bm = body.bindMatrix, P = new THREE.Vector3();
  let y0 = Infinity, y1 = -Infinity;
  for (let v = 0; v < pos.count; v++) { P.fromBufferAttribute(pos, v).applyMatrix4(bm); y0 = Math.min(y0, P.y); y1 = Math.max(y1, P.y); }
  const local = 1.8 / ((y1 - y0) || 1) * bm.getMaxScaleOnAxis();
  const push = 0.016 / local;
  const index = geo.index ? geo.index.array : null, n = index ? index.length : pos.count;
  const keep = [];
  for (let t = 0; t < n; t += 3) {
    const a = index ? index[t] : t, b = index ? index[t + 1] : t + 1, c = index ? index[t + 2] : t + 2;
    if (isTorso(a) && isTorso(b) && isTorso(c)) keep.push(a, b, c);
  }
  if (keep.length < 60) return null;
  const map = new Map(), P2 = [], N2 = [], UV = [], SI = [], SW = [], I2 = [];
  let vy0 = Infinity, vy1 = -Infinity;
  keep.forEach((v) => { P.fromBufferAttribute(pos, v).applyMatrix4(bm); vy0 = Math.min(vy0, P.y); vy1 = Math.max(vy1, P.y); });
  for (const v of keep) {
    if (!map.has(v)) {
      map.set(v, P2.length / 3);
      const nx = nrm.getX(v), ny = nrm.getY(v), nz = nrm.getZ(v);
      P2.push(pos.getX(v) + nx * push, pos.getY(v) + ny * push, pos.getZ(v) + nz * push);
      N2.push(nx, ny, nz);
      P.fromBufferAttribute(pos, v).applyMatrix4(bm);
      UV.push(Math.atan2(P.x, P.z) / (Math.PI * 2) * 3, (P.y - vy0) / ((vy1 - vy0) || 1));
      for (let k = 0; k < 4; k++) { SI.push(si.getComponent(v, k)); SW.push(sw.getComponent(v, k)); }
    }
    I2.push(map.get(v));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P2, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N2, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(SW, 4));
  g.setIndex(I2);
  const vest = new THREE.SkinnedMesh(g, mat);
  vest.position.copy(body.position); vest.quaternion.copy(body.quaternion); vest.scale.copy(body.scale);
  vest.bindMode = body.bindMode;
  vest.bind(body.skeleton, body.bindMatrix);
  vest.castShadow = false;
  vest.frustumCulled = false;
  body.parent.add(vest);
  return vest;
}

export class GroundCrew {
  constructor(world) {
    this.world = world;
    this.scene = world.scene;
    this.q = world.q;
    this.members = [];
    this._t = 0;
    this._P = new THREE.Vector3();
  }

  load(clips) {
    const vestMat = new THREE.MeshStandardMaterial({ map: vestTexture(), roughness: 0.75, metalness: 0,
      emissive: new THREE.Color(0.16, 0.2, 0.02), envMapIntensity: 0.4 });
    for (const [role, x, z, face, vest, x2] of POSTS) {
      const m = new Pilot(this.scene, this.q);
      if (!m.applyGLB(clips)) { this.scene.remove(m.root); continue; }
      m.walkStyle = 0;
      m.root.position.set(x, 0, z);
      m.root.rotation.y = THREE.MathUtils.degToRad(face);
      m.root.visible = true;
      const near = Math.hypot(x, z) < 90;
      const tint = vest ? OLIVE : SECURITY;
      m.model.traverse((o) => {
        if (!o.isMesh) return;
        o.material = o.material.clone();
        o.material.color.multiply(tint);
        o.castShadow = false; o.receiveShadow = near;
      });
      const blob = new THREE.Mesh(this._blobGeo || (this._blobGeo = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2)),
        this._blobMat || (this._blobMat = this._contactShadow()));
      blob.position.y = 0.012; blob.renderOrder = 1;
      m.root.add(blob);
      if (vest) m.model.traverse((o) => { if (o.isSkinnedMesh && !o.userData.vest && o.geometry.attributes.skinIndex) { const v = makeVest(o, vestMat); if (v) v.userData.vest = true; } });
      // out of step with each other
      const a = m._current; if (a) { a.time = Math.random() * a.getClip().duration; a.setEffectiveTimeScale(0.9 + Math.random() * 0.2); }
      const c = { m, role, home: new THREE.Vector3(x, 0, z), face: m.root.rotation.y, acc: 0, phase: Math.random() * 10 };
      if (role === "smoke" && m.actions.smoke) { m.playClip("smoke", 0); m._current.time = Math.random() * m._current.getClip().duration; }
      if (role === "patrol") Object.assign(c, { a: x, b: x2, dir: 1, wait: 0, state: "walk" });
      if (role === "marshal") this._wands(c);
      this.members.push(c);
    }
    this._cutBoxFigures();
    return this.members.length > 0;
  }

  _contactShadow() {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(0,0,0,0.55)"); grd.addColorStop(0.45, "rgba(0,0,0,0.3)"); grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
  }

  _wands(c) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: new THREE.Color(3.2, 1.1, 0.15), roughness: 0.4 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7 });
    const wand = () => {
      const g = new THREE.Group();
      const lit = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.36, 10), mat); lit.position.y = 0.2;
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 10), grip); h.position.y = -0.02;
      g.add(lit, h);
      return g;
    };
    if (c.m.handAnchor) c.m.handAnchor.add(wand());
    if (c.m.handAnchorL) c.m.handAnchorL.add(wand());
    c.signal = "auto"; c.until = 0;
  }

  /** Marshaller's signal: "wave" (come ahead), "stop" (wands crossed overhead), "rest", or "auto" (his own cycle). */
  marshal(signal, hold = 0) {
    for (const c of this.members) if (c.role === "marshal") { c.signal = signal; c.until = this._t + hold; }
  }

  /** Cut the airbase's old box figures out of its merged meshes (their parts sit in 0.8 m columns at known spots). */
  _cutBoxFigures() {
    const ab = this.world.env && this.world.env.airbase;
    if (!ab) return;
    ab.updateMatrixWorld(true);
    const P = new THREE.Vector3();
    ab.traverse((o) => {
      if (!o.isMesh || !o.geometry.index) return;
      const nm = [].concat(o.material).map((m) => m.name).join(",");
      if (!/olive|hivis|skin/.test(nm)) return;
      const pos = o.geometry.attributes.position, idx = o.geometry.index;
      const inFig = (v) => {
        P.fromBufferAttribute(pos, v).applyMatrix4(o.matrixWorld);
        if (P.y > 1.9) return false;
        return BOX_FIGURES.some(([x, z]) => Math.abs(P.x - x) < 0.75 && Math.abs(P.z - z) < 0.75);
      };
      const arr = idx.array;
      let cut = 0;
      for (let t = 0; t < arr.length; t += 3) {
        if (inFig(arr[t]) && inFig(arr[t + 1]) && inFig(arr[t + 2])) { arr[t + 1] = arr[t]; arr[t + 2] = arr[t]; cut++; }
      }
      if (cut) idx.needsUpdate = true;
    });
  }

  update(dt, camera) {
    this._t += dt;
    const cam = camera.position;
    for (const c of this.members) {
      const m = c.m, d = m.root.position.distanceTo(cam);
      m.root.visible = d < FAR;
      if (!m.root.visible) continue;
      if (c.role === "patrol") this._patrol(c, dt);
      if (c.role === "marshal") this._signal(c, dt);
      c.acc += dt;
      const every = d > MID ? 3 * (1 / 30) : 0;
      if (c.acc >= every) { m.update(c.acc); c.acc = 0; }
    }
  }

  _patrol(c, dt) {
    const m = c.m, r = m.root;
    if (c.state === "walk") {
      const v = 1.05;
      r.position.x += c.dir * v * dt;
      if (!m.walking) { m.setWalking(true); if (m._current) m._current.setEffectiveTimeScale(0.78); }
      r.rotation.y += ((c.dir > 0 ? Math.PI / 2 : -Math.PI / 2) - r.rotation.y) * Math.min(1, dt * 5);
      const end = c.dir > 0 ? Math.max(c.a, c.b) : Math.min(c.a, c.b);
      if ((c.dir > 0 && r.position.x >= end) || (c.dir < 0 && r.position.x <= end)) {
        c.state = "wait"; c.wait = 2 + Math.random() * 3; m.setWalking(false);
      }
    } else {
      c.wait -= dt;
      if (c.wait <= 0) { c.dir = -c.dir; c.state = "walk"; }
    }
  }

  _signal(c, dt) {
    const m = c.m;
    let s = c.signal;
    if (s !== "auto" && this._t > c.until && c.until > 0) { c.signal = s = "auto"; }
    if (s === "auto") s = ((this._t + c.phase) % 16) < 7 ? "wave" : "rest";
    const on = s !== "rest";
    const w = m.ikR.w + ((on ? 1 : 0) - m.ikR.w) * Math.min(1, dt * 4);
    m.ikR.w = m.ikL.w = w;
    m.ikR.pole.set(-0.9, 1.2, -0.3); m.ikL.pole.set(0.9, 1.2, -0.3);
    if (s === "wave") {
      const k = 0.5 + 0.5 * Math.sin(this._t * Math.PI * 2 / 1.1);
      m.ikR.t.set(-0.56 + 0.3 * k, 1.5 + 0.38 * k, 0.06);
      m.ikL.t.set(0.56 - 0.3 * k, 1.5 + 0.38 * k, 0.06);
    } else if (s === "stop") {
      m.ikR.t.set(0.06, 2.02, 0.1); m.ikL.t.set(-0.06, 1.98, 0.08);
    }
  }
}
