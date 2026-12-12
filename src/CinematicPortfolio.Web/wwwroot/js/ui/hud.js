/* Live HUD readouts. Registered with the engine loop; throttled text writes. */
export class HUD {
  constructor(engine) {
    this.engine = engine;
    this.clock = document.getElementById("hud-clock");
    this.fps = document.getElementById("hud-fps");
    this.sceneEl = document.getElementById("hud-scene");
    this.modeEl = document.getElementById("hud-mode");
    this._acc = 0;
    this._start = performance.now();
    engine.onUpdate((dt) => this._tick(dt));
  }

  setScene(i, total) { this.sceneEl.textContent = `SEQ ${String(i + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`; }
  setMode(m) { this.modeEl.textContent = "MODE · " + m; }

  _tick(dt) {
    this._acc += dt;
    if (this._acc < 0.25) return;
    this._acc = 0;
    const t = (performance.now() - this._start) / 1000;
    const hh = String(Math.floor(t / 3600) % 24).padStart(2, "0");
    const mm = String(Math.floor(t / 60) % 60).padStart(2, "0");
    const ss = String(Math.floor(t) % 60).padStart(2, "0");
    this.clock.textContent = `${hh}:${mm}:${ss}`;
    this.fps.textContent = this.engine.fps + " FPS";
  }
}
