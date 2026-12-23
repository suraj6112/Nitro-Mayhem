import * as THREE from 'three';

const STREAKS = 56;

/**
 * Speed lines: thin streaks that rush out from the middle of the screen towards the
 * edges at top speed and while boosting. Built straight in screen space by the vertex
 * shader (no camera transform), animated on the GPU from one time uniform: one draw
 * call, no per-frame CPU work beyond two uniforms.
 */
export class SpeedLines {
  constructor(scene) {
    // Each streak is a quad: corner.x runs along it (0 inner, 1 outer), corner.y across it.
    const corners = [];
    const seeds = [];
    const index = [];
    for (let i = 0; i < STREAKS; i++) {
      const seed = [Math.random(), Math.random(), 0.55 + Math.random() * 0.9];
      for (const [a, b] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
        corners.push(a, b);
        seeds.push(...seed);
      }
      const v = i * 4;
      index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
    const geo = new THREE.BufferGeometry();
    // position is unused but three.js expects it for the vertex count.
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STREAKS * 4 * 3), 3));
    geo.setAttribute('corner', new THREE.BufferAttribute(new Float32Array(corners), 2));
    geo.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(seeds), 3));
    geo.setIndex(index);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uAspect: { value: 16 / 9 },
        uColor: { value: new THREE.Color('#d8f6ff') },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec2 corner;
        attribute vec3 seed;
        uniform float uTime;
        uniform float uAspect;
        varying float vFade;
        varying float vAlong;
        float hash(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          // Each streak loops: it appears near the middle, rushes out and fades,
          // then comes back at a new angle.
          float cycle = uTime * seed.z * 1.6 + seed.y;
          float u = fract(cycle);
          float angle = 6.2831853 * hash(floor(cycle) * 13.17 + seed.x * 91.7);
          vec2 dir = vec2(cos(angle), sin(angle));
          float inner = mix(0.42, 1.5, u * u);
          float len = 0.12 + 0.5 * u;
          float r = inner + corner.x * len;
          float width = mix(0.0015, 0.007 + 0.006 * u, corner.x);
          vec2 p = dir * r + vec2(-dir.y, dir.x) * corner.y * width;
          p.x /= uAspect;
          vFade = sin(u * 3.14159);
          vAlong = corner.x;
          gl_Position = vec4(p, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying float vFade;
        varying float vAlong;
        void main() {
          float a = uIntensity * vFade * smoothstep(0.0, 0.5, vAlong) * (1.0 - vAlong * 0.6);
          gl_FragColor = vec4(uColor, a * 0.55);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'speed-lines';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
    this.intensity = 0;
    this.color = null;
    scene.add(this.mesh);
  }

  /** target: 0 (none) to 1 (full), eased so the lines swell and fade smoothly; color: a CSS colour. */
  update(dt, target, aspect, color) {
    const k = 1 - Math.exp(-(target > this.intensity ? 6 : 3) * dt);
    this.intensity += (target - this.intensity) * k;
    if (this.intensity < 0.01 && target === 0) this.intensity = 0;
    const u = this.material.uniforms;
    u.uTime.value += dt;
    u.uIntensity.value = this.intensity;
    u.uAspect.value = aspect;
    if (color && color !== this.color) {
      this.color = color;
      u.uColor.value.set(color);
    }
    this.mesh.visible = this.intensity > 0;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
