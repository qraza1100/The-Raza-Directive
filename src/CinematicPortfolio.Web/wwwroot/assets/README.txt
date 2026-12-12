============================================================================
 CINEMATIC PORTFOLIO — OPTIONAL ASSET DROP-IN
============================================================================

The experience runs and deploys with ZERO assets. Every aircraft, the hangar,
the pilot, the radar and all effects have high-quality PROCEDURAL fallbacks
built in code, so nothing here is required.

If you have the original asset archive, drop the files into the folders below
(keep the exact filenames — the loader looks for these names). Anything present
is automatically detected at load time and upgrades the matching procedural
placeholder; anything missing simply keeps its procedural version.

----------------------------------------------------------------------------
 1) 3D MODELS  ->  wwwroot/assets/models/
----------------------------------------------------------------------------
    hangar-01.glb                 (built for this scene: tools/blender/hangar_build.py)
    radar-console.glb             (built for this scene: tools/blender/radar_build.py)
    fighter jet 3d model (1).glb
    cigar 3d model.glb
    military lighter 3d model (1).glb

    hangar-01.glb and radar-console.glb are authored in scene coordinates
    (glTF extras "cp_native") and placed as-is. To rebuild them:
        python tools/blender/textures.py
        blender --background --python tools/blender/hangar_build.py
        blender --background --python tools/blender/radar_build.py
    then copy tools/blender/build/*.glb here. The original AI meshes
    ("aircraft hangar 3d model.glb", "vintage radar console 3d model.glb")
    are untextured; the loader refuses untextured GLBs for these two slots.

    Rigged character mocap (large files — optional; the pilot has a full
    procedural rig otherwise). At minimum "Warrior Idle.glb" is required for
    the mocap path to activate; Walking/Smoking add extra clips:
        Warrior Idle.glb
        Walking.glb
        Smoking.glb

----------------------------------------------------------------------------
 2) HDRI ENVIRONMENT  ->  wwwroot/assets/hdri/
----------------------------------------------------------------------------
    kloppenheim_06_puresky_1k.hdr
    (Improves reflections/lighting. Without it, a physical sky shader is used.)

----------------------------------------------------------------------------
 3) AUDIO  ->  wwwroot/assets/audio/
----------------------------------------------------------------------------
    Hanger baground.mp3
    Loop baground hanger flight sound affect in distant.mp3
    radar.mp3
    swag scene baground sound.mp3
    jet relative affect.mp3
    DrumPause.mp3
    swoosh.mp3
    Lighter macthing up.mp3
    cigerate burning sound.mp3
    INhale and exhale cigerrate.mp3
    cigerate rubbing with boot sound.mp3
    Made with earshot for the landing and taxi (re-make with the same recipes if replaced):
    touchdown.mp3, gear-clunk.mp3, brakes.mp3, canopy.mp3, spooldown.mp3, taxi-roll.mp3
    (Any missing sound is silently skipped — no errors.)

----------------------------------------------------------------------------
 NOTES
----------------------------------------------------------------------------
 - models/jet-rig.glb is the supplied Tripo jet rigged in Blender
   (tools/blender/jet_rig.py): hinged canopy, gear legs, spinning wheels and
   two nozzle points for the afterburners. The raw file stays as jetRaw.
 - models/jet-rig.glb is cut from the jet's own loose parts (tools/blender/jet_rig.py): gear legs and
   spinning tyres are whole parts, stabilators are separate, rudders and flaperons are cut on hinge lines and
   carry their hinge axis in extras; the canopy is cut along the sill and has a frame tube.
   tools/blender/jet_islands_view.py renders the parts with their numbers; jet_rig_check.py poses the rig.
 - env/birch.glb: three autumn birches, each with a distance version (tools/blender/tree_tex.py, then
   tree_build.py). js/world/trees.js draws them instanced, swaps in the full model near the camera, and sways
   them in the wind and in the jet's wake. pine.glb remains as the fallback.
 - Poly Haven (polyhaven.com, CC0, no attribution required) assets, downloaded 2026-12-12 into
   tools/downloads/polyhaven and prepared by tools/blender/polyhaven_prep.py and polyhaven_props.py:
     textures  aerial_asphalt_01, asphalt_02, aerial_grass_rock, forrest_ground_01 (ground detail, env/detail_*),
               concrete_floor_worn_001 (hangar floor), metal_plate (hangar doors)   -> assets/tex, assets/env
     props     old_military_crate, metal_tool_chest, metal_jerrycan_green, Barrel_01, old_tyre,
               industrial_storage_cart, ladder_sectioned_01, old_military_compressor -> assets/props
   js/world/dressing.js places the props (layout at the top of the file) and re-skins the floor and doors.
 - env/military.glb: cargo truck, radar truck (spinning array), missile TEL, SAM launcher trailer, jeep, beacon
   and siren poles, sandbag ring, jersey barrier (tools/blender/camo_tex.py, then vehicles_build.py).
   js/world/military.js lays out two SAM batteries, a missile park, a vehicle line, an alert pad with two
   interceptors, and rotating beacons. audio/siren.mp3 (tools/trailer/siren.py) sounds on radar contact.
 - env/pistol.glb: "Desert Eagle" by ELIZION
   (https://sketchfab.com/3d-models/desert-eagle-cabde59f5cf24effaf80536e35d04e95), licensed CC BY 4.0
   (https://creativecommons.org/licenses/by/4.0/). Changed: re-oriented and scaled, parts merged into a frame and
   a moving slide, a loose round and case split out, textures reduced from 4K PNG to 1K WebP
   (tools/blender/deagle_prep.py; the download is kept in tools/downloads/sketchfab). Credited on the page.
   js/world/gunplay.js holsters two of them on the pilot's thighs and runs his idle tricks (rack and catch,
   toss and fire, double spin); audio/gunshot, slide-rack, casing, gun-spin, gun-catch are made with earshot.
 - env/perimeter.glb + perimeter.json: fence post with Y outrigger, guard tower, gate booth, boom barrier, warning
   sign (tools/blender/perimeter_build.py) and the fence line with ground heights (perimeter_layout.py);
   js/world/perimeter.js. js/world/crew.js puts ground crew and guards round the base (the pilot's rig re-used).
 - The trailer is built by tools/trailer: edl.json (the beat-locked cut list), beat.py (the music),
   capture.mjs (headless frame capture through cinematic.html?capture), assemble.py (cut, letterbox, title,
   encode to exports/trailer-30s.mp4).
 - env/detail_grass.webp and env/detail_asphalt.webp are close-up grain for the ground
   (tools/blender/detail_tex.py); environment.js fades them out with distance.
 - env/trees_far.json holds the pines along the valley the opening flight
   passes; tools/blender/flight_paths.py writes it together with
   js/director/flightPaths.js (the scene 1 flight paths, checked against the
   terrain). Re-run it after changing the terrain or the paths.
 - No renaming required — filenames above match the loader manifest exactly
   (see wwwroot/js/assets/manifest.js).
 - GLB files may be Draco-compressed; the Draco decoder is already vendored at
   wwwroot/lib/three/addons/libs/draco/.
 - After adding assets, just reload the page (or re-deploy). The loader logs
   each asset it finds during pre-flight.
============================================================================
