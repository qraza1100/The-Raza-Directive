/* Loading + ENGAGE gate. Audio and motion only start after the user presses
   ENGAGE (a real gesture), satisfying autoplay policies. */
export class Loader {
  constructor() {
    this.root = document.getElementById("loader");
    this.fill = document.getElementById("load-fill");
    this.pct = document.getElementById("load-pct");
    this.log = document.getElementById("load-log");
    this.engageBtn = document.getElementById("engage");
    this._onEngage = null;
    this.engageBtn.addEventListener("click", () => {
      if (this._onEngage) this._onEngage();
    });
  }

  setProgress(p) {
    const v = Math.round(Math.max(0, Math.min(1, p)) * 100);
    this.fill.style.width = v + "%";
    this.pct.textContent = v + "%";
  }
  setLog(t) { this.log.textContent = t; }

  ready() {
    this.setProgress(1);
    this.setLog("SYSTEMS NOMINAL — READY");
    this.engageBtn.classList.add("ready");
  }

  onEngage(fn) { this._onEngage = fn; }

  hide() { this.root.classList.add("gone"); setTimeout(() => (this.root.style.display = "none"), 800); }
}
