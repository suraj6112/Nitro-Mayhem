import { GROUP, SIM_DT, interactionGroups } from '../constants.js';
import { quatFromYaw, rotateXZ } from '../math.js';

const smooth = (s) => (s <= 0 ? 0 : s >= 1 ? 1 : s * s * (3 - 2 * s));

/**
 * Where a lift bridge is in its cycle at time t: state ('up', 'sinking', 'down',
 * 'rising'), how long until the state changes, and level (1 up, 0 down).
 */
export function liftState(def, t) {
  const period = def.up + def.move * 2 + def.down;
  let u = ((t / period + def.phase) % 1) * period;
  if (u < 0) u += period;
  if (u < def.up) return { state: 'up', left: def.up - u, level: 1 };
  u -= def.up;
  if (u < def.move) return { state: 'sinking', left: def.move - u, level: 1 - smooth(u / def.move) };
  u -= def.move;
  if (u < def.down) return { state: 'down', left: def.down - u, level: 0 };
  u -= def.down;
  return { state: 'rising', left: def.move - u, level: smooth(u / def.move) };
}

/** Six corners of a ramp wedge. The ramp climbs towards local -Z. */
export function wedgePoints(w, h, l) {
  const hw = w / 2;
  const hl = l / 2;
  return new Float32Array([
    -hw, 0, hl, hw, 0, hl,
    -hw, 0, -hl, hw, 0, -hl,
    -hw, h, -hl, hw, h, -hl,
  ]);
}

/** Pose of a moving obstacle at a given simulation time. Pure, so clients can render any time. */
export function moverPose(def, t, out = { x: 0, y: 0, z: 0, yaw: 0 }) {
  if (def.type === 'slider') {
    const s = Math.sin((2 * Math.PI * t) / def.period + def.phase) * def.amplitude;
    out.x = def.pos[0] + def.axis[0] * s;
    out.y = def.pos[1] + def.axis[1] * s;
    out.z = def.pos[2] + def.axis[2] * s;
    out.yaw = def.yaw || 0;
  } else if (def.type === 'sweeper') {
    out.x = def.pivot[0];
    out.y = def.pivot[1];
    out.z = def.pivot[2];
    out.yaw = def.phase + def.angularSpeed * t;
  } else if (def.type === 'lift') {
    out.x = def.pos[0];
    out.y = def.pos[1] - def.drop * (1 - liftState(def, t).level);
    out.z = def.pos[2];
    out.yaw = def.yaw || 0;
  }
  return out;
}

/** Height offset of a crumbling tile in its state (0 in place, -drop fully down). */
export function tileOffset(crumbler, tile) {
  if (tile.state === 'falling') return -crumbler.drop * smooth(tile.timer / crumbler.fall);
  if (tile.state === 'gone') return -crumbler.drop;
  if (tile.state === 'rising') return -crumbler.drop * (1 - smooth(tile.timer / crumbler.rise));
  return 0;
}

export const TILE_STATES = Object.freeze(['intact', 'cracking', 'falling', 'gone', 'rising']);

/** Local home positions of every block in a destructible barrier. */
export function barrierBlockLayout(def) {
  const [bw, bh] = def.block;
  const blocks = [];
  for (let row = 0; row < def.rows; row++) {
    for (let col = 0; col < def.cols; col++) {
      const localX = (col - (def.cols - 1) / 2) * bw;
      const p = rotateXZ(localX, 0, def.yaw);
      blocks.push({ x: def.pos[0] + p.x, y: def.pos[1] + bh / 2 + row * (bh + 0.01), z: def.pos[2] + p.z });
    }
  }
  return blocks;
}

const DISPLACED_SQ = 0.5 * 0.5;
const RESET_CLEAR_RADIUS_SQ = 10 * 10;

/**
 * Builds and updates every collider of an arena: static pieces, moving obstacles,
 * lift bridges, crumbling tiles and barriers.
 */
export class ArenaPhysics {
  constructor(sim, arena) {
    this.sim = sim;
    this.arena = arena;
    this.movers = arena.movers.map((def) => this.createMover(def));
    this.moverById = new Map(this.movers.map((m) => [m.def.id, m]));
    this.barriers = arena.barriers.map((def) => this.createBarrier(def));
    this.crumblers = (arena.crumblers || []).map((def) => this.createCrumbler(def));
    this.crumblerById = new Map(this.crumblers.map((c) => [c.def.id, c]));
    for (const piece of arena.staticPieces) this.createStatic(piece);
  }

  createStatic(piece) {
    const { R, world } = this.sim;
    let desc;
    if (piece.type === 'box') {
      const [w, h, l] = piece.size;
      desc = R.ColliderDesc.cuboid(w / 2, h / 2, l / 2);
    } else if (piece.type === 'ramp') {
      desc = R.ColliderDesc.convexHull(wedgePoints(...piece.size));
    } else if (piece.type === 'cylinder') {
      desc = R.ColliderDesc.cylinder(piece.height / 2, piece.radius);
    } else {
      throw new Error(`Unknown arena piece type "${piece.type}"`);
    }
    const [x, y, z] = piece.pos;
    desc
      .setTranslation(x, y, z)
      .setRotation(quatFromYaw(piece.yaw || 0))
      .setFriction(0.7)
      .setRestitution(0.1)
      .setCollisionGroups(interactionGroups(GROUP.STATIC));
    const collider = world.createCollider(desc);
    this.sim.registerCollider(collider, { kind: 'static', id: piece.id, style: piece.style });
    return collider;
  }

  createMover(def) {
    const { R, world } = this.sim;
    const pose = moverPose(def, 0);
    const body = world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(pose.x, pose.y, pose.z).setRotation(quatFromYaw(pose.yaw)),
    );
    let desc;
    if (def.type === 'slider' || def.type === 'lift') {
      const [w, h, l] = def.size;
      desc = R.ColliderDesc.cuboid(w / 2, h / 2, l / 2);
    } else {
      desc = R.ColliderDesc.cuboid(def.armLength / 2, def.armHeight / 2, def.armThickness / 2);
    }
    // A lift is a floor that moves, not a hazard: it grips like the ground and hurts nobody.
    const platform = def.type === 'lift';
    if (platform) desc.setFriction(0.7).setRestitution(0.1).setCollisionGroups(interactionGroups(GROUP.PLATFORM));
    else desc.setFriction(0.3).setRestitution(0.35).setCollisionGroups(interactionGroups(GROUP.MOVER));
    const collider = world.createCollider(desc, body);
    const owner = { kind: platform ? 'platform' : 'mover', id: def.id };
    this.sim.registerCollider(collider, owner);
    if (platform && def.rail) {
      // Side rails along the deck's length, part of the same moving body.
      const [w, h, l] = def.size;
      const { height, thickness } = def.rail;
      for (const side of [-1, 1]) {
        const rail = R.ColliderDesc.cuboid(w / 2, height / 2, thickness / 2)
          .setTranslation(0, h / 2 + height / 2, side * (l / 2 - thickness / 2))
          .setFriction(0.3).setRestitution(0.1)
          .setCollisionGroups(interactionGroups(GROUP.PLATFORM));
        this.sim.registerCollider(world.createCollider(rail, body), owner);
      }
    }
    return { def, body, collider, pose };
  }

  createCrumbler(def) {
    const { R, world } = this.sim;
    const rot = quatFromYaw(def.yaw || 0);
    const tiles = def.tiles.map((t, index) => {
      const [x, y, z] = t.pos;
      const [w, h, l] = t.size;
      const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z).setRotation(rot));
      const collider = world.createCollider(
        R.ColliderDesc.cuboid(w / 2, h / 2, l / 2).setFriction(0.7).setRestitution(0.1)
          .setCollisionGroups(interactionGroups(GROUP.PLATFORM)),
        body,
      );
      this.sim.registerCollider(collider, { kind: 'platform', id: def.id, index });
      return { def: t, body, collider, home: { x, y, z }, state: 'intact', timer: 0, pos: { x, y, z } };
    });
    return { def, tiles };
  }

  /**
   * Whether bots may plan across a lift or crumbling bridge now: a lift must stay up
   * for at least `margin` more seconds, and every tile must be in place.
   */
  passable(id, margin = 2) {
    const mover = this.moverById.get(id);
    if (mover?.def.type === 'lift') {
      const s = liftState(mover.def, this.sim.time);
      return s.state === 'up' && s.left > margin;
    }
    const crumbler = this.crumblerById.get(id);
    if (crumbler) return crumbler.tiles.every((t) => t.state === 'intact');
    return true;
  }

  /** A kart's centre is over a tile (inside its footprint, between yLo and yHi). */
  kartOver(tile, yaw, yLo, yHi, margin) {
    const [w, , l] = tile.def.size;
    for (const v of this.sim.vehicles) {
      if (!v.alive) continue;
      const p = v.currPos;
      if (p.y < yLo || p.y > yHi) continue;
      const local = rotateXZ(p.x - tile.home.x, p.z - tile.home.z, -yaw);
      if (Math.abs(local.x) <= w / 2 + margin && Math.abs(local.z) <= l / 2 + margin) return true;
    }
    return false;
  }

  /** Crumbling tiles: a kart on a tile cracks it; it falls, waits, and rises when the way is clear. */
  updateCrumblers(dt) {
    for (const c of this.crumblers) {
      const def = c.def;
      const yaw = def.yaw || 0;
      c.tiles.forEach((tile, index) => {
        const top = tile.home.y + tile.def.size[1] / 2;
        const prev = tile.state;
        if (tile.state === 'intact') {
          if (this.kartOver(tile, yaw, top - 0.3, top + 1.8, 0.2)) {
            tile.state = 'cracking';
            tile.timer = 0;
          }
        } else {
          tile.timer += dt;
          if (tile.state === 'cracking' && tile.timer >= def.crack) tile.state = 'falling';
          else if (tile.state === 'falling' && tile.timer >= def.fall) tile.state = 'gone';
          else if (tile.state === 'gone' && tile.timer >= def.respawn && !this.kartOver(tile, yaw, top - 6, top + 3, 0.6)) tile.state = 'rising';
          else if (tile.state === 'rising' && tile.timer >= def.rise) tile.state = 'intact';
          if (tile.state !== prev) tile.timer = 0;
        }
        if (tile.state !== prev) {
          const p = tile.home;
          this.sim.emit('tile', { id: def.id, index, state: tile.state, pos: { x: p.x, y: top, z: p.z } });
        }
        const y = tile.home.y + tileOffset(def, tile);
        if (y !== tile.pos.y) {
          tile.pos.y = y;
          tile.body.setNextKinematicTranslation(tile.pos);
        }
      });
    }
  }

  /** Puts a crumbling bridge's tiles in given states (online: the server's word). */
  setTileStates(id, states) {
    const c = this.crumblerById.get(id);
    if (!c) return;
    c.tiles.forEach((tile, i) => {
      const s = states[i];
      if (!s) return;
      tile.state = s.state;
      tile.timer = s.timer;
      tile.pos.y = tile.home.y + tileOffset(c.def, tile);
      tile.body.setTranslation(tile.pos, true);
    });
  }

  createBarrier(def) {
    const { R, world } = this.sim;
    const [bw, bh, bd] = def.block;
    const rot = quatFromYaw(def.yaw);
    const blocks = barrierBlockLayout(def).map((home, index) => {
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(home.x, home.y, home.z)
          .setRotation(rot)
          .setSleeping(true)
          .setLinearDamping(0.4)
          .setAngularDamping(0.6),
      );
      const collider = world.createCollider(
        R.ColliderDesc.cuboid(bw / 2 - 0.01, bh / 2 - 0.005, bd / 2)
          .setDensity(5.5)
          .setFriction(0.6)
          .setRestitution(0.2)
          .setCollisionGroups(interactionGroups(GROUP.PROP)),
        body,
      );
      this.sim.registerCollider(collider, { kind: 'prop', id: def.id, index });
      return { body, home, rot };
    });
    return { def, blocks, broken: false, brokenAt: 0 };
  }

  /** Moves kinematic obstacles to where they must be at the end of the coming step. */
  preStep(nextTime, dt = SIM_DT) {
    for (const m of this.movers) {
      moverPose(m.def, nextTime, m.pose);
      m.body.setNextKinematicTranslation(m.pose);
      m.body.setNextKinematicRotation(quatFromYaw(m.pose.yaw));
    }
    if (this.crumblers.length) this.updateCrumblers(dt);
  }

  postStep(time) {
    const resetDelay = this.arena.barrierResetDelay;
    for (const barrier of this.barriers) {
      if (!barrier.broken) {
        if (this.isDisplaced(barrier)) {
          barrier.broken = true;
          barrier.brokenAt = time;
          this.sim.emit('barrierBroken', { id: barrier.def.id, pos: barrier.def.pos });
        }
      } else if (time - barrier.brokenAt > resetDelay && !this.vehicleNear(barrier.def.pos)) {
        this.resetBarrier(barrier);
        this.sim.emit('barrierReset', { id: barrier.def.id });
      }
    }
  }

  isDisplaced(barrier) {
    for (const block of barrier.blocks) {
      if (block.body.isSleeping()) continue;
      const p = block.body.translation();
      const dx = p.x - block.home.x;
      const dy = p.y - block.home.y;
      const dz = p.z - block.home.z;
      if (dx * dx + dy * dy + dz * dz > DISPLACED_SQ) return true;
    }
    return false;
  }

  vehicleNear(pos) {
    for (const v of this.sim.vehicles) {
      if (!v.alive) continue;
      const p = v.currPos;
      const dx = p.x - pos[0];
      const dz = p.z - pos[2];
      if (dx * dx + dz * dz < RESET_CLEAR_RADIUS_SQ) return true;
    }
    return false;
  }

  resetBarrier(barrier) {
    const zero = { x: 0, y: 0, z: 0 };
    for (const block of barrier.blocks) {
      block.body.setTranslation(block.home, false);
      block.body.setRotation(block.rot, false);
      block.body.setLinvel(zero, false);
      block.body.setAngvel(zero, false);
      block.body.sleep();
    }
    barrier.broken = false;
  }
}
