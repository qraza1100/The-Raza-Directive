// Grab single frames from the film at given scene times (headless, film time), for checking shots.
//   node peek.mjs --shots "4:6.6,4:11,5:2.3,5:3.3" [--out peek]
// Scenes run in the order given (state carries over, as in the film); each listed time writes peek/<scene>_<t>.jpg.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("D:/Apps/HyperFrames/package.json");
const puppeteer = require("puppeteer-core");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg("--out", "peek");
const shots = arg("--shots", "").split(",").filter(Boolean).map((s) => s.split(":").map(Number));
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--window-size=1280,720"],
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await page.goto("http://localhost:5080/cinematic.html?capture", { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__film && document.querySelector("#engage.ready"), { timeout: 300000, polling: 500 });
await page.evaluate(() => window.__film.begin());
const dt = 1 / 30;
let scene = -1, t = 0;
for (const [sc, at] of shots) {
  if (sc !== scene) {
    if (scene >= 0) await page.evaluate((d) => { let n = 0; while (!window.__film.done && n++ < 3600) window.__film.step(d, false); }, dt);
    await page.evaluate((i) => window.__film.run(i), sc);
    scene = sc; t = 0;
  }
  const n = Math.max(0, Math.round((at - t) / dt));
  await page.evaluate((k, d) => { for (let i = 0; i < k; i++) window.__film.step(d, false); }, n, dt);
  t += n * dt;
  const url = await page.evaluate((d) => window.__film.step(d, true), dt);
  t += dt;
  const info = await page.evaluate(() => {
    const w = window.__film.ctx.world, p = w.pilot, pr = w.props, V = p.root.position.constructor;
    const m = p.mouthWorld(new V()), back = pr.cigar.localToWorld(new V(-0.12, 0, 0));
    return { mouth: m.toArray().map((v) => +v.toFixed(2)), cigarEnd: back.toArray().map((v) => +v.toFixed(2)),
      gapCm: pr.cigar.visible ? +(back.distanceTo(m) * 100).toFixed(1) : null, pilot: p.root.position.toArray().map((v) => +v.toFixed(2)) };
  });
  const f = path.join(OUT, `${sc}_${at}.jpg`);
  fs.writeFileSync(f, Buffer.from(url.split(",")[1], "base64"));
  console.log("PEEK", f, JSON.stringify(info));
}
await browser.close();
