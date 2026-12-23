import * as THREE from 'three';
import { CAMERA_RAY_GROUPS, math } from '@nitro/shared';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Third-person chase camera.
 * - Follows a heading blended between the kart's nose and its velocity, so drifts stay readable.
 * - Pulls in when a wall or platform would block the view.
 * - Widens the field of view while boosting and shakes on impacts (optional).
 * - 'orbit' mode circles the kart slowly for the menu background; dragging turns it
 *   (orbitDrag) and a quick drag flings it round.
 * - 'death' mode rises above the wreck and watches whoever destroyed the kart
 *   until it respawns.
 */
export class ChaseCamera {
  constructor(camera, sim) {
    this.camera = camera;
    this.sim = sim;
    this.mode = 'orbit';
    this.shakeEnabled = true;
    this.trauma = 0;
    this.time = 0;
    this.orbitAngle = 0.6;
    this.orbitHeight = 1.9;
    this.orbitFling = 0;
    this.dragging = false;
    // Sideways pan in metres: the title screen moves the kart right of the menu.
    this.orbitShift = 0;
    this.orbitShiftNow = 0;
    this.baseFov = 68;
    this.fov = 60;
    this.pos = new THREE.Vector3(0, 6, 12);
    this.look = new THREE.Vector3();
    this.heading = new THREE.Vector3(0, 0, -1);
    this.target = new THREE.Vector3();
    this.desired = new THREE.Vector3();
    this.tmp = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.rayDir = { x: 0, y: 0, z: 0 };
    this.deathFocus = new THREE.Vector3();
    this.deathWatch = null;
    this.deathTime = 0;
  }

  /** Follows a new match's world (camera rays go through its physics). */
  setSim(sim) {
    this.sim = sim;
  }

  setMode(mode) {
    this.mode = mode;
  }

  /** Death camera: rises over the wreck at pos and keeps watching watchView (the killer), when given. */
  startDeath(pos, watchView) {
    this.mode = 'death';
    this.deathFocus.set(pos.x, pos.y, pos.z);
    this.deathWatch = watchView || null;
    this.deathTime = 0;
    this.trauma = Math.max(this.trauma, 0.5);
  }

  /** Turns the orbit camera by a drag of dx, dy pixels made over dt seconds. */
  orbitDrag(dx, dy, dt) {
    const turn = -dx * 0.008;
    this.orbitAngle += turn;
    this.orbitHeight = math.clamp(this.orbitHeight + dy * 0.01, 0.8, 4.2);
    this.orbitFling = math.clamp(turn / Math.max(dt, 1 / 120), -4, 4);
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Jumps straight to the resting chase position (after a respawn or on start). */
  snap(kartView, vehicle) {
    this.heading.set(0, 0, -1).applyQuaternion(kartView.root.quaternion).setY(0).normalize();
    this.computeDesired(kartView, vehicle);
    this.pos.copy(this.desired);
    this.look.copy(this.target).addScaledVector(this.heading, 4);
    this.trauma = 0;
  }

  computeDesired(kartView, vehicle) {
    const speed = Math.abs(vehicle.forwardSpeed);
    const k = math.clamp(speed / vehicle.cfg.engine.maxSpeed, 0, 1.4);
    const dist = 6.0 + k * 1.4;
    const height = 2.3 + k * 0.35;
    this.target.copy(kartView.root.position).addScaledVector(UP, 1.05);
    this.desired.copy(this.target).addScaledVector(this.heading, -dist).addScaledVector(UP, height);

    // Keep a clear line of sight from the kart to the camera.
    this.tmp.copy(this.desired).sub(this.target);
    const len = this.tmp.length();
    this.tmp.divideScalar(len);
    this.rayDir.x = this.tmp.x;
    this.rayDir.y = this.tmp.y;
    this.rayDir.z = this.tmp.z;
    const hit = this.sim.castRay(this.target, this.rayDir, len, CAMERA_RAY_GROUPS);
    if (hit !== null) this.desired.copy(this.target).addScaledVector(this.tmp, Math.max(0.8, hit - 0.35));
    if (this.desired.y < 0.6) this.desired.y = 0.6;
  }

  update(dt, kartView, vehicle) {
    this.time += dt;
    const cam = this.camera;
    if (this.mode === 'orbit') {
      if (!this.dragging) {
        this.orbitAngle += dt * (0.12 + this.orbitFling);
        this.orbitFling = math.damp(this.orbitFling, 0, 2.4, dt);
      }
      const p = kartView.root.position;
      this.orbitShiftNow = math.damp(this.orbitShiftNow, this.orbitShift, 3, dt);
      // Pan along the camera's right vector, so the kart sits off-centre.
      const rx = -Math.cos(this.orbitAngle) * this.orbitShiftNow;
      const rz = Math.sin(this.orbitAngle) * this.orbitShiftNow;
      this.pos.set(p.x + Math.sin(this.orbitAngle) * 7.2 + rx, p.y + this.orbitHeight, p.z + Math.cos(this.orbitAngle) * 7.2 + rz);
      this.look.set(p.x + rx, p.y + 0.55, p.z + rz);
      this.fov = math.damp(this.fov, 50, 3, dt);
      cam.position.copy(this.pos);
      cam.lookAt(this.look);
    } else if (this.mode === 'death') {
      this.updateDeath(dt);
    } else {
      // Heading: the nose direction, pulled towards the direction of travel.
      this.tmp.set(0, 0, -1).applyQuaternion(kartView.root.quaternion).setY(0);
      if (this.tmp.lengthSq() > 0.01) this.tmp.normalize();
      else this.tmp.copy(this.heading);
      const lv = vehicle.body.linvel();
      this.vel.set(lv.x, 0, lv.z);
      const planar = this.vel.length();
      if (planar > 4 && vehicle.forwardSpeed > 0) {
        this.vel.divideScalar(planar);
        this.tmp.lerp(this.vel, vehicle.drifting ? 0.5 : 0.25).normalize();
      }
      const turnRate = vehicle.drifting ? 3.2 : vehicle.groundedWheels > 0 ? 4.5 : 1.5;
      this.heading.lerp(this.tmp, 1 - Math.exp(-turnRate * dt)).setY(0).normalize();

      this.computeDesired(kartView, vehicle);
      const follow = 1 - Math.exp(-10 * dt);
      const followY = 1 - Math.exp(-(vehicle.groundedWheels > 0 ? 7 : 3.5) * dt);
      this.pos.x += (this.desired.x - this.pos.x) * follow;
      this.pos.z += (this.desired.z - this.pos.z) * follow;
      this.pos.y += (this.desired.y - this.pos.y) * followY;

      this.tmp.copy(this.target).addScaledVector(this.heading, 4.5);
      this.look.lerp(this.tmp, 1 - Math.exp(-14 * dt));

      const speedK = math.clamp(Math.abs(vehicle.forwardSpeed) / vehicle.cfg.engine.maxSpeed, 0, 1.5);
      const fovTarget = this.baseFov + speedK * 4 + (vehicle.boosting ? 9 : 0);
      this.fov = math.damp(this.fov, fovTarget, 4, dt);

      cam.position.copy(this.pos);
      cam.lookAt(this.look);
      this.applyShake(dt);
    }
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }

  updateDeath(dt) {
    this.deathTime += dt;
    const cam = this.camera;
    const f = this.deathFocus;
    const watch = this.deathWatch && this.deathWatch.root.visible ? this.deathWatch.root.position : null;
    // Pull back and up from the wreck, on the side away from the killer, so both stay in view.
    this.tmp.copy(this.heading);
    if (watch) {
      this.vel.set(f.x - watch.x, 0, f.z - watch.z);
      if (this.vel.lengthSq() > 1) this.tmp.lerp(this.vel.normalize().negate(), 0.5).normalize();
    }
    const rise = Math.min(1, this.deathTime / 1.2);
    const ease = 1 - (1 - rise) * (1 - rise);
    this.target.set(f.x, f.y + 0.6, f.z);
    this.desired.copy(this.target).addScaledVector(this.tmp, -(6 + ease * 6)).addScaledVector(UP, 2.5 + ease * 6);
    this.tmp.copy(this.desired).sub(this.target);
    const len = this.tmp.length();
    this.tmp.divideScalar(len);
    this.rayDir.x = this.tmp.x;
    this.rayDir.y = this.tmp.y;
    this.rayDir.z = this.tmp.z;
    const hit = this.sim.castRay(this.target, this.rayDir, len, CAMERA_RAY_GROUPS);
    if (hit !== null) this.desired.copy(this.target).addScaledVector(this.tmp, Math.max(1, hit - 0.4));
    this.pos.lerp(this.desired, 1 - Math.exp(-3 * dt));
    // Look at the wreck first, then turn towards the killer, keeping the wreck in view.
    this.desired.copy(this.target);
    if (watch && this.deathTime > 0.8) {
      this.vel.set(watch.x - f.x, watch.y + 0.8 - this.target.y, watch.z - f.z);
      const d = this.vel.length();
      if (d > 0.01) this.desired.addScaledVector(this.vel, Math.min(d, 18) / d * 0.75);
    }
    this.look.lerp(this.desired, 1 - Math.exp(-4 * dt));
    this.fov = math.damp(this.fov, this.baseFov - 6, 3, dt);
    cam.position.copy(this.pos);
    cam.lookAt(this.look);
    this.applyShake(dt);
  }

  applyShake(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    if (!this.shakeEnabled || this.trauma <= 0) return;
    const s = this.trauma * this.trauma;
    const t = this.time * 30;
    const n = (seed) => Math.sin(t * (1 + seed * 0.37) + seed * 12.9) * Math.cos(t * 0.71 + seed * 4.1);
    this.camera.position.x += n(1) * 0.28 * s;
    this.camera.position.y += n(2) * 0.22 * s;
    this.camera.rotation.z += n(3) * 0.03 * s;
  }
}
