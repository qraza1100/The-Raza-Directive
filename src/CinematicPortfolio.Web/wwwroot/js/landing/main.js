/* Landing page: fill the screens from data/portfolio.json, then wire up the stage and widgets. */
import { initStage } from "./stage.js";
import { initRail } from "./rail.js";
import { initSmoothScroll } from "./smooth.js";
import { initCoverflow, initTimeline, initTabs, initContact } from "./widgets.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const chips = (list) => `<ul class="chips">${list.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`;
const host = (url) => url.replace(/^https?:\/\/(www\.)?/, "");

function renderStrengths(box, list) {
  box.innerHTML =
    `<p class="cmd">What I can help with</p>` +
    list.map((s, i) => `<button type="button" aria-pressed="false"><b>${pad(i + 1)}</b>${esc(s.title)}</button>`).join("") +
    `<div class="detail" aria-live="polite"></div>`;
  const buttons = [...box.querySelectorAll("button")];
  const detail = box.querySelector(".detail");
  const show = (i) => {
    buttons.forEach((b, k) => b.setAttribute("aria-pressed", k === i));
    detail.innerHTML = `<p>${esc(list[i].text)}</p>${chips(list[i].stack)}`;
  };
  buttons.forEach((b, i) => b.addEventListener("click", () => show(i)));
  show(0);
}

function initWork(data) {
  const track = $("#work-track");
  const section = $("#work");
  const dialog = $("#project-detail");
  const tabs = [...section.querySelectorAll(".rail-tabs button")];
  let list = "projects";

  function show(name) {
    list = name;
    renderCards(track, data[name]);
    tabs.forEach((t) => t.setAttribute("aria-pressed", t.dataset.list === name));
    track.scrollLeft = 0;
    if (section.classList.contains("is-pinned") && section.getBoundingClientRect().top < 0) {
      window.scrollTo({ top: section.offsetTop, behavior: "instant" });
    }
  }
  tabs.forEach((t) => t.addEventListener("click", () => show(t.dataset.list)));

  track.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-i]");
    if (!button) return;
    const p = data[list][+button.dataset.i];
    dialog.querySelector(".detail-kind").textContent = `${p.kind} / ${p.tag}`;
    dialog.querySelector("h3").textContent = p.name;
    dialog.querySelector(".detail-body").innerHTML =
      (p.trailer ? `<video controls playsinline preload="none" poster="${esc(p.trailer.poster)}" src="${esc(p.trailer.video)}"></video>` : "") +
      p.points.map((x) => `<p>${esc(x)}</p>`).join("") + chips(p.stack) +
      (p.docs ? `<ul class="docs">${p.docs.map((x) => `<li><a href="${esc(x.href)}" target="_blank" rel="noopener">${esc(x.label)} <span>PDF ↗</span></a></li>`).join("")}</ul>` : "") +
      (p.link ? `<p><a href="${esc(p.link)}" target="_blank" rel="noopener">Open it ↗</a></p>` : "");
    dialog.showModal();
  });
  dialog.querySelector(".detail-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => dialog.querySelector("video")?.pause());
  show(list);
}

function renderCards(track, projects) {
  track.innerHTML = projects.map((p, i) =>
    `<article class="rail-card glass">
      <p class="top"><span>${pad(i + 1)}</span><span>${esc(p.tag)}</span></p>
      <p class="metric">${esc(p.highlight.value)}</p>
      <p class="metric-note">${esc(p.highlight.label)}</p>
      <p class="kind">${esc(p.kind)}</p>
      <h3>${esc(p.name)}</h3>
      <p class="desc">${esc(p.points[0])}</p>
      ${chips(p.stack)}
      <p class="foot"><button type="button" data-i="${i}">${p.trailer ? "▶ Trailer and details" : p.docs ? "Details and documents" : "Full details"}</button>${p.link
        ? `<a href="${esc(p.link)}" target="_blank" rel="noopener">Open ↗</a>`
        : ""}</p>
    </article>`).join("");
}

function renderTimeline(list, data) {
  const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  const when = (s) => {
    const [a, b] = s.split(" ");
    return b ? +b * 12 + months.indexOf(a) : +a * 12;
  };
  const entries = [
    ...data.experience.map((j) => ({
      type: "work", start: j.start, end: j.end, title: j.role, org: j.company, where: j.location,
      body: `<p class="desc">${esc(j.points[0])}</p>` + (j.points.length > 1
        ? `<details><summary>${j.points.length - 1} more points</summary><ul>${j.points.slice(1).map((p) => `<li>${esc(p)}</li>`).join("")}</ul></details>`
        : ""),
    })),
    ...data.education.map((e) => ({
      type: "education", start: e.start, end: e.end, title: e.degree, org: e.school, where: e.location,
      body: `<p class="desc">${esc(e.status)}</p>`,
    })),
  ].sort((a, b) => when(b.start) - when(a.start));

  list.innerHTML = entries.map((e) =>
    `<li class="tl-item" data-type="${e.type}">
      <div class="tl-card glass">
        <p class="when"><span>${esc(e.start)} - ${esc(e.end)}</span><b>${e.end === "Present" ? "Now" : e.type === "work" ? "Experience" : "Education"}</b></p>
        <h3>${esc(e.title)}</h3>
        <p class="org">${esc(e.org)}</p>
        <p class="where">${esc(e.where)}</p>
        ${e.body}
      </div>
    </li>`).join("");
}

function renderToolkit(kit, groups) {
  kit.querySelector(".kit-tabs").innerHTML = groups.map((g, i) =>
    `<button type="button" role="tab" id="tab-${i}" aria-controls="panel-${i}"><b>${pad(i + 1)}</b>${esc(g.group)}<small>${pad(g.items.length)}</small></button>`).join("");
  kit.querySelector(".kit-panels").innerHTML = groups.map((g, i) =>
    `<div role="tabpanel" id="panel-${i}" aria-labelledby="tab-${i}" tabindex="0"><h3>${esc(g.group)}</h3><ul>${g.items.map((s, k) => `<li style="--i:${k}">${esc(s)}</li>`).join("")}</ul></div>`).join("");
}

function renderCredentials(track, data) {
  const records = [
    ...data.certifications.map((c) => ({ type: "Certificate", issuer: c.issuer, title: c.name })),
    ...data.education.map((e) => ({ type: "Education", issuer: e.school, title: e.degree })),
  ];
  track.innerHTML = records.map((r, i) =>
    `<li class="cf-card glass" data-title="${esc(r.title)}">
      <p class="rec">${r.type} / ${pad(i + 1)}</p>
      <p class="mono" aria-hidden="true">${esc(r.issuer[0])}</p>
      <p class="issuer">${esc(r.issuer)}</p>
      <h3>${esc(r.title)}</h3>
    </li>`).join("");
}

function renderContact(id) {
  const mail = $("#mail-link");
  mail.href = `mailto:${id.email}`;
  mail.textContent = id.email;
  $("#contact-links").innerHTML =
    `<li><a href="${esc(id.links.linkedin)}" target="_blank" rel="noopener" title="${esc(host(id.links.linkedin))}">LinkedIn ↗</a></li>` +
    `<li><a href="${esc(id.links.github)}" target="_blank" rel="noopener" title="${esc(host(id.links.github))}">GitHub ↗</a></li>` +
    `<li><a href="tel:${id.phone.replace(/[^+\d]/g, "")}">${esc(id.phone)}</a></li>` +
    `<li>${esc(id.location)}</li>`;
}

/* Menu and in-page links fade across to the section instead of scrolling past everything in between. */
function initJumps() {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let busy = 0;
  document.addEventListener("click", (e) => {
    const link = e.target.closest('a[href^="#"]');
    const target = link && link.hash && document.getElementById(link.hash.slice(1));
    if (!target || link.classList.contains("skip-link") || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    document.body.classList.add("jumping");
    clearTimeout(busy);
    busy = setTimeout(() => {
      window.scrollTo({ top: target.offsetTop, behavior: "instant" });
      history.pushState(null, "", link.hash);
      window.dispatchEvent(new Event("page-jump"));
      requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove("jumping")));
    }, calm.matches ? 0 : 220);
  });
}

function initNav() {
  const nav = $("#nav-links");
  const button = $(".menu-btn");
  const set = (open) => { nav.classList.toggle("open", open); button.setAttribute("aria-expanded", open); };
  button.addEventListener("click", () => set(!nav.classList.contains("open")));
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
  const links = [...nav.querySelectorAll('a[href^="#"]')];
  return (id) => links.forEach((a) => a.setAttribute("aria-current", a.hash === `#${id}`));
}

async function boot() {
  document.documentElement.classList.add("js");
  $("#yr").textContent = new Date().getFullYear();
  initStage($(".stage"), initNav());
  initSmoothScroll();
  initJumps();

  let data;
  try {
    data = await (await fetch("data/portfolio.json", { cache: "no-cache" })).json();
  } catch (e) {
    console.error("Failed to load portfolio data", e);
    return;
  }
  renderStrengths($("[data-strengths]"), data.strengths);
  initWork(data);
  renderTimeline($("#tl-list"), data);
  renderToolkit($(".kit"), data.skills);
  renderCredentials($("#cf-track"), data);
  renderContact(data.identity);

  initRail($("#work"));
  initTimeline($(".timeline"));
  initTabs($(".kit"));
  initCoverflow($(".coverflow"));
  initContact($("#contact"), data.identity.email);

  // the sections grew after loading: honour a deep link such as /#contact
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView({ behavior: "instant" });
}

boot();
