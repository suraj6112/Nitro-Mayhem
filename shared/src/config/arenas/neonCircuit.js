// Neon Circuit: a futuristic city arena.
// This layout drives both the physics colliders and the rendered scene, so the
// client and the future server always agree on where everything is.
//
// Conventions
// - Positions are metres, y is up, -Z is north.
// - box:      pos is the centre, size is [width x, height y, length z], yaw rotates around Y.
// - ramp:     pos is the centre of the base, size is [width, height, length];
//             the ramp climbs towards its facing direction (yaw 0 climbs towards -Z).
// - cylinder: pos is the centre.

const HALF_PI = Math.PI / 2;

/** Yaw that faces a compass direction. */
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
const C = 72.03; // chamfer wall centre offset

const staticPieces = [
  // Ground and boundary
  box('floor', 0, -0.5, 0, 164, 1, 164, 'floor'),
  box('wall-n', 0, WALL_HEIGHT / 2 - 0.5, -80.75, 163, WALL_HEIGHT, 1.5, 'outerWall', 0, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('wall-s', 0, WALL_HEIGHT / 2 - 0.5, 80.75, 163, WALL_HEIGHT, 1.5, 'outerWall', 0, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('wall-w', -80.75, WALL_HEIGHT / 2 - 0.5, 0, 1.5, WALL_HEIGHT, 163, 'outerWall', 0, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('wall-e', 80.75, WALL_HEIGHT / 2 - 0.5, 0, 1.5, WALL_HEIGHT, 163, 'outerWall', 0, { visualHeight: WALL_VISUAL_HEIGHT }),
  // Chamfered corners stop karts getting trapped
  box('corner-ne', C, WALL_HEIGHT / 2 - 0.5, -C, 24.5, WALL_HEIGHT, 1.5, 'outerWall', -Math.PI / 4, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('corner-se', C, WALL_HEIGHT / 2 - 0.5, C, 24.5, WALL_HEIGHT, 1.5, 'outerWall', Math.PI / 4, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('corner-sw', -C, WALL_HEIGHT / 2 - 0.5, C, 24.5, WALL_HEIGHT, 1.5, 'outerWall', -Math.PI / 4, { visualHeight: WALL_VISUAL_HEIGHT }),
  box('corner-nw', -C, WALL_HEIGHT / 2 - 0.5, -C, 24.5, WALL_HEIGHT, 1.5, 'outerWall', Math.PI / 4, { visualHeight: WALL_VISUAL_HEIGHT }),

  // Core Plaza: the raised central hub with the Nitro Core tower
  box('plaza', 0, 1.5, 0, 26, 3, 26, 'platform', 0, { accent: 'cyan' }),
  ramp('plaza-ramp-n', 0, 0, -21, 10, 3, 16, FACE.south, 'ramp'),
  ramp('plaza-ramp-s', 0, 0, 21, 10, 3, 16, FACE.north, 'ramp'),
  ramp('plaza-kicker-e', 10, 3, 0, 8, 1.0, 5, FACE.east, 'kicker'),
  ramp('plaza-kicker-w', -10, 3, 0, 8, 1.0, 5, FACE.west, 'kicker'),
  pillar('core-tower', 0, 3, 0, 2.6, 12, 'coreTower'),
  pillar('plaza-post-ne', 11.8, 3, -11.8, 0.6, 1.6, 'lightPost'),
  pillar('plaza-post-nw', -11.8, 3, -11.8, 0.6, 1.6, 'lightPost'),
  pillar('plaza-post-se', 11.8, 3, 11.8, 0.6, 1.6, 'lightPost'),
  pillar('plaza-post-sw', -11.8, 3, 11.8, 0.6, 1.6, 'lightPost'),

  // East Skyway: climb at the north end, launch off the south end
  box('skyway-e', 56, 2, 0, 12, 4, 64, 'platform', 0, { accent: 'orange' }),
  ramp('skyway-e-ramp', 56, 0, -42, 10, 4, 20, FACE.south, 'ramp'),
  ramp('skyway-e-kicker', 56, 4, 28.5, 10, 1.2, 6, FACE.south, 'kicker'),
  box('skyway-e-rail', 61.75, 4.45, 0, 0.5, 0.9, 64, 'rail'),

  // West Skyway: mirror image
  box('skyway-w', -56, 2, 0, 12, 4, 64, 'platform', 0, { accent: 'orange' }),
  ramp('skyway-w-ramp', -56, 0, 42, 10, 4, 20, FACE.north, 'ramp'),
  ramp('skyway-w-kicker', -56, 4, -28.5, 10, 1.2, 6, FACE.north, 'kicker'),
  box('skyway-w-rail', -61.75, 4.45, 0, 0.5, 0.9, 64, 'rail'),

  // Field jumps north and south of the plaza
  ramp('field-kicker-n', 0, 0, -44, 8, 1.2, 6, FACE.north, 'kicker'),
  ramp('field-kicker-s', 0, 0, 44, 8, 1.2, 6, FACE.south, 'kicker'),

  // Pylon blocks in the north-west and south-east, guarded by destructible barriers
  pillar('pylon-nw-1', -24, 0, -24, 1.3, 6, 'pylon'),
  pillar('pylon-nw-2', -38, 0, -24, 1.3, 6, 'pylon'),
  pillar('pylon-nw-3', -24, 0, -38, 1.3, 6, 'pylon'),
  pillar('pylon-nw-4', -38, 0, -38, 1.3, 6, 'pylon'),
  pillar('pylon-se-1', 24, 0, 24, 1.3, 6, 'pylon'),
  pillar('pylon-se-2', 38, 0, 24, 1.3, 6, 'pylon'),
  pillar('pylon-se-3', 24, 0, 38, 1.3, 6, 'pylon'),
  pillar('pylon-se-4', 38, 0, 38, 1.3, 6, 'pylon'),

  // Sweeper posts (the arms are moving obstacles below)
  pillar('sweeper-ne-post', 31, 0, -31, 1.0, 2.6, 'sweeperPost'),
  pillar('sweeper-sw-post', -31, 0, 31, 1.0, 2.6, 'sweeperPost'),
];

const movers = [
  {
    id: 'slider-n', type: 'slider', pos: [-24, 1.2, -64], size: [2.4, 2.4, 9],
    axis: [0, 0, 1], amplitude: 7, period: 6, phase: 0,
  },
  {
    id: 'slider-s', type: 'slider', pos: [24, 1.2, 64], size: [2.4, 2.4, 9],
    axis: [0, 0, 1], amplitude: 7, period: 6, phase: Math.PI,
  },
  {
    id: 'sweeper-ne', type: 'sweeper', pivot: [31, 0.75, -31], armLength: 17, armHeight: 1.1, armThickness: 0.8,
    angularSpeed: 0.65, phase: 0,
  },
  {
    id: 'sweeper-sw', type: 'sweeper', pivot: [-31, 0.75, 31], armLength: 17, armHeight: 1.1, armThickness: 0.8,
    angularSpeed: -0.65, phase: HALF_PI,
  },
];

const barriers = [
  { id: 'barrier-nw-1', pos: [-31, 0, -24], yaw: 0, cols: 4, rows: 2, block: [2.4, 1.1, 1.0] },
  { id: 'barrier-nw-2', pos: [-24, 0, -31], yaw: HALF_PI, cols: 4, rows: 2, block: [2.4, 1.1, 1.0] },
  { id: 'barrier-se-1', pos: [31, 0, 24], yaw: 0, cols: 4, rows: 2, block: [2.4, 1.1, 1.0] },
  { id: 'barrier-se-2', pos: [24, 0, 31], yaw: HALF_PI, cols: 4, rows: 2, block: [2.4, 1.1, 1.0] },
];

// Boost pads: size is [width across, length along], yaw is the push direction.
const pad = (id, x, y, z, yaw) => ({ id, pos: [x, y, z], size: [5, 9], yaw, duration: 1.1, kick: 6 });

const boostPads = [
  pad('pad-n-1', -40, 0, -66, FACE.east),
  pad('pad-n-2', 12, 0, -66, FACE.east),
  pad('pad-s-1', 40, 0, 66, FACE.west),
  pad('pad-s-2', -12, 0, 66, FACE.west),
  pad('pad-skyway-e', 56, 4, -6, FACE.south),
  pad('pad-skyway-w', -56, 4, 6, FACE.north),
  pad('pad-plaza-n', 0, 0, -34, FACE.south),
  pad('pad-plaza-s', 0, 0, 34, FACE.north),
];

// Energy gates: rings floating over jump landings. yaw is the direction you fly through.
const gate = (id, x, y, z, yaw) => ({ id, pos: [x, y, z], yaw, radius: 3, nitro: 0.25, cooldown: 4 });

const gates = [
  gate('gate-plaza-e', 19, 5.4, 0, FACE.east),
  gate('gate-plaza-w', -19, 5.4, 0, FACE.west),
  gate('gate-skyway-e', 56, 7.6, 38.5, FACE.south),
  gate('gate-skyway-w', -56, 7.6, -38.5, FACE.north),
  gate('gate-field-n', 0, 4.6, -53, FACE.north),
  gate('gate-field-s', 0, 4.6, 53, FACE.south),
];

// Energy capsules: y is the visual centre, about a metre above the surface.
const capsule = (id, x, y, z) => ({ id, pos: [x, y, z] });

const capsules = [
  capsule('cap-plaza-n', 0, 4, -8),
  capsule('cap-plaza-s', 0, 4, 8),
  capsule('cap-ramp-n', 0, 2.5, -21),
  capsule('cap-ramp-s', 0, 2.5, 21),
  capsule('cap-sky-e-1', 56, 5, -18),
  capsule('cap-sky-e-2', 56, 5, 14),
  capsule('cap-sky-w-1', -56, 5, 18),
  capsule('cap-sky-w-2', -56, 5, -14),
  capsule('cap-sky-e-ramp', 56, 3, -42),
  capsule('cap-sky-w-ramp', -56, 3, 42),
  capsule('cap-lane-n-1', -52, 1, -68),
  capsule('cap-lane-n-2', -2, 1, -70),
  capsule('cap-lane-n-3', 40, 1, -68),
  capsule('cap-lane-s-1', 52, 1, 68),
  capsule('cap-lane-s-2', 2, 1, 70),
  capsule('cap-lane-s-3', -40, 1, 68),
  capsule('cap-lane-e-1', 70, 1, -10),
  capsule('cap-lane-e-2', 70, 1, 22),
  capsule('cap-lane-w-1', -70, 1, 10),
  capsule('cap-lane-w-2', -70, 1, -22),
  capsule('cap-land-e', 28, 1, 0),
  capsule('cap-land-w', -28, 1, 0),
];

// Ability pods: inside the barrier courtyards, inside the sweeper circles, and up on the plaza.
const abilityPods = [
  capsule('pod-nw', -31, 1, -31),
  capsule('pod-se', 31, 1, 31),
  capsule('pod-sweeper-ne', 36, 1, -36),
  capsule('pod-sweeper-sw', -36, 1, 36),
  capsule('pod-plaza-ne', 8, 4, -8),
  capsule('pod-plaza-sw', -8, 4, 8),
];

// Bot navigation. Ground nodes come from a grid that is checked against the colliders;
// the nodes below add the raised levels, ramp feet and landing spots. Nodes on the same
// level link automatically when nothing static is in the way; the links below add the
// ramps (both ways) and the jumps and drops (one way).
const navNode = (id, x, y, z, level) => ({ id, pos: [x, y, z], level });

const nav = {
  grid: { spacing: 12, extent: 66, y: 0, level: 'ground', clearance: 3 },
  linkRadius: 18.5,
  nodes: [
    navNode('plaza-n', 0, 3, -8, 'plaza'),
    navNode('plaza-s', 0, 3, 8, 'plaza'),
    navNode('plaza-ne', 8, 3, -8, 'plaza'),
    navNode('plaza-nw', -8, 3, -8, 'plaza'),
    navNode('plaza-se', 8, 3, 8, 'plaza'),
    navNode('plaza-sw', -8, 3, 8, 'plaza'),
    navNode('plaza-e', 5, 3, 0, 'plaza'),
    navNode('plaza-w', -5, 3, 0, 'plaza'),
    navNode('plaza-foot-n', 0, 0, -35, 'ground'),
    navNode('plaza-foot-s', 0, 0, 35, 'ground'),
    navNode('plaza-drop-ne', 21, 0, -8, 'ground'),
    navNode('plaza-drop-se', 21, 0, 8, 'ground'),
    navNode('plaza-drop-nw', -21, 0, -8, 'ground'),
    navNode('plaza-drop-sw', -21, 0, 8, 'ground'),
    navNode('plaza-land-e', 30, 0, 0, 'ground'),
    navNode('plaza-land-w', -30, 0, 0, 'ground'),

    navNode('sky-e-foot', 56, 0, -63, 'ground'),
    navNode('sky-e-1', 56, 4, -26, 'skyE'),
    navNode('sky-e-2', 56, 4, -8, 'skyE'),
    navNode('sky-e-3', 56, 4, 10, 'skyE'),
    navNode('sky-e-4', 56, 4, 21, 'skyE'),
    navNode('sky-e-land', 56, 0, 50, 'ground'),
    navNode('sky-e-drop-n', 43, 0, -8, 'ground'),
    navNode('sky-e-drop-s', 43, 0, 10, 'ground'),

    navNode('sky-w-foot', -56, 0, 63, 'ground'),
    navNode('sky-w-1', -56, 4, 26, 'skyW'),
    navNode('sky-w-2', -56, 4, 8, 'skyW'),
    navNode('sky-w-3', -56, 4, -10, 'skyW'),
    navNode('sky-w-4', -56, 4, -21, 'skyW'),
    navNode('sky-w-land', -56, 0, -50, 'ground'),
    navNode('sky-w-drop-s', -43, 0, 8, 'ground'),
    navNode('sky-w-drop-n', -43, 0, -10, 'ground'),
  ],
  links: [
    { from: 'plaza-foot-n', to: 'plaza-n', kind: 'ramp', twoWay: true },
    { from: 'plaza-foot-s', to: 'plaza-s', kind: 'ramp', twoWay: true },
    { from: 'plaza-e', to: 'plaza-land-e', kind: 'jump' },
    { from: 'plaza-w', to: 'plaza-land-w', kind: 'jump' },
    { from: 'plaza-ne', to: 'plaza-drop-ne', kind: 'drop' },
    { from: 'plaza-se', to: 'plaza-drop-se', kind: 'drop' },
    { from: 'plaza-nw', to: 'plaza-drop-nw', kind: 'drop' },
    { from: 'plaza-sw', to: 'plaza-drop-sw', kind: 'drop' },
    { from: 'sky-e-foot', to: 'sky-e-1', kind: 'ramp', twoWay: true },
    { from: 'sky-e-4', to: 'sky-e-land', kind: 'jump' },
    { from: 'sky-e-2', to: 'sky-e-drop-n', kind: 'drop' },
    { from: 'sky-e-3', to: 'sky-e-drop-s', kind: 'drop' },
    { from: 'sky-w-foot', to: 'sky-w-1', kind: 'ramp', twoWay: true },
    { from: 'sky-w-4', to: 'sky-w-land', kind: 'jump' },
    { from: 'sky-w-2', to: 'sky-w-drop-s', kind: 'drop' },
    { from: 'sky-w-3', to: 'sky-w-drop-n', kind: 'drop' },
  ],
  // Areas bots avoid when another route is not much longer: path cost is multiplied.
  hazards: [
    { pos: [31, -31], radius: 10.5, cost: 3 },
    { pos: [-31, 31], radius: 10.5, cost: 3 },
    { pos: [-24, -64], radius: 7, cost: 1.8 },
    { pos: [24, 64], radius: 7, cost: 1.8 },
  ],
};

const spawn = (x, z, yaw) => ({ x, y: 1.0, z, yaw });

const spawns = [
  spawn(-20, -52, FACE.south),
  spawn(20, 52, FACE.north),
  spawn(71, -40, FACE.south),
  spawn(-71, 40, FACE.north),
  spawn(40, 8, FACE.west),
  spawn(-40, -8, FACE.east),
  spawn(-45, 60, FACE.east),
  spawn(45, -60, FACE.west),
];

export const NEON_CIRCUIT = Object.freeze({
  id: 'neon-circuit',
  name: 'Neon Circuit',
  blurb: 'Neon stadium: sweeping arms, sliding blocks and jump platforms.',
  halfSize: 80,
  killY: -20,
  barrierResetDelay: 10,
  staticPieces,
  movers,
  barriers,
  boostPads,
  gates,
  capsules,
  abilityPods,
  nav,
  spawns,
  theme: {
    sky: ['#05081a', '#1a0b3a', '#ff2bd6'],
    fog: '#0b0f2e',
    fogDensity: 0.0042,
    floor: '#0c1124',
    cyan: '#19e3ff',
    orange: '#ff7a1a',
    magenta: '#ff2bd6',
    lime: '#b6ff3b',
  },
});
