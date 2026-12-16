/* The fixed poster behind the page, choreographed by scroll. The figure is, in order of preference:
   a filmed performance (seq.json), else the photo puppet; ?drawn shows the drawn character, which has
   arms of its own and swaps its glasses for shades. Every screen is a pose the scroll moves between. */
import { createCharacter } from "./character.js";
import { createPuppet } from "./puppet.js";
import { createSequence } from "./sequence.js";

// camera: x (vw), y (vh), s (scale), dim, word | body: torso, head (degrees), yaw, nod (px), smile
// arms: named poses from character.js | drop: how far the shades sit down the nose
const SHOTS = {
  hero:        { x: 73, y: 0,  s: 1.00, dim: 0.00, word: 1, torso: -7, head: -5, yaw: -7,  nod: 0, smile: 0.2, drop: 0,  armL: "pocket", armR: "pocket" },
  about:       { x: 56, y: 11,  s: 1.06, dim: 0.10, word: 0, torso: 7,  head: 6,  yaw: 10,  nod: 0, smile: 0.5, drop: 0,  armL: "pocket", armR: "pocket" },
  work:        { x: 76, y: 2,  s: 1.34, dim: 0.30, word: 0, torso: -7, head: -8, yaw: -12, nod: 2, smile: 0.3, drop: 0,  armL: "temple", armR: "pocket" },
  journey:     { x: 50, y: 2,  s: 1.38, dim: 0.40, word: 0, torso: 4,  head: 8,  yaw: 4,   nod: 9, smile: 0.4, drop: 20, armL: "pocket", armR: "temple" },
  toolkit:     { x: 81, y: 2,  s: 1.30, dim: 0.22, word: 0, torso: -6, head: -7, yaw: -9,  nod: 2, smile: 0.2, drop: 0,  armL: "pocket", armR: "chin" },
  credentials: { x: 50, y: 6,  s: 1.06, dim: 0.18, word: 0, torso: 6,  head: 4,  yaw: 7,   nod: 0, smile: 0.5, drop: 0,  armL: "pocket", armR: "tie" },
  contact:     { x: 56, y: 2,  s: 1.00, dim: 0.06, word: 0, torso: -2, head: 3,  yaw: 0,   nod: 0, smile: 1.0, drop: 0,  armL: "wave",   armR: "pocket" },
};
const NARROW = {
  hero:  { x: 50, y: -6, s: 0.96, dim: 0.00, word: 0.7 },
  other: { x: 50, y: 6,  s: 1.04, dim: 0.62, word: 0 },
};
// the photo's head sits at the very top of its frame, so it needs less lift on phones
const NARROW_PHOTO = { x: 50, y: 0, s: 0.95, dim: 0.00, word: 0.7 };
const NUMBERS = ["x", "y", "s", "dim", "word", "torso", "head", "yaw", "nod", "smile", "drop"];
const DEG = Math.PI / 180;
/* The filmed take, in seconds of its 10: where it is when the page is at the top, at the second screen
   and at the third. Change these if the video changes. */
const TAKE = { length: 10, start: 1.5, second: 4.7, third: 8.2 };

const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const span = (p, a, b) => ease(clamp((p - a) / (b - a)));   // 0..1 while p runs from a to b
const arm = (from, to = from, t = 0) => ({ from, to, t });

/* The first-screen routine, p = 0..1 of the scroll through it. */
function swapGlasses(p) {
  const armR =
    p < 0.22 ? arm("pocket", "temple", span(p, 0.03, 0.2)) :
    p < 0.46 ? arm("temple", "chest", span(p, 0.24, 0.4)) :
    p < 0.80 ? arm("chest", "temple", span(p, 0.52, 0.72)) :
    arm("temple", "pocket", span(p, 0.84, 0.98));
  return {
    armR,
    clear: { on: 1 - span(p, 0.22, 0.3), show: 1 - span(p, 0.4, 0.46), side: "R", drop: 0 },
    dark:  { on: span(p, 0.7, 0.8), show: span(p, 0.46, 0.53), side: "R", drop: 0 },
    torso: -7 + 14 * span(p, 0.12, 0.92),     // leans from his right to his left
    head: -5 + 11 * span(p, 0.2, 0.95),
    yaw: -7 + 17 * span(p, 0.3, 0.95),
    raise: span(p, 0.26, 0.4) - span(p, 0.74, 0.86),
  };
}

export function initStage(stage, onShot) {
  const figure = stage.querySelector(".figure");
  const sections = [...document.querySelectorAll("[data-frame]")];
  const narrow = matchMedia("(max-width: 860px)");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let mode = "drawn";
  const shotFor = (key) => {
    if (!narrow.matches) return SHOTS[key];
    const small = key === "hero" && mode !== "drawn" ? NARROW_PHOTO : NARROW[key] || NARROW.other;
    return { ...SHOTS[key], ...small };
  };
  let draw = null;
  const use = (name, renderer) => {
    mode = name;
    figure.classList.toggle("is-photo", name !== "drawn");
    figure.classList.toggle("is-film", name === "film");
    draw = renderer;
  };
  async function choose() {
    if (!new URLSearchParams(location.search).has("drawn")) {
      const film = await createSequence(figure);
      if (film) return use("film", film);
      const photo = await createPuppet(figure);
      if (photo) return use("photo", photo);
    }
    use("drawn", createCharacter(figure));
  }
  choose().catch((e) => { console.warn("figure fallback", e); use("drawn", createCharacter(figure)); });

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) onShot(e.target.id);
  }, { rootMargin: "-50% 0px -50% 0px" });
  sections.forEach((s) => io.observe(s));

  /* A screen holds its pose while it fills the view; the move to the next one happens over the last
     70% of a viewport before that next screen reaches the top. */
  function timeline() {
    const y = window.scrollY, vh = window.innerHeight;
    let i = 0;
    while (i < sections.length - 1 && y >= sections[i + 1].offsetTop) i++;
    const here = sections[i], next = sections[i + 1] || here;
    const start = next.offsetTop - vh * 0.7;
    const t = next === here ? 0 : ease(clamp((y - start) / (vh * 0.7)));
    const hold = Math.max(start - here.offsetTop, 1);
    const inside = here.offsetHeight > vh * 1.3 ? clamp((y - here.offsetTop) / hold) : 0;
    const act = clamp(y / Math.max(sections[2].offsetTop, 1));   // the glasses swap: done as the third screen arrives
    return { from: here.dataset.frame, to: next.dataset.frame, t, inside, act };
  }

  let mx = 0, my = 0;
  window.addEventListener("pointermove", (e) => {
    if (still.matches || e.pointerType !== "mouse") return;
    mx = e.clientX / window.innerWidth * 2 - 1;
    my = e.clientY / window.innerHeight * 2 - 1;
  }, { passive: true });

  const layers = [...stage.querySelectorAll("[data-depth]")];
  const now = { ...shotFor("hero") };
  // a menu jump lands on the new pose while the page is faded out, with nothing to replay
  let snap = false;
  window.addEventListener("page-jump", () => { snap = true; });

  let cx = 0, cy = 0, act = 0, film = TAKE.start, last = performance.now(), blinkAt = 2;

  // where the take should be for this scroll position, in seconds
  function takeAt(y) {
    const second = sections[1].offsetTop, third = sections[2].offsetTop;
    const end = document.documentElement.scrollHeight - window.innerHeight;
    const part = (from, to, a, b) => a + (b - a) * clamp((y - from) / Math.max(to - from, 1));
    if (y < second) return part(0, second, TAKE.start, TAKE.second);
    if (y < third) return part(second, third, TAKE.second, TAKE.third);
    return part(third, end, TAKE.third, TAKE.length);
  }

  function frame(time) {
    const dt = Math.min((time - last) / 1000, 0.1);
    last = time;
    const calm = still.matches;
    const k = calm || snap ? 1 : 1 - Math.exp(-dt * 5);
    const seconds = time / 1000;
    const line = timeline();
    const a = shotFor(line.from), b = shotFor(line.to);
    act += (line.act - act) * k;
    cx += (mx - cx) * k * 0.5;
    cy += (my - cy) * k * 0.5;

    // while the routine plays, the body follows it instead of the two screen poses
    const performing = act < 0.999;
    const routine = swapGlasses(act);
    for (const key of NUMBERS) {
      let goal = a[key] + (b[key] - a[key]) * line.t;
      if (performing && key in routine) goal = routine[key];
      now[key] += (goal - now[key]) * k;
    }
    stage.style.setProperty("--dim", now.dim.toFixed(3));
    stage.style.setProperty("--word", now.word.toFixed(3));
    figure.style.setProperty("--x", now.x.toFixed(2));
    figure.style.setProperty("--y", now.y.toFixed(2));
    figure.style.setProperty("--s", now.s.toFixed(3));
    for (const l of layers) {
      const d = +l.dataset.depth;
      l.style.setProperty("--px", `${(-cx * d).toFixed(2)}px`);
      l.style.setProperty("--py", `${(-cy * d * 0.4).toFixed(2)}px`);
    }

    // alive at rest: breathing, a slow weight shift and blinks; long screens keep swaying as you scroll
    if (seconds > blinkAt + 0.16) blinkAt = seconds + 2 + Math.random() * 3;
    const blink = calm || seconds < blinkAt ? 0 : Math.sin(Math.PI * clamp((seconds - blinkAt) / 0.16));
    const sway = calm ? 0 : Math.sin(line.inside * Math.PI * 3);
    const idle = calm ? 0 : 1;
    const done = !performing;
    if (mode === "film") {
      // eased and never faster than 2.2x real time; a gap too big to play (scrollbar drag) dissolves
      const goal = takeAt(window.scrollY), gap = goal - film;
      const dissolve = !calm && !snap && Math.abs(gap) > 3;
      if (calm || snap || dissolve) film = goal;
      else film += Math.min(Math.max(gap * (1 - Math.exp(-dt * 6)), -2.2 * dt), 2.2 * dt);
      draw?.(film / TAKE.length, dissolve);
    } else if (mode === "photo") {
      const torso = now.torso + sway * 3 + idle * Math.sin(seconds * 0.8) * 0.5;
      draw?.({
        torso: torso * 0.75 * DEG,
        shoulder: -torso * 3.4,
        head: (now.head * 1.15 - sway * 4 + cx * 2.5 + idle * Math.sin(seconds * 0.9 + 1) * 0.6) * DEG,
        yaw: now.yaw + sway * 5 + cx * 6,
        nod: now.nod * 0.5 + cy * 3,
        breath: idle * Math.sin(seconds * 1.7) * 1.6,
        shades: performing ? span(act, 0.42, 0.68) : 1,
      });
    } else draw?.({
      torso: now.torso + sway * 3 + idle * Math.sin(seconds * 0.8) * 1.1,
      head: now.head - sway * 4 + cx * 3 + idle * Math.sin(seconds * 0.8 + 1.2) * 1.4,
      yaw: now.yaw + sway * 6 + cx * 8,
      nod: now.nod + cy * 4,
      breath: idle * (Math.sin(seconds * 1.7) * 2.2),
      blink, smile: now.smile,
      raise: performing ? routine.raise : now.drop / 20,
      armL: arm(a.armL, b.armL, line.t),
      armR: performing ? routine.armR : arm(a.armR, b.armR, line.t),
      clear: performing ? routine.clear : { on: 1, show: 0, side: "R", drop: 0 },
      dark: performing ? routine.dark : { on: 1, show: done ? 1 : 0, side: "R", drop: now.drop },
    });
    snap = false;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
