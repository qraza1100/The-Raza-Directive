import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { installAtmosphere, GradeOutputShader } from "./atmosphere.js";
import { GodRaysPass } from "./godrays.js";

installAtmosphere();   // aerial-perspective fog chunks, before any material compiles

/* The Engine owns the renderer, scene, camera, clock and frame loop.
   Systems register update callbacks; the loop drives them each frame. */
export class Engine {
  constructor(container, quality) {
    this.quality = quality;
    this.updaters = new Set();
    this.timer = new THREE.Timer(); // THREE.Clock is deprecated in r185
    this.elapsed = 0;
    this._fps = 0; this._fpsAcc = 0; this._fpsFrames = 0;

    // Renderer
    // No context MSAA: everything renders through the composer's targets, so it was resolved and thrown away.
    this.renderer = new THREE.WebGLRenderer({ antialias: !quality.bloom && quality.tier !== "low", powerPreference: "high-performance", alpha: false });
    // Adaptive resolution: the frame is fill-rate bound on laptop GPUs, so the render scale follows the frame rate.
    this.basePR = Math.min(window.devicePixelRatio, quality.pixelRatioCap);
    this.resScale = 1; this._resAcc = 0; this._resFrames = 0; this._resCool = 0;
    this.renderer.setPixelRatio(this.basePR);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;      // Metro look: AgX highlight roll-off (contrast in the grade)
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // r185 maps PCFSoft to PCF anyway, with a warning
    container.appendChild(this.renderer.domElement);

    // Scene + camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.3, 42000); // terrain spans 40 km
    this.camera.position.set(0, 8, 40);

    // Postprocessing
    this.useComposer = quality.bloom;
    if (this.useComposer) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.godrays = new GodRaysPass(this.camera, { samplesScale: quality.tier === "high" ? 0.25 : 0.2 });
      this.composer.addPass(this.godrays);
      this.bloom = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        0.28, 0.55, 2.4    // strength, radius, threshold: lamps, the sun and its glare bloom; daylight does not
      );
      // sanitise the bloom's input as well (see godrays.js): Inf/NaN in, clean out
      const hp = this.bloom.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace("vec4 texel = texture2D( tDiffuse, vUv );",
        "vec4 texel = texture2D( tDiffuse, vUv ); texel.rgb = any( isnan( texel.rgb ) ) ? vec3( 0.0 ) : min( texel.rgb, vec3( 256.0 ) );");
      hp.needsUpdate = true;
      this.composer.addPass(this.bloom);
      this.grade = new GradeOutputPass();          // tone mapping + sRGB + grade, one pass
      this.composer.addPass(this.grade);
    }

    this.adaptive = true;
    this.minResScale = quality.tier === "high" ? 0.6 : 0.55;
    this._onResize = this.resize.bind(this);
    window.addEventListener("resize", this._onResize);
    this._raf = null;
    this._loop = this._loop.bind(this);
  }

  onUpdate(fn) { this.updaters.add(fn); return () => this.updaters.delete(fn); }

  start() { if (!this._raf) { this.timer.reset(); this._raf = requestAnimationFrame(this._loop); } }
  stop() { if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; } }

  _loop(timestamp) {
    this._raf = requestAnimationFrame(this._loop);
    this.timer.update(timestamp);
    const dt = Math.min(this.timer.getDelta(), 0.05);
    this.elapsed += dt;

    for (const fn of this.updaters) fn(dt, this.elapsed);
    if (this.grade) this.grade.uniforms.time.value = this.elapsed;

    if (this.useComposer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this._adaptResolution(dt);

    // FPS meter (smoothed)
    this._fpsAcc += dt; this._fpsFrames++;
    if (this._fpsAcc >= 0.5) { this._fps = Math.round(this._fpsFrames / this._fpsAcc); this._fpsAcc = 0; this._fpsFrames = 0; }
  }

  /** One fixed-length frame without the rAF loop (capture mode): systems update by dt, then render unless told not to. */
  manualStep(dt, render = true) {
    this.elapsed += dt;
    for (const fn of this.updaters) fn(dt, this.elapsed);
    if (this.grade) this.grade.uniforms.time.value = this.elapsed;
    if (!render) return;
    if (this.useComposer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  get fps() { return this._fps; }

  /** Drop the render scale when frames run long, raise it again when there is headroom (at most once a second). */
  _adaptResolution(dt) {
    if (!this.adaptive) return;
    this._resAcc += dt; this._resFrames++;
    if (this._resAcc < 1.0) return;
    const fps = this._resFrames / this._resAcc;
    this._resAcc = 0; this._resFrames = 0;
    if (this._resCool > 0) { this._resCool--; return; }
    let s = this.resScale;
    if (fps < 46) s = Math.max(this.minResScale, s - (fps < 32 ? 0.15 : 0.08));
    else if (fps > 57 && s < 1) s = Math.min(1, s + 0.05);
    if (Math.abs(s - this.resScale) > 0.001) { this.resScale = s; this._resCool = 1; this._applyResolution(); }
  }

  _applyResolution() {
    const pr = this.basePR * this.resScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (this.useComposer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(window.innerWidth, window.innerHeight);
    }
  }

  /** Compile every material and upload every texture before the film starts, so nothing compiles mid-film: hidden
      things (the pilot until scene 5, his pistols, the ladder, cigar, lighter, muzzle flash) are shown for the
      compile, then hidden again; one real render compiles the shadow passes' depth variants. Lights are left as
      they are: the light count must match the film's, or every program compiles again on the first frame. */
  async precompile() {
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible && !o.isLight) { hidden.push(o); o.visible = true; } });
    try {
      const seen = new Set();
      this.scene.traverse((o) => {
        if (!o.material) return;
        [].concat(o.material).forEach((m) => {
          for (const k in m) {
            const t = m[k];
            if (t && t.isTexture && !seen.has(t)) { seen.add(t); try { this.renderer.initTexture(t); } catch (e) { /* skip */ } }
          }
        });
      });
      await this.renderer.compileAsync(this.scene, this.camera);
      this.scene.traverse((o) => { if (o.isLight && o.shadow) o.shadow.needsUpdate = true; });
      this.renderer.shadowMap.needsUpdate = true;
      this.renderer.render(this.scene, this.camera);
    } catch (e) { console.warn("precompile", e); }
    hidden.forEach((o) => { o.visible = false; });
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.basePR = Math.min(window.devicePixelRatio, this.quality.pixelRatioCap);
    this._applyResolution();
  }

  dispose() {
    this.stop();
    window.removeEventListener("resize", this._onResize);
    this.renderer.dispose();
  }
}

/** OutputPass + GradeShader merged (see GradeOutputShader). */
class GradeOutputPass extends Pass {
  constructor() {
    super();
    this.uniforms = THREE.UniformsUtils.clone(GradeOutputShader.uniforms);
    this.material = new THREE.RawShaderMaterial({ name: GradeOutputShader.name, uniforms: this.uniforms,
      vertexShader: GradeOutputShader.vertexShader, fragmentShader: GradeOutputShader.fragmentShader });
    this._fsQuad = new FullScreenQuad(this.material);
    this._cs = null; this._tm = null;
  }
  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    if (this._cs !== renderer.outputColorSpace || this._tm !== renderer.toneMapping) {
      this._cs = renderer.outputColorSpace; this._tm = renderer.toneMapping;
      const d = {};
      if (THREE.ColorManagement.getTransfer(this._cs) === THREE.SRGBTransfer) d.SRGB_TRANSFER = "";
      if (this._tm === THREE.AgXToneMapping) d.AGX_TONE_MAPPING = "";
      else if (this._tm === THREE.ACESFilmicToneMapping) d.ACES_FILMIC_TONE_MAPPING = "";
      else if (this._tm === THREE.NeutralToneMapping) d.NEUTRAL_TONE_MAPPING = "";
      this.material.defines = d; this.material.needsUpdate = true;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this._fsQuad.render(renderer);
  }
  dispose() { this.material.dispose(); this._fsQuad.dispose(); }
}
