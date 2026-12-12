import { AUDIO, AUDIO_META } from "../assets/manifest.js";

/* Audio bus (Web Audio API). Looping ambience streams via HTMLMediaElement to
   keep memory low; one-shots (whoosh, drum, jet, lighter, cigar...) are decoded
   to AudioBuffers up front and fired through AudioBufferSourceNodes for
   zero-latency, overlappable playback (fixes the whoosh stutter). Master +
   per-layer gains, mute, and safe no-ops for any missing file. Output is gated
   behind the ENGAGE gesture. */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.layers = {};        // ambient | music | fx -> GainNode
    this.loops = {};         // key -> { el, node, meta, ok }   (looping beds)
    this.buffers = {};       // key -> { buffer, meta }          (one-shots)
    this.enabled = false;
    this.muted = false;
    this.masterValue = 0.7;
    this._pendingLoops = new Set();
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.masterValue;
    this.master.connect(this.ctx.destination);
    for (const layer of ["ambient", "music", "fx"]) {
      const g = this.ctx.createGain(); g.gain.value = 1; g.connect(this.master);
      this.layers[layer] = g;
    }
  }

  async preload(onEach) {
    this.init();
    const entries = Object.entries(AUDIO);
    await Promise.all(entries.map(async ([key, url]) => {
      const meta = AUDIO_META[key] || { loop: false, gain: 0.6, layer: "fx" };
      if (meta.loop) {
        // streaming element for loops
        const el = new Audio();
        el.preload = "auto"; el.loop = true; el.crossOrigin = "anonymous"; el.src = url;
        const ok = await new Promise((res) => {
          let done = false; const d = (v) => { if (!done) { done = true; res(v); } };
          el.addEventListener("canplaythrough", () => d(true), { once: true });
          el.addEventListener("loadeddata", () => d(true), { once: true });
          el.addEventListener("error", () => d(false), { once: true });
          setTimeout(() => d(el.readyState >= 2), 5000); el.load();
        });
        let node = null;
        if (ok) { try { node = this.ctx.createMediaElementSource(el); node.connect(this.layers[meta.layer] || this.master); } catch (e) {} }
        el.volume = 1;
        this.loops[key] = { el, node, meta, ok };
        if (onEach) onEach(key, ok);
      } else {
        // decode one-shot into a buffer
        let ok = false;
        try {
          const res = await fetch(url, { cache: "force-cache" });
          if (res.ok) {
            const arr = await res.arrayBuffer();
            const buffer = await new Promise((resolve, reject) => {
              const p = this.ctx.decodeAudioData(arr, resolve, reject);
              if (p && p.then) p.then(resolve, reject);
            });
            this.buffers[key] = { buffer, meta }; ok = true;
          }
        } catch (e) { /* missing/undecodable → silent no-op */ }
        if (onEach) onEach(key, ok);
      }
    }));
  }

  async unlock() {
    this.init();
    this.enabled = true;
    if (this.ctx.state === "suspended") { try { await this.ctx.resume(); } catch (e) {} }
    for (const key of this._pendingLoops) this.loop(key);
    this._pendingLoops.clear();
  }

  has(key) { return !!(this.buffers[key] || (this.loops[key] && this.loops[key].ok)); }

  /** Fire a one-shot with zero latency (falls back to loop-element if needed).
      opts: offset (s into the file, e.g. skip a recording's lead-in), dur (s, then a short fade), rate. */
  play(key, gain, opts = {}) {
    if (!this.enabled || this.muted) return;
    const b = this.buffers[key];
    if (b) {
      try {
        const src = this.ctx.createBufferSource(); src.buffer = b.buffer;
        if (opts.rate) src.playbackRate.value = opts.rate;
        const g = this.ctx.createGain(); const g0 = gain != null ? gain : b.meta.gain; g.gain.value = g0;
        src.connect(g); g.connect(this.layers[b.meta.layer] || this.master);
        const now = this.ctx.currentTime, off = Math.max(0, opts.offset || 0);
        if (opts.dur) {
          g.gain.setValueAtTime(g0, now + Math.max(0, opts.dur - 0.35));
          g.gain.linearRampToValueAtTime(0, now + opts.dur);
          src.start(0, off, opts.dur + 0.05);
        } else src.start(0, off);
      } catch (e) {}
      return;
    }
    const l = this.loops[key];
    if (l && l.ok) { try { l.el.currentTime = opts.offset || 0; const p = l.el.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
  }

  loop(key) {
    const l = this.loops[key];
    if (!l || !l.ok) return;
    if (!this.enabled) { this._pendingLoops.add(key); return; }
    try { l.el.loop = true; const p = l.el.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  }

  stop(key, fadeSec = 0.6) {
    const l = this.loops[key];
    if (!l || !l.ok) return;
    if (fadeSec <= 0) { l.el.pause(); l.el.currentTime = 0; return; }
    const start = l.el.volume, t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / (fadeSec * 1000));
      l.el.volume = start * (1 - k);
      if (k < 1) requestAnimationFrame(step); else { l.el.pause(); l.el.volume = start; }
    };
    requestAnimationFrame(step);
  }

  fadeTo(key, target, sec = 1.0) {
    const l = this.loops[key];
    if (!l || !l.ok) return;
    const start = l.el.volume, t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
      l.el.volume = start + (target - start) * k;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  setMaster(v) { this.masterValue = Math.max(0, Math.min(1, v)); if (this.master) this.master.gain.value = this.muted ? 0 : this.masterValue; }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : this.masterValue; }
  toggleMute() { this.setMuted(!this.muted); return this.muted; }
}
