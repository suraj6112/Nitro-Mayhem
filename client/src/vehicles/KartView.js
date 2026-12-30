import * as THREE from 'three';
import { ABILITIES, getCosmetic, math } from '@nitro/shared';
import { createKartModel } from './KartModel.js';
import { exhaustColor, flameColor, trailColors } from './trails.js';
import { poseVictory, resetRig } from './victory.js';

const TAIL_IDLE = new THREE.Color('#ff2040').multiplyScalar(1.1);
const TAIL_BRAKE = new THREE.Color('#ff2040').multiplyScalar(3.2);
const EXHAUST_RAM = new THREE.Color(ABILITIES.nitroRam.color).multiplyScalar(4);
const GLOW_BASE = new THREE.Color('#19e3ff');
const GLOW_NITRO = new THREE.Color('#7ff3ff');
const GLOW_RAM = new THREE.Color(ABILITIES.nitroRam.color);
const GLOW_TRAIL = new THREE.Color(ABILITIES.electricTrail.color);
const GLOW_SLOW = new THREE.Color(ABILITIES.electricTrail.color);
const SHIELD_COLOR = new THREE.Color(ABILITIES.energyShield.color);
const PROTECT_COLOR = new THREE.Color('#ffffff');

let bubbleGeometry = null;
let ghostMaterial = null;

/** Fresnel-style bubble: bright at the rim, see-through in the middle. */
function createBubbleMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color() }, opacity: { value: 0 }, time: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vPos;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        vPos = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float opacity;
      uniform float time;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vPos;
      void main() {
        float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.2);
        float bands = 0.55 + 0.45 * sin(vPos.y * 7.0 - time * 4.0);
        gl_FragColor = vec4(color * (0.15 + rim * 1.6 * bands), opacity * (0.25 + rim));
        #include <colorspace_fragment>
      }`,
  });
}

/** Draws one simulated kart: interpolated transform, wheels, suspension, body motion and status effects. */
export class KartView {
  constructor(vehicle, scene, options = {}) {
    this.vehicle = vehicle;
    this.paint = new THREE.Color(options.paint || '#ff6a1a');
    this.model = createKartModel(vehicle.cfg, options);
    this.root = this.model.root;
    // Cosmetic effects from the look: boost flames, wreck style, victory animation.
    this.trail = trailColors(getCosmetic(this.model.look.trail));
    this.wreckStyle = getCosmetic(this.model.look.wreck).style;
    this.victoryStyle = getCosmetic(this.model.look.victory).style;
    this.victory = null;
    this.flame = { r: 1, g: 1, b: 1 };
    scene.add(this.root);

    if (!bubbleGeometry) bubbleGeometry = new THREE.IcosahedronGeometry(1, 2);
    if (!ghostMaterial) {
      ghostMaterial = new THREE.MeshBasicMaterial({
        color: new THREE.Color(ABILITIES.phaseShift.color).multiplyScalar(1.4), transparent: true, opacity: 0.32,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
    }
    this.bubbleMat = createBubbleMaterial();
    this.bubble = new THREE.Mesh(bubbleGeometry, this.bubbleMat);
    const size = this.model.scale;
    this.bubble.scale.set(1.55 * size, 1.05 * size, 2.05 * size);
    this.bubble.position.y = 0.2;
    this.bubble.visible = false;
    this.bubble.renderOrder = 9;
    this.root.add(this.bubble);
    this.realMaterials = this.model.meshes.map((m) => m.material);
    this.ghost = false;

    this.prevQuat = new THREE.Quaternion();
    this.currQuat = new THREE.Quaternion();
    this.wheelOffset = vehicle.wheels.map(() => vehicle.cfg.suspension.restLength * 0.6);
    this.wheelSpin = [0, 0, 0, 0];
    this.wheelRate = [0, 0, 0, 0];
    this.frontSteer = 0;
    this.roll = 0;
    this.pitch = 0;
    this.hop = 0;
    this.hopVel = 0;
    this.lastSpeed = 0;
    this.accel = 0;
    this.time = 0;
    this.bubbleLevel = 0;
    this.hitFlash = 0;
    this.headYaw = 0;
    this.nod = 0;
    this.nodVel = 0;
    this.airTime = 0;
    this.tmp = new THREE.Vector3();
  }

  /** Small visual bounce when a drift starts. */
  driftHop() {
    this.hopVel = 2.4;
  }

  /** Starts (or stops, with null) the victory animation. */
  playVictory(style = this.victoryStyle) {
    this.victory = style ? { style, t: 0 } : null;
    if (!style) resetRig(this.model.rig);
  }

  /** Colour of one flame particle while boosting (r, g, b in 0..1). */
  flameColor(nitro) {
    return flameColor(this.trail, nitro, this.time, Math.random(), this.flame);
  }

  /** Brief white flash on the paint when the kart takes a hit. */
  flashHit() {
    this.hitFlash = 1;
  }

  setGhost(on) {
    if (this.ghost === on) return;
    this.ghost = on;
    this.model.meshes.forEach((m, i) => {
      m.material = on ? ghostMaterial : this.realMaterials[i];
      m.castShadow = !on && this.model.shadowCasters.has(m);
    });
  }

  update(alpha, dt) {
    const v = this.vehicle;
    const cfg = v.cfg;
    this.time += dt;
    this.root.visible = v.alive;
    if (!v.alive) return;

    // Interpolate between the last two simulation states
    this.root.position.set(
      math.lerp(v.prevPos.x, v.currPos.x, alpha),
      math.lerp(v.prevPos.y, v.currPos.y, alpha),
      math.lerp(v.prevPos.z, v.currPos.z, alpha),
    );
    // Online, a server correction of the player's kart slides out over a few frames.
    const off = v.renderOffset;
    if (off) this.root.position.set(this.root.position.x + off.x, this.root.position.y + off.y, this.root.position.z + off.z);
    this.prevQuat.set(v.prevRot.x, v.prevRot.y, v.prevRot.z, v.prevRot.w);
    this.currQuat.set(v.currRot.x, v.currRot.y, v.currRot.z, v.currRot.w);
    this.root.quaternion.slerpQuaternions(this.prevQuat, this.currQuat, alpha);

    // Wheels: suspension travel, spin and steering
    const radius = cfg.wheels.radius;
    const rest = cfg.suspension.restLength;
    v.wheels.forEach((w, i) => {
      const target = w.grounded ? w.springLength : rest;
      this.wheelOffset[i] = math.damp(this.wheelOffset[i], target, w.grounded ? 40 : 10, dt);
      const view = this.model.wheels[i];
      view.pivot.position.y = view.mountY - this.wheelOffset[i];
      if (w.grounded) {
        this.wheelRate[i] = v.forwardSpeed / radius;
        if (!w.front && v.drifting) this.wheelRate[i] *= 1.25; // rear wheels spin up in a power slide
      } else {
        // In the air the wheels keep spinning, driven by the throttle
        const airTarget = (v.input.throttle * cfg.engine.maxSpeed) / radius;
        this.wheelRate[i] = math.damp(this.wheelRate[i], airTarget, 1.5, dt);
      }
      this.wheelSpin[i] -= this.wheelRate[i] * dt;
      // Hover pods do not roll: they lean into the direction of travel instead.
      if (this.model.hover) view.spin.rotation.x = math.clamp(-v.forwardSpeed * 0.008, -0.2, 0.2);
      else view.spin.rotation.x = this.wheelSpin[i];
    });
    const steerTarget = v.drifting
      ? v.driftDir * 0.32 - v.steerSmooth * 0.12
      : -v.steerSmooth * cfg.steering.visualMaxAngle;
    this.frontSteer = math.damp(this.frontSteer, steerTarget, 14, dt);
    this.model.wheels[0].pivot.rotation.y = this.frontSteer;
    this.model.wheels[1].pivot.rotation.y = this.frontSteer;

    // Body roll from cornering, pitch from acceleration, hop on drift start
    const yawRate = v.body.angvel().y;
    const speed = v.forwardSpeed;
    if (dt > 0) {
      const a = (speed - this.lastSpeed) / dt;
      this.accel = math.damp(this.accel, Number.isFinite(a) ? a : 0, 8, dt);
    }
    this.lastSpeed = speed;
    const grounded = v.groundedWheels > 0;
    // Positive roll leans the body to the right; a left turn (positive yaw rate) leans it right, outwards.
    const rollTarget = grounded ? math.clamp(yawRate * Math.abs(speed) * 0.0032 - (v.drifting ? v.driftDir * 0.05 : 0), -0.11, 0.11) : 0;
    // Positive pitch lifts the nose: it squats under acceleration and dives under braking.
    const pitchTarget = grounded ? math.clamp(this.accel * 0.0028, -0.07, 0.07) : 0;
    this.roll = math.damp(this.roll, rollTarget, 7, dt);
    this.pitch = math.damp(this.pitch, pitchTarget, 6, dt);
    this.hopVel -= 30 * dt;
    this.hop = Math.max(0, this.hop + this.hopVel * dt);
    if (this.hop === 0 && this.hopVel < 0) this.hopVel = 0;
    const body = this.model.body;
    body.rotation.set(this.pitch, 0, -this.roll);
    // A hovering kart bobs gently on its thrusters.
    body.position.y = this.hop + (this.model.hover ? Math.sin(this.time * 2.6) * 0.03 : 0);

    // Pilot: looks into the turn (into the slide when drifting), leans with the body,
    // rocks back under acceleration and nods on a hard landing.
    const lookTarget = v.drifting ? -v.driftDir * 0.42 : -v.steerSmooth * 0.38;
    this.headYaw = math.damp(this.headYaw, lookTarget, 6, dt);
    if (grounded) {
      if (this.airTime > 0.2) this.nodVel -= 2.6 * Math.min(1.4, this.airTime);
      this.airTime = 0;
    } else {
      this.airTime += dt;
    }
    this.nodVel += (-90 * this.nod - 11 * this.nodVel) * dt;
    this.nod += this.nodVel * dt;
    const head = this.model.head;
    head.rotation.set(this.nod + math.clamp(this.accel * 0.006, -0.14, 0.14), this.headYaw, -this.roll * 1.6);

    // Lights and glow
    const fx = v.fx;
    const m = this.model.materials;
    m.tail.color.lerpColors(TAIL_IDLE, TAIL_BRAKE, v.braking ? 1 : 0);
    if (fx.ram > 0) m.exhaust.color.copy(EXHAUST_RAM);
    else if (v.nitroActive) exhaustColor(this.trail, true, this.time, 3.6, m.exhaust.color);
    else if (v.boostTimer > 0) exhaustColor(this.trail, false, this.time, 3.4, m.exhaust.color);
    else exhaustColor(this.trail, false, this.time, 0.9, m.exhaust.color);
    let glow = GLOW_BASE;
    let glowPulse = 1.1;
    if (fx.ram > 0) {
      glow = GLOW_RAM;
      glowPulse = 2.2 + Math.sin(this.time * 26) * 0.4;
    } else if (fx.trail > 0 || fx.slow > 0) {
      glow = fx.trail > 0 ? GLOW_TRAIL : GLOW_SLOW;
      glowPulse = 1.6 + Math.sin(this.time * 40) * 0.5;
    } else if (v.nitroActive) {
      glow = GLOW_NITRO;
      glowPulse = 1.8 + Math.sin(this.time * 30) * 0.3;
    }
    m.underglow.color.copy(glow).multiplyScalar(glowPulse);
    this.model.underglow.visible = grounded && !this.ghost;
    this.model.contact.visible = grounded && !this.ghost;

    this.hitFlash = Math.max(0, this.hitFlash - dt * 6);
    m.paint.emissive.copy(this.paint).lerp(PROTECT_COLOR, this.hitFlash);
    const base = m.paint.userData.baseEmissive;
    // Neon paint breathes.
    const glowBase = base > 0.3 ? base * (0.85 + 0.15 * Math.sin(this.time * 3)) : base;
    m.paint.emissiveIntensity = glowBase + this.hitFlash * 1.4;

    if (this.victory) {
      this.victory.t += dt;
      poseVictory(this.model.rig, this.victory.style, this.victory.t, cfg);
    }

    // Phase Shift: ghostly and flickering.
    this.setGhost(fx.phase > 0);
    if (this.ghost) ghostMaterial.opacity = 0.22 + Math.sin(this.time * 22) * 0.08;

    // Shield bubble (blue) or spawn protection (white, blinking as it runs out).
    const shield = fx.shield > 0;
    const protect = fx.protect > 0;
    const want = shield ? 1 : protect ? (fx.protect < 1 ? 0.5 + 0.5 * Math.sign(Math.sin(this.time * 18)) : 1) : 0;
    this.bubbleLevel = math.damp(this.bubbleLevel, want, 12, dt);
    this.bubble.visible = this.bubbleLevel > 0.02;
    if (this.bubble.visible) {
      const u = this.bubbleMat.uniforms;
      u.color.value.copy(shield ? SHIELD_COLOR : PROTECT_COLOR).multiplyScalar(shield ? 1.6 : 0.9);
      u.opacity.value = this.bubbleLevel * (shield ? 0.75 : 0.45);
      u.time.value = this.time;
      const s = 1 + (shield ? 0.04 * Math.sin(this.time * 6) : 0);
      this.bubble.scale.set(1.55 * s, 1.05 * s, 2.05 * s);
    }
  }

  /** World position of an exhaust nozzle, for flame particles. */
  exhaustWorld(i, out) {
    return out.copy(this.model.exhausts[i]).applyMatrix4(this.model.body.matrixWorld);
  }

  dispose() {
    this.model.dispose();
    this.bubbleMat.dispose();
  }
}
