import { webglAvailable } from "./core/webgl.js";
import { detectQuality } from "./core/quality.js";
import { Engine } from "./core/engine.js";
import { CameraRig } from "./core/cameraRig.js";
import { World } from "./world/world.js";
import { AudioManager } from "./audio/audioManager.js";
import { Loader } from "./ui/loader.js";
import { HUD } from "./ui/hud.js";
import { Controls } from "./ui/controls.js";
import { InfoPanels } from "./ui/infoPanels.js";
import { Subtitles } from "./director/subtitles.js";
import { Timeline } from "./director/timeline.js";
import { buildScenes, setInteractiveState, showcaseGuns } from "./director/scenes.js";

async function main() {
  // 0) Preflight: WebGL
  if (!webglAvailable()) {
    document.getElementById("nowebgl").classList.add("show");
    document.getElementById("loader").style.display = "none";
    return;
  }

  const quality = detectQuality();
  const stage = document.getElementById("stage");
  const engine = new Engine(stage, quality);
  const rig = new CameraRig(engine.camera, engine.renderer.domElement);
  engine.onUpdate((dt) => rig.update(dt));

  const audio = new AudioManager();
  const world = new World(engine, quality);
  const subtitles = new Subtitles();
  const loader = new Loader();
  const hud = new HUD(engine);
  hud.setMode("CINEMATIC");

  // Start rendering immediately (loader covers the first frames)
  engine.start();

  // 1) Load portfolio data
  let data = {};
  try { data = await (await fetch("data/portfolio.json", { cache: "no-cache" })).json(); }
  catch (e) { console.error("portfolio.json failed", e); }

  const panels = new InfoPanels(engine, world, data);

  // 2) Shared director context
  const tempOffs = new Set();
  const ctx = {
    engine, camera: engine.camera, rig, world, audio, subtitles, quality,
    hotspots: panels,
    dscale: quality.reducedMotion ? 0.75 : 1,
    killActive: () => {},
    addTemp: (fn) => { const off = engine.onUpdate(fn); tempOffs.add(off); return off; },
    clearTemp: () => { tempOffs.forEach((off) => off()); tempOffs.clear(); },
  };

  // 3) Preflight loading — audio + optional asset upgrades, with progress
  let steps = 0; const totalSteps = 14;
  const bump = (msg) => { steps++; loader.setProgress(Math.min(0.97, steps / totalSteps)); if (msg) loader.setLog(msg); };
  loader.setLog("BUILDING ENVIRONMENT");
  bump();
  await world.upgradeAssets((m) => bump(m));
  loader.setLog("COMPILING SHADERS");
  await engine.precompile();
  loader.setLog("LOADING AUDIO");
  await audio.preload((key, ok) => bump("AUDIO · " + key.toUpperCase() + (ok ? " OK" : " —")));
  loader.ready();

  // 4) Scene dots
  const scenes = buildScenes(ctx);
  const dotsWrap = document.getElementById("scene-dots");
  scenes.forEach(() => { const d = document.createElement("div"); d.className = "d"; dotsWrap.appendChild(d); });
  const dots = Array.from(dotsWrap.children);

  const timeline = new Timeline({
    scenes,
    subtitles, audio,
    onSceneChange: (i, total) => {
      hud.setScene(i, total);
      dots.forEach((d, k) => { d.classList.toggle("on", k === i); d.classList.toggle("done", k < i); });
    },
    onComplete: () => enterInteractive(),
  });
  timeline.bindKiller(() => ctx.killActive());
  // ?perf: hands the engine and the scene runner to tools/trailer/realtime.mjs (a real-time playthrough that logs stalls)
  if (new URLSearchParams(location.search).has("perf")) window.__perf = { engine, timeline, world, ctx };

  function enterInteractive() {
    hud.setMode("INTERACTIVE");
    document.body.classList.add("exploring");
    document.getElementById("explore-hint").classList.add("show");
    panels.show();
  }

  function resetForReplay() {
    ctx.killActive(); ctx.clearTemp();
    timeline.skipRequested = false;
    document.body.classList.remove("exploring");
    document.getElementById("explore-hint").classList.remove("show");
    panels.hide(); panels.closeDossier();
    rig.enterDirector();
    // reset pilot/jet visuals that scene 1 does not itself reset
    world.pilot.root.visible = false;
    world.pilot._heroLock = false;
    world.jet.setCanopy(0); world.jet.setGear(0);
    world.hangar.setDoors(0); world.hangar.setInterior(0);
    world.props.setCigarLit(0); world.props.showLighterFlame(0);
    world.props.cigar.visible = false; world.pilot.grind = 0;
    world.pilot.ikR.w = world.pilot.ikL.w = 0; world.jet.heat = 0; world.jet.flaps = 0;
    world.particles.setVaporSources(null);
    if (world.gunplay) world.gunplay.stop();
    rig.resetLens();
    audio.stop("heroPad", 0.4);
    document.getElementById("curtain").classList.remove("clear"); // back to black
  }

  // Capture mode (?capture): the trailer tools (tools/trailer) step the film frame by frame in film time and read the
  // canvas, so shots render identically however slow the machine is. Nothing runs unless the page is opened with it.
  if (new URLSearchParams(location.search).has("capture")) {
    const { gsap } = await import("./vendor-gsap.js");
    window.__film = {
      ctx,
      begin(w, h) {
        document.getElementById("loader").style.display = "none";
        document.getElementById("curtain").classList.add("clear");
        engine.stop();
        engine.adaptive = false; engine.resScale = 1; engine._applyResolution();
        // unhook GSAP's root from its ticker (sleep() alone re-wakes whenever a tween is created): film time
        // then advances only through step()
        gsap.ticker.remove(gsap.updateRoot);
        this.t = gsap.ticker.time;
        return [engine.renderer.domElement.width, engine.renderer.domElement.height];
      },
      // 0-7 are the film's scenes; 8 is the gun show (capture only, for the trailer)
      run(i) {
        this.done = false; this.speed = 1; ctx.clearTemp();
        const go = i === 8 ? () => { ctx.rig.resetLens(); return showcaseGuns(ctx); } : scenes[i];
        go().then(() => { ctx.clearTemp(); this.done = true; });
      },
      // speed < 1 is slow motion: film time advances by dt x speed per captured frame (the trailer's bullet catch)
      step(dt, grab) {
        const s = this.speed || 1;
        this.t += dt * s;
        gsap.updateRoot(this.t);
        engine.manualStep(dt * s, !!grab);
        return grab ? engine.renderer.domElement.toDataURL("image/jpeg", 0.93) : null;
      },
    };
  }

  // 5) Controls
  const controls = new Controls(audio, {
    onSkip: () => {
      timeline.requestSkip();
      ctx.killActive(); ctx.clearTemp();
      document.getElementById("curtain").classList.add("clear");
      setInteractiveState(ctx);
      enterInteractive();
    },
    onReplay: () => {
      resetForReplay();
      setTimeout(() => timeline.play(ctx), 400);
    },
  });

  // 6) ENGAGE → unlock audio, drop the loader, roll the film
  loader.onEngage(async () => {
    await audio.unlock();
    loader.hide();
    document.body.classList.add("filmic");
    setTimeout(() => timeline.play(ctx), 500);
  });
}

main();
