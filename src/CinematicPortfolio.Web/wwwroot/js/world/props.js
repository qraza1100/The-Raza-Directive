import * as THREE from "three";
import { HANGAR, COL } from "./config.js";
import { metal, matte, emissive, screenCanvas, prepModel, paintUntextured } from "./materials.js";
import { woodTextures, metalPanelTextures, tileSet } from "./textures.js";

/* Cigar + lighter for the hero beat, plus set-dressing (crates, tool chests) and
   holographic MFD panels positioned around the hangar. Each holo panel exposes a
   world anchor so the HUD layer can float an interactive hotspot over it. */
let _dot = null, _flameTex = null;
function softDot() {
  if (_dot) return _dot;
  const S = 64, c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d"), grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.3, "rgba(255,255,255,0.35)"); grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  return (_dot = new THREE.CanvasTexture(c));
}
/** A teardrop flame: round at the bottom, drawn out to a point at the top. */
function flameTex() {
  if (_flameTex) return _flameTex;
  const W = 64, H = 128, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = 1 - y / H;                                   // 0 bottom .. 1 top
    const half = 0.48 * Math.pow(Math.sin(Math.min(1, v * 1.35 + 0.02) * Math.PI), 0.7) * (1 - v * 0.55);
    const d = Math.abs(x / W - 0.5) / Math.max(half, 1e-3);
    const a = Math.max(0, 1 - d * d) * Math.min(1, v * 9) * (1 - Math.pow(v, 3));
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(255 * a);
  }
  g.putImageData(img, 0, 0);
  return (_flameTex = new THREE.CanvasTexture(c));
}

export class Props {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    this.holoAnchors = [];   // { key, label, pos: Vector3, mesh }
    this._t = 0;
    this._buildCigar();
    this._buildLighter();
    this._buildDressing();
    this._buildHolos();
  }

  // ---- Cigar (parented to pilot hand at runtime) --------------------------
  _buildCigar() {
    this.cigar = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.24, 10),
      new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.8 }));
    body.rotation.z = Math.PI / 2; this.cigar.add(body); this.cigarBody = body;
    // the burning end: a grey ash cap over a glowing coal
    this.cigarTip = new THREE.Mesh(new THREE.CylinderGeometry(0.0215, 0.0215, 0.026, 12),
      new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 1, emissive: 0xff3a08, emissiveIntensity: 0 }));
    this.cigarTip.rotation.z = Math.PI / 2; this.cigarTip.position.x = 0.13;
    this.cigar.add(this.cigarTip);
    this.emberGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: 0xff5a1a, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    this.emberGlow.position.x = 0.145; this.emberGlow.scale.setScalar(0.07);
    this.cigar.add(this.emberGlow);
    // the glow lights live at the scene root, never inside a prop: a light in a hidden group drops out of the light
    // count, and every change of that count recompiles every shader (a freeze of seconds as the cigar appears).
    // update() moves them with the props and dims them while the props are away.
    this.cigarGlow = new THREE.PointLight(0xff5a1f, 0, 0.9, 2);
    this.scene.add(this.cigarGlow);
    this.cigar.visible = false;
    this._lit = 0; this._draw = 0; this._drawT = 0;
  }

  // ---- Lighter ------------------------------------------------------------
  _buildLighter() {
    // a brushed-steel flip-top lighter: case, hinged lid, chimney and flint wheel (lid opens with setLighterLid)
    this.lighter = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0xb4b8bc, metalness: 1.0, roughness: 0.28 });
    const steelDark = new THREE.MeshStandardMaterial({ color: 0x6e7276, metalness: 1.0, roughness: 0.4 });
    const W = 0.038, D = 0.013, HB = 0.04, HL = 0.016;
    const rounded = (w, h, d) => { const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2); return g; };
    const body = new THREE.Mesh(rounded(W, HB, D), steel);
    body.position.y = HB / 2;
    this.lighter.add(body); this.lighterBody = body;
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.016, D * 0.7), steelDark);
    chimney.position.set(-W * 0.12, HB + 0.008, 0);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, D * 0.55, 12), steelDark);
    wheel.rotation.x = Math.PI / 2; wheel.position.set(W * 0.32, HB + 0.009, 0);
    this.lighter.add(chimney, wheel);
    this.lidPivot = new THREE.Group();
    this.lidPivot.position.set(W / 2, HB, 0);                 // hinge on the side edge, as on the real thing
    const lid = new THREE.Mesh(rounded(W, HL, D), steel);
    lid.position.set(-W / 2, HL / 2, 0);
    this.lidPivot.add(lid);
    this.lighter.add(this.lidPivot);
    this.lighter.scale.setScalar(1.0);
    // flame: an orange teardrop around a blue base, both camera-facing and flickering
    const tex = flameTex();
    this.lighterFlame = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffa040, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    this.lighterFlame.center.set(0.5, 0.08);
    this.lighterFlame.position.set(-0.0045, 0.058, 0); this.lighterFlame.scale.set(0.032, 0.1, 1);
    this.lighterCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x5a8cff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    this.lighterCore.center.set(0.5, 0.08);
    this.lighterCore.position.set(-0.0045, 0.058, 0); this.lighterCore.scale.set(0.016, 0.03, 1);
    this.lighterHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: 0xff8a30, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    this.lighterHalo.position.set(-0.0045, 0.09, 0); this.lighterHalo.scale.setScalar(0.22);
    this.lighter.add(this.lighterFlame, this.lighterCore, this.lighterHalo);
    this.lighterLight = new THREE.PointLight(0xffa030, 0, 2.2, 2);
    this.scene.add(this.lighterLight);                    // at the scene root, like the cigar's (see above)
    this.lighter.visible = false;
    this._flame = 0;
  }

  _fitProp(root, targetLongest, alongX = false) {
    prepModel(root, { shadows: false, aniso: 2 });
    let box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3(); box.getSize(size);
    if (alongX) {
      // Lay the long axis along +X, the axis the procedural cigar and its lit tip use.
      if (size.y >= size.x && size.y >= size.z) root.rotation.z = Math.PI / 2;
      else if (size.z >= size.x) root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(root);
      box.getSize(size);
    }
    const s = targetLongest / (Math.max(size.x, size.y, size.z) || 1);
    root.scale.setScalar(s);
    root.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(root);
    const c = new THREE.Vector3(); b2.getCenter(c); root.position.sub(c);
  }
  // The supplied cigar and lighter GLBs are untextured AI meshes (one white material): paint them.
  setCigarModel(root) {
    paintUntextured(root, { color: 0x5b3a22, roughness: 0.85 });
    this._fitProp(root, 0.26, true); this.cigar.add(root); if (this.cigarBody) this.cigarBody.visible = false;
  }
  /** The supplied lighter GLB is an untextured blob: the built flip-top (with a working lid) is used instead. */
  setLighterModel() {}
  /** Lid: 0 shut, 1 flipped open. */
  setLighterLid(k) { this.lidPivot.rotation.z = THREE.MathUtils.clamp(k, 0, 1) * 2.35; }

  attachCigarToHand(handAnchor) {
    // a real cigar is ~16 cm by 1.3 cm: the fitted model is 26 cm, so it is held at 0.62
    this.cigar.position.set(0, 0, 0); this.cigar.rotation.set(0, 0, 0); this.cigar.scale.setScalar(0.62);
    handAnchor.add(this.cigar); this.cigar.visible = true; this.stubbed = false;
  }
  attachLighterToHand(handAnchor) {
    this.lighter.position.set(0, -0.01, 0); this.lighter.rotation.set(0, 0, 0);
    handAnchor.add(this.lighter); this.lighter.visible = true; this.setLighterLid(0);
  }
  setCigarLit(t) { this._lit = THREE.MathUtils.clamp(t, 0, 1); this._applyEmber(); }
  /** A pull on the cigar: the coal brightens for `k` (0..1) and eases back. */
  draw(k = 1) { this._draw = Math.max(this._draw, k); this._drawT = 0.9; }
  showLighterFlame(t) {
    this._flame = THREE.MathUtils.clamp(t, 0, 1);
    this.lighterFlame.visible = this.lighterCore.visible = this.lighterHalo.visible = this._flame > 0.01;
    if (this._flame <= 0.01) this.lighterLight.intensity = 0;
  }
  /** Turn a held prop so its local axis `axis` points along world direction `dir` (keeps its position). */
  _aim(obj, axis, dir) {
    if (!obj.parent) return;
    obj.parent.updateWorldMatrix(true, false);
    const qp = obj.parent.getWorldQuaternion(this._qa || (this._qa = new THREE.Quaternion()));
    const qw = (this._qb || (this._qb = new THREE.Quaternion())).setFromUnitVectors(axis, dir);
    obj.quaternion.copy(qp.invert().multiply(qw));
  }
  /** Held cigar: lit end out along `dir` (world); held lighter: upright. Called each frame while in hand. */
  aimCigar(dir) { this._aim(this.cigar, new THREE.Vector3(1, 0, 0), dir); }
  holdLighterUpright() { this._aim(this.lighter, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)); }
  cigarTipWorld(out = new THREE.Vector3()) { return this.emberGlow.getWorldPosition(out); }
  lighterFlameWorld(out = new THREE.Vector3()) { return this.lighterHalo.getWorldPosition(out); }
  emberLevel() { return this._lit * (0.6 + this._draw * 0.6); }
  /** Let go of the cigar: it keeps its world pose and the scene animates the fall. */
  dropCigar(scene) { scene.attach(this.cigar); return this.cigar; }

  _applyEmber() {
    const t = this._t || 0;
    const breath = 0.88 + 0.12 * Math.sin(t * 2.1) * Math.sin(t * 0.73 + 1);   // a lit coal breathes on its own
    const flick = 0.94 + 0.06 * Math.sin(t * 17.3) * Math.sin(t * 7.1);
    const e = this._lit * (breath * flick + this._draw * 1.6);
    this.cigarTip.material.emissiveIntensity = e * 2.4;
    this.cigarTip.material.color.setRGB(0.23 - 0.1 * this._lit, 0.21 - 0.1 * this._lit, 0.2 - 0.1 * this._lit);
    this.emberGlow.material.opacity = Math.min(1, e * 0.75);
    this.emberGlow.scale.setScalar(0.05 + e * 0.04);
    this.cigarGlow.intensity = e * 0.3;
  }

  // ---- Set dressing -------------------------------------------------------
  _buildDressing() {
    const g = new THREE.Group(); this.scene.add(g);
    const wood = tileSet(woodTextures(61), 2, 1.6, 1.1, this.q.anisotropy);
    const crateMetal = tileSet(metalPanelTextures(62), 2, 1.6, 1.3, this.q.anisotropy);
    const crateMat = matte(0x3c4a3f, 0.85, { ...wood, normalScale: 0.7 });
    const crateMat2 = metal(0x4a4436, 0.5, 0.4, { ...crateMetal, normalScale: 0.6 });
    const place = (x, z, w, h, d, mat, ry = 0) => {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      c.position.set(x, h / 2 + 0.05, z); c.rotation.y = ry;
      c.castShadow = true; c.receiveShadow = true; g.add(c);
      // rim edge
      const edge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.06, d + 0.02), metal(0x20262b, 0.5, 0.8));
      edge.position.set(x, h + 0.05, z); edge.rotation.y = ry; g.add(edge);
    };
    place(16, -18, 2.2, 1.6, 2.2, crateMat);
    place(18, -16, 1.6, 1.1, 1.6, crateMat2, 0.3);
    place(16.4, -15.6, 2.2, 1.0, 1.4, crateMat, 0.1);
    place(-18, -20, 2.6, 1.8, 2.0, crateMat2);
    place(-16, -12, 1.4, 1.0, 1.4, crateMat, 0.2);

    // Tool chest
    const chestTex = tileSet(crateMetal, 2.4, 1.2, 1.2, this.q.anisotropy);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 0.9), metal(0x7a2f2f, 0.5, 0.7, { ...chestTex, normalScale: 0.6 }));
    chest.position.set(13, 0.65, 6); chest.castShadow = true; g.add(chest);
    for (let i = 0; i < 3; i++) {
      const drawer = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.28, 0.05), metal(0x8a3838, 0.5, 0.7));
      drawer.position.set(13, 0.35 + i * 0.34, 6.46); g.add(drawer);
    }

    // A tow tractor stub (simple) near jet
    const tug = new THREE.Group();
    const tugBody = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 2.6), metal(0xcaa93a, 0.5, 0.6));
    tugBody.position.y = 0.75; tugBody.castShadow = true; tug.add(tugBody);
    [[-0.7, 0.9], [0.7, 0.9], [-0.7, -0.9], [0.7, -0.9]].forEach(([x, z]) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.3, 12), matte(0x0d0f11, 0.9));
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.35, z); tug.add(w);
    });
    tug.position.set(9, 0, -12); tug.rotation.y = 0.6; g.add(tug);

    this.dressing = g;
  }

  // ---- Holographic portfolio panels --------------------------------------
  _holoPanel(key, label, pos, rotY) {
    const grp = new THREE.Group();
    grp.position.copy(pos); grp.rotation.y = rotY;

    // Frame
    const red = 0xff2a36;   // the site's poster red (css/poster.css)
    const frame = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.9),
      new THREE.MeshBasicMaterial({ color: red, transparent: true, opacity: 0.06, side: THREE.DoubleSide }));
    grp.add(frame);
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(3.0, 1.9)),
      new THREE.LineBasicMaterial({ color: red, transparent: true, opacity: 0.7 })
    );
    grp.add(border);

    // Canvas label (redrawn once the web fonts have arrived)
    const s = screenCanvas(512, 320);
    const { ctx } = s;
    const draw = () => {
      ctx.clearRect(0, 0, 512, 320);
      ctx.fillStyle = "rgba(14,7,18,0.82)"; ctx.fillRect(0, 0, 512, 320);
      ctx.fillStyle = "#ff2a36"; ctx.fillRect(0, 0, 512, 5);
      ctx.fillStyle = "#ff5470"; ctx.font = "700 24px 'Source Sans 3', sans-serif";
      ctx.fillText(key.toUpperCase(), 30, 68);
      ctx.fillStyle = "#f5eff0"; ctx.font = "700 54px 'Source Serif 4', serif";
      ctx.fillText(label.charAt(0) + label.slice(1).toLowerCase() + ".", 30, 152, 452);
      ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(30, 188, 452, 2);
      ctx.fillStyle = "#c3b8bd"; ctx.font = "600 23px 'Source Sans 3', sans-serif";
      ctx.fillText("Select the marker to open", 30, 238);
      s.tex.needsUpdate = true;
    };
    draw();
    Promise.all(["700 54px 'Source Serif 4'", "700 24px 'Source Sans 3'", "600 23px 'Source Sans 3'"]
      .map((f) => document.fonts.load(f))).then(draw, () => {});
    s.mat.transparent = true; s.mat.opacity = 0.92; s.mat.depthWrite = false;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.82), s.mat);
    face.position.z = 0.01; grp.add(face);

    this.scene.add(grp);
    const worldPos = pos.clone(); worldPos.y += 0.2;
    this.holoAnchors.push({ key, label, pos: worldPos, mesh: grp });
    (this._holoMeshes ||= []).push(grp);
    return grp;
  }

  _buildHolos() {
    const y = 3.2;
    const bz = HANGAR.backZ + 1.2;
    // Arrange around the hangar interior facing inward
    this._holoPanel("skills", "SYSTEMS", new THREE.Vector3(-14, y, -14), 0.6);
    this._holoPanel("projects", "MISSION LOG", new THREE.Vector3(14, y, -14), -0.6);
    this._holoPanel("experience", "SERVICE RECORD", new THREE.Vector3(-18, y, -2), 1.3);
    this._holoPanel("education", "TRAINING", new THREE.Vector3(18, y, -2), -1.3);
    this._holoPanel("certs", "CREDENTIALS", new THREE.Vector3(-14, y, 4), 2.0);
    this._holoPanel("contact", "CONTACT", new THREE.Vector3(14, y, 4), -2.0);
    this._holoPanel("intro", "PILOT PROFILE", new THREE.Vector3(0, y + 0.6, bz), 0);
  }

  update(dt) {
    this._t += dt;
    // Holo flicker/float
    if (this._holoMeshes) {
      this._holoMeshes.forEach((m, i) => {
        m.position.y += Math.sin(this._t * 1.5 + i) * 0.0006;
        m.children.forEach((c) => {
          if (c.material && c.material.opacity != null && c.material.color && c.material.color.getHex() === COL.cyan) {
            // subtle scan flicker on borders
          }
        });
      });
    }
    // Lighter flame flicker and sway
    if (this.lighter.visible && this._flame > 0.01) {
      const t = this._t, k = this._flame;
      const f = 0.85 + Math.sin(t * 31) * 0.08 + Math.sin(t * 57 + 1) * 0.07;
      this.lighterFlame.scale.set(0.034 * (0.9 + 0.1 * Math.sin(t * 23)), 0.11 * f * k, 1);
      this.lighterFlame.material.rotation = Math.sin(t * 3.1) * 0.08 + Math.sin(t * 11) * 0.03;
      this.lighterFlame.material.opacity = k;
      this.lighterCore.material.opacity = k * 0.85;
      this.lighterHalo.material.opacity = k * 0.35 * f;
      this.lighterLight.intensity = k * 0.55 * f;
    }
    // Cigar ember: breathes, flares on a draw
    if (this.cigar.visible) {
      if (this._drawT > 0) this._drawT -= dt; else this._draw *= Math.exp(-dt * 2.2);
      this._applyEmber();
    }
    // the glow lights follow their props (they are not children of them, see _buildCigar)
    const v = this._gl || (this._gl = new THREE.Vector3());
    if (this.cigar.visible) this.cigarGlow.position.copy(this.cigar.localToWorld(v.set(0.2, 0, 0)));
    else this.cigarGlow.intensity = 0;
    if (this.lighter.visible) this.lighterLight.position.copy(this.lighter.localToWorld(v.set(0, 0.1, 0.06)));
    else this.lighterLight.intensity = 0;
  }
}
