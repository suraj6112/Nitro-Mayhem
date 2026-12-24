# Development log

Last updated: 2026-12-24

## Status

| Phase | Scope | State |
| --- | --- | --- |
| 1. Driving Prototype | Project setup, one kart, one arena, driving, drifting, camera, collisions, ramps, boost pads | **Done and tested** |
| 2. Offline Combat | Seven bots, abilities, drift energy, health and destruction, scoring, a full three-minute match | **Done and tested** |
| 3. Visual Polish | Better models and arena art, animations, professional UI, sound effects | **Done and tested** |
| 4. Progression | XP, coins, 3D garage, unlockables, missions and achievements | **Done and tested** |
| 5. Multiplayer | Authoritative Colyseus server, matchmaking, private rooms, prediction, reconnects, anti-cheat | **Done and tested**; waiting for the owner's review |
| 6. Content Expansion | More arenas, vehicle classes, abilities and modes; balancing | **In progress.** 6.1 vehicle classes: done and tested. 6.2 Volcano Core: done and tested offline, waiting for the owner's review. Next: arenas online, then the other three arenas |
| 7. Production Readiness | Performance, bug fixing, portal SDK, production builds, backend deployment docs, store metadata | Not started |

## Phase 1: completed features

**Project**
- npm workspaces monorepo:
  - `shared/` holds the simulation and runs in Node and the browser.
  - `client/` holds the game (Vite, Three.js, React, Zustand).
  - `e2e/` and `docs/` hold browser tests and architecture notes.

**Kart: the Phantom**
- Original procedural model: extruded hull, wings, side pods, exhausts, a small robot driver, lathe-turned wheels and underglow.
- Animated parts:
  - Wheels spin and steer, and counter-steer while drifting.
  - Suspension travels with the ground.
  - The body rolls and pitches.
  - A small hop starts each drift.
  - Brake and tail lights, and exhaust colour that changes with nitro and boost.

**Handling** (`shared/src/vehicle/VehicleSim.js`)
- Raycast suspension with spring-damper wheels.
- Acceleration curve, braking and reverse, and coasting drag.
- Steering that is sharper at medium speed than at top speed, plus a slow pivot when stalled against a wall.
- Drifting on Space while steering:
  - Slip angle of about 29° at full lock.
  - Counter-steer widens the line.
  - Three charge tiers. Each pays out a speed boost, nitro and points.
  - Chained drifts build a combo up to 3×. A side hit into a wall breaks the combo.
- Nitro meter:
  - Fills slowly over time, from drift payouts and from energy gates.
  - Shift burns it for extra acceleration and a higher top speed.
- Air control:
  - The kart self-levels and can steer a little in the air.
  - A "BIG AIR" toast appears for long jumps.
- Recovery:
  - Automatic flip recovery after 1.3 s upside down.
  - R recovers manually when slow.
  - Falling below the kill plane respawns the kart.

**Arena: Neon Circuit** (`shared/src/config/arenas/neonCircuit.js`)
- 160 m square arena with chamfered corners and a raised central plaza. The plaza has ramps, kickers and a core tower.
- Two elevated skyways with ramps and kickers.
- Field kickers, pylons and light posts.
- Hazards and pickups:
  - Two sliding blocks and two rotating sweeper arms.
  - Four breakable barrier walls that reset after 10 s.
  - Eight boost pads.
  - Six energy gates that refill nitro.
- City backdrop: skyline, billboards with fictional brands, neon arches and a starfield. Every texture is generated in code.

**Camera**
- The chase camera blends the kart's heading with its direction of travel. It follows the direction of travel more closely while drifting.
- It pulls in when a wall is in the way.
- Field of view widens with speed and boost.
- Trauma shake on impacts and landings, which players can turn off.
- The title screen uses a slow orbit.

**Effects**
- Tyre smoke, skid marks, drift sparks coloured by tier, and exhaust flames.
- Bursts for impacts, landings, pads, gates, barrier smashes and respawns.

**UI**
- Title screen with one-click DRIVE, a settings panel and a controls card.
- HUD:
  - Speedometer and segmented nitro meter.
  - Drift tier and combo meter.
  - Event toasts.
  - Recover hint and pause button.
  - Controls help card that hides after 9 s.
- Pause menu: Resume, Restart, Quit to title, settings and controls.
- Settings persist in LocalStorage:
  - Graphics: Low, Medium or High.
  - Camera shake.
  - Show FPS.
- Error screens explain the cause and offer Reload. There are separate messages for:
  - Startup failure.
  - WebGL unavailable.
  - Graphics context lost and not restored.

**Input**
- Keyboard: read by physical key position. Held keys are released when the window loses focus or the tab is hidden.
- Gamepad: standard mapping.
- Touch:
  - Steering pad on the left half of the screen.
  - GAS, BRAKE, DRIFT and NITRO buttons that work with several fingers at once.
  - A RECOVER button appears when the kart is flipped.
- The game auto-pauses when the tab is hidden.

**Rendering**
- Three.js with ACES tone mapping, shadows that follow the kart, and bloom.
- Reflections are applied per material.
- Merged static geometry and instanced barrier blocks.
- Three graphics presets, with dynamic resolution on all of them.

**Robustness**
- Fixed 60 Hz deterministic simulation with interpolated rendering.
- Recovers from a WebGL context loss:
  - The game pauses and shows a "Restoring graphics" overlay.
  - After the restore it rebuilds post-processing, shadow maps and the environment map.
  - If the context never returns within 10 s, it shows a reload screen.

## Phase 2: completed features

**Bot Battle match** (`shared/src/match/`, `shared/src/config/match.js`)
- The player plus seven bots. The bots are picked at random from a roster of ten original robots (Rivet, Glitch, Sprocket, Volt-9, Torque, Pixel, Nova, Cog, Fuse, Ziggy), each with its own paint and spawn.
- Timing:
  - A 3-second countdown with every kart held still.
  - A 3-minute timer; the last 10 seconds are announced.
  - At the end, a FINISH banner, then the results screen 2.6 s later.
- Karts coast on after the final whistle, but nothing they hit counts any more.
- Scoring:
  - 100 points per elimination, 40 per assist.
  - Standings sort by score, then eliminations, then fewest deaths, then damage.
  - Kill streaks show banners, from DOUBLE TAKEDOWN up to MAYHEM MACHINE.
- `MatchSession` bundles the simulation, the match rules and the bots. It runs headless in Node, so the unit tests play whole matches, and the Phase 5 server can run the same code.
- All randomness comes from one seed, so the same seed replays the same match.

**Health, damage and destruction** (`shared/src/combat/CombatSystem.js`, `shared/src/config/combat.js`)
- Health:
  - 100 health per kart.
  - After 6 s without taking damage, a kart repairs 5 health per second.
- Ramming:
  - Damage grows with closing speed above 7 m/s, up to 22 per hit.
  - The kart that did the ramming takes a quarter of that.
  - Nose-first hits do 20 % more.
- Moving hazards (sliders, sweepers) do damage.
- Credit for kills and assists:
  - A kart that dies to a hazard or a fall is credited to whoever last hit it within 6 s.
  - Dealing 15 or more damage within 6 s of a kill earns an assist.
- Destruction:
  - The kart breaks into fragments in its own paint, with sparks, smoke and an energy explosion.
  - The wreck leaves the physics world.
- Respawn:
  - After 3 s, at a spawn at least 22 m from live enemies when one is free.
  - 3 s of spawn protection, shown as a bubble.
  - Attacking ends the protection early, so it cannot be used to camp a spawn.
- Free Drive turns combat off; a fall respawns at once.

**Abilities** (`shared/src/combat/AbilitySystem.js`, `shared/src/config/abilities.js`)

| Ability | Cost | Cooldown | Effect | Counter |
| --- | --- | --- | --- | --- |
| Plasma Orb | 20 | 4 s | Slow orb (30 m/s, 3 s life) that homes gently and bursts for 26 damage | Steer away; Energy Shield blocks it; Phase Shift passes through |
| Shockwave | 30 | 7 s | 12 m ring that shoves karts away; 18 to 6 damage by distance | Keep your distance; Energy Shield absorbs it |
| Magnetic Pulse | 30 | 9 s | Pulls karts within 15 m in and scrambles their steering; 8 damage | Leave the radius; shielded or phased karts are immune |
| Gravity Flip | 35 | 10 s | Launches karts within 11 m into the air, where they cannot steer; 12 damage | Short range; karts self-level and land on their wheels |
| Nitro Ram | 25 | 9 s | 2.6 s of overdrive: 1.6× speed, 1.7× ram damage, immune to ram damage | Sidestep the straight line; Energy Shield |
| Electric Trail | 25 | 11 s | A 4 s trail that slows karts to 55 % for 1.5 s and zaps them for 5 | Drive around it or jump over it |
| Phase Shift | 25 | 12 s | 2.5 s passing through karts, barriers and hazards, untouchable | Short; a phased kart cannot attack |
| Energy Shield | 25 | 12 s | 4.5 s bubble that absorbs 45 damage and blocks pulls, slows and launches | Breaks after 45; does not stop knockback |

- Loadout:
  - Three slots.
  - Every kart starts with the Plasma Orb and one random ability.
  - Six ability pods in the arena add another; each respawns after 12 s.
  - Picking up an ability you already have refunds 20 energy instead.
- A refused ability says why: not enough energy, still cooling down, or phased. The HUD slot shakes.
- Ability buttons are edge-triggered inside the simulation, so holding E fires once.

**Drift energy** (EN bar, 0 to 100, starting at 50)
- Released drifts pay 10, 20 or 32 by tier, multiplied by the combo.
- Clean landings after at least 0.6 s in the air pay 6 plus 10 per second of air time, up to 24.
- Energy gates pay 20.
- Energy capsules pay 20. There are 22 in the arena, and each respawns after 8 s.
- Near misses:
  - An orb passing close by pays 7.
  - Passing an enemy within 3.2 m at 14 m/s or more pays 6.
  - Near-miss rewards have a 2 s cooldown.
- A sideways wall hit breaks the drift combo, as in Phase 1.

**Bots** (`shared/src/bots/`, `shared/src/config/bots.js`)
- Bots only produce input, exactly like the player, so they follow every rule the player does.
- Navigation graph:
  - Built from the arena's navigation data and checked against the real colliders.
  - A* routes that use ramps, jumps and drops between levels.
  - Routes detour around the sweeper hazards when the detour is short.
- Brain layers:
  - `decide()`: a state machine (roam, hunt, attack, flee) that runs at the bot's reaction rate.
  - `steer()`: pure pursuit with wall feelers, drifting and nitro.
  - `unstick()`: backs out of walls and recovers a flipped kart.
- Difficulty (Easy, Normal, Hard):
  - Reaction time: 0.75, 0.4 or 0.2 s.
  - It also sets steering accuracy, aim error, how often a bot takes a chance to use an ability, drift skill, target lead and awareness range.
- Six personalities:

  | Personality | What it does |
  | --- | --- |
  | Brawler | Rams |
  | Hunter | Picks on hurt karts |
  | Collector | Goes for pickups |
  | Stuntman | Takes jumps and gates |
  | Trickster | A bit of everything |
  | Tank | Rarely flees |

- Target choice:
  - Each bot scores every enemy by distance, health, its own personality and who last hit it.
  - It avoids piling onto a kart that two others are already fighting, so bots fight each other and do not all chase the player.
  - It ignores karts with spawn protection.
- A **BOT** tag shows on every nameplate, the scoreboard, the kill feed and the results.

**Combat visuals** (`client/src/effects/CombatView.js`, `client/src/vehicles/KartView.js`)
- Ability effects:
  - Plasma orbs with a soft halo and a spark trail.
  - Shockwave, pulse and flip rings, each with a slim light column.
  - A soft-edged electric trail beam.
  - A Fresnel shield bubble.
  - A see-through ghost material for Phase Shift.
- Kart explosions: 16 instanced fragments per kart that fall and bounce, plus sparks and smoke.
- Pickups: spinning capsules with halo rings, and boxed ability pods. Both pop back in when they respawn.
- Nameplates over each kart, from DOM labels: name, BOT tag and health bar.
- Floating damage numbers. Your own hits are larger, and shield-absorbed damage shows in blue.
- Death camera: rises over the wreck, then turns to watch the kart that destroyed you.

**HUD and results** (`client/src/ui/`)
- Match information:
  - Match timer.
  - Live scoreboard for all eight drivers.
  - Kill feed with the cause of each kill.
  - Minimap with kart arrows and ability pods.
  - A "BOT BATTLE · NORMAL" mode chip.
- Your kart:
  - Health and energy bars, with a mark showing the selected ability's cost.
  - Status chips: shield, protected, phased, Nitro Ram, trail, slowed, scrambled.
  - Ability bar with a cooldown sweep. Slots can be clicked or tapped.
- Hit and damage feedback:
  - A hit marker.
  - Arrows showing which direction damage came from.
  - A red vignette at low health.
- Banners and overlays:
  - Countdown and GO.
  - Streak and final-countdown banners.
  - A death overlay with the respawn countdown.
- The results screen:
  - Shows "Victory!" or "Match over" and your place.
  - Lists rank, score, eliminations, deaths, assists, damage and drift points for every driver.
  - Has Play again and Main menu.
  - There are no XP, coins or other buttons that would not work yet.

**Input and menus**
- Ability keys:
  - Keyboard: E or Enter uses the ability, Q cycles, 1, 2 and 3 select a slot.
  - Gamepad: B uses, LB cycles.
- Touch:
  - Ability and cycle buttons appear in Bot Battle.
  - The steering zone narrows to 40 % of the screen so the thumb buttons fit.
- Title screen:
  - PLAY starts Bot Battle at the chosen difficulty, which is saved with the settings.
  - A Free Drive button.
  - Settings.
- The pause menu restarts the match and lists your abilities with their counters.

## Phase 3: completed features

**Sound and music** (`client/src/audio/`)
- Everything is synthesised in code with the Web Audio API. There are no audio files.
- Sounds:
  - The engine follows speed and gears.
  - Tyre squeal, impacts and a sound for every ability.
  - A stadium crowd that roars at GO, at takedowns, at big air, at level-3 drifts and at the final whistle. It roars loudest when the player is involved. Small moments do not trigger it, and it waits at least 1.5 s between roars.
- Music: two original loops (menu and battle). The battle loop intensifies in the last seconds, and the match ends on a victory or defeat stinger.
- Settings has music volume, effects volume and mute. M also mutes.
- The browser allows audio only after the player's first click, key or touch. The audio starts then, and it pauses while the tab is hidden.

**New kart model** (`client/src/vehicles/`)
- Lofted low-poly body with sidepods, wings, suspension arms, treaded tyres on 5-spoke rims, and a robot pilot.
- The pilot looks into turns and drifts, leans with the body and nods on landings.

**Stadium around the arena** (`client/src/arenas/stadium.js`)
- Grandstands on all four sides with a robot crowd:
  - About 1,570 fans on High, 70 % of that on Medium and 40 % on Low.
  - The fans bob idly, run a stadium wave on the title screen, during the countdown and after the final whistle, and jump up when the game cheers.
  - All of it animates in the vertex shader. Each fan is 40 triangles.
- Wall posts with holo banners, and energy conduits along the walls.
- Four corner towers with neon edges and sweeping searchlights.
- Drones circle overhead with glowing rotors and scanning light beams.
- The whole stadium is about a dozen draw calls. Low hides the searchlights and drone beams.
- The city skyline now keeps clear of the stadium. Before, its nearest buildings hid the corner towers.

**Particles and effects** (`client/src/effects/`)
- Damage smoke:
  - A kart under 60 % health trails grey smoke from its engine.
  - Under 30 % the smoke turns black and flames appear.
- Speed lines:
  - Screen-space streaks show near top speed.
  - They are stronger during nitro and boosts, cyan with nitro and orange during Nitro Ram.
  - They are off in the other camera modes and while wrecked.
- Confetti:
  - 320 paper pieces burst over the winner when a match ends.
  - The pieces fall with drag and sway, flash as they turn, and fade after 6 s.
  - All of it runs on the GPU.

**Interface** (`client/src/ui/`)
- Results screen:
  - A podium for the top three, in their paint colours. The player's own block is marked.
  - Scores count up.
  - Awards: Most takedowns, Drift king, Most damage and Best streak.
  - The standings table rows come in one after another.
  - On phones the layout compacts so nothing needs scrolling.
- Title screen:
  - The logo slides in and the menu follows.
  - The NITRO logo glows gently, and the Play button catches the light every few seconds.
  - Dragging on the arena turns the camera around the kart. A released drag keeps spinning briefly.
  - On wide screens the camera shifts so the kart is not behind the menu.
- Settings on the title now open in a dialog, closed with Done or Esc. It fits a 1280×720 screen. On landscape phones it uses two columns and needs no scrolling. Before, the panel opened inside the menu and its sound controls fell below the bottom of a 720 px screen.
- Health bar: lost health shows as a pale trail that drains after a moment, so a hit is easy to read.
- Loading screen: a moving sheen on the bar and a random tip, written for keyboard or touch.
- Pause and other overlays fade in. The HUD fades in at the start.
- Scoreboard: a lighter background and clearer text, so the arena shows through.
- With the system's "reduce motion" setting, the entrance animations become simple fades.

**Fixes from the owner's first phone and desktop test** (2026-12-23)
- **Phone: the controls covered the screen.**
  - *Cause:* buttons and HUD had fixed pixel sizes. With the browser's address bar showing, a phone in landscape has about 275 CSS px of height, and the buttons took three quarters of it.
  - *Fix:* buttons now size from the screen height and sit in an arc in the right corner. The HUD scales with the height.
  - *What changed on touch screens:* the scoreboard shows the top three and the player. The ability bar and speedometer are gone. The NITRO button's ring shows the tank, and NEXT shows the next ability.
- **Phone: landscape and fullscreen only.**
  - Play, Free Drive and Resume request fullscreen and a landscape lock.
  - Leaving fullscreen in a match pauses it behind a "Back to fullscreen" gate.
  - Portrait shows a "Turn your phone sideways" gate.
  - Where fullscreen cannot work (iPhone Safari, or an embedding page that forbids it), only landscape is required.
  - Code: `client/src/core/screenMode.js` and `client/src/ui/MobileGate.jsx`.
- **Desktop: "bots don't come."**
  - Bots did spawn and fight, but in the big arena they spent the opening collecting pickups.
  - A scripted player who drove around for 25 s never had a bot within 25 m, and nobody scored.
  - *Fix:* a match director in `MatchSession` keeps 1, 2 or 3 bots (Easy, Normal, Hard) sent after the player. A focused bot always knows where the player is.
  - *After the fix:* in the same browser check, bots reached the player within about 5 s, and again about 5 s after each respawn.

## Phase 4: completed features

**Player profile** (`shared/src/progression/`, `client/src/storage/profile.js`)
- XP, level (1 to 50), coins, owned and equipped cosmetics, lifetime stats, personal records, achievements and the current missions.
- Saved in the browser's LocalStorage under `nitro-mayhem:profile:v1`. A damaged or edited save is cleaned on load: unknown items, negative numbers and missing fields are fixed, and the default items are always owned.
- Level n needs 300 + 60 × (n − 1) XP to reach the next level.

**Match rewards** (`shared/src/config/progression.js`)
- Only finished Bot Battles pay. Free Drive and quitting mid-match pay nothing.
- Every finished match pays something, win or lose:
  - XP: 100 for finishing, 25 per takedown, 10 per assist, up to 60 for damage, up to 50 for drift points, and 15–120 for the finishing place.
  - Coins: 20 for finishing, 5 per takedown, 2 per assist, and 5–40 for the finishing place.
  - Easy pays × 0.75, Normal × 1, Hard × 1.35.
- A `MatchTracker` in `MatchSession` counts what the missions and achievements need: wins, top-3 finishes, level-3 drifts, big air, energy capsules, ability pods, near misses, energy gates, wins without being wrecked and takedown streaks.

**Missions and achievements**
- 3 daily missions from a pool of 12, new at local midnight.
- 3 weekly challenges from a pool of 8, new on Monday at local midnight.
- The draw is seeded by the date, so it stays the same all day.
- 20 permanent achievements with coin rewards. Five of them also give a cosmetic that cannot be bought.
- 7 personal records, such as most takedowns or longest air in one match.

**Cosmetics** (`shared/src/config/cosmetics.js`): 58 items in 9 categories.

| Category | Items | What changes |
| --- | --- | --- |
| Bodies | 4 | Phantom, Razor, Brawler and Comet: different shells on the same chassis |
| Paint | 13 | Colour and finish: gloss, metallic, matte, chrome or glowing neon |
| Wheels | 6 | Rim style, colours, tread; one has glowing rims |
| Spoilers | 6 | From none to a jet wing with pods |
| Decals | 7 | Stripes, checker, bolt, flames, claws and circuitry, drawn in the paint shader |
| Drivers | 6 | Robot pilot heads and colours |
| Boost trails | 6 | Exhaust flame colours for boost and nitro; one cycles through the rainbow |
| Wrecks | 5 | The explosion when the kart is wrecked: blast, confetti, plasma, pixel, cryo |
| Victory | 5 | The winner's animation on the results screen: spin jump, wheelie, hydraulics, donut, backflip |

- How items unlock: 10 are free defaults, 15 unlock by level, 28 are bought with coins (200–2,000, some from a level), and 5 come from achievements.
- Nothing changes how a kart drives. Every body and part has the same handling.
- Bots wear random looks from the full catalogue, so players see items they can earn.

**3D garage** (`client/src/garage/GarageView.js`, `client/src/ui/GarageScreen.jsx`)
- A showroom scene of its own: a turntable under neon lights.
- The kart turns by itself; drag to turn it and fling it.
- Selecting an item previews it at once, owned or not. Leaving puts the equipped look back.
- The preview shows each item off: wheels roll, the driver looks around, boost trails fire, wrecks explode on a loop, victory animations play.
- Body, spoiler, decal and driver cards show small 3D renders of the kart; the other cards show colour swatches and icons.
- The action button says what to do: Equip, Buy (with the price), "Reach level N" or "Earn <achievement>".
- Esc or Back returns to the title. Equipped changes reach the player's kart straight away.

**Challenges screen** (`client/src/ui/ChallengesScreen.jsx`)
- Tabs for Missions (daily and weekly, with reset timers), Achievements (progress bars and rewards) and Stats (career totals and personal records).
- The title's Challenges button shows how many daily missions are still open.

**Results and title**
- The results screen shows XP and coins counting up, a level bar that fills through a level-up, mission progress, completed missions, new achievements, new records and new unlocks. A Breakdown section lists every part of the reward.
- The winner's kart plays its victory animation behind the results.
- The title shows the level, XP bar and coins, and has Garage and Challenges buttons.

**Kart model rebuilt from parts** (`client/src/vehicles/parts/`, `KartModel.js`, `paintMaterial.js`)
- The kart is built from a shared chassis plus the chosen body, spoiler, wheels and driver.
- Each combination is merged into three meshes (paint, trim, glow) and cached, so eight karts stay at about the same draw calls as before.
- Paint finishes and decals come from one shader, shared by every kart.

## Phase 5: completed features

**Game server** (`server/`)
- Node 22 and Colyseus 0.18 over WebSockets. One room type, `battle`, matched by `kind`, so Quick Play and private rooms never mix.
- It runs the same `shared/` simulation as the game, at 60 Hz, and it is the only real one. It moves every kart, scores, ends matches and works out each player's match report (XP, coins, missions). Clients only send inputs.
- Each room has 8 seats (`k0` to `k7`): a person, a bot or empty. A round is a lobby, a countdown, the match and the results. The next round starts with the same people; the bots leave and new ones fill in.
- Snapshots go out 30 times a second in a compact binary format, about 580 bytes:
  - Every kart's position, rotation, velocity, steering and status.
  - Orbs, pickups, the phase and its timer.
  - At the end, the receiving player's own kart in full, for prediction.
- Game events (takedowns, pickups, ability effects) go out just before the snapshots. Seats, names and scores go through Colyseus's synchronised state 10 times a second.
- Rates and limits live in `shared/src/net/protocol.js`, room timings in `server/src/config.js`. The environment variables are listed in the README.

**Matchmaking**
- **Quick Play** joins an open public room or makes one:
  - The lobby waits 12 s for people. Karts drive freely there, with no combat.
  - Then bots fill the empty seats and the 3-second countdown starts. Eight people start at once.
- **Late join:** someone who joins during a match takes a bot's seat, with fresh stats and spawn protection. Someone who leaves mid-match is replaced by a bot (bots on), or the seat empties. Public rooms take nobody in the last 30 s of a match or during the results.
- **Private rooms:**
  - A five-character code is the room's id. It uses letters and digits without 0, O, 1 and I, and it is unique among open rooms.
  - Up to 8 people. The creator chooses bots on or off. With bots off, a match needs at least two people.
  - The host (the creator, then whoever is next) starts each match.
  - Quick Play never matches into a private room.
- **Invite link:** `?room=CODE` opens the private room dialog with the code filled in.

**Inputs and anti-cheat** (`server/src/validation/InputGate.js`)
- The client sends every 60 Hz step's input, two to a message, with sequence numbers. Axes are packed into 8 bits, buttons into bit flags.
- The gate drops repeated and old numbers. It accepts at most 66 inputs a second (with a burst of 24), keeps at most 8 waiting, and hands the simulation one input per step.
- **A late input:** the server repeats the last one for that step. Once the late inputs pile up, it skips as many as it repeated, so the kart takes one server step per client input.
- **No input for 20 steps** (a hidden tab): the kart lets go of the controls.
- **Removal:** a client that sends far too many inputs (240 over the limit in 10 s) or more than 20 malformed messages is removed with close code 4001. Colyseus also drops clients above 90 messages a second, and any unknown message type.
- Names must be guest names from the game's word lists, and looks are cleaned like a saved profile. Nothing else a client says is used.

**Client** (`client/src/networking/`)
- `NetClient` joins rooms, sends inputs, pings every 2 s and reports its status: connected, reconnecting or closed.
- `NetSession` runs an online match in the browser:
  - **Your own kart is predicted.** An input moves it at once and is kept until the server acknowledges it.
  - **Reconciliation:** each snapshot is compared with the predicted state at the acknowledged input. On a mismatch the kart takes the server's state and replays the unacknowledged inputs; the visible jump is smoothed out over about 100 ms.
  - **The server reports your kart as it was right after your input** (not after a repeated step), so a late packet does not cause a correction.
  - **Other karts are drawn 100 ms in the past,** interpolated between snapshots. Their wheels are placed by local ray casts.
  - **Moving hazards follow the server's clock,** so predicted bumps into them line up.
  - **Events:** your own driving events (drifts, boosts, gates, landings) come from your prediction at once, and the server's copies are dropped. Events about other karts show when their drawn kart gets there.
- **Reconnection:** after a network drop the game retries for up to 20 s and keeps the seat, with a "Reconnecting" banner. If it fails, a dialog offers the main menu.

**Online screens**
- **Title:** ONLINE (Quick Play in one click, showing your name) beside PLAY. PRIVATE ROOM opens a dialog to change your name, create a room (bots on or off) or join one by code. Pasting a whole invite link into the code box works too.
- **Lobby panel** in the arena: the Quick Play countdown or "Waiting for the host", the players, and in private rooms the code with Copy code and Copy link. The host gets Start match.
- **HUD:** ONLINE BATTLE · QUICK PLAY or PRIVATE ROOM, LOBBY in place of the timer, and the ping in green, yellow or red.
- **Menu:** the match keeps running. Resume or Leave match; private rooms show their code.
- **Results:** Back to the arena, Leave room, and the countdown to the next lobby.
- **Errors** (no such code, room full, server unreachable) show on the title.

**Progression online**
- Online matches pay like Normal bot battles and count for missions and achievements. The texts that said "Bot Battle" now say "match".
- The server builds each player's report; the client adds it to the profile in the browser.
- **Draws:** drivers level on score, takedowns, deaths and damage share the lower place, and a win needs at least one point. This applies to Bot Battle too.

## Phase 6.1: completed features

Phase 6 (content expansion) is built in parts:
- 6.1 vehicle classes.
- 6.2 four new arenas, one at a time. The first, Volcano Core, is shown to the owner before the other three.
- 6.3 arena events with warnings.
- 6.4 Team Battle, Core Capture and Lava Rush.
- 6.5 new abilities.
- 6.6 balancing and documentation.

**Vehicle classes** (`shared/src/config/vehicles.js`)
- Five classes. Each is a side-grade: the best at something, weaker elsewhere.

  | Class | Unlocks | Health | Top speed | Character |
  | --- | --- | --- | --- | --- |
  | Phantom | Start | 100 | 94 km/h | The all-rounder: fastest drift charge, sharp handling |
  | Speedster | Level 2 | 94 | 106 km/h | Fastest, light and low; wide turns, weak in rams |
  | Bulldozer | Level 4 | 120 | 85 km/h | Rams deal 1.5× and take 0.7×; slowest start and widest turns |
  | Hover Runner | Level 6 | 78 | 90 km/h | Tightest turns at any speed, lower gravity, glides; least health |
  | Scrap Beast | Level 9 | 112 | 88 km/h | Quickest from a standstill, takes 0.9× damage |

- Each class is derived from the Phantom's tuning and changes only what makes it different: size, mass, wheels, suspension, engine, steering, grip, drift charge, air control and gravity.
- **Combat numbers per class:** health, damage taken, ram damage dealt and ram damage taken. `CombatSystem` applies them to every hit, ram and repair.
- **Garage ratings** (1 to 5 for top speed, acceleration, handling, drift charge, armour and ram power) are computed from the tuning numbers against the other classes, so the bars cannot disagree with the driving.
- Classes unlock with player level and cost no coins. The profile keeps the chosen class (`profile.vehicle`); a saved class that is unknown or still locked falls back to the Phantom.

**Simulation**
- `VehicleSim.setConfig` swaps a kart's class in place: it rebuilds the collider, mass, damping and gravity, and keeps health within the new maximum. Online seats change class this way when someone new sits in them.
- Bots pick a class to suit their personality, three times in four (brawlers and tanks drive Bulldozers and Scrap Beasts, collectors and stuntmen Speedsters and Hover Runners), otherwise any class.
- `MatchSession` takes the player's class and an optional fixed class for bots (tests use it).

**Online**
- The player's class goes to the server when joining a room. The server checks that the name is a real class, stores it in the seat (the room state carries it to every client), and simulates that kart with it.
- Each client gives every seat's kart the same class, for its own prediction and for drawing the others.

**Models** (`client/src/vehicles/parts/kits.js`)
- Every class except the Phantom has a kit that sits on any body:
  - Speedster: splitter, diffuser, fins, yellow chevrons.
  - Bulldozer: ram blade with hazard stripes, hydraulic arms, roll cage, beacon, exhaust stack, side skirts.
  - Hover Runner: four thruster pods instead of wheels, with pylons, tail fins and a rear thruster ring. The pods glow in the colour of the equipped wheels, lean instead of spinning, and the body bobs.
  - Scrap Beast: bolted plates, spikes, grille, smokestacks, a scoop and a tow hook.
- The body, pilot and kit scale with the class; the wheels sit at the class's mounts. Hover karts leave no skid marks.

**Screens**
- The garage opens on a new **Vehicles** tab: a 3D card for each class, its tagline and description, six rating bars, and Drive this, Driving or Unlocks at level N. A locked class can be looked at and compared.
- Cosmetics are previewed on the class the player drives.
- The HUD health bar, nameplates, damage smoke and bot decisions use each kart's own maximum health.
- The results screen lists a class reached by levelling up among the unlocks.
- The first body cosmetic is now called **Sharkfin**, so it is not confused with the Phantom class. Its id is unchanged, so saved profiles keep it.

**Balance tool:** `node shared/tools/balance.js [matches] [difficulty]` plays headless eight-kart bot matches with every class rotated through every seat, and prints per class: average place, win rate, score, takedowns, deaths, damage dealt and taken, falls, abilities used and average speed.

## Phase 6.2: completed features (Volcano Core)

The first of the four new arenas. It is shown to the owner for approval before the other three are built. For now it is played offline: Bot Battle and Free Drive. Online rooms still use Neon Circuit until the arena is synced (see Pending).

**Layout** (`shared/src/config/arenas/volcanoCore.js`)
- A geothermal plant inside a caldera, 160 × 160 m like Neon Circuit. The layout is the same when turned 180°, so no spawn or side has an advantage.
- **The Core** in the middle: a steel plaza around the reactor, ringed by a lava moat. There are four ways in, each a different risk:
  - **Lift bridges** (east and west) stay up for 8 s, sink into the lava in 1.5 s, stay under for 3 s and rise again. The two are half a cycle apart, so one is always up or about to be. Lamps on the deck and on the floor at both ends turn green, flash yellow before sinking, go red while under, and yellow while rising.
  - **Crumbling tile bridges** (north and south): each of the four tiles cracks 0.8 s after a kart drives onto it, falls into the lava, and rises again 6 s later when nobody is above it.
  - **Launch decks** (north and south): a ramp, a deck and a kicker that jump the moat through an energy gate.
  - **Driving through the lava**, and paying for it in health.
- **Lava** burns 30 health per second in ticks of a quarter second and drags the kart back. Bridges, tiles and the dry tops of the banks are safe. Banks slope out of every channel, so a kart can always drive out.
- **Two lava streams** cut the outer ring, each crossed by two stone bridges.
- **Four magma vents** in the outer ring erupt in turn every 12 s: 2 s of warning (glow, rumble, a ring on the ground), then 2.2 s of eruption that burns and throws karts up.
- Four boost pads, two energy gates, 20 energy capsules and six ability pods (two of them in vent mouths, as a reward for the risk).

**Simulation** (`shared/src/physics/`)
- `ArenaPhysics`: lifts are kinematic movers on a timed cycle (`liftState`); crumbling tiles have their own state machine (solid, cracking, falling, gone, rising) and emit `tile` events.
- `ArenaHazards` (new): lava zones and vents. Emits `lavaEnter`, `ventWarn`, `ventErupt` and `ventLaunch`, and deals damage with the causes `lava` and `vent`. A kart burned out after a hit still credits the attacker, like any other arena hazard.
- Everything is deterministic from the match time, so the server can run it unchanged.

**Bots** (`shared/src/bots/`)
- The navigation graph never links across lava by itself. Crossings are explicit links that name the lift or tile bridge they use; a bot plans across one only when it will be passable, and waits at the brink otherwise.
- Vents add a cost to nearby links, so bots go round an erupting vent. A bot in lava steers for the nearest bank.
- In 40 headless matches on Normal, lava and vents caused about one death in five (7.7 of 35 a match), and no kart fell out of the arena. In the unit tests' full matches no kart stands still for 6 s.

**Visuals** (`client/src/arenas/VolcanoView.js`, `client/src/rendering/volcanoTextures.js`)
- All procedural, like the rest of the game: basalt flagstones with glowing seams, steel tread plates, warning stripes, cracked tiles.
- The lava is one shader: flowing molten rock with dark crust plates and hot seams. Vent mouths flare before an eruption, and a column of lava rises through the reactor.
- Basalt sentinels and outcrops with glowing cracks, a reactor with a lava column and an orbiting heart, a volcano and caldera rim on the horizon, steam plumes, rising embers.
- The stadium, billboards and drones are repainted in volcano colours (`stadium.js` palettes).
- Embers and steam plumes are hidden on the Low preset.

**Arena choice**
- The title screen has an **Arena** row. Bot Battle and Free Drive use the chosen arena; the choice is saved with the settings. The live arena behind the title is rebuilt when the choice changes (about 2 s).
- `client/src/arenas/index.js` picks the view class for an arena; a new arena adds its view there.
- The HUD shows the arena's name; the minimap draws lava, lifts, tiles and vents.

**Feedback**
- Toasts: LAVA! GET OUT when the player drives into lava, ERUPTION! when a vent throws the player. Camera shake for both.
- Effects: embers and smoke from a kart in lava, a splash on entry, smoke before an eruption, a fountain of sparks and an eruption column during one, and dust and sparks from cracking and falling tiles.
- Sounds (synthesised): lava splash, burn ticks, vent rumble and blast, tile crack and fall.
- The kill feed names the causes: Lava, Magma vent.

**Balance tool:** `node shared/tools/balance.js [matches] [difficulty] [arena]` now takes an arena id.

## Decisions and deviations from the spec

- **Drift is on Space, not Ctrl.** The spec puts drift on Ctrl. Holding Ctrl while pressing W closes the browser tab (Ctrl+W), and web pages cannot block that shortcut. Abilities use E, Q and 1–3 as the spec asks.
- **All art is procedural code.** There are no downloaded models, textures or fonts. This keeps the download at about 1.9 MB and avoids licensing risk.
- **The simulation lives in `shared/`.** It has no browser dependencies, so the Phase 5 server can run the same physics authoritatively.
- **The same game as Smash Karts in genre only.** Names, karts, characters, arenas and visual style are original.
- **Audio is synthesised.** There are no recorded sound or music files: every sound and both music loops are generated in code, which keeps the download small and avoids licensing risk.
- **Phones play fullscreen landscape.** The owner asked for it after the first phone test. The game asks for fullscreen; it does not trap a browser that refuses.
- **A director sends bots after the player.** The spec does not ask for it. It was added because players felt alone in the arena.
- **Phase 4 vehicles are cosmetic bodies.** The spec asks for unlockable vehicles in Phase 4 and vehicle classes in Phase 6. The four bodies (Sharkfin, Razor, Brawler, Comet) change only the look, so nothing bought is stronger (no pay-to-win). Handling comes from the vehicle class (Phase 6).
- **Vehicle classes are side-grades, unlocked by level (Phase 6).** No class is better overall, and coins cannot buy one. The spec lists the classes and their character; the exact numbers are ours.
- **Bodies and classes combine.** Any body, spoiler or paint fits any class; the class adds its own kit (blade, pods, plates) on top. This keeps every cosmetic useful.
- **The first body was renamed Sharkfin.** It was called Phantom, like the starter class. Only the shown name changed.
- **The Hover Runner floats on four thruster rays.** It uses the same suspension model as wheels, with longer travel, small pads and lower gravity, so online prediction and the server need nothing new.
- **Bots choose their class by personality** (three times in four). The spec does not say how bots pick.
- **Progress is saved in the browser.** The spec asks for LocalStorage. There are no accounts yet, so progress does not move between browsers or devices.
- **No real money.** Coins are earned only by playing. There is no shop for real money.
- **On short phone screens the results hide the Awards row.** At 360 px height the podium, rewards and full table fit only without it.
- **Health repairs out of combat.** After 6 s without damage a kart repairs 5 health per second. This is an addition to the spec; it keeps matches moving.
- **Nothing counts after the final whistle.** Karts may still coast and collide, but damage, eliminations and scoring stop when the timer ends.
- **Enter also uses an ability.** It is an extra key beside E, for players who prefer the right hand.
- **Higher triangle budget in the browser test (Phase 3).**
  - *Before:* one limit of 150k triangles for every preset.
  - *Now:* a limit per preset: High 200k, Medium 165k, Low 130k.
  - *Why:* the new kart (about 5.8k triangles, drawn twice with shadows) and the stadium crowd raised the count. The most measured in a busy battle was High 169k, Medium 135k and Low 107k, and the new limits leave about 20 % headroom.
  - Triangles are not the bottleneck on the test GPU: removing the whole crowd did not change the frame rate (see known issue 1).
  - The crowd model was also cut from 64 to 40 triangles per fan, which saved about 38k triangles on High with no visible change.
- **The stadium is decoration only.** Stands, towers and drones have no colliders and sit outside the walls or high above the track, so driving and the Phase 5 server are unaffected.
- **Colyseus for rooms, our own snapshots for movement (Phase 5).** Colyseus's synchronised state carries what changes rarely: seats, names and scores. Kart movement uses a hand-packed binary snapshot, which is much smaller than general-purpose state patches.
- **60 Hz simulation, 30 Hz snapshots.** The spec asks for about 30 Hz snapshots. The simulation keeps the same 60 Hz step as offline play, so handling is identical.
- **Only your own kart is predicted.** Other karts are drawn 100 ms behind. Abilities are decided by the server, so using one shows after a round trip.
- **Guest names, no accounts.** Names are an adjective, a noun and two digits from fixed word lists, so nobody can type an offensive name. Accounts come with the portal SDK (Phase 7).
- **The profile stays in the browser.** The server decides what each online match is worth, but the total is kept in LocalStorage, where its owner can edit it. A server-side profile needs accounts.
- **Online matches pay like Normal bots.** There is no difficulty to scale by.
- **The invite link is a plain `?room=CODE` address.** The portal's own invite feature needs its SDK (Phase 7).
- **Online matches do not pause.** The menu says so and offers Leave match instead of Restart.
- **Results close by themselves online** when the next lobby starts, 12 s after the match.
- **The arena is picked on the title (Phase 6.2).** The spec does not say how arenas are chosen. Bot Battle and Free Drive use the title's choice. Online, Quick Play will rotate the arenas and a private room's host will pick one, once arenas are synced.
- **Lava burns; it does not kill at once.** It takes 30 health a second and slows the kart, and every channel has sloped banks, so a kart that slips in can still drive out. Instant death would end a life for one wrong turn and would punish bots and new players most.
- **Volcano Core is offline first.** It is shown to the owner before it is synced online and before the other three arenas are built, so any change to its look or rules reaches the other arenas too.
- **A draw is nobody's win.** Without this, two people idling in a private room could farm wins and win achievements: the seat order picked the winner of a 0–0 match.

## Pending

Follow-ups:
- Test on real phones and on mid-range PCs. Everything so far was measured on one low-end desktop GPU and in mobile emulation.
- Key rebinding UI. Bindings currently live in `client/src/config/controls.js`.
- Read the game portal's current developer documentation before Phase 7 SDK work. It has not been read yet.
- Balance pass on abilities and bots after real players have tried them. The numbers live in `shared/src/config/`.
- Phase 6 still to do: 6.2 the owner's review of Volcano Core, then arenas online (the room carries the arena; lifts and vents run on the match clock, but crumbling tiles react to karts, so their states need syncing), Quick Play rotation and the host's pick in private rooms, then Scrap Kingdom, Sky Fortress and Frozen Reactor; 6.3 arena events, 6.4 Team Battle, Core Capture and Lava Rush, 6.5 new abilities, 6.6 balancing with `shared/tools/balance.js` once all of that is in. Online, Quick Play stays free-for-all with rotating arenas; the new modes go in private rooms and Bot Battle.
- Balance the vehicle classes with real players. In bot matches the Hover Runner still leads and the Speedster trails (see the Phase 6.1 test results).
- Win back frame rate on weak GPUs (known issue 1). The measured costs point at the searchlights and the damage smoke; Medium could drop or simplify them.
- Balance the reward amounts and prices after real players have tried them. The numbers live in `shared/src/config/progression.js` and `cosmetics.js`.
- Accounts and a server-side profile, with the portal SDK (Phase 7). Until then the server works out online rewards, but they are stored in the browser.
- The game server runs on Render from the Blueprint (`render.yaml`: free plan, Singapore, Node 22, health check). The owner created the service and set `VITE_SERVER_URL` in Vercel.
  - The free plan sleeps after 15 minutes without players and takes about a minute to wake, so it is for testing only. Before launch: a paid instance type, and a region near most of the portal's players. A different region means a new service and a new client build.
- Play online with real people on real networks and phones, and measure how many rooms one server process can hold.
- Lag compensation for abilities: the server judges hits where karts are on the server, not where the shooter saw them.
- An idea for the owner: rewarded ads that give coins could come with the portal SDK in Phase 7.

Current phase: Phase 6, Content Expansion. Part 6.1 (vehicle classes) is done. In 6.2 the Volcano Core arena is done offline and waits for the owner's review.

## Known issues

1. **60 FPS desktop target not reached on the development machine at High or Medium.**
   - That machine has an NVIDIA GeForce GT 610 from 2012.
   - In an eight-kart bot battle after Phase 3: High 31–34 FPS, Medium 38–44, Low 50–60. After Phase 2 it was High 35–37, Medium 42–48, Low 60.
   - Measured on High by switching parts off one at a time:
     - Drone beams: no change (34 FPS).
     - Searchlights: +3 FPS (37).
     - Crowd: no change (37).
     - Damage smoke: +2 FPS (39).
   - Typical player hardware has not been measured yet.
2. **Short frame-rate dip at the start of a match on weak GPUs.**
   - For about 2 s the game runs at 20–30 FPS while dynamic resolution steps down to what the GPU can handle.
   - Before a fix in this phase it took about 4 s.
3. **Mobile performance is unverified.**
   - The owner has played on an Android phone; the layout problems that showed are fixed (see Phase 3).
   - Frame rate on phones has not been measured. The automated layout and touch tests run in Pixel 7 emulation on the desktop GPU.
4. **The development machine sometimes loses the WebGL context in tests.** The cause is not proven.
   - **Phase 1:** one run lost the context in three tests, while the machine was under heavy outside load. Windows logged 41 NVIDIA driver "Graphics Exception" events (`nvlddmkm`, event 13).
   - **Phase 2:** two back-to-back runs lost it in 5 of 40 tests. No driver event was logged this time.
   - **Ruled out:**
     - Heat: the GPU stayed at 54–70 °C in a following run, which passed.
     - The new resolution stepping: 150 rapid resolution changes in a bot battle did not lose the context.
   - **What the game does:** each time, it paused and showed its "Restoring graphics" overlay as designed. The failing tests caught the console warnings and the paused state.
   - The test browser starts with Chrome's flag that stops it blocking WebGL after a GPU reset.
   - **Phase 5:** the final full run lost the context or failed a shader validation in 2 of 34 tests (both desktop, neither online). Both passed when run again; no driver event was logged.
5. **Harmless console warnings after a context restore.** Once the WebGL context has been restored, the first graphics-preset change logs about 11 "object does not belong to this context" warnings. They come from dispose listeners inside three.js and have no visual or memory effect.
6. **iPhone Safari cannot go fullscreen.**
   - Safari on iPhone has no fullscreen for web pages, so the game only requires landscape there.
   - The browser's bars stay on screen, and the touch layout scales down to fit.
7. **Balance is untested with real players.** Abilities, damage and bots were tuned with unit tests and scripted browser input only. Real playtests are needed, especially for Easy, which should be easy for a new player.
8. **Windows Sticky Keys.** Tapping Shift (nitro) five times opens the Windows Sticky Keys prompt. Holding Shift does not. Rebinding (pending) would let players choose another key.
9. **Large physics download.** Rapier's compat build inlines its WebAssembly: 1.67 MB gzipped of the 1.96 MB total. The non-compat build with a separate `.wasm` file would save roughly 1 MB, but it needs a Vite WebAssembly plugin.
10. **Head-on wall crashes stop the kart dead.** Full-speed head-on hits stop the kart instead of bouncing it. This was not changed in Phase 2.
11. **Touch-screen laptops start on Medium.** Touch detection treats them like tablets. Players can change the preset.
12. **The `?debug` URL flag works in production builds.** It exposes `window.__nitro` and, since Phase 2, test cheats such as `game.debug.damagePlayer` and `give`. Since Phase 4 it can also grant coins and XP (`grant`) and reset the profile (`resetProfile`). Damage from the cheat shows as "Test" in the kill feed. Offline this only affects the person using it. Online the cheats cannot change a match: they only touch the player's local copy, which the next snapshot corrects, and the server ignores everything but inputs. The profile cheats still work, but the profile is the player's own and editable anyway (issue 15).
13. **Playwright browser mismatch.** Playwright 1.66 expects Chromium build 1260, which is not installed on the development machine. The tests ran on the cached build 1228 through the config's fallback. `npx playwright install chromium` fixes this.
14. **Garbled textures after one context restore.**
    - Seen once, in a headless test run that lost the WebGL context while a match was loading.
    - After the restore, parts of the skyline and the kart showed garbage pixels.
    - Not reproduced since. The "Restoring graphics" recovery itself worked.
15. **Progress lives in one browser.** Clearing the site's data, private windows, or another browser or device start a new profile. The player can also edit the save; offline this only affects them.
16. **The garage runs at 40–44 FPS at 1280×720 on the development machine** (GT 610), with about 12.7k triangles and 52 draw calls. Landscape phone emulation ran it at 60 FPS.
17. **On phones the Challenges lists scroll.** At 360 px height about two and a half missions fit per column.
18. **Online karts look alike at first.** Everyone starts with the same default paint, so until players buy others or unlock classes, their karts differ only by nameplate.
19. **Abilities online fire a round trip late.** The server decides every ability use, and other karts are drawn 100 ms behind, so at high ping an orb aimed at a kart can miss on the server. This has not been tried with real players yet.
20. **Reconnection needs 5 s in the room.** The client library only reconnects rooms it has been in for at least 5 s; a drop sooner ends with the Disconnected dialog. A player removed by the server is not reconnected.
21. **The server is not load-tested.** Tests used up to two browsers, or a few Node clients, at once. One eight-kart room costs about 0.4 ms per step on the development machine; how many rooms one process holds is unmeasured.
22. **One server, one region.** Players far from it see more delay. There is no region choice or server list.
23. **The multiplayer client library adds about 80 KB** gzipped to the game code.
24. **The server does not check class unlocks.** Unlocks live in the browser profile (issue 15), so a player who edits their save can drive a class above their level online. Every class is a side-grade, so this gives no clear advantage. It needs server-side profiles (Phase 7).
25. **Class balance is measured with bots only.** In 60 bot matches the Hover Runner averaged place 4.04 and the Speedster 4.89 (4.5 is even). Bots favour some classes (tight turns help them aim), and real players may not. Final tuning is part 6.6.
26. **The online browser tests miss their timing limits on a busy machine.** Two of them check how far a kart moves in 250 ms and how close two players' views of a kart are. With 11 of 12 CPU cores taken by another program during Phase 6.2, they failed in about half the tries, for the Phase 6.1 build as well. They should be run again on an idle machine before release.

## Test results (2026-12-24, Phase 6.2)

Environment: the same machine and browser as Phase 5. Another program (a video render) kept 11 of the 12 CPU cores and the GPU busy during these runs, so frame rates are lower than in earlier phases; Neon Circuit and Volcano Core were measured back to back under the same load.

**Unit tests:** `npx vitest run --no-file-parallelism` runs 181 tests in 12 files (162 in 11 after Phase 6.1). 180 passed. The client-prediction test in `server/test/room.test.js` drove 11.96 m where it needs more than 12 while the other program loaded the machine; run again on its own, the file passed 8 of 8.
- `shared/test/volcano.test.js`, 19 new tests:
  - Both arenas are registered, and an unknown arena id falls back to Neon Circuit.
  - Layout: capsules and pods sit above solid ground and out of the lava; every spawn is on the floor, away from the lava and the vents; the navigation graph is connected, its ground nodes and walk links stay clear of the lava, and bots enter the Core only by a lift, a tile bridge or a launch deck, skipping closed ones.
  - Lava burns and slows a kart in the moat, but not one on the floor beside it or on a bridge; a kart that stays in is destroyed with lava as the cause; a kart can drive out up the bank.
  - Lift bridges keep a fixed cycle, half a cycle apart; they carry a kart down into the lava, and bots stop planning across one about to sink. They hold a phased kart up too.
  - Tile bridges crack under a kart that stops on them, drop it into the lava, and rise again once it is gone; a kart crossing at speed gets across.
  - Vents warn, then erupt: the blast burns a kart over the vent and throws it up, and leaves a kart beside the vent alone.
  - Two full headless bot battles: more than 15 eliminations each, no kart standing still for 6 s, lava kills more than none and under 35 % of all deaths, bots spend over a minute in the Core and use the lifts and tile bridges. The same seed replays the same match.

**Browser tests:** `npx playwright test` runs 37 tests: 25 desktop, 7 mobile and 5 online. The full run below had 36; the fifth online test was added after it.
- The full run took 6.4 minutes: 33 passed and 3 failed.
  - "Title screen fits a landscape phone": the new Arena row pushed the buttons 14 px below the 360 px screen. Fixed (see the bugs below).
  - Two online tests missed timing limits while the other program loaded the machine: the host saw the friend's kart 4.9 m from where the friend had it (the limit is 4 m), and a prediction error of 3.2 m with 150 ms of lag (the limit is 0.1 m).
  - After the fix, the mobile and online projects ran again: all 11 passed.
  - In later runs the same two online tests missed again, in 3 of 4 tries, by small margins (0.18–0.29 m moved where 0.3 m is needed; 4.1–5.2 m apart where 4 m is allowed). The new online test passed.
  - **The Phase 6.1 build misses the same way under the same load.** Built from commit 904cc75 in a separate folder and run back to back with this phase's build, it failed 1 of 4 tries of these two tests, and one of its measured starts moved only 0.1 m with a 0.7 m prediction error. Both builds had the same frame times in the online lobby (29–34 ms on average, with 1–6 frames over 83 ms, after which the game drops time). The server step also costs what it did (0.37–0.43 ms for eight karts on Neon Circuit). The misses come from the load, not from this phase; see known issue 26.
- New in Phase 6.2:

  | Project | Test |
  | --- | --- |
  | online | New. With Volcano Core picked, Quick Play still runs Neon Circuit on the server and in the client; the kart drives and the prediction stays on the server's path. After leaving, the title shows Volcano Core again. |
  | desktop | New. Volcano Core is picked on the title and the live arena behind the menu is rebuilt; the Play label names it. The choice is kept after a reload. A bot battle on it has 8 karts, under 300 draw calls and within the triangle budget. Dropped into the north moat, the kart gets a `lavaEnter` event, lava damage and the LAVA! GET OUT toast. Back on the title, Neon Circuit can be picked again. |

**Frame rate:** an eight-kart Bot Battle at 1280×720, the average of seconds 3–10 after the start (`perfcmp` script, same session).

| Preset | Neon Circuit | Volcano Core |
| --- | --- | --- |
| High | 34 FPS, 147–206 draw calls, 151k triangles | 33 FPS, 125–214 draw calls, 118k triangles |
| Medium | 44 FPS, 170–215 draw calls, 137k triangles | 45 FPS, 94–210 draw calls, 105k triangles |
| Low | 60 FPS, 77–182 draw calls, 69k triangles | 59 FPS, 88–135 draw calls, 74k triangles |

- Switching the arena on the title (building the arena and its Free Drive behind the menu) takes about 2.2 s.

Screenshots inspected during Phase 6.2: the arena from above, the moat and its banks, a lift bridge, a tile bridge, the Core and reactor, a lava stream with its bridges, a launch deck, a vent, the horizon in two directions, a bot battle, a kart in the lava, every preset, and the title on Pixel 7 and iPhone 14 in landscape.

**Balance:** 40 headless matches on Normal on Volcano Core with `node shared/tools/balance.js 40 normal volcano-core` (148 s), every class in 64 seats. An even class would average place 4.5.

| Class | Average place | Wins | Takedowns | Deaths | Lava or vent deaths |
| --- | --- | --- | --- | --- | --- |
| Phantom | 4.31 | 12.5 % | 4.23 | 4.34 | 1.03 |
| Bulldozer | 4.44 | 9.4 % | 4.31 | 3.83 | 0.86 |
| Scrap Beast | 4.50 | 10.9 % | 3.86 | 3.45 | 0.63 |
| Hover Runner | 4.52 | 17.2 % | 4.09 | 5.34 | 1.09 |
| Speedster | 4.73 | 12.5 % | 3.80 | 4.92 | 1.23 |

- About 35 eliminations a match, 7.7 of them (22 %) by lava or a vent. No kart fell out of the arena.
- The classes are 0.42 places apart, closer than on Neon Circuit (0.85). The Speedster still trails, and it burns most often.

**Build:** 2.13 MB gzipped in total (2.11 MB after Phase 6.1). The game code chunk is 220 KB (199 KB); Volcano Core adds about 20 KB.

### Bugs found and fixed during Phase 6.2 testing

- **Every arena crashed at startup.** A parameter of `buildGates` was named like the ring mesh declared inside it, so reading the colour hit the mesh before it existed. Found in the first browser run; the commit with the bug was never pushed.
- **The title no longer fit a landscape phone.** The Arena row pushed the bottom buttons off a 360 px screen. On short screens the logo's box now hugs its letters (tilted at full width it took 57 px more than the letters), the menu is tighter, and the Play label leaves out the bot count and length. The menu now ends at 342 px on a Pixel 7 and at 322 px on an iPhone 14 in Safari (340 px tall), with the same logo size.
- **The lava looked dark from a distance and white up close.** Its glowing seams averaged away in the distance, and the hot colour clipped near the camera. The shader now mixes broad flowing crust with seams, so it reads as molten at any distance.
- **The basalt looked like tree bark.** The rock texture had vertical streaks; it is now made of blocks and strata, on jagged outlines instead of smooth columns.
- **Two lava falls looked like searchlight beams,** so they were removed, and the searchlights on Volcano Core are warm white instead of red.
- **The sky showed bright orange below the horizon** outside the stadium. A dark caldera floor now surrounds the arena.

## Test results (2026-12-24, Phase 6.1)

Environment: the same machine and browser as Phase 5.

**Unit tests:** `npm test` passes all 162 tests in 11 files in about 30 s (139 in 10 files after Phase 5).
- `shared/test/classes.test.js`, 15 new tests:
  - Every class has a 5 somewhere in its ratings, and no class beats another in every stat. Unknown class names fall back to the Phantom.
  - Every class settles level on flat ground with clearance under it; the Hover Runner rides highest and has lower gravity.
  - Measured driving: the Speedster has the highest top speed, the Scrap Beast reaches 15 m/s first, the Bulldozer is slowest; the Hover Runner turns tightest and the Bulldozer widest; the Phantom charges a drift fastest.
  - Changing class in place, also while the kart is out of play.
  - Ram damage follows each class's numbers; the Scrap Beast takes less damage; repair stops at each class's maximum.
  - Bots favour classes that suit them; a match session gives the player and bots their classes.
  - A full headless match with mixed classes: no kart gets stuck, and every class deals damage and scores.
- `shared/test/progression.test.js`, 4 new tests: classes unlock with level, choosing a locked or unknown class is refused, levelling up lists the class among the unlocks, and a saved class is checked on load.
- `client/test/kartParts.test.js`, 3 new tests: every class kit builds clean geometry under 4,000 triangles, no kit part reaches into a wheel, and the hover pods take the wheel item's colours.
- `server/test/room.test.js`, 1 new test: three players join a private room with Bulldozer, Hover Runner and a made-up class name. Every client sees the right class in each seat (the made-up one becomes a Phantom), the server simulates each kart with it (the Bulldozer has 120 health), and a client's prediction session gives every kart the same class.

**Browser tests:** `npm run test:e2e` runs 35 tests: 24 desktop, 7 mobile and 4 online.
- The full run took 5.0 minutes: 33 passed and 2 failed.
  - "Sound starts on the first click" read the music one frame before it started. The test now waits for it.
  - "Phones play fullscreen and landscape" lost the WebGL context (known issue 4).
  - Run again three times each, both passed every time.
- The preset test printed High 32 FPS, Medium 41 and Low 60.

New and changed in Phase 6.1:

| Project | Test |
| --- | --- |
| desktop | New. The garage opens on Vehicles with five 3D cards and six rating bars. A locked Bulldozer can be previewed (Unlocks at level 4, LV 4 badge, ram power 5 of 5). Level 9 unlocks every class; each shows its own model on the turntable. Choosing the Bulldozer is kept after a reload, and the next Bot Battle puts the player in it with 120 health while the bots bring at least three different classes. |
| desktop | Changed. The garage cosmetics test now switches to the Bodies tab first. |
| mobile | Changed. The garage test on a landscape phone picks the Speedster by touch, and the rating bars fit the screen. |

Screenshots inspected during Phase 6.1: the garage at 1280×720 with each of the five classes, the phone garage on the Vehicles tab, and a Bot Battle from behind the Bulldozer with mixed bot classes.

**Balance:** 60 headless matches on Normal with `shared/tools/balance.js`, every class in 96 seats. An even class would average place 4.5.

| Class | Average place | Wins | Takedowns | Deaths |
| --- | --- | --- | --- | --- |
| Hover Runner | 4.04 | 17.7 % | 4.09 | 4.63 |
| Scrap Beast | 4.24 | 15.6 % | 3.72 | 3.04 |
| Phantom | 4.59 | 10.4 % | 3.57 | 3.68 |
| Bulldozer | 4.74 | 11.5 % | 3.38 | 2.85 |
| Speedster | 4.89 | 7.3 % | 3.20 | 3.94 |

- The classes are 0.85 places apart; one class's average is uncertain by about ±0.25 place.
- Before the last change the Hover Runner averaged 3.90 and the spread was 1.06. The first version of the classes had the Hover Runner at 3.13 and the Speedster at 5.78.
- No class fell out of the arena in any match.

**Build:** 2.11 MB gzipped in total (2.10 MB after Phase 5). The game code chunk is 199 KB.

### Bugs found and fixed during Phase 6.1 testing

- **Only the Phantom's garage card had a picture.** The cards looked their 3D pictures up under the class being browsed instead of their own class.
- **Mixed bot classes changed the bot difficulty test.** Hard bots used fewer abilities than Normal ones in one seed, because the classes differed. The difficulty tests now give every bot the Phantom.
- **The rating bars called the Phantom's handling 2 of 5.** The handling rating now counts tyre grip as well as turn rate.
- **A class change kept the old collider's mass** until the next step, so the body weighed both. The mass is now recomputed when the class changes.
- **The hover pods' glow disc faced down** and could not be seen from above. It is a flattened glowing ball now.

## Test results (2026-12-24, Phase 5)

Environment: the same machine and browser as Phase 4 (Windows 11, Node 22.19, headless Chromium build 1228 with ANGLE D3D11, NVIDIA GeForce GT 610). The game server ran on the same machine.

**Unit tests:** `npm test` passes all 139 tests in 10 files in about 28 s.
- `shared/test/net.test.js`, 8 tests:
  - Inputs and snapshots survive the codec; malformed bytes are refused, not thrown on.
  - A snapshot carries the receiving player's own kart in full.
  - A kart restored from its own state drives on identically (under 1 cm apart).
  - Guest names and room codes.
- `server/test/inputGate.test.js`, 13 tests:
  - One input per step, in order, acknowledged; a late one is covered by repeating the last, never its recover.
  - Late inputs that pile up after a repeat are skipped, one for each repeat; a debt nobody makes up is dropped; a client that keeps its pace loses nothing.
  - The kart lets go after 20 steps without input.
  - Repeated numbers are ignored, the queue stays short, a flood is refused and then removed, a normal client is accepted for a long time, and malformed messages lead to removal.
  - Room codes skip codes already in use.
- `server/test/room.test.js`, 7 tests against a real server on a free port, with short timings:
  - Quick Play puts two people in one room, bots fill the other six seats, and each sees the other move.
  - Private rooms: a code, only the host starts, bots off needs two people, Quick Play never joins one, and a wrong code is refused.
  - A late joiner takes a bot's seat; someone who leaves mid-match is replaced by a bot.
  - The match ends with results and a report made by the server, then the next round starts without the old bots.
  - Malformed input is ignored, and a flooding client is removed (close code 4001).
  - A dropped connection comes back to the same seat.
  - Prediction with 150 ms of lag over 5 s: mean error 1.3 cm, 4 corrections in 300 steps.
- `shared/test/match.test.js`, 3 new tests: final places on a dead heat, real tiebreaks, and a draw is nobody's win.

**Browser tests:** `npm run test:e2e` runs 34 tests: 23 desktop, 7 mobile and 4 online.
- A full run earlier the same day passed all 34 in about 5.7 minutes.
- The final run, after the last fixes, took 4.9 minutes: 32 passed and 2 desktop tests failed on graphics driver errors (known issue 4). "Settings are saved and restored after a reload" hit a shader that failed validation; "the canvas follows window resizes" lost the WebGL context. Neither touches online code.
- Run again on their own, the settings test passed. The resize test lost the context once more, then passed three times in a row.
- The preset test printed High 33 FPS, Medium 35 and Low 60 in that run.

New in Phase 5 (the `online` project starts its own game server with a 3 s Quick Play wait and 20 s matches):

| Project | Test |
| --- | --- |
| online | Quick Play: one click from the title into the lobby (LOBBY timer, ping, player list), bots fill seven seats with BOT tags, and the predicted kart drives and stays on the server's path. |
| online | Private room: create one with bots off and a new name; a friend in a second browser context joins with the invite link; the host starts; both see each other drive and agree on where the friend is (within 4 m, drawn 100 ms behind); the match ends on time with results and server-made rewards on both screens; the next lobby starts; the friend leaves. |
| online | A code that does not exist shows the reason on the title. Pasting a whole invite link keeps just the code. |
| online | With `?lag=150` the kart moves within 250 ms of pressing throttle, with a prediction error under 10 cm. The network then goes offline for 2 s: the Reconnecting banner shows, and the game gets the same seat in the same room back. |
| mobile | The private room dialog and the online lobby fit a landscape phone; the lobby covers no touch button or HUD panel; Leave match works from the menu. |

Changed in Phase 5:
- **Title screen fits a landscape phone (mobile):** it now also checks the Online and Private room buttons.

Screenshots inspected during Phase 5, at 1280×720 and in Pixel 7 landscape: the lobby, a Quick Play match, the private room dialog, the host's and the friend's view of a private match, online results, the Reconnecting banner, the phone title, phone private room dialog, phone lobby and phone online menu.

**Prediction in the browser** (`?lag=150`, about 30 FPS on the GT 610): after the fixes below, 3 corrections in the first 136 steps (2.3 s), and an error of 0 at the last check.

**Server:** one eight-kart room steps in about 0.4 ms. The room ticked 60.5 times a second and sent 30 snapshots a second. A snapshot is about 580 bytes (at most 660 in a 40 s match), about 17 KB/s per player, plus about 1.7 KB/s of events.

**Build:** `npm run build` produces 2.10 MB gzipped in total (2.02 MB in Phase 4). The game code chunk is 195 KB, including about 80 KB for the Colyseus client.

### Bugs found and fixed during Phase 5 testing

- **Corrections with uneven frame rates.** In the browser at about 30 FPS, the lag test saw a prediction error of 35 cm, one step of driving. When a packet came late, the server repeated the last input for a step the client never took. The gate now skips as many late inputs as it repeated, and the server reports a player's kart as it was right after their latest input. The error went to 0.
- **A draw was a win.** A 0–0 private match gave the host Victory, the Champion and Untouchable achievements and 510 coins, because the seat order broke the tie. Drivers level on every tiebreak now share the lower place, and a win needs a point.
- **The private room dialog was cut off on a phone.** Its Close button was below the screen at 360 px height. The dialog is more compact on short screens.
- **The room code was missing right after joining.** The first state arrives after the join; the client now waits for it.
- **An unhandled promise rejection** when a room closed while it was holding a dropped player's seat.
- **A new round restarted input numbers,** which the server's gate refuses. The numbering now carries on.
- **A hidden tab kept its kart at full throttle** on the server, which repeated the last input. After 20 steps without input the kart now lets go.
- **Seat epochs could repeat across rounds.** They now come from one counter per room.
- **Test fixes:** the reconnection browser test closed the socket with a code the client library treats as final, so it now takes the browser offline like a real drop. The unit prediction test asked for 30 m of driving; with the other test files running beside it the path varies (it can meet a wall), so it asks for 12 m.

## Test results (2026-12-24, Phase 4)

Environment: the same machine and browser as Phase 3 (Windows 11, Node 22.19, headless Chromium build 1228 with ANGLE D3D11, NVIDIA GeForce GT 610).

**Unit tests:** `npm test` passes all 108 tests in 7 files in about 23 s.
- `shared/test/progression.test.js`, 20 tests:
  - The catalogue: unique ids, a free default in every category, valid unlock rules; looks are cleaned and bots get varied, valid ones.
  - The level curve and its maximum.
  - Match rewards for finishing, takedowns, assists, damage, drifting and placing; the caps; difficulty scaling.
  - Missions: three different ones per day or week, the same all period, new ones when it changes, each paid once.
  - XP, coins, lifetime stats, records, level-ups and the cosmetics they unlock.
  - Achievements unlock once, with their coins and items.
  - Buying needs the coins and the level and works once; only owned items equip.
  - A save loads back unchanged, and anything invalid or tampered with is dropped.
  - A finished Bot Battle reports what the player did and bots wear cosmetics; Free Drive has no report.
- `client/test/kartParts.test.js`, 4 tests:
  - Every body has a builder.
  - Every body and spoiler pair merges with finite geometry under 10k triangles.
  - Wheels stay under 2,500 triangles, and glow parts exist only where the item glows.
  - Every driver head and torso builds, and every finish and decal has shader values.

**Browser tests:** `npm run test:e2e` runs 29 tests in about 3.7 minutes. All 29 passed.

New in Phase 4:

| Project | Test |
| --- | --- |
| desktop | A match pays XP and coins, counts toward missions and is saved after a reload. The rewards panel shows the same totals as the saved profile. |
| desktop | Garage: preview, buy and equip cosmetics, and the kart wears them after a reload. Checks: previewing does not buy; a level-locked item cannot be bought; buying takes the price; owned items equip for free; dragging turns the turntable; the player's kart wears the new body on the title and after a reload. |
| desktop | Challenges show missions, achievements and career stats, and close with Esc or Back |
| mobile | The garage and challenges fit a landscape phone and work by touch, including buying a paint |

Changed in Phase 4:
- **Title screen fits a landscape phone (mobile):** it now also checks the Garage and Challenges buttons.

Screenshots taken by hand and inspected during Phase 4, at 1280×720 and 800×360:
- The title with the profile chip.
- The garage with every body, and one item of each other category: jet wing, circuitry decal, crowned driver, glowing rims, chrome paint, rainbow trail, plasma wreck, backflip.
- The card thumbnails.
- Challenges: missions, achievements and stats.
- Results with rewards after a real bot battle, and after a reload.

**Performance** in an eight-kart bot battle at 1280×720 on the GT 610, with bots in random bodies and parts. Three runs:

| Preset | FPS | Render scale settled at | Draw calls | Triangles |
| --- | --- | --- | --- | --- |
| High | 31–32 | 0.75 (its minimum) | 106–152 | 116k–133k |
| Medium | 38–44 | 0.70 (its minimum) | 149–232 | 103k–139k |
| Low | 58–60 | 0.90–0.95 | 120–177 | 83k–104k |

The same as Phase 3 within the run-to-run spread (High 31–33, Medium 40–44, Low 60). The triangle budgets were not changed.

**Build:** `npm run build` produces 2.02 MB gzipped in total. Game code is 111 KB (87 KB after Phase 3) and CSS 13 KB (10 KB).

### Bugs found and fixed during Phase 4 testing

- **Garage too bright, kart too close.** The first garage shots were washed out and the kart filled the screen. The lights are softer, and the camera now fits the turntable into the area beside the panel.
- **Chrome paint turned white.** The chrome finish reflected too much of the sky. It now reflects less and is rougher.
- **Backflip left the frame.** The flip went out of the top of the garage view. It now rises 1.5 m instead of 1.9 m.
- **Phone title: the build tag covered the Settings button.** On short screens the footer is now hidden.
- **Phone results did not fit.** The rewards panel pushed the table off screen at 800×360. Short screens now put the podium and rewards beside the table, hide the awards, and tighten the table so every column fits.
- **Test cheat skipped level achievements.** `debug.grant` added XP without checking achievements. It now checks them, as a real match does.

## Test results (2026-12-24, Phase 3)

Environment: the same machine and browser as the Phase 2 results below:
- Windows 11, Node 22.19.
- Headless Chromium build 1228 with ANGLE D3D11.
- NVIDIA GeForce GT 610.

**Unit tests:** `npm test` passes all 84 tests in 5 files in about 18 s. The new file is `client/test/audio.test.js`, with 13 tests:
- Gears shift up with speed, and the engine revs within a gear.
- Idle, throttle and airborne revs.
- Throttle and nitro raise the engine's pitch, brightness and loudness.
- Tyres squeal only when sliding on the ground.
- Sounds fade with distance and pan to the correct side.
- Note names convert to pitch, and chords build correctly.
- Both songs have well-formed bars, patterns and melody, and there are victory and defeat tunes.
- Every ability and every mapped event has a sound, the crowd included.

**Browser tests:** `npm run test:e2e` runs 25 tests in about 2.7 minutes. The full suite passed twice in a row, 25 of 25 each time; the second run used the final build.

New in Phase 3:

| Project | Test |
| --- | --- |
| desktop | Sound starts on the first click, follows the engine and mutes with M. Checks: no audio before a gesture; menu music; engine pitch rises with speed; output level drops to silence when muted and returns. |
| desktop | A bot battle plays the battle music, and the crowd cheers the start |
| desktop | The volume sliders change the mix and are kept after a reload |
| desktop | Title settings open in a dialog that fits the screen and close with Esc or Done |
| mobile | Phones play fullscreen and landscape: leaving either pauses the match |

Changed in Phase 3:
- **Title screen fits a landscape phone (mobile):** it now waits for the entrance animations to finish before measuring. It also opens the settings dialog and checks every control is on screen.
- **Every graphics preset renders a bot battle:** it now has a triangle budget per preset. See "Decisions".
- **Bot battle: abilities that hit and hurt:** the test failed about 1 run in 4, with no game bug behind it. Two checks were fixed:
  - *Nameplate check:* it waited for a bot to drive into view. It now parks behind a bot first.
  - *Plasma orb check:* it polled the live orb count, which can miss an orb that bursts within a frame or two. It now reads the simulation's events: the orb is fired and then ends its flight. After the fix the test passed 8 runs in a row.

Screenshots taken by hand and inspected during Phase 3:
- The stadium: towers, crowd and drones.
- Damage smoke and fire.
- Speed lines when cruising and with nitro.
- Confetti.
- Results at 1280×720 and at 800×360.
- The loading screen.
- The title entrance and camera drag.
- Title settings at 1280×720 and at 800×360.

Measured in the browser:
- **Speed lines:** intensity 0.33 when cruising at 25 m/s, and 0.99 with nitro at 32 m/s.
- **Crowd sound:**
  - Played on GO.
  - Ignored a small cheer (0.3).
  - Played on a big cheer.
- **Results panel:**
  - 531 px tall at 1280×720 and 324 px at 800×360.
  - No scrolling at either size.
- **Title camera drag:** the camera turned 2 rad during the drag, then kept spinning briefly after release.

**Performance** in an eight-kart bot battle at 1280×720 on the GT 610.

Two full test runs:

| Preset | FPS | Render scale settled at | Draw calls | Triangles |
| --- | --- | --- | --- | --- |
| High | 31–33 | 0.75 (its minimum) | 127–134 | 122k–128k |
| Medium | 40–44 | 0.70 (its minimum) | 158–188 | 125k–126k |
| Low | 60 (display cap) | 0.90 | 106–109 | 76k–79k |

Longer measurements during development gave High 34, Medium 38 and Low 50. The busiest moments reached 169k triangles on High, 135k on Medium and 107k on Low.

FPS is the median of seven half-second readings. Phase 2 for comparison: High 35–37, Medium 42–48, Low 60 FPS. See known issue 1 for what costs what.

**Build:** `npm run build` produces 1.99 MB gzipped in total:

| Chunk | Gzipped |
| --- | --- |
| Rapier physics | 1.67 MB |
| Three.js | 153 KB |
| Game code | 87 KB (64 KB after Phase 2) |
| React | 68 KB |
| CSS | 10 KB |

The 10 MB target for the initial download is met.

### Bugs found and fixed during Phase 3 testing

- **Settings sound controls off screen.** The new audio test found it. On the title screen at 1280×720, the settings panel opened inside the menu, and its Music, Effects and Mute rows fell below the bottom of the screen with no way to scroll. Settings on the title now open in a dialog, which uses two columns on phones.
- **Corner towers hidden.** The towers stood inside the city skyline's nearest buildings. The skyline now keeps clear of the stadium.
- **Stadium hard to see at night.** The drones and crowd were too dark. Rotors are brighter, drones have scanning beams, and the crowd glows a little.
- **Damage smoke too faint.** The smoke did spawn, but it hardly showed. It is now larger and more opaque.
- **Startup crash.** The title camera drag listened on a canvas reference that did not exist (`renderer.domElement` instead of `renderer.renderer.domElement`).
- **Title on a small phone screen (800×360):**
  - The build tag fell below the screen. It now sits in the bottom-right corner.
  - The kart was hidden behind the menu. The camera now pans it to the right.
- **Mobile title test measured mid-animation.** The test measured the menu while it was still sliding in, and the Play button's bottom edge was 9 px off screen. The test now waits for the animations to finish.
- **Triangle count over the old budget.** The crowd model went from 64 to 40 triangles per fan, and the test budget is now per preset (see "Decisions").

## Test results (2026-12-23, Phase 2)

Environment:
- Windows 11, Node 22.19.
- Headless Chromium build 1228 with ANGLE D3D11.
- NVIDIA GeForce GT 610.

**Unit tests:** `npm test` passes all 71 tests in 4 files in about 15 s.

- `vehicle.test.js` (29, from Phase 1):
  - Suspension, engine, steering.
  - Drifting and combos, nitro and boost pads.
  - Jumps through gates, no tunnelling, recovery and respawn.
  - Barriers, determinism, Neon Circuit spawns, step speed, input sanitizing.
- `combat.test.js` (26):
  - Every ability does what its description says. Each one is checked against a real target kart, with energy cost, cooldown and the reason a refused ability gives.
  - Ramming hurts the victim more than the attacker.
  - Destruction, respawn away from enemies, spawn protection ending on attack, kill and assist credit for falls, health regeneration.
  - Free Drive takes no damage.
  - Energy from drifts, gates, capsules, pods and near misses.
- `match.test.js` (5):
  - Seven named, tagged bots on separate spawns.
  - The countdown locks input.
  - Elimination and assist scoring.
  - The timer ends the match and stops damage.
  - Free Drive has no timer, bots or damage.
- `bots.test.js` (11):
  - Navigation graph checks: nodes on real surfaces, clear of walls, every level connected, ramps and drops used correctly, sweepers avoided.
  - A bot drives from a far corner up onto a skyway.
  - Full three-minute headless matches at every difficulty:
    - Every match has eliminations and no stuck bots.
    - Harder bots fight harder.
    - Bots use most of the ability set.
    - Results rank correctly and add up.
  - The same seed replays the same match.

**Browser tests:** `npm run test:e2e` runs 20 tests in about 2.1 minutes. The final code ran the full suite four times:
- Two runs passed all 20.
- Two runs, back to back, had 2 and 3 failures. In every one of them Chrome lost the WebGL context during the test; see known issue 4.

| Project | Test |
| --- | --- |
| desktop | Title screen shows the menu over the live arena, with no console errors or warnings |
| desktop | Drives, uses nitro, steers and brakes with the keyboard |
| desktop | A held drift charges tiers and pays out on release |
| desktop | The skyway ramp launches the kart through its energy gate |
| desktop | Pause menu freezes the game and every button works |
| desktop | Held keys are released when the window loses focus |
| desktop | Settings are saved and restored after a reload |
| desktop | The canvas follows window resizes |
| desktop | Every graphics preset renders a bot battle (prints performance) |
| desktop | Recovers when the GPU drops the WebGL context |
| desktop | Offers a reload when the WebGL context never comes back |
| desktop | Bot battle: countdown, tagged bots, abilities that hit and hurt |
| desktop | A wrecked kart shows the death camera, then respawns protected |
| desktop | The match ends on time, shows results, and Play Again starts a fresh match |
| desktop | The bot difficulty is chosen on the title and kept |
| desktop | A gamepad fires abilities with B and cycles them with LB |
| mobile | Title screen fits a landscape phone |
| mobile | Touch controls drive and steer with several fingers at once |
| mobile | Pause button and menu work by touch |
| mobile | Touch bot battle: ability and cycle buttons work, and the HUD stays clear of thumbs and of itself |

Every screenshot the tests take is checked against a minimum brightness, contrast and colour count, so a black or blank canvas fails. The screenshots are saved in `e2e/screenshots/`.

Screenshots were also taken by hand and inspected during development:
- Title and countdown.
- Every ability effect.
- Death camera and respawn bubble.
- FINISH banner and results.
- The touch HUD.

**Full match in a real browser:** a scripted player drove a complete three-minute Bot Battle on High.
- The match ended on time and the results screen appeared.
- 27 eliminations and 27 deaths in total, and every score equalled 100 × eliminations + 40 × assists.
- Every bot scored.
- Median 44 FPS.
- No console errors or warnings.

**Performance** in an eight-kart bot battle at 1280×720 on the GT 610. The ranges cover six runs; draw calls and triangles vary with the effects on screen.

| Preset | FPS | Render scale settled at | Draw calls | Triangles |
| --- | --- | --- | --- | --- |
| High | 35–37 | 0.75 (its minimum) | 135–174 | 38k–45k |
| Medium | 42–48 | 0.70 (its minimum) | 72–178 | 28k–46k |
| Low | 60 (display cap) | 0.90–1.00 | 47–135 | 25k–31k |

Phase 1, with one kart: High 42, Medium 48–50, Low 60.

**Build:** `npm run build` produces 1.96 MB gzipped in total:

| Chunk | Gzipped |
| --- | --- |
| Rapier physics | 1.67 MB |
| Three.js | 152 KB |
| React | 68 KB |
| Game code | 64 KB |
| CSS | 8 KB |

The 10 MB target for the initial download is met.

### Bugs found and fixed during Phase 2 testing

- **Kills counted after the final whistle.** Karts coasting after time ran out could still wreck each other: the kill feed showed one, though it was not scored. Combat now switches off when the match ends, and a unit test checks it.
- **A nameplate stuck in the top-left corner.** Nameplates now stay hidden until they are first placed.
- **Startup crash after a rewrite of `Game.js`.** Three methods (`applySettings`, `onGraphicsLost`, `onGraphicsRestored`) had been lost. They were restored, and every method call in the main client files was checked against a definition.
- **The controls card on the title screen overflowed.** It now flows into more columns.
- **Phone layout overlaps:**
  - The health and energy bars covered the rank line.
  - The nitro meter sat over the minimap.
  - The results table needed scrolling.
  - The steering zone covered ability slot 1.
  - The GO banner covered the HUD.
- **Effects too bright:**
  - The electric trail glared when it passed under the camera.
  - The Gravity Flip column washed the screen purple.
  - Rings were too bright.
  - The orb halo looked faceted.
- **A bot painted like the player.** Fuse's orange was easy to mistake for the player's orange; it is violet now.
- **Slow resolution settling at match start.** Dynamic resolution now steps down after 0.5 s instead of 1.5 s when the frame rate is under about 36 FPS. Settling went from about 4 s to about 2 s.
- **Flaky gamepad test.** The test released and pressed a button again within one frame, so the game never saw the release. It now waits between the two.

### Bugs found and fixed during Phase 1 testing

- **Medium bloom ignored its half-resolution setting.** `UnrealBloomPass` only sizes itself from `setSize`, not from `resolution`. Medium went from 29 to about 50 FPS after the fix.
- **WebGL context restore left reflections broken.** The environment map was not regenerated, and resizing logged dozens of WebGL warnings.
- **Steering cut out on touch.** A second finger lifting inside the steering pad cancelled the steering finger.
- **Phone layout overlaps.** On landscape phones the nitro meter sat under the NITRO button, and the tagline overlapped the logo.
- **Drift spun too far.** The kart turned about 224° in 1.5 s and was retuned.
- **Stuck against pylons.** A kart pressed against a pylon could not turn away.
- **Reported speed jittered at rest.** Speed is now measured on the ground plane only.
- **Rendering problems:**
  - Billboards faced the wrong way.
  - Body roll and pitch had the wrong sign.
  - Floors were washed out by the global environment map.
  - Draw calls were counted wrong because of the renderer's info auto-reset.
  - Three.js showed a deprecation warning for its soft shadow map.
