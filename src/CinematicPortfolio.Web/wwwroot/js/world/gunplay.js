import * as THREE from "three";
import { gsap } from "../vendor-gsap.js";
import { ENV } from "../assets/manifest.js";
import { assetExists, loadGLTF } from "../assets/loaders.js";

/* The pilot's sidearms: two large-frame .50 pistols in his drop-leg holsters, and the idle show he puts on while you explore (three tricks, picked at random, one or two at a time):
     A  rack & catch   draw the right gun, rack it with the left hand: the live round flips up out of the port,
                       draw the left gun (slide locked open) and catch the round in its ejection port, slam it home
     B  toss & fire    spin the right gun, toss the left one spinning into the air, fire the right, catch the left,
                       snap-rack it and fire it too
     C  double spin    both guns spun round the trigger fingers, crossed, spun back, presented, spun into the holsters
   Every gun is posed each frame from one of three states, blended on a change: in its holster (riding the thigh
   bone), in the hand (an aim in the pilot's space plus a spin about the trigger, placed on the palm the arm IK puts
   where the trick asks), or in the air (ballistic, spinning). Shots: slide cycle, recoil, muzzle flash and light,
   smoke, a brass casing that bounces on the floor; every beat has its sound. Plan drafted with a Groq worker, then
   reworked here into what the rig can do. Pistol and rounds: "Desert Eagle" by ELIZION
   (sketchfab.com/3d-models/desert-eagle-cabde59f5cf24effaf80536e35d04e95, CC BY 4.0), fitted to the rig by
   tools/blender/deagle_prep.py; tools/blender/pistol_build.py is the procedural stand-in. */

const G = 9.81;
const UP = new THREE.Vector3(0, 1, 0);
const AX = { x: new THREE.Vector3(1, 0, 0), z: new THREE.Vector3(0, 0, 1) };
const TAU = Math.PI * 2;

// In the pilot's root space at his idle pose (+z forward, his right is -x): where each gun's trigger sits in its
// holster on the front-outer face of the thigh, clear of the leg brace (measured from the skinned mesh: thigh centre
// (-0.153, 0.049) at y 0.78, ~0.11 m radius); yaw turns the holster from the thigh's side toward its front, cant
// tips the muzzle forward. The right gun's right side faces out; the left gun's faces the leg.
const HOLSTER = {
  R: { pos: [-0.253, 0.75, 0.133], yaw: 0.7, cant: 0.1 },
  L: { pos: [0.202, 0.75, 0.133], yaw: 0.7, cant: 0.1 },
};
// the hand bones' own axes (Mixamo): which local axis runs along the fingers and which leaves the palm
// (measured at the idle pose: +Y runs wrist to knuckles, +Z leaves the palm, on both hands; fingers curl about +X)
const HAND = { R: { finger: [0, 1, 0], palm: [0, 0, 1] }, L: { finger: [0, 1, 0], palm: [0, 0, 1] } };
const PALM = 0.03;                       // palm surface to the grip's centre line (m)
const FINGERS = ["Index", "Middle", "Ring", "Pinky"];

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const ease = (t) => t * t * (3 - 2 * t);

class Gun {
  constructor(side, obj) {
    this.side = side;
    this.obj = obj;
    this.slideObj = obj.getObjectByName("Slide");
    this.slide0 = this.slideObj ? this.slideObj.position.clone() : new THREE.Vector3();
    const loc = (n, d) => { const o = obj.getObjectByName(n); return o ? o.position.clone() : d; };
    this.muzzle = loc("Muzzle", new THREE.Vector3(0.208, 0.04, 0));
    this.port = loc("Port", new THREE.Vector3(0.031, 0.055, 0.02));
    this.grip = loc("GripPoint", new THREE.Vector3(-0.042, -0.05, 0));
    this.reset();
  }

  reset() {
    this.mode = "holster";
    this.aim = { yaw: 0, pitch: -1.3, roll: 0 };   // in the pilot's space while in the hand
    this.spin = 0;                                  // turns about the trigger (rad), + = muzzle up and back
    this.recoil = 0;
    this.slide = 0;                                 // 0 home .. 1 fully back
    this.blend = 0;                                 // 1 = still at `from`, eases to 0
    this.from = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.air = null;
    this.held = 0;                                  // 0..1: the hand is shaped round the grip
    this.chambered = true;
  }
}

export class GunPlay {
  constructor(world) {
    this.world = world;
    this.pilot = world.pilot;
    this.scene = world.scene;
    this.guns = {};
    this.ready = false;
    this.enabled = false;
    this.audio = null;
    this.busy = false;
    this._wait = 4;
    this._last = "";
    this.flash = 0;
    this.flashPos = new THREE.Vector3();
    this.brass = [];
    this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._m = new THREE.Matrix4();
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._c = new THREE.Vector3();
  }

  async load() {
    const p = this.pilot;
    if (!p.usingGLB || !p.B || !p.B.RightUpLeg || !(await assetExists(ENV.pistol))) return false;
    const g = await loadGLTF(ENV.pistol);
    const src = g.scene.getObjectByName("Pistol");
    this._roundProto = g.scene.getObjectByName("Round");
    this._caseProto = g.scene.getObjectByName("Case");
    if (!src) return false;
    const fix = (root) => root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      const m = o.material;
      if (m && "envMapIntensity" in m) m.envMapIntensity = /chrome|gold/.test(m.name) ? 1.0 : 0.6;
    });
    fix(src);
    [this._roundProto, this._caseProto].forEach((o) => o && o.traverse((m) => { if (m.isMesh) { m.castShadow = true; if (m.material) m.material.envMapIntensity = 1.1; } }));

    // settle the idle pose so the holster anchors are measured where the clip will hold them
    p.mixer.update(0); p.root.updateMatrixWorld(true);
    const rootM = p.root.matrixWorld, rootQ = p.root.getWorldQuaternion(new THREE.Quaternion());
    const place = (obj, bone, localPos, localQ) => {
      this.scene.add(obj);
      obj.position.copy(v3(localPos)).applyMatrix4(rootM);
      obj.quaternion.copy(rootQ).multiply(localQ);
      obj.updateMatrixWorld(true);
      bone.attach(obj);                 // keeps the world pose; compensates the bone's 0.01 armature scale
    };

    for (const side of ["R", "L"]) {
      const obj = side === "R" ? src : src.clone(true);
      obj.name = "Pistol" + side;
      const gun = new Gun(side, obj);
      // the holster pose (an anchor on the thigh bone): barrel down, top of the slide forward, right side out
      const h = HOLSTER[side], sg = side === "R" ? 1 : -1;
      const out = new THREE.Vector3(-sg * Math.cos(h.yaw), 0, Math.sin(h.yaw));        // away from the thigh
      const fwd = new THREE.Vector3(sg * Math.sin(h.yaw), 0, Math.cos(h.yaw));          // along it, toward the front
      const bx = new THREE.Vector3(0, -Math.cos(h.cant), 0).addScaledVector(fwd, Math.sin(h.cant)).normalize();
      const bz = side === "R" ? out : out.clone().negate();
      const by = bz.clone().cross(bx).normalize();
      const qh = new THREE.Quaternion().setFromRotationMatrix(this._m.makeBasis(bx, by, bz));
      gun.holster = new THREE.Object3D();
      place(gun.holster, p.B[side === "R" ? "RightUpLeg" : "LeftUpLeg"], h.pos, qh);
      this.scene.add(obj);
      obj.matrixAutoUpdate = true;
      this.guns[side] = gun;
    }

    // hand anchors for the grip: the palm, scale-compensated like the cigar anchors
    const palm = (bone) => {
      const ws = bone.getWorldScale(new THREE.Vector3()).x || 1;
      const a = new THREE.Object3D(); a.scale.setScalar(1 / ws); a.position.set(0, 0.075 / ws, 0); bone.add(a); return a;
    };
    this.palm = { R: palm(p.B.RightHand), L: palm(p.B.LeftHand) };
    this.fingers = { R: [], L: [] };
    for (const side of ["R", "L"]) {
      const pre = side === "R" ? "RightHand" : "LeftHand";
      p.model.traverse((o) => { if (o.isBone && new RegExp(pre + "(" + FINGERS.join("|") + ")[123]$").test(o.name.replace(/[:_]/g, ""))) this.fingers[side].push(o); });
      const th = []; p.model.traverse((o) => { if (o.isBone && new RegExp(pre + "Thumb[123]$").test(o.name.replace(/[:_]/g, ""))) th.push(o); });
      this.fingers[side + "thumb"] = th;
    }

    this._buildFX();
    this.ready = true;
    this._pose(0);
    return true;
  }

  // ---------------------------------------------------------------------------------------------------- effects
  _buildFX() {
    // muzzle flash: a star seen from the front, a forked tongue seen from the side (two crossed quads), additive HDR
    const tex = (draw, w = 128, h = 128) => {
      const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    const star = tex((g, w) => {
      const r = w / 2;
      const grd = g.createRadialGradient(r, r, 0, r, r, r);
      grd.addColorStop(0, "rgba(255,250,230,1)"); grd.addColorStop(0.18, "rgba(255,210,120,0.95)");
      grd.addColorStop(0.45, "rgba(255,120,30,0.35)"); grd.addColorStop(1, "rgba(255,80,0,0)");
      g.fillStyle = grd; g.beginPath(); g.arc(r, r, r, 0, TAU); g.fill();
      g.globalCompositeOperation = "lighter";
      for (let k = 0; k < 7; k++) {
        const a = k / 7 * TAU + Math.random() * 0.3, L = r * (0.75 + Math.random() * 0.25);
        g.save(); g.translate(r, r); g.rotate(a);
        const sp = g.createLinearGradient(0, 0, L, 0);
        sp.addColorStop(0, "rgba(255,230,170,0.9)"); sp.addColorStop(1, "rgba(255,120,20,0)");
        g.fillStyle = sp; g.beginPath(); g.moveTo(0, -5); g.lineTo(L, 0); g.lineTo(0, 5); g.fill(); g.restore();
      }
    });
    const tongue = tex((g, w, h) => {
      const grd = g.createLinearGradient(0, 0, w, 0);
      grd.addColorStop(0, "rgba(255,245,220,1)"); grd.addColorStop(0.3, "rgba(255,190,90,0.9)");
      grd.addColorStop(0.75, "rgba(255,110,20,0.4)"); grd.addColorStop(1, "rgba(255,80,0,0)");
      g.fillStyle = grd;
      g.beginPath(); g.moveTo(0, h * 0.42); g.quadraticCurveTo(w * 0.5, h * 0.05, w, h * 0.5); g.quadraticCurveTo(w * 0.5, h * 0.95, 0, h * 0.58); g.fill();
      g.globalCompositeOperation = "lighter";
      g.beginPath(); g.moveTo(w * 0.15, h * 0.5); g.lineTo(w * 0.55, h * 0.12); g.lineTo(w * 0.3, h * 0.5); g.lineTo(w * 0.6, h * 0.88); g.fill();
    }, 256, 128);
    const addMat = (map) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(6, 4.2, 2.2), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: true, side: THREE.DoubleSide });
    this.fx = new THREE.Group(); this.fx.visible = false; this.scene.add(this.fx);
    const front = new THREE.Sprite(new THREE.SpriteMaterial({ map: star, color: new THREE.Color(6, 4.2, 2.2), transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending }));
    front.scale.setScalar(0.2); this.fx.add(front); this.fxFront = front;
    const geo = new THREE.PlaneGeometry(0.26, 0.11); geo.translate(0.13, 0, 0);
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(geo, addMat(tongue)); m.rotation.x = k * Math.PI / 2; this.fx.add(m);
    }
    this.fx.children.forEach((c) => { c.renderOrder = 20; c.frustumCulled = false; });

    // brass: a straight .50 case (13 mm rim, 33 mm long); a live round adds the jacketed bullet
    const brass = new THREE.MeshStandardMaterial({ color: 0xd8a650, metalness: 1, roughness: 0.28, envMapIntensity: 1.1 });
    const lead = new THREE.MeshStandardMaterial({ color: 0xb87348, metalness: 1, roughness: 0.32 });
    const caseG = new THREE.CylinderGeometry(0.0067, 0.0069, 0.033, 12); caseG.rotateZ(Math.PI / 2);
    const tipG = new THREE.SphereGeometry(0.0064, 12, 8, 0, TAU, 0, Math.PI / 2); tipG.scale(1, 1.6, 1); tipG.rotateZ(-Math.PI / 2); tipG.translate(0.0165, 0, 0);
    // the model's own .50 round and case when present, else these stand-ins
    this._case = () => { if (this._caseProto) return this._caseProto.clone(true); const m = new THREE.Mesh(caseG, brass); m.castShadow = true; return m; };
    this._round = () => {
      if (this._roundProto) return this._roundProto.clone(true);
      const g = new THREE.Group(); g.add(new THREE.Mesh(caseG, brass)); const t = new THREE.Mesh(tipG, lead); t.castShadow = true; g.add(t); return g;
    };
  }

  _sound(key, gain = 1, opts) {
    if (!this.audio) return;
    const cam = this.world.engine.camera;
    const d = cam.position.distanceTo(this.pilot.root.position);
    this.audio.play(key, (this.audio.buffers[key]?.meta.gain ?? 0.6) * gain * THREE.MathUtils.clamp(5 / (d + 1), 0.3, 1), opts);
  }

  /** Throw a casing (or a live round) out of a gun's port: up and to its right, tumbling. */
  _eject(gun, live = false, vel = null) {
    const o = live ? this._round() : this._case();
    this.scene.add(o);
    const q = gun.obj.getWorldQuaternion(this._q);
    const p = gun.obj.localToWorld(gun.port.clone());
    const v = vel ? vel.clone() : new THREE.Vector3(-0.4 + Math.random() * 0.2, 1.6 + Math.random() * 0.5, 2.2 + Math.random() * 0.6).applyQuaternion(q);
    o.position.copy(p); o.quaternion.copy(q);
    const b = { o, v, w: new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 10, 25 + Math.random() * 20), age: 0, hits: 0, live, rest: false };
    this.brass.push(b);
    if (live) this.liveRound = b;                 // the trailer's camera rides it
    while (this.brass.length > 14) { const old = this.brass.shift(); this.scene.remove(old.o); }
    return b;
  }

  _brass(dt) {
    for (const b of this.brass) {
      b.age += dt;
      if (b.rest) continue;
      if (b.home) {                                  // the live round falling into the other gun's open port
        const k = Math.min(1, (b.age - b.home.t0) / b.home.dur);
        const port = b.home.gun.obj.localToWorld(this._a.copy(b.home.gun.port));
        b.o.position.copy(b.home.p0).addScaledVector(b.v, b.age - b.home.t0).addScaledVector(UP, -0.5 * G * (b.age - b.home.t0) ** 2);
        b.o.position.lerp(port, ease(k) * ease(k));
        b.o.quaternion.slerp(b.home.gun.obj.getWorldQuaternion(this._q), k * 0.6);
        if (k >= 1) { b.rest = true; b.o.visible = false; b.home.done && b.home.done(); }
        continue;
      }
      b.v.y -= G * dt;
      b.o.position.addScaledVector(b.v, dt);
      b.o.rotateX(b.w.x * dt); b.o.rotateY(b.w.y * dt); b.o.rotateZ(b.w.z * dt);
      const floor = 0.0068;
      if (b.o.position.y < floor && b.v.y < 0) {
        b.o.position.y = floor;
        if (b.hits < 4 && Math.abs(b.v.y) > 0.25) this._sound("casing", 0.35 + 0.65 / (1 + b.hits), { rate: 0.95 + Math.random() * 0.15 });
        b.hits++;
        b.v.y = -b.v.y * 0.32; b.v.x *= 0.55; b.v.z *= 0.55; b.w.multiplyScalar(0.5);
        if (Math.abs(b.v.y) < 0.18) {
          b.rest = true; b.v.set(0, 0, 0);
          // a case comes to rest on its side
          const yaw = Math.random() * TAU;
          b.o.quaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------- posing
  /** Gun orientation in the hand, in world space (without the spin about the trigger). */
  _aimQ(gun, out) {
    const a = gun.aim, cp = Math.cos(a.pitch);
    const x = this._a.set(Math.sin(a.yaw) * cp, Math.sin(a.pitch), Math.cos(a.yaw) * cp);
    const z = this._b.crossVectors(x, UP);
    if (z.lengthSq() < 1e-6) z.set(-Math.cos(a.yaw), 0, Math.sin(a.yaw));
    z.normalize();
    const y = this._c.crossVectors(z, x).normalize();
    out.setFromRotationMatrix(this._m.makeBasis(x, y, z));
    out.multiply(this._q2.setFromAxisAngle(AX.x, a.roll));
    return out.premultiply(this.pilot.root.getWorldQuaternion(this._q2));
  }

  /** Before the arm IK: the hand's world rotation that wraps it round the grip. */
  preUpdate() {
    if (!this.ready) return;
    const p = this.pilot;
    for (const side of ["R", "L"]) {
      const gun = this.guns[side], ik = side === "R" ? p.ikR : p.ikL;
      if (gun.held < 0.01) { ik.handQ = null; continue; }
      const q = this._aimQ(gun, ik.handQ || (ik.handQ = new THREE.Quaternion()));
      // gun axes -> where the fingers and the palm should point
      const fx = new THREE.Vector3(0.92, -0.38, 0).normalize().applyQuaternion(q);     // knuckles: across the grip, square to its rake
      const pz = new THREE.Vector3(0, 0, side === "R" ? -1 : 1).applyQuaternion(q);   // palm presses on the side panel
      const h = HAND[side];
      const bf = v3(h.finger), bp = v3(h.palm);
      // the rotation taking the bone's (finger, palm) frame to (fx, pz)
      const B = new THREE.Matrix4().makeBasis(bf, bp, bf.clone().cross(bp));
      const W = new THREE.Matrix4().makeBasis(fx, pz.sub(fx.clone().multiplyScalar(pz.dot(fx))).normalize(), fx.clone().cross(pz));
      q.setFromRotationMatrix(W.multiply(B.transpose()));
      ik.handQW = gun.held;
    }
  }

  /** After the pilot's pose is final: put each gun where its state says. */
  update(dt) {
    if (!this.ready) return;
    this._pose(dt);
    this._brass(dt);
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt / 0.06);
      this.fx.visible = this.flash > 0.02;
      this.fx.children.forEach((c) => { c.material.opacity = Math.min(1, this.flash * 1.6); });
    } else this.fx.visible = false;
    if (this.enabled && !this.busy && this.pilot.root.visible) {
      this._wait -= dt;
      if (this._wait <= 0) this._show();
    }
  }

  _pose(dt) {
    const p = this.pilot;
    for (const side of ["R", "L"]) {
      const gun = this.guns[side], o = gun.obj;
      const P = this._a, Q = this._q;
      if (gun.mode === "holster") {
        gun.holster.getWorldPosition(P); gun.holster.getWorldQuaternion(Q);
      } else if (gun.mode === "air") {
        const t = gun.air.t += dt;
        P.copy(gun.air.p0).addScaledVector(gun.air.v0, t).addScaledVector(UP, -0.5 * G * t * t);
        Q.copy(gun.air.q0).multiply(this._q2.setFromAxisAngle(AX.z, gun.air.w * t));
      } else {
        this._aimQ(gun, Q);
        const palmW = this.palm[side].getWorldPosition(this._b);
        // trigger = palm - (grip centre + palm offset), in the gun's frame
        const off = this._c.copy(gun.grip).add(new THREE.Vector3(0, 0, side === "R" ? PALM : -PALM)).applyQuaternion(Q);
        P.copy(palmW).sub(off);
        const kick = gun.recoil;
        if (kick > 0) {
          P.addScaledVector(new THREE.Vector3(1, 0.35, 0).applyQuaternion(Q), -0.045 * kick);
          Q.multiply(this._q2.setFromAxisAngle(AX.z, 0.42 * kick));
        }
        if (gun.spin) Q.multiply(this._q2.setFromAxisAngle(AX.z, gun.spin));
      }
      if (gun.blend > 0.001) { P.lerp(gun.from.p, gun.blend); Q.slerp(gun.from.q, gun.blend); }
      o.position.copy(P); o.quaternion.copy(Q);
      o.updateMatrixWorld(true);
      if (gun.slideObj) gun.slideObj.position.set(gun.slide0.x - 0.05 * gun.slide, gun.slide0.y, gun.slide0.z);
      // curl the fingers round the grip (the mocap leaves them relaxed)
      if (gun.held > 0.01 && gun.mode === "hand") {
        const k = gun.held * (gun.spin ? 0.6 : 1);
        for (const b of this.fingers[side]) b.rotateX(1.05 * k);
        for (const b of this.fingers[side + "thumb"]) b.rotateX(0.3 * k);
      }
    }
  }

  /** Switch a gun's state; the pose blends from where it is over `dur` seconds. */
  _set(gun, mode, dur = 0.12, extra = null) {
    gun.from.p.copy(gun.obj.position); gun.from.q.copy(gun.obj.quaternion);
    gun.mode = mode;
    if (extra) Object.assign(gun, extra);
    gsap.killTweensOf(gun, "blend");
    gun.blend = dur > 0 ? 1 : 0;
    if (dur > 0) gsap.to(gun, { blend: 0, duration: dur, ease: "power2.out" });
  }

  // ---------------------------------------------------------------------------------------------------- the show
  /** Begin the idle show (interactive mode). */
  start(audio) {
    this.audio = audio || this.audio;
    this.enabled = true;
    this._wait = 3.5;
    if (this.ready) { this.pilot.ikR.anchor = this.palm.R; this.pilot.ikL.anchor = this.palm.L; }
  }

  /** Stop at once: guns back in their holsters, hands free. */
  stop() {
    this.enabled = false;
    if (this.tl) { this.tl.kill(); this.tl = null; }
    this.busy = false;
    if (!this.ready) return;
    for (const side of ["R", "L"]) { gsap.killTweensOf(this.guns[side]); gsap.killTweensOf(this.guns[side].aim); this.guns[side].reset(); }
    const p = this.pilot;
    gsap.killTweensOf(p.ikR); gsap.killTweensOf(p.ikL); gsap.killTweensOf(p.ikR.t); gsap.killTweensOf(p.ikL.t);
    p.ikR.w = p.ikL.w = 0; p.ikR.handQ = p.ikL.handQ = null; p.ikR.anchor = p.ikL.anchor = null;
    this.brass.forEach((b) => this.scene.remove(b.o)); this.brass = []; this.liveRound = null;
    this.flash = 0;
  }

  _show() {
    const all = ["rackCatch", "tossFire", "doubleSpin"];
    const pick = () => { const opts = all.filter((n) => n !== this._last); const n = opts[Math.floor(Math.random() * opts.length)]; this._last = n; return n; };
    const list = [pick()];
    if (Math.random() < 0.4) list.push(pick());           // now and then two in a row
    this.play(list);
  }

  /** Play tricks by name, one after another. */
  play(names) {
    if (!this.ready) return null;
    if (this.tl) this.tl.kill();
    this.busy = true;
    const tl = gsap.timeline({ onComplete: () => { this.busy = false; this.tl = null; this._wait = 6 + Math.random() * 6; } });
    let at = 0;
    for (const n of [].concat(names)) { at = this["_" + n](tl, at) + 0.5; }
    this.tl = tl;
    return tl;
  }

  // helpers on a timeline ----------------------------------------------------------------------------------------
  _reach(tl, side, to, dur, at, ez = "sine.inOut") {
    const ik = side === "R" ? this.pilot.ikR : this.pilot.ikL;
    const f = typeof to === "function" ? to : () => to;
    tl.to(ik.t, { x: () => f().x, y: () => f().y, z: () => f().z, duration: dur, ease: ez }, at);
  }
  _aim(tl, side, a, dur, at, ez = "sine.inOut") { tl.to(this.guns[side].aim, { ...a, duration: dur, ease: ez }, at); }
  _ik(tl, side, w, dur, at) { tl.to(side === "R" ? this.pilot.ikR : this.pilot.ikL, { w, duration: dur, ease: "sine.inOut" }, at); }
  /** Where the hand anchor must go to take the gun's grip in the holster (root space). */
  _holsterGrip(side) {
    const gun = this.guns[side];
    const w = gun.holster.localToWorld(gun.grip.clone().add(new THREE.Vector3(0, 0, side === "R" ? PALM : -PALM)));
    // the IK reaches with the cigar anchor (between the fingers); the palm anchor sits ~1.5 cm closer to the wrist
    return this.pilot.root.worldToLocal(w);
  }

  _draw(tl, side, at, ready) {
    const gun = this.guns[side];
    this._ik(tl, side, 1, 0.25, at);
    this._reach(tl, side, () => this._holsterGrip(side), 0.3, at, "power2.out");
    tl.add(() => {
      gun.aim.yaw = side === "R" ? -0.1 : 0.1; gun.aim.pitch = -1.45; gun.aim.roll = 0; gun.spin = 0;
      this._set(gun, "hand", 0.16);
      gsap.to(gun, { held: 1, duration: 0.12 });
      this._sound("gunCatch", 0.5, { rate: 1.25 });
    }, at + 0.3);
    this._reach(tl, side, ready.t, 0.42, at + 0.32, "power3.out");
    this._aim(tl, side, ready.aim, 0.4, at + 0.34, "power3.out");
    return at + 0.75;
  }

  _holster(tl, side, at, spinTurns = 1) {
    const gun = this.guns[side];
    if (spinTurns) {
      tl.add(() => this._sound("gunSpin", 0.7), at);
      tl.to(gun, { spin: `+=${spinTurns * TAU}`, duration: 0.42 * spinTurns, ease: "power1.inOut", onComplete: () => { gun.spin = 0; } }, at);
      at += 0.42 * spinTurns - 0.15;
    }
    this._aim(tl, side, { yaw: side === "R" ? -0.1 : 0.1, pitch: -1.45, roll: 0 }, 0.3, at);
    this._reach(tl, side, () => this._holsterGrip(side), 0.34, at, "power2.inOut");
    tl.add(() => { this._set(gun, "holster", 0.14); gun.spin = 0; this._sound("gunCatch", 0.55, { rate: 0.9 }); gsap.to(gun, { held: 0, duration: 0.2 }); }, at + 0.34);
    this._ik(tl, side, 0, 0.35, at + 0.42);
    return at + 0.8;
  }

  _spin(tl, side, turns, dur, at) {
    const gun = this.guns[side];
    tl.add(() => this._sound("gunSpin", 0.8, { rate: 0.9 + Math.random() * 0.2 }), at);
    tl.to(gun, { spin: `+=${turns * TAU}`, duration: dur, ease: "power1.inOut", onComplete: () => {
      if (Math.abs(Math.round(gun.spin / TAU) * TAU - gun.spin) < 0.01) gun.spin = 0;      // whole turns: back to zero
    } }, at);
  }

  /** Fire: flash, light, recoil, slide cycle, brass, smoke, report. */
  _fire(tl, side, at) {
    const gun = this.guns[side];
    tl.add(() => {
      const m = gun.obj.localToWorld(gun.muzzle.clone());
      const dir = new THREE.Vector3(1, 0, 0).applyQuaternion(gun.obj.getWorldQuaternion(this._q));
      this.fx.position.copy(m); this.fx.quaternion.copy(this._q);
      this.fx.rotateX(Math.random() * TAU);
      this.fxFront.material.rotation = Math.random() * TAU;
      this.flash = 1; this.flashPos.copy(m).addScaledVector(dir, 0.15);
      this.world.particles.muzzleSmoke(m, dir, 1);
      this.world.particles.sparks(m.clone().addScaledVector(dir, 0.05), 6, 2.2);
      this._sound("gunshot", 1);
      gsap.fromTo(gun, { recoil: 0 }, { recoil: 1, duration: 0.035, ease: "power2.out", onComplete: () => gsap.to(gun, { recoil: 0, duration: 0.3, ease: "power2.out" }) });
      gsap.fromTo(gun, { slide: 0 }, { slide: 1, duration: 0.03, ease: "none", onComplete: () => {
        this._eject(gun, false);
        gsap.to(gun, { slide: 0, duration: 0.05, ease: "power2.in" });
      } });
      // a curl of smoke keeps leaving the hot muzzle for a moment
      let n = 0; const curl = () => { if (n++ > 10) return; this.world.particles.wisp(gun.obj.localToWorld(gun.muzzle.clone()), 0.05, 0.7); gsap.delayedCall(0.08, curl); };
      gsap.delayedCall(0.15, curl);
    }, at);
  }

  // A: rack & catch ----------------------------------------------------------------------------------------------
  _rackCatch(tl, t0) {
    const R = this.guns.R, Lg = this.guns.L;
    let at = t0;
    // right gun out, canted so its port faces up and in
    at = this._draw(tl, "R", at, { t: { x: -0.1, y: 1.24, z: 0.36 }, aim: { yaw: 0.35, pitch: 0.12, roll: -1.1 } });
    // left hand over the top: grips the rear of the slide
    const slideRear = (back = 0) => {
      const w = R.obj.localToWorld(new THREE.Vector3(-0.05 - back, 0.085, -0.01));
      return this.pilot.root.worldToLocal(w);
    };
    this._ik(tl, "L", 1, 0.25, at - 0.35);
    this._reach(tl, "L", () => slideRear(0), 0.4, at - 0.3, "power2.out");
    // rack: pull it back, the live round pops out of the port, let it fly home
    const rack = at + 0.18;
    this._reach(tl, "L", () => slideRear(0.06), 0.1, rack, "power2.in");
    tl.to(R, { slide: 1, duration: 0.1, ease: "power2.in" }, rack);
    tl.add(() => this._sound("slideRack", 0.9, { offset: 0.42 }), rack - 0.02);
    let round = null;
    const UPV = 3.5, FLIGHT = 0.73;              // up 3.5 m/s: ~0.62 m high, back to the port's height after 0.73 s
    const CATCH = new THREE.Vector3(0.0, 1.27, 0.44);   // where the left gun's port will be (root space)
    tl.add(() => {
      // straight up, drifting over to where the left gun will catch it
      const p0 = this.pilot.root.worldToLocal(R.obj.localToWorld(R.port.clone()));
      const v = new THREE.Vector3((CATCH.x - p0.x) / FLIGHT, UPV, (CATCH.z - p0.z) / FLIGHT)
        .applyQuaternion(this.pilot.root.getWorldQuaternion(this._q));
      round = this._eject(R, true, v);
      round.w.set(0, 0, 14);
    }, rack + 0.1);
    tl.to(R, { slide: 0, duration: 0.05, ease: "power3.in" }, rack + 0.12);
    // the right gun clears out of the way, upright again
    this._reach(tl, "R", { x: -0.25, y: 1.22, z: 0.34 }, 0.35, rack + 0.2, "power2.out");
    this._aim(tl, "R", { yaw: -0.12, pitch: -0.05, roll: 0 }, 0.35, rack + 0.2, "power2.out");
    // left hand drops to its holster, draws the left gun with its slide locked open, swings it under the round
    const catchT = rack + 0.1 + FLIGHT;
    tl.add(() => { Lg.slide = 1; Lg.chambered = false; }, rack + 0.2);
    this._reach(tl, "L", () => this._holsterGrip("L"), 0.24, rack + 0.12, "power2.in");
    tl.add(() => {
      Lg.aim.yaw = 0.1; Lg.aim.pitch = -1.45; Lg.aim.roll = 0;
      this._set(Lg, "hand", 0.12); gsap.to(Lg, { held: 1, duration: 0.1 });
    }, rack + 0.36);
    // the catch: the open port up, right under the falling round
    this._reach(tl, "L", { x: 0.05, y: 1.2, z: 0.42 }, 0.34, rack + 0.38, "power3.out");
    this._aim(tl, "L", { yaw: -0.15, pitch: 0.08, roll: -1.45 }, 0.32, rack + 0.4, "power3.out");
    tl.add(() => {
      if (!round) return;
      round.home = { gun: Lg, t0: round.age, dur: 0.16, p0: round.o.position.clone(), done: () => {
        this._sound("gunCatch", 0.8, { rate: 1.4 });
        Lg.chambered = true;
      } };
    }, catchT - 0.16);
    // slide release: it slams home on the caught round
    tl.to(Lg, { slide: 0, duration: 0.05, ease: "power3.in" }, catchT + 0.16);
    tl.add(() => this._sound("slideRack", 0.9, { offset: 0.6, rate: 1.1 }), catchT + 0.15);
    // flourish: both upright, a spin of the left gun, presented, then spun into the holsters
    at = catchT + 0.35;
    this._aim(tl, "R", { yaw: -0.12, pitch: 0.05, roll: 0 }, 0.35, at);
    this._aim(tl, "L", { yaw: 0.12, pitch: 0.05, roll: 0 }, 0.35, at);       // port back to the side
    this._reach(tl, "R", { x: -0.22, y: 1.28, z: 0.42 }, 0.4, at, "power2.out");
    this._reach(tl, "L", { x: 0.22, y: 1.28, z: 0.42 }, 0.4, at, "power2.out");
    this._spin(tl, "L", 1, 0.45, at + 0.15);
    at += 1.1;
    const end1 = this._holster(tl, "R", at, 1);
    const end2 = this._holster(tl, "L", at + 0.06, 1);
    return Math.max(end1, end2);
  }

  // B: toss & fire -------------------------------------------------------------------------------------------------
  _tossFire(tl, t0) {
    const R = this.guns.R, Lg = this.guns.L;
    let at = t0;
    this._draw(tl, "R", at, { t: { x: -0.2, y: 1.2, z: 0.32 }, aim: { yaw: -0.08, pitch: -0.1, roll: 0 } });
    at = this._draw(tl, "L", at + 0.05, { t: { x: 0.2, y: 1.2, z: 0.32 }, aim: { yaw: 0.08, pitch: -0.1, roll: 0 } });
    // the right gun spins once round the trigger finger
    this._spin(tl, "R", 1, 0.42, at + 0.05);
    at += 0.55;
    // toss the left: a flick up, released spinning
    this._reach(tl, "L", { x: 0.18, y: 1.34, z: 0.34 }, 0.12, at, "power2.in");
    const rel = at + 0.12, flight = 0.78;        // up 3.7 m/s: ~0.7 m high, back to the hand 8 cm under the release
    let tossTo = null;
    tl.add(() => {
      const p0 = Lg.obj.position.clone();
      const q0 = Lg.obj.quaternion.clone();
      const v0 = new THREE.Vector3(0, 3.7, 0).add(new THREE.Vector3(-0.05, 0, 0.02).applyQuaternion(this.pilot.root.getWorldQuaternion(this._q)));
      Lg.air = { p0, q0, v0, t: 0, w: -2 * TAU / flight };            // two forward flips
      this._set(Lg, "air", 0);
      gsap.to(Lg, { held: 0, duration: 0.1 });
      this._sound("gunSpin", 0.9, { rate: 0.8 });
      // where it comes down (root space): the hand waits there
      const p1 = p0.clone().addScaledVector(v0, flight).addScaledVector(UP, -0.5 * G * flight * flight);
      p1.add(Lg.grip.clone().add(new THREE.Vector3(0, 0, -PALM)).applyQuaternion(q0));   // two whole flips: same attitude
      tossTo = this.pilot.root.worldToLocal(p1);
    }, rel);
    // fire the right while it is up
    this._reach(tl, "R", { x: -0.14, y: 1.37, z: 0.48 }, 0.2, rel, "power2.out");
    this._aim(tl, "R", { yaw: 0.03, pitch: 0.04, roll: 0 }, 0.2, rel, "power2.out");
    this._fire(tl, "R", rel + 0.28);
    // the left hand drops back to meet it (palm where the grip will be)
    this._reach(tl, "L", () => tossTo || { x: 0.2, y: 1.25, z: 0.34 }, 0.3, rel + 0.35, "sine.inOut");
    tl.add(() => {
      // caught: aim taken from how it landed (two flips puts it back upright)
      Lg.aim.yaw = 0.08; Lg.aim.pitch = -0.1; Lg.aim.roll = 0; Lg.spin = 0;
      this._set(Lg, "hand", 0.07); gsap.to(Lg, { held: 1, duration: 0.06 });
      this._sound("gunCatch", 1.0);
    }, rel + flight);
    // snap-rack on the catch: a hard flick down racks the slide, a casing jumps out, cocked
    const sr = rel + flight + 0.12;
    this._reach(tl, "L", { x: 0.2, y: 1.12, z: 0.36 }, 0.09, sr, "power3.in");
    tl.to(Lg, { slide: 1, duration: 0.06, ease: "power2.in" }, sr + 0.02);
    tl.add(() => { this._eject(Lg, true); this._sound("slideRack", 0.9, { offset: 0.42 }); }, sr + 0.08);
    tl.to(Lg, { slide: 0, duration: 0.05, ease: "power3.in" }, sr + 0.1);
    // and fire it
    this._reach(tl, "L", { x: 0.14, y: 1.37, z: 0.48 }, 0.24, sr + 0.18, "power2.out");
    this._aim(tl, "L", { yaw: -0.03, pitch: 0.04, roll: 0 }, 0.24, sr + 0.18, "power2.out");
    this._reach(tl, "R", { x: -0.22, y: 1.22, z: 0.36 }, 0.4, sr + 0.1);
    this._aim(tl, "R", { yaw: -0.25, pitch: 0.5, roll: 0 }, 0.4, sr + 0.1);        // right gun up beside the face
    this._fire(tl, "L", sr + 0.666);          // three beats at 140 BPM after the right gun's shot (the trailer cuts on them)
    at = sr + 1.3;
    const end1 = this._holster(tl, "R", at, 1);
    const end2 = this._holster(tl, "L", at + 0.1, 1);
    return Math.max(end1, end2);
  }

  // C: double spin ---------------------------------------------------------------------------------------------------
  _doubleSpin(tl, t0) {
    let at = t0;
    this._draw(tl, "R", at, { t: { x: -0.22, y: 1.18, z: 0.3 }, aim: { yaw: -0.05, pitch: -0.15, roll: 0 } });
    at = this._draw(tl, "L", at, { t: { x: 0.22, y: 1.18, z: 0.3 }, aim: { yaw: 0.05, pitch: -0.15, roll: 0 } });
    // both, two turns back round the trigger fingers
    this._spin(tl, "R", 2, 0.75, at);
    this._spin(tl, "L", 2, 0.75, at + 0.04);
    at += 0.8;
    // cross the arms (right over left), the guns pointing out past each other
    this._reach(tl, "R", { x: 0.07, y: 1.33, z: 0.36 }, 0.4, at, "power2.inOut");
    this._reach(tl, "L", { x: -0.07, y: 1.25, z: 0.3 }, 0.4, at, "power2.inOut");
    this._aim(tl, "R", { yaw: 0.55, pitch: 0.12, roll: -0.5 }, 0.4, at);
    this._aim(tl, "L", { yaw: -0.55, pitch: 0.05, roll: 0.5 }, 0.4, at);
    at += 0.45;
    // one turn forward while crossed
    this._spin(tl, "R", -1, 0.4, at);
    this._spin(tl, "L", -1, 0.4, at + 0.05);
    at += 0.5;
    // uncross and present both, a beat of stillness
    this._reach(tl, "R", { x: -0.25, y: 1.36, z: 0.44 }, 0.35, at, "power3.out");
    this._reach(tl, "L", { x: 0.25, y: 1.36, z: 0.44 }, 0.35, at, "power3.out");
    this._aim(tl, "R", { yaw: -0.16, pitch: 0.02, roll: 0 }, 0.35, at, "power3.out");
    this._aim(tl, "L", { yaw: 0.16, pitch: 0.02, roll: 0 }, 0.35, at, "power3.out");
    at += 0.9;
    const end1 = this._holster(tl, "R", at, 1);
    const end2 = this._holster(tl, "L", at, 1);
    return Math.max(end1, end2);
  }
}
