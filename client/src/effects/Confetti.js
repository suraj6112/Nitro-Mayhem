import * as THREE from 'three';

const PIECES = 320;
const COLORS = ['#19e3ff', '#ff2bd6', '#ff7a1a', '#b6ff3b', '#ffc21a', '#ffffff', '#8a7bff'];
// Seconds a volley lasts; every piece has landed and faded by then.
const DURATION = 6;

/**
 * Victory confetti: a fountain of spinning paper bursting up from a point and
 * fluttering down. Every piece's flight is worked out in the vertex shader from its
 * launch values and the time since the burst, so a volley costs one draw call and no
 * CPU work per frame.
 */
export class Confetti {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(0.14, 0.22);
    const vel = new Float32Array(PIECES * 3);
    const spin = new Float32Array(PIECES * 4);
    const misc = new Float32Array(PIECES * 4);
    for (let i = 0; i < PIECES; i++) {
      const a = Math.random() * Math.PI * 2;
      const out = 3 + Math.random() * 12;
      vel.set([Math.cos(a) * out, 13 + Math.random() * 12, Math.sin(a) * out], i * 3);
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      spin.set([axis.x, axis.y, axis.z, 5 + Math.random() * 9], i * 4);
      // delay before launch, air drag, sway phase, sway size
      misc.set([Math.random() * 0.7, 2.6 + Math.random() * 1.6, Math.random() * 6.28, 0.2 + Math.random() * 0.45], i * 4);
    }
    geo.setAttribute('aVel', new THREE.InstancedBufferAttribute(vel, 3));
    geo.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spin, 4));
    geo.setAttribute('aMisc', new THREE.InstancedBufferAttribute(misc, 4));

    this.uniforms = {
      uTime: { value: DURATION },
      uOrigin: { value: new THREE.Vector3() },
      uFloor: { value: 0 },
    };
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec3 aVel;
attribute vec4 aSpin;
attribute vec4 aMisc;
uniform float uTime;
uniform vec3 uOrigin;
uniform float uFloor;
varying float vShade;
vec3 spinAround(vec3 p, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
// Flight with air drag k: velocity eases towards a slow terminal fall.
float t = max(uTime - aMisc.x, 0.0);
float k = aMisc.y;
float e = 1.0 - exp(-k * t);
const float G = 9.8;
vec3 at = uOrigin + aVel * (e / k);
at.y += -G / k * t + G / (k * k) * e;
at.x += sin(t * 3.1 + aMisc.z) * aMisc.w * e;
at.z += cos(t * 2.7 + aMisc.z) * aMisc.w * e;
// Hidden before launch; shrinks away on reaching the floor and at the end.
float shown = step(0.001, uTime - aMisc.x) * smoothstep(uFloor, uFloor + 0.35, at.y) * (1.0 - smoothstep(${(DURATION - 1).toFixed(1)}, ${DURATION.toFixed(1)}, uTime));
float ang = t * aSpin.w + aMisc.z;
transformed = at + spinAround(position, aSpin.xyz, ang) * shown;
// Paper flashes as it turns.
vShade = 0.4 + 0.6 * abs(cos(ang));`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vShade;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= vShade;`);
    };
    mat.customProgramCacheKey = () => 'confetti';

    this.mesh = new THREE.InstancedMesh(geo, mat, PIECES);
    this.mesh.name = 'confetti';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    const c = new THREE.Color();
    for (let i = 0; i < PIECES; i++) this.mesh.setColorAt(i, c.set(COLORS[i % COLORS.length]).multiplyScalar(1.15));
    scene.add(this.mesh);
  }

  get active() {
    return this.mesh.visible;
  }

  /** Fires a volley from a point (the floor is half a metre below it). */
  burst(pos) {
    this.uniforms.uOrigin.value.set(pos.x, pos.y, pos.z);
    this.uniforms.uFloor.value = pos.y - 0.5;
    this.uniforms.uTime.value = 0;
    this.mesh.visible = true;
  }

  update(dt) {
    if (!this.mesh.visible) return;
    this.uniforms.uTime.value += dt;
    if (this.uniforms.uTime.value >= DURATION) this.mesh.visible = false;
  }

  clear() {
    this.uniforms.uTime.value = DURATION;
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
