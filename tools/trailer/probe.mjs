// Probe the live world headlessly: run setup JS, step time, grab frames from given cameras, print what the JS returns.
//   node probe.mjs --setup setup.js [--views "x,y,z,lx,ly,lz,fov;..."] [--steps "t1,t2"] [--out probe]
// setup.js is the body of an async function (ctx, THREE) run in the page after the interactive state is set; it may
// return JSON-able data. Each --steps time (s, film time after setup) grabs every view as probe/<t>_<view>.jpg.
// A view's position/look are relative to the pilot's root when prefixed with "p:" (e.g. "p:0,1.2,2.5,0,1.1,0,35").
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("D:/Apps/HyperFrames/package.json");
const puppeteer = require("puppeteer-core");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg("--out", "probe");
const setup = fs.readFileSync(arg("--setup"), "utf8");
const views = arg("--views", "").split(";").filter(Boolean);
const steps = arg("--steps", "0").split(",").map(Number);
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--window-size=1280,720"],
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
page.on("console", (m) => { if (["error", "warn"].includes(m.type()) || m.text().startsWith("PROBE")) console.log("CONSOLE", m.type(), m.text()); });
await page.goto("http://localhost:5080/cinematic.html?capture", { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__film && document.querySelector("#engage.ready"), { timeout: 300000, polling: 500 });
await page.evaluate(() => window.__film.begin());
await page.evaluate(() => { const f = window.__film; f.run(7); let n = 0; while (!f.done && n++ < 600) f.step(1 / 30, false); f.ctx.rig.enterDirector(); });
const out = await page.evaluate(async (src) => {
  const ctx = window.__film.ctx, THREE = await import("three");
  const fn = new (Object.getPrototypeOf(async function () {}).constructor)("ctx", "THREE", src);
  return await fn(ctx, THREE);
}, setup);
console.log("SETUP", JSON.stringify(out));
let t = 0;
const dt = 1 / 30;
for (const at of steps) {
  const n = Math.max(0, Math.round((at - t) / dt));
  await page.evaluate((k, d) => { for (let i = 0; i < k; i++) window.__film.step(d, false); }, n, dt);
  t += n * dt;
  for (let vi = 0; vi < views.length; vi++) {
    const url = await page.evaluate(async (v, d) => {
      const ctx = window.__film.ctx, THREE = await import("three");
      const rel = v.startsWith("p:"); const a = (rel ? v.slice(2) : v).split(",").map(Number);
      const p = ctx.world.pilot.root;
      const pos = new THREE.Vector3(a[0], a[1], a[2]), look = new THREE.Vector3(a[3], a[4], a[5]);
      if (rel) { p.updateMatrixWorld(true); p.localToWorld(pos); p.localToWorld(look); }
      ctx.rig.fov = a[6] || 35; ctx.rig.handheld = 0; ctx.rig.lock(pos, look);
      ctx.engine.camera.fov = a[6] || 35; ctx.engine.camera.updateProjectionMatrix();
      return window.__film.step(0.0001, true);
    }, views[vi], dt);
    const f = path.join(OUT, `${at}_${vi}.jpg`);
    fs.writeFileSync(f, Buffer.from(url.split(",")[1], "base64"));
    console.log("FRAME", f);
  }
  const info = await page.evaluate(() => (window.__probeInfo ? window.__probeInfo() : null));
  if (info) console.log("INFO", at, JSON.stringify(info));
}
await browser.close();
