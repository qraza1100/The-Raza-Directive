/* Standard mode — hydrate the static portfolio from a single JSON source. */

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function boot() {
  $("#yr").textContent = new Date().getFullYear();
  let data;
  try {
    const res = await fetch("data/portfolio.json", { cache: "no-cache" });
    data = await res.json();
  } catch (e) {
    console.error("Failed to load portfolio data", e);
    return;
  }

  // Stats
  const stats = $("#stats");
  data.stats.forEach((s) => {
    const c = el("div", "cell");
    c.append(el("div", "v", esc(s.value)), el("div", "l", esc(s.label)));
    stats.append(c);
  });

  // Skills
  const sg = $("#skill-grid");
  data.skills.forEach((grp) => {
    const card = el("div", "skill-card panel bracket");
    card.append(el("h3", null, esc(grp.group)));
    const chips = el("div", "chips");
    grp.items.forEach((i) => chips.append(el("span", "chip", esc(i))));
    card.append(chips);
    sg.append(card);
  });

  // Experience
  const xp = $("#xp");
  data.experience.forEach((j) => {
    const item = el("div", "xp-item panel bracket");
    const top = el("div", "xp-top");
    top.innerHTML =
      `<div><span class="xp-role">${esc(j.role)}</span> &nbsp; <span class="xp-co">${esc(j.company)}</span></div>` +
      `<span class="xp-when ${j.current ? "live" : ""}">${esc(j.start)} — ${esc(j.end)}</span>`;
    item.append(top);
    const ul = el("ul");
    j.points.forEach((p) => ul.append(el("li", null, esc(p))));
    item.append(ul);
    xp.append(item);
  });

  // Projects
  const pg = $("#proj-grid");
  data.projects.forEach((p) => {
    const card = el("div", "proj panel bracket");
    card.innerHTML =
      `<div class="p-top"><span class="p-name">${esc(p.name)}</span><span class="p-tag">${esc(p.tag)}</span></div>` +
      `<div class="p-kind">${esc(p.kind)}</div>` +
      p.points.map((x) => `<p>${esc(x)}</p>`).join("") +
      `<div class="p-stack">${p.stack.map((s) => `<span>${esc(s)}</span>`).join("")}</div>` +
      (p.link ? `<a class="p-link" href="${esc(p.link)}" target="_blank" rel="noopener">▸ ${esc(p.link.replace(/^https?:\/\//, ""))}</a>` : "");
    pg.append(card);
  });

  // Education
  const edu = $("#edu");
  data.education.forEach((e) => {
    const item = el("div", "edu-item panel bracket");
    item.innerHTML =
      `<h3>${esc(e.degree)}<span class="badge">${esc(e.status)}</span></h3>` +
      `<div class="sub">${esc(e.school)}</div>` +
      `<div class="meta">${esc(e.location)} · ${esc(e.start)}–${esc(e.end)}</div>`;
    edu.append(item);
  });

  // Certs
  const certs = $("#certs");
  data.certifications.forEach((c) => {
    const item = el("div", "cert-item panel bracket");
    item.innerHTML = `<span class="c-name">${esc(c.name)}</span><span class="c-iss">${esc(c.issuer)}</span>`;
    certs.append(item);
  });

  // Timeline
  const tl = $("#timeline");
  data.timeline.forEach((t) => {
    const item = el("div", "tl-item");
    item.innerHTML = `<div class="tl-year">${esc(t.year)}</div><div class="tl-ev">${esc(t.event)}</div>`;
    tl.append(item);
  });

  // Contact
  const cg = $("#contact-grid");
  const id = data.identity;
  const rows = [
    ["Email", id.email, `mailto:${id.email}`],
    ["Phone", id.phone, `tel:${id.phone.replace(/[^+\d]/g, "")}`],
    ["GitHub", id.links.github.replace(/^https?:\/\//, ""), id.links.github],
    ["LinkedIn", id.links.linkedin.replace(/^https?:\/\//, ""), id.links.linkedin],
    ["Location", id.location, null],
  ];
  rows.forEach(([k, v, href]) => {
    const node = href ? el("a", null) : el("div", null);
    if (href) { node.href = href; if (href.startsWith("http")) { node.target = "_blank"; node.rel = "noopener"; } }
    node.innerHTML = `<div class="k">${esc(k)}</div><div class="val">${esc(v)}</div>`;
    cg.append(node);
  });

  // Reveal-on-scroll
  const io = new IntersectionObserver(
    (entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }),
    { threshold: 0.08 }
  );
  document.querySelectorAll(".section, .hero .stats").forEach((n) => { n.classList.add("reveal"); io.observe(n); });
}

boot();
