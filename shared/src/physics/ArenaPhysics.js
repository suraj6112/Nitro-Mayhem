import { GROUP, interactionGroups } from '../constants.js';
import { quatFromYaw, rotateXZ } from '../math.js';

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
  }
  return out;
}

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

/** Builds and updates every collider of an arena: static pieces, moving obstacles and barriers. */
export class ArenaPhysics {
  constructor(sim, arena) {
    this.sim = sim;
    this.arena = arena;
    this.movers = arena.movers.map((def) => this.createMover(def));
    this.barriers = arena.barriers.map((def) => this.createBarrier(def));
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
    if (def.type === 'slider') {
      const [w, h, l] = def.size;
      desc = R.ColliderDesc.cuboid(w / 2, h / 2, l / 2);
    } else {
      desc = R.ColliderDesc.cuboid(def.armLength / 2, def.armHeight / 2, def.armThickness / 2);
    }
    desc.setFriction(0.3).setRestitution(0.35).setCollisionGroups(interactionGroups(GROUP.MOVER));
    const collider = world.createCollider(desc, body);
    this.sim.registerCollider(collider, { kind: 'mover', id: def.id });
    return { def, body, collider, pose };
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
  preStep(nextTime) {
    for (const m of this.movers) {
      moverPose(m.def, nextTime, m.pose);
      m.body.setNextKinematicTranslation(m.pose);
      m.body.setNextKinematicRotation(quatFromYaw(m.pose.yaw));
    }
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
