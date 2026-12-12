/* Quality tiering — probes the device and returns render settings so the
   experience degrades gracefully on weaker hardware without changing the story. */

export function detectQuality() {
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const smallDim = Math.min(window.innerWidth, window.innerHeight);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let tier = "high";
  if (coarse || smallDim < 720 || mem <= 3 || cores <= 4) tier = "medium";
  if (mem <= 2 || cores <= 2 || smallDim < 480) tier = "low";

  const presets = {
    high:   { pixelRatioCap: 2.0, shadows: true,  shadowMap: 2048, bloom: true,  particles: 1.0, anisotropy: 8 },
    medium: { pixelRatioCap: 1.5, shadows: true,  shadowMap: 1024, bloom: true,  particles: 0.6, anisotropy: 4 },
    low:    { pixelRatioCap: 1.0, shadows: false, shadowMap: 512,  bloom: false, particles: 0.3, anisotropy: 2 },
  };

  return { tier, reducedMotion: reduced, ...presets[tier] };
}
