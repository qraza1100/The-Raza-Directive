import * as THREE from "three";

/* The Metro Exodus "Taiga" look for the golden-hour airbase, installed by patching three's shader chunks once,
   before any material compiles.
   - Aerial perspective: FogExp2's density becomes plain exponential distance fog, thinned with altitude (hazy valleys,
     clear peaks), and its inscatter follows a Henyey-Greenstein phase (g = 0.65): the haze glows warm toward the sun,
     stays cool blue-grey away from it.
   - Weathered albedo: textured lit materials are desaturated to ALBEDO_SAT before lighting.
   The sun direction is static and baked into the terrain (tools/blender/terrain_fn.py: azimuth 225, elevation 14),
   so it is compiled in rather than passed to every material. Keep SUN in step with terrain_fn.py. */

const SUN = "vec3( -0.68611, 0.24192, -0.68611 )";
const ALBEDO_SAT = "0.8";

let installed = false;

export function installAtmosphere() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorldDir;
#endif`;
  C.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorldDir = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorldDir;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  C.fog_fragment = `#ifdef USE_FOG
  vec3 fogDir = normalize( vFogWorldDir );
  #ifdef FOG_EXP2
    float fogH = cameraPosition.y + vFogWorldDir.y;
    float fogThin = mix( 1.0, exp( - max( fogH, 0.0 ) / 1400.0 ), 0.8 );
    float fogFactor = ( 1.0 - exp( - fogDensity * vFogDepth * fogThin ) ) * 0.94;
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  float fogCos = dot( fogDir, ${SUN} );
  float fogHG = 0.5775 / pow( 1.4225 - 1.3 * fogCos, 1.5 );          // Henyey-Greenstein, g = 0.65, isotropic = 1
  vec3 fogCol = fogColor * mix( vec3( 0.82, 0.86, 0.92 ), vec3( 1.7, 1.32, 0.9 ), clamp( fogHG / 7.0, 0.0, 1.0 ) );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
#endif`;
  C.map_fragment = C.map_fragment + `
#if defined( USE_MAP ) && defined( STANDARD )
  diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), diffuseColor.rgb, ${ALBEDO_SAT} );
#endif`;
}

/** Display-space grade after AgX: lift / gain split toning, a medium-high contrast S-curve, desaturation,
    lens dispersion at the edges, film grain and a vignette (Metro Exodus compositor pass). */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    contrast: { value: 0.45 },
    saturation: { value: 0.9 },
    vignette: { value: 0.5 },
    dispersion: { value: 0.0022 },
    grain: { value: 0.035 },
    lift: { value: new THREE.Vector3(0.97, 0.99, 1.02) },
    gain: { value: new THREE.Vector3(1.02, 1.0, 0.96) },
  },
  vertexShader: `varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, contrast, saturation, vignette, dispersion, grain;
uniform vec3 lift, gain;
varying vec2 vUv;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
void main() {
  vec2 d = vUv - 0.5;
  float r2 = dot( d, d );
  vec2 off = d * dispersion * r2 * 4.0;
  vec3 c = vec3( texture2D( tDiffuse, vUv + off ).r, texture2D( tDiffuse, vUv ).g, texture2D( tDiffuse, vUv - off ).b );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, saturation );
  c = mix( c, c * c * ( 3.0 - 2.0 * c ), contrast );
  c *= mix( lift, gain, smoothstep( 0.05, 0.75, l ) );
  float g = hash( vUv * vec2( 1931.0, 1173.0 ) + fract( time * 7.13 ) ) - 0.5;
  c += g * grain * ( 1.0 - abs( l - 0.45 ) * 1.4 );
  c *= 1.0 - r2 * vignette;
  gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), 1.0 );
}`,
};

/** OutputPass (tone mapping + sRGB) and the grade in one full-screen pass: one fewer full-resolution write. */
export const GradeOutputShader = {
  name: "GradeOutputShader",
  uniforms: { ...GradeShader.uniforms, toneMappingExposure: { value: 1 },
    haze0: { value: new THREE.Vector4(0, 0, 1, 1) }, haze1: { value: new THREE.Vector4(0, 0, 1, 1) },
    hazeK: { value: 0 }, hazePx: { value: new THREE.Vector2(1 / 1280, 1 / 720) } },
  vertexShader: `precision highp float;
uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
attribute vec3 position; attribute vec2 uv; varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
  fragmentShader: `precision highp float;
uniform sampler2D tDiffuse; uniform float time, contrast, saturation, vignette, dispersion, grain;
uniform vec3 lift, gain;
uniform vec4 haze0, haze1; uniform float hazeK; uniform vec2 hazePx;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
varying vec2 vUv;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
void main() {
  vec2 d = vUv - 0.5;
  float r2 = dot( d, d );
  vec2 off = d * dispersion * r2 * 4.0;
  // heat shimmer over hot nozzles: a pixel or so of rising, wobbling refraction inside two soft ellipses
  vec2 uv = vUv;
  if ( hazeK > 0.0 ) {
    vec2 q0 = ( vUv - haze0.xy ) / haze0.zw, q1 = ( vUv - haze1.xy ) / haze1.zw;
    float w = exp( -dot( q0, q0 ) * 2.0 ) + exp( -dot( q1, q1 ) * 2.0 );
    vec2 n = vec2( sin( vUv.y * 520.0 - time * 11.0 + sin( vUv.x * 90.0 + time * 3.0 ) * 2.0 ),
                   cos( vUv.x * 470.0 + time * 8.0 + sin( vUv.y * 70.0 - time * 4.0 ) * 2.0 ) );
    uv += n * w * hazeK * hazePx;
  }
  vec4 col = vec4( texture2D( tDiffuse, uv + off ).r, texture2D( tDiffuse, uv ).g, texture2D( tDiffuse, uv - off ).b, 1.0 );
  #if defined( AGX_TONE_MAPPING )
    col.rgb = AgXToneMapping( col.rgb );
  #elif defined( ACES_FILMIC_TONE_MAPPING )
    col.rgb = ACESFilmicToneMapping( col.rgb );
  #elif defined( NEUTRAL_TONE_MAPPING )
    col.rgb = NeutralToneMapping( col.rgb );
  #endif
  #ifdef SRGB_TRANSFER
    col = sRGBTransferOETF( col );
  #endif
  vec3 c = col.rgb;
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, saturation );
  c = mix( c, c * c * ( 3.0 - 2.0 * c ), contrast );
  c *= mix( lift, gain, smoothstep( 0.05, 0.75, l ) );
  float g = hash( vUv * vec2( 1931.0, 1173.0 ) + fract( time * 7.13 ) ) - 0.5;
  c += g * grain * ( 1.0 - abs( l - 0.45 ) * 1.4 );
  c *= 1.0 - r2 * vignette;
  gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), 1.0 );
}`,
};
