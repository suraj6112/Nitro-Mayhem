// Graphics presets. Every value here is read by the renderer or the effects at runtime.
//
// ao: screen-space ambient occlusion (darkens creases and contact areas).
// grade: the final colour grade (contrast, saturation, vignette, dithering); needs bloom's composer.
// detailMaps: normal, roughness and occlusion maps on arena surfaces, and their reflections
// of the arena (High only: they cost Medium about a fifth of its frame rate on weak GPUs).
// clearcoat: a lacquer layer on kart paint.
// anisotropy: texture filtering at grazing angles (floors).

export const GRAPHICS_PRESETS = Object.freeze({
  low: {
    id: 'low',
    label: 'Low',
    maxPixelRatio: 1,
    minRenderScale: 0.6,
    dynamicResolution: true,
    shadows: false,
    shadowMapSize: 0,
    bloom: false,
    msaaSamples: 0,
    ao: false,
    grade: false,
    detailMaps: false,
    clearcoat: false,
    anisotropy: 2,
    particleScale: 0.5,
    skidSegments: 240,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    maxPixelRatio: 1.5,
    minRenderScale: 0.7,
    dynamicResolution: true,
    shadows: true,
    shadowMapSize: 1024,
    bloom: true,
    bloomResolutionScale: 0.5,
    msaaSamples: 2,
    ao: false,
    grade: true,
    detailMaps: false,
    clearcoat: true,
    anisotropy: 4,
    particleScale: 0.8,
    skidSegments: 500,
  },
  high: {
    id: 'high',
    label: 'High',
    maxPixelRatio: 2,
    minRenderScale: 0.75,
    dynamicResolution: true,
    shadows: true,
    shadowMapSize: 2048,
    bloom: true,
    bloomResolutionScale: 1,
    msaaSamples: 4,
    ao: true,
    aoResolutionScale: 0.5,
    grade: true,
    detailMaps: true,
    clearcoat: true,
    anisotropy: 8,
    particleScale: 1,
    skidSegments: 900,
  },
});

export const PRESET_ORDER = ['low', 'medium', 'high'];

export function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}

/** Phones and tablets start on Medium, everything else on High. */
export function detectDefaultPreset() {
  return isTouchDevice() ? 'medium' : 'high';
}
