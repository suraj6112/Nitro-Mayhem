# Architecture

These notes are for developers who will extend Nitro Mayhem in later phases. They cover how the code is split, how one frame runs, the conventions everything relies on, and where to change handling or add content.

## The split: `shared/` simulates, `client/` presents

All game rules live in `shared/`: physics, kart handling, combat, abilities, pickups, bots, match rules, gates, barriers and events.

- `shared/` is plain JavaScript plus Rapier. It does not touch the DOM, Three.js or `window`.
- The unit tests run it in Node, so the future Colyseus server can run the same simulation and stay authoritative.
- `client/` only reads simulation state and draws it. It never moves a physics body itself; the only exception is the debug `teleport` used by tests.

```
input devices ──► InputManager.sample() ──► { throttle, steer, handbrake, nitro, recover,
                                                │  ability, cycle, slot }
                                                │   (sanitizeInput validates the same shape
                                                ▼    for network input later)
          MatchSession.step(playerInput)   60 Hz, fixed
            ├─ BotBrain.think() per bot ──► the bots' inputs (same shape as the player's)
            ├─ Match.beforeStep()            countdown, input lock
            ├─ Simulation.step(inputs)
            └─ Match.afterStep()             timer, scoring from this step's events
                                                │
                       state (prev/curr pose) ──┼── events [{ type, vehicleId, ... }]
                                                ▼
   KartView / ArenaView / CombatView / ChaseCamera / Effects / WorldLabels / Minimap /
   HUD store  (every frame; HUD 20 times a second)
```

## One simulation step (`shared/src/sim/Simulation.js`)

`step(inputs)` takes a map of vehicle id to input and runs, in this order:

1. Clears last step's `events`.
2. `ArenaPhysics.preStep`: sets the next pose of kinematic movers (sliders, sweepers). Poses come from the pure function `moverPose(def, time)`.
3. `CombatSystem.preStep`: counts down status effects (shield, phase, slow, scramble and so on), spawn protection and damage cooldowns, and emits `abilityEnd` or `protectionEnd` when one runs out.
4. `VehicleSim.preStep` for each kart, in this order. While `sim.inputLocked` is set (countdown, match over), every kart gets neutral input.
   - Raycast suspension, with spring-damper impulses at the four wheel mounts.
   - Drive and brake.
   - Lateral grip.
   - Drift charge.
   - Nitro.
   - Downforce.
   - Steering yaw, or air control while airborne.
   - Kill plane and manual recover.
5. `AbilitySystem.preStep`: reads the ability, cycle and slot buttons (edge-triggered, so holding fires once) and fires abilities through `tryActivate`. It also lays electric-trail segments.
6. `world.step(eventQueue)`: Rapier integrates.
7. Contact-force events become `VehicleSim.onImpact` and `CombatSystem.onContact`. Impacts can break a drift or combo, shake the camera, and do ram or hazard damage.
8. `time` and `tick` advance.
9. `VehicleSim.postStep`:
   - Takes the pose snapshot (`prevPos/prevRot` → `currPos/currRot`).
   - Detects boost pads and gate crossings.
   - Updates the nitro meter.
   - Auto-flips a kart that is upside down.
10. `AbilitySystem.postStep`: moves plasma orbs and checks their hits, and applies electric-trail contacts.
11. `PickupSystem.postStep`: energy capsules and ability pods, and their respawns.
12. `CombatSystem.postStep`: energy rewards from this step's drift, landing and gate events, health regeneration, respawns and near misses.
13. `ArenaPhysics.postStep`: detects broken barriers and resets them after `barrierResetDelay`, once no kart is near.

The step is deterministic for the same inputs; a unit test checks this. Rapier's compat build is the same in Node and the browser.

Events emitted:

| Group | Events |
| --- | --- |
| Driving | `landed`, `nitroStart`, `nitroEmpty`, `driftStart`, `driftTier`, `driftEnd`, `comboEnd`, `comboBroken`, `impact`, `boostPad`, `gate`, `recovered` |
| Arena | `barrierBroken`, `barrierReset`, `pickup`, `pickupSpawn` |
| Abilities | `ability`, `abilityEnd`, `abilityDenied`, `abilityGained`, `abilitySelected`, `statusApplied`, `orbBurst`, `orbFizzle`, `shieldBroken` |
| Combat | `damage`, `damageBlocked`, `ram`, `destroyed`, `respawned`, `protectionEnd`, `energy`, `nearMiss` |
| Match | `countdown`, `matchStart`, `finalCountdown`, `matchEnd` |

- `Match.afterStep` scores from `damage`, `destroyed` and `driftEnd`.
- `Game.handleEvent` in the client turns events into effects, camera shake, HUD toasts, the kill feed and banners.
- Online play in Phase 5 can send the same events to clients.

## One match (`shared/src/match/`)

`MatchSession.create({ mode, difficulty, seed })` builds everything one match needs:
- A `Simulation`, with the player and, in Bot Battle, seven bots on separate spawns.
- A `Match`.
- One `BotBrain` per bot.

The client calls `step(playerInput)` at the fixed rate. The unit tests call it in a loop to play whole matches headless, and the Phase 5 server can do the same.

- **`Match`:**
  - Runs the countdown, holding karts still through `sim.inputLocked`.
  - Runs the timer.
  - Keeps per-kart stats: score, eliminations, deaths, assists, damage, drift points, streaks.
  - `standings()` sorts by score, then eliminations, then fewest deaths, then damage.
  - `end()` locks input and sets `sim.combat.enabled = false`, so karts that coast on after the whistle cannot change the result.
- **Randomness:** the seed drives every random choice, so a seed replays a match exactly.
  - `sim.rng` covers loadouts, respawn choice and bot decisions.
  - A second generator from the same seed covers spawn order and which bots play.
  - Nothing in `shared/` calls `Math.random`.
- **Free Drive** is the same session with no bots, no timer and combat disabled.

## Combat (`shared/src/combat/`)

- **`CombatSystem`:**
  - Health and damage, including ram and hazard damage from contacts.
  - Shields that absorb damage first.
  - Kill and assist credit, including the last attacker for falls and hazards.
  - Destruction: the kart's body leaves the world.
  - Respawn at the safest free spawn, spawn protection, regeneration and near misses.
  - Per-kart timers live in `vehicle.fx` (`shield`, `shieldHp`, `protect`, `phase`, `ram`, `trail`, `slow`, `scramble` and others).
- **`AbilitySystem`:**
  - Loadouts: three slots, a selected slot, cooldowns.
  - Firing, with refusal reasons (`energy`, `cooldown`, `phased`, `locked`).
  - Every ability's behaviour.
  - Plasma orbs are simulated as points with homing and ray checks, not physics bodies.
  - Electric trails are lists of segments.
- **`PickupSystem`:** capsules and pods from the arena file. A kart that cannot use one drives through and leaves it.

All the numbers live in `shared/src/config/`, so balance changes need no code changes:
- `abilities.js`: cost, cooldown, radius, damage, duration, description, counter.
- `combat.js`: health, ram and hazard damage, respawn, scoring, energy rewards.
- `bots.js`: difficulty, personalities, roster.
- `match.js`: modes.

**Phase Shift** moves the kart's collider into the `PHASED` group. That group only collides with `STATIC`, and its wheel rays only hit `STATIC`, so the kart passes through karts, barriers and hazards but still drives on the arena.

## Bots (`shared/src/bots/`)

A bot is a `BotBrain` that only produces input, exactly like the player. Bots obey every rule the player does, and the same code can run on the server.

- **`NavGraph`:**
  - Built from the arena's `nav` data and checked against the real colliders.
  - Each node sits on a real surface, clear of walls.
  - Links are `walk`, `ramp`, `jump` or `drop`.
  - A* plans routes between levels.
- **`BotBrain` layers:**
  - `decide()`: a roam, hunt, attack and flee state machine at the bot's reaction rate. It picks a target or goal and the abilities to use.
  - `steer()`: every step, pure pursuit along the path or at the target, with wall feelers, drifting and nitro.
  - `unstick()`: backs out of walls and recovers when overturned.
- **Difficulty** sets skill: reaction, steering noise, aim error, ability use, drift skill and target lead.
- **Personality** sets intent: aggression, pickups, when to flee, preference for hurt targets, ramming, stunts.

## One browser frame (`client/src/core/`)

`FixedLoop` runs on `requestAnimationFrame`:

- It accumulates real time and calls `Game.step()` in fixed 1/60 s steps. A frame runs at most 5 steps, and a gap longer than 0.25 s is clamped, so a backgrounded tab does not fast-forward.
- It then calls `Game.render(alpha)`, where `alpha` is how far the frame is between the last two steps.

Views interpolate `prevPos → currPos` with `alpha`, so motion is smooth at any refresh rate. Physics runs at exactly 60 Hz.

React only renders menus and the HUD. The game loop pushes HUD numbers into the Zustand store 20 times a second, not every frame, so React never sits in the hot path. The minimap is a 2D canvas redrawn 12 times a second.

**Sessions.** `Game` owns one `MatchSession` at a time:
- `loadSession` builds a new session (with a random seed).
- `swapSession` swaps it in whole, with a `KartView` per kart.
- The title screen runs a Free Drive session behind the menu. PLAY builds a Bot Battle session and swaps it in. Play again and Restart build a fresh one.

**Client views for combat:**
- **`effects/CombatView.js`** draws:
  - Orbs, trails, ability rings and columns.
  - Kart explosions, using instanced debris.
  - Pickups, using instanced capsules.
  - It reacts to simulation events through `onEvent`.
- **`vehicles/KartView.js`** adds the shield bubble and the Phase Shift ghost material.
- **`ui/WorldLabels.js`** places DOM nameplates (name, BOT tag, health) and floating damage numbers over the canvas. They are pooled, so there is no DOM churn per hit.
- **`ui/Minimap.js`** paints the arena once, then draws karts and pods on top.
- **`camera/ChaseCamera.js`** has a `death` mode: it rises over the wreck, then turns to watch the kart that destroyed you.

## Conventions

- **Axes:** +Y is up. A kart's forward is −Z, right is +X.
- **Yaw:** 0 faces −Z (north on the arena), and positive yaw turns left. `math.yawFromDirection(dx, dz)` and `math.quatFromYaw(yaw)` follow this, and so do the `FACE` constants in arena files.
- **Units:** metres, seconds, m/s. The HUD shows km/h (`MS_TO_KMH`).
- **Collision groups** (`shared/src/constants.js`):

  | Group | Bit |
  | --- | --- |
  | STATIC | 1 |
  | VEHICLE | 2 |
  | PROP (barrier blocks) | 4 |
  | MOVER | 8 |
  | PHASED (a kart in Phase Shift) | 16 |

  Wheel rays hit STATIC, MOVER, PROP and VEHICLE, so karts can drive over blocks and each other. Camera rays hit STATIC and MOVER only, so the camera does not snap in front of loose blocks. Plasma orbs check STATIC, MOVER and PROP, so they burst on walls and barriers.
- **Inputs** are always sanitized: axes are clamped to [−1, 1], NaN becomes 0, and buttons are strict booleans.
- **Bots are tagged.** Every bot participant has `isBot: true`, and every place that shows a name shows the BOT tag. Never present a bot as a real player.

## Tuning the kart (`shared/src/config/vehicles.js`)

Each group in the Phantom config controls one part of the feel:

| Group | Controls |
| --- | --- |
| `suspension` | Ride height, bounce and landing softness |
| `engine` | Top speed, acceleration curve, braking, reverse and coasting drag |
| `steering` | Yaw rate, how it falls off at speed, how fast the wheel turns and returns, and the slow pivot when stalled against a wall |
| `grip` | How hard the tyres resist sliding; `redirect` turns lost sideways speed into forward speed |
| `drift` | Slide grip and yaw while drifting, tier charge times, the boost and nitro paid out per tier, points, and the combo window |
| `nitro` / `boost` | Meter drain and regeneration, extra acceleration, and the top-speed multiplier |
| `air` | Self-levelling strength and air steering |
| `impact`, `recovery` | When a hit breaks a drift; when and how a flipped kart is reset |

After a change, run `npm test`. The handling tests check measurable feel targets, for example:

- Drift slip stays between 0.25 and 0.75 rad.
- The kart turns sharper at medium speed than at top speed.
- Jumps reach their gates.
- No tunnelling at nitro speed.

## Adding an arena

An arena is one data file in `shared/src/config/arenas/`, modelled on `neonCircuit.js`:

- **`staticPieces`:** pieces built with `box`, `ramp` and `pillar`, each with a style.
- **`movers`:** sliders and sweepers.
- **`barriers`:** walls of breakable blocks.
- **`boostPads`**, **`gates`** and **`spawns`**.
- **`theme`:** colours and fog.

`ArenaPhysics` builds colliders from this data, and `client/src/arenas/ArenaView.js` builds the visuals from the same data. Geometry and collision cannot drift apart.

Static visuals are merged into a few meshes per material, and barrier blocks are one `InstancedMesh`, which keeps draw calls around 60–100.

## Adding an ability

1. Add its data to `shared/src/config/abilities.js`: name, description, counter, cost, cooldown, colour and numbers.
2. Add a method named after its id to `AbilitySystem`. `tryActivate` calls it after paying the cost. If the effect lasts, add a timer to `vehicle.fx` and count it down in `CombatSystem.preStep`.
3. Emit events for what players need to see, and handle them in `CombatView.onEvent`.
4. Add an icon to `client/src/ui/AbilityIcon.jsx`.
5. Teach `BotBrain.useAbilities` when to use it.
6. Add a unit test in `shared/test/combat.test.js` that checks the effect on a real target kart, and that its counter works.

## Rendering budget

Every texture is a cached canvas texture from `client/src/rendering/textures.js`, and every model is code. There are no asset downloads besides the scripts.

`GameRenderer.adaptResolution` lowers the render scale in 0.1 steps when the frame-time average stays above 1/48 s for 1.5 s, or for only 0.5 s when it is above 1/36 s. It raises the scale by 0.05 after 5 s below 1/57 s. After each step the average restarts, so the next decision uses fresh frames. The floor is each preset's `minRenderScale`.

Combat keeps draw calls in check with instancing: one mesh each for orbs, debris, capsules and pod frames. Eight karts in a bot battle draw about 95–180 calls, depending on the effects on screen.

Check the per-preset numbers with `npm run test:e2e`, which prints a `[performance]` line.
