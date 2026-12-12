import * as THREE from "three";
import { AnimationMixer } from "three";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import { prepModel } from "./materials.js";

/* The pilot. Fully procedural rig is the fallback; when the Mixamo mocap GLBs
   are present (idle / walk / smoke — identical Ch15 skeleton) an AnimationMixer
   with crossfaded clips drives a real character. The cigar + lighter attach to a
   scale-compensated anchor parented to the mixamorig:RightHand bone, and smoke
   originates from the head bone. The Ch15 white-emissive material is neutralized
   so the character doesn't glow in the dark scene. */

const HAND_BONE = "mixamorig:RightHand";
const HEAD_BONE = "mixamorig:Head";

export class Pilot {
  constructor(scene, quality) {
    this.q = quality;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.usingGLB = false;
    this.walking = false;
    this.walkPhase = 0;
    this._t = 0;
    this.joints = {};
    this.grind = 0;          // 0..1: right-foot twist (stubbing out the cigar)
    this.walkStyle = 1;      // 0 = the mocap walk as captured, 1 = the dominant walk layered on it
    // arm IK targets in root space (the cinematic drives t and w with tweens)
    this.ikR = { w: 0, t: new THREE.Vector3(-0.12, 1.3, 0.12), pole: new THREE.Vector3(-0.6, 0.8, -0.4) };
    this.ikL = { w: 0, t: new THREE.Vector3(0.12, 1.3, 0.12), pole: new THREE.Vector3(0.6, 0.8, -0.4) };
    for (let i = 1; i <= 8; i++) this["_t" + i] = new THREE.Vector3();
    this._buildProcedural();
    // Unified anchors (procedural defaults; GLB overrides)
    this.handAnchor = this.handAnchorR;
  }

  // ---------- procedural rig (fallback) ----------
  _limb(parent, size, color, pos, rough = 0.7) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.1 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    const pivot = new THREE.Group();
    pivot.position.set(pos[0], pos[1], pos[2]);
    mesh.position.set(0, -size[1] / 2, 0);
    pivot.add(mesh); parent.add(pivot);
    return pivot;
  }

  _buildProcedural() {
    const suit = 0x2b3540, suitDark = 0x1f272f, helmet = 0x3a444d, visor = 0x0c1418, skin = 0xb98a63;
    this.joints.hips = new THREE.Group(); this.joints.hips.position.y = 1.86; this.root.add(this.joints.hips);
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.4, 0.42), new THREE.MeshStandardMaterial({ color: suitDark, roughness: 0.7 }));
    pelvis.castShadow = true; this.joints.hips.add(pelvis);
    this.joints.spine = this._limb(this.joints.hips, [0.6, 0.55, 0.4], suit, [0, 0.2, 0]);
    this.joints.chest = this._limb(this.joints.spine, [0.72, 0.6, 0.44], suit, [0, 0.5, 0]);
    this.joints.neck = this._limb(this.joints.chest, [0.18, 0.18, 0.18], skin, [0, 0.58, 0]);
    this.joints.head = new THREE.Group(); this.joints.head.position.set(0, 0.18, 0); this.joints.neck.add(this.joints.head);
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), new THREE.MeshStandardMaterial({ color: skin, roughness: 0.6 }));
    headMesh.position.y = 0.18; headMesh.castShadow = true; this.joints.head.add(headMesh);
    this.helmet = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 14), new THREE.MeshStandardMaterial({ color: helmet, roughness: 0.35, metalness: 0.3 }));
    this.helmet.position.y = 0.2; this.helmet.scale.set(1, 1.05, 1.05); this.helmet.castShadow = true; this.joints.head.add(this.helmet);
    const visorMesh = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12, -0.6, 1.2, Math.PI * 0.35, Math.PI * 0.4),
      new THREE.MeshStandardMaterial({ color: visor, roughness: 0.15, metalness: 0.6, emissive: 0x0a1a1f, emissiveIntensity: 0.4 }));
    visorMesh.position.set(0, 0.2, 0.02); visorMesh.rotation.y = Math.PI; this.joints.head.add(visorMesh);
    this.joints.armL = this._limb(this.joints.chest, [0.16, 0.5, 0.16], suit, [0.44, 0.42, 0]);
    this.joints.foreL = this._limb(this.joints.armL, [0.14, 0.46, 0.14], suit, [0, -0.5, 0]);
    this.joints.handL = this._limb(this.joints.foreL, [0.14, 0.16, 0.12], skin, [0, -0.46, 0]);
    this.joints.armR = this._limb(this.joints.chest, [0.16, 0.5, 0.16], suit, [-0.44, 0.42, 0]);
    this.joints.foreR = this._limb(this.joints.armR, [0.14, 0.46, 0.14], suit, [0, -0.5, 0]);
    this.joints.handR = this._limb(this.joints.foreR, [0.14, 0.16, 0.12], skin, [0, -0.46, 0]);
    this.joints.thighL = this._limb(this.joints.hips, [0.2, 0.7, 0.22], suitDark, [0.18, -0.2, 0]);
    this.joints.shinL = this._limb(this.joints.thighL, [0.17, 0.68, 0.19], suitDark, [0, -0.7, 0]);
    this.joints.footL = this._limb(this.joints.shinL, [0.2, 0.16, 0.42], 0x14181b, [0, -0.66, 0.08]);
    this.joints.thighR = this._limb(this.joints.hips, [0.2, 0.7, 0.22], suitDark, [-0.18, -0.2, 0]);
    this.joints.shinR = this._limb(this.joints.thighR, [0.17, 0.68, 0.19], suitDark, [0, -0.7, 0]);
    this.joints.footR = this._limb(this.joints.shinR, [0.2, 0.16, 0.42], 0x14181b, [0, -0.66, 0.08]);
    this.joints.armL.rotation.z = -0.12; this.joints.armR.rotation.z = 0.12;
    this.joints.foreL.rotation.x = 0.15; this.joints.foreR.rotation.x = 0.15;
    this.handAnchorR = new THREE.Group(); this.handAnchorR.position.set(0, -0.16, 0.02); this.joints.handR.add(this.handAnchorR);
    this.mouthAnchor = new THREE.Group(); this.mouthAnchor.position.set(0, 0.14, 0.22); this.joints.head.add(this.mouthAnchor);
  }

  // ---------- Mixamo mocap path ----------
  applyGLB(gltfs) {
    if (!gltfs.idle) return false;
    try {
      const model = skeletonClone(gltfs.idle.scene);
      prepModel(model, { shadows: this.q.shadows, aniso: this.q.anisotropy });
      // Neutralize Ch15 white emissive + calm reflections so it reads in the dark
      model.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if (!m) return;
          if (m.emissive) { m.emissive.setRGB(0, 0, 0); m.emissiveIntensity = 0; }
          if ("envMapIntensity" in m) m.envMapIntensity = 0.5;
          if ("roughness" in m) m.roughness = Math.max(m.roughness ?? 1, 0.72);   // flight suit and webbing: fabric, not chrome
          if ("metalness" in m) m.metalness = Math.min(m.metalness ?? 0, 0.12);
          // the packed roughness/metal map multiplies those factors back down to a gloss: drop it, keep it matte
          if (m.roughnessMap) m.roughnessMap = null;
          if (m.metalnessMap) m.metalnessMap = null;
          m.needsUpdate = true;
        });
      });

      // Scale to ~1.8m, feet on floor. A skinned mesh is measured through its bones, so the whole
      // hierarchy and skeleton must be current first: measuring straight after loading read stale
      // bone matrices (~4 mm tall) and blew the pilot up ~450x, filling the frame in scenes 5-8.
      const measure = (obj) => {
        obj.updateMatrixWorld(true);
        obj.traverse((o) => { if (o.isSkinnedMesh) { o.skeleton.update(); o.computeBoundingBox(); } });
        return new THREE.Box3().setFromObject(obj);
      };
      let box = measure(model);
      const size = new THREE.Vector3(); box.getSize(size);
      const S = 1.8 / (size.y || 1.8);
      model.scale.setScalar(S);
      box = measure(model);
      model.position.y -= box.min.y;

      this.joints.hips.visible = false;   // hide procedural rig
      this.root.add(model);
      this.model = model; this._S = S;

      // Locate bones
      // GLTFLoader strips ':' from node names (mixamorig:RightHand -> mixamorigRightHand): match either way
      this.handBone = null; this.headBone = null;
      const bones = {};
      model.traverse((o) => { if (o.name) bones[o.name.replace(/[:_]/g, "")] = o; });
      const bone = (n) => bones[n.replace(/[:_]/g, "")] || null;
      this.handBone = bone(HAND_BONE);
      this.headBone = bone(HEAD_BONE);
      this.footBone = bone("mixamorig:RightToeBase") || bone("mixamorig:RightFoot");
      this.upLegBone = bone("mixamorig:RightUpLeg");
      this.legBone = bone("mixamorig:RightLeg");
      this.B = {};
      ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm",
        "LeftHand", "RightArm", "RightForeArm", "RightHand", "LeftFoot", "RightFoot", "LeftUpLeg", "RightUpLeg"].forEach((n) => { this.B[n] = bone("mixamorig:" + n); });
      // Props hang off bone anchors that cancel the bone's real world scale (model scale x the armature's own
      // 0.01): assuming the model scale alone left the cigar and lighter ~100x too small to see.
      model.updateMatrixWorld(true);
      const anchor = (b, x, y, z) => {
        const ws = b.getWorldScale(new THREE.Vector3()).x || 1;
        const a = new THREE.Object3D();
        a.scale.setScalar(1 / ws);
        a.position.set(x / ws, y / ws, z / ws);       // offsets in metres along the bone's axes
        b.add(a);
        return a;
      };
      if (this.B.LeftHand) this.handAnchorL = anchor(this.B.LeftHand, 0.0, 0.09, 0.03);
      if (!this.handBone) console.warn("pilot: right-hand bone not found; props stay on the procedural hand");

      // Scale-compensated anchors parented to bones (so props render at world scale)
      if (this.handBone) {
        this.handAnchor = anchor(this.handBone, 0.0, 0.09, 0.03);   // between the fingers
      }
      if (this.headBone) this.mouthAnchor = anchor(this.headBone, 0.0, 0.03, 0.12);    // the lips (0.075 put them at the goggles)   // the lips: up and forward of the head joint

      // Mixer + clips (all three share the skeleton; each file has one clip)
      this.mixer = new AnimationMixer(model);
      this.actions = {};
      const add = (name, gltf, inPlace = false) => {
        let c = gltf && gltf.animations && gltf.animations[0];
        if (!c) return;
        if (inPlace) { c = c.clone(); c.tracks = c.tracks.filter((t) => !/Hips\.position$/i.test(t.name)); } // remove root motion
        this.actions[name] = this.mixer.clipAction(c);
      };
      add("idle", gltfs.idle);
      // "Warrior Idle" spreads both arms in a flex from ~3.8 to 6.8 s, which reads as a T-pose in the cockpit and
      // under the cigar choreography: loop only its calm stretch (7.0-11.6 s)
      if (this.actions.idle) {
        const full = this.actions.idle.getClip();
        const calm = THREE.AnimationUtils.subclip(full, "idleCalm", 210, 348, 30);
        if (calm.duration > 1) this.actions.idle = this.mixer.clipAction(calm);
      }
      add("walk", gltfs.walk, true);   // in-place: camera-framing tween owns travel
      add("smoke", gltfs.smoke);
      this.usingGLB = true;
      this.playClip("idle", 0);
      return true;
    } catch (e) { console.warn("Pilot mocap failed, using procedural rig", e); return false; }
  }

  playClip(name, fade = 0.4) {
    if (!this.usingGLB || !this.actions || !this.actions[name]) return;
    const next = this.actions[name];
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(fade).play();
    if (this._current && this._current !== next) this._current.fadeOut(fade);
    this._current = next;
  }

  setWalking(on) {
    this.walking = on;
    if (this.usingGLB) { this.playClip(on ? "walk" : "idle", 0.35); if (on && this.walkStyle) this._current.setEffectiveTimeScale(this.walkSpeed || 0.84); }
  }

  /** The dominant walk on top of the mocap: torso counter-twist and shoulder roll locked to the feet, chest up,
      chin level. d > 0 while the left foot leads. */
  _swagger(dt) {
    const B = this.B;
    if (!B.LeftFoot || !B.RightFoot || !B.Spine1) return;
    this.root.updateMatrixWorld(true);
    const l = this.root.worldToLocal(B.LeftFoot.getWorldPosition(this._v3 || (this._v3 = new THREE.Vector3())));
    const lz = l.z;
    const r = this.root.worldToLocal(B.RightFoot.getWorldPosition(this._v4 || (this._v4 = new THREE.Vector3())));
    const d = THREE.MathUtils.clamp((lz - r.z) / (this._S ? 1 : 1), -0.6, 0.6);
    this._sw = (this._sw ?? d) + (d - (this._sw ?? d)) * Math.min(1, dt * 10);
    const k = this.walkStyle, w = this._sw;
    B.Spine1.rotateY(0.22 * w * k);                 // shoulders counter-rotate against the hips
    if (B.Spine2) { B.Spine2.rotateY(0.16 * w * k); B.Spine2.rotateZ(-0.1 * w * k); B.Spine2.rotateX(-0.07 * k); }
    if (B.LeftShoulder) B.LeftShoulder.rotateZ(0.09 * w * k);
    if (B.RightShoulder) B.RightShoulder.rotateZ(0.09 * w * k);
    if (B.Neck) { B.Neck.rotateY(-0.3 * w * k); B.Neck.rotateX(-0.05 * k); }      // head stays on target
    if (B.Hips) B.Hips.rotateZ(0.05 * w * k);
  }

  /** Two-bone IK for an arm: shoulder-elbow-wrist reach `ik.t` (root space), elbow toward `ik.pole`, blended by ik.w. */
  _ikArm(side, ik) {
    const B = this.B, A = B[side + "Arm"], F = B[side + "ForeArm"], H = B[side + "Hand"];
    if (!A || !F || !H) return;
    const T = this.root.localToWorld(this._t1.copy(ik.t));
    const Pw = this.root.localToWorld(this._t2.copy(ik.pole));
    const solve = (tgt) => {
      const S = A.getWorldPosition(this._t3), E = F.getWorldPosition(this._t4), W = H.getWorldPosition(this._t5);
      const a = S.distanceTo(E), b = E.distanceTo(W);
      const toT = this._t6.subVectors(tgt, S);
      const c = THREE.MathUtils.clamp(toT.length(), Math.abs(a - b) + 0.01, a + b - 0.002);
      toT.normalize();
      const n = this._t7.subVectors(Pw, S).cross(toT).normalize();
      const ang = Math.acos(THREE.MathUtils.clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1));
      const e1 = toT.clone().applyAxisAngle(n, ang), e2 = toT.clone().applyAxisAngle(n, -ang);
      const toPole = this._t8.subVectors(Pw, S).normalize();
      const eDir = e1.dot(toPole) > e2.dot(toPole) ? e1 : e2;
      this._rotTo(A, E.clone().sub(S).normalize(), eDir, ik.w);
      const E2 = F.getWorldPosition(this._t4), W2 = H.getWorldPosition(this._t5);
      this._rotTo(F, W2.clone().sub(E2).normalize(), tgt.clone().sub(E2).normalize(), ik.w);
    };
    // a held pistol sets the hand's world rotation (ik.handQ, weight ik.handQW) so it wraps round the grip
    const orient = () => {
      if (!ik.handQ || !(ik.handQW > 0)) return;
      const qw = H.getWorldQuaternion(new THREE.Quaternion()).slerp(ik.handQ, Math.min(1, ik.handQW * ik.w));
      H.quaternion.copy(H.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(qw));
      H.updateMatrixWorld(true);
    };
    solve(T); orient();
    // the target is where the held prop should be (the anchor between the fingers, or ik.anchor), not the wrist:
    // correct by the wrist-to-anchor offset and solve again, or the cigar ends up at the nose
    const anchor = ik.anchor || (side === "Right" ? this.handAnchor : this.handAnchorL);
    if (anchor && anchor.parent === H) {
      const off = anchor.getWorldPosition(new THREE.Vector3()).sub(H.getWorldPosition(new THREE.Vector3()));
      solve(T.clone().sub(off)); orient();
    }
    if (ik.handTwist) { H.rotateX(ik.handTwist * ik.w); H.updateMatrixWorld(true); }
  }

  /** Turn a bone so its world direction `from` points along `to` (weighted). */
  _rotTo(bone, from, to, w) {
    const dq = new THREE.Quaternion().setFromUnitVectors(from, to);
    if (w < 1) dq.slerp(new THREE.Quaternion(), 1 - w);
    const qw = bone.getWorldQuaternion(new THREE.Quaternion());
    const qp = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(qp.invert().multiply(dq.multiply(qw)));
    bone.updateMatrixWorld(true);
  }

  lookAtYaw(worldPoint) {
    const dx = worldPoint.x - this.root.position.x, dz = worldPoint.z - this.root.position.z;
    this.targetYaw = Math.atan2(dx, dz);
  }

  handWorld(out = new THREE.Vector3()) { return (this.handAnchor || this.root).getWorldPosition(out); }
  mouthWorld(out = new THREE.Vector3()) { return (this.mouthAnchor || this.root).getWorldPosition(out); }
  footWorld(out = new THREE.Vector3()) { return (this.footBone || this.joints.footR || this.root).getWorldPosition(out); }
  /** Distance from the hand anchor to the mouth (a draw on the cigar when it is under ~0.2 m). */
  handToMouth() {
    if (!this._v1) { this._v1 = new THREE.Vector3(); this._v2 = new THREE.Vector3(); }
    return this.handWorld(this._v1).distanceTo(this.mouthWorld(this._v2));
  }
  /** Unit vector the face points along (for exhaled smoke). */
  faceDir(out = new THREE.Vector3()) {
    return out.set(0, -0.15, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.root.rotation.y).normalize();
  }

  update(dt) {
    this._t += dt;
    if (this.mixer) this.mixer.update(dt);
    if (this.usingGLB && this.B) {
      if (this.walking && this.walkStyle) this._swagger(dt);
      this.root.updateMatrixWorld(true);
      if (this.ikR.w > 0.001) this._ikArm("Right", this.ikR);
      if (this.ikL.w > 0.001) this._ikArm("Left", this.ikL);
    }
    // grinding a stub out: the right leg twists about its own axis so the toe sweeps side to side
    if (this.grind > 0.001 && this.upLegBone) {
      const w = Math.sin(this._t * 12.5) * 0.42 * this.grind;
      this.upLegBone.rotateY(w);
      if (this.legBone) this.legBone.rotateY(w * 0.4);
    }
    if (this.targetYaw != null) {
      let d = this.targetYaw - this.root.rotation.y;
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      this.root.rotation.y += d * Math.min(1, dt * 4);
    }
    if (this.usingGLB) return;

    const j = this.joints;
    if (this.walking) {
      this.walkPhase += dt * 7.5; const p = this.walkPhase, sw = 0.6;
      j.thighL.rotation.x = Math.sin(p) * sw; j.thighR.rotation.x = Math.sin(p + Math.PI) * sw;
      j.shinL.rotation.x = Math.max(0, Math.sin(p - 0.6)) * 0.9; j.shinR.rotation.x = Math.max(0, Math.sin(p + Math.PI - 0.6)) * 0.9;
      j.armL.rotation.x = Math.sin(p + Math.PI) * 0.5; j.armR.rotation.x = Math.sin(p) * 0.5;
      j.hips.position.y = 1.86 + Math.abs(Math.sin(p)) * 0.05; j.chest.rotation.y = Math.sin(p) * 0.06;
    } else {
      const ease = Math.min(1, dt * 4);
      ["thighL", "thighR", "shinL", "shinR"].forEach((k) => (j[k].rotation.x += (0 - j[k].rotation.x) * ease));
      const b = Math.sin(this._t * 1.6) * 0.02; j.chest.scale.setScalar(1 + b);
      j.hips.position.y += (1.86 - j.hips.position.y) * ease;
      if (!this._heroLock) {
        j.armL.rotation.x += (Math.sin(this._t * 1.2) * 0.04 - j.armL.rotation.x) * ease;
        j.armR.rotation.x += (Math.sin(this._t * 1.2 + 1) * 0.04 - j.armR.rotation.x) * ease;
      }
    }
  }
}
