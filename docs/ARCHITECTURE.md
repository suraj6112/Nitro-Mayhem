# Architecture

These notes are for developers who will extend Nitro Mayhem in later phases. They cover how the code is split, how one frame runs, the conventions everything relies on, and where to change handling or add content.

## The split: `shared/` simulates, `client/` presents

All game rules live in `shared/`: physics, kart handling, combat, abilities, pickups, bots, match rules, gates, barriers and events.

- `shared/` is plain JavaScript plus Rapier. It does not touch the DOM, Three.js or `window`.
- The unit tests run it in Node, and the Colyseus game server (`server/`) runs the same simulation as the only authoritative one (see Online play).
- `client/` only reads simulation state and draws it. It never moves a physics body itself; the only exception is the debug `teleport` used by tests.

```
input devices ──► InputManager.sample() ──► { throttle, steer, handbrake, nitro, recover,
                                                │  ability, cycle, slot }
                                                │   (sanitizeInput validates the same shape;
                                                ▼    online it is quantized and sent)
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
- Online, the server sends the same events to every player (message `e`), and `NetSession` hands them to the same `Game.handleEvent`. The `trailSegment` event exists for this: it tells clients where an electric trail was laid.

## One match (`shared/src/match/`)

`MatchSession.create({ mode, difficulty, seed, playerLook, playerPaint })` builds everything one match needs:
- A `Simulation`, with the player and, in Bot Battle, seven bots on separate spawns.
- A `Match`.
- One `BotBrain` per bot.
- Looks: the player's equipped cosmetics, and a random look for each bot from its own seeded generator.
- In Bot Battle, a `MatchTracker` (see Progression).

The client calls `step(playerInput)` at the fixed rate. The unit tests call it in a loop to play whole matches headless. The game server's `OnlineMatch` does the same, with seats for people and bots.

`MatchSession.step` runs, in order:
1. `direct()`: the match director.
2. Each `BotBrain.think()`.
3. `match.beforeStep()`.
4. `sim.step(inputs)`.
5. `match.afterStep()`, which scores from the step's events.

The client then hands each event to `Game.handleEvent`.

**The director** keeps a few bots sent after the player: 1, 2 or 3 by difficulty (`pressure` in `config/bots.js`).
- Every 1.5 s it counts the bots already focused on the player.
- It tops the number up with the nearest free bots: alive, not fleeing and without an order.
- Each focus lasts 14–22 s.
- It pauses while the player is wrecked or spawn-protected.
- It has its own seeded generator, so replays stay exact.
- Without it, bots in the big arena spent the opening collecting pickups, and the player felt alone.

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

## Progression (`shared/src/progression/`)

Everything about earning lives in `shared/` as pure functions on a plain profile object. The game server builds each online player's report with the same `buildMatchReport`.

- **`MatchTracker`** watches the session's events during a Bot Battle and counts what missions and achievements need beyond the match stats: level-3 drifts, big air, capsules, pods, near misses, gates, abilities used, streaks.
- **`session.report()`** returns the player's line for the finished match: placing, difficulty, stats and per-match bests. Free Drive has no report.
- **`applyMatch(profile, report)`** returns `{ profile, summary }`:
  - Adds XP and coins (`config/progression.js`), lifetime stats and records.
  - Moves the current missions and pays each completed one once.
  - Checks achievements, which pay coins and sometimes an item.
  - The summary is what the results screen shows: totals, parts, level before and after, missions, achievements, records and unlocks.
- **Missions** are drawn per period with a generator seeded from `daily:<date>` or `weekly:<ISO week>`. `refreshMissions(profile, now)` swaps in a new set when the period changes.
- **`purchase` and `equip`** check coins, level and ownership, and return `{ ok, reason }`.
- **`sanitizeProfile`** cleans anything loaded from storage: numbers are clamped, unknown ids dropped, and an equipped item that is not owned falls back to the default.

On the client, `storage/profile.js` loads and saves the profile in LocalStorage (`nitro-mayhem:profile:v1`). The Zustand store holds it; its actions (`recordMatch`, `buyItem`, `equipItem`, `refreshProfile`) call the shared functions and save.

## Online play (`server/`, `shared/src/net/`, `client/src/networking/`)

```
 browser (each player)                                  game server (one process, many rooms)
 ─────────────────────                                  ─────────────────────────────────────
 InputManager ─► NetSession.step(input)   60 Hz         BattleRoom.tick()                60 Hz
                  ├─ quantize, number, keep             ├─ InputGate.next() per person ─┐
                  ├─ NetClient.sendInputs ── 2 per msg ─►│   (rate, order, late inputs)  │
                  ├─ predict own kart                   ├─ OnlineMatch.step(inputs) ◄───┘
                  └─ place other karts (100 ms back)    │    bots think, sim.step, Match scores
                                                        ├─ captureOwn(): your kart after your input
 receive(snapshot) ◄──────── binary, 30 Hz ─────────────┤ every 2nd tick: events, then snapshots
 receiveEvents     ◄──────── msgpack, before it ────────┤
 room.state        ◄──────── Colyseus state, 10 Hz ─────┤ seats, names, scores, phase, host
 receiveReport     ◄──────── at the end of a match ─────┘ XP and coins report per person
```

**Rooms** (`server/src/rooms/BattleRoom.js`)
- One room type, `battle`, filtered by `kind` (`public` or `private`). A private room's id is its code (`matchmaking/roomCodes.js`) and it is hidden from matchmaking; friends join it with `joinById`.
- A room holds one `OnlineMatch` per round (`newRound`): the waiting lobby, then countdown, playing and ended. When the results time runs out, `m.finished` makes the next round. People keep their seats; bots leave.
- Seats `k0`–`k7` always exist as vehicles. An empty seat's kart is taken out of the simulation (`sim.deactivateVehicle`). A person takes an empty seat first, then a bot's. A seat that changes hands gets a new `epoch` (one counter for the whole room, so it never repeats), fresh stats (`Match.setParticipant`) and a respawn.
- The room's synchronised state (`rooms/state.js`) holds what the UI lists: phase, round, code, host, bots on/off, and per seat the kind, name, paint, look, connection and score. Movement never goes through it.
- `updateLock()` closes the room when it is full, and public rooms near the end of a match or during results.

**Messages** (`MSG` in `shared/src/net/protocol.js`)

| Type | Direction | Format | Content |
| --- | --- | --- | --- |
| `i` | client → server | bytes | First sequence number and 1–8 quantized inputs |
| `s` | server → client | bytes | Snapshot: tick, acknowledged input, your seat, phase, round, phase timer, every seat's kart, pickups, orbs, then your own kart in full |
| `e` | server → all | msgpack | Game events since the last snapshot, minus server-only ones (`energy`, barrier events) |
| `r` | server → one | msgpack | `{ round, report }`: that person's match report, sent when the match ends |
| `n` | server → one | msgpack | `{ text }`: a notice, such as why the host cannot start |
| `start` | host → server | none | Start the match in a private room |

Colyseus removes a client that sends a type the room does not handle.

**The codec** (`shared/src/net/codec.js`) writes and reads snapshots and inputs with `ByteWriter`/`ByteReader` (little-endian). `readSnapshot` and `decodeInputs` return `null` for anything malformed instead of throwing. `writeOwnState`/`applyOwnState` carry everything prediction needs to restart a kart exactly: body pose and velocities, drift, nitro, combo, gate cooldowns, status effects, health, energy and loadout. A unit test checks that a kart restored this way drives on identically.

**Inputs** (`server/src/validation/InputGate.js`): one gate per person. `receive()` checks and queues; `next()` hands out one input per step. When no input is waiting it repeats the last one and counts a `debt`; once late inputs pile up beyond one packet it skips that many, so the server takes one step per client input. `settled` is true after a step that used a new input with no debt open, and only then does the room capture the person's own kart state for their snapshots (`captureOwn`). A debt no late input makes up within 8 steps is dropped: that client lost the time, and it corrects once.

**Prediction** (`client/src/networking/NetSession.js`)
- The browser keeps its own `Simulation` with the same arena, combat off. Your kart is dynamic and stepped by your inputs; the other karts are kinematic bodies placed from snapshots, so you bump into them where you see them.
- Each step records your kart's state by sequence number. `reconcile()` compares the snapshot's own state with the record at the acknowledged number. Within tolerance (3 cm, 0.15 m/s, a tiny rotation, same drift state) only the status is copied. Otherwise the kart takes the server's state and the pending inputs are replayed with `stepWorld`; the difference goes into `renderOffset`, which decays at 12 per second.
- Moving hazards run on server time: `tickOffset` (snapshot tick minus acknowledged input) turns an input number into the server tick it will run on.
- Other karts are drawn at `clockTick − 6` (100 ms), between the two snapshots around that tick. A changed warp counter (a respawn or teleport) jumps instead of sliding.
- Events are renamed to the local ids (your seat becomes `player`). Events your prediction already made (drifts, boosts, gates, landings, nitro) are dropped for your kart; events about other karts wait until their drawn kart reaches that tick.
- A new round (`round` or seat in a snapshot changes) makes a new `NetSession`, keeping the input numbering, because the server's gate refuses numbers it has already seen.

**Testing it.** `createGameServer({ port: 0, timings })` starts a server on a free port with short timings; `server/test/room.test.js` drives real rooms with `NetClient` in Node, including a prediction run with simulated lag. The browser tests (`e2e/online.spec.js`) get a server from the Playwright config, open a second browser context as a second player, and use `?lag=` and the browser's offline mode.

**Adding a message:**
1. Add its type to `MSG`.
2. Register a handler in `BattleRoom.onCreate` (an unhandled type disconnects the client), and check everything in it: it comes from the client.
3. On the client, add it to `NetClient`'s handlers and hand it to `Game.wireNet`.
4. Keep anything sent every tick in the binary snapshot, not in msgpack or the synchronised state.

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
- **`camera/ChaseCamera.js`** has a `death` mode: it rises over the wreck, then turns to watch the kart that destroyed you. On the title it orbits the kart. The player can drag to turn it, and on wide screens it pans so the kart sits to the right of the menu.

**Other client effects:**
- **`effects/Effects.js`** turns kart state and events into tyre smoke, skid marks, sparks and flames for every kart within 75 m of the camera. Karts under 60 % health trail damage smoke, and under 30 % they also burn. The particles come from shared `ParticlePool`s.
- **`effects/SpeedLines.js`**: 56 screen-space streaks, built in the vertex shader, drawn after the scene without depth testing.
- **`effects/Confetti.js`**: one `InstancedMesh` of 320 pieces. The vertex shader computes each piece's flight from its launch velocity and the time, so a burst costs no CPU per frame.

## Stadium (`client/src/arenas/stadium.js`)

`ArenaView` builds a `Stadium` around the walls. It is decoration only, with no colliders.

- **Crowd:**
  - Every fan is one instance of a 40-triangle robot in an `InstancedMesh`, with a per-instance colour and seat.
  - The vertex shader animates idle bobbing, the stadium wave and cheers. `Game.cheer(amount)` drives the cheers by setting uniforms.
  - Each preset sets a crowd density: Low 40 %, Medium 70 %, High 100 %.
- **Towers, searchlights and drones:** searchlight and drone beams share one additive cone shader, which also supports instancing. Low hides the searchlights and beams.
- **Budget:** about a dozen draw calls for the whole stadium. The CPU only moves a few drones and lights each frame.

## Kart model and garage (`client/src/vehicles/`, `client/src/garage/`)

`createKartModel(cfg, { paint, finish, look, envMap })` builds a kart from parts:
- `parts/bodies.js`: a shared chassis (cockpit, seat, suspension) and four bodies. Each body returns paint, trim and glow geometry, its exhaust points and a mount for the spoiler.
- `parts/spoilers.js`, `parts/wheels.js`, `parts/drivers.js`: the other slots.
- `parts/shapes.js`: the lofting and merge helpers. Geometry carries only position and vertex colour, with flat shading.

Each combination of body, spoiler and driver is merged into three meshes (paint, trim, glow) and cached with a reference count, so karts with the same parts share geometry. Wheels are cached by item.

`paintMaterial.js` makes the paint: a `MeshStandardMaterial` with `onBeforeCompile`. Finish values (roughness, metalness, reflections, glow) come from `FINISHES`. The decal is drawn in the fragment shader from object-space position and the face normal, so it needs no UVs or textures. All karts share one shader program; only uniforms differ.

`KartView` also uses the look: `trails.js` gives the boost and nitro flame colours, `victory.js` poses the kart's rig for the winner's animation, and `CombatView.explode` uses the wreck style.

**Garage.** `GarageView` is a separate scene (turntable, lights, floor, neon wall) with its own `Effects` and `CombatView`, so trails and wrecks can be previewed. `Game` renders it instead of the arena while the screen is `garage`. `setFrame` tells it which part of the screen the panel leaves free; the camera's view offset centres the kart there. `thumbnail(look, category)` renders a small image into a render target for the item cards and caches it as a data URL.

## Audio (`client/src/audio/`)

All sound is synthesised with the Web Audio API; there are no audio files.

- **`AudioEngine`** owns the `AudioContext` and the mixer:
  - Music bus and effects bus → master gain → compressor → speakers, plus an analyser that measures the output level.
  - Browsers block audio until a gesture. `unlock()` creates the context on the first pointer, key or touch event.
  - It suspends while the tab is hidden.
  - `play(name, params)` runs a recipe from `recipes.js`. Recipes are short functions that wire oscillators, noise and filters for one sound.
  - Sounds pan and fade by distance from the camera.
  - A voice cap keeps busy moments from piling up.
- **`EngineSound`** plays the continuous sounds: the player's engine, whose pitch follows speed through simulated gears; tyre squeal; the nitro roar; and simpler engines for the three nearest bots, panned to where they are.
- **`Music`** is a small synthesizer and step sequencer for the songs in `songs.js`: drums, bass, pad, arpeggio and lead.
  - Notes are scheduled slightly ahead of the audio clock, so timing holds when a frame runs long.
  - It intensifies the battle loop near the end and plays the victory and defeat stingers.
- **`GameAudio`** connects the game to the engine:
  - It maps simulation events to sounds.
  - It picks the music for the screen.
  - It applies the volume settings.
  - It rate-limits crowd roars (`crowd(amount)`, at least 0.5 loud and 1.5 s apart).
- The noise buffer is 2 s long, and one-shot sounds start at a random point in its first half. A noisy sound must therefore stay under about 1.45 s.
- `telemetry().audio` reports the context state, current music, volumes, output level and per-sound play counts. The browser tests check sound through it.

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
- **Bots are tagged.** Every bot participant has `isBot: true`, and every place that shows a name shows the BOT tag. Never present a bot as a real player, online or off.
- **Never trust the client.** The server uses a client's inputs (after the gate), its chosen name if it is a valid guest name, and its look after `sanitizeLook`. Scores, hits, pickups and rewards are worked out on the server.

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

## Adding a cosmetic

1. Add the item to `shared/src/config/cosmetics.js` with its category, name and unlock rule (`default`, `level`, `coins` with a price, or `achievement`).
2. Give it what its category needs: a colour and finish for paint, a pattern for decals, a style for wreck and victory items, and so on. A new body, spoiler, wheel style, head, decal pattern, wreck or victory style also needs its builder or shader case in the client.
3. Run `npm test`: the catalogue and kart-part tests check that every item has what it needs and that its geometry stays in budget.

## Rendering budget

Every texture is a cached canvas texture from `client/src/rendering/textures.js`, and every model is code. There are no asset downloads besides the scripts.

`GameRenderer.adaptResolution` lowers the render scale in 0.1 steps when the frame-time average stays above 1/48 s for 1.5 s, or for only 0.5 s when it is above 1/36 s. It raises the scale by 0.05 after 5 s below 1/57 s. After each step the average restarts, so the next decision uses fresh frames. The floor is each preset's `minRenderScale`.

Combat keeps draw calls in check with instancing: one mesh each for orbs, debris, capsules and pod frames. Eight karts in a bot battle draw about 95–180 calls, depending on the effects on screen.

Triangles in a busy eight-kart battle (Phase 3) peak at about 169k on High, 135k on Medium and 107k on Low. The count includes the shadow pass.
- Each kart is about 5.4k–6.7k triangles, depending on its parts, and is drawn again for shadows.
- The crowd is about 63k triangles on High.

The browser test's budgets per preset (200k, 165k and 130k) leave about 20 % headroom.

Check the per-preset numbers with `npm run test:e2e`, which prints a `[performance]` line.
