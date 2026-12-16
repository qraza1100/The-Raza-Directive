/* The poster character: a rigged vector figure. Every part is its own shape, so the arms, hands, head,
   face and both pairs of glasses move independently. createCharacter(host) returns pose(state).
   viewBox is 600 x 1000; "R" is the arm on the viewer's right. */

const NS = "http://www.w3.org/2000/svg";
const SKIN = "#bd8463", SKIN_D = "#97654b", SKIN_L = "#d29b78", LINE = "#2a1512";
const SUIT = "#1b181f", SUIT_D = "#100e13", SUIT_L = "#2c2833", HAIR = "#15101a", RIM = "#ff3a28";

/* arm poses for the right arm: elbow, wrist, hand shape, hand angle. The left arm mirrors them. */
export const ARMS = {
  pocket: { e: [486, 590], w: [424, 748], hand: "pinch", a: -150 },
  temple: { e: [520, 505], w: [412, 306], hand: "pinch", a: -34 },
  chest:  { e: [512, 565], w: [404, 500], hand: "pinch", a: -68 },
  chin:   { e: [462, 575], w: [352, 420], hand: "fist",  a: -38 },
  tie:    { e: [490, 545], w: [362, 456], hand: "pinch", a: -76 },
  wave:   { e: [545, 505], w: [522, 322], hand: "open",  a: 8 },
};
const SHOULDER = [420, 420];
const GRIP = [-24, -62];          // where thumb and finger meet, in the hand's own coordinates

const capsule = (x1, y1, x2, y2, w) =>
  `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${LINE}" stroke-width="${w + 4}" stroke-linecap="round" fill="none"/>` +
  `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${SKIN}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;
const palm = `<path d="M-19 6 C-28 -14 -24 -36 -8 -42 C10 -48 24 -34 24 -14 C24 0 18 8 12 10 Z" fill="${SKIN}" stroke="${LINE}" stroke-width="2.5"/>`;

const HANDS = {
  pinch: capsule(10, -26, 8, -52, 12) + capsule(17, -18, 20, -42, 11) + palm + capsule(-2, -34, -20, -62, 13) +
         capsule(-18, -10, -30, -34, 13) + capsule(-30, -34, -27, -57, 11),
  open:  capsule(-14, -34, -22, -78, 12) + capsule(-2, -40, -3, -90, 13) + capsule(10, -38, 16, -84, 12) +
         capsule(19, -28, 31, -66, 11) + capsule(-16, -10, -40, -36, 13) + palm,
  fist:  palm + capsule(-6, -36, -22, -58, 13) + capsule(4, -38, 6, -44, 14) + capsule(15, -32, 18, -36, 13) +
         capsule(21, -20, 24, -23, 12) + capsule(-18, -10, -24, -30, 14),
};

function glasses(dark) {
  const lens = dark
    ? `fill="url(#shade)" stroke="#08060a" stroke-width="7"`
    : `fill="rgba(220,235,255,0.10)" stroke="#17121a" stroke-width="4"`;
  return `
    <path d="M-66 -13 L-84 -9" stroke="#0d0a10" stroke-width="${dark ? 7 : 4}" stroke-linecap="round"/>
    <path d="M66 -13 L84 -9" stroke="#0d0a10" stroke-width="${dark ? 7 : 4}" stroke-linecap="round"/>
    <path d="M-66 -17 Q-37 -24 -9 -16 Q-6 14 -31 19 Q-58 22 -64 6 Z" ${lens}/>
    <path d="M66 -17 Q37 -24 9 -16 Q6 14 31 19 Q58 22 64 6 Z" ${lens}/>
    <path d="M-9 -12 Q0 -18 9 -12" stroke="#0d0a10" stroke-width="${dark ? 6 : 4}" fill="none"/>
    ${dark
      ? `<path d="M-64 -18 Q-37 -26 -9 -17 M9 -17 Q37 -26 64 -18" stroke="#08060a" stroke-width="10" fill="none" stroke-linecap="round"/>
         <path d="M-52 8 L-36 -13 M-42 10 L-32 -3 M24 8 L40 -13" stroke="#fff" stroke-opacity="0.3" stroke-width="4" stroke-linecap="round"/>`
      : `<path d="M-52 -6 L-40 -13 M22 -6 L34 -13" stroke="#fff" stroke-opacity="0.55" stroke-width="2.5" stroke-linecap="round"/>`}`;
}

const eye = (x) => `
  <g class="eye">
    <path d="M${x - 21} 232 Q${x} 218 ${x + 21} 232 Q${x} 242 ${x - 21} 232 Z" fill="#f3e9e6"/>
    <circle cx="${x}" cy="231" r="7.5" fill="#2b150d"/><circle cx="${x + 2.5}" cy="228.5" r="2.2" fill="#fff"/>
    <path d="M${x - 23} 232 Q${x} 215 ${x + 23} 232" stroke="${LINE}" stroke-width="4" fill="none" stroke-linecap="round"/>
  </g>`;

const SVG = `
<defs>
  <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0b070d"/><stop offset="0.6" stop-color="#1a0c12"/><stop offset="1" stop-color="#5a1316"/>
  </linearGradient>
  <linearGradient id="jacket" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${SUIT_D}"/><stop offset="0.55" stop-color="${SUIT}"/><stop offset="1" stop-color="#2b161d"/>
  </linearGradient>
  <linearGradient id="skin" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${SKIN_D}"/><stop offset="0.45" stop-color="${SKIN}"/><stop offset="0.9" stop-color="${SKIN_L}"/><stop offset="1" stop-color="#e2664a"/>
  </linearGradient>
  <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0.86" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
  <mask id="foot" maskUnits="userSpaceOnUse" x="-100" y="-50" width="800" height="1050"><rect x="-100" y="-50" width="800" height="1050" fill="url(#fade)"/></mask>
</defs>
<g mask="url(#foot)">
  <g class="legs">
    <path d="M196 700 L404 700 L420 1000 L322 1000 L302 802 L282 1000 L180 1000 Z" fill="${SUIT_D}"/>
    <path d="M300 760 L302 802 M230 800 L216 1000 M372 800 L386 1000" stroke="${SUIT_L}" stroke-width="3" fill="none"/>
    <path d="M404 710 L420 1000" stroke="${RIM}" stroke-width="3" opacity="0.6"/>
  </g>
  <g class="torso">
    <path class="neck" d="M262 280 L338 280 L342 372 Q300 402 258 372 Z" fill="${SKIN_D}"/>
    <path d="M262 342 C232 362 176 372 152 402 C138 430 152 520 176 600 C188 660 184 720 180 770 Q240 792 300 780 Q360 792 420 770 C416 720 412 660 424 600 C448 520 462 430 448 402 C424 372 368 362 338 342 L300 470 Z" fill="url(#jacket)" stroke="${SUIT_D}" stroke-width="3"/>
    <path d="M264 340 L300 366 L336 340 L322 448 L300 500 L278 448 Z" fill="#efe9ea"/>
    <path d="M264 340 L298 362 L272 388 L250 356 Z M336 340 L302 362 L328 388 L350 356 Z" fill="#fff" stroke="#c9bfc2" stroke-width="2"/>
    <path d="M288 366 L312 366 L306 386 L316 500 L300 528 L284 500 L294 386 Z" fill="#0b0a0e" stroke="#2a2630" stroke-width="2"/>
    <path d="M250 352 L216 404 L246 416 L224 436 L300 590 L280 452 Z" fill="${SUIT_L}" stroke="${SUIT_D}" stroke-width="3"/>
    <path d="M350 352 L384 404 L354 416 L376 436 L300 590 L320 452 Z" fill="${SUIT_L}" stroke="${SUIT_D}" stroke-width="3"/>
    <path d="M300 590 L304 778" stroke="${SUIT_D}" stroke-width="4" fill="none"/>
    <circle cx="300" cy="612" r="8" fill="#0b0a0e" stroke="#3b3542" stroke-width="2"/>
    <path d="M356 488 L398 480 L396 492 L358 500 Z" fill="#efe9ea" opacity="0.85"/>
    <path d="M338 344 C368 362 424 372 448 402 C462 430 448 520 424 600 C412 660 416 720 420 770" stroke="${RIM}" stroke-width="4" fill="none" opacity="0.75"/>

    <g class="head">
      <g class="ears">
        <path d="M222 224 C200 214 198 262 228 272 Z" fill="${SKIN_D}" stroke="${LINE}" stroke-width="2"/>
        <path d="M378 224 C400 214 402 262 372 272 Z" fill="${SKIN_L}" stroke="${LINE}" stroke-width="2"/>
      </g>
      <path d="M224 196 C222 140 260 118 302 118 C346 118 380 142 377 198 C378 250 368 290 344 312 C326 330 312 336 300 336 C288 336 274 330 256 312 C232 290 223 248 224 196 Z" fill="url(#skin)" stroke="${LINE}" stroke-width="2.5"/>
      <g class="beard">
        <path d="M226 236 C232 268 242 270 252 268 C266 262 282 258 300 262 C318 258 334 262 348 268 C358 270 368 268 375 236 C380 290 356 318 338 330 C326 340 312 344 300 344 C288 344 274 340 262 330 C244 318 220 290 226 236 Z" fill="${HAIR}" opacity="0.96"/>
        <path d="M268 280 Q284 268 300 276 Q316 268 332 280 Q316 284 300 283 Q284 284 268 280 Z" fill="#0b070e"/>
      </g>
      <g class="face">
        <path class="mouth" fill="none" stroke="#7d3b37" stroke-width="7" stroke-linecap="round"/>
        <path d="M300 232 C298 248 290 258 288 264 Q300 273 314 263" fill="none" stroke="${SKIN_D}" stroke-width="4" stroke-linecap="round"/>
        ${eye(262)}${eye(338)}
        <g class="brows" fill="${HAIR}">
          <path d="M231 210 Q256 193 289 205 L288 213 Q258 205 234 218 Z"/>
          <path d="M369 210 Q344 193 311 205 L312 213 Q342 205 366 218 Z"/>
        </g>
      </g>
      <g class="hair">
        <path d="M222 214 C208 160 222 116 252 100 C262 68 312 56 350 72 C384 82 398 112 390 140 C392 168 386 196 378 214 C374 180 368 164 356 154 C332 166 290 160 262 144 C246 156 232 172 230 214 Z" fill="${HAIR}" stroke="#0a070d" stroke-width="2"/>
        <path d="M256 108 C290 80 334 76 372 100 M262 126 C300 102 340 100 374 122 M286 142 C316 134 344 134 364 144" fill="none" stroke="#3a2a40" stroke-width="4" stroke-linecap="round"/>
        <path d="M350 72 C384 82 398 112 390 140 C392 168 386 196 378 214" fill="none" stroke="${RIM}" stroke-width="3.5" opacity="0.8"/>
      </g>
      <path d="M377 198 C378 250 368 290 344 312" fill="none" stroke="${RIM}" stroke-width="3" opacity="0.7"/>
    </g>

    <g class="specs specs-clear">${glasses(false)}</g>
    <g class="specs specs-dark">${glasses(true)}</g>

    <g class="arm armL"></g><g class="arm armR"></g>
    <path d="M168 726 L246 738 L244 756 L170 746 Z M432 726 L354 738 L356 756 L430 746 Z" fill="${SUIT_L}" stroke="${SUIT_D}" stroke-width="3"/>
    <g class="specs specs-clear held">${glasses(false)}</g>
    <g class="specs specs-dark held">${glasses(true)}</g>
    <g class="hand handL"></g><g class="hand handR"></g>
  </g>
</g>`;

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
const xy = (p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

/** A tapered segment from a (width wa) to b (width wb), with rounded ends. */
function segment(a, b, wa, wb) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
  const p = (c, w, s) => [c[0] + nx * w / 2 * s, c[1] + ny * w / 2 * s];
  return `M${xy(p(a, wa, 1))} L${xy(p(b, wb, 1))} L${xy(p(b, wb, -1))} L${xy(p(a, wa, -1))} Z`;
}
const dot = (c, r) => `M${xy([c[0] - r, c[1]])} a${r} ${r} 0 1 0 ${r * 2} 0 a${r} ${r} 0 1 0 ${-r * 2} 0 Z`;

/** Blend two named arm poses into points and a hand. */
function blendArm(spec) {
  const a = ARMS[spec.from], b = ARMS[spec.to], t = spec.t;
  return { e: mix(a.e, b.e, t), w: mix(a.w, b.w, t), angle: lerp(a.a, b.a, t), hand: t < 0.5 ? a.hand : b.hand };
}

export function createCharacter(host) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 600 1000");
  svg.setAttribute("class", "character");
  svg.innerHTML = SVG;
  host.replaceChildren(svg);
  const q = (s) => svg.querySelector(s);
  const parts = {
    torso: q(".torso"), head: q(".head"), face: q(".face"), beard: q(".beard"), hair: q(".hair"), ears: q(".ears"),
    mouth: q(".mouth"), eyes: [...svg.querySelectorAll(".eye")], brows: q(".brows"),
    clear: q(".specs-clear:not(.held)"), dark: q(".specs-dark:not(.held)"),
    heldClear: q(".specs-clear.held"), heldDark: q(".specs-dark.held"),
    armL: q(".armL"), armR: q(".armR"), handL: q(".handL"), handR: q(".handR"),
  };
  parts.clearOnHead = parts.clear;

  const shape = {};
  function drawArm(side, arm) {
    const flip = side === "L" ? (p) => [600 - p[0], p[1]] : (p) => p;
    const s = flip(SHOULDER), e = flip(arm.e), w = flip(arm.w);
    const angle = side === "L" ? -arm.angle : arm.angle;
    const d = segment(s, e, 68, 62) + dot(s, 34) + dot(e, 31) + segment(e, w, 60, 44) + dot(w, 22);
    const along = (t) => mix(e, w, t);
    const rim = side === "R"
      ? `<path d="M${xy([s[0] + 28, s[1] - 14])} Q${xy([e[0] + 40, e[1] - 40])} ${xy([e[0] + 30, e[1] + 8])}" fill="none" stroke="${RIM}" stroke-width="4" opacity="0.75" stroke-linecap="round"/>`
      : "";
    parts[`arm${side}`].innerHTML =
      `<path d="${d}" fill="none" stroke="${SUIT_D}" stroke-width="5" stroke-linejoin="round"/>` +
      `<path d="${d}" fill="${side === "R" ? SUIT : "#171419"}"/>` +
      `<path d="${segment(along(0.86), along(0.99), 50, 48)}" fill="#efe9ea"/>` +
      `<path d="M${xy(mix(s, e, 0.25))} L${xy(mix(s, e, 0.85))}" stroke="${SUIT_L}" stroke-width="5" fill="none" stroke-linecap="round"/>` + rim;

    // a hand resting in the pocket stays out of sight
    const out = Math.min(1, Math.hypot(arm.w[0] - ARMS.pocket.w[0], arm.w[1] - ARMS.pocket.w[1]) / 70);
    const hand = parts[`hand${side}`];
    if (shape[side] !== arm.hand) { shape[side] = arm.hand; hand.innerHTML = HANDS[arm.hand]; }
    hand.setAttribute("transform", `translate(${xy(w)}) rotate(${angle.toFixed(1)}) scale(${side === "L" ? -1.12 : 1.12} 1.12)`);
    hand.style.opacity = out;

    const rad = angle * Math.PI / 180, mx = side === "L" ? -1 : 1;
    const gx = GRIP[0] * 1.12 * mx, gy = GRIP[1] * 1.12;
    return [w[0] + gx * Math.cos(rad) - gy * Math.sin(rad), w[1] + gx * Math.sin(rad) + gy * Math.cos(rad)];
  }

  const place = (el, p, angle, scale, opacity) => {
    el.style.display = opacity > 0.01 ? "" : "none";
    el.style.opacity = opacity;
    el.setAttribute("transform", `translate(${xy(p)}) rotate(${angle.toFixed(1)}) scale(${scale.toFixed(3)})`);
  };

  /* state: torso, head (deg), yaw, nod (px), breath, blink 0..1, smile 0..1, armL/armR {from,to,t},
     clear / dark: {on: 0..1 (hand -> face), show: 0..1, drop: px}, side the glasses are held from. */
  return function pose(state) {
    parts.torso.setAttribute("transform", `translate(0 ${(-state.breath).toFixed(2)}) rotate(${state.torso.toFixed(2)} 300 760)`);
    parts.head.setAttribute("transform", `rotate(${state.head.toFixed(2)} 300 320)`);
    const yaw = state.yaw, nod = state.nod;
    parts.face.setAttribute("transform", `translate(${yaw} ${nod})`);
    parts.beard.setAttribute("transform", `translate(${yaw * 0.6} ${nod * 0.6})`);
    parts.hair.setAttribute("transform", `translate(${-yaw * 0.2} ${nod * 0.2})`);
    parts.ears.setAttribute("transform", `translate(${-yaw * 0.45} 0)`);
    for (const eye of parts.eyes) eye.setAttribute("transform", `translate(0 ${232 * state.blink * 0.92}) scale(1 ${1 - state.blink * 0.92})`);
    parts.brows.setAttribute("transform", `translate(0 ${(-state.raise * 7).toFixed(2)})`);
    const s = state.smile;
    parts.mouth.setAttribute("d", `M${281 - s * 4} ${296 - s * 3} Q300 ${298 + s * 9} ${319 + s * 4} ${296 - s * 3}`);

    const gripL = drawArm("L", blendArm(state.armL));
    const gripR = drawArm("R", blendArm(state.armR));

    // the spot on the face, carried along by the head's tilt
    const rad = state.head * Math.PI / 180;
    const onFace = (drop) => {
      const dx = yaw, dy = 232 + nod + drop - 320;
      return [300 + dx * Math.cos(rad) - dy * Math.sin(rad), 320 + dx * Math.sin(rad) + dy * Math.cos(rad)];
    };
    for (const [name, held, spec] of [["clear", parts.heldClear, state.clear], ["dark", parts.heldDark, state.dark]]) {
      const onHead = spec.on >= 0.999;
      // held by one temple: the frame hangs inwards from the fingers
      const grip = spec.side === "L" ? [gripL[0] + 66, gripL[1] + 10] : [gripR[0] - 66, gripR[1] + 10];
      const face = onFace(spec.drop);
      place(parts[name], face, state.head, 1, onHead ? spec.show : 0);
      place(held, mix(grip, face, spec.on), lerp(spec.side === "L" ? 8 : -8, state.head, spec.on), lerp(0.94, 1, spec.on), onHead ? 0 : spec.show);
    }
  };
}
