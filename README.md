# Cinematic Aviation Portfolio — Syed Qaim Raza

An immersive, film-directed WebGL portfolio built as an **ASP.NET Core 9 MVC**
solution with a modular **Three.js** engine. It ships two experiences:

- **Standard mode** (`/` → `index.html`) — fast, responsive, SEO-friendly.
- **Cinematic mode** (`/cinematic.html`) — an eight-scene directed sequence
  (sky flyby → radar detection → landing → hangar → pilot reveal → hero shot →
  portfolio orbit → free exploration), with a tactical HUD, layered audio, and
  interactive "dossier" panels revealing the portfolio content.

All portfolio content is loaded at runtime from a single source of truth,
`wwwroot/data/portfolio.json`. Rendering is 100% client-side, so the published
`wwwroot` is a fully static site.

---

## Run locally (ASP.NET Core 9)

Requires the .NET 9 SDK.

```bash
cd src/CinematicPortfolio.Web
dotnet run
```

Then open:
- Standard: `http://localhost:5080/`
- Cinematic: `http://localhost:5080/cinematic.html`
  (or click **▶ Cinematic Mode** on the standard page)

> The MVC host exists for routing conventions, error handling, and correct MIME
> types for `.glb` / `.hdr`. No portfolio content depends on server-side
> rendering — you can also just open `wwwroot/index.html` via any static server.

### Serve the static folder without .NET (optional)
```bash
cd src/CinematicPortfolio.Web/wwwroot
npx serve .        # or: python3 -m http.server 8080
```

---

## What to check in this build

1. **The film** (`/cinematic.html`, press ENGAGE, sound on), about 2 minutes:
   - the valley run, the birch-stand flyby, the touchdown;
   - the marshaller on the apron waving the jet into the hangar and crossing his wands as it stops;
   - the canopy opening, the walk with both pistols holstered on the thighs;
   - the cigar lit and stubbed out;
   - then free exploration.
2. **Exploration:** about 4 s after it starts, the pilot begins his idle gun show and repeats it every 6-12 s. Each time he does one or two of three tricks, chosen at random:
   - rack a round out and catch it in the second gun's open port;
   - toss one gun spinning, fire the other, catch it, snap-rack it and fire it;
   - a double spin with crossed arms.
3. **Around the base:**
   - ground crew in hi-vis vests at the jet and the shelters;
   - two guards on patrol;
   - a perimeter fence with razor wire, guard towers and the west gate (booth, barrier, warning sign).
4. **The trailer:** `exports/trailer-30s.mp4` (30 s, 1080p, beat-locked at 140 BPM).

**Smoothness.** If a scene seems to stall or jump, open `/cinematic.html?perf` and run `node tools/trailer/realtime.mjs`. It plays the film headless in real time and reports frame times per scene, every frame over 100 ms, and any shader compiled after loading.

The causes found and fixed so far:
- The cigar and lighter glow lights changed the scene's light count, which recompiled every shader.
- Hidden objects compiled on first sight.
- The radar canvas was re-uploaded every frame.

Long frames now slow the film briefly instead of skipping it.

**Rebuilding the trailer** (server running, from `tools/trailer`):

```bash
node capture.mjs --scenes 0,2,3,4,5,8
python beat.py --audio ../../src/CinematicPortfolio.Web/wwwroot/assets/audio
python assemble.py
```

- `edl.json` holds the cut list.
- Scene 8 is a capture-only shot: the bullet catch, with slow motion driven by `window.__film.speed`.

**Credits.** The pistol model is "Desert Eagle" by ELIZION (Sketchfab), licensed CC BY 4.0 and modified. The credit is shown on the page while exploring. The Poly Haven assets are CC0.

---

## Deploy to Vercel (static)

The site is fully static (everything under `src/CinematicPortfolio.Web/wwwroot`). `vercel.json` at the repo root
points Vercel there, with no install and no build step.

To deploy, import this repository in Vercel:
- **Framework Preset:** Other.
- **Root Directory:** the repo root. Leave it as is; `vercel.json` sets the output directory.
- **Build and install commands:** leave them empty.
- Click **Deploy**. `/` serves the standard portfolio and `/cinematic.html` serves the film.

If Vercel ignores `vercel.json`, set **Output Directory** to `src/CinematicPortfolio.Web/wwwroot` in the project settings.

Two things stay out of git: the trailer video (`exports/`, 75 MB) and the raw asset downloads (`tools/downloads/`).

---

## Deploy to Cloudflare Pages (static)

Because the app is fully static, **no build step is required**:

| Setting            | Value                                        |
|--------------------|----------------------------------------------|
| Build command      | *(leave empty)*                              |
| Build output dir   | `src/CinematicPortfolio.Web/wwwroot`         |

Caching + content-type rules are already provided in `wwwroot/_headers`.

> If you prefer a publish step: `dotnet publish -c Release` emits the site to
> `bin/Release/net9.0/publish/wwwroot`, which you can also point Pages at.

---

## Optional assets (works with none)

The film runs with **zero binary assets** — the aircraft, hangar, pilot, radar,
and all effects have high-quality procedural fallbacks in code. If you have the
original asset archive, drop the files into `wwwroot/assets/{models,hdri,audio}/`
using the exact names listed in **`wwwroot/assets/README.txt`**. Present assets
are auto-detected at load and upgrade the matching placeholder; missing ones are
silently skipped. Audio and motion begin only after the **ENGAGE** gesture
(browser autoplay policy).

---

## Project structure

```
CinematicPortfolio.sln
src/CinematicPortfolio.Web/
├─ Program.cs                 # static hosting + MIME for .glb/.hdr, MVC routes
├─ Controllers/HomeController.cs
├─ Views/Shared/{_Layout,Error}.cshtml
└─ wwwroot/
   ├─ index.html              # standard mode
   ├─ cinematic.html          # cinematic mode (import map + HUD overlay)
   ├─ _headers                # Cloudflare Pages caching/MIME
   ├─ data/portfolio.json     # single content source
   ├─ css/{base,standard,cinematic}.css
   ├─ lib/three, lib/gsap     # vendored, offline (no CDN at runtime)
   ├─ assets/fonts            # self-hosted Rajdhani + Share Tech Mono (OFL)
   ├─ assets/{models,hdri,audio}   # drop real assets here (optional)
   └─ js/
      ├─ core/     engine, camera rig, quality tiering, webgl probe
      ├─ assets/   manifest + loaders (GLTF/Draco/HDR) with fallbacks
      ├─ audio/    Web Audio master bus + layered ambience
      ├─ world/    sky, lighting, hangar, runway, jet, radar, pilot, props, particles
      ├─ director/ timeline (filmic cuts), 8 scenes, subtitles
      ├─ ui/       loader/ENGAGE gate, HUD, hotspots+dossier, controls
      ├─ main-standard.js
      └─ main-cinematic.js
```

## Tech
ASP.NET Core 9 MVC · Three.js (r0.185, vendored) · GSAP 3 · Web Audio API ·
vanilla ES modules · WebGL. Graceful degradation across quality tiers
(`js/core/quality.js`) and full `prefers-reduced-motion` support.

---

### Build-environment note
This project was authored and validated in an environment **without the .NET
SDK and without a browser/GPU**, so `dotnet build` and an in-browser render were
not executed here. To compensate, all client code was validated by (1) ES-module
**syntax checks** on every module and (2) a full **import-graph resolution** pass
across the app modules and the vendored Three.js addon dependency tree (0 broken
specifiers). The C#/MVC project is standard `Microsoft.NET.Sdk.Web` and builds
with the .NET 9 SDK via `dotnet run` / `dotnet publish`.
