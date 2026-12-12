/* Shared spatial constants so world geometry and camera choreography agree. */
import * as THREE from "three";

export const COL = {
  amber:   0xe8b23a,
  cyan:    0x58c8d6,
  ignite:  0xff5a1f,
  steel:   0x8ea3b0,
  metalDark: 0x1a2229,
  metalMid:  0x2c3a44,
  concrete:  0x3a4149,
  runway:    0x14181c,
};

export const HANGAR = {
  width: 44,
  height: 19,
  depth: 40,
  backZ: -30,     // back wall
  mouthZ: 10,     // opening plane
  floorY: 0,
};

// Key world anchors
export const ANCHORS = {
  jetPark:  new THREE.Vector3(0, 0, -8),      // parked inside hangar
  pilotEnd: new THREE.Vector3(0, 0, 9),       // pilot's hero position (near mouth)
  pilotStart: new THREE.Vector3(2.2, 0, -6),  // beside cockpit after exit
  radar:    new THREE.Vector3(-15, 0, -2),    // radar console inside hangar
};

// Runway centreline runs along +Z out of the hangar mouth
export const RUNWAY = {
  startZ: HANGAR.mouthZ,
  endZ: 620,
  width: 45,      // the airbase runway (tools/blender/airfield_tex.py RWY x = 22.5)
};
