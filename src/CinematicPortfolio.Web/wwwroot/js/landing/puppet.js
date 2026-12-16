/* The poster figure as a 2D puppet: the cut-out is drawn on a fine WebGL mesh and bent by a few soft
   "bones" (waist, shoulders, neck), so one photo can lean, drop a shoulder, tilt and turn its head.
   The sunglasses ride on the same bones.
   All coordinates are pixels of assets/poster/subject.webp (430 x 955). */

const BASE = "assets/poster/";
const IMG = { w: 430, h: 955 };
const VIEW = { x: -60, y: -40, w: 550, h: 995 };     // room around the cut-out for it to move into
const SHADES_BOX = { x: 180, y: 100, w: 190, h: 80 }; // as in tools/poster/make_assets.py

const VERT = `
attribute vec2 a_pos;              // image pixels
attribute vec2 a_uv;
uniform float u_torso, u_shoulder, u_head, u_yaw, u_nod, u_breath, u_bend;
uniform vec2 u_offset;
varying vec2 v_uv;
vec2 turn(vec2 p, vec2 pivot, float angle) {
  float c = cos(angle), s = sin(angle);
  vec2 d = p - pivot;
  return pivot + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
}
void main() {
  vec2 p = a_pos + u_offset;
  float head = smoothstep(305.0, 235.0, p.y) * u_bend;
  float torso = smoothstep(780.0, 300.0, p.y) * u_bend;
  // turning the head: the middle of the face travels further than its outline
  vec2 f = (p - vec2(287.0, 163.0)) / vec2(100.0, 130.0);
  float dome = max(0.0, 1.0 - dot(f, f));
  p += vec2(u_yaw, u_nod) * dome * u_bend;
  p = turn(p, vec2(268.0, 262.0), u_head * head);
  p = turn(p, vec2(235.0, 760.0), u_torso * torso);
  p.y += u_shoulder * clamp((p.x - 235.0) / 190.0, -1.0, 1.0) * torso;
  p.y -= u_breath * torso;
  v_uv = a_uv;
  vec2 clip = (p - vec2(${VIEW.x}.0, ${VIEW.y}.0)) / vec2(${VIEW.w}.0, ${VIEW.h}.0);
  gl_Position = vec4(clip.x * 2.0 - 1.0, 1.0 - clip.y * 2.0, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
uniform sampler2D u_tex;
uniform float u_alpha, u_reveal;   // u_reveal < 0: plain picture; 0..1: sunglasses wiping on
varying vec2 v_uv;
void main() {
  vec4 c = texture2D(u_tex, v_uv);   // premultiplied
  if (u_reveal >= 0.0) {
    c *= clamp((u_reveal * 1.45 - v_uv.y) / 0.45, 0.0, 1.0);
    float band = (v_uv.x + v_uv.y * 0.18) - (u_reveal * 1.6 - 0.3);
    c.rgb += vec3(1.0, 0.85, 0.85) * exp(-band * band * 260.0) * c.a * 0.55 * step(u_reveal, 0.995);
  }
  gl_FragColor = c * u_alpha;
}`;

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

function grid(box, cols, rows) {
  const pos = [], uv = [], index = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      pos.push(box.x + box.w * i / cols, box.y + box.h * j / rows);
      uv.push(i / cols, j / rows);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i, b = a + cols + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { pos, uv, index };
}

/** Returns draw(pose), or null when WebGL or an asset is missing (the plain <img> then stays). */
export async function createPuppet(figure) {
  const canvas = document.createElement("canvas");
  canvas.className = "puppet";
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: true });
  if (!gl) return null;

  const compile = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const loc = (n) => gl.getUniformLocation(program, n);
  const U = Object.fromEntries(["torso", "shoulder", "head", "yaw", "nod", "breath", "bend", "offset", "alpha", "reveal"]
    .map((n) => [n, loc(`u_${n}`)]));
  const aPos = gl.getAttribLocation(program, "a_pos");
  const aUv = gl.getAttribLocation(program, "a_uv");
  gl.enableVertexAttribArray(aPos);
  gl.enableVertexAttribArray(aUv);
  gl.enable(gl.BLEND);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

  const buffer = (target, data) => {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return b;
  };
  const layer = (img, box, cols, rows) => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const g = grid(box, cols, rows);
    return {
      tex,
      pos: buffer(gl.ARRAY_BUFFER, new Float32Array(g.pos)),
      uv: buffer(gl.ARRAY_BUFFER, new Float32Array(g.uv)),
      index: buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.index)),
      count: g.index.length,
    };
  };

  let body, shades;
  try {
    const [subject, glasses] = await Promise.all([loadImage(`${BASE}subject.webp`), loadImage(`${BASE}shades.webp`)]);
    body = layer(subject, { x: 0, y: 0, ...IMG }, 48, 100);
    shades = layer(glasses, SHADES_BOX, 24, 12);
  } catch (e) {
    console.warn("puppet unavailable", e);
    return null;
  }

  function draw(l, alpha, reveal) {
    gl.bindTexture(gl.TEXTURE_2D, l.tex);
    gl.bindBuffer(gl.ARRAY_BUFFER, l.pos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, l.uv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, l.index);
    gl.uniform1f(U.alpha, alpha);
    gl.uniform1f(U.reveal, reveal);
    gl.drawElements(gl.TRIANGLES, l.count, gl.UNSIGNED_SHORT, 0);
  }

  function resize() {
    // the camera scales the figure up to 1.55x with CSS, so keep some extra pixels for the close-ups
    const k = Math.min(window.devicePixelRatio || 1, 1.5) * 1.3;
    const h = Math.min(2000, Math.round(figure.clientHeight * VIEW.h / IMG.h * k));
    canvas.width = Math.round(h * VIEW.w / VIEW.h);
    canvas.height = h;
  }

  figure.replaceChildren(canvas);
  new ResizeObserver(resize).observe(figure);
  resize();

  /** pose: angles in radians, distances in image pixels, shades 0..1. */
  return (pose) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(U.torso, pose.torso);
    gl.uniform1f(U.shoulder, pose.shoulder);
    gl.uniform1f(U.head, pose.head);
    gl.uniform1f(U.yaw, pose.yaw);
    gl.uniform1f(U.nod, pose.nod);
    gl.uniform1f(U.breath, pose.breath);
    gl.uniform1f(U.bend, 1);
    gl.uniform2f(U.offset, 0, 0);
    draw(body, 1, -1);
    if (pose.shades > 0.001) {
      gl.uniform2f(U.offset, 0, (pose.shades - 1) * 9);   // they settle down onto the nose
      draw(shades, 1, pose.shades);
    }
  };
}
