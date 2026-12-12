import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js"; // RGBELoader is deprecated (r180)

let _gltf = null;
export function gltfLoader() {
  if (_gltf) return _gltf;
  const draco = new DRACOLoader();
  draco.setDecoderPath("lib/three/addons/libs/draco/");
  _gltf = new GLTFLoader();
  _gltf.setDRACOLoader(draco);
  return _gltf;
}

const _rgbe = new HDRLoader();

/** HEAD-check whether an asset actually exists (so we can pick procedural fallback fast). */
export async function assetExists(url) {
  try {
    const res = await fetch(url, { method: "HEAD", cache: "no-cache" });
    return res.ok;
  } catch (e) {
    return false;
  }
}

export function loadGLTF(url, onProgress) {
  return new Promise((resolve, reject) => {
    gltfLoader().load(url, resolve, onProgress, reject);
  });
}

export function loadHDR(url) {
  return new Promise((resolve, reject) => {
    _rgbe.load(url, (tex) => { tex.mapping = THREE.EquirectangularReflectionMapping; resolve(tex); }, undefined, reject);
  });
}
