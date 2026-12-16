/* Carousel, timeline filter, skill tabs and the contact form. */

export function initCoverflow(root) {
  const track = root.querySelector(".cf-track");
  const cards = [...track.children];
  const dots = root.querySelector(".cf-dots");
  const status = root.querySelector(".cf-status");
  const total = cards.length;
  const pad = (n) => String(n).padStart(2, "0");
  let active = 0;

  function show(i) {
    active = (i + total) % total;
    cards.forEach((card, k) => {
      // signed distance from the front card, taking the short way round
      let offset = k - active;
      if (offset > total / 2) offset -= total;
      if (offset < -total / 2) offset += total;
      card.style.setProperty("--offset", offset);
      card.style.setProperty("--abs", Math.abs(offset));
      card.classList.toggle("is-active", offset === 0);
      card.setAttribute("aria-hidden", offset !== 0);
      dots.children[k].setAttribute("aria-current", offset === 0);
    });
    status.textContent = `${pad(active + 1)} / ${pad(total)}  ${cards[active].dataset.title}`;
  }

  cards.forEach((card, k) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.setAttribute("aria-label", `Show record ${k + 1}`);
    dot.addEventListener("click", () => show(k));
    dots.append(dot);
  });
  root.querySelector(".cf-prev").addEventListener("click", () => show(active - 1));
  root.querySelector(".cf-next").addEventListener("click", () => show(active + 1));
  root.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") show(active - 1);
    else if (e.key === "ArrowRight") show(active + 1);
  });

  // a swipe of 40px turns one card; anything shorter counts as a click on the card under the pointer
  let from = null;
  track.addEventListener("pointerdown", (e) => { from = e.clientX; });
  window.addEventListener("pointerup", (e) => {
    if (from === null) return;
    const dx = e.clientX - from;
    from = null;
    if (Math.abs(dx) > 40) return show(active - Math.sign(dx));
    const card = e.target.closest?.(".cf-card");
    if (card) show(cards.indexOf(card));
  });
  show(0);
}

export function initTimeline(root) {
  const buttons = [...root.querySelectorAll(".tl-filters button")];
  const items = [...root.querySelectorAll(".tl-item")];

  function filter(type) {
    let n = 0;
    for (const item of items) {
      item.hidden = type !== "all" && item.dataset.type !== type;
      if (item.hidden) continue;
      item.classList.toggle("side-left", n % 2 === 0);
      item.classList.toggle("side-right", n % 2 === 1);
      n++;
    }
    buttons.forEach((b) => b.setAttribute("aria-pressed", b.dataset.filter === type));
  }
  buttons.forEach((b) => b.addEventListener("click", () => filter(b.dataset.filter)));
  filter("all");

  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("is-in");
    io.unobserve(e.target);
  }), { rootMargin: "0px 0px -8% 0px" });
  items.forEach((i) => io.observe(i));
}

export function initTabs(root) {
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  function select(tab, focus) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", on);
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) tab.focus();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (e) => {
      const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
      const to = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : step ? (i + step + tabs.length) % tabs.length : null;
      if (to === null) return;
      e.preventDefault();
      select(tabs[to], true);
    });
  });
  select(tabs[0]);
}

export function initContact(section, email) {
  const form = section.querySelector(".ct-form");
  const note = form.querySelector(".ct-note");
  const copy = section.querySelector(".ct-copy");
  const fields = {
    name: "Please enter your name.",
    email: "Please enter a valid email address.",
    message: "Please write a short message.",
  };

  function check(name) {
    const input = form.elements[name];
    const ok = input.value.trim() !== "" && (name !== "email" || input.validity.valid);
    let err = input.parentElement.querySelector(".ct-err");
    if (ok) {
      err?.remove();
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    } else {
      if (!err) {
        err = document.createElement("span");
        err.className = "ct-err";
        err.id = `err-${name}`;
        input.parentElement.append(err);
      }
      err.textContent = fields[name];
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", err.id);
    }
    return ok;
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const bad = Object.keys(fields).filter((n) => !check(n));
    if (bad.length) return form.elements[bad[0]].focus();
    const value = (n) => form.elements[n].value.trim();
    const subject = `Portfolio enquiry from ${value("name")}`;
    const body = `${value("message")}\n\n${value("name")}\n${value("email")}`;
    location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    note.textContent = "Your email app should open with the draft. Nothing is sent from this page.";
  });

  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(email);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Select and copy";
    }
    setTimeout(() => { copy.textContent = "Copy"; }, 1600);
  });
}
