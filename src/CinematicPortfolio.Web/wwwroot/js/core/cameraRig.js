import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/* CameraRig separates the *director's intent* from the *rendered camera*.
   The director sets target position / look-at (optionally via GSAP tweening the
   .desired vectors); the rig critically-damps the actual camera toward them for
   smooth, motion-sickness-free movement. In "explore" mode it hands control to
   OrbitControls so the user can freely inspect the scene. */
export class CameraRig {
  constructor(camera, domElement) {
    this.camera = camera;
    this.desired = new THREE.Vector3().copy(camera.position);
    this.desiredLook = new THREE.Vector3(0, 4, 0);
    this._look = new THREE.Vector3().copy(this.desiredLook);
    this.smoothing = 3.2;         // higher = snappier
    this.lookSmoothing = 3.6;
    this.mode = "director";       // 'director' | 'explore'
    this.shake = 0;               // afterburner / impact shake amount
    this._shakeV = new THREE.Vector3();
    // cinematography: zoom (fov), banking roll, smooth handheld drift, rigid lock for chase/tracking shots
    this.baseFov = camera.fov;
    this.fov = camera.fov;
    this.roll = 0;
    this.handheld = 0;
    this._t = 0;
    this._locked = false;
    this._hh = new THREE.Vector3();
    this._base = new THREE.Vector3().copy(camera.position);   // smoothed position; handheld and shake ride on top

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 19;                // stay inside the hangar walls (x = ±22 around the target)
    this.controls.minPolarAngle = 0.7;             // and under the roof trusses
    this.controls.maxPolarAngle = Math.PI * 0.495; // stay above the floor
    this.controls.autoRotate = false;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.enabled = false;
    this.controls.enablePan = false;
  }

  /** Director sets an instantaneous goal (usually GSAP tweens these vectors). */
  setDesired(px, py, pz, lx, ly, lz) {
    this.desired.set(px, py, pz);
    if (lx != null) this.desiredLook.set(lx, ly, lz);
  }

  /** Snap immediately (used at scene cuts under the black curtain). */
  snapTo(px, py, pz, lx, ly, lz) {
    this._base.set(px, py, pz);
    this.desired.set(px, py, pz);
    if (lx != null) { this.desiredLook.set(lx, ly, lz); this._look.set(lx, ly, lz); }
    this._apply(0);
  }

  /** Bolt the camera to a moving subject (chase / parallel tracking): no smoothing lag. Scene callbacks run after
      the rig's own update, so the camera is placed and aimed right here. */
  lock(pos, look) {
    this._base.copy(pos); this.desired.copy(pos);
    this.desiredLook.copy(look); this._look.copy(look);
    this._locked = true;
    this._apply(0);
  }

  /** Back to the default lens and feel (scene starts, explore mode). */
  resetLens() {
    this.fov = this.baseFov; this.roll = 0; this.handheld = 0;
    this.smoothing = 3.2; this.lookSmoothing = 3.6;
    this.camera.fov = this.baseFov; this.camera.updateProjectionMatrix();
  }

  enterExplore(target) {
    this.resetLens();
    this.mode = "explore";
    this.controls.enabled = true;
    this.controls.autoRotate = true;
    if (target) this.controls.target.copy(target);
    this.controls.update();
  }

  enterDirector() {
    this.mode = "director";
    this._base.copy(this.camera.position);
    this.controls.enabled = false;
    this.controls.autoRotate = false;
  }

  addShake(amount) { this.shake = Math.min(1.2, this.shake + amount); }

  update(dt) {
    if (this.mode === "explore") {
      this.controls.update();
      this._base.copy(this.camera.position);
      return;
    }
    this._t += dt;
    // Critically damped follow (frame-rate independent); a locked frame has already placed the camera
    if (!this._locked) {
      const a = 1 - Math.exp(-this.smoothing * dt);
      const la = 1 - Math.exp(-this.lookSmoothing * dt);
      this._base.lerp(this.desired, a);
      this._look.lerp(this.desiredLook, la);
    }
    this._locked = false;
    this.shake *= Math.exp(-6 * dt);
    this._apply(dt);
  }

  _apply() {
    const cam = this.camera;
    if (Math.abs(cam.fov - this.fov) > 1e-3) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    cam.position.copy(this._base);
    if (this.handheld > 0) {
      const t = this._t, h = this.handheld;
      this._hh.set(Math.sin(t * 1.7) * 0.6 + Math.sin(t * 4.1) * 0.25, Math.sin(t * 2.3 + 1) * 0.45 + Math.sin(t * 5.3) * 0.15, Math.sin(t * 1.3 + 2) * 0.3).multiplyScalar(h);
      cam.position.add(this._hh);
    }
    if (this.shake > 0.0005) {
      const s = this.shake;
      this._shakeV.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s * 0.4);
      cam.position.add(this._shakeV);
    }
    cam.lookAt(this._look);
    if (this.roll) cam.rotateZ(this.roll);
  }
}
