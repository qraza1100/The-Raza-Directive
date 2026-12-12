import * as THREE from "three";
import { PROPS, SURFACES } from "../assets/manifest.js";
import { assetExists, loadGLTF } from "../assets/loaders.js";

/* Set dressing from Poly Haven (CC0): crates, tool chests, jerrycans, barrels, tyres, a cart, a compressor and a
   boarding ladder at the cockpit, kept clear of the jet, the pilot's walk and the film's camera lines. Also puts
   worn concrete on the hangar floor and riveted plate on the hangar doors. Replaces the box stand-ins in props.js. */

// [prop, x, z, yaw (deg), y lift, extra rotation [x, z] (deg), scale]
const LAYOUT = [
  // hall, left wall, back half: a stacked crate pile, fuel cans, drums, the compressor
  ["crate", -18.6, -23.0, 90], ["crate", -18.6, -23.0, 87, 0.3], ["crate", -18.55, -23.05, 93, 0.6],
  ["crate", -18.5, -20.6, 91], ["crate", -18.5, -20.6, 88, 0.3],
  ["jerrycan", -17.0, -18.6, 12], ["jerrycan", -16.6, -18.7, 2], ["jerrycan", -16.8, -18.2, -24], ["jerrycan", -17.3, -18.1, 40],
  ["barrel", -19.0, -16.2, 0], ["barrel", -18.4, -15.6, 40], ["barrel", -19.1, -15.0, 10],
  ["compressor", -16.2, -12.6, 70],
  // hall, right wall: tool chests and a parts cart by the wing, tyres stacked flat
  ["chest", 17.9, -10.0, -90], ["chest", 17.9, -9.2, -90], ["chest", 17.9, -10.0, -90, 0.65],
  ["cart", 15.6, -14.2, -100],
  ["tyre", 19.0, -20.5, 0, 0.08, [90, 0]], ["tyre", 19.05, -20.45, 30, 0.24, [90, 0]], ["tyre", 18.95, -20.55, 75, 0.4, [90, 0]],
  ["barrel", 19.1, -24.0, 0], ["barrel", 18.5, -24.4, 25],
  // boarding ladder leaning on the fuselage under the cockpit (right side)
  ["ladder", 2.6, -8.85, 90, 0, [-15, 0], 1.4],
  // apron, either side of the mouth, off the taxi line
  ["barrel", 21.0, 15.5, 0], ["barrel", 21.6, 16.1, 30], ["barrel", 21.1, 16.7, 60],
  ["crate", -21.0, 18.0, 8], ["crate", -21.0, 18.0, 12, 0.3], ["jerrycan", -19.8, 19.2, 0], ["jerrycan", -19.4, 19.0, 20],
];

export async function applyDressing(world, quality) {
  const loader = new THREE.TextureLoader();
  const tex = (url, srgb, repeat) => {
    const t = loader.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = quality.anisotropy;
    t.repeat.set(repeat[0], repeat[1]);
    return t;
  };
  const surface = async (set, repeat) => {
    if (!(await assetExists(set.albedo))) return null;
    return { map: tex(set.albedo, true, repeat), normalMap: tex(set.normal, false, repeat), roughnessMap: tex(set.rough, false, repeat) };
  };

  // hangar floor: worn concrete, ~4 m per tile
  const fl = world.hangar.floor;
  if (fl) {
    const [W, D] = world.hangar.floorSize;
    const s = await surface(SURFACES.concrete, [W / 4, D / 4]);
    if (s) {
      fl.material = new THREE.MeshStandardMaterial({ ...s, color: 0x666a6e, roughness: 1, metalness: 0,
        normalScale: new THREE.Vector2(1.2, 1.2), envMapIntensity: 0.25 });
    }
  }
  // hangar doors: riveted plate
  const plate = await surface(SURFACES.metalPlate, [0.5, 0.5]);
  if (plate) {
    for (const door of [world.hangar.doorL, world.hangar.doorR]) {
      if (!door) continue;
      door.traverse((o) => {
        if (!o.isMesh) return;
        o.material = new THREE.MeshStandardMaterial({ ...plate, color: 0x8c949a, metalness: 0.6, roughness: 1, envMapIntensity: 0.5 });
      });
    }
  }

  // props
  const names = [...new Set(LAYOUT.map((l) => l[0]))];
  const protos = {};
  await Promise.all(names.map(async (n) => {
    if (!PROPS[n] || !(await assetExists(PROPS[n]))) return;
    const g = await loadGLTF(PROPS[n]);
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = quality.shadows; o.receiveShadow = quality.shadows;
      [].concat(o.material).forEach((m) => { if (m.map) m.map.anisotropy = quality.anisotropy; if ("envMapIntensity" in m) m.envMapIntensity = 0.5; });
    });
    protos[n] = g.scene;
  }));
  if (!Object.keys(protos).length) return false;
  const group = new THREE.Group();
  group.name = "Dressing";
  for (const [n, x, z, yaw, lift = 0, rot = [0, 0], scale = 1] of LAYOUT) {
    if (!protos[n]) continue;
    const o = protos[n].clone(true);
    o.position.set(x, lift, z);
    o.rotation.set(THREE.MathUtils.degToRad(rot[0]), THREE.MathUtils.degToRad(yaw), THREE.MathUtils.degToRad(rot[1]), "YXZ");
    o.scale.setScalar(scale);
    group.add(o);
    if (n === "ladder") { world.ladder = o; o.visible = false; }   // wheeled up once the jet has parked (scene 5)
  }
  world.scene.add(group);
  world.dressing = group;
  if (world.props.dressing) world.props.dressing.visible = false;   // the box stand-ins
  return true;
}
