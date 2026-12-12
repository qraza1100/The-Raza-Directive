import * as THREE from "three";
import { COL } from "./config.js";
import { metal, screenCanvas, prepModel, isNativeModel, isUntextured } from "./materials.js";

/* assets/models/radar-console.glb is built for this console by tools/blender/radar_build.py, in this
   group's local coordinates (extras cp_native): its bezel frames the live canvas CRT below, so it replaces
   only the procedural cabinet and hood. An untextured GLB (like the supplied AI "vintage radar console")
   is refused: fitted to 3.4 m it swallowed the CRT that scene 2 is about. */
const USE_GLB_RADAR = true;

/* Tactical radar console with a live CRT sweep drawn to a canvas texture. The
   sweep, range rings and contact blips animate every frame; setDetection() plays
   the "PILOT RAZA DETECTED" acquisition used in Scene 2. */
export class Radar {
  constructor(scene, quality) {
    this.group = new THREE.Group();
    scene.add(this.group);

    // Cabinet
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.0, 1.6), metal(0x232b31, 0.6, 0.7));
    cab.position.y = 1.0; cab.castShadow = true; cab.receiveShadow = true;
    this.group.add(cab);
    this._cab = cab;
    // Angled hood
    const hood = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.7, 1.6), metal(0x1a2127, 0.6, 0.7));
    hood.position.set(0, 2.6, -0.1); hood.rotation.x = -0.5; hood.castShadow = true;
    this.group.add(hood);
    this._hood = hood;

    // Screen
    this.scr = screenCanvas(512, 512);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.5), this.scr.mat);
    screen.position.set(0, 2.55, 0.72); screen.rotation.x = -0.5;
    this.group.add(screen);
    // Screen glow light
    this.glow = new THREE.PointLight(COL.amber, 0.8, 8, 2);
    this.glow.position.set(0, 2.6, 1.2);
    this.group.add(this.glow);

    // Side status lamps
    this.lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0x111, emissive: COL.cyan, emissiveIntensity: 2 }));
    this.lamp.position.set(1.3, 1.6, 0.82);
    this.group.add(this.lamp);

    this._angle = 0;
    this._t = 0;
    this.detected = false;
    this._blips = [];
    for (let i = 0; i < 5; i++) {
      this._blips.push({ a: Math.random() * Math.PI * 2, r: 0.25 + Math.random() * 0.6, life: 0 });
    }
    this._draw();
  }

  applyGLB(root) {
    if (!USE_GLB_RADAR) return;
    if (isUntextured(root)) { console.info("radar GLB has no textures: keeping the procedural console"); return; }
    prepModel(root);
    if (isNativeModel(root)) {
      this._cab.visible = false;       // the model is the cabinet and hood; the CRT, glow and lamp stay
      this._hood.visible = false;
      this.group.add(root);
      return;
    }
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3(); box.getSize(size);
    const s = 3.4 / (Math.max(size.x, size.y, size.z) || 1);
    root.scale.setScalar(s);
    const c = new THREE.Vector3(); box.getCenter(c);
    root.position.sub(new THREE.Vector3(c.x * s, box.min.y * s, c.z * s));
    this.group.add(root);
  }

  setDetection(on) { this.detected = on; }

  _draw() {
    const { ctx } = this.scr;
    const W = 512, H = 512, cx = W / 2, cy = H / 2, R = 220;
    ctx.fillStyle = "#04120c";
    ctx.fillRect(0, 0, W, H);

    // Range rings
    ctx.strokeStyle = "rgba(232,178,58,0.35)";
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 4; i++) { ctx.beginPath(); ctx.arc(cx, cy, (R / 4) * i, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();

    // Sweep with fading trail
    const grad = ctx.createConicGradient ? null : null;
    for (let i = 0; i < 40; i++) {
      const a = this._angle - i * 0.03;
      ctx.strokeStyle = `rgba(232,178,58,${(1 - i / 40) * 0.5})`;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke();
    }
    // leading edge
    ctx.strokeStyle = "rgba(180,255,200,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this._angle) * R, cy + Math.sin(this._angle) * R); ctx.stroke();

    // Blips (illuminate when the sweep passes)
    this._blips.forEach((b) => {
      const bx = cx + Math.cos(b.a) * b.r * R, by = cy + Math.sin(b.a) * b.r * R;
      const alpha = Math.max(0, b.life);
      ctx.fillStyle = `rgba(120,255,170,${alpha})`;
      ctx.beginPath(); ctx.arc(bx, by, 4, 0, Math.PI * 2); ctx.fill();
    });

    // Detection contact (the pilot)
    if (this.detected) {
      const px = cx + Math.cos(this._t * 0.4) * 0.5 * R;
      const py = cy + Math.sin(this._t * 0.4) * 0.5 * R;
      ctx.strokeStyle = "rgba(255,90,31,0.95)"; ctx.lineWidth = 2;
      ctx.strokeRect(px - 12, py - 12, 24, 24);
      ctx.fillStyle = "#ff5a1f";
      ctx.font = "18px 'Share Tech Mono', monospace";
      ctx.fillText("RAZA", px + 16, py + 4);
    }

    // Header text
    ctx.fillStyle = "#e8b23a";
    ctx.font = "20px 'Share Tech Mono', monospace";
    ctx.fillText("SECTOR SCAN · OKBK", 20, 34);
    ctx.fillText(this.detected ? "CONTACT ACQUIRED" : "SCANNING…", 20, H - 24);
    ctx.textAlign = "right";
    ctx.fillText("RNG 80NM", W - 20, 34);
    ctx.textAlign = "left";

    this.scr.tex.needsUpdate = true;
  }

  update(dt) {
    this._t += dt;
    this._angle += dt * 1.8;
    if (this._angle > Math.PI * 2) this._angle -= Math.PI * 2;
    // blips light up as sweep passes, then fade
    this._blips.forEach((b) => {
      const diff = Math.abs(((this._angle - b.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (diff < 0.05) b.life = 1;
      b.life -= dt * 0.6;
    });
    this.lamp.material.emissiveIntensity = 1.5 + Math.sin(this._t * 4) * 0.8;
    this.glow.intensity = 0.6 + Math.sin(this._t * 3) * 0.2;
    // the screen is a 512x512 canvas re-uploaded on every draw: 20 times a second is plenty for a sweep
    this._acc = (this._acc || 0) + dt;
    if (this._acc >= 0.05 && this.group.visible) { this._acc = 0; this._draw(); }
  }
}
