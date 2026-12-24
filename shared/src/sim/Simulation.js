import { GRAVITY, SIM_DT, CAMERA_RAY_GROUPS } from '../constants.js';
import { getVehicleConfig } from '../config/vehicles.js';
import { seededRandom } from '../math.js';
import { ArenaPhysics } from '../physics/ArenaPhysics.js';
import { ArenaHazards } from '../physics/ArenaHazards.js';
import { loadRapier } from '../physics/rapier.js';
import { VehicleSim } from '../vehicle/VehicleSim.js';
import { CombatSystem } from '../combat/CombatSystem.js';
import { AbilitySystem } from '../combat/AbilitySystem.js';
import { PickupSystem } from '../combat/PickupSystem.js';

/**
 * One arena's physics world and game rules, stepped at a fixed rate.
 * Every step clears `events`, so read them right after calling step().
 *
 * Options
 * - seed:   seeds `rng`, the only source of randomness, so a match replays exactly.
 * - combat: karts take damage, are destroyed and respawn. Off for Free Drive.
 */
export class Simulation {
  static async create(arena, options) {
    const R = await loadRapier();
    return new Simulation(R, arena, options);
  }

  constructor(R, arena, options = {}) {
    this.R = R;
    this.arena = arena;
    this.options = { seed: 1, combat: false, ...options };
    this.rng = seededRandom(this.options.seed);
    // While locked (countdown, match over) karts get neutral input and abilities cannot fire.
    this.inputLocked = false;
    this.world = new R.World({ x: 0, y: GRAVITY, z: 0 });
    this.world.timestep = SIM_DT;
    this.eventQueue = new R.EventQueue(true);
    this.colliderOwners = new Map();
    this.events = [];
    this.vehicles = [];
    this.vehicleMap = new Map();
    this.time = 0;
    this.tick = 0;
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.rayNormal = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.arenaPhysics = new ArenaPhysics(this, arena);
    this.hazards = new ArenaHazards(this, arena);
    // One step before any kart exists puts the arena into the broad phase, so ray
    // queries (bot navigation) work immediately. Barrier blocks sleep and movers hold
    // their time-zero pose, so nothing moves.
    this.world.step();
    this.combat = new CombatSystem(this);
    this.abilities = new AbilitySystem(this);
    this.pickups = new PickupSystem(this);
  }

  registerCollider(collider, owner) {
    this.colliderOwners.set(collider.handle, owner);
  }

  unregisterCollider(collider) {
    this.colliderOwners.delete(collider.handle);
  }

  addVehicle(configOrId, spawnIndex = 0, id = `kart-${this.vehicles.length}`) {
    const cfg = typeof configOrId === 'string' ? getVehicleConfig(configOrId) : configOrId;
    const spawns = this.arena.spawns;
    if (this.vehicleMap.has(id)) throw new Error(`Duplicate vehicle id "${id}"`);
    const vehicle = new VehicleSim(this, id, cfg, spawns[spawnIndex % spawns.length]);
    this.vehicles.push(vehicle);
    this.vehicleMap.set(id, vehicle);
    this.abilities.initVehicle(vehicle);
    return vehicle;
  }

  vehicleById(id) {
    return this.vehicleMap.get(id) ?? null;
  }

  /**
   * Takes a kart out of play (an empty seat online): its body leaves the world and no
   * system sees it until activateVehicle brings it back. vehicleById still finds it.
   */
  deactivateVehicle(v) {
    const i = this.vehicles.indexOf(v);
    if (i < 0) return;
    v.disable();
    v.health = 0;
    this.vehicles.splice(i, 1);
    this.abilities.trails = this.abilities.trails.filter((s) => s.ownerId !== v.id);
  }

  /** Puts a kart taken out by deactivateVehicle back in play at a spawn point, fresh. */
  activateVehicle(v, spawn) {
    if (this.vehicles.includes(v)) return;
    this.vehicles.push(v);
    v.revive(spawn);
    v.resetState();
    v.teleported = true;
    v.resetCombat();
    this.abilities.initVehicle(v);
    const rec = this.combat.record(v);
    rec.damageBy.clear();
    rec.lastHitBy = null;
    rec.lastHitTime = -Infinity;
  }

  isActive(v) {
    return this.vehicles.includes(v);
  }

  onVehicleFell(vehicle) {
    this.combat.fellOut(vehicle);
  }

  emit(type, data) {
    this.events.push({ type, tick: this.tick, ...data });
  }

  /** Advances one fixed step. `inputs` maps vehicle id to that vehicle's input. */
  step(inputs) {
    this.events.length = 0;
    const dt = SIM_DT;
    const locked = this.inputLocked;
    this.arenaPhysics.preStep(this.time + dt);
    this.combat.preStep(dt);
    for (const v of this.vehicles) v.preStep(dt, locked || !inputs ? undefined : inputs[v.id]);
    this.abilities.preStep(dt);
    this.world.step(this.eventQueue);
    this.eventQueue.drainContactForceEvents((e) => this.onContactForce(e));
    this.time += dt;
    this.tick += 1;
    for (const v of this.vehicles) v.postStep(dt);
    this.abilities.postStep(dt);
    this.pickups.postStep();
    this.combat.postStep(dt);
    this.arenaPhysics.postStep(this.time);
    if (this.hazards.active) this.hazards.postStep(dt);
  }

  onContactForce(e) {
    const a = this.colliderOwners.get(e.collider1());
    const b = this.colliderOwners.get(e.collider2());
    if (!a?.vehicle && !b?.vehicle) return;
    const magnitude = e.totalForceMagnitude();
    const dir = e.maxForceDirection();
    if (a?.vehicle) a.vehicle.onImpact(magnitude, dir, b);
    if (b?.vehicle) b.vehicle.onImpact(magnitude, dir, a);
    this.combat.onContact(a, b, magnitude);
  }

  /** Distance to the first static or moving obstacle along a ray, or null. */
  castRay(origin, dir, maxDist, groups = CAMERA_RAY_GROUPS) {
    const ray = this.ray;
    ray.origin.x = origin.x;
    ray.origin.y = origin.y;
    ray.origin.z = origin.z;
    ray.dir.x = dir.x;
    ray.dir.y = dir.y;
    ray.dir.z = dir.z;
    const hit = this.world.castRay(ray, maxDist, true, this.R.QueryFilterFlags.EXCLUDE_SENSORS, groups);
    return hit ? hit.timeOfImpact : null;
  }

  /** Like castRay, but returns { toi, ny } (the hit normal's up component) or null. */
  castRayNormal(origin, dir, maxDist, groups = CAMERA_RAY_GROUPS) {
    const ray = this.rayNormal;
    ray.origin.x = origin.x;
    ray.origin.y = origin.y;
    ray.origin.z = origin.z;
    ray.dir.x = dir.x;
    ray.dir.y = dir.y;
    ray.dir.z = dir.z;
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, this.R.QueryFilterFlags.EXCLUDE_SENSORS, groups);
    return hit ? { toi: hit.timeOfImpact, ny: hit.normal.y } : null;
  }

  dispose() {
    this.eventQueue.free();
    this.world.free();
    this.vehicles.length = 0;
    this.vehicleMap.clear();
    this.colliderOwners.clear();
  }
}
