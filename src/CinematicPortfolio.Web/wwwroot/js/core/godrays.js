import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/* Screen-space god rays (Metro Exodus "volumetric" sun shafts). The bright sky around the sun is marched toward
   the sun's screen position at quarter resolution, so mountain ridges, trees, mist and the hangar portal cut
   visible shafts; the result is added back warm. Fades out when the sun leaves the view. Linear HDR in/out,
   so it sits between the RenderPass and the bloom. */

const RaysShader = {
  uniforms: { tColor: { value: null }, sunUv: { value: new THREE.Vector2(0.5, 0.5) },
    density: { value: 0.65 }, decay: { value: 0.93 }, threshold: { value: 2.6 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`,
  fragmentShader: `uniform sampler2D tColor; uniform vec2 sunUv; uniform float density, decay, threshold;
varying vec2 vUv;
#define SAMPLES 40
void main() {
  vec2 delta = ( vUv - sunUv ) * density / float( SAMPLES );
  vec2 uv = vUv; float w = 1.0; vec3 acc = vec3( 0.0 );
  for ( int i = 0; i < SAMPLES; i ++ ) {
    uv -= delta;
    vec3 s = texture2D( tColor, clamp( uv, 0.001, 0.999 ) ).rgb;
    s = any( isnan( s ) ) || any( isinf( s ) ) ? vec3( 0.0 ) : min( s, vec3( 256.0 ) );
    float l = dot( s, vec3( 0.2126, 0.7152, 0.0722 ) );
    float e = min( max( l - threshold, 0.0 ), 0.8 );             // clamp: the sun's core must not flood the frame
    acc += ( s / max( l, 1e-3 ) ) * e * w;
    w *= decay;
  }
  gl_FragColor = vec4( acc / float( SAMPLES ), 1.0 );
}`,
};

const CompositeShader = {
  uniforms: { tDiffuse: { value: null }, tRays: { value: null }, strength: { value: 0.0 },
    tint: { value: new THREE.Vector3(1.0, 0.8, 0.58) } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`,
  fragmentShader: `uniform sampler2D tDiffuse, tRays; uniform float strength; uniform vec3 tint; varying vec2 vUv;
void main() {
  vec4 c = texture2D( tDiffuse, vUv );
  // sanitise: one overflowed specular pixel (a light centimetres from a glossy visor) is Inf in half float,
  // and the bloom blur would smear it over the whole frame as NaN, i.e. black
  c.rgb = any( isnan( c.rgb ) ) ? vec3( 0.0 ) : min( c.rgb, vec3( 256.0 ) );
  gl_FragColor = vec4( c.rgb + texture2D( tRays, vUv ).rgb * tint * strength, c.a );
}`,
};

export class GodRaysPass extends Pass {
  constructor(camera, { strength = 0.22, samplesScale = 0.25 } = {}) {
    super();
    this.camera = camera;
    this.sunDir = new THREE.Vector3(-0.686, 0.242, -0.686).normalize();
    this.strength = strength;
    this.scale = samplesScale;
    this.enabled = false;                     // environment.js turns it on with the golden-hour sky
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.raysMat = new THREE.ShaderMaterial({ ...RaysShader, uniforms: THREE.UniformsUtils.clone(RaysShader.uniforms), depthTest: false, depthWrite: false });
    this.compMat = new THREE.ShaderMaterial({ ...CompositeShader, uniforms: THREE.UniformsUtils.clone(CompositeShader.uniforms), depthTest: false, depthWrite: false });
    this.raysQuad = new FullScreenQuad(this.raysMat);
    this.compQuad = new FullScreenQuad(this.compMat);
    this._v = new THREE.Vector3();
    this._f = new THREE.Vector3();
  }

  setSize(w, h) { this.rt.setSize(Math.max(1, Math.round(w * this.scale)), Math.max(1, Math.round(h * this.scale))); }

  render(renderer, writeBuffer, readBuffer) {
    // where is the sun on screen, and is it in front of us?
    this.camera.getWorldDirection(this._f);
    const facing = this._f.dot(this.sunDir);
    this._v.copy(this.camera.position).addScaledVector(this.sunDir, 1000).project(this.camera);
    const vis = THREE.MathUtils.smoothstep(facing, 0.3, 0.8) * (1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(this._v.x), Math.abs(this._v.y)), 0.95, 1.5));
    this.raysMat.uniforms.sunUv.value.set(this._v.x * 0.5 + 0.5, this._v.y * 0.5 + 0.5);
    this.raysMat.uniforms.tColor.value = readBuffer.texture;
    renderer.setRenderTarget(this.rt);
    this.raysQuad.render(renderer);
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.compMat.uniforms.tRays.value = this.rt.texture;
    this.compMat.uniforms.strength.value = this.strength * vis;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.compQuad.render(renderer);
  }

  dispose() { this.rt.dispose(); this.raysMat.dispose(); this.compMat.dispose(); this.raysQuad.dispose(); this.compQuad.dispose(); }
}
