import * as THREE from "three";

/* Flight along a spline at constant speed, with the bank a real aircraft would hold in each turn
   (tan(bank) = v^2 * curvature / g) and an optional barrel roll on top. The jet's body space is nose +X,
   up +Y, right +Z. */

const G = 9.81;
const UP = new THREE.Vector3(0, 1, 0);
const M = new THREE.Matrix4();

export class FlightPath {
  constructor(points, speed = 180) {
    this.curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "centripetal");
    this.curve.arcLengthDivisions = 600;
    this.length = this.curve.getLength();
    this.speed = speed;
    this._ta = new THREE.Vector3(); this._tb = new THREE.Vector3();
  }

  /** Turn rate (rad per metre, positive = turning right) at distance s, averaged over a window. */
  curvature(s) {
    let k = 0;
    for (const o of [-80, -40, 0, 40, 80]) {
      const w = 30;
      this.curve.getTangentAt(this._u(s + o - w), this._ta);
      this.curve.getTangentAt(this._u(s + o + w), this._tb);
      k += -(this._ta.z * this._tb.x - this._ta.x * this._tb.z) / (2 * w);
    }
    return k / 5;
  }

  _u(s) { return THREE.MathUtils.clamp(s / this.length, 0, 1); }

  /** Pose at distance s (metres along the path). Fills `f`: pos, fwd, right0/up0 (unbanked), up/right (banked), bank. */
  frame(s, f, bankScale = 0.9) {
    f.pos = f.pos || new THREE.Vector3(); f.fwd = f.fwd || new THREE.Vector3();
    f.right0 = f.right0 || new THREE.Vector3(); f.up0 = f.up0 || new THREE.Vector3();
    f.up = f.up || new THREE.Vector3(); f.right = f.right || new THREE.Vector3();
    const u = this._u(s);
    this.curve.getPointAt(u, f.pos);
    this.curve.getTangentAt(u, f.fwd);
    if (s > this.length) f.pos.addScaledVector(f.fwd, s - this.length);   // run on straight past the end
    if (s < 0) f.pos.addScaledVector(f.fwd, s);
    f.right0.crossVectors(f.fwd, UP).normalize();
    f.up0.crossVectors(f.right0, f.fwd).normalize();
    const v = this.speed;
    f.bank = THREE.MathUtils.clamp(Math.atan((v * v * this.curvature(s)) / G) * bankScale, -1.25, 1.25);
    const c = Math.cos(f.bank), sn = Math.sin(f.bank);
    f.up.copy(f.up0).multiplyScalar(c).addScaledVector(f.right0, sn);
    f.right.copy(f.right0).multiplyScalar(c).addScaledVector(f.up0, -sn);
    return f;
  }
}

/** Put the jet on a frame. `roll` (rad) is an extra barrel roll about the nose with the helix radius `radius`. */
export function placeJet(jet, f, roll = 0, radius = 0) {
  const p = jet.group.position.copy(f.pos);
  if (roll && radius) {
    // the jet circles the flight line with its lift vector toward the centre: up (1 - cos), left sin
    p.addScaledVector(f.up, radius * (1 - Math.cos(roll))).addScaledVector(f.right, -radius * Math.sin(roll));
  }
  M.makeBasis(f.fwd, f.up, f.right);
  jet.group.quaternion.setFromRotationMatrix(M);
  jet.body.rotation.x = roll;
}

/** Critically damped follow of a point (camera aim with a little lag). */
export class Lag {
  constructor() { this.v = new THREE.Vector3(); this.ok = false; }
  to(target, rate, dt) {
    if (!this.ok || dt <= 0) { this.v.copy(target); this.ok = true; return this.v; }
    this.v.lerp(target, 1 - Math.exp(-rate * dt));
    return this.v;
  }
  reset() { this.ok = false; }
}

export const smooth = (a, b, x) => THREE.MathUtils.smootherstep(x, a, b);
export const mix = (a, b, t) => a + (b - a) * t;
