import { STATIC_RAY_GROUPS, GROUP, ALL_GROUPS, interactionGroups } from '../constants.js';
import { segmentDistSqXZ } from '../math.js';

// Barriers are breakable props, but bots plan around them as if they were walls.
const BLOCKING_GROUPS = interactionGroups(ALL_GROUPS, GROUP.STATIC | GROUP.PROP);

const DOWN = Object.freeze({ x: 0, y: -1, z: 0 });
const RAY_HEIGHT = 0.7;
const CLEARANCE_DIRS = 8;
// Ground checks along a link: a sample every GROUND_STEP metres must find the floor
// within GROUND_TOLERANCE of the link's level (no lava, holes or steps in between).
const GROUND_STEP = 2;
const GROUND_TOLERANCE = 0.35;
const LINK_LANE = 1.8;

/**
 * Navigation graph for bots, built from the arena's nav description and checked
 * against the real colliders, so a node is never inside a wall and an automatic link
 * never crosses a hole or lava.
 *
 * nodes: { index, id, x, y, z, level, cost }
 * links: per node, an array of { to, cost, kind, via } where kind is walk, ramp, jump
 * or drop, and via (optional) names a lift or crumbling bridge the link depends on.
 */
export class NavGraph {
  static build(sim, nav) {
    const graph = new NavGraph();
    graph.sim = sim;
    graph.passable = (id) => sim.arenaPhysics.passable(id);
    graph.populate(nav);
    return graph;
  }

  constructor() {
    this.nodes = [];
    this.links = [];
    this.byId = new Map();
    this.invalid = [];
    this.hazards = [];
  }

  /** Height of the surface under (x, z) found by a ray from `fromY`, or null. */
  surfaceY(x, fromY, z) {
    const toi = this.sim.castRay({ x, y: fromY, z }, DOWN, fromY + 5, STATIC_RAY_GROUPS);
    return toi === null ? null : fromY - toi;
  }

  /** True when the floor drops away (a lava channel, a hole) within `radius` of the point. */
  nearDrop(x, y, z, radius) {
    for (let i = 0; i < CLEARANCE_DIRS; i++) {
      const a = (i / CLEARANCE_DIRS) * Math.PI * 2;
      for (const r of [radius * 0.5, radius]) {
        const top = this.surfaceY(x + Math.sin(a) * r, y + 2.5, z + Math.cos(a) * r);
        if (top === null || top < y - GROUND_TOLERANCE) return true;
      }
    }
    return false;
  }

  /** True when nothing static is within `radius` around the point at kart height. */
  isClear(x, y, z, radius) {
    const origin = { x, y: y + RAY_HEIGHT, z };
    for (let i = 0; i < CLEARANCE_DIRS; i++) {
      const a = (i / CLEARANCE_DIRS) * Math.PI * 2;
      if (this.sim.castRay(origin, { x: Math.sin(a), y: 0, z: Math.cos(a) }, radius, BLOCKING_GROUPS) !== null) return false;
    }
    return true;
  }

  addNode(id, x, y, z, level) {
    const node = { index: this.nodes.length, id, x, y, z, level, cost: 1 };
    this.nodes.push(node);
    this.links.push([]);
    this.byId.set(id, node);
    return node;
  }

  populate(nav) {
    this.hazards = nav.hazards || [];
    const g = nav.grid;
    for (let x = -g.extent; x <= g.extent + 1e-6; x += g.spacing) {
      for (let z = -g.extent; z <= g.extent + 1e-6; z += g.spacing) {
        const top = this.surfaceY(x, g.y + 8, z);
        if (top === null || Math.abs(top - g.y) > 0.25) continue;
        if (!this.isClear(x, g.y, z, g.clearance)) continue;
        if (g.edgeClearance && this.nearDrop(x, g.y, z, g.edgeClearance)) continue;
        this.addNode(`g:${x},${z}`, x, g.y, z, g.level);
      }
    }
    for (const n of nav.nodes) {
      const [x, y, z] = n.pos;
      const top = this.surfaceY(x, y + 6, z);
      if (top === null || Math.abs(top - y) > 0.4) {
        this.invalid.push(n.id);
        continue;
      }
      this.addNode(n.id, x, y, z, n.level);
    }

    for (const node of this.nodes) {
      for (const h of nav.hazards || []) {
        const d = Math.hypot(node.x - h.pos[0], node.z - h.pos[1]);
        if (d < h.radius) node.cost = Math.max(node.cost, h.cost);
      }
    }

    // Automatic links between visible nodes on the same level. In arenas with drops, the
    // floor must also run under both sides of the kart, not just its middle.
    const r2 = nav.linkRadius * nav.linkRadius;
    const lane = g.edgeClearance ? LINK_LANE : 0;
    for (let i = 0; i < this.nodes.length; i++) {
      const a = this.nodes[i];
      for (let j = i + 1; j < this.nodes.length; j++) {
        const b = this.nodes[j];
        if (a.level !== b.level) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2 || d2 < 1e-6) continue;
        if (!this.corridorClear(a, b) || !this.groundContinuous(a, b, a.y, lane)) continue;
        const cost = Math.sqrt(d2) * Math.max(a.cost, b.cost);
        this.links[i].push({ to: j, cost, kind: 'walk' });
        this.links[j].push({ to: i, cost, kind: 'walk' });
      }
    }

    for (const l of nav.links || []) {
      const a = this.byId.get(l.from);
      const b = this.byId.get(l.to);
      if (!a || !b) {
        this.invalid.push(`${l.from}->${l.to}`);
        continue;
      }
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const via = l.via ?? null;
      this.links[a.index].push({ to: b.index, cost: d, kind: l.kind, via });
      if (l.twoWay) this.links[b.index].push({ to: a.index, cost: d, kind: l.kind, via });
    }
  }

  /** True when the straight line a-b passes through a hazard area. */
  crossesHazard(a, b) {
    for (const h of this.hazards) {
      const r = h.radius;
      if (segmentDistSqXZ(h.pos[0], h.pos[1], a.x, a.z, b.x, b.z) < r * r) return true;
    }
    return false;
  }

  /**
   * True when solid floor runs all the way from a to b at height y: no lava channel,
   * hole or step in between (bridges and decks count as floor). With `lane`, also along
   * two parallel lines that far either side.
   */
  groundContinuous(a, b, y, lane = 0) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const n = Math.floor(len / GROUND_STEP);
    const ox = len > 0 ? (-dz / len) * lane : 0;
    const oz = len > 0 ? (dx / len) * lane : 0;
    for (const side of lane ? [0, -1, 1] : [0]) {
      for (let i = 1; i <= n; i++) {
        const t = i / (n + 1);
        const top = this.surfaceY(a.x + dx * t + ox * side, y + 2.5, a.z + dz * t + oz * side);
        if (top === null || Math.abs(top - y) > GROUND_TOLERANCE) return false;
      }
    }
    return true;
  }

  /** Three parallel rays, a kart's width apart, must all be free of static geometry. */
  corridorClear(a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const dir = { x: ux, y: 0, z: uz };
    for (const off of [0, -1.3, 1.3]) {
      const origin = { x: a.x - uz * off, y: a.y + RAY_HEIGHT, z: a.z + ux * off };
      if (this.sim.castRay(origin, dir, len, BLOCKING_GROUPS) !== null) return false;
    }
    return true;
  }

  /**
   * Nearest node to a position. Nodes on another height level are heavily penalised,
   * so a kart on the plaza does not pick a ground node under it.
   */
  nearest(pos, filter) {
    let best = null;
    let bestScore = Infinity;
    for (const n of this.nodes) {
      if (filter && !filter(n)) continue;
      const dx = n.x - pos.x;
      const dz = n.z - pos.z;
      const dy = Math.abs(n.y - pos.y + 0.7);
      const score = Math.sqrt(dx * dx + dz * dz) + (dy > 1.5 ? 60 + dy * 10 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    return best;
  }

  /** A* from node index to node index. Returns an array of { node, kind } steps, or null. */
  findPath(from, to) {
    const n = this.nodes.length;
    if (from === to) return [{ node: this.nodes[to], kind: 'walk' }];
    const g = new Float64Array(n).fill(Infinity);
    const f = new Float64Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const cameKind = new Array(n);
    const cameVia = new Array(n);
    const closed = new Uint8Array(n);
    const goal = this.nodes[to];
    const h = (i) => {
      const a = this.nodes[i];
      return Math.hypot(a.x - goal.x, a.y - goal.y, a.z - goal.z);
    };
    const open = [from];
    g[from] = 0;
    f[from] = h(from);
    while (open.length > 0) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      if (cur === to) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      for (const link of this.links[cur]) {
        if (closed[link.to]) continue;
        // A lift that is down (or about to sink) or a bridge with tiles missing is no way through.
        if (link.via && this.passable && !this.passable(link.via)) continue;
        const cost = g[cur] + link.cost;
        if (cost < g[link.to]) {
          g[link.to] = cost;
          f[link.to] = cost + h(link.to);
          came[link.to] = cur;
          cameKind[link.to] = link.kind;
          cameVia[link.to] = link.via ?? null;
          open.push(link.to);
        }
      }
    }
    if (came[to] === -1) return null;
    const path = [];
    for (let i = to; i !== from; i = came[i]) path.push({ node: this.nodes[i], kind: cameKind[i], via: cameVia[i] });
    path.reverse();
    return path;
  }

  /** Every node reachable from `from` (for tests and sanity checks). */
  reachable(from) {
    const seen = new Uint8Array(this.nodes.length);
    const stack = [from];
    seen[from] = 1;
    while (stack.length) {
      const cur = stack.pop();
      for (const l of this.links[cur]) {
        if (!seen[l.to]) {
          seen[l.to] = 1;
          stack.push(l.to);
        }
      }
    }
    return seen;
  }
}
