import {
  LOCAL_FORWARD, STATIC_RAY_GROUPS, GROUND_RAY_GROUPS, GROUP, ALL_GROUPS, interactionGroups,
} from '../constants.js';
import { ABILITIES, LOADOUT } from '../config/abilities.js';
import { BOT_DIFFICULTY, BOT_PERSONALITIES } from '../config/bots.js';
import { lavaZoneAt } from '../physics/ArenaHazards.js';
import { createInput } from '../vehicle/input.js';
import * as M from '../math.js';

const FEELER_GROUPS = interactionGroups(ALL_GROUPS, GROUP.STATIC | GROUP.MOVER | GROUP.PROP);
// Out of the lava, lift decks and tiles are walls too.
const ESCAPE_GROUPS = interactionGroups(ALL_GROUPS, GROUP.STATIC | GROUP.MOVER | GROUP.PLATFORM);
const fwd = M.v3();
const rayDir = M.v3();
const origin = M.v3();
const target = M.v3();
const DOWN = Object.freeze({ x: 0, y: -1, z: 0 });
// Floor lower than this over a lava zone counts as lava for the bots: the whole bank
// does, leaving a margin before the depth where a kart starts to burn.
const LAVA_FLOOR = -0.12;
const LAVA_LINE_STEP = 3;
const LAVA_CHASE_CHECK = 0.2;
// Headings tried, either side of the current one, when open lava lies ahead.
const LAVA_HEADINGS = [0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.45, -1.45];
// Where along the look distance the lava feelers sample (narrow channels slip between two).
const LAVA_LOOK = [0.15, 0.4, 0.7, 1];

const WAYPOINT_RADIUS = 5;
const ATTACK_RANGE = 30;
const HUNT_REPLAN = 1.0;
const ROAM_REPLAN = 4;

const planarDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Health as a percentage of the kart's class maximum (classes have 82 to 125).
const healthPct = (v) => (100 * v.health) / v.maxHealth;

/**
 * A bot driver. It only produces input, exactly like a player, so bots obey every
 * rule the player does and the same code can run on the server.
 *
 * Layers
 * - decide():   a state machine (roam, hunt, attack, flee) at the bot's reaction rate,
 *               choosing a target or a goal and the abilities to use.
 * - steer():    every step, follows the A* path (or chases the target) with pure
 *               pursuit, wall feelers, drifting and nitro.
 * - unstick():  backs out of walls and recovers when overturned.
 */
export class BotBrain {
  constructor(sim, vehicle, nav, { difficulty = 'normal', personality = 'hunter', seed = 1, squad = [] } = {}) {
    this.sim = sim;
    this.vehicle = vehicle;
    this.nav = nav;
    this.diff = BOT_DIFFICULTY[difficulty] || BOT_DIFFICULTY.normal;
    this.pers = BOT_PERSONALITIES[personality] || BOT_PERSONALITIES.hunter;
    this.rng = M.seededRandom(seed);
    this.squad = squad;
    this.input = createInput();
    this.state = 'roam';
    this.target = null;
    this.goal = null;
    this.path = null;
    this.pathIndex = 0;
    this.replanTimer = 0;
    this.decisionTimer = this.rng() * this.diff.reaction;
    this.noise = 0;
    this.wantNitro = false;
    this.mayDrift = false;
    this.stuckTimer = 0;
    this.reverseTimer = 0;
    this.reverseSteer = 0;
    this.stuckEvents = [];
    this.flipTimer = 0;
    this.lastAttacker = null;
    this.lastAttackerTime = -Infinity;
    this.losTimer = 0;
    this.lastSteer = 0;
    this.segFrom = { x: vehicle.currPos.x, y: vehicle.currPos.y, z: vehicle.currPos.z };
    this.smoothTimer = 0;
    this.progressBest = Infinity;
    this.progressTimer = 0;
    this.lineLateral = 0;
    this.lavaCheck = 0;
    this.lavaCaution = 0;
    this.order = null;
    // A kart the match director sent this bot after, and until when (sim time).
    this.focus = null;
    this.focusUntil = 0;
  }

  /** The director's order: go after this kart until the given sim time. */
  focusOn(kart, until) {
    this.focus = kart;
    this.focusUntil = until;
    this.decisionTimer = Math.min(this.decisionTimer, 0.1);
  }

  /** The focus target, while it is still worth chasing. */
  activeFocus() {
    const f = this.focus;
    if (!f) return null;
    if (!this.vehicle.alive || !f.alive || this.sim.time >= this.focusUntil) {
      this.focus = null;
      return null;
    }
    return f;
  }

  yaw() {
    M.rotate(this.vehicle.currRot, LOCAL_FORWARD, fwd);
    return M.yawFromDirection(fwd.x, fwd.z);
  }

  /** Static line of sight between two karts (or points), at kart height. */
  canSee(a, b) {
    M.set(origin, a.x, a.y + 0.6, a.z);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-3) return true;
    M.set(rayDir, dx / d, dy / d, dz / d);
    return this.sim.castRay(origin, rayDir, d, STATIC_RAY_GROUPS) === null;
  }

  /**
   * Lava at (x, z) with no bridge over it. Raised lifts and tiles count as a bridge only
   * with `platforms`: they are safe to drive on, but crossed along a planned path, not
   * cut across in a chase.
   */
  lavaAt(x, z, platforms = true) {
    const lava = this.sim.hazards.lava;
    if (!lava || !lavaZoneAt(lava, x, z)) return false;
    M.set(origin, x, 2, z);
    const toi = this.sim.castRay(origin, DOWN, 3.5, platforms ? GROUND_RAY_GROUPS : STATIC_RAY_GROUPS);
    return toi === null || 2 - toi < LAVA_FLOOR;
  }

  /** The straight line between two points runs over lava (lifts and tiles count as lava). */
  lavaBetween(a, b) {
    if (!this.sim.hazards.lava) return false;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const n = Math.floor(Math.hypot(dx, dz) / LAVA_LINE_STEP);
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      if (this.lavaAt(a.x + dx * t, a.z + dz * t, false)) return true;
    }
    return false;
  }

  /**
   * No lava along a heading, from just ahead of the bumper out to `look` metres. With
   * `walls`, no wall close ahead either: a way round the lava must not be into a rock.
   */
  clearHeading(p, yaw, look, walls = false) {
    const sx = -Math.sin(yaw);
    const sz = -Math.cos(yaw);
    for (const f of LAVA_LOOK) {
      const d = Math.max(2, look * f);
      if (this.lavaAt(p.x + sx * d, p.z + sz * d)) return false;
    }
    if (walls) {
      M.set(origin, p.x, p.y + 0.45, p.z);
      M.set(rayDir, sx, 0, sz);
      const hit = this.sim.castRayNormal(origin, rayDir, 4, ESCAPE_GROUPS);
      if (hit && hit.ny < 0.6) return false;
    }
    return true;
  }

  /** In the lava: the heading to solid ground nearest `want`, or null when none is near. */
  escapeHeading(p, want) {
    let best = null;
    let bestScore = Infinity;
    M.set(origin, p.x, p.y + 0.45, p.z);
    for (let i = 0; i < 12; i++) {
      const h = (i / 12) * Math.PI * 2;
      // A bank is a way out; a deck wall or a lift's side is not.
      M.set(rayDir, -Math.sin(h), 0, -Math.cos(h));
      const wall = this.sim.castRayNormal(origin, rayDir, 3, ESCAPE_GROUPS);
      if (wall && wall.ny < 0.6) continue;
      for (const d of [2.5, 4.5, 7]) {
        if (this.lavaAt(p.x - Math.sin(h) * d, p.z - Math.cos(h) * d)) continue;
        // Nearer ground first, then closer to the way we want to go.
        const score = d + Math.abs(M.wrapAngle(h - want)) * 1.5;
        if (score < bestScore) {
          best = h;
          bestScore = score;
        }
        break;
      }
    }
    return best;
  }

  /** Halfway through a jump, a ramp or a platform crossing: finish it before planning again. */
  committed() {
    const v = this.vehicle;
    if (!v.alive || !this.path || this.pathIndex >= this.path.length) return false;
    const step = this.path[this.pathIndex];
    if (step.kind !== 'jump' && step.kind !== 'ramp' && !step.via) return false;
    if (v.groundedWheels === 0) return true;
    const seg = this.segmentProgress(this.segFrom, step.node, v.currPos);
    return seg.t > 0.05 && seg.t < 1 && seg.lateral < 6;
  }

  /** Reads last step's events: who hit this bot. */
  observe() {
    const me = this.vehicle.id;
    for (const e of this.sim.events) {
      if (e.type === 'damage' && e.targetId === me && e.sourceId) {
        this.lastAttacker = e.sourceId;
        this.lastAttackerTime = this.sim.time;
      }
    }
  }

  think(dt) {
    const v = this.vehicle;
    const inp = this.input;
    inp.ability = false;
    inp.cycle = false;
    inp.recover = false;
    inp.slot = -1;
    if (!v.alive || this.sim.inputLocked) {
      inp.throttle = 0;
      inp.steer = 0;
      inp.handbrake = false;
      inp.nitro = false;
      this.stuckTimer = 0;
      this.reverseTimer = 0;
      if (!v.alive) {
        this.state = 'dead';
        this.path = null;
        this.target = null;
        this.goal = null;
        this.focus = null;
      }
      return inp;
    }
    if (this.state === 'dead') {
      this.state = 'roam';
      this.decisionTimer = 0;
    }
    this.observe();
    this.decisionTimer -= dt;
    this.replanTimer -= dt;
    if (this.decisionTimer <= 0) {
      this.decisionTimer = this.diff.reaction * (0.75 + 0.5 * this.rng());
      this.decide();
    }
    this.steer(dt);
    this.unstick(dt);
    return inp;
  }

  // ------------------------------------------------------------- decisions

  enemies() {
    return this.sim.vehicles.filter((o) => o !== this.vehicle && o.alive);
  }

  /** How many other bots already chase this kart. */
  engagedOn(kart) {
    let n = 0;
    for (const b of this.squad) if (b !== this && b.target === kart && (b.state === 'hunt' || b.state === 'attack')) n += 1;
    return n;
  }

  decide() {
    const v = this.vehicle;
    const sim = this.sim;
    const pers = this.pers;
    const diff = this.diff;
    const enemies = this.enemies();
    this.noise = (this.rng() * 2 - 1) * diff.steerNoise;
    this.mayDrift = this.rng() < diff.driftSkill;

    let nearest = null;
    let nearestDist = Infinity;
    for (const e of enemies) {
      const d = planarDist(e.currPos, v.currPos);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = e;
      }
    }

    if (this.order) {
      this.state = 'roam';
      this.target = null;
      if (planarDist(this.order, v.currPos) < WAYPOINT_RADIUS && Math.abs(this.order.y - (v.currPos.y - 0.7)) < 1.8) {
        this.order = null;
      } else {
        this.goal = this.order;
        if (!this.path || this.replanTimer <= 0) this.planTo(this.order, 6);
        return;
      }
    }

    // Flee when badly hurt and someone is close.
    if (healthPct(v) <= pers.fleeHealth && nearest && nearestDist < 26) {
      if (this.state !== 'flee' || !this.path || this.replanTimer <= 0) {
        this.state = 'flee';
        this.target = nearest;
        this.planFlee(nearest);
      }
      this.useAbilities(enemies);
      return;
    }

    const focus = this.activeFocus();
    let best = null;
    let bestScore = -Infinity;
    for (const e of enemies) {
      const d = planarDist(e.currPos, v.currPos);
      // The director's focus is always known, wherever it is.
      if (d > diff.awareness && e !== this.target && e !== focus) continue;
      // Never camp a kart that just respawned, and ignore karts that cannot be hurt.
      if (e.fx.protect > 0 || e.fx.phase > 0) continue;
      let score = 1 - Math.min(d, 100) / 100;
      score += pers.weakBias * (1 - e.health / e.maxHealth) * 0.6;
      if (this.lastAttacker === e.id && sim.time - this.lastAttackerTime < 5) score += 0.4;
      if (e === focus) {
        // A closer rival can still win the bot's attention for a moment.
        score += 0.8;
      } else {
        const engaged = this.engagedOn(e);
        if (engaged >= 2) score -= 0.7 * (engaged - 1);
      }
      if (e === this.target) score += 0.25;
      if (Math.abs(e.currPos.y - v.currPos.y) > 2.5) score -= 0.25;
      score *= 0.5 + pers.aggression;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }

    const needEnergy = v.energy < 40;
    const needAbility = v.loadout.slots.length < LOADOUT.slots;
    const collectUrge = pers.collect * ((needEnergy ? 0.6 : 0) + (needAbility ? 0.5 : 0));
    const threshold = 0.55 + collectUrge * 0.6 - (v.energy / 100) * 0.15;

    if (best && bestScore > threshold) {
      this.target = best;
      const d = planarDist(best.currPos, v.currPos);
      // Across open lava, a target is reached by the bridges: hunt it along a path.
      const visible = d < ATTACK_RANGE && this.canSee(v.currPos, best.currPos) && !this.lavaBetween(v.currPos, best.currPos);
      if (visible) {
        this.state = 'attack';
        this.losTimer = 0;
      } else if (this.state !== 'hunt' || this.replanTimer <= 0 || !this.path) {
        this.state = 'hunt';
        this.planTo(best.currPos, HUNT_REPLAN);
      }
    } else {
      if (this.state !== 'roam') this.goal = null;
      this.state = 'roam';
      this.target = null;
      if (!this.goal || this.goalReached() || this.replanTimer <= 0 || (this.goal.item && !this.goal.item.available)) {
        this.pickRoamGoal();
      }
    }
    this.wantNitro = this.rng() < diff.nitroUse;
    this.useAbilities(enemies);
  }

  /** Drive to a position, ignoring targets and pickups until it is reached. */
  orderTo(pos) {
    this.order = { x: pos.x, y: pos.y, z: pos.z, item: null };
    this.path = null;
    this.decisionTimer = 0;
  }

  goalReached() {
    const g = this.goal;
    return !g || planarDist(g, this.vehicle.currPos) < WAYPOINT_RADIUS;
  }

  pickRoamGoal() {
    const v = this.vehicle;
    const pers = this.pers;
    let best = null;
    let bestScore = 0;
    for (const item of this.sim.pickups.items) {
      if (!item.available) continue;
      let value;
      if (item.kind === 'pod') value = v.loadout.slots.length < LOADOUT.slots ? 2.2 : 0.3;
      else value = v.energy < 90 ? 1.2 * (1 - v.energy / 120) : 0;
      if (value <= 0) continue;
      const [x, y, z] = item.pos;
      const d = Math.hypot(x - v.currPos.x, z - v.currPos.z) + Math.abs(y - v.currPos.y) * 4;
      const score = (value * (0.4 + pers.collect)) / (d + 12) + this.rng() * 0.004;
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    if (best && bestScore > 0.012) {
      const [x, y, z] = best.pos;
      this.goal = { x, y: y - 1, z, item: best };
      this.planTo(this.goal, ROAM_REPLAN);
      return;
    }
    // Wander: stunt-loving bots head for jumps and ramps.
    const nodes = this.nav.nodes;
    let node = nodes[Math.floor(this.rng() * nodes.length)];
    if (this.rng() < this.pers.stunts) {
      const launch = nodes.filter((n) => this.nav.links[n.index].some((l) => l.kind === 'jump' || l.kind === 'ramp'));
      if (launch.length) node = launch[Math.floor(this.rng() * launch.length)];
    }
    this.goal = { x: node.x, y: node.y, z: node.z, item: null };
    this.planTo(this.goal, ROAM_REPLAN * 2);
  }

  planFlee(threat) {
    const v = this.vehicle;
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 10; i++) {
      const n = this.nav.nodes[Math.floor(this.rng() * this.nav.nodes.length)];
      const away = Math.hypot(n.x - threat.currPos.x, n.z - threat.currPos.z);
      const near = Math.hypot(n.x - v.currPos.x, n.z - v.currPos.z);
      const score = away - near * 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = n;
      }
    }
    this.goal = { x: best.x, y: best.y, z: best.z, item: null };
    this.planTo(this.goal, 2.5);
  }

  planTo(pos, replan) {
    if (this.committed()) {
      this.replanTimer = Math.min(replan, 0.3);
      return;
    }
    const nav = this.nav;
    const from = nav.nearest(this.vehicle.currPos);
    const to = nav.nearest({ x: pos.x, y: pos.y + 0.7, z: pos.z });
    this.replanTimer = replan;
    if (!from || !to) {
      this.path = null;
      return;
    }
    this.path = nav.findPath(from.index, to.index);
    this.pathIndex = 0;
    const p = this.vehicle.currPos;
    this.segFrom = { x: p.x, y: p.y - 0.7, z: p.z };
    this.progressBest = Infinity;
    this.progressTimer = 0;
    this.smoothTimer = 0;
    // Skip a first waypoint that is behind us when the second one is closer.
    if (this.path && this.path.length > 1) {
      const p = this.vehicle.currPos;
      const a = this.path[0].node;
      const b = this.path[1].node;
      if (this.path[1].kind === 'walk' && Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(b.x - a.x, b.z - a.z)) this.pathIndex = 1;
    }
  }

  // ------------------------------------------------------------- abilities

  useAbilities(enemies) {
    const v = this.vehicle;
    if (this.rng() > this.diff.abilityChance) return;
    const sim = this.sim;
    const combat = sim.combat;
    const yaw = this.yaw();
    const ctx = {
      near8: 0, near11: 0, near14: 0, behind: Infinity, incoming: Infinity, targetDist: Infinity, targetAngle: Math.PI, los: false,
    };
    for (const e of enemies) {
      if (combat.isImmune(e)) continue;
      const d = planarDist(e.currPos, v.currPos);
      if (Math.abs(e.currPos.y - v.currPos.y) > 3.5) continue;
      if (d < 8) ctx.near8 += 1;
      if (d < 11) ctx.near11 += 1;
      if (d < 14) ctx.near14 += 1;
      const ang = Math.abs(M.wrapAngle(M.yawFromDirection(e.currPos.x - v.currPos.x, e.currPos.z - v.currPos.z) - yaw));
      if (ang > 2.2 && d < 18) ctx.behind = Math.min(ctx.behind, d);
    }
    for (const orb of sim.abilities.orbs) {
      if (orb.ownerId === v.id) continue;
      const dx = v.currPos.x - orb.pos.x;
      const dz = v.currPos.z - orb.pos.z;
      const d = Math.hypot(dx, dz);
      const s = Math.hypot(orb.vel.x, orb.vel.z) || 1;
      if (d < 16 && (dx * orb.vel.x + dz * orb.vel.z) / (d * s) > 0.8) ctx.incoming = Math.min(ctx.incoming, d);
    }
    const t = this.target;
    if (t && t.alive && !combat.isImmune(t)) {
      ctx.targetDist = planarDist(t.currPos, v.currPos);
      ctx.targetAngle = Math.abs(M.wrapAngle(M.yawFromDirection(t.currPos.x - v.currPos.x, t.currPos.z - v.currPos.z) - yaw));
      ctx.los = ctx.targetDist < 45 && this.canSee(v.currPos, t.currPos);
    }

    const lo = v.loadout;
    // Defensive choices first, so a bot under fire protects itself before attacking;
    // the orb, whose chance comes up most often, is the last resort.
    const rank = (id) => (ABILITIES[id].offensive ? 1 : 0) + (id === 'plasmaOrb' ? 1 : 0);
    const order = lo.slots.map((id, slot) => ({ id, slot })).sort((a, b) => rank(a.id) - rank(b.id));
    for (const { id, slot } of order) {
      const a = ABILITIES[id];
      if ((lo.cooldowns[id] || 0) > 0 || v.energy < a.cost) continue;
      if (a.offensive && v.phased) continue;
      if (this.shouldUse(id, ctx)) {
        this.input.slot = slot;
        this.input.ability = true;
        return;
      }
    }
  }

  shouldUse(id, c) {
    const v = this.vehicle;
    const aim = 0.22 + this.diff.aimError;
    const fleeing = this.state === 'flee';
    switch (id) {
      case 'plasmaOrb':
        return c.los && c.targetDist < 38 && c.targetAngle < aim;
      case 'shockwave':
        return c.near8 >= 1 || c.near11 >= 2;
      case 'magneticPulse':
        return !fleeing && c.targetDist > 4 && c.targetDist < 14 && c.targetAngle < 1.4;
      case 'gravityFlip':
        return c.near8 >= 1 || (c.targetDist < 10 && c.los);
      case 'nitroRam':
        return !fleeing && c.los && c.targetAngle < 0.25 + this.diff.aimError * 0.5 && c.targetDist > 7 && c.targetDist < 30;
      case 'electricTrail':
        return c.behind < 20 || (fleeing && c.near14 >= 1);
      case 'phaseShift':
        return c.incoming < 7 || (healthPct(v) < 35 && c.near11 >= 1);
      case 'energyShield':
        return c.incoming < 14 || (healthPct(v) < 60 && c.near8 >= 1) || (fleeing && c.near14 >= 1);
      default:
        return false;
    }
  }

  // --------------------------------------------------------------- driving

  currentAim(out) {
    const v = this.vehicle;
    const p = v.currPos;
    if (this.state === 'attack' && this.target && this.target.alive) {
      const t = this.target;
      const d = planarDist(t.currPos, p);
      const vel = t.body.linvel();
      const lead = M.clamp(d / Math.max(12, v.speed + 6), 0, 1.2) * this.diff.lead;
      M.set(out, t.currPos.x + vel.x * lead, t.currPos.y, t.currPos.z + vel.z * lead);
      this.lavaCheck -= 1 / 60;
      let across = false;
      if (this.lavaCheck <= 0) {
        this.lavaCheck = LAVA_CHASE_CHECK;
        across = this.lavaBetween(p, t.currPos);
      }
      if (d > ATTACK_RANGE * 1.3 || across) {
        this.state = 'hunt';
        this.path = null;
        this.replanTimer = 0;
        if (across) this.planTo(t.currPos, HUNT_REPLAN);
      }
      if (this.state === 'attack') return 'chase';
    }
    if (this.path && this.pathIndex < this.path.length) {
      // Advance past reached waypoints, and past ones we drove beyond on the right level.
      while (this.pathIndex < this.path.length) {
        const n = this.path[this.pathIndex].node;
        const a = this.segmentStart();
        const d = Math.hypot(n.x - p.x, n.z - p.z);
        const levelOk = Math.abs(n.y - (p.y - 0.7)) < 1.8;
        const seg = this.segmentProgress(a, n, p);
        if (levelOk && (d < WAYPOINT_RADIUS || (seg.t > 1 && seg.lateral < 7))) {
          this.segFrom = n;
          this.pathIndex += 1;
          this.progressBest = Infinity;
          continue;
        }
        break;
      }
      this.smoothPath(1 / 60);
      if (this.pathIndex < this.path.length) {
        const step = this.path[this.pathIndex];
        const n = step.node;
        const a = this.segmentStart();
        // A lift about to sink or a bridge that lost tiles: find another way unless already on it.
        if (step.via && !this.nav.passable(step.via) && this.segmentProgress(a, n, p).t < 0.15) {
          this.path = null;
          this.replanTimer = 0;
          this.decisionTimer = Math.min(this.decisionTimer, 0.1);
          M.set(out, n.x, n.y, n.z);
          return 'walk';
        }
        // Pure pursuit along the segment: aim a little ahead of our projection on it,
        // so the kart lines up with ramps and jumps instead of cutting the corner.
        const seg = this.segmentProgress(a, n, p);
        if (seg.len > 2) {
          const look = 4 + v.speed * 0.3;
          const tt = M.clamp(seg.t + look / seg.len, 0, 1);
          M.set(out, a.x + (n.x - a.x) * tt, n.y, a.z + (n.z - a.z) * tt);
        } else {
          M.set(out, n.x, n.y, n.z);
        }
        this.lineLateral = seg.lateral;
        return step.kind;
      }
    }
    if (this.state === 'hunt' && this.target && this.target.alive) {
      // No path yet: head for the target only if no lava lies between.
      if (!this.vehicle.inLava && this.lavaBetween(p, this.target.currPos)) {
        if (this.replanTimer <= 0) this.planTo(this.target.currPos, HUNT_REPLAN);
        M.rotate(v.currRot, LOCAL_FORWARD, fwd);
        M.set(out, p.x + fwd.x * 10, p.y, p.z + fwd.z * 10);
        return 'walk';
      }
      M.copy(out, this.target.currPos);
      return 'chase';
    }
    if (this.goal) {
      M.set(out, this.goal.x, this.goal.y, this.goal.z);
      return 'walk';
    }
    M.rotate(v.currRot, LOCAL_FORWARD, fwd);
    M.set(out, p.x + fwd.x * 20, p.y, p.z + fwd.z * 20);
    return 'walk';
  }

  segmentStart() {
    return this.segFrom;
  }

  /** String pulling: skip a walk waypoint when the one after it is in plain view. */
  smoothPath(dt) {
    this.smoothTimer -= dt;
    if (this.smoothTimer > 0 || !this.path) return;
    this.smoothTimer = 0.25;
    const i = this.pathIndex;
    if (i + 1 >= this.path.length) return;
    const cur = this.path[i];
    const next = this.path[i + 1];
    if (cur.kind !== 'walk' || next.kind !== 'walk') return;
    // Lifts and crumbling bridges are driven end to end: never cut onto or off them.
    if (cur.via || next.via) return;
    const p = this.vehicle.currPos;
    const from = { x: p.x, y: p.y - 0.7, z: p.z };
    if (Math.abs(next.node.y - from.y) > 1 || Math.abs(cur.node.y - from.y) > 1) return;
    if (this.nav.crossesHazard(from, next.node) || !this.nav.corridorClear(from, next.node)) return;
    if (this.lavaBetween(from, next.node)) return;
    this.segFrom = from;
    this.pathIndex += 1;
    this.progressBest = Infinity;
  }

  /** Projection of p on segment a-b: parameter t, lateral distance and segment length. */
  segmentProgress(a, b, p) {
    const sx = b.x - a.x;
    const sz = b.z - a.z;
    const len = Math.hypot(sx, sz);
    if (len < 1e-3) return { t: 1, lateral: Math.hypot(p.x - b.x, p.z - b.z), len };
    const t = ((p.x - a.x) * sx + (p.z - a.z) * sz) / (len * len);
    const lateral = Math.abs((p.x - a.x) * sz - (p.z - a.z) * sx) / len;
    return { t, lateral, len };
  }

  /** No progress towards the current waypoint for a while: plan again from here. */
  watchProgress(dt, dist, kind) {
    if (kind === 'chase' || !this.path) {
      this.progressTimer = 0;
      return;
    }
    if (dist < this.progressBest - 2) {
      this.progressBest = dist;
      this.progressTimer = 0;
      return;
    }
    this.progressTimer += dt;
    if (this.progressTimer > 3.5) {
      this.progressTimer = 0;
      this.progressBest = Infinity;
      this.path = null;
      this.goal = this.state === 'roam' ? null : this.goal;
      this.replanTimer = 0;
      this.decisionTimer = 0;
    }
  }

  steer(dt) {
    const v = this.vehicle;
    const inp = this.input;
    const diff = this.diff;
    const p = v.currPos;
    const kind = this.currentAim(target);
    const yaw = this.yaw();
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const dist = Math.hypot(dx, dz);
    const err = dist > 0.5 ? M.wrapAngle(M.yawFromDirection(dx, dz) - yaw) : 0;
    const absErr = Math.abs(err);

    const n = this.path && this.pathIndex < this.path.length ? this.path[this.pathIndex].node : null;
    this.watchProgress(dt, n ? Math.hypot(n.x - p.x, n.z - p.z) : dist, kind);

    let steer = M.clamp(-err * diff.steerGain, -1, 1) + this.noise;
    let throttle = diff.throttle;
    const launch = kind === 'jump' || kind === 'ramp';
    // Corner speed: the further off line, the slower; brake when well above it.
    // When chasing, only ease off for very sharp turns: closing speed is what hurts.
    if (kind === 'chase') {
      if (absErr > 1.4 && v.speed > 15) throttle = 0.3;
    } else {
      const cornerSpeed = absErr < 0.25 ? Infinity : Math.max(7, 26 - (absErr - 0.25) * 20);
      if (!v.drifting && v.speed > cornerSpeed + 3) throttle = -0.6;
      else if (!v.drifting && v.speed > cornerSpeed) throttle = 0.2;
    }
    if (launch) {
      // Line up first, then commit at full throttle.
      throttle = absErr > 0.7 && v.speed > 11 ? -0.6 : 1;
    }
    const corner = this.cornerAhead(kind);
    if (corner.brake) throttle = Math.min(throttle, -0.7);

    // Wall feelers: steer towards the side with more room.
    if (v.groundedWheels > 0) {
      const len = 6 + v.speed * 0.45;
      const c = this.feel(p, yaw, len);
      const l = this.feel(p, yaw + 0.55, len * 0.7);
      const r = this.feel(p, yaw - 0.55, len * 0.7);
      if (c < len && !(kind === 'chase' && dist < c)) {
        const urgency = 1 - c / len;
        steer += (r >= l ? 1 : -1) * urgency * 1.8;
        // Too fast to steer around it in time: brake.
        if (c < Math.max(4, v.speed * 0.45) && v.speed > 10) throttle = -0.5;
      }
      if (l < 2.6) steer += 0.6 * (1 - l / 2.6);
      if (r < 2.6) steer -= 0.6 * (1 - r / 2.6);
      // Lava feelers: with open lava ahead, or where a slide is carrying the kart, take the
      // clear heading nearest the one wanted (jumps over the lava are meant). On a lift or
      // a tile bridge, that is along it. They look about as far as the kart needs to stop.
      if (!launch && !v.inLava && this.sim.hazards.lava) {
        const vel = v.body.linvel();
        const sp = Math.hypot(vel.x, vel.z);
        const look = 3 + sp * 0.3 + (sp * sp) / 60;
        let blocked = !this.clearHeading(p, yaw, look);
        if (!blocked && sp > 8) {
          const slide = M.yawFromDirection(vel.x, vel.z);
          if (Math.abs(M.wrapAngle(slide - yaw)) > 0.3) blocked = !this.clearHeading(p, slide, look);
        }
        if (blocked) {
          this.lavaCaution = 0.8;
          const want = yaw + err;
          let best = null;
          if (this.clearHeading(p, want, look, true)) {
            best = want;
          } else {
            let bestOff = Infinity;
            for (const off of LAVA_HEADINGS) {
              const h = yaw + off;
              const away = Math.abs(M.wrapAngle(h - want));
              if (away < bestOff && this.clearHeading(p, h, look, true)) {
                best = h;
                bestOff = away;
              }
            }
          }
          if (best === null) {
            // Lava all round the front: brake, then back away if the way behind is clear.
            if (sp > 4) throttle = -0.9;
            else if (this.clearHeading(p, yaw + Math.PI, 4)) {
              throttle = -0.7;
              steer = err >= 0 ? 1 : -1;
            } else throttle = 0.3;
          } else {
            steer = M.clamp(-M.wrapAngle(best - yaw) * 2.5, -1, 1);
            throttle = Math.min(throttle, sp > 14 ? -0.7 : sp > 9 ? 0 : 0.5);
          }
        }
      }
    } else {
      steer *= 0.3;
    }
    // In the lava: full throttle for the nearest way out, the path's way if it has one.
    if (v.inLava) {
      const out = this.escapeHeading(p, yaw + err);
      if (out !== null) steer = M.clamp(-M.wrapAngle(out - yaw) * 2.5, -1, 1);
      throttle = 1;
    }
    steer = M.clamp(steer, -1, 1);
    this.lavaCaution = Math.max(0, this.lavaCaution - dt);
    const careful = this.lavaCaution > 0;

    // Drift through medium-sharp turns at speed; release once lined up. Not by the lava.
    let handbrake = false;
    if (this.mayDrift && !careful && v.groundedWheels >= 2 && !launch && !corner.launchNext) {
      if (v.drifting) handbrake = absErr > 0.18 && v.speed > 8;
      else handbrake = v.speed > 14 && absErr > 0.5 && absErr < 1.6 && kind !== 'jump';
    }

    let nitro = false;
    if (this.wantNitro && !careful && absErr < 0.2 && v.nitro > 0.25 && !v.drifting && !corner.brake) {
      if (launch) nitro = this.lineLateral < 2;
      else if (kind === 'chase') nitro = dist > 10 && dist < 40;
      else nitro = dist > 22 || this.state === 'flee';
    }

    inp.steer = steer;
    inp.throttle = throttle;
    inp.handbrake = handbrake;
    inp.nitro = nitro;
    this.lastSteer = steer;
  }

  /**
   * Looks at the turn at the end of the current path segment and brakes early enough
   * to make it; ramps and jumps must be entered slowly and lined up.
   */
  cornerAhead(kind) {
    const out = { brake: false, launchNext: false };
    const path = this.path;
    if (kind === 'chase' || !path || this.pathIndex >= path.length) return out;
    const v = this.vehicle;
    const p = v.currPos;
    const cur = path[this.pathIndex].node;
    const next = path[this.pathIndex + 1];
    if (!next) return out;
    const a = this.segFrom;
    const inYaw = M.yawFromDirection(cur.x - a.x, cur.z - a.z);
    const outYaw = M.yawFromDirection(next.node.x - cur.x, next.node.z - cur.z);
    const turn = Math.abs(M.wrapAngle(outYaw - inYaw));
    const launchNext = next.kind === 'ramp' || next.kind === 'jump';
    out.launchNext = launchNext;
    let target = Math.max(7, 30 - turn * 16);
    if (launchNext && turn > 0.3) target = Math.min(target, 11);
    // Onto a lift or a tile bridge over the lava: slow and straight.
    if (next.via) target = Math.min(target, turn > 0.3 ? 9 : 14);
    if (v.speed <= target) return out;
    const d = Math.hypot(cur.x - p.x, cur.z - p.z);
    const brakeDist = (v.speed * v.speed - target * target) / (2 * 18);
    out.brake = d < brakeDist + 5;
    return out;
  }

  /** Distance to the nearest wall-like obstacle along a yaw, ignoring drivable slopes. */
  feel(p, yaw, len) {
    M.set(origin, p.x, p.y + 0.45, p.z);
    M.set(rayDir, -Math.sin(yaw), 0, -Math.cos(yaw));
    const hit = this.sim.castRayNormal(origin, rayDir, len, FEELER_GROUPS);
    if (!hit || hit.ny > 0.6) return len;
    return hit.toi;
  }

  unstick(dt) {
    const v = this.vehicle;
    const inp = this.input;
    const sim = this.sim;

    if (v.upDot < 0.4) {
      this.flipTimer += dt;
      if (this.flipTimer > 0.6 && v.canManualRecover()) {
        inp.recover = true;
        this.flipTimer = 0;
      }
    } else {
      this.flipTimer = 0;
    }

    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      // Stop backing up at the brink of the lava (unless already down the bank).
      if (!this.lavaAt(v.currPos.x, v.currPos.z) && !this.clearHeading(v.currPos, this.yaw() + Math.PI, 2.5)) this.reverseTimer = 0;
      inp.throttle = -1;
      inp.steer = this.reverseSteer;
      inp.handbrake = false;
      inp.nitro = false;
      return;
    }
    if (inp.throttle > 0.4 && v.speed < 1.5 && v.groundedWheels > 0) this.stuckTimer += dt;
    else this.stuckTimer = Math.max(0, this.stuckTimer - dt);
    if (this.stuckTimer > 1.1) {
      this.stuckTimer = 0;
      // With lava close behind, back off only a little.
      const lavaBehind = !this.lavaAt(v.currPos.x, v.currPos.z) && !this.clearHeading(v.currPos, this.yaw() + Math.PI, 4);
      this.reverseTimer = lavaBehind ? 0.4 : 0.8 + this.rng() * 0.5;
      // Reversing swings the nose the other way, so counter-steer to face the goal afterwards.
      this.reverseSteer = this.lastSteer >= 0 ? -1 : 1;
      this.stuckEvents.push(sim.time);
      while (this.stuckEvents.length && sim.time - this.stuckEvents[0] > 10) this.stuckEvents.shift();
      if (this.stuckEvents.length >= 3) {
        // Still wedged after several tries: pick a fresh goal.
        this.stuckEvents.length = 0;
        this.goal = null;
        this.path = null;
        this.replanTimer = 0;
      }
    }
  }
}
