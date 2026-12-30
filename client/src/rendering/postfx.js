import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Post-processing passes written for this game:
//  - AmbientOcclusionPass: screen-space ambient occlusion from the depth buffer alone
//    (no extra scene render, so no extra draw calls), at a reduced resolution.
//  - FinishPass: tone mapping, sRGB output and the colour grade in one full-screen pass.

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

// Interleaved gradient noise: a cheap per-pixel random rotation that hides banding.
const IGN = /* glsl */ `
  float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }`;

const AO_FRAGMENT = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 uDepthTexel;
  uniform mat4 uProj;
  uniform mat4 uInvProj;
  uniform float uAspect;
  uniform float uRadius;
  uniform float uBias;
  uniform float uIntensity;
  uniform float uFadeStart;
  uniform float uFadeEnd;
  varying vec2 vUv;
  ${IGN}

  vec3 viewPos(vec2 uv) {
    float d = textureLod(tDepth, uv, 0.0).r;
    vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    return v.xyz / v.w;
  }

  void main() {
    float d = textureLod(tDepth, vUv, 0.0).r;
    if (d >= 0.99999) {
      gl_FragColor = vec4(1.0);
      return;
    }
    vec3 p = viewPos(vUv);
    float dist = -p.z;
    if (dist > uFadeEnd) {
      gl_FragColor = vec4(1.0);
      return;
    }
    // Normal from the neighbours on the flatter side, so edges do not smear.
    vec3 pr = viewPos(vUv + vec2(uDepthTexel.x, 0.0));
    vec3 pl = viewPos(vUv - vec2(uDepthTexel.x, 0.0));
    vec3 pu = viewPos(vUv + vec2(0.0, uDepthTexel.y));
    vec3 pd = viewPos(vUv - vec2(0.0, uDepthTexel.y));
    vec3 dx = abs(pr.z - p.z) < abs(p.z - pl.z) ? pr - p : p - pl;
    vec3 dy = abs(pu.z - p.z) < abs(p.z - pd.z) ? pu - p : p - pd;
    vec3 n = normalize(cross(dx, dy));

    // The world radius as a distance in UV space at this depth.
    float screenR = min(0.5 * uRadius * uProj[1][1] / dist, 0.12);
    float spin = ign(gl_FragCoord.xy) * 6.2831853;
    float occlusion = 0.0;
    float r2 = uRadius * uRadius;
    for (int i = 0; i < AO_SAMPLES; i++) {
      float t = (float(i) + 0.5) / float(AO_SAMPLES);
      float a = float(i) * 2.3999632 + spin;
      vec2 offset = vec2(cos(a) / uAspect, sin(a)) * screenR * sqrt(t);
      vec3 v = viewPos(vUv + offset) - p;
      float len2 = dot(v, v);
      float facing = dot(n, v) * inversesqrt(len2 + 1e-4);
      occlusion += max(0.0, facing - uBias) * (1.0 - smoothstep(r2 * 0.4, r2, len2));
    }
    float ao = 1.0 - clamp(occlusion / float(AO_SAMPLES) * uIntensity, 0.0, 1.0);
    ao = mix(ao, 1.0, smoothstep(uFadeStart, uFadeEnd, dist));
    gl_FragColor = vec4(vec3(ao), 1.0);
  }`;

const AO_COMPOSITE = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tAo;
  uniform vec2 uAoTexel;
  varying vec2 vUv;

  void main() {
    vec4 color = texture2D(tColor, vUv);
    // Four bilinear taps around the pixel blur the half-resolution occlusion over 4x4
    // texels: cheap, and the small radius keeps halos at edges faint.
    vec2 o = uAoTexel * 0.75;
    float ao = 0.25 * (
      textureLod(tAo, vUv + vec2(-o.x, -o.y), 0.0).r + textureLod(tAo, vUv + vec2(o.x, -o.y), 0.0).r +
      textureLod(tAo, vUv + vec2(-o.x, o.y), 0.0).r + textureLod(tAo, vUv + vec2(o.x, o.y), 0.0).r);
    // Lights, neon and lava stay bright: occlusion only darkens what is lit indirectly.
    float lum = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
    ao = mix(ao, 1.0, smoothstep(0.7, 2.5, lum));
    gl_FragColor = vec4(color.rgb * ao, color.a);
  }`;

/**
 * Screen-space ambient occlusion. Reads the depth texture of the composer's read buffer
 * (the scene render), works at `resolutionScale` and blurs while compositing.
 */
export class AmbientOcclusionPass extends Pass {
  constructor(camera, { resolutionScale = 0.5, samples = 8 } = {}) {
    super();
    this.camera = camera;
    this.resolutionScale = resolutionScale;
    this.aoTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.aoTarget.texture.name = 'AmbientOcclusion';
    this.aoMaterial = new THREE.ShaderMaterial({
      defines: { AO_SAMPLES: samples },
      uniforms: {
        tDepth: { value: null },
        uDepthTexel: { value: new THREE.Vector2(1, 1) },
        uProj: { value: new THREE.Matrix4() },
        uInvProj: { value: new THREE.Matrix4() },
        uAspect: { value: 1 },
        uRadius: { value: 1.1 },
        uBias: { value: 0.12 },
        uIntensity: { value: 1.6 },
        uFadeStart: { value: 45 },
        uFadeEnd: { value: 90 },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: AO_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.compositeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null },
        tAo: { value: this.aoTarget.texture },
        uAoTexel: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: AO_COMPOSITE,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.aoMaterial);
  }

  setSize(width, height) {
    const w = Math.max(1, Math.round(width * this.resolutionScale));
    const h = Math.max(1, Math.round(height * this.resolutionScale));
    this.aoTarget.setSize(w, h);
    this.aoMaterial.uniforms.uDepthTexel.value.set(1 / width, 1 / height);
    this.aoMaterial.uniforms.uAspect.value = width / height;
    this.compositeMaterial.uniforms.uAoTexel.value.set(1 / w, 1 / h);
  }

  render(renderer, writeBuffer, readBuffer) {
    const depth = readBuffer.depthTexture;
    const cam = this.camera;
    const a = this.aoMaterial.uniforms;
    a.tDepth.value = depth;
    a.uProj.value.copy(cam.projectionMatrix);
    a.uInvProj.value.copy(cam.projectionMatrixInverse);
    this.quad.material = this.aoMaterial;
    renderer.setRenderTarget(this.aoTarget);
    this.quad.render(renderer);

    this.compositeMaterial.uniforms.tColor.value = readBuffer.texture;
    this.quad.material = this.compositeMaterial;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.aoTarget.dispose();
    this.aoMaterial.dispose();
    this.compositeMaterial.dispose();
    this.quad.dispose();
  }
}

const TONE_DEFINES = {
  [THREE.LinearToneMapping]: 'LINEAR_TONE_MAPPING',
  [THREE.ReinhardToneMapping]: 'REINHARD_TONE_MAPPING',
  [THREE.CineonToneMapping]: 'CINEON_TONE_MAPPING',
  [THREE.ACESFilmicToneMapping]: 'ACES_FILMIC_TONE_MAPPING',
  [THREE.AgXToneMapping]: 'AGX_TONE_MAPPING',
  [THREE.NeutralToneMapping]: 'NEUTRAL_TONE_MAPPING',
};

// Raw shader: three.js would otherwise prepend its own tone mapping and colour space code.
const FINISH_VERTEX = /* glsl */ `
  precision highp float;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  attribute vec3 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FINISH_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform float uContrast;
  uniform float uSaturation;
  uniform vec3 uLift;
  uniform vec3 uGain;
  uniform float uVignette;
  uniform float uAspect;
  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>
  varying vec2 vUv;
  ${IGN}

  void main() {
    vec4 color = texture2D(tDiffuse, vUv);
    #if defined(LINEAR_TONE_MAPPING)
      color.rgb = LinearToneMapping(color.rgb);
    #elif defined(REINHARD_TONE_MAPPING)
      color.rgb = ReinhardToneMapping(color.rgb);
    #elif defined(CINEON_TONE_MAPPING)
      color.rgb = CineonToneMapping(color.rgb);
    #elif defined(ACES_FILMIC_TONE_MAPPING)
      color.rgb = ACESFilmicToneMapping(color.rgb);
    #elif defined(AGX_TONE_MAPPING)
      color.rgb = AgXToneMapping(color.rgb);
    #elif defined(NEUTRAL_TONE_MAPPING)
      color.rgb = NeutralToneMapping(color.rgb);
    #endif
    color = sRGBTransferOETF(color);

    // Grade in display space: saturation, a soft S-curve, then shadow and highlight tints.
    vec3 c = clamp(color.rgb, 0.0, 1.0);
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(luma), c, uSaturation);
    vec3 curve = c * c * (3.0 - 2.0 * c);
    c = mix(c, curve, uContrast);
    c = c * uGain + uLift * (1.0 - c);
    // Vignette: corners fall off gently.
    vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
    c *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(q));
    // Dithering breaks up banding in dark gradients (sky, fog).
    c += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(c, color.a);
  }`;

/** The default grade: no change. Arenas pass their own (see ArenaView.grade). */
export const NEUTRAL_GRADE = Object.freeze({
  contrast: 0, saturation: 1, lift: [0, 0, 0], gain: [1, 1, 1], vignette: 0,
});

/** Tone mapping, sRGB output and the colour grade, replacing OutputPass. */
export class FinishPass extends Pass {
  constructor() {
    super();
    this.uniforms = {
      tDiffuse: { value: null },
      toneMappingExposure: { value: 1 },
      uContrast: { value: 0 },
      uSaturation: { value: 1 },
      uLift: { value: new THREE.Vector3() },
      uGain: { value: new THREE.Vector3(1, 1, 1) },
      uVignette: { value: 0 },
      uAspect: { value: 1 },
    };
    this.material = new THREE.RawShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: FINISH_VERTEX,
      fragmentShader: FINISH_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.toneMapping = null;
  }

  setGrade(grade = NEUTRAL_GRADE) {
    const u = this.uniforms;
    u.uContrast.value = grade.contrast;
    u.uSaturation.value = grade.saturation;
    u.uLift.value.set(...grade.lift);
    u.uGain.value.set(...grade.gain);
    u.uVignette.value = grade.vignette;
  }

  setSize(width, height) {
    this.uniforms.uAspect.value = width / Math.max(1, height);
  }

  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    if (this.toneMapping !== renderer.toneMapping) {
      this.toneMapping = renderer.toneMapping;
      const name = TONE_DEFINES[this.toneMapping];
      this.material.defines = name ? { [name]: '' } : {};
      this.material.needsUpdate = true;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}
