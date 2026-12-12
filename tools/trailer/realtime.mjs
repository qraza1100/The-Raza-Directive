// Play the film in real time (headless, like a visitor) and report stalls: frame times per scene, every frame over
// 100 ms, and every shader program compiled after loading (a compile mid-film is a freeze).
//   node realtime.mjs [--w 1280 --h 720] [--interactive 20]
import { createRequire } from "node:module";
const require = createRequire("D:/Apps/HyperFrames/package.json");
const puppeteer = require("puppeteer-core");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const W = +arg("--w", 1280), H = +arg("--h", 720), EXTRA = +arg("--interactive", 20);
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", `--window-size=${W},${H}`, "--autoplay-policy=no-user-gesture-required"],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) console.log("CONSOLE", m.text().slice(0, 200)); });
await page.evaluateOnNewDocument(() => {
  window.__fr = []; let last = performance.now();
  const loop = (t) => { window.__fr.push([t, t - last]); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
});
const t0 = Date.now();
await page.goto("http://localhost:5080/cinematic.html?perf", { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__perf && document.querySelector("#engage.ready"), { timeout: 600000, polling: 500 });
console.log(`loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s, programs ${await page.evaluate(() => window.__perf.engine.renderer.info.programs.length)}`);
await page.evaluate(() => { window.__fr.length = 0; window.__log = []; });
await page.click("#engage");
// sample once a second: scene, programs, render scale
const samples = [];
let done = false, extraUntil = 0;
for (let s = 0; s < 400; s++) {
  await new Promise((r) => setTimeout(r, 1000));
  const x = await page.evaluate(() => ({ t: performance.now(), scene: window.__perf.timeline.index, running: window.__perf.timeline.running,
    programs: window.__perf.engine.renderer.info.programs.length, scale: +window.__perf.engine.resScale.toFixed(2),
    exploring: document.body.classList.contains("exploring"), gun: window.__perf.world.gunplay ? window.__perf.world.gunplay.busy : null }));
  samples.push(x);
  if (x.exploring && !done) { done = true; extraUntil = s + EXTRA; }
  if (done && s >= extraUntil) break;
}
const fr = await page.evaluate(() => window.__fr);
await browser.close();
// per scene stats
const sceneAt = (t) => { let sc = samples[0].scene; for (const x of samples) { if (x.t <= t) sc = x.exploring ? "explore" : x.scene; } return sc; };
const stats = {};
for (const [t, dt] of fr) {
  const sc = sceneAt(t); const s = stats[sc] || (stats[sc] = { n: 0, sum: 0, long: [], max: 0 });
  s.n++; s.sum += dt; s.max = Math.max(s.max, dt); if (dt > 100) s.long.push(Math.round(dt));
}
for (const [sc, s] of Object.entries(stats)) {
  console.log(`scene ${sc}: ${(s.sum / 1000).toFixed(1)} s, ${(1000 * s.n / s.sum).toFixed(0)} fps avg, max frame ${Math.round(s.max)} ms, frames >100 ms: ${s.long.length}${s.long.length ? " [" + s.long.slice(0, 12).join(", ") + "]" : ""}`);
}
let prev = samples[0].programs;
for (const x of samples) { if (x.programs !== prev) { console.log(`programs ${prev} -> ${x.programs} during scene ${x.exploring ? "explore" : x.scene}`); prev = x.programs; } }
console.log("render scale over time:", samples.map((x) => x.scale).join(" "));
