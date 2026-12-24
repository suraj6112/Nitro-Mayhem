// Volcano Core: a geothermal plant built inside a caldera.
//
// A lava moat rings the Core, the reactor in the middle. Getting in or out means
// choosing a risk: lift bridges that sink into the lava on a timer, tile bridges that
// crumble under the kart that crosses them, long jumps off the launch decks, or simply
// driving through the lava and paying for it in health. Two lava streams cut the
// outer ring, each crossed by two stone bridges. Magma vents in the outer ring erupt
// in turn, after a warning.
//
// The layout is point-symmetric (turned 180 degrees it is the same), so no spawn or
// side has an advantage. Conventions as in neonCircuit.js: metres, y up, -Z north.

const HALF_PI = Math.PI / 2;
const FACE = Object.freeze({ north: 0, south: Math.PI, east: -HALF_PI, west: HALF_PI });

const box = (id, x, y, z, w, h, l, style, yaw = 0, extra = {}) => ({
  id, type: 'box', pos: [x, y, z], size: [w, h, l], yaw, style, ...extra,
});
const ramp = (id, x, y, z, w, h, l, yaw, style) => ({
  id, type: 'ramp', pos: [x, y, z], size: [w, h, l], yaw, style,
});
const pillar = (id, x, baseY, z, radius, height, style) => ({
  id, type: 'cylinder', pos: [x, baseY + height / 2, z], radius, height, style,
});

const WALL_HEIGHT = 16;
const WALL_VISUAL_HEIGHT = 4.5;
const C = 72.03;

// Lava: the bed of every channel is 1 m below the floor, the molten surface a little above it.
const BED_TOP = -1;
const LAVA_SURFACE = -0.62;

const staticPieces = [
  // Boundary, the same shape as every arena: straight walls and chamfered corners.
  box('wall-n', 0, WALL_HEIGHT / 2 - 0.5, -80.75, 163, WALL_HEIGHT, 1.5, 'outerWall', 0, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('wall-s', 0, WALL_HEIGHT / 2 - 0.5, 80.75, 163, WALL_HEIGHT, 1.5, 'outerWall', 0, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('wall-w', -80.75, WALL_HEIGHT / 2 - 0.5, 0, 1.5, WALL_HEIGHT, 163, 'outerWall', 0, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('wall-e', 80.75, WALL_HEIGHT / 2 - 0.5, 0, 1.5, WALL_HEIGHT, 163, 'outerWall', 0, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('corner-ne', C, WALL_HEIGHT / 2 - 0.5, -C, 24.5, WALL_HEIGHT, 1.5, 'outerWall', -Math.PI / 4, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('corner-se', C, WALL_HEIGHT / 2 - 0.5, C, 24.5, WALL_HEIGHT, 1.5, 'outerWall', Math.PI / 4, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('corner-sw', -C, WALL_HEIGHT / 2 - 0.5, C, 24.5, WALL_HEIGHT, 1.5, 'outerWall', -Math.PI / 4, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('corner-nw', -C, WALL_HEIGHT / 2 - 0.5, -C, 24.5, WALL_HEIGHT, 1.5, 'outerWall', Math.PI / 4, { visualHeight: WALL_VISUAL_HEIGHT }),

  // Floor, with holes for the moat (|x|, |z| < 32 outside the Core) and the two streams.
  box('floor-n', 0, -0.5, -57, 164, 1, 50, 'floor'),
  box('floor-s', 0, -0.5, 57, 164, 1, 50, 'floor'),
  box('floor-e-a', 57, -0.5, -9, 50, 1, 46, 'floor'),
  box('floor-e-b', 57, -0.5, 27, 50, 1, 10, 'floor'),
  box('floor-w-a', -57, -0.5, 9, 50, 1, 46, 'floor'),
  box('floor-w-b', -57, -0.5, -27, 50, 1, 10, 'floor'),
  // The streams stop short of the wall, so neither ends in a dead end.
  box('floor-e-c', 79, -0.5, 18, 6, 1, 8, 'floor'),
  box('floor-w-c', -79, -0.5, -18, 6, 1, 8, 'floor'),
  box('floor-core', 0, -0.5, 0, 40, 1, 40, 'coreFloor'),

  // Lava beds under the moat and the streams.
  box('bed-moat', 0, BED_TOP - 0.5, 0, 64, 1, 64, 'lavaBed'),
  box('bed-stream-e', 54, BED_TOP - 0.5, 18, 44, 1, 8, 'lavaBed'),
  box('bed-stream-w', -54, BED_TOP - 0.5, -18, 44, 1, 8, 'lavaBed'),

  // Sloped banks: a kart that ends up in the lava can always drive out.
  ramp('bank-n-out', 0, BED_TOP, -30.25, 44, 1, 3.5, FACE.north, 'bank'),
  ramp('bank-s-out', 0, BED_TOP, 30.25, 44, 1, 3.5, FACE.south, 'bank'),
  ramp('bank-e-out', 30.25, BED_TOP, -4, 36, 1, 3.5, FACE.east, 'bank'),
  ramp('bank-w-out', -30.25, BED_TOP, 4, 36, 1, 3.5, FACE.west, 'bank'),
  ramp('bank-n-in', 0, BED_TOP, -21.75, 44, 1, 3.5, FACE.south, 'bank'),
  ramp('bank-s-in', 0, BED_TOP, 21.75, 44, 1, 3.5, FACE.north, 'bank'),
  ramp('bank-e-in', 21.75, BED_TOP, 0, 44, 1, 3.5, FACE.west, 'bank'),
  ramp('bank-w-in', -21.75, BED_TOP, 0, 44, 1, 3.5, FACE.east, 'bank'),
  ramp('bank-stream-e-n', 54, BED_TOP, 15.5, 44, 1, 3, FACE.north, 'bank'),
  ramp('bank-stream-e-s', 54, BED_TOP, 20.5, 44, 1, 3, FACE.south, 'bank'),
  ramp('bank-stream-e-end', 74.5, BED_TOP, 18, 8, 1, 3, FACE.east, 'bank'),
  ramp('bank-stream-w-s', -54, BED_TOP, -15.5, 44, 1, 3, FACE.south, 'bank'),
  ramp('bank-stream-w-n', -54, BED_TOP, -20.5, 44, 1, 3, FACE.north, 'bank'),
  ramp('bank-stream-w-end', -74.5, BED_TOP, -18, 8, 1, 3, FACE.west, 'bank'),

  // The Four Sentinels: basalt formations standing in the moat's corners.
  pillar('sentinel-ne', 26, BED_TOP, -26, 10, 7, 'sentinel'),
  pillar('sentinel-se', 26, BED_TOP, 26, 10, 7, 'sentinel'),
  pillar('sentinel-sw', -26, BED_TOP, 26, 10, 7, 'sentinel'),
  pillar('sentinel-nw', -26, BED_TOP, -26, 10, 7, 'sentinel'),

  // The reactor at the heart of the Core.
  pillar('reactor', 0, 0, 0, 3.5, 9, 'reactor'),

  // Launch decks: a ramp, a deck and a kicker that throws a fast kart over the moat.
  // Eight metres of floor between the deck and the moat leave room to turn round.
  ramp('launch-n-ramp', -8, 0, -58, 8, 4, 16, FACE.south, 'ramp'),
  box('launch-n-deck', -8, 2, -45, 8, 4, 10, 'deck'),
  ramp('launch-n-kicker', -8, 4, -42, 8, 2, 4, FACE.south, 'kicker'),
  box('launch-n-rail-w', -12.25, 4.45, -47, 0.5, 0.9, 6, 'rail'),
  box('launch-n-rail-e', -3.75, 4.45, -47, 0.5, 0.9, 6, 'rail'),
  ramp('launch-s-ramp', 8, 0, 58, 8, 4, 16, FACE.north, 'ramp'),
  box('launch-s-deck', 8, 2, 45, 8, 4, 10, 'deck'),
  ramp('launch-s-kicker', 8, 4, 42, 8, 2, 4, FACE.north, 'kicker'),
  box('launch-s-rail-e', 12.25, 4.45, 47, 0.5, 0.9, 6, 'rail'),
  box('launch-s-rail-w', 3.75, 4.45, 47, 0.5, 0.9, 6, 'rail'),

  // Stream crossings: two stone bridges each, one by the wall and one by the moat.
  box('bridge-stream-e', 68, -0.5, 18, 10, 1, 12, 'bridge'),
  box('bridge-stream-w', -68, -0.5, -18, 10, 1, 12, 'bridge'),
  box('bridge-stream-e2', 44, -0.5, 18, 8, 1, 12, 'bridge'),
  box('bridge-stream-w2', -44, -0.5, -18, 8, 1, 12, 'bridge'),

  // Basalt outcrops in the outer ring: landmarks and cover.
  pillar('rock-e', 56, 0, -16, 4, 5, 'rock'),
  pillar('rock-w', -56, 0, 16, 4, 5, 'rock'),
  pillar('rock-n-1', -44, 0, -54, 4, 6, 'rock'),
  pillar('rock-s-1', 44, 0, 54, 4, 6, 'rock'),
  pillar('rock-n-2', 40, 0, -60, 3, 4.5, 'rock'),
  pillar('rock-s-2', -40, 0, 60, 3, 4.5, 'rock'),
];

// Lift bridges: up for `up` seconds, sink by `drop` metres in `move` seconds, stay
// down for `down` seconds, rise again. phase is a fraction of the cycle. The two are
// half a cycle apart, so one is always up or about to be. Rails along both sides ride
// with the deck, so a kart on a lift leaves it by an end.
const lift = (id, x, z, phase) => ({
  id, type: 'lift', pos: [x, -0.5, z], size: [14, 1, 8], drop: 1.7, up: 8, move: 1.5, down: 3, phase,
  rail: { height: 0.6, thickness: 0.3 },
});

const movers = [lift('lift-e', 26, 0, 0), lift('lift-w', -26, 0, 0.5)];

// Crumbling bridges: each tile cracks when a kart drives onto it, falls into the
// lava, and rises again later when nobody is over it.
const tiles = (x, z0, z1) => {
  const n = 4;
  const len = (z1 - z0) / n;
  // The colliders overlap a little so no ray or wheel slips between two tiles.
  return Array.from({ length: n }, (_, i) => ({ pos: [x, -0.3, z0 + len * (i + 0.5)], size: [7, 0.6, len + 0.02] }));
};

const crumblers = [
  { id: 'crumble-n', tiles: tiles(13.25, -33, -19), crack: 0.8, fall: 0.7, drop: 4, respawn: 6, rise: 1.2 },
  { id: 'crumble-s', tiles: tiles(-13.25, 19, 33), crack: 0.8, fall: 0.7, drop: 4, respawn: 6, rise: 1.2 },
];

// Lava: rectangles in x and z; a kart burns while its centre is in one, below the burn
// line, over ground lower than the molten surface (so bridges and the dry tops of the
// banks are safe). Damage is dealt every `tick` seconds; the lava also drags karts back.
const zone = (x0, x1, z0, z1) => ({ x0, x1, z0, z1 });

const lava = {
  surface: LAVA_SURFACE,
  burnLine: LAVA_SURFACE + 1.2,
  dps: 30,
  tick: 0.25,
  drag: 0.9,
  zones: [
    zone(-32, 32, -32, -20),
    zone(-32, 32, 20, 32),
    zone(-32, -20, -20, 20),
    zone(20, 32, -20, 20),
    zone(32, 76, 14, 22),
    zone(-76, -32, -22, -14),
  ],
};

// Magma vents: dormant, then a warning (glow and rumble), then an eruption that
// burns and throws karts up. phase is a fraction of the cycle, so they take turns.
const vent = (id, x, z, phase) => ({
  id, pos: [x, 0, z], radius: 4.2, period: 12, warn: 2, erupt: 2.2, dps: 30, launch: 11, phase,
});

const vents = [
  vent('vent-n', 24, -54, 0),
  vent('vent-s', -24, 54, 0.5),
  vent('vent-e', 58, -40, 0.25),
  vent('vent-w', -58, 40, 0.75),
];

const pad = (id, x, y, z, yaw) => ({ id, pos: [x, y, z], size: [5, 9], yaw, duration: 1.1, kick: 6 });

const boostPads = [
  pad('pad-launch-n', -8, 0, -71, FACE.south),
  pad('pad-launch-s', 8, 0, 71, FACE.north),
  pad('pad-lane-n', 36, 0, -70, FACE.west),
  pad('pad-lane-s', -36, 0, 70, FACE.east),
];

const gate = (id, x, y, z, yaw) => ({ id, pos: [x, y, z], yaw, radius: 3, nitro: 0.25, cooldown: 4 });

const gates = [
  gate('gate-launch-n', -8, 6.5, -26, FACE.south),
  gate('gate-launch-s', 8, 6.5, 26, FACE.north),
];

const capsule = (id, x, y, z) => ({ id, pos: [x, y, z] });

const capsules = [
  capsule('cap-core-e', 9, 1, 0),
  capsule('cap-core-w', -9, 1, 0),
  capsule('cap-core-n', 0, 1, -9),
  capsule('cap-core-s', 0, 1, 9),
  capsule('cap-crumble-n', 13, 1, -26),
  capsule('cap-crumble-s', -13, 1, 26),
  capsule('cap-bridge-e', 68, 1, 18),
  capsule('cap-bridge-w', -68, 1, -18),
  capsule('cap-ramp-n', -8, 3.3, -56),
  capsule('cap-ramp-s', 8, 3.3, 56),
  capsule('cap-lane-n-1', -28, 1, -72),
  capsule('cap-lane-n-2', 12, 1, -46),
  capsule('cap-lane-s-1', 28, 1, 72),
  capsule('cap-lane-s-2', -12, 1, 46),
  capsule('cap-lane-e-1', 70, 1, -30),
  capsule('cap-lane-e-2', 44, 1, 28),
  capsule('cap-lane-w-1', -70, 1, 30),
  capsule('cap-lane-w-2', -44, 1, -28),
  capsule('cap-edge-ne', 40, 1, -40),
  capsule('cap-edge-sw', -40, 1, 40),
];

// Ability pods: in the Core, on the launch decks, and in the mouths of two vents.
const abilityPods = [
  capsule('pod-core-ne', 12, 1, -12),
  capsule('pod-core-sw', -12, 1, 12),
  capsule('pod-deck-n', -8, 5, -47),
  capsule('pod-deck-s', 8, 5, 47),
  capsule('pod-vent-e', 58, 1, -40),
  capsule('pod-vent-w', -58, 1, 40),
];

const navNode = (id, x, y, z, level) => ({ id, pos: [x, y, z], level });

// Bot navigation. Grid nodes are only made on solid floor, and automatic links never
// cross lava (the graph checks the ground under every link). Crossings are explicit:
// `via` names the lift or crumbling bridge that must be passable when a bot plans.
const nav = {
  // edgeClearance keeps grid nodes, and the lanes of the links between them, off the
  // brink of the lava, where karts would slide in.
  grid: { spacing: 12, extent: 66, y: 0, level: 'ground', clearance: 3, edgeClearance: 4.5 },
  linkRadius: 18.5,
  nodes: [
    navNode('lift-e-out', 44, 0, 0, 'ground'),
    navNode('lift-e-in', 10, 0, 0, 'ground'),
    navNode('lift-w-out', -44, 0, 0, 'ground'),
    navNode('lift-w-in', -10, 0, 0, 'ground'),
    navNode('crumble-n-out', 13.25, 0, -43, 'ground'),
    navNode('crumble-n-in', 13.25, 0, -9, 'ground'),
    navNode('crumble-s-out', -13.25, 0, 43, 'ground'),
    navNode('crumble-s-in', -13.25, 0, 9, 'ground'),
    navNode('launch-n-foot', -8, 0, -73, 'ground'),
    navNode('launch-n-top', -8, 4, -48, 'deckN'),
    navNode('launch-n-land', -8, 0, -10, 'ground'),
    navNode('launch-s-foot', 8, 0, 73, 'ground'),
    navNode('launch-s-top', 8, 4, 48, 'deckS'),
    navNode('launch-s-land', 8, 0, 10, 'ground'),
    navNode('bridge-e-n', 68, 0, 8, 'ground'),
    navNode('bridge-e-s', 68, 0, 28, 'ground'),
    navNode('bridge-w-s', -68, 0, -8, 'ground'),
    navNode('bridge-w-n', -68, 0, -28, 'ground'),
    navNode('bridge-e2-n', 44, 0, 8, 'ground'),
    navNode('bridge-e2-s', 44, 0, 28, 'ground'),
    navNode('bridge-w2-s', -44, 0, -8, 'ground'),
    navNode('bridge-w2-n', -44, 0, -28, 'ground'),
  ],
  links: [
    { from: 'lift-e-out', to: 'lift-e-in', kind: 'walk', twoWay: true, via: 'lift-e' },
    { from: 'lift-w-out', to: 'lift-w-in', kind: 'walk', twoWay: true, via: 'lift-w' },
    { from: 'crumble-n-out', to: 'crumble-n-in', kind: 'walk', twoWay: true, via: 'crumble-n' },
    { from: 'crumble-s-out', to: 'crumble-s-in', kind: 'walk', twoWay: true, via: 'crumble-s' },
    { from: 'launch-n-foot', to: 'launch-n-top', kind: 'ramp' },
    { from: 'launch-n-top', to: 'launch-n-land', kind: 'jump' },
    { from: 'launch-s-foot', to: 'launch-s-top', kind: 'ramp' },
    { from: 'launch-s-top', to: 'launch-s-land', kind: 'jump' },
    { from: 'bridge-e-n', to: 'bridge-e-s', kind: 'walk', twoWay: true },
    { from: 'bridge-w-s', to: 'bridge-w-n', kind: 'walk', twoWay: true },
    { from: 'bridge-e2-n', to: 'bridge-e2-s', kind: 'walk', twoWay: true },
    { from: 'bridge-w2-s', to: 'bridge-w2-n', kind: 'walk', twoWay: true },
  ],
  hazards: vents.map((v) => ({ pos: [v.pos[0], v.pos[2]], radius: 6.5, cost: 2.5 })),
};

const spawn = (x, z, yaw) => ({ x, y: 1.0, z, yaw });

const spawns = [
  spawn(-50, -68, FACE.east),
  spawn(50, 68, FACE.west),
  spawn(68, -48, FACE.south),
  spawn(-68, 48, FACE.north),
  spawn(40, -20, FACE.north),
  spawn(-40, 20, FACE.south),
  spawn(22, -68, FACE.west),
  spawn(-22, 68, FACE.east),
];

export const VOLCANO_CORE = Object.freeze({
  id: 'volcano-core',
  name: 'Volcano Core',
  blurb: 'Lava moat, sinking bridges, crumbling tiles and erupting vents.',
  halfSize: 80,
  killY: -20,
  barrierResetDelay: 10,
  staticPieces,
  movers,
  crumblers,
  lava,
  vents,
  barriers: [],
  boostPads,
  gates,
  capsules,
  abilityPods,
  nav,
  spawns,
  theme: {
    sky: ['#120406', '#3a0d08', '#ff5a1a'],
    fog: '#1c0a07',
    fogDensity: 0.0048,
    floor: '#231612',
    lava: '#ff5a14',
    ember: '#ffb22a',
    steel: '#3c4150',
    accent: '#ff7a1a',
    warn: '#ffd21a',
  },
});
