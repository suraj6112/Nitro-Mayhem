# Nitro Mayhem

A 3D multiplayer kart battle game for the browser, built for HTML5 game portals.

**Current state: Phase 4, progression, is done.** It waits for the owner's review before Phase 5. The game has two modes:

- **Bot Battle:** a three-minute free-for-all against seven bots, with eight abilities, drift energy, health, destruction, respawns, scoring and a results screen.
- **Free Drive:** the Phase 1 practice mode, with no bots, timer or damage.

There is one kart class, with four cosmetic bodies, and one arena (Neon Circuit). Driving, drifting with boost tiers, nitro, ramps, boost pads, energy gates, moving hazards and breakable barriers all work.

Phase 3 added the following:
- Synthesised sound and music.
- A new kart model.
- A stadium with a robot crowd, corner towers and drones.
- Damage smoke, speed lines and winner confetti.
- A podium results screen with awards, and animated menus.

Phase 4 added the following:
- Player level, XP and coins, earned in every finished Bot Battle.
- A 3D garage with 58 cosmetics in 9 categories: bodies, paint, wheels, spoilers, decals, drivers, boost trails, wreck effects and victory animations.
- Daily missions, weekly challenges, 20 achievements, career stats and personal records.

Vehicle classes, more arenas, online multiplayer and the portal SDK come in later phases (see [DEVELOPMENT.md](DEVELOPMENT.md)).

## Requirements

- Node.js 22.12 or newer (tested on 22.19), npm 10
- A browser with WebGL 2 (current Chrome, Edge, Firefox or Safari)

## Install and run

```bash
npm install
npm run dev        # development server at http://127.0.0.1:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite development server with hot reload |
| `npm run build` | Production build into `client/dist/` |
| `npm run preview` | Serves the production build at http://127.0.0.1:4173 |
| `npm test` | Unit tests for the simulation, progression, kart parts and sound models (Vitest, Node only, no browser) |
| `npm run test:e2e` | Builds, then runs the browser tests (Playwright) |
| `npm run test:all` | Unit tests, then build and browser tests |

### Browser tests

The browser tests drive the real production build in headless Chromium with GPU-backed WebGL. Install Playwright's Chromium once:

```bash
npx playwright install chromium
```

If that Chromium is not installed, the config falls back to the newest Chromium already in Playwright's cache, or to the browser at `PW_CHROMIUM_PATH`. Screenshots from every run are saved to `e2e/screenshots/`, and failure traces go to `test-results/`. On Linux CI without a GPU the tests use SwiftShader, which works but runs slowly.

The preset test runs a bot battle with eight karts and prints frame rate, draw calls and triangle counts for each graphics preset as `[performance]`.

## Game modes

**Bot Battle** (PLAY on the title screen):

- You against seven bots. Every bot shows a **BOT** tag above its kart, on the scoreboard and on the results screen.
- A 3-second countdown with the karts held still, then 3 minutes. The last 10 seconds are announced.
- **Scoring:** 100 points per elimination and 40 per assist. Ties are broken by eliminations, then fewest deaths, then damage dealt.
- A wrecked kart respawns after 3 seconds, away from enemies when possible. It is protected for 3 seconds, or until it attacks.
- **Results:** rank, score, eliminations, deaths, assists, damage and drift points for every driver. Play again starts a fresh match; Main menu returns to the title.

**Free Drive:** no timer, no bots and no damage. Use it to practise driving. It earns no XP or coins.

## Progression

- **XP and levels:** every finished Bot Battle pays XP, win or lose. More for takedowns, assists, damage, drifting and a high finish. Hard bots pay × 1.35, Easy × 0.75. Levels go up to 50.
- **Coins:** paid by matches, missions and achievements. They only buy cosmetics. There is no real-money shop.
- **Garage** (title screen): preview any item on a turntable, owned or not, then buy or equip it. Drag to turn the kart. Items unlock as free defaults, by level, with coins, or from achievements. Nothing in the garage changes how a kart drives.
- **Challenges** (title screen): three daily missions (new at local midnight), three weekly challenges (new on Monday), achievements with coin and item rewards, career stats and personal records.
- **Results screen:** XP and coins earned, a level bar, mission progress, and any new achievements, records and unlocks. Breakdown lists every part of the reward. The winner's kart plays its victory animation.

Progress is saved in the browser's LocalStorage under `nitro-mayhem:profile:v1`. It stays in that browser only: clearing site data starts a new profile.

### Abilities and energy

Every kart starts with the Plasma Orb and one random ability, and can carry three. Driving into an ability pod adds another. An ability costs energy (the EN bar) and then cools down.

| Ability | Cost | Cooldown | What it does |
| --- | --- | --- | --- |
| Plasma Orb | 20 | 4 s | Slow, gently homing orb that bursts on impact |
| Shockwave | 30 | 7 s | Ring of force that shoves nearby karts away |
| Magnetic Pulse | 30 | 9 s | Drags nearby karts in and scrambles their steering |
| Gravity Flip | 35 | 10 s | Throws nearby karts into the air, where they cannot steer |
| Nitro Ram | 25 | 9 s | Overdrive: faster, rams hurt far more, and you shrug off ram damage |
| Electric Trail | 25 | 11 s | Crackling trail that slows and zaps karts driving through it |
| Phase Shift | 25 | 12 s | Pass through karts, barriers and hazards, untouchable |
| Energy Shield | 25 | 12 s | Bubble that absorbs damage and blocks pulls, slows and launches |

Every ability has a counter. The pause menu lists your current abilities with their counters.

**Energy comes from:**

- Releasing a drift: 10, 20 or 32 by tier, multiplied by the combo.
- Clean landings after a jump.
- Energy gates and energy capsules: 20 each.
- Near misses, such as dodging an orb or passing an enemy closely at speed.

Hitting a wall sideways breaks the drift combo.

### Bot difficulty

Choose **Easy**, **Normal** or **Hard** under the PLAY button. The choice is saved with the settings.

- Difficulty sets how well bots drive, aim and use abilities.
- Each bot also has a personality (brawler, hunter, collector, stuntman, trickster or tank) that sets what it wants to do. Bots pick their own targets and goals; they do not all chase the player.
- A match director keeps 1 (Easy), 2 (Normal) or 3 (Hard) bots sent after the player at any time, so the player meets rivals within seconds even in a big arena. Each is sent for 14–22 s, then another bot may take over.

## Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Accelerate / brake and reverse | W / S or ↑ / ↓ | RT / LT | GAS / BRAKE buttons |
| Steer | A / D or ← / → | Left stick | Drag the left half of the screen |
| Drift (hold while steering) | Space | A | DRIFT button |
| Nitro | Shift | X or RB | NITRO button (its ring shows the tank) |
| Recover when stuck or flipped | R | Y | RECOVER button (shows when flipped) |
| Use the selected ability | E or Enter | B | Ability button (shows the ability's icon) |
| Next ability | Q | LB | NEXT button (shows the ability it switches to) |
| Pick ability slot 1, 2 or 3 | 1 / 2 / 3 | — | — |
| Pause | P or Esc | Start | Pause button, top right |
| Mute | M | — | Settings |

Drift is on **Space, not Ctrl**. Holding Ctrl while pressing W closes the browser tab (Ctrl+W), and a web page cannot block that shortcut.

Keys are read by physical position (`KeyboardEvent.code`), so WASD works on any keyboard layout. A flipped kart also turns itself upright after about 1.3 seconds. The ability and cycle buttons appear on touch screens only in Bot Battle.

### Phones and tablets

- **Landscape and fullscreen only.**
  - Play, Free Drive and Resume switch the browser to fullscreen and lock it to landscape, where the browser allows it (Android Chrome does).
  - Leaving fullscreen during a match (for example with the back gesture) pauses it. A **Back to fullscreen** button continues it.
  - Holding the device upright pauses the match and asks for a turn.
  - Some browsers cannot make a web page fullscreen: iPhone Safari, or a page that embeds the game and forbids it. There only landscape is required.
- **Sizing.** Touch buttons and the touch HUD scale with the screen height, so a short screen (a browser with its address bar showing) still leaves the road in view.
- **Touch HUD.**
  - The scoreboard shows the top three and the player.
  - The ability bar and speedometer are hidden.
  - The ability button shows the selected ability.
  - The NEXT button shows the next ability.
  - The NITRO button's ring is the tank.
- "Phone or tablet" means a device whose main input is touch and that cannot hover (`(hover: none) and (pointer: coarse)`). Touch-screen laptops keep the desktop behaviour.

## Settings

Settings open from the title screen (in a dialog; Done or Esc closes it) and from the pause menu:

- **Graphics:** Low, Medium or High. Touch devices start on Medium; everything else starts on High.
- **Camera shake:** on or off.
- **Show FPS:** on or off.
- **Music** and **Effects** volume: 0–100 %. They start at 60 % and 80 %.
- **Mute all:** on or off. M toggles it at any time.

Sound starts after the first click, key press or touch, because browsers block audio until then. It pauses while the tab is hidden.

Settings, including the bot difficulty, are saved in the browser's LocalStorage under `nitro-mayhem:settings:v1`.

| Preset | Pixel ratio cap | Shadows | Bloom | MSAA | Particles |
| --- | --- | --- | --- | --- | --- |
| Low | 1 | off | off | browser default | 50 % |
| Medium | 1.5 | 1024 px | half resolution | 2× | 80 % |
| High | 2 | 2048 px | full resolution | 4× | 100 % |

All presets use dynamic resolution. Render resolution drops in steps when frames run long, down to 60 % (Low), 70 % (Medium) or 75 % (High). It climbs back when there is headroom.

## Project layout

```
shared/   Simulation rules and game data. Pure JavaScript and Rapier, no browser APIs,
          so the future game server can run the same physics.
  src/config/      Balance data: kart tuning (vehicles.js), arena layouts (arenas/),
                   abilities.js, combat.js (health, energy, respawn, scoring),
                   bots.js (difficulty, personalities, roster), match.js (modes),
                   progression.js (levels, rewards, missions, achievements),
                   cosmetics.js (the garage catalogue)
  src/vehicle/     VehicleSim: suspension, grip, drift, nitro, recovery
  src/physics/     Rapier setup, arena colliders, moving hazards, barriers
  src/sim/         Simulation: fixed 60 Hz step and game events
  src/combat/      CombatSystem (health, damage, destruction, respawn),
                   AbilitySystem (loadouts and the eight abilities), PickupSystem
  src/bots/        NavGraph (arena navigation) and BotBrain (bot driver)
  src/match/       Match (countdown, timer, scoring) and MatchSession (one match)
  src/progression/ Levels, MatchTracker (what a match counts for missions) and
                   the profile rules: rewards, missions, achievements, buying,
                   equipping, cleaning a loaded save
  test/            Vitest unit tests
client/   The browser game (Vite, Three.js, React for menus, Zustand for UI state)
  src/core/        Game wiring, the fixed-step loop, fullscreen and landscape
                   handling on phones (screenMode.js)
  src/audio/       Synthesised sound: AudioEngine (Web Audio graph and mixer),
                   recipes.js (every sound effect), EngineSound, Music, and
                   GameAudio (connects game events to sounds)
  src/rendering/   Renderer, post-processing, procedural textures and geometry
  src/arenas/      Arena visuals, the stadium (stadium.js: crowd, towers, drones)
                   and the city backdrop
  src/vehicles/    Kart model built from parts (parts/: chassis, bodies, spoilers,
                   wheels, drivers), the paint and decal shader, boost trail
                   colours, victory animations
  src/garage/      The garage showroom scene, turntable and card thumbnails
  src/storage/     Saving and loading the player profile
  src/camera/      Chase camera
  src/controls/    Keyboard, gamepad and touch input
  src/effects/     Particles, skid marks, sparks, damage smoke; CombatView (ability
                   effects, explosions, pickups); SpeedLines; Confetti
  src/ui/          Menus, HUD, results screen with rewards, garage and challenges
                   screens, minimap, nameplates and damage numbers, touch
                   controls, styles
e2e/      Playwright browser tests
docs/     Architecture notes
```

`server/` (the Colyseus game server) arrives in Phase 5.

## Deployment

`npm run build` makes a fully static site in `client/dist/`: one `index.html` plus hashed files in `assets/`. All paths are relative, so the folder works from any URL path or as an uploaded zip. The total download is about 2.02 MB gzipped. Most of that is the physics engine, whose WebAssembly is inlined into its script.

The game portal SDK (ads, loading events, gameplay start and stop) is not integrated yet; that is Phase 7. Before uploading anywhere, check the portal's current developer requirements for file limits, SDK use and ad rules.

### Debug hook

In development builds, or with `?debug` in the URL, the page exposes `window.__nitro` (the game object and `telemetry()`) for the browser tests. Through `game.debug` it also offers test cheats: set the timer or energy, end the match, damage the player, give an ability, clear cooldowns, grant coins and XP, reset the profile.

The game is offline, so this only affects the person using it. It must be removed or locked down before online multiplayer (Phase 5). The authoritative server will also ignore anything a client claims.

## Asset licensing

Every texture, model, sign and effect in the game is generated by code in this repository at runtime. These include canvas textures, procedural geometry and shaders. Every sound effect and both music loops are synthesised at runtime by the Web Audio code in `client/src/audio/`. There are **no third-party art, model, texture, audio or font files**. Billboard brands such as VOLTWAVE are fictional.

The UI uses the player's system fonts (Segoe UI, Helvetica Neue, Roboto, Arial).

Third-party code libraries:

| Package | Version | Licence |
| --- | --- | --- |
| three | 0.188.0 | MIT |
| @dimforge/rapier3d-compat | 0.21.0 | Apache-2.0 |
| react, react-dom | 19.3.1 | MIT |
| zustand | 5.1.1 | MIT |
| vite, @vitejs/plugin-react | 8.4.5, 6.4.0 | MIT (build only) |
| vitest | 5.1.2 | MIT (tests only) |
| @playwright/test | 1.66.1 | Apache-2.0 (tests only) |
