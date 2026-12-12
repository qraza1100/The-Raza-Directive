import * as THREE from "three";

/* CPU particle systems drawn as soft, textured, rotating sprites (size in metres, per-particle alpha / colour):
   - smoke: cigar wisp, exhaled breath, stub-out puff, tyre smoke, wingtip vapour (normal blending)
   - sparks: lighter strike, ember sparks when the cigar hits the ground and is ground out (additive)
   - ash: dark flecks that drop off the ember
   plus the ambient hangar dust. Counts scale with the quality tier. Colours are linear (the composer tone-maps). */

const VERT = `attribute float size; attribute float alpha; attribute float rot; attribute vec3 color;
uniform float uScale; varying float vAlpha; varying vec3 vColor; varying float vRot;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp( size * uScale / max( -mv.z, 0.05 ), 0.0, 640.0 );
  vAlpha = alpha; vColor = color; vRot = rot;
}`;
const FRAG = `uniform sampler2D uMap; varying float vAlpha; varying vec3 vColor; varying float vRot;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float c = cos( vRot ), s = sin( vRot );
  p = mat2( c, -s, s, c ) * p;
  vec4 t = texture2D( uMap, p + 0.5 );
  float a = t.a * vAlpha;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( vColor * t.rgb, a );
}`;

/** Billowy smoke puff: overlapping soft blobs inside a round falloff, lighter on top. */
function smokeTexture() {
  const S = 128, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 34; i++) {
    const r = S * (0.1 + rnd() * 0.16), a = rnd() * Math.PI * 2, d = rnd() * S * 0.22;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const l = Math.round(200 + 55 * (1 - y / S));
    grd.addColorStop(0, `rgba(${l},${l},${l},${0.16 + rnd() * 0.12})`);
    grd.addColorStop(1, `rgba(${l},${l},${l},0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
  }
  // round mask so no square edges ever show
  g.globalCompositeOperation = "destination-in";
  const m = g.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S / 2);
  m.addColorStop(0, "rgba(0,0,0,1)");
  m.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = m;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

function discTexture() {
  const S = 64, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.35, "rgba(255,255,255,0.6)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

class SoftParticles {
  constructor(scene, max, { additive = false, map }) {
    this.max = max;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3);
    this.rot = new Float32Array(max); this.spin = new Float32Array(max);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.curl = new Float32Array(max);
    this.floor = new Float32Array(max);
    for (let i = 0; i < max; i++) this.p[i * 3 + 1] = -9999;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.p, 3));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1));
    g.setAttribute("alpha", new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute("rot", new THREE.BufferAttribute(this.rot, 1));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uScale: { value: 600 }, uMap: { value: map } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
    // metres -> pixels for whatever camera / lens / render size draws it
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (renderer, _s, camera) => {
      renderer.getDrawingBufferSize(size);
      this.mat.uniforms.uScale.value = size.y / (2 * Math.tan(THREE.MathUtils.degToRad((camera.fov || 50) / 2)));
    };
    scene.add(this.points);
    this.cursor = 0;
    this.awake = false;
  }

  emit(pos, o) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const sp = o.spread || 0, j = i * 3;
    this.p[j] = pos.x + (Math.random() - 0.5) * sp;
    this.p[j + 1] = pos.y + (Math.random() - 0.5) * sp;
    this.p[j + 2] = pos.z + (Math.random() - 0.5) * sp;
    const vel = o.vel || [0, 0, 0], jit = o.jitter || 0;
    this.v[j] = vel[0] + (Math.random() - 0.5) * jit;
    this.v[j + 1] = vel[1] + (Math.random() - 0.5) * jit;
    this.v[j + 2] = vel[2] + (Math.random() - 0.5) * jit;
    const L = o.life * (0.7 + Math.random() * 0.6);
    this.life[i] = L; this.maxLife[i] = L;
    this.s0[i] = o.size0; this.s1[i] = o.size1;
    this.a0[i] = o.alpha;
    const c = o.color || [0.5, 0.5, 0.52];
    this.col[j] = c[0]; this.col[j + 1] = c[1]; this.col[j + 2] = c[2];
    this.grav[i] = o.gravity || 0; this.drag[i] = o.drag || 0; this.curl[i] = o.curl || 0;
    this.floor[i] = o.floor ?? -1e9;
    this.rot[i] = Math.random() * 6.283; this.spin[i] = (Math.random() - 0.5) * (o.spin ?? 0.6);
    this.awake = true;
  }

  update(dt, t) {
    if (!this.awake) return;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const k = 1 - Math.max(this.life[i], 0) / this.maxLife[i];
      const j = i * 3;
      const c = this.curl[i];
      if (c) {
        this.v[j] += Math.sin(t * 1.7 + i * 1.3 + this.p[j + 1] * 2.1) * c * dt;
        this.v[j + 2] += Math.cos(t * 1.3 + i * 0.7 + this.p[j + 1] * 1.7) * c * dt;
      }
      this.v[j + 1] -= this.grav[i] * dt;
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.v[j] *= dr; this.v[j + 1] *= dr; this.v[j + 2] *= dr;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      if (this.p[j + 1] < this.floor[i]) { this.p[j + 1] = this.floor[i]; this.v[j + 1] *= -0.25; this.v[j] *= 0.5; this.v[j + 2] *= 0.5; }
      this.rot[i] += this.spin[i] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - (1 - k) * (1 - k));
      this.alpha[i] = this.a0[i] * Math.min(1, k * 10) * (1 - k);
      if (this.life[i] <= 0) { this.p[j + 1] = -9999; this.alpha[i] = 0; }
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true; a.size.needsUpdate = true; a.alpha.needsUpdate = true;
    a.rot.needsUpdate = true; a.color.needsUpdate = true;
    if (!any) this.awake = false;
  }
}

export class Particles {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    this._t = 0;
    const k = quality.particles;
    this.smoke = new SoftParticles(scene, Math.floor(1100 * k) + 160, { map: smokeTexture() });
    this.sparkSys = new SoftParticles(scene, Math.floor(260 * k) + 60, { additive: true, map: discTexture() });
    this._buildDust();
    this._vapor = [];
    this._wispAcc = 0;
  }

  _buildDust() {
    const n = Math.floor(500 * this.q.particles);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    this._dustBase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 40;
      pos[i * 3 + 1] = Math.random() * 16;
      pos[i * 3 + 2] = -30 + Math.random() * 40;
      this._dustBase[i] = pos[i * 3 + 1];
    }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0xbcc8d0, size: 0.05, transparent: true, opacity: 0.25, depthWrite: false });
    this.dust = new THREE.Points(geo, mat);
    this.dust.visible = false;
    this.scene.add(this.dust);
  }

  setDustVisible(v) { this.dust.visible = v; }

  /** Generic smoke puff (older callers): count, spread (m), rise (m/s). */
  puffSmoke(pos, count = 6, spread = 0.05, rise = 0.4, o = {}) {
    for (let k = 0; k < count; k++) {
      this.smoke.emit(pos, { spread, vel: [0, rise, 0], jitter: o.jitter ?? rise * 0.6, life: o.life ?? 2.6,
        size0: o.size0 ?? Math.max(0.05, spread * 1.5), size1: o.size1 ?? Math.max(0.45, spread * 8), alpha: o.alpha ?? 0.3,
        color: o.color ?? [0.42, 0.43, 0.45], curl: o.curl ?? 0.3, drag: o.drag ?? 0.7 });
    }
  }

  /** Thin rising ribbon of smoke from a lit ember; call every frame while lit. */
  wisp(pos, dt, strength = 1) {
    this._wispAcc += dt * 30 * strength;
    while (this._wispAcc > 1) {
      this._wispAcc -= 1;
      this.smoke.emit(pos, { spread: 0.004, vel: [0, 0.2, 0], jitter: 0.025, life: 2.8, size0: 0.014, size1: 0.2,
        alpha: 0.22 * Math.min(1, strength), color: [0.44, 0.46, 0.5], curl: 0.28, drag: 0.12, spin: 1.2 });
    }
  }

  /** A breath of smoke out of the mouth along `dir` (unit vector). */
  exhale(pos, dir, amount = 1) {
    const n = Math.round(46 * amount);
    for (let k = 0; k < n; k++) {
      const sp = 0.5 + Math.random() * 0.7;
      this.smoke.emit(pos, { spread: 0.025, vel: [dir.x * sp, dir.y * sp + 0.06, dir.z * sp], jitter: 0.22, life: 3.2,
        size0: 0.04, size1: 0.55, alpha: 0.15, color: [0.46, 0.48, 0.52], curl: 0.35, drag: 1.3 });
    }
  }

  /** Flecks of ash dropping off the ember. */
  ash(pos, count = 2, floor = 0.01) {
    for (let k = 0; k < count; k++) {
      this.smoke.emit(pos, { spread: 0.008, vel: [0, 0.04, 0], jitter: 0.1, life: 1.8, size0: 0.009, size1: 0.007,
        alpha: 1.0, color: [0.07, 0.07, 0.07], gravity: 2.2, drag: 1.4, floor });
      if (Math.random() < 0.35) {
        this.sparkSys.emit(pos, { spread: 0.006, vel: [0, 0.05, 0], jitter: 0.12, life: 0.7, size0: 0.008, size1: 0.003,
          alpha: 1, color: [4.0, 1.5, 0.35], gravity: 1.6, drag: 1.2, floor });
      }
    }
  }

  /** Hot sparks: lighter strike, stubbing the cigar out. */
  sparks(pos, count = 12, speed = 1.5, floor = 0.01) {
    for (let k = 0; k < count; k++) {
      this.sparkSys.emit(pos, { spread: 0.01, vel: [0, speed * 0.45, 0], jitter: speed * 1.8, life: 0.55, size0: 0.022, size1: 0.006,
        alpha: 1.0, color: [4.2, 1.7, 0.45], gravity: 5.5, drag: 0.9, floor });
    }
  }

  /** Gun smoke: a quick puff out of the muzzle along `dir`, then a lazy curl upward. */
  muzzleSmoke(pos, dir, amount = 1) {
    for (let k = 0; k < Math.round(9 * amount); k++) {
      const sp = 0.5 + Math.random() * 1.4;
      this.smoke.emit(pos, { spread: 0.015, vel: [dir.x * sp, dir.y * sp + 0.12, dir.z * sp], jitter: 0.2, life: 1.2,
        size0: 0.025, size1: 0.24, alpha: 0.22, color: [0.55, 0.55, 0.57], curl: 0.45, drag: 3.2 });
    }
  }

  /** Grey-white tyre smoke at touchdown and under hard braking, blown back along `back`. */
  tyreSmoke(pos, count = 24, back = new THREE.Vector3(), strength = 1) {
    for (let k = 0; k < count; k++) {
      this.smoke.emit(pos, { spread: 0.5, vel: [back.x * 9, 0.7, back.z * 9], jitter: 2.0, life: 2.8, size0: 0.6, size1: 6.5,
        alpha: 0.38 * strength, color: [0.62, 0.6, 0.58], curl: 0.7, drag: 1.4, spin: 0.4 });
    }
  }

  setVaporSource(vec) { this._vapor = vec ? [vec.clone()] : []; }
  /** Wingtip / high-G vapour: world positions, re-sent every frame by the flight callback. */
  setVaporSources(list, strength = 1) { this._vapor = (list || []).map((v) => v.clone()); this._vaporK = strength; }

  update(dt) {
    this._t += dt;
    if (this.dust.visible) {
      const p = this.dust.geometry.attributes.position.array;
      for (let i = 0; i < this._dustBase.length; i++) {
        p[i * 3 + 1] = this._dustBase[i] + Math.sin(this._t * 0.4 + i) * 0.4;
        p[i * 3] += Math.sin(this._t * 0.2 + i) * 0.002;
      }
      this.dust.geometry.attributes.position.needsUpdate = true;
    }
    const vk = this._vaporK ?? 1;
    for (const src of this._vapor) {
      for (let k = 0; k < 2; k++) {
        this.smoke.emit(src, { spread: 0.2, vel: [0, 0.1, 0], jitter: 0.3, life: 0.9, size0: 0.25, size1: 1.4, alpha: 0.26 * vk,
          color: [0.85, 0.86, 0.88], curl: 0.2, drag: 0.4 });
      }
    }
    this.smoke.update(dt, this._t);
    this.sparkSys.update(dt, this._t);
  }
}
