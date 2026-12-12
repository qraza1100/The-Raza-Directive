import * as THREE from "three";
import { ENV } from "../assets/manifest.js";
import { assetExists, loadGLTF } from "../assets/loaders.js";

/* The base perimeter (tools/blender/perimeter_build.py + perimeter_layout.py): a 2.4 m chain-link fence on
   galvanised posts every 3 m round the airfield, Y outriggers with three barbed strands a side and a razor coil in
   the V, guard towers with sweeping searchlights, and the west gate (boom barrier, booth, warning sign) where the
   road comes in. Posts and their parts are instanced; the mesh is one strip with a mipmapped wire texture (it fades
   to a faint veil at range instead of shimmering); the wires are line segments. ~12 draw calls in all. */

const PANEL = 2.42;            // chain-link height above the ground
const ARM = { y0: 2.55, y1: 3.08, reach: 0.5 };

function chainTexture(aniso) {
  const N = 128, c = document.createElement("canvas"); c.width = c.height = N;
  const g = c.getContext("2d");
  g.clearRect(0, 0, N, N);
  g.strokeStyle = "rgba(196,200,204,1)"; g.lineWidth = 3.2; g.lineCap = "round";
  // one diamond of the weave per tile: two zig-zag wires
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(N / 2, N / 2); g.lineTo(0, N);
  g.moveTo(N, 0); g.lineTo(N / 2, N / 2); g.lineTo(N, N);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso || 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Perimeter {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    this.lights = [];
    this._t = 0;
  }

  async load() {
    if (!ENV.perimeter || !(await assetExists(ENV.perimeter)) || !(await assetExists(ENV.perimeterLayout))) return false;
    const [g, L] = await Promise.all([loadGLTF(ENV.perimeter), fetch(ENV.perimeterLayout).then((r) => r.json())]);
    const protos = {};
    g.scene.children.forEach((r) => { protos[r.name] = r; });
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = this.q.shadows; o.receiveShadow = this.q.shadows;
      [].concat(o.material).forEach((m) => { if ("envMapIntensity" in m) m.envMapIntensity = 0.45; });
    });
    this.group = new THREE.Group();
    this.group.name = "Perimeter";

    // ---- posts: every mesh of the FencePost prototype becomes one InstancedMesh -------------------------------------
    const posts = [];
    for (const run of L.runs) {
      for (let i = 0; i < run.length; i++) {
        const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)];
        posts.push({ x: run[i][0], z: run[i][1], h: run[i][2], yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]) });
      }
    }
    const proto = protos.FencePost;
    proto.updateMatrixWorld(true);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
    proto.traverse((o) => {
      if (!o.isMesh) return;
      const im = new THREE.InstancedMesh(o.geometry, o.material, posts.length);
      const local = o.matrixWorld.clone();
      posts.forEach((p, i) => {
        M.compose(P.set(p.x, p.h, p.z), Q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw), S).multiply(local);
        im.setMatrixAt(i, M);
      });
      im.castShadow = false; im.receiveShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    });

    // ---- chain-link strip, top rail, wires ----------------------------------------------------------------------------
    const pos = [], uv = [], idx = [];
    const lines = [];
    const coil = [];
    for (const run of L.runs) {
      let u = 0;
      for (let i = 0; i < run.length; i++) {
        const [x, z, h] = run[i];
        if (i > 0) u += Math.hypot(x - run[i - 1][0], z - run[i - 1][1]);
        const base = pos.length / 3;
        pos.push(x, h + 0.04, z, x, h + PANEL, z);
        uv.push(u / 0.6, 0, u / 0.6, PANEL / 0.6);
        if (i > 0) idx.push(base - 2, base, base - 1, base - 1, base, base + 1);
        if (i === 0) continue;
        const [px, pz, ph] = run[i - 1];
        // the outrigger's sideways direction (normal to the fence)
        const dx = x - px, dz = z - pz, len = Math.hypot(dx, dz) || 1, nx = -dz / len, nz = dx / len;
        const seg = (ax, ay, az, bx, by, bz) => lines.push(ax, ay, az, bx, by, bz);
        seg(px, ph + PANEL, pz, x, h + PANEL, z);                                   // top rail
        seg(px, ph + 0.1, pz, x, h + 0.1, z);                                       // bottom tension wire
        for (const s of [-1, 1]) {
          for (const f of [0.36, 0.68, 1.0]) {                                      // three barbed strands a side
            const oy = ARM.y0 + (ARM.y1 - ARM.y0) * f, on = s * ARM.reach * f;
            seg(px + nx * on, ph + oy, pz + nz * on, x + nx * on, h + oy, z + nz * on);
          }
        }
        // razor coil in the V: a loose helix, 6 turns per panel
        const turns = 6, n = turns * 8, R = 0.28, cy = 2.92;
        let last = null;
        for (let k = 0; k <= n; k++) {
          const t = k / n, a = t * turns * Math.PI * 2;
          const cx = px + dx * t, cz = pz + dz * t, hy = ph + (h - ph) * t;
          const q = [cx + nx * Math.cos(a) * R + (dx / len) * Math.sin(a) * 0.06, hy + cy + Math.sin(a) * R, cz + nz * Math.cos(a) * R + (dz / len) * Math.sin(a) * 0.06];
          if (last) coil.push(...last, ...q);
          last = q;
        }
      }
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    mesh.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    mesh.setIndex(idx);
    mesh.computeVertexNormals();
    const chain = new THREE.Mesh(mesh, new THREE.MeshStandardMaterial({
      map: chainTexture(this.q.anisotropy), transparent: true, alphaTest: 0.02, depthWrite: false, side: THREE.DoubleSide,
      metalness: 0.7, roughness: 0.45, envMapIntensity: 0.5,
    }));
    chain.renderOrder = 2;
    this.group.add(chain);
    const wire = (arr, color, opacity) => {
      const gl = new THREE.BufferGeometry();
      gl.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
      const m = new THREE.LineSegments(gl, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
      this.group.add(m);
      return m;
    };
    wire(lines, 0x7d8286, 0.9);
    wire(coil, 0x9aa0a4, 0.75);

    // ---- towers, gate ----------------------------------------------------------------------------------------------------
    const put = (name, x, y, z, yaw = 0) => {
      const p = protos[name]; if (!p) return null;
      const o = p.clone(true);
      o.position.set(x, y, z); o.rotation.y = yaw;
      this.group.add(o);
      return o;
    };
    for (const [x, z, h] of L.towers) {
      const t = put("GuardTower", x, h, z, x < 0 ? Math.PI / 2 : -Math.PI / 2);     // ladder side faces the airfield
      const sl = t && t.getObjectByName("Searchlight");
      if (sl) this.lights.push({ o: sl, phase: Math.random() * 6, speed: 0.25 + Math.random() * 0.15 });
    }
    const G = L.gate;
    const barrier = put("BoomBarrier", G.x + 1.2, 0, G.z0 + 0.6, -Math.PI / 2);        // arm across the road (+x -> +z)
    this.barrierArm = barrier && barrier.getObjectByName("Arm");
    put("GateBooth", L.booth[0], L.booth[2], L.booth[1], Math.PI);
    put("GateSign", L.sign[0], L.sign[2], L.sign[1], -Math.PI / 2);                    // faces out of the base
    this.gate = { x: G.x, z: (G.z0 + G.z1) / 2, booth: new THREE.Vector3(L.booth[0], 0, L.booth[1]) };

    this.scene.add(this.group);
    return true;
  }

  update(dt) {
    this._t += dt;
    for (const l of this.lights) l.o.rotation.y = Math.sin(this._t * l.speed + l.phase) * 1.1;
  }
}
