import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";

/* Physical sky + heavy atmospheric haze tuned for a dark, overcast dusk. The
   supplied HDRI (if present) drives reflections, but its contribution is dialed
   down via scene.environmentIntensity so the world stays moody rather than
   bright. Fog is dense and cold for depth and that tactical, gritty feel. */
export class SkyDome {
  constructor(scene, renderer, sunLight) {
    this.scene = scene;
    this.renderer = renderer;
    this.sun = sunLight;

    this.sky = new Sky();
    this.sky.scale.setScalar(6000);
    scene.add(this.sky);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 12;        // hazier
    u.rayleigh.value = 1.1;        // less blue scatter → duskier
    u.mieCoefficient.value = 0.02;
    u.mieDirectionalG.value = 0.86;

    this.sunPos = new THREE.Vector3();
    this.setSun(3.5, 118);         // low dusk sun

    // Dense cold haze
    scene.fog = new THREE.Fog(0x0c1218, 40, 480);
    scene.background = new THREE.Color(0x121a22);

    this._pmrem = new THREE.PMREMGenerator(renderer);
    this.envIntensity = 0.32;
  }

  setSun(elevationDeg, azimuthDeg) {
    if (this.locked) return;        // golden-hour environment: the sun is fixed (environment.js)
    const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
    const theta = THREE.MathUtils.degToRad(azimuthDeg);
    this.sunPos.setFromSphericalCoords(1, phi, theta);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunPos);
    if (this.sun) this.sun.position.copy(this.sunPos).multiplyScalar(200);
  }

  setEnvIntensity(v) {
    this.envIntensity = v;
    if ("environmentIntensity" in this.scene) this.scene.environmentIntensity = v;
  }

  /** Generate environment from the current sky (fallback when no HDRI). */
  buildEnvFromSky() {
    try {
      const rt = this._pmrem.fromScene(this.sky, 0, 0.1, 1000);
      this.scene.environment = rt.texture;
      this.setEnvIntensity(this.envIntensity);
    } catch (e) { /* non-fatal */ }
  }

  applyHDR(tex) {
    try {
      const rt = this._pmrem.fromEquirectangular(tex);
      this.scene.environment = rt.texture;
      this.setEnvIntensity(this.envIntensity);   // keep HDRI subtle
      tex.dispose();
    } catch (e) {}
  }
}
