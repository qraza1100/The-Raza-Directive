/* Lower-third caption controller for scene labels + telemetry lines. */
export class Subtitles {
  constructor() {
    this.root = document.getElementById("subtitle");
    this.tag = this.root.querySelector(".st-tag");
    this.line = this.root.querySelector(".st-line");
    this._hideT = null;
  }

  show(tag, line, holdMs = 3200) {
    clearTimeout(this._hideT);
    this.tag.textContent = tag || "";
    this.line.textContent = line || "";
    this.root.classList.add("show");
    if (holdMs > 0) this._hideT = setTimeout(() => this.hide(), holdMs);
  }

  hide() { this.root.classList.remove("show"); }
}
