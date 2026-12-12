import * as THREE from "three";
import { COL } from "./config.js";
import { metal, prepModel } from "./materials.js";
import { metalPanelTextures, tileSet } from "./textures.js";

/* Fighter jet. A hand-built low-poly jet is the fallback; when the real GLB is
   present it is fitted, its material tamed (the Tripo mesh defaults to fully
   metallic and blows out under the HDRI), and a large afterburner is mounted at
   the tail. Orientation of an AI-generated single mesh is unknowable up front,
   so two knobs below let you correct it in one place after first view. */

// ---- presentation knobs for the GLB jet ----
const JET_TARGET_LEN = 15;      // fit longest axis to this many world units
const JET_ROT = { x: 0, y: 0, z: 0 };   // extra rotation (radians) if it imports sideways
const JET_NOSE_SIGN = +1;       // +1 = nose at +X (tail/afterburner at -X); flip to -1 if reversed

const FLAME_VS = `varying float vV; varying vec3 vN; varying vec3 vView;
void main() {
  vV = uv.y;                                   // 0 at the nozzle, 1 at the tail end
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vN = normalize( normalMatrix * normal );
  vView = normalize( -mv.xyz );
  gl_Position = projectionMatrix * mv;
}`;
const FLAME_FS = `uniform vec3 uCool; uniform vec3 uHot; uniform float uI; uniform float uT; uniform float uDiam;
varying float vV; varying vec3 vN; varying vec3 vView;
void main() {
  float facing = abs( dot( normalize( vN ), normalize( vView ) ) );
  float edge = pow( facing, 1.4 );
  float along = 1.0 - vV;
  float flick = 0.82 + 0.18 * sin( uT * 61.0 - vV * 24.0 ) * sin( uT * 23.0 + vV * 9.0 );
  float a = pow( along, 1.25 ) * edge * flick;
  // shock diamonds: bright bands in the first two thirds of the core
  float band = pow( 0.5 + 0.5 * cos( vV * 6.2832 * 4.5 - 0.6 ), 8.0 ) * smoothstep( 0.75, 0.05, vV ) * uDiam;
  vec3 col = mix( uCool, uHot, pow( along, 2.2 ) ) * ( a + band * edge * 1.6 );
  gl_FragColor = vec4( col * uI, 1.0 );
}`;
function flameMaterial(cool, hot) {
  return new THREE.ShaderMaterial({
    vertexShader: FLAME_VS, fragmentShader: FLAME_FS,
    uniforms: { uCool: { value: new THREE.Vector3(...cool) }, uHot: { value: new THREE.Vector3(...hot) },
      uI: { value: 0 }, uT: { value: 0 }, uDiam: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
let _glowTex = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const S = 64, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.25, "rgba(255,255,255,0.45)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

export class Jet {
  constructor(scene, quality) {
    this.q = quality;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.targetLength = JET_TARGET_LEN;   // read by environment.js to fit the parked copies the same way
    this.groundY = 2.52;                  // body-centre height with the wheels on the ground (rig overrides)
    this.mainGearX = -1.5;                // body-space x of the main wheels (rig overrides)
    this._engine = 1;
    this.heat = 0;
    this.pitch = 0;                       // scene-controlled attitude (landing flare); brake dive adds to it
    this.noseSign = JET_NOSE_SIGN;

    this._buildProcedural();
    this._buildAfterburner(1.0);
    this._t = 0;
    this.usingGLB = false;
    this._tailX = -6.7;
  }

  _buildProcedural() {
    // Fuselage panel-line/rivet detail for the fallback jet (shown until the
    // GLB — already textured by its source — loads, or permanently on a
    // zero-asset deploy).
    const skinTex = tileSet(metalPanelTextures(71), 8, 3, 2, this.q.anisotropy);
    const skin = metal(0x46535d, 0.55, 0.6, { ...skinTex, normalScale: 0.4 });
    const skinDark = metal(0x323d45, 0.6, 0.6, { ...skinTex, normalScale: 0.4 });
    const g = this.body;

    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 9.5, 16), skin);
    fuse.rotation.z = Math.PI / 2; fuse.castShadow = true; g.add(fuse);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3, 16), skin);
    nose.rotation.z = -Math.PI / 2; nose.position.x = 6.2; nose.castShadow = true; g.add(nose);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.65, 2.2, 16), skinDark);
    tail.rotation.z = Math.PI / 2; tail.position.x = -5.6; g.add(tail);

    this.canopyPivot = new THREE.Group();
    this.canopyPivot.position.set(2.4, 0.55, 0);
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshPhysicalMaterial({ color: 0x0a141a, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.55, clearcoat: 1 })
    );
    canopy.scale.set(1.8, 1.0, 0.95); canopy.position.set(-0.4, 0.15, 0);
    this.canopyPivot.add(canopy); g.add(this.canopyPivot);

    const mkWing = (side) => {
      const w = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 4.6), skinDark);
      w.castShadow = true; w.position.set(-0.6, -0.15, side * 2.9); w.rotation.y = side * 0.34;
      w.geometry.translate(0, 0, side * 0.2); return w;
    };
    g.add(mkWing(1), mkWing(-1));
    const mkTail = (side) => {
      const t = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 0.12), skinDark);
      t.position.set(-4.6, 1.0, side * 0.9); t.rotation.z = 0.2; t.rotation.y = side * 0.12; t.castShadow = true; return t;
    };
    g.add(mkTail(1), mkTail(-1));
    const hstab = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 3.2), skinDark);
    hstab.position.set(-4.8, 0, 0); g.add(hstab);
    [1, -1].forEach((s) => {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 0.9), skinDark);
      intake.position.set(2.0, -0.5, s * 0.95); g.add(intake);
    });
    this._buildGear();
  }

  _buildGear() {
    this.gearGroup = new THREE.Group();
    this.body.add(this.gearGroup);
    const strutMat = metal(0x20272c, 0.5, 0.7);
    const tyreMat = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.9, metalness: 0 });
    const mkGear = (x, z) => {
      const leg = new THREE.Group();
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 8), strutMat);
      strut.position.y = -0.75; leg.add(strut);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14), tyreMat);
      wheel.rotation.x = Math.PI / 2; wheel.position.y = -1.5; wheel.castShadow = true; leg.add(wheel);
      leg.position.set(x, -0.6, z); return leg;
    };
    this.gearGroup.add(mkGear(3.6, 0), mkGear(-1.6, 1.2), mkGear(-1.6, -1.2));
    this.gearGroup.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }

  _buildAfterburner(scale) {
    if (this.burnerGroup) this.group.remove(this.burnerGroup);
    this.burnerGroup = new THREE.Group();
    this.burnerGroup.position.set(this._tailX || -6.7, 0, 0);
    this.group.add(this.burnerGroup);

    const L = 6.0 * scale, R = 0.85 * scale;
    const coneGeo = new THREE.ConeGeometry(R, L, 18, 1, true);
    coneGeo.translate(0, -L / 2, 0); coneGeo.rotateZ(Math.PI / 2);
    this.flame = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({
      color: 0xff7a2a, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.burnerGroup.add(this.flame);

    const cL = 3.6 * scale, cR = 0.42 * scale;
    const coreGeo = new THREE.ConeGeometry(cR, cL, 14, 1, true);
    coreGeo.translate(0, -cL / 2, 0); coreGeo.rotateZ(Math.PI / 2);
    this.flameCore = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({
      color: 0xbfe6ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.burnerGroup.add(this.flameCore);

    // Hot nozzle disc (always faintly glowing)
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R * 0.7, 20),
      new THREE.MeshBasicMaterial({ color: 0xff6a2a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    disc.rotation.y = Math.PI / 2; this.burnerGroup.add(disc); this._nozzleDisc = disc;

    this._burn = 0;
  }

  applyGLB(root) {
    prepModel(root, { shadows: this.q.shadows, aniso: this.q.anisotropy });
    // Tame the over-bright Tripo material
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
        if (!m) return;
        if (m.name === "cockpit") return;
        if ("metalness" in m) m.metalness = Math.min(m.metalness ?? 1, 0.55);
        if ("roughness" in m) m.roughness = Math.max(m.roughness ?? 1, 0.5);
        if ("envMapIntensity" in m) m.envMapIntensity = 0.45;
        if (m.emissive) m.emissiveIntensity = 0;
        if (m.color) m.color.multiplyScalar(0.82);
        m.needsUpdate = true;
      });
    });

    let rig = null;
    root.traverse((o) => { if (o.userData && o.userData.jet_rig) rig = o; });
    if (rig) return this._applyRig(root, rig);

    // Fit: longest axis -> X, scale to target length, center on origin
    let box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3(); box.getSize(size);
    const longest = Math.max(size.x, size.y, size.z) || 1;
    if (size.y === longest) root.rotation.z = -Math.PI / 2;      // stand it onto X
    else if (size.z === longest) root.rotation.y = Math.PI / 2;  // Z -> X
    root.rotation.x += JET_ROT.x; root.rotation.y += JET_ROT.y; root.rotation.z += JET_ROT.z;
    root.updateMatrixWorld(true);

    box = new THREE.Box3().setFromObject(root);
    box.getSize(size);
    const s = JET_TARGET_LEN / (Math.max(size.x, size.y, size.z) || 1);
    root.scale.setScalar(s);
    root.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(root);
    const center = new THREE.Vector3(); box.getCenter(center);
    root.position.sub(center);

    this.body.clear();
    this.body.add(root);
    this.gearGroup = new THREE.Group(); this.body.add(this.gearGroup);
    this.canopyPivot = new THREE.Group(); this.body.add(this.canopyPivot);
    const halfLen = (JET_TARGET_LEN / 2) * 0.92;
    this._tailX = -JET_NOSE_SIGN * halfLen;
    this._buildAfterburner(JET_TARGET_LEN / 13);
    this.usingGLB = true;
  }

  /** The Blender-rigged jet (tools/blender/jet_rig.py): canopy on a hinge, retracting gear, spinning wheels,
      twin nozzles. Already 15 m long, nose +X, centred: no refit. */
  _applyRig(root, rig) {
    this.body.clear();
    this.body.add(root);
    this.groundY = rig.userData.ground_y || 2.51;
    this.hinge = root.getObjectByName("Hinge");
    this.legs = ["GearNose", "GearL", "GearR"].map((n) => root.getObjectByName(n)).filter(Boolean);
    this.legs.forEach((l) => { l.userData.rest = l.rotation.z; });
    this.wheels = ["WheelNose", "WheelL", "WheelR"].map((n) => root.getObjectByName(n)).filter(Boolean);
    this.wheelRadius = this.wheels.map((w) => w.userData.radius || 0.3);
    this.group.updateMatrixWorld(true);
    this.mainGearX = this.wheels.length > 1 ? this.body.worldToLocal(this.wheels[1].getWorldPosition(new THREE.Vector3())).x : -1.5;
    this.gearGroup = null; this.canopyPivot = null;
    this.group.updateMatrixWorld(true);
    const nozzles = ["NozzleL", "NozzleR"].map((n) => root.getObjectByName(n)).filter(Boolean)
      .map((e) => this.body.worldToLocal(e.getWorldPosition(new THREE.Vector3())));
    this._buildBurners(nozzles.length ? nozzles : [new THREE.Vector3(-7.4, -0.74, 0)]);
    // wingtips (for high-G vapour): the vertices farthest out to each side
    const tips = [null, null], v = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.position) return;
      const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i += 2) {
        v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); this.body.worldToLocal(v);
        if (!tips[0] || v.z > tips[0].z) tips[0] = v.clone();
        if (!tips[1] || v.z < tips[1].z) tips[1] = v.clone();
      }
    });
    this.wingtips = tips.filter(Boolean);
    // control surfaces (pivot empties with their hinge axis in extras): + angle = trailing edge up (stabs, flaps),
    // trailing edge to the right (rudders)
    this.surfaces = {};
    ["StabL", "StabR", "RudderL", "RudderR", "FlapL", "FlapR"].forEach((n) => {
      const o = root.getObjectByName(n);
      if (!o) return;
      const ax = o.userData.axis || [0, 0, -1];
      this.surfaces[n] = { o, rest: o.quaternion.clone(), axis: new THREE.Vector3(...ax).normalize(), a: 0 };
    });
    this._buildCanopyStruts();
    this.usingGLB = true;
    this.rigged = true;
    this.setGear(1); this.setCanopy(0);
  }

  /** Two telescoping hydraulic struts between the fuselage and the canopy frame. */
  _buildCanopyStruts() {
    if (!this.hinge) return;
    const metalM = new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.9, roughness: 0.3 });
    const darkM = new THREE.MeshStandardMaterial({ color: 0x1c1f22, metalness: 0.6, roughness: 0.5 });
    const hingePos = this.hinge.position.clone();
    this.struts = [-1, 1].map((side) => {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.5, 10), darkM);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 8), metalM);
      barrel.geometry.translate(0, 0.25, 0);       // grows from its base
      rod.geometry.translate(0, -0.5, 0);           // hangs from its top
      this.hinge.parent.add(barrel, rod);
      return { barrel, rod,
        base: hingePos.clone().add(new THREE.Vector3(0.85, -0.12, side * 0.42)),    // on the sill, fuselage side
        top: new THREE.Vector3(1.55, 0.16, side * 0.4) };                           // on the canopy frame (hinge space)
    });
    this._updateStruts();
  }

  _updateStruts() {
    if (!this.struts) return;
    const up = new THREE.Vector3(0, 1, 0), t = new THREE.Vector3(), d = new THREE.Vector3();
    this.hinge.updateMatrix();
    for (const s of this.struts) {
      t.copy(s.top).applyMatrix4(this.hinge.matrix);           // canopy point in the rig's space
      d.subVectors(t, s.base);
      const len = d.length();
      d.normalize();
      s.barrel.position.copy(s.base);
      s.barrel.quaternion.setFromUnitVectors(up, d);
      s.rod.position.copy(t);
      s.rod.quaternion.setFromUnitVectors(up, d);
      s.rod.scale.set(1, Math.max(0.05, len - 0.12), 1);
      const open = this._canopyK || 0;
      s.barrel.visible = s.rod.visible = open > 0.02;
    }
  }

  /** Twin afterburners: a shader flame (white-blue core with shock diamonds inside an orange plume that fades
      along its length and at grazing angles), a hot nozzle lip and a soft glow sprite. Flames point down -X. */
  _buildBurners(points) {
    if (this.burnerGroup) this.burnerGroup.parent && this.burnerGroup.parent.remove(this.burnerGroup);
    this.burnerGroup = new THREE.Group();
    this.body.add(this.burnerGroup);
    this.burners = [];
    const flameGeo = (r0, r1, l) => {
      const g = new THREE.CylinderGeometry(r1, r0, l, 28, 12, true);   // top = tail end (r1), bottom = nozzle (r0)
      g.rotateZ(Math.PI / 2);                                         // +Y (tail end) -> -X
      g.translate(-l / 2, 0, 0);                                      // nozzle end at x = 0
      return g;
    };
    const glowTex = glowTexture();
    points.forEach((p, i) => {
      const b = new THREE.Group();
      b.position.copy(p).add(new THREE.Vector3(-0.15, 0, 0));
      const plume = new THREE.Mesh(flameGeo(0.42, 0.16, 7.5), flameMaterial([1.0, 0.36, 0.08], [3.2, 1.25, 0.32], 0));
      const core = new THREE.Mesh(flameGeo(0.3, 0.04, 3.6), flameMaterial([1.3, 1.2, 2.2], [3.6, 3.2, 3.4], 1));
      const lip = new THREE.Mesh(new THREE.CircleGeometry(0.4, 28),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
      lip.material.color.setRGB(2.6, 0.8, 0.22);
      lip.rotation.y = Math.PI / 2;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      glow.material.color.setRGB(2.2, 1.0, 0.4);
      glow.position.x = -0.35; glow.scale.setScalar(2.0);
      // the turbine face deep in the nozzle, glowing dull red while the metal is still hot
      const hot = new THREE.Mesh(new THREE.CircleGeometry(0.36, 24),
        new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      hot.material.color.setRGB(0.6, 0.1, 0.02);             // dull cherry red fading out to the liner, below the bloom threshold
      hot.rotation.y = Math.PI / 2; hot.position.x = 0.55;
      plume.renderOrder = 7; core.renderOrder = 8; glow.renderOrder = 9;
      b.add(plume, core, lip, glow, hot);
      this.burnerGroup.add(b);
      this.burners.push({ group: b, plume, core, lip, glow, hot, seed: i * 1.7 });
    });
    this.flame = { material: { opacity: 0 } };   // world.js reads flame.material.opacity to drive the burner light
    this._burn = 0;
  }

  setGear(t) {
    const k = THREE.MathUtils.clamp(t, 0, 1);
    this.gearK = k;
    if (this.legs) {
      this.legs.forEach((l, i) => {
        l.rotation.z = l.userData.rest + (1 - k) * (i === 0 ? 1.55 : 1.45);   // fold forward into the bays
        l.visible = k > 0.04;
      });
      return;
    }
    if (this.gearGroup) { this.gearGroup.visible = k > 0.01; this.gearGroup.scale.y = 0.2 + k * 0.8; this.gearGroup.position.y = -0.6 * k; }
  }
  setCanopy(t) {
    const k = THREE.MathUtils.clamp(t, 0, 1.05);
    this._canopyK = k;
    if (this.hinge) { this.hinge.rotation.z = k * 0.95; this._updateStruts(); }   // the front lifts about the rear hinge
    else if (this.canopyPivot) this.canopyPivot.rotation.z = k * -0.9;
  }
  setAfterburner(t) { this._burn = THREE.MathUtils.clamp(t, 0, 1); }
  /** Engines running (1) or shut down (0): scales every flame, lip and glow, idle included. */
  setEngine(t) { this._engine = THREE.MathUtils.clamp(t, 0, 1); if (this._engine > 0.5) this.heat = 1; }
  /** Nozzle world positions (heat haze). */
  nozzlesWorld() { return (this.burners || []).map((b) => b.group.getWorldPosition(new THREE.Vector3())); }
  /** World point of the cockpit floor under the seat (pilot placement). */
  cockpitWorld(out = new THREE.Vector3()) { return this.body.localToWorld(out.set(0.8, 0.4, 0)); }   // footwell, in front of the seat
  nozzleWorld(out = new THREE.Vector3()) { return (this.burners ? this.burners[0].group : this.burnerGroup).getWorldPosition(out); }
  /** World positions of the wingtips (vapour trails in hard turns and rolls). */
  wingtipsWorld() { return (this.wingtips || []).map((t) => this.body.localToWorld(t.clone())); }
  /** World positions of the main-gear tyre contact points (for smoke). */
  mainWheelsWorld() {
    if (!this.wheels || this.wheels.length < 3) { const p = this.group.position.clone(); p.y = 0.3; return [p]; }
    return this.wheels.slice(1).map((w, i) => { const p = w.getWorldPosition(new THREE.Vector3()); p.y = Math.max(0.15, p.y - this.wheelRadius[i + 1] + 0.1); return p; });
  }
  resetPose() { this.pitch = 0; this._dive = 0; this.body.rotation.set(0, 0, 0); this._pPrev = null; this._wasAir = false; }

  update(dt) {
    this._t += dt;
    if (this.burners) {
      const b = this._burn, eng = this._engine ?? 1;
      this.burners.forEach((bn) => {
        const fl = 0.9 + Math.sin(this._t * 47 + bn.seed) * 0.06 + Math.sin(this._t * 113 + bn.seed * 3) * 0.04;
        const len = 0.28 + b * 0.82;                          // idle: a short blue stub; reheat: a 7 m plume
        bn.plume.scale.set(len * (0.97 + Math.sin(this._t * 31 + bn.seed) * 0.03), 0.75 + b * 0.4, 0.75 + b * 0.4);
        bn.core.scale.set(0.45 + b * 0.65, 0.9 + b * 0.15, 0.9 + b * 0.15);
        bn.plume.material.uniforms.uI.value = Math.max(0, b - 0.05) * 1.1 * fl * eng;
        bn.core.material.uniforms.uI.value = (0.35 + b * 0.9) * fl * eng;
        bn.core.material.uniforms.uDiam.value = THREE.MathUtils.smoothstep(b, 0.35, 0.8) * 1.4;
        bn.plume.material.uniforms.uT.value = bn.core.material.uniforms.uT.value = this._t + bn.seed;
        const h = (this.heat || 0) * (1 - eng), pulse = 0.88 + 0.12 * Math.sin(this._t * 1.3 + bn.seed);
        bn.lip.material.opacity = (0.3 + b * 0.6) * eng;
        bn.lip.material.color.setRGB(2.6 - 0.6 * (1 - eng), 0.8 - 0.45 * (1 - eng), 0.22 - 0.15 * (1 - eng));
        bn.hot.material.opacity = h * 0.7 * pulse;
        bn.glow.material.opacity = (0.08 + b * 0.3) * fl * eng;
        bn.glow.visible = eng > 0.02;
        bn.glow.scale.setScalar(1.4 + b * 1.2);
      });
      this.flame.material.opacity = b * 0.85 * eng;
      this.burnerGroup.visible = true;
    } else {
      const flick = 0.85 + Math.sin(this._t * 42) * 0.15;
      const b = this._burn * flick;
      this.flame.material.opacity = b * 0.85;
      this.flameCore.material.opacity = b * 0.95;
      if (this._nozzleDisc) this._nozzleDisc.material.opacity = 0.35 + b * 0.4;
      const sc = 0.7 + this._burn * 0.6 + Math.sin(this._t * 30) * 0.06 * this._burn;
      this.flame.scale.setScalar(sc);
      this.flameCore.scale.setScalar(sc);
      this.burnerGroup.visible = this._burn > 0.02;
    }

    if ((this._engine ?? 1) < 0.5 && this.heat > 0.55) this.heat = Math.max(0.55, this.heat - dt / 120);   // cooling, still hot
    // ground dynamics: speed along the nose, wheel spin, touchdown, brake dive
    if (dt <= 0) return;
    this._p = this._p || new THREE.Vector3();
    this._q = this._q || new THREE.Quaternion();
    this._fwd = this._fwd || new THREE.Vector3();
    this.group.getWorldPosition(this._p);
    if (!this._pPrev) { this._pPrev = this._p.clone(); this._speedPrev = 0; return; }
    const vx = (this._p.x - this._pPrev.x) / dt, vy = (this._p.y - this._pPrev.y) / dt, vz = (this._p.z - this._pPrev.z) / dt;
    this._pPrev.copy(this._p);
    this.group.getWorldQuaternion(this._q);
    this._fwd.set(JET_NOSE_SIGN, 0, 0).applyQuaternion(this._q);
    const speed = vx * this._fwd.x + vy * this._fwd.y + vz * this._fwd.z;
    this.speed = speed;
    const g = this.groundY ?? 2.52;
    const onGround = this._p.y <= g + 0.5 && (this.gearK ?? 1) > 0.9;   // + the lift of a nose-up roll-out
    if (this.wheels && onGround) this.wheels.forEach((w, i) => { w.rotation.z -= (speed / this.wheelRadius[i]) * dt; });
    if (this._p.y > g + 0.8) this._wasAir = true;
    if (this._wasAir && onGround) { this._wasAir = false; if (this.onTouchdown) this.onTouchdown(this); }
    const acc = (speed - this._speedPrev) / dt;
    this._speedPrev = speed;
    this.braking = onGround && acc < -3.5 && speed > 2;
    this._dive = (this._dive || 0) + ((this.braking ? -0.028 : 0) - (this._dive || 0)) * Math.min(1, dt * 5);
    this.body.rotation.z = (this.pitch || 0) + this._dive;
    this._updateSurfaces(dt);
  }

  /** Surfaces follow the body's own rotation rates: roll -> ailerons and differential tails, pitch and load
      factor -> tails, yaw -> rudders; flaps come down for landing (this.flaps 0..1). */
  _updateSurfaces(dt) {
    if (!this.surfaces || dt <= 0) return;
    this._bq = this._bq || new THREE.Quaternion();
    this.body.getWorldQuaternion(this._bq);
    let p = 0, q = 0, r = 0;
    if (this._bqPrev) {
      const dq = this._bqPrev.clone().invert().multiply(this._bq);
      if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
      const ang = 2 * Math.acos(Math.min(1, dq.w)), sn = Math.sqrt(Math.max(1e-9, 1 - dq.w * dq.w));
      const k = ang / dt / sn;
      p = dq.x * k; q = dq.z * k; r = dq.y * k;       // body rates: roll (+ right), pitch (+ nose up), yaw (+ left)
    }
    (this._bqPrev = this._bqPrev || new THREE.Quaternion()).copy(this._bq);
    if (Math.abs(p) > 8 || Math.abs(q) > 8 || Math.abs(r) > 8) { p = q = r = 0; }   // a cut or a teleport
    // load factor from the bank: the body's up against the world's
    const upY = new THREE.Vector3(0, 1, 0).applyQuaternion(this._bq).y;
    const airborne = (this._p ? this._p.y : 0) > (this.groundY ?? 2.5) + 1.5;
    const nz = airborne ? Math.min(3.5, 1 / Math.max(0.28, Math.abs(upY))) : 1;
    const C = THREE.MathUtils.clamp;
    const elev = C(0.35 * q + 0.1 * (nz - 1), -0.3, 0.32);
    const roll = C(0.075 * p, -0.3, 0.3);
    const flap = -0.38 * (this.flaps || 0);
    const target = {
      StabL: elev - roll * 0.7, StabR: elev + roll * 0.7,
      FlapL: flap - roll, FlapR: flap + roll,
      RudderL: C(-0.5 * r, -0.3, 0.3), RudderR: C(-0.5 * r, -0.3, 0.3),
    };
    const a = 1 - Math.exp(-dt * 7);
    this._sq = this._sq || new THREE.Quaternion();
    for (const n in this.surfaces) {
      const s = this.surfaces[n];
      s.a += ((target[n] || 0) - s.a) * a;
      s.o.quaternion.copy(s.rest).premultiply(this._sq.setFromAxisAngle(s.axis, s.a));
    }
  }
}

/** Body-centre height that keeps the main wheels on the ground at nose-up pitch `p` (rotating about the centre
    would sink them). */
export function groundHeightAtPitch(jet, p) {
  return jet.groundY * Math.cos(p) - jet.mainGearX * Math.sin(p);
}
