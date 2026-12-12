/* Asset manifest.
   Paths match the ORIGINAL filenames from the supplied `Assets/` archive so the
   real assets can be dropped in without renaming (see assets/README.txt).
   Every asset is OPTIONAL: if a file is absent the world builds a high-quality
   procedural stand-in, so the experience runs and deploys with zero assets. */

const M = "assets/models/";
const H = "assets/hdri/";
const A = "assets/audio/";

export const MODELS = {
  hangar:   M + "hangar-02.glb",                    // tools/blender/hangar02_build.py (mountain portal)
  jet:      M + "jet-rig.glb",                      // tools/blender/jet_rig.py: hinged canopy, gear legs, wheels, twin nozzles
  jetRaw:   M + "fighter jet 3d model (1).glb",     // the unrigged Tripo source
  radar:    M + "radar-console.glb",                // tools/blender/radar_build.py
  cigar:    M + "cigar 3d model.glb",
  lighter:  M + "military lighter 3d model (1).glb",
  // Rigged mocap characters (large). Loaded lazily only if present.
  pilotIdle:    M + "Warrior Idle.glb",
  pilotWalk:    M + "Walking.glb",
  pilotSmoke:   M + "Smoking.glb",
};

export const HDRI = {
  sky: H + "kloppenheim_06_puresky_1k.hdr",
};

export const AUDIO = {
  // ambient loops
  hangarAmbient:  A + "Hanger baground.mp3",
  distantFlight:  A + "Loop baground hanger flight sound affect in distant.mp3",
  radarLoop:      A + "radar.mp3",
  heroPad:        A + "swag scene baground sound.mp3",
  // one-shots
  jetPass:        A + "jet relative affect.mp3",
  drumHit:        A + "DrumPause.mp3",
  swoosh:         A + "swoosh.mp3",
  lighter:        A + "Lighter macthing up.mp3",
  cigarBurn:      A + "cigerate burning sound.mp3",
  cigarInhale:    A + "INhale and exhale cigerrate.mp3",
  cigarStub:      A + "cigerate rubbing with boot sound.mp3",
  // made with earshot (see assets/README.txt)
  touchdown:      A + "touchdown.mp3",
  gearClunk:      A + "gear-clunk.mp3",
  brakes:         A + "brakes.mp3",
  canopy:         A + "canopy.mp3",
  spooldown:      A + "spooldown.mp3",
  taxiRoll:       A + "taxi-roll.mp3",
  siren:          A + "siren.mp3",          // distant air-raid wail (tools/trailer/siren.py)
  // the pilot's pistols (earshot)
  gunshot:        A + "gunshot.mp3",
  slideRack:      A + "slide-rack.mp3",
  casing:         A + "casing.mp3",
  gunSpin:        A + "gun-spin.mp3",
  gunCatch:       A + "gun-catch.mp3",
};

// Which audio keys loop, and their default gains.
export const AUDIO_META = {
  hangarAmbient: { loop: true,  gain: 0.35, layer: "ambient" },
  distantFlight: { loop: true,  gain: 0.30, layer: "ambient" },
  radarLoop:     { loop: true,  gain: 0.40, layer: "fx" },
  heroPad:       { loop: true,  gain: 0.45, layer: "music" },
  jetPass:       { loop: false, gain: 0.85, layer: "fx" },
  drumHit:       { loop: false, gain: 0.80, layer: "fx" },
  swoosh:        { loop: false, gain: 0.55, layer: "fx" },
  lighter:       { loop: false, gain: 0.70, layer: "fx" },
  cigarBurn:     { loop: false, gain: 0.55, layer: "fx" },
  cigarInhale:   { loop: false, gain: 0.60, layer: "fx" },
  cigarStub:     { loop: false, gain: 0.65, layer: "fx" },
  touchdown:     { loop: false, gain: 0.9,  layer: "fx" },
  gearClunk:     { loop: false, gain: 0.7,  layer: "fx" },
  brakes:        { loop: false, gain: 0.6,  layer: "fx" },
  canopy:        { loop: false, gain: 0.7,  layer: "fx" },
  spooldown:     { loop: false, gain: 0.8,  layer: "fx" },
  taxiRoll:      { loop: false, gain: 0.5,  layer: "fx" },
  siren:         { loop: false, gain: 0.32, layer: "fx" },
  gunshot:       { loop: false, gain: 0.8,  layer: "fx" },
  slideRack:     { loop: false, gain: 0.7,  layer: "fx" },
  casing:        { loop: false, gain: 0.45, layer: "fx" },
  gunSpin:       { loop: false, gain: 0.4,  layer: "fx" },
  gunCatch:      { loop: false, gain: 0.6,  layer: "fx" },
};

// Golden-hour alpine airbase (tools/blender: sky_build, environment_build, airbase_build, post_build).
const E = "assets/env/";
export const ENV = {
  skyInfo:     E + "sky.json",
  skyBg:       E + "sky_bg.webp",
  skyEnv:      E + "sky_env.hdr",
  terrain:     E + "terrain.glb",
  terrainInfo: E + "terrain.json",
  airbase:     E + "airbase.glb",
  pine:        E + "pine.glb",
  birch:       E + "birch.glb",         // autumn birches, 2 LODs (tools/blender/tree_build.py)
  military:    E + "military.glb",      // vehicles, launchers, beacons, sirens (tools/blender/vehicles_build.py)
  pistol:      E + "pistol.glb",        // the pilot's two pistols (tools/blender/pistol_build.py)
  perimeter:   E + "perimeter.glb",     // fence post, guard tower, gate booth, boom barrier, sign (tools/blender/perimeter_build.py)
  perimeterLayout: E + "perimeter.json", // fence posts with ground heights, towers, gate (tools/blender/perimeter_layout.py)
  trees:       E + "trees.json",
  treesFar:    E + "trees_far.json",    // corridor pines for the valley flight (tools/blender/flight_paths.py)
  jetLod:      E + "jet-lod.glb",
  cliff:       E + "cliff.glb",         // lit rock around the portal (tools/blender/cliff_build.py)
  detailGrass:   E + "detail_grass.webp",     // close-up ground grain (tools/blender/detail_tex.py)
  detailAsphalt: E + "detail_asphalt.webp",
  detailGrassCoarse:   E + "detail_grass_coarse.webp",     // Poly Haven CC0, high-passed (tools/blender/polyhaven_prep.py)
  detailAsphaltCoarse: E + "detail_asphalt_coarse.webp",
};

// Poly Haven (CC0) props and surface sets, repacked by tools/blender/polyhaven_props.py and polyhaven_prep.py
const PR = "assets/props/", TX = "assets/tex/";
export const PROPS = {
  crate: PR + "old_military_crate.glb", chest: PR + "metal_tool_chest.glb", jerrycan: PR + "metal_jerrycan_green.glb",
  barrel: PR + "barrel_01.glb", tyre: PR + "old_tyre.glb", cart: PR + "industrial_storage_cart.glb",
  ladder: PR + "ladder_sectioned_01.glb", compressor: PR + "old_military_compressor.glb",
};
export const SURFACES = {
  concrete: { albedo: TX + "concrete_worn_albedo.webp", normal: TX + "concrete_worn_normal.webp", rough: TX + "concrete_worn_rough.webp" },
  metalPlate: { albedo: TX + "metal_plate_albedo.webp", normal: TX + "metal_plate_normal.webp", rough: TX + "metal_plate_rough.webp" },
};
