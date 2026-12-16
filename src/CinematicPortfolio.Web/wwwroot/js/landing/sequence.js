/* A filmed performance played by scroll: frames from tools/poster/make_sequence.py drawn on a canvas.
   Returns show(progress 0..1), or null when no sequence has been built. */

const BASE = "assets/poster/";

export async function createSequence(figure) {
  const info = await fetch(`${BASE}seq.json`, { cache: "no-cache" }).then((r) => r.json()).catch(() => null);
  if (!info?.count) return null;

  const frames = Array.from({ length: info.count }, (_, i) => {
    const img = new Image();
    img.src = `${BASE}seq/${String(i).padStart(3, "0")}.webp`;
    return img;
  });
  await frames[0].decode();

  const canvas = document.createElement("canvas");
  canvas.className = "sequence";
  canvas.width = info.width;
  canvas.height = info.height;
  const ctx = canvas.getContext("2d");
  figure.style.aspectRatio = `${info.width} / ${info.height}`;
  figure.replaceChildren(canvas);

  let drawn = -1;
  return (progress) => {
    let i = Math.round(Math.min(1, Math.max(0, progress)) * (frames.length - 1));
    while (i > 0 && !frames[i].complete) i--;      // still loading: hold the last frame we have
    if (i === drawn) return;
    drawn = i;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(frames[i], 0, 0);
  };
}
