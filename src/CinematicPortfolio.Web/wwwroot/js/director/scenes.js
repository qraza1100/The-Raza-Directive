import { gsap } from "../vendor-gsap.js";
import * as THREE from "three";
import { ANCHORS } from "../world/config.js";
import { groundHeightAtPitch } from "../world/jet.js";
import { FlightPath, placeJet, Lag, smooth, mix } from "./flight.js";
import { PATH_A, PATH_B, PATH_C, PATH_D, CAM_B, CAM_C, CAM_D } from "./flightPaths.js";

/* Eight scenes as GSAP timelines plus per-frame shot callbacks. Cuts between scenes (fade to black + drum hit)
   come from the Timeline; cuts inside a scene are hard cuts between shots.
   1  valley run: parallel tracking down the valley, a barrel roll past a telephoto camera, a low pass down the
      runway and a climbing turn over the hangar hill into the sun
   2  radar
   3  landing: tracking on final with the gear coming down, touchdown and braking from the runway side, a low
      tracking shot at wheel height as it rolls out toward the hangar
   4  taxi into the hangar, seen from inside, engines spool down
   5  canopy opens, the pilot stands up in the cockpit; then walks out toward the mouth
   6  the cigar: lighter, ember, smoke, ash, then dropped and ground out under the boot
   7  portfolio orbit, 8 interactive */

const TMP = new THREE.Vector3();
const TMP2 = new THREE.Vector3();

function seq(ctx, build) {
  return new Promise((resolve) => {
    const tl = gsap.timeline({ onComplete: resolve });
    ctx.killActive = () => { tl.kill(); resolve(); };
    build(tl);
  });
}
const cam = (tl, rig, px, py, pz, lx, ly, lz, dur, at = 0, ease = "power3.inOut") => {
  tl.to(rig.desired, { x: px, y: py, z: pz, duration: dur, ease }, at);
  tl.to(rig.desiredLook, { x: lx, y: ly, z: lz, duration: dur, ease }, at);
};
const drive = (tl, p, to, dur, at, setter, ease = "power2.inOut") => tl.to(p, { v: to, duration: dur, ease, onUpdate: () => setter(p.v) }, at);
const P = (v = 0) => ({ v });
const lens = (tl, rig, fov, dur, at, ease = "power2.inOut") => tl.to(rig, { fov, duration: dur, ease }, at);

// ================= SCENE 1 — valley run =================
function scene1_sky(ctx) {
  const { rig, world, audio, subtitles, quality } = ctx;
  const jet = world.jet, parts = world.particles, d = ctx.dscale, calm = quality.reducedMotion;
  world.sky.setSun(4.5, 118);
  if (world.lighting.isGolden) { world.lighting.daylight(); world.runway.setLights(true); }
  else { world.lighting.sun.intensity = 1.8; world.lighting.hemi.intensity = 0.22; }
  parts.setDustVisible(false);
  world.pilot.root.visible = false;

  jet.resetPose(); jet.setGear(0); jet.setCanopy(0); jet.setEngine(1); jet.setAfterburner(1); jet.flaps = 0;
  if (world.ladder) world.ladder.visible = false;
  const A = new FlightPath(PATH_A, 190), B = new FlightPath(PATH_B, 185), C = new FlightPath(PATH_C, 200), D = new FlightPath(PATH_D, 210);
  const TA = 5.6, TB = 3.9, TD = 4.3, TC = 6.3, T = TA + TB + TD + TC;
  const PASS_B = 3.35, PASS_C = 3.25, PASS_D = 2.67;   // when the jet is abeam each camera
  const f = {}, aim = new Lag(), cpos = new THREE.Vector3(), look = new THREE.Vector3();
  const camB = new THREE.Vector3(...CAM_B), camC = new THREE.Vector3(...CAM_C), camD = new THREE.Vector3(...CAM_D);
  const toJet = new THREE.Vector3();
  let shot = -1;
  const vapour = (k) => parts.setVaporSources(k > 0.02 ? jet.wingtipsWorld() : null, k);

  const shotA = (t) => {                                // camera ship flying formation on the left
    A.frame(t * A.speed, f, 0.7);
    placeJet(jet, f);
    const along = mix(-70, 2, smooth(0, 3.6, t)) - 14 * smooth(3.8, TA, t);
    cpos.copy(f.pos).addScaledVector(f.right0, -50).addScaledVector(f.fwd, along).addScaledVector(f.up0, 5);
    look.copy(f.pos).addScaledVector(f.fwd, 6);
    rig.fov = mix(40, 30, smooth(0, TA, t));
    rig.roll = calm ? 0 : -0.14 * f.bank;
    rig.lock(cpos, look);
    vapour(Math.max(0, Math.abs(f.bank) - 0.85) * 1.5);
  };
  const shotB = (t, dt) => {                            // telephoto from the valley floor: barrel roll, then the pass
    B.frame(t * B.speed, f);
    const roll = Math.PI * 2 * smooth(1.05, 2.55, t);
    placeJet(jet, f, roll, 9);
    look.copy(aim.to(jet.group.position, 11, dt));
    rig.fov = t < 2.7 ? mix(24, 9, smooth(0.4, 1.4, t)) : mix(9, 52, smooth(2.7, PASS_B + 0.15, t));
    rig.roll = 0;
    rig.lock(camB, look);
    vapour(roll > 0.05 && roll < 6.2 ? 0.9 : 0);
  };
  const shotD = (t, dt) => {                            // on the ground among the birches: it goes over, the crowns whip
    D.frame(t * D.speed, f, 0.5);
    placeJet(jet, f);
    toJet.subVectors(jet.group.position, camD).normalize();
    if (toJet.y < 0.42) { toJet.y = 0.42; toJet.normalize(); }          // keep looking up through the canopy
    const rate = t < PASS_D - 0.5 ? 5 : t < PASS_D + 0.6 ? 14 : 4;
    look.copy(aim.to(TMP2.copy(camD).addScaledVector(toJet, 40), rate, dt));
    rig.fov = t < PASS_D ? mix(64, 58, smooth(0, PASS_D, t)) : mix(58, 70, smooth(PASS_D, PASS_D + 0.5, t));
    rig.roll = calm ? 0 : -0.06 * Math.sin(t * 1.3);
    rig.lock(camD, look);
  };
  const shotC = (t, dt) => {                            // runway side: head-on, whip-pan on the pass, climb into the sun
    C.frame(t * C.speed, f, 0.6);
    placeJet(jet, f);
    const rate = t < PASS_C - 0.6 ? 7 : t < PASS_C + 0.7 ? 15 : 7;
    look.copy(aim.to(jet.group.position, rate, dt));
    rig.fov = t < PASS_C ? mix(11, 50, smooth(1.0, PASS_C, t)) : mix(50, 24, smooth(PASS_C + 0.4, TC, t));
    rig.roll = 0;
    rig.lock(camC, look);
    vapour(t > PASS_C + 0.3 && t < PASS_C + 2.2 ? 0.7 : 0);
  };

  audio.loop("distantFlight");
  audio.fadeTo("distantFlight", 0.3, 0.2);
  subtitles.show("FLIGHT OPS // OKBK", "AIRBORNE — CALLSIGN RAZA", 3600 * d);

  return seq(ctx, (tl) => {
    const step = (dt) => {
      const t = tl.time() / d;
      const k = t < TA ? 0 : t < TA + TB ? 1 : t < TA + TB + TD ? 2 : 3;
      if (k !== shot) { shot = k; aim.reset(); rig.handheld = calm ? 0 : [0.1, 0.22, 0.28, 0.3][k]; }
      if (k === 0) shotA(t, dt); else if (k === 1) shotB(t - TA, dt); else if (k === 2) shotD(t - TA - TB, dt); else shotC(t - TA - TB - TD, dt);
    };
    step(0);
    ctx.addTemp((dt) => step(dt));
    tl.add(() => audio.play("jetPass", 0.55, { offset: 8.2, dur: TA }), 0);
    tl.add(() => audio.play("jetPass", 0.9, { offset: 6.2 }), (TA + PASS_B - 2.3) * d);
    tl.add(() => { audio.play("swoosh"); if (!calm) rig.addShake(0.7); }, (TA + PASS_B - 0.05) * d);
    tl.add(() => audio.play("jetPass", 1.0, { offset: 6.2 }), (TA + TB + PASS_D - 2.3) * d);
    tl.add(() => { audio.play("swoosh"); if (!calm) rig.addShake(1.1); }, (TA + TB + PASS_D - 0.05) * d);
    tl.add(() => audio.play("jetPass", 1.0, { offset: 6.2 }), (TA + TB + TD + PASS_C - 2.3) * d);
    tl.add(() => { audio.play("swoosh"); if (!calm) rig.addShake(1.0); }, (TA + TB + TD + PASS_C - 0.05) * d);
    tl.add(() => {}, T * d);
  }).then(() => { parts.setVaporSources(null); audio.fadeTo("distantFlight", 0.3, 0.6); });
}

// ================= SCENE 2 — radar =================
function scene2_radar(ctx) {
  const { rig, world, audio, subtitles } = ctx;
  const r = world.radar; const d = ctx.dscale;
  if (!world.lighting.isGolden) {
    gsap.to(world.lighting.sun, { intensity: 0.1, duration: 0.6 });
    gsap.to(world.lighting.hemi, { intensity: 0.12, duration: 0.6 });
  }
  world.sky.setSun(1.5, 118);

  // Look at the CRT itself (radar at ANCHORS.radar, yaw 0.5: screen at about -14.65, 2.55, -1.37).
  rig.snapTo(-12.3, 3.1, 3.2, -14.65, 2.5, -1.37);
  rig.fov = 40;
  r.setDetection(false);
  audio.stop("distantFlight", 0.8);
  audio.loop("radarLoop");
  subtitles.show("RADAR — SECTOR SCAN", "TRACKING INBOUND", 2600 * d);

  return seq(ctx, (tl) => {
    cam(tl, rig, -13.6, 2.9, 1.7, -14.65, 2.5, -1.37, 4.6 * d, 0, "power2.inOut");
    lens(tl, rig, 31, 4.8 * d, 0);
    tl.add(() => { r.setDetection(true); audio.play("swoosh"); }, 2.4 * d);
    tl.add(() => audio.play("siren", 0.3), 2.9 * d);              // contact: the base goes to alert
    tl.add(() => subtitles.show("RADAR CONTACT", "PILOT RAZA DETECTED", 3000 * d), 2.6 * d);
    tl.add(() => {}, 5.0 * d);
  });
}

// ================= SCENE 3 — approach, touchdown, roll-out =================
const V0 = 74, TD = 5.9, ZTD = 640, TF = 1.6, GS = 0.0524;
/** Landing kinematics at scene time t: z along the runway, height of the wheels above it, pitch, speed. */
function landing(t) {
  if (t <= TD) {
    const z = ZTD + V0 * (TD - t);
    let h;
    if (t < TD - TF) h = GS * (z - ZTD);
    else {                                              // flare: Hermite from the glideslope to a gentle arrival
      const u = (t - (TD - TF)) / TF, h0 = GS * V0 * TF, m0 = -GS * V0 * TF, m1 = -0.6 * TF;
      h = (2 * u ** 3 - 3 * u ** 2 + 1) * h0 + (u ** 3 - 2 * u ** 2 + u) * m0 + (u ** 3 - u ** 2) * m1;
    }
    return { z, h: Math.max(0, h), pitch: 0.055 + 0.075 * smooth(TD - TF, TD - 0.15, t), v: V0 };
  }
  const u = t - TD;
  const pitch = 0.13 * (1 - smooth(0.7, 1.8, u));      // hold the nose up, then lower it onto the nose wheel
  let dist, v;
  if (u < 1.5) { v = V0 - u; dist = V0 * u - 0.5 * u * u; }
  else {
    const w = u - 1.5, v1 = V0 - 1.5, a = 8.5, wMax = (v1 - 18) / a, ww = Math.min(w, wMax);
    v = v1 - a * ww; dist = V0 * 1.5 - 1.125 + v1 * ww - 0.5 * a * ww * ww;
    if (w > wMax) { const r = w - wMax; v = Math.max(4, 18 - 2 * r); dist += 18 * r - r * r; }
  }
  return { z: ZTD - dist, h: 0, pitch, v };
}

function scene3_approach(ctx) {
  const { rig, world, audio, subtitles, quality } = ctx;
  const jet = world.jet, parts = world.particles, d = ctx.dscale, calm = quality.reducedMotion;
  if (!world.lighting.isGolden) {
    gsap.to(world.lighting.sun, { intensity: 1.2, duration: 0.8 });
    gsap.to(world.lighting.hemi, { intensity: 0.35, duration: 0.8 });
  } else world.lighting.daylight();
  world.sky.setSun(3, 118);
  world.runway.setLights(true);
  audio.stop("radarLoop", 0.6);
  audio.loop("distantFlight");
  audio.fadeTo("distantFlight", 0.22, 0.4);

  jet.resetPose();
  jet.group.rotation.set(0, Math.PI / 2, 0);           // nose toward -Z, down the runway to the hangar
  jet.setGear(0); jet.setCanopy(0); jet.setEngine(1); jet.setAfterburner(0.12);
  jet.flaps = 1;                                        // landing flaps down on final
  world.hangar.setDoors(0);
  const T3A = 4.0, T3B = 8.8, T = 13.2;
  const aim = new Lag(), cpos = new THREE.Vector3(), look = new THREE.Vector3();
  const camB = new THREE.Vector3(-34, 0.9, 596);
  let shot = -1, smokeAcc = 0, touched = false;
  const back = new THREE.Vector3(0, 0, 1);
  const zStop = landing(11.4).z;

  const pose = (t) => {
    const s = landing(t);
    jet.pitch = s.pitch;
    jet.group.position.set(0, groundHeightAtPitch(jet, s.pitch) + s.h, s.z);
    return s;
  };
  subtitles.show("FINAL APPROACH", "RUNWAY 25 — CLEAR TO LAND", 3400 * d);

  return seq(ctx, (tl) => {
    const step = (dt) => {
      const t = tl.time() / d;
      const k = t < T3A ? 0 : t < T3B ? 1 : 2;
      if (k !== shot) { shot = k; aim.reset(); rig.handheld = calm ? 0 : [0.06, 0.12, 0.05][k]; rig.roll = 0; }
      const s = pose(t);
      const p = jet.group.position;
      if (k === 0) {                                    // tracking on final, behind-left
        cpos.set(p.x - 25, p.y + 2.5, p.z + 19);
        look.set(p.x, p.y + 0.2, p.z - 2);
        rig.fov = mix(40, 33, smooth(0, T3A, t));
        rig.lock(cpos, look);
      } else if (k === 1) {                             // runway side: touchdown, roll past, pan after it
        look.copy(aim.to(TMP.set(p.x, p.y - 0.4, p.z), t < 6.6 ? 6 : 8, dt));
        rig.fov = t < 6.4 ? mix(22, 40, smooth(4.2, 6.4, t)) : mix(40, 27, smooth(6.6, T3B, t));
        rig.lock(camB, look);
      } else {                                          // wheel-height tracking on the left, then let it go
        const hold = smooth(11.4, T, t);
        cpos.set(p.x - 12, 1.1, mix(p.z + 2.2, zStop + 2.2, hold));
        look.set(p.x, 1.35, p.z + 0.6);
        rig.fov = mix(48, 38, smooth(T3B, T, t));
        rig.lock(cpos, look);
      }
      if (!touched && t >= TD) {
        touched = true;
        jet.mainWheelsWorld().forEach((w) => parts.tyreSmoke(w, 26, back));
        audio.play("touchdown"); if (!calm) rig.addShake(0.3);
      }
      if (touched && t > TD + 1.5 && s.v > 20) {        // a little smoke off the hot brakes
        smokeAcc += dt;
        if (smokeAcc > 0.12) { smokeAcc = 0; jet.mainWheelsWorld().forEach((w) => parts.tyreSmoke(w, 2, back, 0.35)); }
      }
    };
    step(0);
    ctx.addTemp((dt) => step(dt));
    const gear = P(0);
    drive(tl, gear, 1, 1.9 * d, 0.5 * d, (v) => jet.setGear(v), "power1.inOut");
    tl.add(() => audio.play("gearClunk"), 1.75 * d);           // its lock lands 0.62 s in, as the legs reach down
    tl.add(() => jet.setAfterburner(0), (TD + 0.2) * d);
    tl.add(() => { audio.play("brakes"); audio.fadeTo("distantFlight", 0.14, 2.0); }, (TD + 1.5) * d);
    tl.add(() => audio.play("taxiRoll", 0.45, { dur: 4.0 }), T3B * d);
    const doors = P(0);
    drive(tl, doors, 1, 3.0 * d, 10.0 * d, (v) => world.hangar.setDoors(v));   // the hangar opens up ahead
    tl.add(() => {}, T * d);
  });
}

// ================= SCENE 4 — taxi into the hangar, engines down =================
function scene4_hangar(ctx) {
  const { rig, world, audio, subtitles } = ctx;
  const jet = world.jet; const d = ctx.dscale;

  world.hangar.setDoors(1);
  world.particles.setDustVisible(true);
  jet.resetPose();
  jet.group.rotation.set(0, Math.PI / 2, 0);
  jet.setGear(1); jet.setCanopy(0); jet.setEngine(1); jet.setAfterburner(0); jet.flaps = 0.4;
  const Z0 = 46, Z1 = ANCHORS.jetPark.z, TT = 6.2;
  jet.group.position.set(0, jet.groundY, Z0);

  // from inside the hall: ceiling and wall frame the bright mouth as the jet rolls in
  rig.snapTo(-13, 2.2, -19, 3, 5, 14);
  rig.fov = 50;
  const interior = P(0), inside = P(0), bob = P(0);
  audio.loop("hangarAmbient");
  subtitles.show("HANGAR BRAVO", "TAXI TO STAND 01", 3200 * d);

  return seq(ctx, (tl) => {
    const step = () => {
      const t = Math.min(tl.time() / d, TT);
      const u = t / TT;
      jet.group.position.z = Z1 + (Z0 - Z1) * (1 - u) * (1 - u);
      jet.pitch = bob.v;
    };
    step();
    ctx.addTemp(() => step());
    drive(tl, inside, 1, 2.4 * d, 0.3 * d, (v) => world.lighting.interior(v));
    drive(tl, interior, 1, 2.4 * d, 0.5 * d, (v) => world.hangar.setInterior(v));
    tl.add(() => audio.play("taxiRoll", 0.35, { dur: 4.0 }), 0);
    // the marshaller on the apron waves it in, then crosses his wands overhead as it stops
    tl.add(() => world.crew && world.crew.marshal("wave", TT), 0);
    tl.add(() => world.crew && world.crew.marshal("stop", 3.0), (TT - 0.4) * d);
    cam(tl, rig, -11, 2.9, -21, 0, 3.0, -6, 6.6 * d, 0.4 * d, "power2.inOut");
    lens(tl, rig, 42, 6.6 * d, 0.4 * d);
    // the stop: the nose dips on the oleo and settles
    tl.to(bob, { v: -0.03, duration: 0.35 * d, ease: "power2.out" }, (TT - 0.3) * d);
    tl.to(bob, { v: 0.008, duration: 0.4 * d, ease: "sine.inOut" }, (TT + 0.05) * d);
    tl.to(bob, { v: 0, duration: 0.5 * d, ease: "sine.out" }, (TT + 0.45) * d);
    tl.add(() => { audio.play("spooldown", 0.9); audio.fadeTo("distantFlight", 0.0, 2.2); }, (TT + 0.2) * d);
    const eng = P(1);
    drive(tl, eng, 0, 2.2 * d, (TT + 0.3) * d, (v) => jet.setEngine(v), "power2.in");
    tl.add(() => {}, (TT + 2.4) * d);
  }).then(() => audio.stop("distantFlight", 0.3));
}

// ================= SCENE 5 — canopy opens, pilot stands, walks out around the wing =================
function scene5_reveal(ctx) {
  const { rig, world, audio, subtitles } = ctx;
  const jet = world.jet, pilot = world.pilot; const d = ctx.dscale;

  jet.resetPose();
  jet.group.position.copy(ANCHORS.jetPark); jet.group.position.y = jet.groundY;
  jet.group.rotation.set(0, Math.PI / 2, 0);
  jet.setGear(1); jet.setEngine(0); jet.setAfterburner(0); jet.setCanopy(0); jet.flaps = 0;
  if (world.ladder) world.ladder.visible = true;      // boarding ladder up against the cockpit
  jet.group.updateMatrixWorld(true);
  const seat = jet.cockpitWorld(new THREE.Vector3());

  // in the cockpit: standing figure sunk so the fuselage hides the legs, facing the nose
  pilot.root.visible = true;
  if (world.gunplay) world.gunplay.stop();
  pilot.root.position.set(seat.x, seat.y - 1.55, seat.z);
  pilot.root.rotation.y = Math.PI;
  pilot.targetYaw = null;
  pilot.ikR.w = pilot.ikL.w = 0;
  pilot.setWalking(false);
  const SHOT = 5.8, WALK = 8.4;

  // front-right quarter, above the nose: the canopy lifts away behind him
  rig.snapTo(seat.x + 5.4, seat.y + 2.6, seat.z - 6.2, seat.x, seat.y + 0.35, seat.z + 0.4);
  rig.fov = 34;
  const canopy = P(0), setC = () => jet.setCanopy(canopy.v);
  // the walk, "Ghost" style: a straight line from beyond the tailplane to the mouth, slow motion, straight at a
  // Steadicam dolly that backs away in front of him at chest height, looking slightly up
  const WA = new THREE.Vector3(6.6, 0, -1.8), WB = new THREE.Vector3(1.6, 0, 3.4);
  const wdir = WB.clone().sub(WA).normalize();
  const walk = { u: 0 };
  const place = () => {
    pilot.root.position.copy(WA).lerp(WB, walk.u);
    pilot.root.rotation.y = Math.atan2(wdir.x, wdir.z);
  };
  const dolly = new THREE.Vector3(), dlook = new THREE.Vector3();
  return seq(ctx, (tl) => {
    cam(tl, rig, seat.x + 4.1, seat.y + 2.0, seat.z - 4.7, seat.x, seat.y + 0.55, seat.z + 0.3, SHOT * d, 0, "sine.inOut");
    lens(tl, rig, 28, SHOT * d, 0, "sine.inOut");
    // hydraulic canopy: the latch pops, a beat, then one long steady lift that eases into its stop
    tl.add(() => audio.play("canopy", 0.8), 0.4 * d);
    tl.to(canopy, { v: 0.035, duration: 0.18 * d, ease: "power2.out", onUpdate: setC }, 0.45 * d);
    tl.to(canopy, { v: 1, duration: 2.9 * d, ease: "sine.inOut", onUpdate: setC }, 0.85 * d);
    tl.to(pilot.root.position, { y: seat.y - 1.12, duration: 1.5 * d, ease: "power2.inOut" }, 3.0 * d);
    tl.to(pilot.root.rotation, { y: Math.PI / 2, duration: 1.3 * d, ease: "sine.inOut" }, 3.4 * d);

    // cut: on the floor beyond the wingtip; a low tracking dolly backs away ahead of him
    tl.add(() => {
      walk.u = 0; place();
      pilot.walkSpeed = 0.62;                       // slow motion: the clip and the travel slowed together
      pilot.setWalking(true);
      rig.fov = 36; rig.handheld = 0.02;
      const frameIt = () => {
        const q = pilot.root.position, k = walk.u;
        dolly.copy(q).addScaledVector(wdir, 4.4 - 0.9 * k).setY(1.2);          // a slow push in as he comes
        dlook.copy(q).setY(1.45);
        rig.lock(dolly, dlook);
      };
      frameIt();
      ctx.addTemp(frameIt);
      audio.loop("heroPad");
      subtitles.show("PILOT DISEMBARK", "SYED QAIM RAZA", 3600 * d);
    }, SHOT * d);
    tl.to(walk, { u: 1, duration: WALK * d, ease: "none", onUpdate: place }, (SHOT + 0.02) * d);
    lens(tl, rig, 33, WALK * d, SHOT * d, "sine.inOut");
    tl.add(() => { pilot.setWalking(false); pilot.walkSpeed = 0.84; }, (SHOT + WALK - 0.1) * d);
    tl.add(() => {}, (SHOT + WALK + 0.5) * d);
  });
}

// ================= SCENE 6 — the cigar: pocket, lighter, two drags, stubbed out =================
function scene6_hero(ctx) {
  const { rig, world, audio, subtitles, quality } = ctx;
  const pilot = world.pilot, props = world.props, parts = world.particles; const d = ctx.dscale;
  const calm = quality.reducedMotion;

  props.setCigarLit(0); props.showLighterFlame(0);
  props.cigar.visible = false; props.lighter.visible = false;
  pilot.grind = 0;
  pilot.walking = false;
  if (pilot.usingGLB) pilot.playClip("idle", 0.4);
  const px = pilot.root.position.x, pz = pilot.root.position.z;
  pilot.lookAtYaw(new THREE.Vector3(px, 1.7, pz + 20)); // face the camera

  rig.snapTo(px + 0.45, 1.55, pz + 3.8, px, 1.5, pz);
  rig.fov = 33; rig.handheld = calm ? 0 : 0.012;
  const lit = P(0), flame = P(0), grind = P(0), ember = P(1), lid = P(0);
  const tip = new THREE.Vector3(), mouth = new THREE.Vector3(), face = new THREE.Vector3();
  let onGround = false, stubT = -1, followTip = false;
  const stubPos = new THREE.Vector3(), fwd = new THREE.Vector3(0, 0, 1);
  const T_DROP = 10.0, T_GRIND = 10.9;

  // hand targets in the pilot's own space (+z forward, -x his right)
  const L = (x, y, z) => ({ x, y, z });
  const POCKET_R = L(-0.11, 1.3, 0.13), HOLD_R = L(-0.2, 1.14, 0.3), POCKET_L = L(0.19, 0.98, 0.07);
  const mouthLocal = () => pilot.root.worldToLocal(pilot.mouthWorld(new THREE.Vector3()));
  // the cigar's centre (the finger anchor) half a cigar (~7.5 cm) out from the lips, so its mouth end rests on them
  const atMouth = () => { const m = mouthLocal(); return L(m.x - 0.012, m.y - 0.02, m.z + 0.075); };
  const underTip = () => { const t = pilot.root.worldToLocal(props.cigarTipWorld(new THREE.Vector3())); return L(t.x + 0.01, t.y - 0.1, t.z + 0.01); };
  const reach = (tl, ik, to, dur, at, ease = "sine.inOut") => {
    tl.to(ik.t, { x: () => to().x, y: () => to().y, z: () => to().z, duration: dur * d, ease }, at * d);
  };
  const exhale = (amount) => { pilot.mouthWorld(mouth); pilot.faceDir(face); parts.exhale(mouth.addScaledVector(face, 0.06), face, amount); };

  // per frame: smoke off the ember and ash from it; the crushed stub smoulders
  const aimDir = new THREE.Vector3();
  const step = (t, dt) => {
    // while held: the cigar points out from the lips (slightly down), the lighter stands upright
    if (props.cigar.visible && !onGround && props.cigar.parent === pilot.handAnchor) {
      pilot.faceDir(aimDir); aimDir.y -= 0.35;      // a natural droop, ~25 degrees aimDir.addScaledVector(TMP.set(-aimDir.z, 0, aimDir.x), 0.25).normalize();
      props.aimCigar(aimDir);
    }
    if (props.lighter.visible && props.lighter.parent === pilot.handAnchorL) props.holdLighterUpright();
    if (followTip && props.cigar.visible) {            // the lighter hand tracks the cigar tip as the head moves
      const u = underTip(), a = 1 - Math.exp(-dt * 6);
      pilot.ikL.t.x += (u.x - pilot.ikL.t.x) * a; pilot.ikL.t.y += (u.y - pilot.ikL.t.y) * a; pilot.ikL.t.z += (u.z - pilot.ikL.t.z) * a;
    }
    const k = props._lit;
    if (k > 0.04 && !onGround) {
      props.cigarTipWorld(tip);
      parts.wisp(tip, dt, k * (1 + props._draw));
      if (Math.random() < dt * 0.8 * k) parts.ash(tip, 2);
    }
    if (onGround && stubT >= 0) {
      const age = t - stubT;
      const sm = Math.max(0, 1 - age / 4.5) * (0.4 + props._lit);
      if (sm > 0.02) parts.wisp(TMP2.copy(stubPos).setY(0.04), dt, sm);
      if (grind.v > 0.2 && Math.random() < dt * 14) parts.sparks(stubPos, 3, 0.9);
    }
  };

  const fallback = !pilot.usingGLB;
  if (fallback) pilot._heroLock = true;
  return seq(ctx, (tl) => {
    ctx.addTemp((dt) => step(tl.time() / d, dt));
    // right hand: chest pocket -> cigar to the lips
    if (!fallback) {
      tl.to(pilot.ikR, { w: 1, duration: 0.7 * d, ease: "sine.inOut" }, 0.3 * d);
      reach(tl, pilot.ikR, () => POCKET_R, 0.8, 0.3);
      tl.add(() => { props.attachCigarToHand(pilot.handAnchor); }, 1.15 * d);
      reach(tl, pilot.ikR, atMouth, 0.9, 1.25);
      // left hand: hip pocket -> lighter up under the tip
      tl.to(pilot.ikL, { w: 1, duration: 0.6 * d, ease: "sine.inOut" }, 0.8 * d);
      reach(tl, pilot.ikL, () => POCKET_L, 0.7, 0.8);
      tl.add(() => { if (pilot.handAnchorL) props.attachLighterToHand(pilot.handAnchorL); }, 1.55 * d);
      tl.add(() => { followTip = true; }, 1.75 * d);
    } else {
      tl.add(() => { props.attachCigarToHand(pilot.handAnchor); props.attachLighterToHand(pilot.handAnchor); }, 0.5 * d);
      tl.to(pilot.joints.armR.rotation, { x: -1.75, duration: 1.0 * d, ease: "power2.inOut" }, 0.6 * d);
      tl.to(pilot.joints.foreR.rotation, { x: 1.25, duration: 1.0 * d, ease: "power2.inOut" }, 0.7 * d);
    }
    // the light: lid flips, wheel strikes (sparks), flame catches, the coal takes on the draw
    lens(tl, rig, 26, 1.8 * d, 1.0 * d);
    cam(tl, rig, px + 0.3, 1.58, pz + 3.3, px, 1.52, pz, 1.8 * d, 1.0 * d, "power2.inOut");
    tl.add(() => audio.play("lighter"), 2.55 * d);
    drive(tl, lid, 1, 0.14 * d, 2.6 * d, (v) => props.setLighterLid(v), "power3.out");
    tl.add(() => { props.lighterFlameWorld(TMP); parts.sparks(TMP, 16, 0.9); }, 2.82 * d);
    drive(tl, flame, 1, 0.12 * d, 2.86 * d, (v) => props.showLighterFlame(v), "power1.out");
    tl.add(() => { audio.play("cigarInhale", 0.5, { dur: 1.7 }); props.draw(1); }, 3.0 * d);
    drive(tl, lit, 1, 0.9 * d, 3.05 * d, (v) => props.setCigarLit(v));
    tl.add(() => { audio.play("cigarBurn"); props.draw(1); }, 3.4 * d);
    drive(tl, flame, 0, 0.2 * d, 3.95 * d, (v) => props.showLighterFlame(v));
    drive(tl, lid, 0, 0.12 * d, 4.15 * d, (v) => props.setLighterLid(v), "power2.in");
    if (!fallback) {
      // lighter back to the pocket, cigar out of the mouth, the first breath of smoke
      tl.add(() => { followTip = false; }, 4.25 * d);
      reach(tl, pilot.ikL, () => POCKET_L, 0.6, 4.3);
      tl.add(() => { props.lighter.visible = false; }, 4.9 * d);
      tl.to(pilot.ikL, { w: 0, duration: 0.6 * d, ease: "sine.inOut" }, 4.9 * d);
      reach(tl, pilot.ikR, () => HOLD_R, 0.8, 4.4);
      tl.add(() => exhale(1.2), 5.0 * d);
      // a second, slower drag
      reach(tl, pilot.ikR, atMouth, 0.8, 6.6);
      tl.add(() => { props.draw(1); audio.play("cigarInhale", 0.4, { dur: 1.5 }); }, 7.3 * d);
      reach(tl, pilot.ikR, () => HOLD_R, 0.9, 8.3);
      tl.add(() => exhale(1.0), 8.9 * d);
    } else {
      tl.add(() => exhale(1.2), 5.0 * d);
      tl.add(() => exhale(1.0), 8.9 * d);
    }
    // slow arc out while he smokes
    lens(tl, rig, 32, 4.4 * d, 4.3 * d, "sine.inOut");
    cam(tl, rig, px - 1.6, 1.48, pz + 4.0, px, 1.45, pz, 4.8 * d, 4.3 * d, "sine.inOut");

    // drop it, step on it, grind it out
    tl.add(() => {
      pilot.footWorld(stubPos); stubPos.y = 0.02;
      fwd.set(Math.sin(pilot.root.rotation.y), 0, Math.cos(pilot.root.rotation.y));
      stubPos.addScaledVector(fwd, 0.26);
      rig.snapTo(stubPos.x + 0.62, 0.34, stubPos.z + 0.95, stubPos.x, 0.06, stubPos.z);
      rig.fov = 34; rig.handheld = 0;
      world.env.bloomOff = true;
      const c = props.dropCigar(world.scene || pilot.root.parent);
      const yaw = Math.random() * Math.PI;
      gsap.to(c.position, { x: stubPos.x, y: stubPos.y, z: stubPos.z, duration: 0.5 * d, ease: "power2.in" });
      gsap.to(c.rotation, { x: 0, y: yaw, z: 0, duration: 0.5 * d, ease: "power1.in", onComplete: () => {
        onGround = true; stubT = tl.time() / d;
        parts.sparks(stubPos, 16, 1.4); parts.ash(stubPos, 4); parts.puffSmoke(stubPos, 6, 0.04, 0.15, { size1: 0.35, alpha: 0.25 });
        gsap.fromTo(c.position, { y: stubPos.y + 0.03 }, { y: stubPos.y, duration: 0.18, ease: "bounce.out" });
      } });
    }, T_DROP * d);
    tl.to(pilot.ikR, { w: 0, duration: 0.6 * d, ease: "sine.inOut" }, (T_DROP + 0.05) * d);
    tl.add(() => { gsap.to(pilot.root.position, { x: `+=${fwd.x * 0.24}`, z: `+=${fwd.z * 0.24}`, duration: 0.3 * d, ease: "power2.out" }); }, (T_GRIND - 0.3) * d);
    tl.add(() => audio.play("cigarStub", 0.7, { offset: 1.4, dur: 2.6 }), T_GRIND * d);
    drive(tl, grind, 1, 0.3 * d, T_GRIND * d, (v) => { pilot.grind = v; }, "power2.out");
    drive(tl, ember, 0, 1.8 * d, (T_GRIND + 0.2) * d, (v) => props.setCigarLit(v), "power1.in");
    tl.to(props.cigar.scale, { y: () => props.cigar.scale.y * 0.45, x: () => props.cigar.scale.x * 0.85, duration: 1.4 * d, ease: "power1.out" }, (T_GRIND + 0.3) * d);
    drive(tl, grind, 0, 0.45 * d, (T_GRIND + 1.9) * d, (v) => { pilot.grind = v; }, "power2.inOut");
    // crane up from the boot to the face for the last frame
    tl.add(() => { rig.smoothing = 2.2; rig.lookSmoothing = 2.4; pilot._heroLock = false; }, (T_GRIND + 2.2) * d);
    tl.add(() => { world.env.bloomOff = false; }, (T_GRIND + 3.6) * d);      // once the camera is off the floor
    cam(tl, rig, px + 0.9, 1.8, pz + 4.2, px, 1.62, pz, 2.4 * d, (T_GRIND + 2.2) * d, "power2.inOut");
    lens(tl, rig, 28, 2.4 * d, (T_GRIND + 2.2) * d);
    tl.add(() => subtitles.show("", "FULL-STACK DEVELOPER · .NET / ANGULAR / SECURITY", 3600 * d), (T_GRIND + 2.4) * d);
    tl.add(() => {}, (T_GRIND + 5.4) * d);
  }).then(() => { audio.stop("heroPad", 1.6); pilot.grind = 0; pilot.ikR.w = pilot.ikL.w = 0; world.env.bloomOff = false; });
}

// ================= SCENE 7 — portfolio orbit =================
function scene7_portfolio(ctx) {
  const { rig, world, subtitles, hotspots } = ctx;
  const d = ctx.dscale;
  world.particles.setDustVisible(true);

  const center = new THREE.Vector3(0, 2, -4);
  // 17 m keeps the whole arc inside the side walls (x = ±22); at 24 m it ended outside the left wall.
  const radius = 17, height = 6.5;
  const a = { t: Math.PI * 0.15 };
  rig.snapTo(center.x + Math.cos(a.t) * radius, height, center.z + Math.sin(a.t) * radius, center.x, 2, center.z);
  hotspots && hotspots.show();
  subtitles.show("MISSION DOSSIER", "EXPLORE THE RECORD", 3600 * d);

  return seq(ctx, (tl) => {
    tl.to(a, {
      t: Math.PI * 0.95, duration: 10 * d, ease: "sine.inOut",
      onUpdate: () => {
        rig.desired.set(center.x + Math.cos(a.t) * radius, height, center.z + Math.sin(a.t) * radius);
        rig.desiredLook.copy(center);
      },
    }, 0);
    tl.add(() => {}, 10 * d);
  });
}

// ================= SCENE 8 — interactive =================
function scene8_interactive(ctx) {
  setInteractiveState(ctx);
  document.body.classList.add("exploring");
  const hint = document.getElementById("explore-hint");
  hint && hint.classList.add("show");
  return new Promise((resolve) => setTimeout(resolve, 400));
}

export function setInteractiveState(ctx) {
  const { world, audio } = ctx;
  world.hangar.setDoors(1);        // OPEN — clear view of the hero + jet
  world.hangar.setInterior(1);
  if (world.lighting.isGolden) { world.lighting.daylight(); world.runway.setLights(true); }
  else { world.lighting.sun.intensity = 0.35; world.lighting.hemi.intensity = 0.32; world.runway.setLights(false); }
  world.lighting.interior(1);
  world.particles.setDustVisible(true);
  world.particles.setVaporSources(null);
  const jet = world.jet;
  jet.resetPose();
  jet.group.position.copy(ANCHORS.jetPark); jet.group.position.y = jet.groundY;
  jet.group.rotation.set(0, Math.PI / 2, 0);
  jet.setAfterburner(0); jet.setEngine(0); jet.setCanopy(1); jet.setGear(1); jet.flaps = 0;
  if (world.ladder) world.ladder.visible = true;
  jet.heat = Math.max(jet.heat || 0, 0.7);        // parked a few minutes ago: the nozzles still glow
  world.pilot.root.visible = true;
  world.pilot.root.position.set(0, 0, 2.5);
  world.pilot.root.rotation.y = 0;
  world.pilot.targetYaw = null;
  world.pilot._heroLock = false;
  world.pilot.grind = 0;
  world.pilot.ikR.w = world.pilot.ikL.w = 0;
  if (world.pilot.usingGLB) world.pilot.playClip("idle", 0.4); else world.pilot.setWalking(false);
  if (world.gunplay) { world.gunplay.stop(); world.gunplay.start(audio); }   // the idle show with his pistols
  audio.stop("distantFlight", 0.6);
  audio.stop("radarLoop", 0.6);
  audio.stop("heroPad", 0.8);
  audio.loop("hangarAmbient");
  ctx.hotspots && ctx.hotspots.show();
  // Both ways in (the film's end and SKIP) start from the same framed view inside the hangar,
  // with orbit controls on. SKIP used to leave the camera in director mode wherever the film was.
  ctx.rig.resetLens();
  ctx.rig.snapTo(13, 5.5, 8, 0, 2, -4);
  ctx.rig.enterExplore(new THREE.Vector3(0, 2, -4));
}

// ================= capture only: the bullet catch, for the trailer (tools/trailer, scene 8) =================
// Trick A shot like an action film: a medium on the draw, a crash zoom on the rack, then slow motion that rides the
// live round up out of the port and arcs over with it, curving down onto the second gun as the round drops into its
// open port; the slide slams home on a zoom punch and the camera pulls back to the hero. g is film time; the slow
// motion is the capture clock's speed (window.__film.speed): 1 up to the eject, then slower so the eject, the catch
// and the slam fall four beats and one beat apart at 140 BPM (output times 1.333, 3.048, 3.476 s).
export function showcaseGuns(ctx) {
  const { rig, world } = ctx;
  setInteractiveState(ctx);
  rig.enterDirector();
  const gp = world.gunplay, p = world.pilot, F = window.__film;
  if (!gp) return Promise.resolve();
  gp.stop(); gp.start(ctx.audio); gp.enabled = false;
  const root = p.root;
  // trick A's beats in this timeline (gunplay._rackCatch from T0): slide back, round out, round in the port, slam
  const T0 = 0.3, RACK = T0 + 0.93, EJECT = T0 + 1.03, CATCH = T0 + 1.76, SLAM = T0 + 1.92, BEAT = 60 / 140;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const W = (x, y, z, out) => root.localToWorld(out.set(x, y, z));
  const pos = new THREE.Vector3(), look = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
  const port = new THREE.Vector3(), tgt = new THREE.Vector3(), fpos = new THREE.Vector3(), flook = new THREE.Vector3();
  const lens = { fov: 34, shake: 0 };
  let followed = false;
  rig.handheld = 0;
  return seq(ctx, (tl) => {
    tl.add(gp.play(["rackCatch"]), T0);
    if (F) {
      F.speed = 1;
      tl.add(() => { F.speed = 0.73 / (4 * BEAT); }, EJECT);          // the round's flight lasts four beats
      tl.add(() => { F.speed = 0.16 / BEAT; }, CATCH);                // catch to slam: one beat
      tl.add(() => { gsap.to(F, { speed: 1, duration: 0.14, ease: "power1.in" }); }, SLAM + 0.02);
    }
    // lens: medium, crash zoom on the rack, a touch wider in flight, a punch on the slam, back out to the hero
    tl.to(lens, { fov: 16, duration: 0.2, ease: "expo.in" }, RACK - 0.2);
    tl.to(lens, { fov: 21, duration: 0.25, ease: "power2.out" }, EJECT);
    tl.to(lens, { fov: 25, duration: CATCH - EJECT - 0.25, ease: "sine.inOut" }, EJECT + 0.25);
    tl.to(lens, { fov: 18, duration: 0.05, ease: "power3.out" }, SLAM);
    tl.to(lens, { fov: 32, duration: 0.36, ease: "power2.out" }, SLAM + 0.06);
    tl.fromTo(lens, { shake: 0.006 }, { shake: 0, duration: 0.3, immediateRender: false }, RACK);
    tl.fromTo(lens, { shake: 0.012 }, { shake: 0, duration: 0.4, immediateRender: false }, SLAM + 0.03);
    tl.add(() => {}, SLAM + 1.6);
    ctx.addTemp(() => {
      const g = tl.time(), R = gp.guns.R, Lg = gp.guns.L;
      // A: a medium on the draw from low on his right, pushing in
      pos.lerpVectors(W(-1.05, 1.1, 2.0, v1), W(-0.8, 1.18, 1.55, v2), sm(0, RACK - 0.2, g));
      W(-0.05, 1.18, 0.3, look);
      // B: crash in on the right gun's slide as the left hand racks it
      const kB = sm(RACK - 0.22, RACK + 0.02, g);
      if (kB > 0) {
        R.obj.localToWorld(port.copy(R.port));
        pos.lerp(W(-0.6, 1.33, 0.98, v1), kB);
        look.lerp(port, kB);
      }
      // C: ride the round: circle it from his right to his left, rising, then curve down onto the left gun's port
      const r = gp.liveRound;
      if (r && g >= EJECT) {
        const u = Math.min(1, (g - EJECT) / (CATCH - EJECT));
        Lg.obj.localToWorld(port.copy(Lg.port));
        tgt.copy(r.o.position).lerp(port, sm(0.62, 1.0, u));
        // in front of him and low, looking up past the round (the hangar roof behind it), swinging from his right to
        // his left and rising so it looks down into the open port at the end
        const th = -0.6 + 1.2 * sm(0, 1, u), rad = 0.46 - 0.06 * Math.sin(Math.PI * u);
        v1.set(Math.sin(th) * rad, -0.2 + 0.34 * sm(0.3, 1, u), Math.cos(th) * rad).applyQuaternion(root.quaternion);
        fpos.copy(tgt).add(v1);
        if (!followed) { flook.copy(look); followed = true; }
        flook.lerp(tgt, 0.55);
        const k = sm(EJECT, EJECT + 0.1, g);
        pos.lerp(fpos, k);
        look.lerp(flook, k);
      }
      // D/E: hold on the left gun through the slam, then pull back to the hero with both guns up
      const kE = sm(SLAM + 0.06, SLAM + 0.42, g);              // a fast pull-back: lands before the cut
      if (kE > 0) { pos.lerp(W(0.85, 1.32, 2.0, v1), kE); look.lerp(W(0, 1.3, 0.3, v2), kE); }
      // never closer than 45 cm to his head: the round passes his face, and the camera chasing it would fill the frame
      // with his collar and whip past it
      if (p.B && p.B.Head) {
        p.B.Head.getWorldPosition(v2); v2.y += 0.08;
        const dh = pos.distanceTo(v2);
        if (dh < 0.45) pos.sub(v2).multiplyScalar(0.45 / Math.max(dh, 1e-3)).add(v2);
      }
      if (lens.shake > 0) pos.add(v1.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(lens.shake));
      rig.fov = lens.fov;
      rig.lock(pos, look);
    });
  });
}

export function buildScenes(ctx) {
  return [scene1_sky, scene2_radar, scene3_approach, scene4_hangar, scene5_reveal, scene6_hero, scene7_portfolio, scene8_interactive]
    .map((fn) => () => {
      ctx.clearTemp();
      ctx.rig.resetLens();
      return Promise.resolve(fn(ctx)).then(() => ctx.clearTemp());
    });
}
