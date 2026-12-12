import * as THREE from "three";
import { ENV, MODELS } from "../assets/manifest.js";
import { assetExists, loadGLTF, loadHDR } from "../assets/loaders.js";
import { Forest } from "./trees.js";

/* The golden-hour alpine airbase (tools/blender: sky_build, environment_build, airbase_build, post_build).
   - Sky: an equirect background (8-bit, scaled; backgroundIntensity restores it) + an HDR env for lighting, both
     rendered from the same Blender sky that lit the terrain bake, with the sun in the same place as the app's sun.
   - Terrain: 40 km heightmap with golden-hour lighting baked into its texture -> drawn unlit (cheap) and fogged.
   - Airbase: airfield ground, shelters, tower, radomes, masts, vehicles, crew (lit, shadows).
   - Pines: instanced near trees; far forests live in the terrain bake.
   - Parked jets: copies of a decimated jet at the airbase's JetSlot empties.
   - Mist: soft drifting cards along the valley and mountain bases.
   Everything is optional: if an asset is missing the scene keeps its previous look. */

let SUN_DIR = new THREE.Vector3(-0.664, 0.342, -0.664);

export class Environment {
  constructor(engine, world, quality) {
    this.engine = engine;
    this.world = world;
    this.q = quality;
    this.scene = engine.scene;
    this.active = false;
    this.mist = [];
    this._t = 0;
  }

  async load(onLog) {
    const log = (m) => onLog && onLog(m);
    if (!(await assetExists(ENV.skyInfo))) return false;
    const info = await (await fetch(ENV.skyInfo)).json();
    SUN_DIR = new THREE.Vector3(...info.sun_dir).normalize();
    this.info = info;

    log("LOADING SKY");
    await this._sky(info);
    log("LOADING TERRAIN");
    await this._terrain();
    log("LOADING CLIFF");
    await this._cliff();
    log("LOADING AIRBASE");
    await this._airbase();
    log("PLANTING FOREST");
    await this._trees();
    this._mist();
    this.active = true;
    return true;
  }

  sunDir() { return SUN_DIR.clone(); }

  async _sky(info) {
    const tl = new THREE.TextureLoader();
    const bg = await tl.loadAsync(ENV.skyBg);
    bg.mapping = THREE.EquirectangularReflectionMapping;
    bg.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = bg;
    this.scene.backgroundIntensity = 1 / info.bg_scale;
    try {
      const env = await loadHDR(ENV.skyEnv);
      this.world.sky.applyHDR(env);
      this.world.sky.setEnvIntensity(0.65);   // less sky fill: deeper shadows (Metro)
    } catch (e) { console.warn("sky env failed", e); }
    if (this.world.sky.sky) this.world.sky.sky.visible = false;
    this.world.sky.locked = true;
    if (this.engine.godrays) { this.engine.godrays.sunDir.copy(SUN_DIR); this.engine.godrays.enabled = true; }
    this.world.hangar.interiorBoost = 30;      // hangar work-lamp point lights at daylight scale
    // aerial perspective (atmosphere.js): exponential, thinned with height, warm toward the sun
    this.scene.fog = new THREE.FogExp2(0xffffff, 0.00012);
    this.scene.fog.color.setRGB(0.6, 0.68, 0.78, THREE.LinearSRGBColorSpace);
  }

  async _terrain() {
    if (!(await assetExists(ENV.terrain))) return;
    let scale = 1 / 0.55;
    try { scale = 1 / (await (await fetch(ENV.terrainInfo)).json()).bake_scale; } catch (e) {}
    const g = await loadGLTF(ENV.terrain);
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const map = o.material.map;
      if (map) { map.anisotropy = this.q.anisotropy; map.colorSpace = THREE.SRGBColorSpace; }
      // the lighting is in the texture: draw it unlit, scaled back to radiance, and let fog do aerial perspective
      o.material = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(scale, scale, scale), fog: true });
      this._detail(o.material, { grass: 1, asphalt: 0, near: 25, far: 150, tile: 5.0, autumn: 0.55 });
      o.receiveShadow = false; o.castShadow = false;
      o.frustumCulled = false;
    });
    this.scene.add(g.scene);
    this.terrain = g.scene;
  }

  /** Close-up grain on painted or baked ground: tileable detail multipliers (tools/blender/detail_tex.py) sampled
      by world position and faded out with distance. With both kinds, dark paving gets asphalt and green gets grass. */
  _detail(mat, { grass, asphalt, near, far, tile, autumn = 0 }) {
    if (!this._detailTex) {
      const load = (url) => {
        const t = new THREE.TextureLoader().load(url);
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
        t.anisotropy = this.q.anisotropy;
        return t;
      };
      this._detailTex = { grass: load(ENV.detailGrass), asphalt: load(ENV.detailAsphalt),
        grass2: load(ENV.detailGrassCoarse || ENV.detailGrass), asphalt2: load(ENV.detailAsphaltCoarse || ENV.detailAsphalt) };
    }
    const T = this._detailTex;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.dGrass = { value: T.grass };
      sh.uniforms.dAsphalt = { value: T.asphalt };
      sh.uniforms.dGrass2 = { value: T.grass2 };
      sh.uniforms.dAsphalt2 = { value: T.asphalt2 };
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vDetailW;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvDetailW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vDetailW; uniform sampler2D dGrass, dAsphalt, dGrass2, dAsphalt2;")
        .replace("#include <map_fragment>", `#include <map_fragment>
${autumn > 0 ? `{
  // autumn: greens (baked forest canopy, meadow) turn amber and rust at the same brightness
  vec3 c0 = diffuseColor.rgb;
  float gr = clamp( ( c0.g - max( c0.r, c0.b ) ) * 9.0, 0.0, 1.0 );
  float l0 = dot( c0, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 amber = vec3( 1.55, 0.95, 0.38 ) * l0;
  diffuseColor.rgb = mix( c0, amber, gr * ${autumn.toFixed(2)} );
}` : ""}
{
  float dd = distance( vDetailW, cameraPosition );
  float fade = 1.0 - smoothstep( ${near.toFixed(1)}, ${far.toFixed(1)}, dd );
  if ( fade > 0.001 ) {
    vec2 p = vDetailW.xz / ${tile.toFixed(2)};
    vec3 base = diffuseColor.rgb;
    float lum = dot( base, vec3( 0.2126, 0.7152, 0.0722 ) );
    float green = clamp( ( base.g - max( base.r, base.b ) ) * 12.0, 0.0, 1.0 );
    // fine grain plus a coarse layer (metre-scale patches, cracks, sealant): the coarse one is what reads on screen
    // photo detail (Poly Haven CC0, high-passed): forest floor + aerial turf; asphalt aggregate + aerial asphalt
    vec3 g = 1.0 + ( texture2D( dGrass, p ).rgb * 2.0 - 1.0 ) * 0.45 + ( texture2D( dGrass2, p * 0.15 + 0.31 ).rgb * 2.0 - 1.0 ) * 0.38;
    vec3 a = 1.0 + ( texture2D( dAsphalt, p * 1.4 ).rgb * 2.0 - 1.0 ) * 0.4 + ( texture2D( dAsphalt2, p * 0.12 + 0.17 ).rgb * 2.0 - 1.0 ) * 0.62;
    g = max( g, vec3( 0.3 ) ); a = max( a, vec3( 0.3 ) );
    vec3 m = ${asphalt > 0 ? "mix( a, g, green )" : "g"};   // paving and concrete get aggregate grain, grass gets turf
    diffuseColor.rgb *= mix( vec3( 1.0 ), m, fade * 0.9 );
  }
}`);
    };
    mat.customProgramCacheKey = () => `detail-${grass}-${asphalt}-${near}-${far}-${tile}-${autumn}`;
    mat.needsUpdate = true;
  }

  async _cliff() {
    if (!(await assetExists(ENV.cliff))) return;
    const g = await loadGLTF(ENV.cliff);
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = this.q.shadows;
      o.receiveShadow = this.q.shadows;
      [].concat(o.material).forEach((m) => { if (m.map) m.map.anisotropy = this.q.anisotropy; });
    });
    this.scene.add(g.scene);
    this.cliff = g.scene;
  }

  async _airbase() {
    if (!(await assetExists(ENV.airbase))) return;
    const g = await loadGLTF(ENV.airbase);
    const slots = [];
    g.scene.traverse((o) => {
      if (o.userData && o.userData.cp_jet_slot) slots.push(o);
      if (!o.isMesh) return;
      const ground = o.name.startsWith("AirfieldGround");
      o.castShadow = this.q.shadows && !ground;
      o.receiveShadow = this.q.shadows;
      if (ground) {   // the terrain under the airfield is flat at y = 0: always draw the airfield over it
        this._detail(o.material, { grass: 1, asphalt: 1, near: 20, far: 170, tile: 3.2 });
        o.material.polygonOffset = true;
        o.material.polygonOffsetFactor = -2;
        o.material.polygonOffsetUnits = -8;
      }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => { if (m.map) m.map.anisotropy = this.q.anisotropy; });
    });
    this.scene.add(g.scene);
    this.airbase = g.scene;
    this.slots = slots;
    // the procedural apron/strip are replaced by the airfield ground; keep the runway edge lights
    if (this.world.runway.hideSurfaces) this.world.runway.hideSurfaces();
    await this._parkedJets();
  }

  async _parkedJets() {
    if (!this.slots || !this.slots.length || !(await assetExists(ENV.jetLod))) return;
    const g = await loadGLTF(ENV.jetLod);
    const proto = g.scene;
    // fit like the hero jet: longest axis -> X, scaled to its length, centred
    const box = new THREE.Box3().setFromObject(proto);
    const size = new THREE.Vector3(); box.getSize(size);
    if (size.y >= size.x && size.y >= size.z) proto.rotation.z = -Math.PI / 2;
    else if (size.z >= size.x) proto.rotation.y = Math.PI / 2;
    proto.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(proto); b2.getSize(size);
    const s = (this.world.jet.targetLength || 15) / Math.max(size.x, size.y, size.z);
    proto.scale.multiplyScalar(s);
    proto.updateMatrixWorld(true);
    const b3 = new THREE.Box3().setFromObject(proto);
    const c = new THREE.Vector3(); b3.getCenter(c);
    proto.position.sub(c);
    const holder = new THREE.Group(); holder.add(proto);
    this._jetHolder = holder;                    // reused by military.js for the alert-pad interceptors
    const sign = this.world.jet.noseSign || 1;
    proto.traverse((o) => { if (o.isMesh) { o.castShadow = this.q.shadows; o.receiveShadow = this.q.shadows; } });
    this.parked = [];
    this.slots.forEach((slot) => {
      const p = new THREE.Vector3(); slot.getWorldPosition(p);
      const yaw = THREE.MathUtils.degToRad(slot.userData.yaw || 0);
      const dx = Math.sin(yaw) * sign, dz = Math.cos(yaw) * sign;
      const j = holder.clone(true);
      j.position.set(p.x, this.world.jet.groundY || 2.51, p.z);   // wheels on the apron
      j.rotation.y = Math.atan2(-dz, dx);
      this.scene.add(j);
      this.parked.push(j);
    });
  }

  async _trees() {
    if (!(await assetExists(ENV.pine)) || !(await assetExists(ENV.trees))) return;
    const [g, list] = await Promise.all([loadGLTF(ENV.pine), (await fetch(ENV.trees)).json()]);
    // pines along the valley walls the opening flight passes (tools/blender/flight_paths.py)
    if (ENV.treesFar && await assetExists(ENV.treesFar)) {
      try { list.push(...(await (await fetch(ENV.treesFar)).json())); } catch (e) { console.warn("trees_far", e); }
    }
    const share = this.q.tier === "high" ? 1 : this.q.tier === "medium" ? 0.5 : 0.2;
    const pts = list.filter((_, i) => (i % Math.round(1 / share)) === 0);
    // autumn birches with wind, jet wake and two levels of detail (tools/blender/tree_build.py); pines as fallback
    if (ENV.birch && await assetExists(ENV.birch)) {
      try { this.forest = await new Forest(this.scene, this.q).load(ENV.birch, pts); this.trees = []; return; }
      catch (e) { console.warn("birch forest failed, using pines", e); }
    }
    const meshes = [];
    g.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    this.trees = [];
    // 400 m chunks with their own bounds, so the GPU only draws the pines in view
    const CH = 400, cells = new Map();
    pts.forEach((p) => {
      const k = Math.floor(p[0] / CH) + "," + Math.floor(p[2] / CH);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(p);
    });
    meshes.forEach((src) => {
      src.updateWorldMatrix(true, false);
      const geo = src.geometry.clone().applyMatrix4(src.matrixWorld);
      for (const list of cells.values()) {
        const inst = new THREE.InstancedMesh(geo, src.material, list.length);
        list.forEach(([x, y, z, yaw, s], i) => {
          q.setFromAxisAngle(up, yaw);
          sc.setScalar(s);
          pos.set(x, y - 0.5, z);
          m.compose(pos, q, sc);
          inst.setMatrixAt(i, m);
        });
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.castShadow = false;
        inst.receiveShadow = false;
        this.scene.add(inst);
        this.trees.push(inst);
      }
    });
  }

  _mist() {
    const count = Math.round((this.q.tier === "high" ? 34 : this.q.tier === "medium" ? 20 : 8));
    const tex = mistTexture();
    const rnd = mulberry(7);
    const sun = SUN_DIR.clone().setY(0).normalize();
    for (let i = 0; i < count; i++) {
      // valley-side banks and mountain-base wisps, kept off the airfield and out of the hangar mouth
      const ring = i < count * 0.7;
      const a = rnd() * Math.PI * 2;
      const r = ring ? 1100 + rnd() * 2200 : 650 + rnd() * 700;
      const x = Math.sin(a) * r * 1.2;
      const z = 250 + Math.cos(a) * r;
      if (Math.abs(x) < 480 && z > -200 && z < 950) continue;   // never across the base or camera paths
      const y = ring ? 160 + rnd() * 420 : 60 + rnd() * 120;
      const s = ring ? 500 + rnd() * 700 : 160 + rnd() * 240;
      const toward = new THREE.Vector3(x, 0, z - 250).normalize().dot(sun);
      const warm = THREE.MathUtils.smoothstep(toward, -0.2, 0.9);
      const mat = new THREE.SpriteMaterial({
        map: tex, transparent: true, depthWrite: false, fog: true,
        color: new THREE.Color().setRGB(0.95 + 0.2 * warm, 0.97 + 0.07 * warm, 1.0 - 0.06 * warm),
        opacity: (ring ? 0.12 : 0.16) + rnd() * 0.1,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.set(x, y, z);
      sp.scale.set(s, s * (0.32 + rnd() * 0.2), 1);
      sp.userData.drift = (rnd() - 0.5) * 6;
      sp.renderOrder = -1;
      this.scene.add(sp);
      this.mist.push(sp);
    }
  }

  update(dt) {
    if (!this.active) return;
    this._t += dt;
    for (const sp of this.mist) sp.position.x += sp.userData.drift * dt;
    if (this.forest) this.forest.update(dt, this.engine.camera, this.world.jet);
    // Bloom follows the camera: outside, the bright sky would veil the frame (the god rays carry the sun);
    // inside the hangar, Metro-style practical lamps glow.
    const b = this.engine.bloom;
    if (b) {
      const c = this.engine.camera.position;
      const inside = Math.abs(c.x) < 23 && c.z < 12 && c.z > -31 && c.y < 22;
      b.enabled = inside && !this.bloomOff;
      // the hangar spot shadows only matter in the hall: frozen outside, refreshed at half rate inside
      this._frame = (this._frame || 0) + 1;
      for (const sp of this.world.lighting.spots || []) {
        sp.shadow.autoUpdate = false;
        sp.shadow.needsUpdate = inside && (this._frame & 1) === 0;
      }   // scenes switch it off for floor-level close-ups (spot-lit paint blooms)
      b.threshold = 4.0; b.strength = 0.3; b.radius = 0.45;   // only lamps and flames: a lit floor line bloomed into a veil
    }
  }
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Soft cloud card: radial falloff broken up by layered value noise (canvas, no asset). */
function mistTexture() {
  const N = 256, c = document.createElement("canvas"); c.width = c.height = N;
  const ctx = c.getContext("2d"), img = ctx.createImageData(N, N);
  const rnd = mulberry(11), grid = [];
  for (let o = 0; o < 4; o++) {
    const n = 4 << o, g = [];
    for (let i = 0; i <= n; i++) { g.push([]); for (let j = 0; j <= n; j++) g[i].push(rnd()); }
    grid.push({ n, g });
  }
  const sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0, amp = 1, tot = 0;
    for (const { n, g } of grid) {
      const fx = (x / N) * n, fy = (y / N) * n, i = Math.floor(fy), j = Math.floor(fx), ty = sm(fy - i), tx = sm(fx - j);
      const a = g[i][j] * (1 - tx) + g[i][j + 1] * tx, b = g[i + 1][j] * (1 - tx) + g[i + 1][j + 1] * tx;
      v += (a * (1 - ty) + b * ty) * amp; tot += amp; amp *= 0.55;
    }
    v /= tot;
    const dx = (x / N - 0.5) * 2, dy = (y / N - 0.5) * 2, r = Math.sqrt(dx * dx + dy * dy);
    const fall = Math.max(0, 1 - r) ** 1.6;
    const a = Math.max(0, Math.min(1, (v - 0.35) * 2.2)) * fall;
    const k = (y * N + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
    img.data[k + 3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
