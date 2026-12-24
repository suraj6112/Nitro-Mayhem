# Nitro Mayhem

A 3D multiplayer kart battle game for the browser, built for HTML5 game portals.

**Current state: Phase 6, content expansion, is in progress.** Its first part, five vehicle classes, is done. The first new arena, Volcano Core, is built and waits for the owner's review. The game has three modes:

- **Bot Battle:** a three-minute free-for-all against seven bots, with eight abilities, drift energy, health, destruction, respawns, scoring and a results screen.
- **Online Battle:** the same match against real players on the game server, by Quick Play or in a private room. Empty seats can hold bots, always tagged BOT.
- **Free Drive:** the Phase 1 practice mode, with no bots, timer or damage.

There are five vehicle classes that drive differently, four cosmetic bodies, and two arenas (Neon Circuit and Volcano Core). Driving, drifting with boost tiers, nitro, ramps, boost pads, energy gates, moving hazards, breakable barriers, lava, sinking and crumbling bridges and erupting vents all work.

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

Phase 5 added the following:
- An authoritative game server (`server/`, Colyseus) that runs the same simulation as the game.
- **Quick Play:** one click from the title. The room waits 12 s for real players, then bots fill the empty seats; a player who joins later takes a bot's seat.
- **Private rooms:** a five-character code and an invite link, up to 8 players. The creator chooses bots on or off, and the host starts each match.
- Client prediction for your own kart, smooth interpolation for everyone else, and reconnection that keeps your seat.
- Server-side input checks: rate limits, sequence checks, and removal of clients that flood or send garbage.

Phase 6 so far:
- **Five vehicle classes:** Phantom, Speedster, Bulldozer, Hover Runner and Scrap Beast. Each has its own handling, speed, health and ramming, its own 3D kit, and unlocks with player level.
- The garage opens on a Vehicles tab with six rating bars per class. Bots pick classes that suit their personality, and online every player drives the class they chose.
- **Volcano Core,** the second arena: a lava moat round the reactor, lift bridges that sink on a timer, tile bridges that crumble, launch decks and erupting magma vents. Pick it on the title screen.

Three more arenas, arena events, team modes and new abilities come next in Phase 6, and the portal SDK in Phase 7 (see [DEVELOPMENT.md](DEVELOPMENT.md)).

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
| `npm run server` | Starts the game server on port 2567 (needed for Online Battle) |
| `npm run server:dev` | The game server, restarted when its files change |
| `npm test` | Unit tests for the simulation, progression, kart parts, sound models, network code and the game server (Vitest, Node only, no browser) |
| `npm run test:e2e` | Builds, then runs the browser tests (Playwright). Starts its own game server |
| `npm run test:all` | Unit tests, then build and browser tests |

### Playing online on your own machine

Run the game server in a second terminal:

```bash
npm run server     # ws://127.0.0.1:2567
npm run dev
```

The game connects to port 2567 on the host that served the page, so other devices on your network can join through your computer's address (for example `http://192.168.1.20:5173`). To try a private room alone, open a second browser window (a private window has its own profile and name), create a room in one and join with its code or invite link in the other.

`?lag=150` in the page URL adds 150 ms of round trip to every message in that tab (0–1000), for trying prediction on a fast network. The server can add the same delay to everyone with `SIMULATE_LATENCY_MS`.

### Browser tests

The browser tests drive the real production build in headless Chromium with GPU-backed WebGL. They also start a game server on port 2567 with short waits and 20-second matches, so port 2567 must be free. Install Playwright's Chromium once:

```bash
npx playwright install chromium
```

If that Chromium is not installed, the config falls back to the newest Chromium already in Playwright's cache, or to the browser at `PW_CHROMIUM_PATH`. Screenshots from every run are saved to `e2e/screenshots/`, and failure traces go to `test-results/`. On Linux CI without a GPU the tests use SwiftShader, which works but runs slowly.

The preset test runs a bot battle with eight karts and prints frame rate, draw calls and triangle counts for each graphics preset as `[performance]`.

## Game modes

**Bot Battle** (PLAY on the title screen):

- You against seven bots. Every bot shows a **BOT** tag above its kart, on the scoreboard and on the results screen.
- A 3-second countdown with the karts held still, then 3 minutes. The last 10 seconds are announced.
- **Scoring:** 100 points per elimination and 40 per assist. Ties are broken by eliminations, then fewest deaths, then damage dealt. Drivers level on all of these share the lower place, and a win needs at least one point: a draw is nobody's win.
- A wrecked kart respawns after 3 seconds, away from enemies when possible. It is protected for 3 seconds, or until it attacks.
- **Results:** rank, score, eliminations, deaths, assists, damage and drift points for every driver. Play again starts a fresh match; Main menu returns to the title.

**Online Battle** (ONLINE and PRIVATE ROOM on the title screen):

- The same three-minute match and scoring as Bot Battle, on the game server, for up to 8 players.
- **Quick Play** (ONLINE): one click puts you in a public room. You drive freely in the lobby while it waits 12 s for more people; then bots fill the empty seats and the countdown starts. Someone who joins during a match takes a bot's seat; nobody joins in the last 30 s.
- **Private room:** create one (bots on or off) and share its code or invite link, or join a friend's by code. The host starts each match. With bots off, at least two players are needed.
- After the results the room starts the next lobby by itself. Leave from the menu (the match does not pause online).
- Players get a random guest name such as NeonViper42. NEW NAME in the private room dialog picks another.
- If the connection drops, the game reconnects to the same seat for up to 20 s.

**Free Drive:** no timer, no bots and no damage. Use it to practise driving. It earns no XP or coins.

## Arenas

Pick the arena in the **Arena** row on the title screen. Bot Battle and Free Drive use it, and the choice is saved. Online rooms use Neon Circuit for now.

- **Neon Circuit:** a neon stadium with sweeping arms, sliding blocks, breakable barriers and a skyway with jump platforms.
- **Volcano Core:** a geothermal plant inside a caldera. A lava moat rings the reactor in the middle. The lava burns 30 health a second (in Free Drive it only slows you) and holds the kart back; the banks slope out, so you can always drive out. The ways into the Core:
  - **Lift bridges** (east and west) sink into the lava every 14 s, stay under for 3 s and rise again. Their lamps go green when safe, flash yellow before sinking and turn red while under. One of the two is always up or about to be.
  - **Crumbling bridges** (north and south): each tile cracks under a kart, falls into the lava and comes back about 6 s later, once nobody is over it.
  - **Launch decks** (north and south) jump the moat through an energy gate.
  - Or drive through the lava and pay for it.

  Two lava streams cross the outer ring, each with two stone bridges. Four **magma vents** erupt in turn: the ground glows and rumbles for 2 s, then the vent burns and throws karts into the air. Two ability pods sit in vent mouths.

## Vehicle classes

Every class is a side-grade: each is the best at something and pays for it elsewhere. Classes unlock with player level, never with coins. Cosmetics fit every class.

| Class | Unlocks | Health | Top speed | Strengths | Weaknesses |
| --- | --- | --- | --- | --- | --- |
| Phantom | Start | 100 | 94 km/h | Fastest drift charge, sharp handling, good at everything | Best at no single stat but drifting |
| Speedster | Level 2 | 94 | 106 km/h | Highest top speed | Wide turns, light: rams hurt it more and do less |
| Bulldozer | Level 4 | 120 | 85 km/h | Rams deal 1.5× damage and it takes 0.7× from rams; heavy ram blade | Slowest to accelerate, widest turns, slow drift charge |
| Hover Runner | Level 6 | 78 | 90 km/h | Tightest turning at any speed, floats on thrusters and glides further off jumps (lower gravity) | Lowest health, light, slides more |
| Scrap Beast | Level 9 | 112 | 88 km/h | Quickest from a standstill, takes 0.9× damage from everything | Modest top speed and handling |

The garage bars (1 to 5) are worked out from the real tuning numbers against the other classes, so they never disagree with how a kart drives. The numbers live in `shared/src/config/vehicles.js`.

To compare the classes in bot matches, run `node shared/tools/balance.js [matches] [difficulty] [arena]` (default 20 matches on normal in `neon-circuit`; the other arena is `volcano-core`). It plays headless eight-kart matches, rotates every class through every seat, and prints each class's average place, win rate, score, takedowns, deaths, damage, falls and deaths in lava or vents.

## Progression

- **XP and levels:** every finished Bot Battle or Online Battle pays XP, win or lose. Online, the server works out each player's result and rewards; they pay like Normal bots. More for takedowns, assists, damage, drifting and a high finish. Hard bots pay × 1.35, Easy × 0.75. Levels go up to 50.
- **Coins:** paid by matches, missions and achievements. They only buy cosmetics. There is no real-money shop.
- **Garage** (title screen): the Vehicles tab picks the class you drive; a locked class can be looked at and compared. The other tabs preview any cosmetic on a turntable, owned or not, then buy or equip it. Drag to turn the kart. Cosmetics unlock as free defaults, by level, with coins, or from achievements, and they never change how a kart drives.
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

Settings, including the bot difficulty and the arena, are saved in the browser's LocalStorage under `nitro-mayhem:settings:v1`.

| Preset | Pixel ratio cap | Shadows | Bloom | MSAA | Particles |
| --- | --- | --- | --- | --- | --- |
| Low | 1 | off | off | browser default | 50 % |
| Medium | 1.5 | 1024 px | half resolution | 2× | 80 % |
| High | 2 | 2048 px | full resolution | 4× | 100 % |

All presets use dynamic resolution. Render resolution drops in steps when frames run long, down to 60 % (Low), 70 % (Medium) or 75 % (High). It climbs back when there is headroom.

## Project layout

```
shared/   Simulation rules and game data. Pure JavaScript and Rapier, no browser APIs,
          so the game server runs the same physics.
  src/config/      Balance data: the vehicle classes (vehicles.js), arena layouts (arenas/),
                   abilities.js, combat.js (health, energy, respawn, scoring),
                   bots.js (difficulty, personalities, roster), match.js (modes),
                   progression.js (levels, rewards, missions, achievements),
                   cosmetics.js (the garage catalogue)
  src/vehicle/     VehicleSim: suspension, grip, drift, nitro, recovery
  src/physics/     Rapier setup, arena colliders, moving hazards, barriers,
                   lifts and crumbling tiles; ArenaHazards (lava and vents)
  src/sim/         Simulation: fixed 60 Hz step and game events
  src/combat/      CombatSystem (health, damage, destruction, respawn),
                   AbilitySystem (loadouts and the eight abilities), PickupSystem
  src/bots/        NavGraph (arena navigation) and BotBrain (bot driver)
  src/match/       Match (countdown, timer, scoring) and MatchSession (one match)
  src/progression/ Levels, MatchTracker (what a match counts for missions) and
                   the profile rules: rewards, missions, achievements, buying,
                   equipping, cleaning a loaded save
  src/net/         What client and server agree on: protocol.js (rates, limits,
                   message types, room codes), codec.js (binary inputs and
                   snapshots), binary.js, names.js (guest names)
  test/            Vitest unit tests
  tools/           balance.js: headless bot matches that compare the vehicle classes
server/   The authoritative game server (Node, Colyseus)
  src/rooms/       BattleRoom (one room: seats, rounds, messages, snapshots) and
                   its synchronised state (state.js)
  src/simulation/  OnlineMatch: the match on the server, with seats for people
                   and bots
  src/validation/  InputGate: rate limits and order checks for each player's inputs
  src/matchmaking/ Private room codes
  src/config.js    Timings and environment variables
  test/            Room, matchmaking, prediction and input tests against a real server
client/   The browser game (Vite, Three.js, React for menus, Zustand for UI state)
  src/core/        Game wiring, the fixed-step loop, fullscreen and landscape
                   handling on phones (screenMode.js)
  src/networking/  NetClient (the connection to a room) and NetSession (an online
                   match: prediction, reconciliation, interpolation)
  src/audio/       Synthesised sound: AudioEngine (Web Audio graph and mixer),
                   recipes.js (every sound effect), EngineSound, Music, and
                   GameAudio (connects game events to sounds)
  src/rendering/   Renderer, post-processing, procedural textures and geometry
  src/arenas/      Arena visuals (ArenaView for Neon Circuit, VolcanoView; index.js
                   picks one per arena), the stadium (stadium.js: crowd, towers,
                   drones, a colour palette per arena) and the city backdrop
  src/vehicles/    Kart model built from parts (parts/: chassis, bodies, spoilers,
                   wheels, drivers, class kits and hover pods), the paint and decal shader, boost trail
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
render.yaml  Render Blueprint for hosting the game server (see Deployment)
```

## Deployment

The game has two parts that are deployed separately: the static client and the game server.

### The client

`npm run build` makes a fully static site in `client/dist/`: one `index.html` plus hashed files in `assets/`. All paths are relative, so the folder works from any URL path or as an uploaded zip. The total download is about 2.10 MB gzipped. Most of that is the physics engine, whose WebAssembly is inlined into its script; the multiplayer client library adds about 80 KB.

Set the game server's address when building:

```bash
VITE_SERVER_URL=wss://game.example.com npm run build
```

Without it the game tries port 2567 on the host that served the page, which only suits local testing. A page served over HTTPS (every game portal) can only open `wss://` connections, so the server needs TLS.

### The game server

The server is a long-running Node.js process with WebSocket connections. It cannot run on static hosting or on serverless functions that stop between requests. Any host that runs a Node 22 process and passes WebSockets works: a small virtual server, or a container or app platform.

```bash
npm ci
PORT=2567 npm run server
```

The server needs the `shared/` and `server/` folders and the root `package.json` and `package-lock.json`; `client/` is not used at run time.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | 2567 | Port to listen on |
| `SNAPSHOT_HZ` | 30 | Snapshots per second to each player (10–60). The simulation always runs at 60 Hz |
| `QUICK_PLAY_WAIT` | 12 | Seconds a Quick Play room waits for people before bots fill it |
| `MATCH_SECONDS` | 180 | Match length (10–900) |
| `SIMULATE_LATENCY_MS` | 0 | Testing only: delay added to every message |

- Put it behind a TLS-terminating proxy (or the platform's HTTPS) and point `VITE_SERVER_URL` at it as `wss://`. The proxy must allow WebSocket upgrades and keep idle connections open for at least a minute.
- `GET /__healthcheck` answers 200 while the server is up, for the platform's health checks.
- On SIGTERM or SIGINT it closes its rooms and exits.
- One process keeps every room in memory. One eight-kart room needs about 0.4 ms of CPU per 60 Hz step on the development machine (about 2.5 % of one core), and about 20 KB/s of upload per player (snapshots are about 580 bytes, 30 a second). Running several processes behind one address needs Colyseus's shared presence and driver (Redis); that is not set up.
- Rooms and matches live only in memory: restarting the server ends every match in progress.
- A hosted server costs money every month, while it runs, whether anyone plays or not. Pick a region near most players; players far from it see more delay.

### Hosting the game server on Render

`render.yaml` in the repository root is a Render Blueprint for the game server. It sets up:

- the build (`npm ci --omit=dev`) and the start command (`npm run server`);
- the health check (`/__healthcheck`);
- Node 22, the region and the plan.

Render gives the service HTTPS and sets `PORT` (10000), and the server listens on that port.

1. Push the repository to GitHub, including `render.yaml`.
2. In the Render Dashboard choose **New → Blueprint**, connect the repository and apply the Blueprint. Render creates a web service called `nitro-mayhem-server` and deploys it.
3. When the deploy is live, open `https://<service-name>.onrender.com/__healthcheck` in a browser. It should show `OK`. The service's address is on its page in the Dashboard.
4. Point the client at `wss://<service-name>.onrender.com` (next section). The address must start with `wss://`: Render redirects plain `ws://` connections, and WebSocket clients do not follow the redirect.

Things to know:

- **Region.** `render.yaml` uses `singapore`. Render cannot move a service to another region, so change the value before the first apply. Moving later means a new service, a new address and a new client build.
- **The free plan is for testing.**
  - A free service stops after 15 minutes without incoming requests or WebSocket messages, and takes about a minute to start again. The first join after a quiet spell can be slow or fail. Open the health check address first and wait for `OK`.
  - Free services get 0.1 CPU and a monthly allowance of instance hours, and Render can restart them at any time.
  - Before real players arrive, change `plan` to a paid instance type (for example `0.5c-512mb`). Check the current prices on Render's pricing page.
- **Deploys end matches.** A deploy replaces the server and closes every connection. `buildFilter` only deploys automatically for changes to the server: `server/`, `shared/`, the root `package.json`, `package-lock.json` and `render.yaml`. Client-only commits do not restart it.
- **One instance.** Rooms live in one process's memory (see above), so the service must not be scaled to more instances.

### Pointing the client on Vercel at the server

`VITE_SERVER_URL` is read when the client is **built**, not when the page runs.

1. In the Vercel project open **Settings → Environment Variables**.
2. Add `VITE_SERVER_URL` with the value `wss://<service-name>.onrender.com`. Choose Production, and also Preview if preview builds should play online.
3. Redeploy the latest deployment so a new build picks the variable up. Changing the variable alone does not change the live site.
4. Open the site and choose **Online**. The ping in the HUD should show a number of milliseconds. Then try a private room from two devices on different networks.

The game portal SDK (ads, loading events, gameplay start and stop) is not integrated yet; that is Phase 7. Before uploading anywhere, check the portal's current developer requirements for file limits, SDK use and ad rules.

### Debug hook

In development builds, or with `?debug` in the URL, the page exposes `window.__nitro` (the game object and `telemetry()`) for the browser tests. Through `game.debug` it also offers test cheats: set the timer or energy, end the match, damage the player, give an ability, clear cooldowns, grant coins and XP, reset the profile.

Offline this only affects the person using it. Online it cannot change a match: the server runs the only real simulation, scores every match and works out every reward, and it ignores anything a client claims. A cheat in an online match only changes that player's local copy until the next snapshot corrects it. The profile itself is still kept in the browser (see Progression), where its owner can edit it.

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
| @colyseus/sdk (client) | 0.18.10 | MIT |
| @colyseus/core, @colyseus/ws-transport, @colyseus/schema (server) | 0.18.30, 0.18.5, 5.0.53 | MIT |
| vite, @vitejs/plugin-react | 8.4.5, 6.4.0 | MIT (build only) |
| vitest | 5.1.2 | MIT (tests only) |
| @playwright/test | 1.66.1 | Apache-2.0 (tests only) |
