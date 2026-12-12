import * as THREE from "three";
import { RUNWAY, COL } from "./config.js";
import { matte, emissive } from "./materials.js";
import { concreteTextures, asphaltTextures, tileSet } from "./textures.js";

/* Procedural tactical runway extending from the hangar mouth toward the horizon,
   with centreline dashes, threshold bars and instanced edge lights that can be
   switched on for the night landing. */
export class Runway {
  constructor(scene, quality) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this._surfaces = [];
    const len = RUNWAY.endZ - RUNWAY.startZ;
    const midZ = (RUNWAY.startZ + RUNWAY.endZ) / 2;

    // Apron + strip — procedural PBR (grain, expansion joints, aggregate
    // speckle) so the ground reads as real material instead of flat color,
    // especially under the cinematic dolly shots that skim close to it.
    const concrete = concreteTextures(51);
    const asphalt = asphaltTextures(52);
    const apronTex = tileSet(concrete, 260, 260, 6, quality.anisotropy);
    const stripTex = tileSet(asphalt, RUNWAY.width, len, 5, quality.anisotropy);

    const apron = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), matte(COL.concrete, 0.95, { ...apronTex, normalScale: 0.5 }));
    apron.rotation.x = -Math.PI / 2; apron.position.set(0, 0.001, 40); apron.receiveShadow = true;
    this.group.add(apron); this._surfaces.push(apron);

    const strip = new THREE.Mesh(new THREE.PlaneGeometry(RUNWAY.width, len), matte(COL.runway, 0.98, { ...stripTex, normalScale: 0.35 }));
    strip.rotation.x = -Math.PI / 2; strip.position.set(0, 0.02, midZ); strip.receiveShadow = true;
    this.group.add(strip); this._surfaces.push(strip);

    // Centreline dashes (merged into one instanced mesh)
    const dashGeo = new THREE.PlaneGeometry(0.5, 6);
    const dashMat = matte(0xcfd6da, 0.7);
    const dashCount = Math.floor(len / 14);
    const dashes = new THREE.InstancedMesh(dashGeo, dashMat, dashCount);
    const m = new THREE.Matrix4();
    for (let i = 0; i < dashCount; i++) {
      const z = RUNWAY.startZ + 8 + i * 14;
      m.makeRotationX(-Math.PI / 2);
      m.setPosition(0, 0.03, z);
      dashes.setMatrixAt(i, m);
    }
    dashes.instanceMatrix.needsUpdate = true;
    this.group.add(dashes); this._surfaces.push(dashes);

    // Threshold bars near the mouth
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 8), matte(0xdfe4e7, 0.7));
      bar.rotation.x = -Math.PI / 2; bar.position.set(i * 2.3, 0.03, RUNWAY.startZ + 10);
      this.group.add(bar); this._surfaces.push(bar);
    }

    // Edge lights (emissive, toggleable). Instanced spheres + shared light budget.
    this.lightMat = emissive(COL.amber, 0.0);
    const lightGeo = new THREE.SphereGeometry(0.16, 8, 6);   // small fixtures (were 0.35 m balls)
    const per = Math.floor(len / 20);
    this.edge = new THREE.InstancedMesh(lightGeo, this.lightMat, per * 2);
    let idx = 0;
    for (let i = 0; i < per; i++) {
      const z = RUNWAY.startZ + i * 20;
      [-RUNWAY.width / 2 - 1.2, RUNWAY.width / 2 + 1.2].forEach((x) => {
        m.makeTranslation(x, 0.32, z);
        this.edge.setMatrixAt(idx++, m);
      });
    }
    this.edge.instanceMatrix.needsUpdate = true;
    this.group.add(this.edge);

    // Approach lead-in lights on centreline extended
    this._t = 0;
  }

  /** The airbase GLB brings its own airfield ground and markings: hide ours, keep the edge lights. */
  hideSurfaces() { this._surfaces.forEach((m) => (m.visible = false)); }

  setLights(on) {
    this.lightMat.emissiveIntensity = on ? 2.6 : 0.0;
  }

  update(dt) {
    // subtle twinkle
    this._t += dt;
    if (this.lightMat.emissiveIntensity > 0.1) {
      this.lightMat.emissiveIntensity = 2.2 + Math.sin(this._t * 6) * 0.4;
    }
  }
}
