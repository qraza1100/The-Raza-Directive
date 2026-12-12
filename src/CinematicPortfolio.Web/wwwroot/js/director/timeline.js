import { gsap } from "../vendor-gsap.js";

/* The Timeline strings the eight scene builders together, inserting a
   fade-to-black + drum-hit "cut" between each so pacing reads like film editing
   rather than page navigation. Supports skip-to-interactive and full replay. */
// A long frame (a stall, a background tab) may only move film time on by 33 ms: the film slows for a moment instead
// of jumping over a beat of it (the default lets anything under 500 ms through in full).
gsap.ticker.lagSmoothing(120, 33);

export class Timeline {
  constructor({ scenes, subtitles, audio, onSceneChange, onComplete }) {
    this.scenes = scenes;             // array of async scene fns (ctx) => Promise
    this.subtitles = subtitles;
    this.audio = audio;
    this.onSceneChange = onSceneChange;
    this.onComplete = onComplete;
    this.curtain = document.getElementById("curtain");
    this.index = 0;
    this.running = false;
    this.skipRequested = false;
    this._current = null;
  }

  async _fadeToBlack(ms = 480) {
    this.curtain.classList.remove("clear");
    await this._wait(ms);
  }
  _clearBlack() { this.curtain.classList.add("clear"); }

  _wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

  async _cut() {
    // drum hit on the cut
    this.audio.play("drumHit");
    await this._fadeToBlack(460);
    await this._wait(180);            // brief hold on black
  }

  async play(ctx) {
    this.running = true;
    for (this.index = 0; this.index < this.scenes.length; this.index++) {
      if (this.skipRequested) break;
      this.onSceneChange && this.onSceneChange(this.index, this.scenes.length);

      // Between scenes: filmic cut (skip the very first cut — we open from black)
      if (this.index > 0) await this._cut();

      // The scene builder sets up camera/world *under* black, then we reveal.
      this._current = this.scenes[this.index];
      const runner = this._current(ctx);       // returns a promise resolving at scene end
      // Reveal after the scene had a beat to arrange the first frame
      await this._wait(60);
      this._clearBlack();
      await runner;
    }
    this.running = false;
    if (!this.skipRequested && this.onComplete) this.onComplete();
  }

  requestSkip() { this.skipRequested = true; if (this._killTweens) this._killTweens(); }

  bindKiller(fn) { this._killTweens = fn; }
}
