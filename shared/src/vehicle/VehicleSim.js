import {
  SIM_DT, WORLD_UP, LOCAL_FORWARD, LOCAL_RIGHT, LOCAL_UP, GROUP, interactionGroups, WHEEL_RAY_GROUPS,
  PHASED_WHEEL_RAY_GROUPS, PHASED_BODY_FILTER,
} from '../constants.js';
import * as M from '../math.js';
import { COMBAT } from '../config/combat.js';
import { ABILITIES } from '../config/abilities.js';
import { createInput, sanitizeInput } from './input.js';

const RAM = ABILITIES.nitroRam;
const TRAIL = ABILITIES.electricTrail;

/** Timed status effects, in seconds remaining. Owned by the combat and ability systems. */
export function createStatus() {
  return {
    slow: 0, scramble: 0, ram: 0, phase: 0, shield: 0, shieldHp: 0, protect: 0, trail: 0, trailDrop: 0,
  };
}

// Scratch vectors. The simulation is single threaded, so sharing them is safe.
const up = M.v3();
const fwd = M.v3();
const right = M.v3();
const fwdG = M.v3();
const rightG = M.v3();
const normal = M.v3();
const rel = M.v3();
const pointVel = M.v3();
const tmp = M.v3();
const tmp2 = M.v3();

/**
 * Arcade kart driven by four raycast suspension springs.
 *
 * Suspension is physical (impulses at each wheel), while acceleration, grip and
 * steering change velocities directly. That mix keeps the kart planted and
 * responsive without a fragile tyre model, and every number lives in the config.
 */
export class VehicleSim {
  constructor(sim, id, cfg, spawn) {
    this.sim = sim;
    this.id = id;
    this.cfg = cfg;
    this.spawn = spawn;
    this.input = createInput();
    this.mass = cfg.chassis.mass;
    // Down in the lava this step (set by the arena's hazards).
    this.inLava = false;

    const R = sim.R;
    this.body = sim.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setRotation(M.quatFromYaw(spawn.yaw))
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    this.collider = null;
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.rayFlags = R.QueryFilterFlags.EXCLUDE_SENSORS;
    this.build(cfg);

    this.prevPos = M.v3();
    this.prevRot = { x: 0, y: 0, z: 0, w: 1 };
    this.currPos = M.v3();
    this.currRot = { x: 0, y: 0, z: 0, w: 1 };
    this.preVel = M.v3();
    this.gateCooldowns = new Map();
    this.alive = true;
    this.phased = false;
    this.wheelRayGroups = WHEEL_RAY_GROUPS;
    this.fx = createStatus();
    // Per-kart offset so scrambled steering does not wobble in sync across karts.
    this.wobbleSeed = sim.vehicles.length * 1.7;
    this.resetState();
    this.resetCombat();
    this.snapshot(true);
  }

  /**
   * Chassis collider, mass, damping and wheels from a vehicle config. Called once by
   * the constructor, and by setConfig when a seat's kart changes class online.
   */
  build(cfg) {
    const R = this.sim.R;
    const ch = cfg.chassis;
    const [hx, hy, hz] = ch.halfExtents;
    const [sx, sy, sz] = ch.inertiaScale;
    const w = hx * 2;
    const h = hy * 2;
    const l = hz * 2;
    const m = ch.mass;
    const inertia = {
      x: (m / 12) * (h * h + l * l) * sx,
      y: (m / 12) * (w * w + l * l) * sy,
      z: (m / 12) * (w * w + h * h) * sz,
    };
    this.cfg = cfg;
    this.mass = m;
    const body = this.body;
    body.setLinearDamping(ch.linearDamping);
    body.setAngularDamping(ch.angularDamping);
    body.setGravityScale(ch.gravityScale ?? 1, true);

    const r = ch.roundness;
    this.collider = this.sim.world.createCollider(
      R.ColliderDesc.roundCuboid(hx - r, hy - r, hz - r, r)
        .setMassProperties(m, { x: 0, y: ch.centerOfMassY, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(ch.friction)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(ch.restitution)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Max)
        .setCollisionGroups(this.phased ? interactionGroups(GROUP.PHASED, PHASED_BODY_FILTER) : interactionGroups(GROUP.VEHICLE))
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold((m * 1.5) / SIM_DT),
      body,
    );
    this.sim.registerCollider(this.collider, { kind: 'vehicle', vehicle: this });

    const wc = cfg.wheels;
    this.wheels = [
      { id: 'fl', front: true, side: -1, mount: M.v3(-wc.x, wc.y, wc.zFront) },
      { id: 'fr', front: true, side: 1, mount: M.v3(wc.x, wc.y, wc.zFront) },
      { id: 'rl', front: false, side: -1, mount: M.v3(-wc.x, wc.y, wc.zRear) },
      { id: 'rr', front: false, side: 1, mount: M.v3(wc.x, wc.y, wc.zRear) },
    ].map((wheel) => ({
      ...wheel,
      grounded: false,
      compression: 0,
      springLength: cfg.suspension.restLength,
      force: 0,
      origin: M.v3(),
      contact: M.v3(),
      normal: M.v3(0, 1, 0),
    }));
  }

  /**
   * Switches the kart to another class: new chassis and handling, same body and id.
   * Health is capped at the new maximum. Nothing happens for the class it already has.
   */
  setConfig(cfg) {
    if (cfg === this.cfg) return;
    this.sim.unregisterCollider(this.collider);
    this.sim.world.removeCollider(this.collider, false);
    this.build(cfg);
    // Otherwise the body keeps the old collider's mass until the next step.
    this.body.recomputeMassPropertiesFromColliders();
    this.health = Math.min(this.health, this.maxHealth);
    this.nitro = Math.min(this.nitro, 1);
  }

  /** Full health for this kart's class. */
  get maxHealth() {
    return this.cfg.combat.health;
  }

  /** Health, energy and status effects back to their starting values. */
  resetCombat() {
    this.health = this.maxHealth;
    this.energy = COMBAT.energy.start;
    this.lastDamageTime = -Infinity;
    const fx = this.fx;
    for (const k of Object.keys(fx)) fx[k] = 0;
    this.setPhased(false);
  }

  /** Phase Shift: the kart only collides with the static arena while phased. */
  setPhased(on) {
    if (this.phased === on) return;
    this.phased = on;
    this.collider.setCollisionGroups(on ? interactionGroups(GROUP.PHASED, PHASED_BODY_FILTER) : interactionGroups(GROUP.VEHICLE));
    this.wheelRayGroups = on ? PHASED_WHEEL_RAY_GROUPS : WHEEL_RAY_GROUPS;
  }

  /** Takes the kart out of the world after it is destroyed. */
  disable() {
    this.alive = false;
    this.drifting = false;
    this.nitroActive = false;
    this.boostTimer = 0;
    this.comboCount = 0;
    this.comboPoints = 0;
    this.comboTimer = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.speed = 0;
    this.groundedWheels = 0;
    this.braking = false;
    this.setPhased(false);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setEnabled(false);
    M.copy(this.prevPos, this.currPos);
    Object.assign(this.prevRot, this.currRot);
  }

  /** Brings a destroyed kart back at a spawn point with fresh meters. */
  revive(spawn) {
    this.body.setEnabled(true);
    this.teleport({ x: spawn.x, y: spawn.y, z: spawn.z }, spawn.yaw);
    this.nitro = this.cfg.nitro.start;
    this.driftLock = false;
    this.alive = true;
  }

  resetState() {
    const cfg = this.cfg;
    this.steerSmooth = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.speed = 0;
    this.groundedWheels = 0;
    this.upDot = 1;
    this.airTime = 0;
    this.drifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftTime = 0;
    this.driftTier = 0;
    this.driftLock = false;
    this.comboCount = 0;
    this.comboPoints = 0;
    this.comboTimer = 0;
    this.totalDriftPoints = 0;
    this.nitro = cfg.nitro.start;
    this.nitroActive = false;
    this.boostTimer = 0;
    this.flipTimer = 0;
    this.recoverCooldown = 0;
    this.impactCooldown = 0;
    this.onPadId = null;
    this.braking = false;
    this.teleported = false;
    this.gateCooldowns.clear();
  }

  get boosting() {
    return this.nitroActive || this.boostTimer > 0 || this.fx.ram > 0;
  }

  /** Copies the body transform into curr (and prev when `both`). */
  snapshot(both) {
    const p = this.body.translation();
    const q = this.body.rotation();
    M.copy(this.currPos, p);
    this.currRot.x = q.x;
    this.currRot.y = q.y;
    this.currRot.z = q.z;
    this.currRot.w = q.w;
    if (both) {
      M.copy(this.prevPos, this.currPos);
      Object.assign(this.prevRot, this.currRot);
    }
  }

  preStep(dt, rawInput) {
    const cfg = this.cfg;
    const inp = sanitizeInput(rawInput, this.input);
    const body = this.body;

    M.copy(this.prevPos, this.currPos);
    Object.assign(this.prevRot, this.currRot);
    if (!this.alive) return;
    if (this.fx.scramble > 0) {
      // Magnetic Pulse: steering is mostly overridden by a wobble for a moment.
      const wobble = Math.sin(this.sim.time * 9 + this.wobbleSeed) * 0.75;
      inp.steer = M.clamp(inp.steer * 0.3 + wobble, -1, 1);
    }

    this.teleported = false;
    this.recoverCooldown = Math.max(0, this.recoverCooldown - dt);
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);

    const pos = body.translation();
    const rot = body.rotation();
    M.rotate(rot, LOCAL_UP, up);
    M.rotate(rot, LOCAL_FORWARD, fwd);
    M.rotate(rot, LOCAL_RIGHT, right);
    this.upDot = up.y;
    M.copy(this.preVel, body.linvel());

    if (pos.y < this.sim.arena.killY) {
      this.sim.onVehicleFell(this);
      return;
    }
    if (inp.recover && this.canManualRecover()) {
      this.recover('manual');
      return;
    }

    // Smooth digital steering so keyboard taps do not jerk the kart.
    const s = cfg.steering;
    const returning = Math.abs(inp.steer) < Math.abs(this.steerSmooth) || Math.sign(inp.steer) !== Math.sign(this.steerSmooth);
    this.steerSmooth = M.moveTowards(this.steerSmooth, inp.steer, (returning ? s.returnRate : s.inputRate) * dt);

    const grounded = this.updateSuspension(dt, pos, rot);
    const traction = Math.min(1, grounded / 2);
    if (grounded > 0) M.normalize(normal, normal);
    else M.copy(normal, up);

    // Landing
    if (grounded >= 2 && this.airTime > 0) {
      if (this.airTime >= cfg.air.minAirTimeForLanding) {
        this.sim.emit('landed', { vehicleId: this.id, airTime: this.airTime, clean: up.y > 0.85 });
      }
      this.airTime = 0;
    }

    const v = body.linvel();
    M.normalize(M.projectOnPlane(fwd, normal, fwdG), fwdG);
    M.cross(fwdG, normal, rightG);
    const vF = M.dot(v, fwdG);
    const vR = M.dot(v, rightG);
    this.forwardSpeed = vF;
    this.lateralSpeed = vR;

    // Nitro
    const n = cfg.nitro;
    if (inp.nitro && !this.nitroActive && this.nitro >= n.minToActivate) {
      this.nitroActive = true;
      this.sim.emit('nitroStart', { vehicleId: this.id });
    }
    if (!inp.nitro || this.nitro <= 0) this.nitroActive = false;

    this.updateDrift(dt, vF, grounded);

    if (grounded > 0) {
      let dvF = this.engineDelta(dt, vF, inp);

      // Sideways grip. Part of the lost sideways speed is redirected forward,
      // so drifts keep momentum instead of scrubbing it away.
      let gripRate = cfg.grip.lateral;
      let redirect = cfg.grip.redirect;
      if (this.drifting) {
        gripRate = cfg.drift.grip;
        redirect = cfg.drift.redirect;
      } else if (inp.handbrake) {
        gripRate = cfg.grip.handbrake;
      }
      const lost = vR * (1 - Math.exp(-gripRate * dt));
      if (vF > 1) {
        const cap = this.topSpeed();
        dvF += Math.min(Math.abs(lost) * redirect, Math.max(0, cap - (vF + dvF)));
      }

      M.addScaled(v, fwdG, dvF * traction, tmp);
      M.addScaled(tmp, rightG, -lost * traction, tmp);
      M.addScaled(tmp, normal, -cfg.grip.downforce * Math.abs(vF) * dt * traction, tmp);
      body.setLinvel(tmp, true);

      this.applySteering(dt, vF, traction);
    } else {
      this.applyAirControl(dt, v);
    }

    this.braking = (inp.throttle < -0.1 && vF > 0.5) || (inp.handbrake && !this.drifting && Math.abs(vF) > 0.5);
  }

  /** Casts the four suspension rays and applies spring impulses. Returns grounded wheel count. */
  updateSuspension(dt, pos, rot) {
    const cfg = this.cfg;
    const susp = cfg.suspension;
    const radius = cfg.wheels.radius;
    const maxDist = susp.restLength + radius;
    const body = this.body;
    const world = this.sim.world;
    const linvel = body.linvel();
    const angvel = body.angvel();
    const com = body.worldCom();
    const ray = this.ray;
    ray.dir.x = -up.x;
    ray.dir.y = -up.y;
    ray.dir.z = -up.z;

    let grounded = 0;
    M.set(normal, 0, 0, 0);
    for (const wheel of this.wheels) {
      M.rotate(rot, wheel.mount, wheel.origin);
      M.add(wheel.origin, pos, wheel.origin);
      ray.origin.x = wheel.origin.x;
      ray.origin.y = wheel.origin.y;
      ray.origin.z = wheel.origin.z;
      const hit = world.castRayAndGetNormal(ray, maxDist, true, this.rayFlags, this.wheelRayGroups, this.collider, body);
      if (hit) {
        const dist = hit.timeOfImpact;
        wheel.springLength = Math.max(0, dist - radius);
        wheel.compression = susp.restLength - wheel.springLength;
        M.sub(wheel.origin, com, rel);
        M.cross(angvel, rel, pointVel);
        M.add(pointVel, linvel, pointVel);
        const compressionSpeed = -M.dot(pointVel, up);
        wheel.force = M.clamp(susp.stiffness * wheel.compression + susp.damping * compressionSpeed, 0, susp.maxForce);
        wheel.grounded = true;
        M.addScaled(wheel.origin, ray.dir, dist, wheel.contact);
        M.copy(wheel.normal, hit.normal);
        M.add(normal, hit.normal, normal);
        grounded += 1;
      } else {
        wheel.grounded = false;
        wheel.force = 0;
        wheel.compression = 0;
        wheel.springLength = susp.restLength;
      }
    }
    for (const wheel of this.wheels) {
      if (!wheel.grounded) continue;
      M.scale(up, wheel.force * dt, tmp);
      body.applyImpulseAtPoint(tmp, wheel.origin, true);
    }
    this.groundedWheels = grounded;
    return grounded;
  }

  topSpeed() {
    const cfg = this.cfg;
    let top = cfg.engine.maxSpeed;
    if (this.nitroActive) top = Math.max(top, cfg.engine.maxSpeed * cfg.nitro.speedMultiplier);
    if (this.boostTimer > 0) top = Math.max(top, cfg.engine.maxSpeed * cfg.boost.speedMultiplier);
    if (this.fx.ram > 0) top = Math.max(top, cfg.engine.maxSpeed * RAM.speedMultiplier);
    if (this.fx.slow > 0) top *= TRAIL.slowFactor;
    return top;
  }

  /** Forward velocity change from throttle, brakes, boosts and drag for one step. */
  engineDelta(dt, vF, inp) {
    const cfg = this.cfg;
    const e = cfg.engine;
    const top = this.topSpeed();
    const thr = inp.throttle;
    let dv = 0;

    if (thr > 0.05) {
      if (vF < -0.5) {
        dv += Math.min(e.brake * thr * dt, -vF);
      } else {
        const x = M.clamp(vF / top, 0, 1);
        dv += e.accel * thr * Math.pow(1 - x, e.accelCurve) * dt;
      }
    } else if (thr < -0.05) {
      if (vF > 0.5) {
        dv -= Math.min(e.brake * -thr * dt, vF);
      } else if (vF > -e.reverseSpeed) {
        dv -= e.reverseAccel * -thr * (1 - M.clamp(-vF / e.reverseSpeed, 0, 1)) * dt;
      }
    } else {
      dv -= Math.sign(vF) * Math.min(Math.abs(vF), e.coastDrag * dt);
    }

    let extra = 0;
    if (this.nitroActive) extra = cfg.nitro.accel;
    if (this.boostTimer > 0) extra = Math.max(extra, cfg.boost.accel);
    if (this.fx.ram > 0) extra = Math.max(extra, RAM.accel);
    if (extra > 0 && vF > -1) dv += extra * (1 - M.clamp(vF / top, 0, 1)) * dt;

    if (vF > top) dv -= (vF - top) * e.overspeedDrag * dt;

    if (inp.handbrake && !this.drifting) {
      dv -= Math.sign(vF) * Math.min(Math.abs(vF + dv), e.handbrakeDecel * dt);
    }
    return dv;
  }

  applySteering(dt, vF, traction) {
    const cfg = this.cfg;
    const s = cfg.steering;
    const d = cfg.drift;
    const speedAbs = Math.abs(vF);
    let turn;
    if (this.drifting) {
      turn = this.driftDir * d.baseYawRate + this.steerSmooth * d.steerYawRate;
      turn *= M.clamp(speedAbs / (d.minSpeed * 1.4), 0.65, 1);
    } else {
      // Throttle lets a stalled kart pivot slowly, so it can steer away from a wall.
      const effective = Math.max(speedAbs, Math.abs(this.input.throttle) * s.stalledPivotSpeed);
      const factor = effective < s.fullAt
        ? effective / s.fullAt
        : M.lerp(1, s.highSpeedFactor, M.clamp((speedAbs - s.fullAt) / (cfg.engine.maxSpeed - s.fullAt), 0, 1));
      turn = this.steerSmooth * s.maxYawRate * factor * (vF < -0.5 ? -1 : 1);
    }
    // Positive yaw turns left, so a right turn is a negative yaw rate.
    const target = -turn;
    const w = this.body.angvel();
    const current = M.dot(w, normal);
    const k = (1 - Math.exp(-s.response * dt)) * traction;
    M.addScaled(w, normal, (target - current) * k, tmp);
    this.body.setAngvel(tmp, true);
  }

  applyAirControl(dt, v) {
    const cfg = this.cfg;
    const a = cfg.air;
    this.airTime += dt;
    const w = this.body.angvel();

    // Level the kart in the air: spring the up vector towards world up, damp tumbling.
    M.cross(up, WORLD_UP, tmp2);
    if (up.y < -0.2 && M.length(tmp2) < 0.3) M.copy(tmp2, fwd);
    const tilt = Math.exp(-a.angularDamping * dt);
    let wx = (w.x + tmp2.x * a.levelStrength * dt) * tilt;
    let wz = (w.z + tmp2.z * a.levelStrength * dt) * tilt;
    let wy = w.y + (-this.steerSmooth * a.yawControl - w.y) * (1 - Math.exp(-3 * dt));
    const mag = Math.sqrt(wx * wx + wy * wy + wz * wz);
    if (mag > a.maxAngularSpeed) {
      const f = a.maxAngularSpeed / mag;
      wx *= f;
      wy *= f;
      wz *= f;
    }
    this.body.setAngvel(M.set(tmp, wx, wy, wz), true);

    if (this.boosting) {
      const accel = (this.nitroActive ? cfg.nitro.accel : cfg.boost.accel) * cfg.engine.airThrust;
      this.body.setLinvel(M.addScaled(v, fwd, accel * dt, tmp), true);
    }
  }

  updateDrift(dt, vF, grounded) {
    const d = this.cfg.drift;
    const inp = this.input;
    if (!inp.handbrake) this.driftLock = false;

    if (!this.drifting) {
      if (inp.handbrake && !this.driftLock && grounded >= 2 && vF > d.minSpeed && Math.abs(inp.steer) >= d.minSteer) {
        this.drifting = true;
        this.driftDir = Math.sign(inp.steer);
        this.driftCharge = 0;
        this.driftTime = 0;
        this.driftTier = 0;
        this.sim.emit('driftStart', { vehicleId: this.id, dir: this.driftDir });
      }
    } else {
      if (grounded > 0) {
        const tightness = M.clamp(this.steerSmooth * this.driftDir, -1, 1);
        this.driftCharge += dt * (1 + 0.5 * tightness);
      }
      this.driftTime += dt;
      let tier = 0;
      while (tier < d.tierCharge.length && this.driftCharge >= d.tierCharge[tier]) tier += 1;
      if (tier > this.driftTier) {
        this.driftTier = tier;
        this.sim.emit('driftTier', { vehicleId: this.id, tier });
      }
      if (!inp.handbrake) {
        this.finishDrift(true);
      } else if (vF < d.minSpeed * 0.6 || this.airTime > d.maxAirTime) {
        this.finishDrift(false);
        this.driftLock = true;
      }
    }

    if (!this.drifting && this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.sim.emit('comboEnd', { vehicleId: this.id, count: this.comboCount, points: this.comboPoints });
        this.comboCount = 0;
        this.comboPoints = 0;
        this.comboTimer = 0;
      }
    }
  }

  finishDrift(released) {
    const d = this.cfg.drift;
    const tier = this.driftTier;
    this.drifting = false;
    if (released && tier > 0) {
      this.boostTimer = Math.max(this.boostTimer, d.tierBoostTime[tier - 1]);
      this.nitro = Math.min(1, this.nitro + d.tierNitro[tier - 1]);
      this.comboCount = this.comboTimer > 0 ? this.comboCount + 1 : 1;
      const multiplier = Math.min(d.comboMax, 1 + (this.comboCount - 1) * d.comboStep);
      const points = Math.round((d.tierPoints[tier - 1] + this.driftTime * 50) * multiplier);
      this.comboPoints += points;
      this.totalDriftPoints += points;
      this.comboTimer = d.comboWindow;
      this.sim.emit('driftEnd', {
        vehicleId: this.id, tier, points, combo: this.comboCount, multiplier, boost: d.tierBoostTime[tier - 1],
      });
    } else {
      this.sim.emit('driftEnd', { vehicleId: this.id, tier: 0, points: 0, combo: this.comboCount, multiplier: 1, boost: 0 });
    }
    this.driftCharge = 0;
    this.driftTier = 0;
    this.driftTime = 0;
  }

  /** A hard hit ends the drift and throws away the combo. */
  breakCombo(reason) {
    const hadCombo = this.drifting || this.comboCount > 0;
    const lost = this.comboPoints;
    this.drifting = false;
    this.driftCharge = 0;
    this.driftTier = 0;
    this.driftTime = 0;
    this.driftLock = true;
    this.comboCount = 0;
    this.comboPoints = 0;
    this.comboTimer = 0;
    if (hadCombo) this.sim.emit('comboBroken', { vehicleId: this.id, reason, lostPoints: lost });
  }

  /** Called by the simulation with contact force events involving this kart. */
  onImpact(forceMagnitude, dir, other) {
    const impactSpeed = (forceMagnitude * SIM_DT) / this.mass;
    if (impactSpeed < 1.5 || this.impactCooldown > 0) return;
    this.impactCooldown = this.cfg.impact.cooldown;
    const side = Math.abs(dir.y) < 0.65;

    // The force direction's sign is ambiguous; the hit is on the side we were moving towards.
    let hx = dir.x;
    let hz = dir.z;
    const hl = Math.hypot(hx, hz) || 1;
    hx /= hl;
    hz /= hl;
    if (hx * this.preVel.x + hz * this.preVel.z < 0) {
      hx = -hx;
      hz = -hz;
    }
    const p = this.body.translation();
    const point = side ? { x: p.x + hx * 1.1, y: p.y, z: p.z + hz * 1.1 } : { x: p.x, y: p.y - 0.5, z: p.z };
    const otherKind = other?.kind ?? 'unknown';
    this.sim.emit('impact', { vehicleId: this.id, speed: impactSpeed, side, point, otherKind });
    if (side && otherKind !== 'prop' && impactSpeed >= this.cfg.impact.breakDrift) this.breakCombo('wall');
  }

  postStep(dt) {
    const cfg = this.cfg;
    if (!this.alive) return;
    this.snapshot(false);
    const pos = this.currPos;
    // Planar speed: the solver leaves a small constant vertical velocity on a kart
    // resting on its springs, which would otherwise read as movement.
    const v = this.body.linvel();
    this.speed = Math.hypot(v.x, v.z);

    this.checkBoostPads(pos);
    this.checkGates(dt);

    if (this.nitroActive) {
      this.nitro -= cfg.nitro.drainPerSec * dt;
      if (this.nitro <= 0) {
        this.nitro = 0;
        this.nitroActive = false;
        this.sim.emit('nitroEmpty', { vehicleId: this.id });
      }
    } else {
      this.nitro = Math.min(1, this.nitro + cfg.nitro.regenPerSec * dt);
    }
    this.boostTimer = Math.max(0, this.boostTimer - dt);

    // Overturned and slow for a moment: put the kart back on its wheels.
    const r = cfg.recovery;
    M.rotate(this.currRot, LOCAL_UP, up);
    this.upDot = up.y;
    if (up.y < r.flipDot && this.speed < 3) this.flipTimer += dt;
    else this.flipTimer = 0;
    if (this.flipTimer > r.flipTime) this.recover('auto');
  }

  checkBoostPads(pos) {
    let onPad = null;
    if (this.groundedWheels > 0) {
      for (const pad of this.sim.arena.boostPads) {
        const [px, py, pz] = pad.pos;
        if (pos.y < py - 0.5 || pos.y > py + 2) continue;
        const local = M.rotateXZ(pos.x - px, pos.z - pz, -pad.yaw);
        if (Math.abs(local.x) <= pad.size[0] / 2 && Math.abs(local.z) <= pad.size[1] / 2) {
          onPad = pad;
          break;
        }
      }
    }
    if (onPad) {
      this.boostTimer = Math.max(this.boostTimer, onPad.duration);
      if (this.onPadId !== onPad.id) {
        const dx = -Math.sin(onPad.yaw);
        const dz = -Math.cos(onPad.yaw);
        const v = this.body.linvel();
        const along = v.x * dx + v.z * dz;
        const cap = this.cfg.engine.maxSpeed * this.cfg.boost.speedMultiplier;
        const kick = Math.max(0, Math.min(onPad.kick, cap - along));
        this.body.setLinvel({ x: v.x + dx * kick, y: v.y, z: v.z + dz * kick }, true);
        this.sim.emit('boostPad', { vehicleId: this.id, id: onPad.id });
      }
    }
    this.onPadId = onPad ? onPad.id : null;
  }

  checkGates(dt) {
    for (const [id, t] of this.gateCooldowns) {
      if (t - dt <= 0) this.gateCooldowns.delete(id);
      else this.gateCooldowns.set(id, t - dt);
    }
    const a = this.prevPos;
    const b = this.currPos;
    for (const gate of this.sim.arena.gates) {
      if (this.gateCooldowns.has(gate.id)) continue;
      const [cx, cy, cz] = gate.pos;
      const nx = -Math.sin(gate.yaw);
      const nz = -Math.cos(gate.yaw);
      const s0 = (a.x - cx) * nx + (a.z - cz) * nz;
      const s1 = (b.x - cx) * nx + (b.z - cz) * nz;
      if ((s0 < 0) === (s1 < 0)) continue;
      const t = s0 / (s0 - s1);
      const ix = a.x + (b.x - a.x) * t - cx;
      const iy = a.y + (b.y - a.y) * t - cy;
      const iz = a.z + (b.z - a.z) * t - cz;
      if (ix * ix + iy * iy + iz * iz > gate.radius * gate.radius) continue;
      this.gateCooldowns.set(gate.id, gate.cooldown);
      this.nitro = Math.min(1, this.nitro + gate.nitro);
      this.sim.emit('gate', { vehicleId: this.id, id: gate.id, nitro: gate.nitro });
    }
  }

  canManualRecover() {
    return this.alive && this.recoverCooldown <= 0 && (this.upDot < 0.6 || this.speed < this.cfg.recovery.manualMaxSpeed);
  }

  /** Puts the kart back on its wheels where it is, facing the way it was heading. */
  recover(reason) {
    const p = this.body.translation();
    M.rotate(this.body.rotation(), LOCAL_FORWARD, fwd);
    const yaw = Math.hypot(fwd.x, fwd.z) > 0.1 ? M.yawFromDirection(fwd.x, fwd.z) : this.spawn.yaw;
    this.teleport({ x: p.x, y: p.y + this.cfg.recovery.lift, z: p.z }, yaw);
    this.sim.emit('recovered', { vehicleId: this.id, reason });
  }

  respawn(spawn = this.spawn) {
    this.teleport({ x: spawn.x, y: spawn.y, z: spawn.z }, spawn.yaw);
    this.sim.emit('respawned', { vehicleId: this.id });
  }

  /** Full reset to a spawn point: transform, meters and combo. */
  reset(spawn = this.spawn) {
    this.teleport({ x: spawn.x, y: spawn.y, z: spawn.z }, spawn.yaw);
    this.resetState();
    this.teleported = true;
  }

  teleport(p, yaw) {
    const zero = { x: 0, y: 0, z: 0 };
    this.body.setTranslation(p, true);
    this.body.setRotation(M.quatFromYaw(yaw), true);
    this.body.setLinvel(zero, true);
    this.body.setAngvel(zero, true);
    this.drifting = false;
    this.driftCharge = 0;
    this.driftTier = 0;
    this.driftLock = true;
    this.nitroActive = false;
    this.boostTimer = 0;
    this.flipTimer = 0;
    this.airTime = 0;
    this.steerSmooth = 0;
    this.recoverCooldown = this.cfg.recovery.cooldown;
    this.teleported = true;
    this.snapshot(true);
  }
}
