import * as THREE from "three";

/** Layer a {map,roughnessMap,normalMap} set (see world/textures.js) onto a
    MeshStandardMaterial param object. `color` still tints the map so the
    scene's existing moody palette (COL.*) is preserved — the maps only add
    surface detail (grain, seams, rivets), not a new base hue. */
function applyTex(params, tex) {
  if (!tex) return;
  if (tex.map) params.map = tex.map;
  if (tex.roughnessMap) params.roughnessMap = tex.roughnessMap;
  if (tex.normalMap) {
    params.normalMap = tex.normalMap;
    const s = tex.normalScale ?? 1;
    params.normalScale = new THREE.Vector2(s, s);
  }
}

export function metal(color, rough = 0.5, metal = 0.9, tex = null) {
  const params = { color, roughness: rough, metalness: metal };
  applyTex(params, tex);
  return new THREE.MeshStandardMaterial(params);
}

export function matte(color, rough = 0.9, tex = null) {
  const params = { color, roughness: rough, metalness: 0.05 };
  applyTex(params, tex);
  return new THREE.MeshStandardMaterial(params);
}

export function emissive(color, intensity = 1.6) {
  return new THREE.MeshStandardMaterial({
    color: 0x0a0a0a, emissive: color, emissiveIntensity: intensity, roughness: 0.4, metalness: 0.2,
  });
}

/** Screen material driven by a canvas texture (radar / MFD panels). */
export function screenCanvas(w = 512, h = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  return { canvas, ctx, tex, mat };
}

/** Give an untextured GLB (e.g. an AI-generated mesh exported as one white material) a real
    surface. Meshes that already carry a base-colour map are left alone. */
export function paintUntextured(root, { color, roughness = 0.6, metalness = 0 }) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => {
      if (!m || m.map) return;
      if (m.color) m.color.set(color);
      if ("roughness" in m) m.roughness = roughness;
      if ("metalness" in m) m.metalness = metalness;
      m.needsUpdate = true;
    });
  });
  return root;
}

/** True for models built for this scene (tools/blender/*_build.py): the root carries the glTF extras
    { cp_native: 1 }, which means "authored in scene coordinates with final materials: place as-is". */
export function isNativeModel(root) {
  let native = false;
  root.traverse((o) => { if (o.userData && o.userData.cp_native) native = true; });
  return native;
}

/** True when no mesh in the model has a base-colour map (e.g. an untextured AI mesh). */
export function isUntextured(root) {
  let textured = false;
  root.traverse((o) => {
    if (!o.isMesh) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m && m.map) textured = true; });
  });
  return !textured;
}

/** Apply anisotropy + shadow flags across a loaded GLB. */
export function prepModel(root, { shadows = true, aniso = 4 } = {}) {
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = shadows;
      o.receiveShadow = shadows;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => { if (m && m.map) m.map.anisotropy = aniso; });
    }
  });
  return root;
}
