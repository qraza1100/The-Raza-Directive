import * as THREE from "three";
import { HANGAR, COL } from "./config.js";
import { metal, matte, emissive, prepModel, isNativeModel, isUntextured } from "./materials.js";
import { concreteTextures, metalPanelTextures, tileSet } from "./textures.js";

/* GLB hangar shell. Set USE_GLB_HANGAR false to revert to the fully procedural hangar.
   assets/models/hangar-01.glb is built for this scene by tools/blender/hangar_build.py: authored in scene
   coordinates (extras cp_native), so it is placed as-is, and its DoorL / DoorR nodes become the sliding doors.
   Any other GLB is fitted to the footprint with the knobs below; an untextured one (like the supplied AI
   "aircraft hangar 3d model.glb", which read as a white blob) is refused and the procedural hangar stays. */
const USE_GLB_HANGAR = true;
const HANGAR_ROT_Y = 0;        // radians — rotate if the opening faces the wrong way
const HANGAR_SCALE_MULT = 1.0; // grow/shrink the fitted shell
const HANGAR_Y = 0;            // vertical nudge

/* Procedural maintenance hangar: shell, roof trusses, columns, hanging work
   lights and two sliding front doors. setDoors(0..1) parts the doors so the jet
   can taxi in. Kept lightweight (shared materials, boxes) for performance. */
export class Hangar {
  constructor(scene, quality) {
    this.q = quality;
    this.group = new THREE.Group();
    scene.add(this.group);
    const W = HANGAR.width, H = HANGAR.height, D = HANGAR.depth;
    const x0 = -W / 2, x1 = W / 2, zBack = HANGAR.backZ, zMouth = HANGAR.mouthZ;

    // Procedural PBR surface detail (no texture image assets ship with the
    // project — see world/textures.js) so the shell reads as real material
    // rather than flat color, both as the fallback and while the GLB loads.
    const concrete = concreteTextures(41);
    const metalTex = metalPanelTextures(42);
    const floorTex = tileSet(concrete, W, D, 4.5, quality.anisotropy);
    const wallBackTex = tileSet(metalTex, W, H, 5, quality.anisotropy);
    const wallSideTex = tileSet(metalTex, D, H, 5, quality.anisotropy);
    const roofTex = tileSet(metalTex, W + 2, D + 2, 7, quality.anisotropy);
    const doorTex = tileSet(metalTex, W / 2, H - 0.5, 2.6, quality.anisotropy);

    const wallMatBack = matte(COL.metalMid, 0.85, { ...wallBackTex, normalScale: 0.55 });
    const wallMatSide = matte(COL.metalMid, 0.85, { ...wallSideTex, normalScale: 0.55 });
    const ribMat = metal(COL.metalDark, 0.5, 0.85);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x333d43, roughness: 0.9, metalness: 0.1,
      map: floorTex.map, roughnessMap: floorTex.roughnessMap, normalMap: floorTex.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
    });

    // Interior floor slab
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.03, (zBack + zMouth) / 2);
    floor.receiveShadow = true;
    floor.userData.keep = true;
    this.group.add(floor);
    this.floor = floor; this.floorSize = [W, D];

    // Painted floor guide line
    const guide = new THREE.Mesh(new THREE.PlaneGeometry(0.4, D - 4), emissive(COL.amber, 0.5));
    guide.rotation.x = -Math.PI / 2; guide.position.set(0, 0.05, (zBack + zMouth) / 2);
    guide.userData.keep = true;
    this.group.add(guide);

    // Back wall
    this.group.add(this._wall(W, H, [0, H / 2, zBack], [0, 0, 0], wallMatBack));
    // Side walls
    this.group.add(this._wall(D, H, [x0, H / 2, (zBack + zMouth) / 2], [0, Math.PI / 2, 0], wallMatSide));
    this.group.add(this._wall(D, H, [x1, H / 2, (zBack + zMouth) / 2], [0, Math.PI / 2, 0], wallMatSide));

    // Roof
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 0.6, D + 2),
      metal(0x161d23, 0.6, 0.7, { ...roofTex, normalScale: 0.5 }));
    roof.position.set(0, H, (zBack + zMouth) / 2);
    roof.receiveShadow = true; roof.castShadow = true;
    this.group.add(roof);

    // Roof trusses (visual depth)
    for (let z = zBack + 3; z <= zMouth - 2; z += 5) {
      const truss = new THREE.Mesh(new THREE.BoxGeometry(W, 0.4, 0.4), ribMat);
      truss.position.set(0, H - 0.8, z);
      this.group.add(truss);
    }
    // Columns
    [x0 + 0.6, x1 - 0.6].forEach((x) => {
      for (let z = zBack + 4; z <= zMouth - 2; z += 8) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.7, H, 0.7), ribMat);
        col.position.set(x, H / 2, z); col.castShadow = true;
        this.group.add(col);
      }
    });

    // Front header beam above doors
    const header = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 2.4, 1.4), wallMatBack);
    header.position.set(0, H - 1.2, zMouth);
    header.castShadow = true;
    this.group.add(header);

    // Hanging work lights (emissive + real point light budget on high tier)
    this.lampMat = emissive(0xfff0d0, 2.2);
    const lampGeo = new THREE.SphereGeometry(0.5, 10, 10);
    const lampPos = [[-12, -8], [0, -8], [12, -8], [-8, 2], [8, 2]];
    lampPos.forEach(([x, z], i) => {
      const l = new THREE.Mesh(lampGeo, this.lampMat);
      l.position.set(x, H - 2.2, z);
      l.userData.keep = true;
      this.group.add(l);
      if (quality.tier === "high" && i < 3) {
        const pl = new THREE.PointLight(0xffe9c4, 0.0, 26, 2);
        pl.position.set(x, H - 2.4, z);
        this.group.add(pl);
        (this._interiorLights ||= []).push(pl);
      }
    });

    // Sliding doors (two panels)
    const doorMat = metal(0x232c33, 0.55, 0.8, { ...doorTex, normalScale: 0.65 });
    this.doorL = this._doorPanel(W / 2, H - 0.5, doorMat);
    this.doorR = this._doorPanel(W / 2, H - 0.5, doorMat);
    this.doorL.position.set(-W / 4, (H - 0.5) / 2, zMouth);
    this.doorR.position.set(W / 4, (H - 0.5) / 2, zMouth);
    this._doorClosedX = { l: -W / 4, r: W / 4 };
    this._doorOpenX = { l: -W / 4 - W / 2 + 1, r: W / 4 + W / 2 - 1 };
    this.group.add(this.doorL, this.doorR);

    this.setInterior(0);
    this.setDoors(0);
  }

  _wall(w, h, pos, rot, mat) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.5), mat);
    m.position.set(...pos); m.rotation.set(...rot);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  _doorPanel(w, h, mat) {
    const g = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.4), mat);
    panel.castShadow = true; panel.receiveShadow = true;
    g.add(panel);
    // ribbed detail
    for (let i = 1; i < 6; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, 0.5), metal(0x323d45, 0.5, 0.8));
      rib.position.y = -h / 2 + (i * h) / 6;
      g.add(rib);
    }
    return g;
  }

  /** 0 = closed, 1 = fully open. */
  setDoors(t) {
    const k = THREE.MathUtils.clamp(t, 0, 1);
    this._doorT = k;
    this.doorL.position.x = THREE.MathUtils.lerp(this._doorClosedX.l, this._doorOpenX.l, k);
    this.doorR.position.x = THREE.MathUtils.lerp(this._doorClosedX.r, this._doorOpenX.r, k);
  }

  /** Fade interior lighting up as we move inside. */
  setInterior(t) {
    const k = THREE.MathUtils.clamp(t, 0, 1);
    this.lampMat.emissiveIntensity = 0.4 + k * 2.4;
    if (this._interiorLights) this._interiorLights.forEach((l) => (l.intensity = k * 1.6 * (this.interiorBoost || 1)));
  }

  /** Drop the real hangar GLB in as the visual shell; keep floor + lights +
      door logic. No-op (procedural shell stays) if disabled. */
  applyGLB(root) {
    if (!USE_GLB_HANGAR) return;
    if (isUntextured(root)) { console.info("hangar GLB has no textures: keeping the procedural hangar"); return; }
    prepModel(root, { shadows: this.q.shadows, aniso: this.q.anisotropy });
    if (isNativeModel(root)) {
      // Built for this scene: final materials, exact placement. Swap in its doors for setDoors().
      // Only the big surfaces cast shadows (they keep sun off the interior); trusses, signs and fittings
      // would only add cost to the four shadow passes.
      const casters = new Set(["hangar_roof", "hangar_wall", "hangar_door", "hangar_concrete"]);
      root.traverse((o) => { if (o.isMesh) o.castShadow = this.q.shadows && casters.has(o.material.name); });
      // the hall is inside the mountain: almost no sky light reaches it, practical lights do the work (Metro interiors)
      // (the hall node is the mesh-bearing one that is not the portal or a door; the root empty shares its name)
      root.traverse((o) => {
        if (!o.isMesh) return;
        let n = o, outside = false;
        while (n && n !== root) { if (/^(Portal|Door)/.test(n.name)) outside = true; n = n.parent; }
        if (outside) return;
        o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();   // materials are shared with the portal
        [].concat(o.material).forEach((m) => { if ("envMapIntensity" in m) m.envMapIntensity = 0.3; });
      });
      this.group.add(root);
      this._glb = root;
      this._hideProceduralShell(root);
      const dl = root.getObjectByName("DoorL"), dr = root.getObjectByName("DoorR");
      if (dl && dr) { this.doorL = dl; this.doorR = dr; this.setDoors(this._doorT || 0); }
      this.usingGLB = true;
      return;
    }
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
        if (!m) return;
        m.side = THREE.DoubleSide;                 // visible from inside
        if ("metalness" in m) m.metalness = Math.min(m.metalness ?? 0, 0.3);
        if ("roughness" in m) m.roughness = Math.max(m.roughness ?? 1, 0.7);
        if ("envMapIntensity" in m) m.envMapIntensity = 0.3;
        if (m.emissive) m.emissiveIntensity = 0;
        if (m.color) m.color.multiplyScalar(0.9);
        m.needsUpdate = true;
      });
      o.castShadow = false; o.receiveShadow = true;
    });

    // Fit the footprint to the interior, floor-aligned and centered
    root.rotation.y += HANGAR_ROT_Y;
    root.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3(); box.getSize(size);
    const fit = Math.min(HANGAR.width / (size.x || 1), HANGAR.depth / (size.z || 1)) * HANGAR_SCALE_MULT;
    root.scale.setScalar(fit);
    root.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(root);
    const c = new THREE.Vector3(); box.getCenter(c);
    const zc = (HANGAR.backZ + HANGAR.mouthZ) / 2;
    root.position.x += -c.x;
    root.position.z += zc - c.z;
    root.position.y += -box.min.y + HANGAR_Y;

    this.group.add(root);
    this._glb = root;
    this._hideProceduralShell(root);
    this.usingGLB = true;
  }

  /** Hide procedural shell meshes/doors; keep floor, guide, lamps, lights. */
  _hideProceduralShell(root) {
    this.group.children.forEach((ch) => {
      if (ch === root) return;
      if (ch.userData && ch.userData.keep) return;
      if (ch.isMesh || ch.isGroup) ch.visible = false;
    });
  }
}
