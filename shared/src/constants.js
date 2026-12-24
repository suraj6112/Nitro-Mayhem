// Simulation constants shared by the client and the future authoritative server.

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

/** Arcade gravity: stronger than real gravity so jumps feel snappy. */
export const GRAVITY = -24;

export const WORLD_UP = Object.freeze({ x: 0, y: 1, z: 0 });

/** Local axes of every vehicle: forward is -Z, right is +X, up is +Y. */
export const LOCAL_FORWARD = Object.freeze({ x: 0, y: 0, z: -1 });
export const LOCAL_RIGHT = Object.freeze({ x: 1, y: 0, z: 0 });
export const LOCAL_UP = WORLD_UP;

/** Collision group bits (Rapier uses 16 membership bits and 16 filter bits). */
export const GROUP = Object.freeze({
  STATIC: 0x0001,
  VEHICLE: 0x0002,
  PROP: 0x0004,
  MOVER: 0x0008,
  // A kart in Phase Shift: it only touches the static arena and drivable platforms.
  PHASED: 0x0010,
  // Moving floors a kart drives on: lift bridges, crumbling tiles. Not a hazard.
  PLATFORM: 0x0020,
});

export const ALL_GROUPS = 0xffff;

export const interactionGroups = (membership, filter = ALL_GROUPS) => ((membership & 0xffff) << 16) | (filter & 0xffff);

/** Groups a wheel ray can stand on. */
export const WHEEL_RAY_GROUPS = interactionGroups(
  ALL_GROUPS, GROUP.STATIC | GROUP.MOVER | GROUP.PROP | GROUP.VEHICLE | GROUP.PLATFORM,
);

/** Wheel rays of a phased kart: it drives through karts, props and moving hazards, not through the floor. */
export const PHASED_WHEEL_RAY_GROUPS = interactionGroups(ALL_GROUPS, GROUP.STATIC | GROUP.PLATFORM);

/** What a phased kart's body still touches. */
export const PHASED_BODY_FILTER = GROUP.STATIC | GROUP.PLATFORM;

/** The ground a kart can stand on, fixed or moving (bots look for holes with it). */
export const GROUND_RAY_GROUPS = interactionGroups(ALL_GROUPS, GROUP.STATIC | GROUP.PLATFORM);

/** What a projectile bursts against (karts are tested separately). */
export const PROJECTILE_RAY_GROUPS = interactionGroups(ALL_GROUPS, GROUP.STATIC | GROUP.MOVER | GROUP.PROP);

/** Line-of-sight and navigation rays only consider the fixed arena. */
export const STATIC_RAY_GROUPS = interactionGroups(ALL_GROUPS, GROUP.STATIC);

/** Groups the camera avoids clipping through (vehicles and loose props are ignored). */
export const CAMERA_RAY_GROUPS = interactionGroups(ALL_GROUPS, GROUP.STATIC | GROUP.MOVER | GROUP.PLATFORM);

export const MS_TO_KMH = 3.6;
