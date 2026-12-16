/* Selected work: the section pins and vertical scrolling pans the cards sideways; dragging scrolls too.
   On small or short screens, and with reduced motion, it stays a native swipe strip. */

export function initRail(section) {
  const pin = section.querySelector(".rail-pin");
  const track = section.querySelector(".rail-track");
  const desktop = matchMedia("(min-width: 900px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)");
  let overflow = 0, raf = 0, visible = false, last = null;

  function measure() {
    const pinned = desktop.matches;
    section.classList.toggle("is-pinned", pinned);
    track.style.transform = "";
    section.style.height = "";
    last = null;
    if (!pinned) return;
    const style = getComputedStyle(pin);
    const room = pin.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    overflow = Math.max(0, track.scrollWidth - room);
    section.style.height = `${overflow + window.innerHeight}px`;
  }

  // runs only while the section is on screen
  function frame() {
    if (desktop.matches) {
      const top = section.getBoundingClientRect().top;
      if (top !== last) {
        last = top;
        const x = Math.min(Math.max(-top, 0), overflow);
        track.style.transform = `translate3d(${-x}px, 0, 0)`;
      }
    }
    raf = visible ? requestAnimationFrame(frame) : 0;
  }
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  }).observe(section);

  // sideways drag moves the page down or up by the same amount, so drag and scroll never disagree
  track.addEventListener("pointerdown", (e) => {
    if (!desktop.matches || e.button !== 0 || e.pointerType !== "mouse" || e.target.closest("a, button")) return;
    e.preventDefault();
    let from = e.clientX;
    track.setPointerCapture(e.pointerId);
    const move = (ev) => {
      window.scrollBy({ top: (from - ev.clientX) * 1.3, behavior: "instant" });
      from = ev.clientX;
    };
    const up = () => track.removeEventListener("pointermove", move);
    track.addEventListener("pointermove", move);
    track.addEventListener("lostpointercapture", up, { once: true });
  });

  // keyboard only: a focused card off to the side scrolls into view. A mouse press also focuses a button,
  // and moving the page at that moment would swallow the click.
  track.addEventListener("focusin", (e) => {
    if (!desktop.matches || !e.target.matches(":focus-visible")) return;
    const card = e.target.closest(".rail-card");
    const x = Math.min(card.offsetLeft - track.offsetLeft, overflow);
    window.scrollTo({ top: section.offsetTop + x, behavior: "instant" });
    pin.scrollLeft = 0;
    track.parentElement.scrollLeft = 0;
  });

  new ResizeObserver(measure).observe(track);
  window.addEventListener("resize", measure);
  desktop.addEventListener("change", measure);
  document.fonts.ready.then(measure);
}
