/* Wires the on-screen controls to the audio bus and director callbacks. */
export class Controls {
  constructor(audio, { onSkip, onReplay }) {
    this.audio = audio;

    const volBtn = document.getElementById("btn-vol");
    const volPop = document.getElementById("vol-pop");
    const volRange = document.getElementById("vol-range");
    const muteBtn = document.getElementById("btn-mute");
    const skipBtn = document.getElementById("skip");
    const replayBtn = document.getElementById("btn-replay");

    volBtn.addEventListener("click", () => volPop.classList.toggle("open"));
    volRange.addEventListener("input", () => audio.setMaster(parseInt(volRange.value, 10) / 100));
    document.addEventListener("click", (e) => {
      if (!volPop.contains(e.target) && e.target !== volBtn) volPop.classList.remove("open");
    });

    muteBtn.addEventListener("click", () => {
      const muted = audio.toggleMute();
      muteBtn.textContent = muted ? "UNMUTE" : "MUTE";
      muteBtn.classList.toggle("active", muted);
    });

    skipBtn.addEventListener("click", () => onSkip && onSkip());
    replayBtn.addEventListener("click", () => onReplay && onReplay());
  }
}
