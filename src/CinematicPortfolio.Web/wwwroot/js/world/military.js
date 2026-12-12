import * as THREE from "three";
import { ENV } from "../assets/manifest.js";
import { assetExists, loadGLTF } from "../assets/loaders.js";

/* The base's military layer (tools/blender/vehicles_build.py): an interceptor (SAM) battery east of the runway's far
   end and a second one west, a missile park of TELs, a vehicle line at the road's end, an alert pad with two
   interceptors at the threshold, and rotating amber beacons and siren poles at the hangar mouth and the pads.
   Radars turn, launchers sit raised, beacons sweep: the base reads as on alert. Everything stands on the flat
   airfield (y = 0) clear of the runway, taxiways, shelters and the film's camera positions. */

// [asset, x, z, heading (deg: the asset's front, 0 = +x, 90 = -z), launcher elevation (rad), scale]
const UP_VALLEY = 90 + 180;                   // fronts toward +z, up the valley: the threat axis
const LAYOUT = [
  // battery A (east): four launchers in a diamond, each in a sandbag ring, the radar in the middle
  ["SamLauncher", 205, 600, UP_VALLEY - 18, 0.68], ["SamLauncher", 247, 600, UP_VALLEY + 14, 0.68],
  ["SamLauncher", 205, 652, UP_VALLEY - 10, 0.68], ["SamLauncher", 247, 652, UP_VALLEY + 20, 0.68],
  ["SandbagRing", 205, 600, 0, 0, 1.55], ["SandbagRing", 247, 600, 0, 0, 1.55],
  ["SandbagRing", 205, 652, 0, 0, 1.55], ["SandbagRing", 247, 652, 0, 0, 1.55],
  ["RadarTruck", 226, 626, 180], ["Truck", 262, 627, 200], ["Jeep", 232, 584, 40],
  // battery B (west)
  ["SamLauncher", -205, 455, UP_VALLEY + 12, 0.62], ["SamLauncher", -245, 455, UP_VALLEY - 12, 0.62], ["SamLauncher", -225, 500, UP_VALLEY, 0.62],
  ["SandbagRing", -205, 455, 0, 0, 1.55], ["SandbagRing", -245, 455, 0, 0, 1.55], ["SandbagRing", -225, 500, 0, 0, 1.55],
  ["RadarTruck", -225, 476, 0], ["Truck", -258, 486, -20],
  // missile park (west): two TELs, one raised, one in travel
  ["MissileTEL", -192, 640, UP_VALLEY + 8, 0.52], ["MissileTEL", -226, 646, UP_VALLEY - 6, 0],
  ["Truck", -252, 660, 260], ["Jeep", -175, 612, 120],
  // vehicle line at the road's west end, and two by the apron
  ["Truck", -284, 128, 90], ["Truck", -274, 128, 90], ["Truck", -264, 128, 90], ["Jeep", -254, 127, 90], ["Jeep", -246, 127, 90],
  ["Truck", -120, 118, 90], ["Jeep", 92, 140, 270],
  // base furniture: beacons and sirens at the hangar mouth, the alert pad and the batteries
  ["BeaconPole", -27, 18, 0], ["BeaconPole", 27, 18, 0], ["SirenPole", 33, 24, 0],
  ["BeaconPole", 36, 690, 0], ["BeaconPole", 74, 742, 0], ["SirenPole", 80, 700, 0],
  ["BeaconPole", 190, 575, 0], ["BeaconPole", 262, 575, 0], ["SirenPole", 270, 612, 0],
  ["BeaconPole", -190, 430, 0], ["SirenPole", -262, 470, 0], ["BeaconPole", -208, 620, 0],
];
// jersey barrier lines (start x, z, end x, z)
const BARRIERS = [[188, 568, 266, 568], [272, 580, 272, 676], [-262, 428, -188, 428], [-272, 620, -168, 620]];
// interceptors on the alert pad by the threshold, noses toward the runway
const ALERT_JETS = [[48, 708, -150], [64, 728, -150]];

export class MilitaryLayer {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    this.radars = [];
    this.beacons = [];
    this._t = 0;
  }

  async load(world) {
    if (!ENV.military || !(await assetExists(ENV.military))) return false;
    const g = await loadGLTF(ENV.military);
    const protos = {};
    g.scene.children.forEach((r) => { protos[r.name] = r; });
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = this.q.shadows; o.receiveShadow = this.q.shadows;
      [].concat(o.material).forEach((m) => { if (m.map) m.map.anisotropy = this.q.anisotropy; if ("envMapIntensity" in m) m.envMapIntensity = 0.45; });
    });
    this.group = new THREE.Group();
    this.group.name = "MilitaryLayer";
    for (const [name, x, z, heading, elev = 0, scale = 1] of LAYOUT) {
      const p = protos[name];
      if (!p) continue;
      const o = p.clone(true);
      o.position.set(x, 0, z);
      o.rotation.y = THREE.MathUtils.degToRad(heading);
      o.scale.setScalar(scale);
      o.traverse((c) => {
        if (c.name.startsWith("LauncherPivot")) c.rotation.z = elev;
        if (c.name.startsWith("RadarHead")) this.radars.push({ o: c, speed: 0.9 + Math.random() * 0.5, ph: Math.random() * 6 });
      });
      this.group.add(o);
    }
    if (protos.JerseyBarrier) {
      for (const [x0, z0, x1, z1] of BARRIERS) {
        const len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 3.1);
        const yaw = Math.atan2(-(z1 - z0), x1 - x0);
        for (let i = 0; i <= n; i++) {
          const o = protos.JerseyBarrier.clone(true);
          o.position.set(x0 + (x1 - x0) * i / n, 0, z0 + (z1 - z0) * i / n);
          o.rotation.y = yaw + (Math.random() - 0.5) * 0.04;
          this.group.add(o);
        }
      }
    }
    this.scene.add(this.group);
    this.group.updateMatrixWorld(true);
    // a rotating amber beacon at every mount (poles, vehicle cabs)
    this.group.traverse((o) => { if (o.name.startsWith("BeaconMount")) this._addBeacon(o); });
    // interceptors on the alert pad (the parked-jet model the environment already loaded)
    const holder = world.env && world.env._jetHolder;
    if (holder) {
      for (const [x, z, heading] of ALERT_JETS) {
        const j = holder.clone(true);
        j.position.set(x, world.jet.groundY || 2.51, z);
        j.rotation.y = THREE.MathUtils.degToRad(heading) - (world.jet.noseSign < 0 ? Math.PI : 0);
        this.scene.add(j);
      }
    }
    return true;
  }

  _addBeacon(mount) {
    if (!this._beamGeo) {
      this._beamGeo = new THREE.ConeGeometry(0.45, 5, 14, 1, true);
      this._beamGeo.translate(0, -2.5, 0);
      this._beamGeo.rotateZ(Math.PI / 2);                     // apex at the lamp, opening along +x
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const gx = c.getContext("2d"), grd = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.3, "rgba(255,255,255,0.4)"); grd.addColorStop(1, "rgba(255,255,255,0)");
      gx.fillStyle = grd; gx.fillRect(0, 0, 64, 64);
      this._glowTex = new THREE.CanvasTexture(c);
      // the beam fades out along its length (cone uv.y: 1 at the lamp, 0 at the open end)
      const f = document.createElement("canvas"); f.width = 4; f.height = 64;
      const fx = f.getContext("2d"), lg = fx.createLinearGradient(0, 0, 0, 64);
      lg.addColorStop(0, "rgba(255,255,255,1)"); lg.addColorStop(1, "rgba(255,255,255,0)");
      fx.fillStyle = lg; fx.fillRect(0, 0, 4, 64);
      this._fadeTex = new THREE.CanvasTexture(f);
    }
    const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.7, 0.12), transparent: true, opacity: 0.07, alphaMap: this._fadeTex,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const rot = new THREE.Group();
    const b1 = new THREE.Mesh(this._beamGeo, beamMat), b2 = new THREE.Mesh(this._beamGeo, beamMat);
    b2.rotation.y = Math.PI;
    // by day a rotating beacon shows as its flash, not as visible shafts: the beams stay out of the sky
    rot.add(b1, b2); b1.visible = b2.visible = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._glowTex, color: new THREE.Color(3.2, 1.4, 0.25),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(1.1);
    const holder = new THREE.Group();
    mount.getWorldPosition(holder.position);
    holder.add(rot, glow);
    this.scene.add(holder);
    this.beacons.push({ rot, glow, ph: Math.random() * 6.28, speed: 3.8 + Math.random() * 0.8, pos: holder.position });
  }

  update(dt, camera) {
    this._t += dt;
    for (const r of this.radars) r.o.rotation.y = this._t * r.speed + r.ph;
    const to = this._v || (this._v = new THREE.Vector3());
    for (const b of this.beacons) {
      const a = this._t * b.speed + b.ph;
      b.rot.rotation.y = a;
      // the flash: brightest when a beam swings round to face the camera
      to.subVectors(camera.position, b.pos).setY(0).normalize();
      const facing = Math.max(Math.abs(Math.cos(a) * to.x - Math.sin(a) * to.z), 0);
      const f = Math.pow(facing, 10);
      b.glow.material.opacity = 0.35 + 0.65 * f;
      b.glow.scale.setScalar(0.9 + 2.2 * f);
    }
  }
}
