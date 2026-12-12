import * as THREE from "three";
import { loadGLTF } from "../assets/loaders.js";

/* The valley's autumn birches (tools/blender/tree_build.py): three variants, each in two levels of detail.
   - Every tree is drawn as a 54-triangle distance version; the nearest ones in front of the camera are swapped
     for the full 4k-triangle tree (re-picked a few times a second), so the whole forest is ~12 draw calls.
   - One vertex shader moves them all: wind sway that grows with height, leaf and twig flutter (vertex colour R =
     distance from the trunk), and the jet's wake: a moving trail of samples behind the aircraft that shoves the
     crowns along its track and lets them swing back. */

const HI_RANGE = 160, HI_CAP = 95, WAKE_N = 10;

export class Forest {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    this.uniforms = {
      uTime: { value: 0 },
      uWind: { value: new THREE.Vector2(0.75, 0.35) },          // metres of crown sway, direction xz
      uWake: { value: Array.from({ length: WAKE_N }, () => new THREE.Vector4(0, -9999, 0, 99)) },
      uWakeDir: { value: Array.from({ length: WAKE_N }, () => new THREE.Vector3(0, 0, 0)) },
      uWakeOn: { value: 0 },
    };
    this._wake = [];
    this._wakeAcc = 0;
    this._lodAcc = 1;
  }

  async load(url, points) {
    const g = await loadGLTF(url);
    const byName = {};
    g.scene.traverse((o) => { if (o.name) byName[o.name] = o; });
    const parts = (root) => {
      const out = [];
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        if (!o.isMesh) return;
        const geo = o.geometry.clone();
        geo.applyMatrix4(new THREE.Matrix4().makeTranslation(-root.position.x, -root.position.y, -root.position.z).multiply(o.matrixWorld));
        if (geo.getAttribute("color")) { geo.setAttribute("flex", geo.getAttribute("color")); geo.deleteAttribute("color"); }
        out.push({ geo, mat: this._material(o.material) });
      });
      return out;
    };
    this.points = points;
    const N = points.length;
    this.variant = new Uint8Array(N);
    this.mats = [];                       // per tree: its full transform
    this.tints = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    points.forEach(([x, y, z, yaw, sc], i) => {
      this.variant[i] = (i * 2654435761 >>> 0) % 3;
      q.setFromAxisAngle(up, yaw);
      s.setScalar(sc * 0.95);
      p.set(x, y - 0.3, z);
      this.mats.push(new THREE.Matrix4().compose(p, q, s));
      const h = ((i * 40503) % 1000) / 1000;
      this.tints.push(new THREE.Color().setRGB(0.88 + 0.22 * h, 0.82 + 0.25 * ((h * 7) % 1), 0.75 + 0.2 * ((h * 13) % 1)));
    });
    this.hi = []; this.lo = []; this.hidden = [[], [], []];
    this.loIndex = [[], [], []];          // per variant: tree indices in its lo mesh order
    for (let v = 0; v < 3; v++) {
      const hiParts = parts(byName["Birch" + v]), loParts = parts(byName["BirchLo" + v]);
      const ids = [];
      for (let i = 0; i < N; i++) if (this.variant[i] === v) ids.push(i);
      this.loIndex[v] = ids;
      this.lo.push(loParts.map(({ geo, mat }) => {
        const im = new THREE.InstancedMesh(geo, mat, Math.max(1, ids.length));
        ids.forEach((ti, k) => { im.setMatrixAt(k, this.mats[ti]); if (mat.userData.leaves) im.setColorAt(k, this.tints[ti]); });
        im.count = ids.length;
        im.instanceMatrix.needsUpdate = true;
        im.frustumCulled = false;
        this.scene.add(im);
        return im;
      }));
      this.hi.push(hiParts.map(({ geo, mat }) => {
        const im = new THREE.InstancedMesh(geo, mat, HI_CAP);
        im.count = 0;
        im.frustumCulled = false;
        if (mat.userData.leaves) for (let k = 0; k < HI_CAP; k++) im.setColorAt(k, this.tints[0]);
        this.scene.add(im);
        return im;
      }));
      this.loPos = this.loPos || [];
    }
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._lodIdx = new Map();             // tree index -> position in its variant's lo mesh
    this.loIndex.forEach((ids) => ids.forEach((ti, k) => this._lodIdx.set(ti, k)));
    return this;
  }

  /** Clone the GLB material once per kind (bark / leaves) and patch it with the wind + wake shader. */
  _material(src) {
    this._matCache = this._matCache || new Map();
    if (this._matCache.has(src)) return this._matCache.get(src);
    const leaves = /leaf|leaves/i.test(src.name) || !!src.alphaMap || (src.map && src.transparent);
    const mat = new THREE.MeshStandardMaterial({
      map: src.map, roughness: leaves ? 0.72 : 0.85, metalness: 0,
      side: leaves ? THREE.DoubleSide : THREE.FrontSide,
      alphaTest: leaves ? 0.5 : 0, transparent: false,
    });
    if (mat.map) { mat.map.colorSpace = THREE.SRGBColorSpace; mat.map.anisotropy = this.q.anisotropy; }
    mat.userData.leaves = leaves;
    const U = this.uniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>
attribute vec4 flex;
uniform float uTime, uWakeOn; uniform vec2 uWind; uniform vec4 uWake[${WAKE_N}]; uniform vec3 uWakeDir[${WAKE_N}];`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec3 ip = instanceMatrix[3].xyz; mat3 im3 = mat3( instanceMatrix );
  #else
    vec3 ip = vec3( 0.0 ); mat3 im3 = mat3( 1.0 );
  #endif
  float hh = clamp( position.y / 13.0, 0.0, 1.0 ), bend = hh * hh, fx = flex.r;
  float ph = dot( ip.xz, vec2( 0.131, 0.173 ) );
  float sway = sin( uTime * 1.25 + ph ) * 0.65 + sin( uTime * 2.9 + ph * 1.7 ) * 0.22;
  vec3 disp = vec3( uWind.x, 0.0, uWind.y ) * ( 0.45 + 0.55 * sway ) * bend;
  disp += vec3( sin( uTime * 6.3 + position.x * 3.1 + ph ), 0.4 * sin( uTime * 7.7 + position.z * 2.9 ),
                cos( uTime * 5.4 + position.y * 2.3 + ph ) ) * ( 0.06 * fx );
  if ( uWakeOn > 0.5 ) {
    for ( int i = 0; i < ${WAKE_N}; i ++ ) {
      float st = uWakeDir[ i ].z;
      if ( st <= 0.0 ) continue;
      vec3 rel = ip + vec3( 0.0, 7.0, 0.0 ) - uWake[ i ].xyz;
      float f = st * exp( -dot( rel, rel ) / 2600.0 );
      float a = uWake[ i ].w;
      float env = ( 1.0 - exp( -a * 9.0 ) ) * exp( -a * 0.75 ) * cos( a * 3.1 );
      vec2 push = uWakeDir[ i ].xy * 0.85 + normalize( rel.xz + vec2( 1e-4 ) ) * 0.45;
      disp.xz += push * ( f * env * bend * 3.4 );
      disp.y -= f * env * bend * 0.5 * fx;
      disp += vec3( sin( uTime * 17.0 + position.y * 4.0 ), 0.0, cos( uTime * 15.0 + position.x * 4.0 ) ) * ( f * abs( env ) * 0.12 * fx );
    }
  }
  transformed += inverse( im3 ) * disp;
}`);
    };
    mat.customProgramCacheKey = () => "forest-" + (leaves ? "L" : "B");
    this._matCache.set(src, mat);
    return mat;
  }

  /** Per frame: the wind clock, the jet's wake trail, and (5x a second) which trees get the full model. */
  update(dt, camera, jet) {
    const U = this.uniforms;
    U.uTime.value += dt;
    this._updateWake(dt, jet);
    this._lodAcc += dt;
    if (this._lodAcc > 0.2 && this.points) { this._lodAcc = 0; this._pickNear(camera); }
  }

  _updateWake(dt, jet) {
    const U = this.uniforms;
    for (const w of this._wake) w.age += dt;
    this._wakeAcc += dt;
    if (jet && this._wakeAcc > 0.22) {
      this._wakeAcc = 0;
      const p = jet.group.position, prev = this._jetPrev || (this._jetPrev = p.clone());
      const v = this._jv || (this._jv = new THREE.Vector3());
      v.subVectors(p, prev).divideScalar(0.22);
      prev.copy(p);
      const speed = Math.hypot(v.x, v.z);
      // a fast, low jet stirs the trees: full effect under ~40 m, none above ~160 m
      const st = THREE.MathUtils.clamp(speed / 160, 0, 1.3) * (1 - THREE.MathUtils.smoothstep(p.y, 40, 160)) * ((jet._engine ?? 1) > 0.5 ? 1 : 0);
      if (st > 0.02 && speed < 600) {
        this._wake.push({ pos: p.clone(), dir: new THREE.Vector2(v.x / speed, v.z / speed), st, age: 0 });
        if (this._wake.length > WAKE_N) this._wake.shift();
      }
    }
    while (this._wake.length && this._wake[0].age > 7) this._wake.shift();
    let on = 0;
    for (let i = 0; i < WAKE_N; i++) {
      const w = this._wake[i];
      if (w) { U.uWake.value[i].set(w.pos.x, w.pos.y, w.pos.z, w.age); U.uWakeDir.value[i].set(w.dir.x, w.dir.y, w.st); on = 1; }
      else U.uWakeDir.value[i].z = 0;
    }
    U.uWakeOn.value = on;
  }

  _pickNear(camera) {
    const cp = camera.position, fwd = this._f || (this._f = new THREE.Vector3());
    camera.getWorldDirection(fwd);
    const pick = [[], [], []];
    const pts = this.points, R2 = HI_RANGE * HI_RANGE;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i][0] - cp.x, dz = pts[i][2] - cp.z, d2 = dx * dx + dz * dz;
      if (d2 > R2) continue;
      if (d2 > 400 && (dx * fwd.x + dz * fwd.z) < -0.25 * Math.sqrt(d2)) continue;   // behind the camera
      pick[this.variant[i]].push([d2, i]);
    }
    for (let v = 0; v < 3; v++) {
      const near = pick[v].sort((a, b) => a[0] - b[0]).slice(0, HI_CAP).map((e) => e[1]);
      // restore the trees that left the near set, hide the ones that joined it, in the distance meshes
      const loMeshes = this.lo[v], was = new Set(this.hidden[v]), now = new Set(near);
      for (const ti of was) if (!now.has(ti)) loMeshes.forEach((im) => im.setMatrixAt(this._lodIdx.get(ti), this.mats[ti]));
      for (const ti of now) if (!was.has(ti)) loMeshes.forEach((im) => im.setMatrixAt(this._lodIdx.get(ti), this._zero));
      loMeshes.forEach((im) => { im.instanceMatrix.needsUpdate = true; });
      this.hidden[v] = near;
      this.hi[v].forEach((im) => {
        near.forEach((ti, k) => { im.setMatrixAt(k, this.mats[ti]); if (im.instanceColor) im.setColorAt(k, this.tints[ti]); });
        im.count = near.length;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      });
    }
  }
}
