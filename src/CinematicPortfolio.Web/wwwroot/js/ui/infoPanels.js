import * as THREE from "three";

/* Floats interactive hotspots over the in-world holographic panels by projecting
   their 3D anchors to screen space each frame; clicking opens a dossier assembled
   from portfolio.json. This is how portfolio content is "revealed" by the world. */
export class InfoPanels {
  constructor(engine, world, data) {
    this.engine = engine;
    this.camera = engine.camera;
    this.renderer = engine.renderer;
    this.data = data;
    this.anchors = world.props.holoAnchors;
    this.container = document.getElementById("panels");
    this.visible = false;
    this._v = new THREE.Vector3();

    this.dossier = document.getElementById("dossier");
    this.dBody = document.getElementById("dossier-body");
    this.dTitle = document.getElementById("dossier-title");
    this.dEyebrow = document.getElementById("dossier-eyebrow");
    document.getElementById("dossier-close").addEventListener("click", () => this.closeDossier());
    window.addEventListener("keydown", (e) => { if (e.key === "Escape") this.closeDossier(); });

    // Build hotspot DOM
    this.hotspots = this.anchors.map((a) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "hotspot hidden";
      el.innerHTML = `<span class="ring"></span><span class="tag">${a.label}</span>`;
      el.addEventListener("click", () => this.openDossier(a.key));
      this.container.appendChild(el);
      return { el, anchor: a };
    });

    engine.onUpdate(() => this._project());
  }

  show() { this.visible = true; }
  hide() { this.visible = false; this.hotspots.forEach((h) => h.el.classList.add("hidden")); }

  _project() {
    if (!this.visible) return;
    const w = this.renderer.domElement.clientWidth;
    const h = this.renderer.domElement.clientHeight;
    for (const hs of this.hotspots) {
      this._v.copy(hs.anchor.pos).project(this.camera);
      const behind = this._v.z > 1;
      const x = (this._v.x * 0.5 + 0.5) * w;
      const y = (-this._v.y * 0.5 + 0.5) * h;
      if (behind || this._v.x < -1.1 || this._v.x > 1.1 || this._v.y < -1.1 || this._v.y > 1.1) {
        hs.el.classList.add("hidden");
      } else {
        hs.el.classList.remove("hidden");
        hs.el.style.left = x + "px";
        hs.el.style.top = y + "px";
      }
    }
  }

  // ---- Dossier content ----------------------------------------------------
  openDossier(key) {
    const html = this._content(key);
    this.dTitle.textContent = html.title;
    this.dEyebrow.textContent = html.eyebrow;
    this.dBody.innerHTML = html.body;
    this.dBody.scrollTop = 0;
    this.dossier.classList.add("open");
    this.dossier.inert = false;
    this._opener = document.activeElement;
    document.getElementById("dossier-close").focus({ preventScroll: true });
  }
  closeDossier() {
    if (!this.dossier.classList.contains("open")) return;
    this.dossier.classList.remove("open");
    this.dossier.inert = true;
    this._opener?.focus?.({ preventScroll: true });
  }

  _esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  _content(key) {
    const d = this.data, esc = (s) => this._esc(s);
    switch (key) {
      case "intro": {
        const id = d.identity;
        return {
          eyebrow: "PROFILE", title: id.name,
          body:
            `<p class="d-lede">${esc(d.summary)}</p>` +
            `<div class="d-stats">${d.stats.map((s) => `<div class="c"><div class="v">${esc(s.value)}</div><div class="l">${esc(s.label)}</div></div>`).join("")}</div>` +
            `<div class="d-group"><h4>At a glance</h4><div class="d-row"><span class="k">Role</span><span class="v">${esc(id.title)}</span></div>` +
            `<div class="d-row"><span class="k">Based in</span><span class="v">${esc(id.location)}</span></div></div>`,
        };
      }
      case "skills":
        return {
          eyebrow: "SKILLS", title: "Tools I use",
          body: d.skills.map((g) =>
            `<div class="d-group"><h4>${esc(g.group)}</h4><div class="d-chips">${g.items.map((i) => `<span>${esc(i)}</span>`).join("")}</div></div>`
          ).join(""),
        };
      case "experience":
        return {
          eyebrow: "EXPERIENCE", title: "Where I have worked",
          body: d.experience.map((j) =>
            `<div class="d-xp"><div class="r"><span class="role">${esc(j.role)}</span><span class="when ${j.current ? "live" : ""}">${esc(j.start)}–${esc(j.end)}</span></div>` +
            `<div class="co">${esc(j.company)} · ${esc(j.location)}</div>` +
            `<ul>${j.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul></div>`
          ).join(""),
        };
      case "projects": {
        const card = (p) =>
          `<div class="d-proj"><div class="pn">${esc(p.name)}</div><div class="pk">${esc(p.kind)} · ${esc(p.tag)}</div>` +
          p.points.map((x) => `<p>${esc(x)}</p>`).join("") +
          `<div class="ps">${p.stack.map((s) => `<span>${esc(s)}</span>`).join("")}</div>` +
          [...(p.trailer ? [{ href: p.trailer.video, label: "Watch the trailer" }] : []), ...(p.docs || [])]
            .map((x) => `<p style="margin-top:.4rem"><a href="${esc(x.href)}" target="_blank" rel="noopener">▸ ${esc(x.label)}</a></p>`).join("") +
          (p.link && /^https?:/.test(p.link) ? `<p style="margin-top:.5rem"><a href="${esc(p.link)}" target="_blank" rel="noopener">▸ ${esc(p.link.replace(/^https?:\/\//, ""))}</a></p>` : "") +
          `</div>`;
        const group = (title, list) => `<div class="d-group"><h4>${title}</h4>${list.map(card).join("")}</div>`;
        return {
          eyebrow: "PROJECTS", title: "What I have built",
          body: group("Work", d.projects) + group("Games", d.games) + group("Research", d.research) + group("More", d.more),
        };
      }
      case "education":
        return {
          eyebrow: "EDUCATION", title: "Where I studied",
          body: d.education.map((e) =>
            `<div class="d-xp"><div class="r"><span class="role">${esc(e.degree)}</span><span class="when">${esc(e.start)}–${esc(e.end)}</span></div>` +
            `<div class="co">${esc(e.school)} · ${esc(e.location)}</div><ul><li>Status: ${esc(e.status)}</li></ul></div>`
          ).join("") +
          `<div class="d-group"><h4>Languages</h4>${d.languages.map((l) => `<div class="d-row"><span class="k">${esc(l.name)}</span><span class="v">${esc(l.level)}</span></div>`).join("")}</div>`,
        };
      case "certs":
        return {
          eyebrow: "CERTIFICATIONS", title: "Courses",
          body: d.certifications.map((c) =>
            `<div class="d-row"><span class="k" style="text-transform:none;letter-spacing:0">${esc(c.name)}</span><span class="v">${esc(c.issuer)}</span></div>`
          ).join("") +
          `<div class="d-group" style="margin-top:1.2rem"><h4>Timeline</h4>${d.timeline.map((t) => `<div class="d-row"><span class="k">${esc(t.year)}</span><span class="v" style="text-align:left">${esc(t.event)}</span></div>`).join("")}</div>`,
        };
      case "contact":
      default: {
        const id = d.identity;
        const rows = [
          ["Email", id.email, `mailto:${id.email}`],
          ["Phone", id.phone, `tel:${id.phone.replace(/[^+\d]/g, "")}`],
          ["GitHub", id.links.github.replace(/^https?:\/\//, ""), id.links.github],
          ["LinkedIn", id.links.linkedin.replace(/^https?:\/\//, ""), id.links.linkedin],
          ["Location", id.location, null],
        ];
        return {
          eyebrow: "CONTACT", title: "Contact me",
          body: rows.map(([k, v, href]) =>
            href ? `<div class="d-row"><span class="k">${esc(k)}</span><a class="v" href="${esc(href)}" ${href.startsWith("http") ? 'target="_blank" rel="noopener"' : ""}>${esc(v)}</a></div>`
                 : `<div class="d-row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`
          ).join(""),
        };
      }
    }
  }
}
