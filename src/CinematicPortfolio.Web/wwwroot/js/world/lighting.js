import * as THREE from "three";
import { HANGAR } from "./config.js";

/* Dark, cinematic lighting in the spirit of a tactical shooter: low ambient,
   high contrast, a warm key against a cold teal fill/rim, and punchy but
   localized interior pools. Scene builders tween the exposed intensities at
   boundaries; base values here stay deliberately moody. */
export class Lighting {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;

    // Cool, low hemispheric fill (night-ops feel)
    this.hemi = new THREE.HemisphereLight(0x2a3a4a, 0x0a0c0e, 0.22);
    scene.add(this.hemi);

    // Warm key sun (kept restrained so nothing blows out)
    this.sun = new THREE.DirectionalLight(0xffd9a8, 1.6);
    this.sun.position.set(60, 90, 80);
    this.sun.castShadow = quality.shadows;
    if (quality.shadows) {
      this.sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
      const d = 90;
      this.sun.shadow.camera.left = -d; this.sun.shadow.camera.right = d;
      this.sun.shadow.camera.top = d;   this.sun.shadow.camera.bottom = -d;
      this.sun.shadow.camera.near = 1;  this.sun.shadow.camera.far = 400;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.02;
    }
    scene.add(this.sun);
    scene.add(this.sun.target);

    // Very low ambient — let shadows read
    this.ambient = new THREE.AmbientLight(0x1a2430, 0.18);
    scene.add(this.ambient);

    // Interior spots — cold, tight pools that come up inside the hangar
    this.spots = [];
    const spotXs = [-13, 0, 13];
    spotXs.forEach((x) => {
      const s = new THREE.SpotLight(0xcfe0ff, 0.0, 62, Math.PI / 6, 0.55, 1.3);
      s.position.set(x, HANGAR.height - 1.5, -6);
      s.target.position.set(x, 0, -4);
      if (quality.shadows) { s.castShadow = true; s.shadow.mapSize.set(512, 512); s.shadow.bias = -0.0006; }
      scene.add(s, s.target);
      this.spots.push(s);
    });

    // Cold teal rim from behind the hero (separates pilot from dark bg)
    this.rim = new THREE.PointLight(0x4fd6e8, 0.0, 42, 2);
    this.rim.position.set(0, 5.5, -12);
    scene.add(this.rim);

    // Warm practical fill low near the floor (sodium-ish hangar bounce)
    this.practical = new THREE.PointLight(0xff9a5a, 0.0, 30, 2);
    this.practical.position.set(6, 2.4, 2);
    scene.add(this.practical);

    // Afterburner accent (follows the jet nozzle)
    this.burner = new THREE.PointLight(0xff5a20, 0.0, 34, 2);
    scene.add(this.burner);
  }

  /** Golden-hour airbase: the same sun the terrain was baked with (tools/blender/environment_build.py:
      strength 3, linear colour 1.0/0.86/0.70), the sky env map does the ambient, the shadow map covers the base. */
  golden(sunDir) {
    this.isGolden = true;
    this.sunDir = sunDir.clone().normalize();
    this.sun.color.setRGB(1.0, 0.86, 0.70, THREE.LinearSRGBColorSpace);
    const target = new THREE.Vector3(0, 0, 200);
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this.sunDir, 600);
    if (this.q.shadows) {
      const d = 300, s = this.sun.shadow;
      s.camera.left = -d; s.camera.right = d; s.camera.top = d; s.camera.bottom = -d;
      s.camera.near = 50; s.camera.far = 1400;
      s.bias = -0.0006; s.normalBias = 0.05;
      s.camera.updateProjectionMatrix();
    }
    // warm sodium work lights in the mountain hall (reference + Metro interiors), teal rim kept for separation
    this.spots.forEach((sp) => sp.color.setRGB(1.0, 0.8, 0.58, THREE.LinearSRGBColorSpace));
    this.practical.color.setRGB(1.0, 0.62, 0.34, THREE.LinearSRGBColorSpace);
    this.hemi.color.setRGB(0.55, 0.62, 0.72, THREE.LinearSRGBColorSpace);
    this.hemi.groundColor.setRGB(0.3, 0.26, 0.2, THREE.LinearSRGBColorSpace);
    this.daylight();
  }

  /** Scene-level preset: replaces the night-era intensity tweens. */
  daylight() {
    if (!this.isGolden) return;
    this.sun.intensity = 3.0;
    this.hemi.intensity = 0.05;
    this.ambient.intensity = 0.0;
  }

  /** Hangar interior lights, 0..1. Daylight exposure needs real intensities; the night values stay as before. */
  interior(k) {
    const g = this.isGolden;
    this.spots.forEach((s) => (s.intensity = k * (g ? 90 : 1.5)));
    this.rim.intensity = k * (g ? 25 : 1.3);
    this.practical.intensity = k * (g ? 14 : 0.8);
  }

  setBurner(pos, intensity) {
    this.burner.position.copy(pos);
    this.burner.intensity = intensity;
  }

  get spotTargets() { return this.spots; }
}
