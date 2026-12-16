/* Eases mouse-wheel scrolling on desktop, so the pinned rail and the filmed figure move without steps.
   Touch, keyboard, the scrollbar and links keep the browser's own behaviour; reduced motion turns it off. */

export function initSmoothScroll() {
  // screens per second: gentle through the first two screens so the filmed take keeps its own pace
  const slowUntil = () => document.getElementById("work")?.offsetTop ?? 0;
  const limit = () => window.innerHeight * (window.scrollY < slowUntil() ? 0.65 : 1.9);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const fine = matchMedia("(pointer: fine)");
  let target = 0, current = 0, raf = 0, last = 0;

  const max = () => document.documentElement.scrollHeight - window.innerHeight;

  // something under the pointer that scrolls by itself (a dialog, a long textarea) keeps the wheel
  function scrollsInside(node, dy) {
    for (let el = node; el && el !== document.body; el = el.parentElement) {
      if (el.tagName === "DIALOG") return true;
      if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) {
        if (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
      }
    }
    return false;
  }

  function step(time) {
    const dt = Math.min((time - last) / 1000, 0.05);
    last = time;
    // someone else moved the page (a link, the scrollbar, a drag): give up and follow them
    if (Math.abs(window.scrollY - current) > 3) { raf = 0; return; }
    const top = limit() * dt;
    current += Math.min(Math.max((target - current) * (1 - Math.exp(-dt * 9)), -top), top);
    const done = Math.abs(target - current) < 0.5;
    window.scrollTo({ top: done ? target : current, behavior: "instant" });
    current = done ? target : window.scrollY;
    raf = done ? 0 : requestAnimationFrame(step);
  }

  window.addEventListener("wheel", (e) => {
    if (calm.matches || !fine.matches || e.ctrlKey || e.defaultPrevented) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || scrollsInside(e.target, e.deltaY)) return;
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    if (!raf) { target = current = window.scrollY; }
    // a hard flick can't run more than most of a screen ahead of where the page is
    const lead = window.innerHeight * 0.7;
    target = Math.min(Math.max(target + delta, current - lead, 0), current + lead, max());
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
  }, { passive: false });
}
