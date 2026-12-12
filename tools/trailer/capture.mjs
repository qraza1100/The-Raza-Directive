// Capture the trailer's shots from the running site, frame by frame in film time (see main-cinematic.js ?capture).
//   node capture.mjs [--url http://localhost:5080/cinematic.html?capture] [--out frames]
// Reads edl.json (windows per scene), runs scenes 0,2,3,4,5 in order, steps 1/30 s at a time and writes
// frames/s<scene>_<frame>.jpg (frame = scene-local time x 30) for every frame inside a window.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("D:/Apps/HyperFrames/package.json");
const puppeteer = require("puppeteer-core");

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const URL = arg("--url", "http://localhost:5080/cinematic.html?capture");
const OUT = arg("--out", "frames");
const W = +arg("--w", 1920), H = +arg("--h", 1080);
const edl = JSON.parse(fs.readFileSync("edl.json", "utf8"));
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-webgl", `--window-size=${W},${H}`,
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warn") console.log("PAGE", m.type(), m.text().slice(0, 200)); });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await page.goto(URL, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__film && document.querySelector("#engage.ready"), { timeout: 300000, polling: 500 });
const size = await page.evaluate(() => window.__film.begin());
const gl = await page.evaluate(() => { const c = document.createElement("canvas").getContext("webgl2"); const d = c && c.getExtension("WEBGL_debug_renderer_info"); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?"; });
console.log("canvas", size, "gpu", gl);

const dt = 1 / edl.fps;
let total = 0;
const only = arg("--scenes", "0,2,3,4,5").split(",").map(Number);
for (const scene of only) {
  const wins = (edl.windows[String(scene)] || []).slice().sort((a, b) => a[0] - b[0]);
  await page.evaluate((i) => window.__film.run(i), scene);
  let f = 0, grabbed = 0;
  const t0 = Date.now();
  for (;;) {
    const t = f * dt;
    const inWin = wins.some(([a, b]) => t >= a - 1e-6 && t <= b + 1e-6);
    if (inWin) {
      const url = await page.evaluate((d) => window.__film.step(d, true), dt);
      fs.writeFileSync(path.join(OUT, `s${scene}_${String(f).padStart(5, "0")}.jpg`), Buffer.from(url.split(",")[1], "base64"));
      grabbed++; f++;
    } else {
      // run ahead without rendering to the next window (or to the scene's end), in one round trip
      const next = wins.find(([a]) => a > t + 1e-6);
      const n = next ? Math.max(1, Math.round((next[0] - t) / dt)) : 30;
      const done = await page.evaluate((k, d) => { for (let i = 0; i < k; i++) window.__film.step(d, false); return window.__film.done; }, n, dt);
      f += n;
      if (!next && done) break;
    }
    if (f > 60 * 30) break;   // a scene never runs this long; guard
  }
  total += grabbed;
  console.log(`scene ${scene}: ${grabbed} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s (scene ran ${(f * dt).toFixed(1)} s)`);
}
console.log("CAPTURED", total);
await browser.close();
