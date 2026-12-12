import * as THREE from "three";
import { Lighting } from "./lighting.js";
import { SkyDome } from "./sky.js";
import { Runway } from "./runway.js";
import { Hangar } from "./hangar.js";
import { Jet } from "./jet.js";
import { Radar } from "./radar.js";
import { Pilot } from "./pilot.js";
import { Props } from "./props.js";
import { Particles } from "./particles.js";
import { applyDressing } from "./dressing.js";
import { MilitaryLayer } from "./military.js";
import { GunPlay } from "./gunplay.js";
import { Perimeter } from "./perimeter.js";
import { GroundCrew } from "./crew.js";
import { ANCHORS } from "./config.js";
import { Environment } from "./environment.js";
import { MODELS, HDRI } from "../assets/manifest.js";
import { assetExists, loadGLTF, loadHDR } from "../assets/loaders.js";

/* Assembles the world and exposes handles to the director. Procedural builds run
   synchronously so the scene is immediately usable; upgradeAssets() then swaps in
   any GLB/HDR files that actually exist. */
export class World {
  constructor(engine, quality) {
    this.engine = engine;
    this.scene = engine.scene;
    this.q = quality;
    const scene = engine.scene;

    this.lighting = new Lighting(scene, quality);
    this.sky = new SkyDome(scene, engine.renderer, this.lighting.sun);
    this.sky.buildEnvFromSky();
    this.runway = new Runway(scene, quality);
    this.hangar = new Hangar(scene, quality);
    this.jet = new Jet(scene, quality);
    this.radar = new Radar(scene, quality);
    this.pilot = new Pilot(scene, quality);
    this.props = new Props(scene, quality);
    this.particles = new Particles(scene, quality);
    this.env = new Environment(engine, this, quality);

    // Initial placements
    this.jet.group.position.copy(ANCHORS.jetPark);
    this.jet.group.rotation.y = Math.PI / 2;   // nose toward -Z (into the hall), as it taxied in
    this.jet.group.position.y = this.jet.groundY;
    this.radar.group.position.copy(ANCHORS.radar);
    this.radar.group.rotation.y = 0.5;
    this.pilot.root.position.copy(ANCHORS.pilotEnd);
    this.pilot.root.visible = false;       // revealed in Scene 5

    this._nozzle = new THREE.Vector3();
    engine.onUpdate((dt, t) => this.update(dt, t));
  }

  /** Try to upgrade procedural placeholders with real assets, if present. */
  async upgradeAssets(onLog) {
    // Golden-hour alpine airbase: sky, terrain, airbase, forest, mist (optional assets)
    try {
      if (await this.env.load(onLog)) this.lighting.golden(this.env.sunDir());
    } catch (e) { console.warn("environment failed", e); }

    // HDR environment
    try {
      if (!this.env.active && await assetExists(HDRI.sky)) {   // the golden sky env wins when present
        onLog && onLog("LOADING ENVIRONMENT MAP");
        const tex = await loadHDR(HDRI.sky);
        this.sky.applyHDR(tex);
      }
    } catch (e) {}

    const tryModel = async (key, apply) => {
      try {
        if (await assetExists(MODELS[key])) {
          onLog && onLog("LOADING " + key.toUpperCase());
          const g = await loadGLTF(MODELS[key]);
          apply(g);
        }
      } catch (e) { console.warn("upgrade failed:", key, e); }
    };

    await tryModel("hangar", (g) => this.hangar.applyGLB(g.scene));
    await tryModel("jet", (g) => this.jet.applyGLB(g.scene));
    await tryModel("radar", (g) => this.radar.applyGLB(g.scene));
    await tryModel("cigar", (g) => this.props.setCigarModel(g.scene));
    await tryModel("lighter", (g) => this.props.setLighterModel(g.scene));
    // Hangar GLB is optional decor; procedural hangar remains structural.

    // Rigged pilot: needs at least the idle GLB. Load available clips.
    try {
      const haveIdle = await assetExists(MODELS.pilotIdle);
      if (haveIdle) {
        onLog && onLog("LOADING PILOT MOCAP");
        const idle = await loadGLTF(MODELS.pilotIdle);
        const walk = (await assetExists(MODELS.pilotWalk)) ? await loadGLTF(MODELS.pilotWalk) : null;
        const smoke = (await assetExists(MODELS.pilotSmoke)) ? await loadGLTF(MODELS.pilotSmoke) : null;
        this.pilot.applyGLB({ idle, walk, smoke });
        this._pilotClips = { idle, walk, smoke };
      }
    } catch (e) { console.warn("pilot mocap upgrade failed", e); }
    // his pistols, holstered, and his shades
    try {
      const gp = new GunPlay(this);
      if (await gp.load()) this.gunplay = gp;
    } catch (e) { console.warn("pistols failed", e); }

    // Poly Haven set dressing and surfaces (after the hangar, whose doors it re-skins)
    try {
      onLog && onLog("DRESSING THE HANGAR");
      await applyDressing(this, this.q);
    } catch (e) { console.warn("dressing failed", e); }
    try {
      onLog && onLog("DEPLOYING AIR DEFENCE");
      const m = new MilitaryLayer(this.scene, this.q);
      if (await m.load(this)) this.military = m;
    } catch (e) { console.warn("military layer failed", e); }
    try {
      onLog && onLog("FENCING THE PERIMETER");
      const p = new Perimeter(this.scene, this.q);
      if (await p.load()) this.perimeter = p;
    } catch (e) { console.warn("perimeter failed", e); }
    try {
      if (this._pilotClips) {
        onLog && onLog("CALLING THE GROUND CREW");
        const c = new GroundCrew(this);
        if (c.load(this._pilotClips)) this.crew = c;
      }
    } catch (e) { console.warn("ground crew failed", e); }
  }

  update(dt, t) {
    this.jet.update(dt);
    this.radar.update(dt);
    if (this.gunplay) this.gunplay.preUpdate();
    this.pilot.update(dt);
    if (this.gunplay) this.gunplay.update(dt);
    this.props.update(dt);
    this.particles.update(dt);
    this.runway.update(dt);
    this.env.update(dt);
    if (this.military) this.military.update(dt, this.engine.camera);
    if (this.perimeter) this.perimeter.update(dt);
    if (this.crew) this.crew.update(dt, this.engine.camera);

    // Keep afterburner accent light glued to the jet nozzle
    this.jet.nozzleWorld(this._nozzle);
    const burn = this.jet.flame ? this.jet.flame.material.opacity : 0;
    const gf = this.gunplay ? this.gunplay.flash : 0;
    if (gf > 0.01) this.lighting.setBurner(this.gunplay.flashPos, burn * 4.0 + gf * 3.2);   // a muzzle flash borrows the burner light
    else this.lighting.setBurner(this._nozzle, burn * 4.0);
    this._haze();
  }

  /** Feed the grade pass the screen ellipses over the hot nozzles (heat shimmer), or switch it off. */
  _haze() {
    const g = this.engine.grade, jet = this.jet;
    if (!g || !g.uniforms.hazeK) return;
    const off = (jet._engine ?? 1) > 0.5 ? 0 : (jet.heat || 0);
    if (off < 0.05 || !jet.burners) { g.uniforms.hazeK.value = 0; return; }
    const cam = this.engine.camera, P = this._hp || (this._hp = new THREE.Vector3()), Q = this._hq || (this._hq = new THREE.Vector3());
    const sz = this._hs || (this._hs = new THREE.Vector2());
    this.engine.renderer.getDrawingBufferSize(sz);
    let any = false;
    jet.nozzlesWorld().forEach((n, i) => {
      // the shimmer hangs just aft of and above each nozzle
      P.copy(n); P.y += 0.35;
      const back = new THREE.Vector3(-1, 0, 0).applyQuaternion(jet.group.quaternion);
      P.addScaledVector(back, 0.5);
      const dist = P.distanceTo(cam.position);
      Q.copy(P).project(cam);
      const u = Q.x * 0.5 + 0.5, v = Q.y * 0.5 + 0.5;
      const span = 1.0 / (2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));   // 1 m in screen-height units
      const h = i === 0 ? g.uniforms.haze0.value : g.uniforms.haze1.value;
      h.set(u, v, 0.9 * span / cam.aspect, 1.3 * span);
      if (Q.z < 1 && u > -0.3 && u < 1.3 && v > -0.3 && v < 1.3) any = true;
    });
    g.uniforms.hazeK.value = any ? 1.3 * off : 0;
    g.uniforms.hazePx.value.set(1 / sz.x, 1 / sz.y);
  }
}
