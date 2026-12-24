import { expect, test } from '@playwright/test';
import {
  angleDelta, expectRenderedScene, openGame, shoot, telemetry, teleport, waitForTelemetry, waitForTitle,
} from './helpers.js';

const EAST = -Math.PI / 2;
const SOUTH = Math.PI;
// A clear 75 m lane along the north wall, away from boost pads and moving hazards.
const OPEN_LANE = { x: 18, y: 1, z: -74 };

let problems;

test.beforeEach(async ({ page }) => {
  problems = await openGame(page);
});

test.afterEach(() => {
  expect(problems, problems.join('\n')).toEqual([]);
});

async function startDriving(page) {
  await page.getByRole('button', { name: 'Free Drive' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'playing' && t.mode === 'freeDrive');
}

/** Starts a Bot Battle from the title and waits for the countdown to finish. */
async function startBattle(page) {
  await page.getByRole('button', { name: /^Play/ }).click();
  await waitForTelemetry(page, (t) => t.screen === 'playing' && t.mode === 'botBattle', { timeout: 15_000 });
  return waitForTelemetry(page, (t) => t.match.state === 'playing', { timeout: 6000 });
}

/**
 * Parks the player a few metres behind the nearest bot, facing it, with full energy and
 * no cooldowns, and makes that bot hittable. Returns the bot's id.
 */
function lineUpBehindBot(page, back) {
  return page.evaluate((back) => {
    const g = window.__nitro.game;
    const me = g.player;
    const bots = g.sim.vehicles.filter((v) => v.id !== 'player' && v.alive && v.currPos.y < 2.5);
    const d = (v) => Math.hypot(v.currPos.x - me.currPos.x, v.currPos.z - me.currPos.z);
    bots.sort((a, b) => d(a) - d(b));
    const bot = bots[0];
    const lv = bot.body.linvel();
    const sp = Math.hypot(lv.x, lv.z);
    const dx = sp > 2 ? lv.x / sp : 0;
    const dz = sp > 2 ? lv.z / sp : -1;
    me.teleport({ x: bot.currPos.x - dx * back, y: bot.currPos.y + 0.3, z: bot.currPos.z - dz * back }, Math.atan2(-dx, -dz));
    g.camera.snap(g.kartView, me);
    g.debug.clearCooldowns();
    g.debug.setEnergy(100);
    me.fx.protect = 0;
    Object.assign(bot.fx, { protect: 0, shield: 0, shieldHp: 0, phase: 0 });
    bot.setPhased(false);
    return bot.id;
  }, back);
}

/** Records the simulation's events from now on; read them back with `recorded`. */
function recordEvents(page) {
  return page.evaluate(() => {
    const sim = window.__nitro.game.sim;
    window.__events = [];
    if (sim.__recording) return;
    sim.__recording = true;
    const emit = sim.emit.bind(sim);
    sim.emit = (type, data) => {
      window.__events.push({ type, ...data });
      emit(type, data);
    };
  });
}
const recorded = (page, type) => page.evaluate((type) => window.__events.filter((e) => e.type === type), type);

const kartHealth = (page, id) => page.evaluate((id) => window.__nitro.game.sim.vehicleById(id).health, id);

/** Places the kart and waits for it to settle on its suspension. */
async function placeKart(page, position, yaw) {
  await teleport(page, position, yaw);
  return waitForTelemetry(page, (t) => t.groundedWheels === 4 && t.speedKmh < 1, { timeout: 5000 });
}

test('title screen shows the menu over the live arena', async ({ page }) => {
  await expect(page.getByRole('button', { name: /^Play/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Play/ })).toContainText('Bot Battle');
  await expect(page.getByRole('button', { name: 'Free Drive' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
  await expect(page.locator('.controls-card')).toBeVisible();
  await page.waitForTimeout(800);
  const t = await telemetry(page);
  expect(t.drawCalls).toBeGreaterThan(20);
  expect(t.triangles).toBeGreaterThan(5000);
  expectRenderedScene(expect, await shoot(page, 'desktop-title'));
});

test('drives, uses nitro, steers and brakes with the keyboard', async ({ page }) => {
  await startDriving(page);
  const start = await placeKart(page, OPEN_LANE, EAST);

  await page.keyboard.down('KeyW');
  const moving = await waitForTelemetry(page, (t) => t.speedKmh > 50, { timeout: 4000 });
  expect(moving.position.x - start.position.x).toBeGreaterThan(4);
  expect(Math.abs(moving.position.z - start.position.z)).toBeLessThan(1);

  await page.keyboard.down('ShiftLeft');
  const boosted = await waitForTelemetry(page, (t) => t.boosting && t.nitro < moving.nitro - 0.05, { timeout: 3000 });
  await page.keyboard.up('ShiftLeft');
  expect(boosted.speedKmh).toBeGreaterThan(moving.speedKmh);
  await shoot(page, 'desktop-nitro');

  // Facing east, steering right turns the nose south: yaw goes down.
  const beforeTurn = await telemetry(page);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyD');
  const turned = await telemetry(page);
  expect(angleDelta(beforeTurn.yaw, turned.yaw)).toBeLessThan(-0.25);

  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  await waitForTelemetry(page, (t) => t.forwardSpeed < 0.5, { timeout: 3000 });
  await page.keyboard.up('KeyS');
});

test('a held drift charges tiers and pays out on release', async ({ page }) => {
  await startDriving(page);
  // The right-hand drift circles south of the lane, clear of the north-east sweeper.
  await placeKart(page, { x: 0, y: 1, z: -74 }, EAST);
  await page.keyboard.down('KeyW');
  await waitForTelemetry(page, (t) => t.speedKmh > 70, { timeout: 4000 });
  await page.keyboard.down('KeyD');
  await page.keyboard.down('Space');
  const drifting = await waitForTelemetry(page, (t) => t.drifting && t.driftTier >= 1, { timeout: 3000 });
  expect(drifting.groundedWheels).toBeGreaterThanOrEqual(3);
  await expect(page.locator('.drift-meter')).toBeVisible();
  await shoot(page, 'desktop-drift');
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyD');
  const released = await waitForTelemetry(page, (t) => !t.drifting && t.totalDriftPoints > 0, { timeout: 2000 });
  expect(released.boosting).toBe(true);
  await expect(page.locator('.toast', { hasText: /DRIFT LV\d/ })).toBeVisible();
  await page.keyboard.up('KeyW');
});

test('the skyway ramp launches the kart through its energy gate', async ({ page }) => {
  await startDriving(page);
  await placeKart(page, { x: 56, y: 1, z: -62 }, SOUTH);
  await page.keyboard.down('KeyW');
  const airborne = await waitForTelemetry(page, (t) => t.groundedWheels === 0 && t.position.y > 5.5, { timeout: 8000 });
  expect(airborne.upDot).toBeGreaterThan(0.8);
  await shoot(page, 'desktop-air');
  await expect(page.locator('.toast', { hasText: 'ENERGY GATE' })).toBeVisible({ timeout: 8000 });
  await page.keyboard.up('KeyW');
  // Lands on its wheels.
  await waitForTelemetry(page, (t) => t.groundedWheels === 4 && t.upDot > 0.9, { timeout: 5000 });
});

test('pause menu freezes the game and every button works', async ({ page }) => {
  await startDriving(page);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyW');

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible();
  const frozen = await telemetry(page);
  expect(frozen.screen).toBe('paused');
  await page.waitForTimeout(500);
  expect((await telemetry(page)).position).toEqual(frozen.position);
  await shoot(page, 'desktop-pause');

  await page.getByRole('button', { name: 'Resume' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'playing');

  await page.keyboard.press('KeyP');
  await page.getByRole('button', { name: 'Restart' }).click();
  const restarted = await waitForTelemetry(page, (t) => t.screen === 'playing');
  expect(Math.hypot(restarted.position.x + 20, restarted.position.z + 52)).toBeLessThan(1.5);

  await page.locator('.hud-pause').click();
  await page.getByRole('button', { name: 'Quit to title' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'title');
  await expect(page.getByRole('button', { name: /^Play/ })).toBeVisible();
});

test('held keys are released when the window loses focus', async ({ page }) => {
  await startDriving(page);
  await page.keyboard.down('KeyW');
  await waitForTelemetry(page, (t) => t.speedKmh > 20, { timeout: 4000 });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(200);
  const throttle = await page.evaluate(() => window.__nitro.game.player.input.throttle);
  expect(throttle).toBe(0);
  await page.keyboard.up('KeyW');
});

test('settings are saved and restored after a reload', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'Low' }).click();
  await page.getByRole('switch', { name: 'Show FPS' }).click();
  await page.getByRole('switch', { name: 'Camera shake' }).click();
  await expect.poll(async () => (await telemetry(page)).preset).toBe('low');
  await expect(page.locator('.fps-counter')).toBeVisible();

  await page.reload();
  await waitForTitle(page);
  expect((await telemetry(page)).preset).toBe('low');
  await expect(page.locator('.fps-counter')).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('radio', { name: 'Low' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Show FPS' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Camera shake' })).toHaveAttribute('aria-checked', 'false');
  expect(await page.evaluate(() => window.__nitro.game.camera.shakeEnabled)).toBe(false);
});

test('sound starts on the first click, follows the engine and mutes with M', async ({ page }) => {
  // Browsers allow audio only after a gesture: nothing exists until the player clicks.
  expect((await telemetry(page)).audio.state).toBe('locked');
  await startDriving(page);
  await expect.poll(async () => (await telemetry(page)).audio.state).toBe('running');
  // The music starts on the next frame after the audio context does.
  await expect.poll(async () => (await telemetry(page)).audio.music).toBe('menu');

  await placeKart(page, OPEN_LANE, EAST);
  const idle = (await telemetry(page)).audio;
  await page.keyboard.down('KeyW');
  const fast = await waitForTelemetry(page, (t) => t.speedKmh > 60, { timeout: 4000 });
  expect(fast.audio.engineHz).toBeGreaterThan(idle.engineHz * 1.3);
  await expect.poll(async () => (await telemetry(page)).audio.level).toBeGreaterThan(0.005);
  await page.keyboard.up('KeyW');

  await page.keyboard.press('KeyM');
  await expect.poll(async () => (await telemetry(page)).audio.volumes.muted).toBe(true);
  await expect.poll(async () => (await telemetry(page)).audio.level).toBeLessThan(0.0005);
  await page.keyboard.press('KeyM');
  await expect.poll(async () => (await telemetry(page)).audio.volumes.muted).toBe(false);
  await expect.poll(async () => (await telemetry(page)).audio.level).toBeGreaterThan(0.002);
});

test('a bot battle plays the battle music and the crowd cheers the start', async ({ page }) => {
  await startBattle(page);
  await expect.poll(async () => (await telemetry(page)).audio.music).toBe('battle');
  await expect.poll(async () => (await telemetry(page)).audio.counts.crowd ?? 0).toBeGreaterThan(0);
});

test('the volume sliders change the mix and are kept after a reload', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('slider', { name: 'Music volume' }).fill('30');
  await page.getByRole('slider', { name: 'Effects volume' }).fill('55');
  await expect.poll(async () => (await telemetry(page)).audio.volumes).toEqual({ music: 0.3, sfx: 0.55, muted: false });
  await page.getByRole('switch', { name: 'Mute all (M)' }).click();
  await expect.poll(async () => (await telemetry(page)).audio.volumes.muted).toBe(true);

  await page.reload();
  await waitForTitle(page);
  expect((await telemetry(page)).audio.volumes).toEqual({ music: 0.3, sfx: 0.55, muted: true });
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('slider', { name: 'Music volume' })).toHaveValue('30');
  await expect(page.getByRole('slider', { name: 'Effects volume' })).toHaveValue('55');
  await expect(page.getByRole('switch', { name: 'Mute all (M)' })).toHaveAttribute('aria-checked', 'true');
});

test('title settings open in a dialog that fits the screen and closes with Escape or Done', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  // Every control is on screen at 1280x720, the last one included.
  const done = dialog.getByRole('button', { name: 'Done' });
  await expect(done).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('switch', { name: 'Mute all (M)' })).toBeInViewport({ ratio: 1 });
  await shoot(page, 'desktop-title-settings');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  await page.getByRole('button', { name: 'Settings' }).click();
  await done.click();
  await expect(dialog).toBeHidden();
});

test('the canvas follows window resizes', async ({ page }) => {
  for (const size of [{ width: 960, height: 540 }, { width: 1600, height: 900 }, { width: 800, height: 600 }]) {
    await page.setViewportSize(size);
    await expect
      .poll(async () => {
        const t = await telemetry(page);
        const box = await page.locator('#game-root canvas').boundingBox();
        return (
          Math.round(box.width) === size.width &&
          Math.round(box.height) === size.height &&
          Math.abs(t.canvas.width - size.width * t.pixelRatio) <= 2 &&
          Math.abs(t.canvas.height - size.height * t.pixelRatio) <= 2
        );
      })
      .toBe(true);
  }
  expectRenderedScene(expect, await shoot(page, 'desktop-resized'));
});

// Triangle budgets per preset, about 20% above the most measured in a busy 8-kart battle
// (Phase 3: high 169k, medium 135k, low 107k; the kart model and the stadium crowd are
// most of it).
const TRIANGLE_BUDGET = { high: 200_000, medium: 165_000, low: 130_000 };

test('every graphics preset renders a bot battle', async ({ page }) => {
  await startBattle(page);
  const report = [];
  for (const preset of ['High', 'Medium', 'Low']) {
    await page.keyboard.press('Escape');
    await page.getByRole('radio', { name: preset }).click();
    await page.getByRole('button', { name: 'Resume' }).click();
    // Skip the shader-compile hitch after a preset change, then take the median of
    // several half-second FPS readings.
    await page.waitForTimeout(2500);
    const fpsSamples = [];
    for (let i = 0; i < 7; i++) {
      await page.waitForTimeout(500);
      fpsSamples.push((await telemetry(page)).fps);
    }
    const fps = fpsSamples.sort((a, b) => a - b)[3];
    const t = await telemetry(page);
    expect(t.preset).toBe(preset.toLowerCase());
    expect(t.karts).toBe(8);
    expect(t.drawCalls).toBeLessThan(300);
    expect(t.triangles).toBeLessThan(TRIANGLE_BUDGET[t.preset]);
    expectRenderedScene(expect, await shoot(page, `desktop-preset-${t.preset}`));
    report.push(`${t.preset}: ${fps} FPS with ${t.aliveKarts} karts, ${t.drawCalls} draw calls, ${t.triangles} triangles, render scale ${t.renderScale.toFixed(2)}`);
  }
  test.info().annotations.push({ type: 'performance', description: report.join(' | ') });
  console.log(`[performance] ${report.join(' | ')}`);
});

/** Simulates a GPU reset through the WEBGL_lose_context extension. */
function loseContext(page) {
  return page.evaluate(() => {
    const gl = window.__nitro.game.renderer.renderer.getContext();
    window.__loseContext = gl.getExtension('WEBGL_lose_context');
    window.__loseContext.loseContext();
  });
}

test('recovers when the GPU drops the WebGL context', async ({ page }) => {
  await startDriving(page);
  await placeKart(page, OPEN_LANE, EAST);
  const envBefore = await page.evaluate(() => window.__nitro.game.renderer.envMap.uuid);

  await loseContext(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Restoring graphics' })).toBeVisible();
  expect((await telemetry(page)).screen).toBe('paused');
  await shoot(page, 'desktop-context-lost');

  await page.evaluate(() => window.__loseContext.restoreContext());
  await expect(page.getByText('Restoring graphics')).toBeHidden();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.keyboard.down('KeyW');
  await waitForTelemetry(page, (t) => t.speedKmh > 40, { timeout: 4000 });
  await page.keyboard.up('KeyW');

  // Every reflective material now uses the environment map rendered in the new context.
  const env = await page.evaluate(() => {
    const r = window.__nitro.game.renderer;
    const used = new Set();
    r.scene.traverse((o) => {
      for (const m of [].concat(o.material || [])) if (m.envMap) used.add(m.envMap.uuid);
    });
    return { current: r.envMap.uuid, used: [...used] };
  });
  expect(env.current).not.toBe(envBefore);
  expect(env.used).toEqual([env.current]);
  expectRenderedScene(expect, await shoot(page, 'desktop-context-restored'));
});

test('offers a reload when the WebGL context never comes back', async ({ page }) => {
  await startDriving(page);
  await page.evaluate(() => { window.__nitro.game.restoreTimeoutMs = 300; });
  await loseContext(page);
  await expect(page.getByRole('heading', { name: 'Graphics stopped responding' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
  await shoot(page, 'desktop-context-gone');
});

test('bot battle: countdown, tagged bots, abilities that hit and hurt', async ({ page }) => {
  await page.getByRole('button', { name: /^Play/ }).click();
  const start = await waitForTelemetry(page, (t) => t.screen === 'playing' && t.mode === 'botBattle', { timeout: 15_000 });
  expect(start.match.state).toBe('countdown');
  expect(start.karts).toBe(8);
  expect(start.difficulty).toBe('normal');
  await expect(page.locator('.countdown')).toBeVisible();
  await expect(page.locator('.mode-name')).toHaveText('BOT BATTLE · NORMAL');
  // Seven rivals, every one tagged as a bot, and the player is not.
  await expect(page.locator('.scoreboard li')).toHaveCount(8);
  await expect(page.locator('.scoreboard .bot-tag')).toHaveCount(7);
  await expect(page.locator('.scoreboard li.me .bot-tag')).toHaveCount(0);
  // Input is locked during the countdown: throttle does not move the kart.
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(500);
  const locked = await telemetry(page);
  expect(Math.hypot(locked.position.x - start.position.x, locked.position.z - start.position.z)).toBeLessThan(0.5);
  await page.keyboard.up('KeyW');
  await shoot(page, 'desktop-battle-countdown');

  await waitForTelemetry(page, (t) => t.match.state === 'playing', { timeout: 6000 });
  await expect(page.locator('.match-timer')).toBeVisible();
  await expect(page.locator('.ability-slot.selected')).toBeVisible();

  // This test aims abilities at a bot: stop the director sending bots after the player.
  await page.evaluate(() => window.__nitro.game.debug.calmBots());
  // Nameplates with BOT tags float over the rivals: park behind one to see it.
  await lineUpBehindBot(page, 8);
  await expect.poll(() => page.locator('.nameplate:visible .bot-tag').count()).toBeGreaterThan(0);

  // Slot keys and cycling change the selection.
  await page.evaluate(() => window.__nitro.game.debug.give('shockwave', 1));
  await page.keyboard.press('KeyQ');
  await expect.poll(async () => (await telemetry(page)).loadout.selected).toBe(0);
  await page.keyboard.press('Digit2');
  await expect.poll(async () => (await telemetry(page)).loadout.selected).toBe(1);

  // A shockwave right behind a bot damages it, confirms the hit and costs energy.
  const target = await lineUpBehindBot(page, 4);
  const before = await kartHealth(page, target);
  await page.keyboard.press('KeyE');
  await expect.poll(() => kartHealth(page, target)).toBeLessThan(before);
  await expect(page.locator('.hit-marker')).toBeAttached();
  await expect(page.locator('.dmg-number.mine').first()).toBeVisible();
  const fired = await telemetry(page);
  expect(fired.loadout.cooldowns.shockwave).toBeGreaterThan(0);
  expect(fired.energy).toBeLessThan(100);
  await expect(page.locator('.ability-slot.selected.cooling')).toBeVisible();
  await shoot(page, 'desktop-battle-shockwave');

  // Pressing again during the cooldown is refused with feedback.
  await page.keyboard.press('KeyE');
  await expect(page.locator('.toast', { hasText: 'RECHARGING' })).toBeVisible();

  // A plasma orb fired from behind launches and ends its flight: it bursts on whatever it
  // meets, or fizzles out after its lifetime if the bot turned away. It can burst within a
  // frame or two, so the test reads the simulation's events rather than the live orb count.
  await page.keyboard.press('Digit1');
  await lineUpBehindBot(page, 12);
  await recordEvents(page);
  await page.keyboard.press('KeyE');
  await expect.poll(async () => (await recorded(page, 'ability')).filter((e) => e.vehicleId === 'player').map((e) => e.ability))
    .toEqual(['plasmaOrb']);
  await page.waitForTimeout(120);
  await shoot(page, 'desktop-battle-orb');
  const orbEnds = async () => [...await recorded(page, 'orbBurst'), ...await recorded(page, 'orbFizzle')]
    .filter((e) => e.ownerId === 'player').length;
  await expect.poll(orbEnds, { timeout: 5000 }).toBe(1);
});

test('a wrecked kart shows the death camera, then respawns protected', async ({ page }) => {
  await startBattle(page);
  await page.evaluate(() => window.__nitro.game.debug.damagePlayer(500, 'bot-1'));
  const dead = await waitForTelemetry(page, (t) => !t.alive);
  expect(dead.health).toBe(0);
  await expect(page.locator('.death-overlay')).toContainText('WRECKED');
  await expect(page.locator('.death-overlay .bot-tag')).toBeVisible();
  await expect(page.locator('.death-timer')).toContainText('Respawning in');
  await expect(page.locator('.kill-feed li.involved')).toHaveCount(1);
  await page.waitForTimeout(600);
  expectRenderedScene(expect, await shoot(page, 'desktop-battle-wrecked'));
  expect(await page.evaluate(() => window.__nitro.game.camera.mode)).toBe('death');

  const back = await waitForTelemetry(page, (t) => t.alive, { timeout: 6000 });
  expect(back.health).toBe(100);
  expect(back.fx.protect).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__nitro.game.camera.mode)).toBe('chase');
  await expect(page.locator('.chip-protect')).toBeVisible();
  await expect(page.locator('.death-overlay')).toHaveCount(0);
});

test('the match ends on time, shows results and Play Again starts a fresh match', async ({ page }) => {
  await startBattle(page);
  await page.evaluate(() => window.__nitro.game.debug.setTimeLeft(1.5));
  await expect(page.locator('.banner', { hasText: 'FINISH' })).toBeVisible({ timeout: 4000 });
  const ended = await telemetry(page);
  expect(ended.match.state).toBe('ended');

  const results = page.getByRole('dialog', { name: /Victory|Match over/ });
  await expect(results).toBeVisible({ timeout: 6000 });
  await expect(results.locator('tbody tr')).toHaveCount(8);
  await expect(results.locator('tbody .bot-tag')).toHaveCount(7);
  await expect(results.locator('tbody tr.me')).toContainText('You');
  for (const column of ['Score', 'Elims', 'Deaths', 'Assists', 'Damage', 'Drift pts']) {
    await expect(results.getByRole('columnheader', { name: column })).toBeVisible();
  }
  expectRenderedScene(expect, await shoot(page, 'desktop-results'));

  await results.getByRole('button', { name: 'Play again' }).click();
  const again = await waitForTelemetry(page, (t) => t.screen === 'playing' && t.match.state === 'countdown', { timeout: 15_000 });
  expect(again.match.timeLeft).toBe(180);
  expect(again.match.standings.every((s) => s.score === 0)).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Restart match' })).toBeVisible();
  await expect(page.locator('.loadout-info li')).toHaveCount(again.loadout.slots.length);
  await page.getByRole('button', { name: 'Quit to title' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'title' && t.mode === 'freeDrive', { timeout: 15_000 });
});

test('the bot difficulty is chosen on the title and kept', async ({ page }) => {
  await page.getByRole('radio', { name: 'Hard' }).click();
  await expect(page.getByRole('button', { name: /^Play/ })).toContainText('Hard');
  await page.reload();
  await waitForTitle(page);
  await expect(page.getByRole('radio', { name: 'Hard' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: /^Play/ }).click();
  const t = await waitForTelemetry(page, (t) => t.screen === 'playing' && t.mode === 'botBattle', { timeout: 15_000 });
  expect(t.difficulty).toBe('hard');
  await expect(page.locator('.mode-name')).toHaveText('BOT BATTLE · HARD');
});

test('the arena is picked on the title: Volcano Core loads, burns in its lava and is kept', async ({ page }) => {
  await expect(page.getByRole('radio', { name: 'Neon Circuit' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'Volcano Core' }).click();
  await expect(page.getByRole('button', { name: /^Play/ })).toContainText('Volcano Core');
  // The live arena behind the title is rebuilt as the volcano.
  await waitForTelemetry(page, (t) => t.screen === 'title' && t.arena === 'volcano-core' && t.arenaView === 'volcano-core' && !t.busy, { timeout: 20_000 });
  await page.waitForTimeout(800);
  expectRenderedScene(expect, await shoot(page, 'desktop-volcano-title'));

  // The choice survives a reload.
  await page.reload();
  await waitForTitle(page);
  await expect(page.getByRole('radio', { name: 'Volcano Core' })).toHaveAttribute('aria-checked', 'true');
  await waitForTelemetry(page, (t) => t.arena === 'volcano-core' && !t.busy, { timeout: 20_000 });

  const start = await startBattle(page);
  expect(start.arena).toBe('volcano-core');
  expect(start.karts).toBe(8);
  await expect(page.locator('.mode-arena')).toHaveText('VOLCANO CORE');
  await page.waitForTimeout(1500);
  const t = await telemetry(page);
  expect(t.drawCalls).toBeLessThan(300);
  expect(t.triangles).toBeLessThan(TRIANGLE_BUDGET[t.preset]);
  expectRenderedScene(expect, await shoot(page, 'desktop-volcano-battle'));

  // Drop into the north moat: the lava slows and burns the kart and the HUD warns.
  await recordEvents(page);
  await page.evaluate(() => {
    const g = window.__nitro.game;
    g.player.teleport({ x: 0, y: 0.6, z: -26 }, 0);
    g.camera.snap(g.kartView, g.player);
    Object.assign(g.player.fx, { protect: 0, shield: 0, shieldHp: 0, phase: 0 });
  });
  const burning = await waitForTelemetry(page, (t) => t.inLava, { timeout: 3000 });
  await waitForTelemetry(page, (t) => t.health < burning.health, { timeout: 3000 });
  await expect(page.locator('.toast').filter({ hasText: 'LAVA! GET OUT' })).toBeVisible();
  expect(await recorded(page, 'lavaEnter')).toEqual([expect.objectContaining({ vehicleId: 'player' })]);
  const burns = await recorded(page, 'damage');
  expect(burns.some((e) => e.targetId === 'player' && e.cause === 'lava')).toBe(true);
  expectRenderedScene(expect, await shoot(page, 'desktop-volcano-lava'));

  // Back on the title, Neon Circuit can be picked again.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quit to title' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'title' && !t.busy, { timeout: 15_000 });
  await page.getByRole('radio', { name: 'Neon Circuit' }).click();
  await waitForTelemetry(page, (t) => t.arena === 'neon-circuit' && t.arenaView === 'neon-circuit' && !t.busy, { timeout: 20_000 });
  await expect(page.getByRole('button', { name: /^Play/ })).toContainText('Neon Circuit');
});

test('a gamepad fires abilities with B and cycles them with LB', async ({ page }) => {
  // A stand-in for a standard-mapping gamepad: the game polls navigator.getGamepads every step.
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }));
    window.__pad = { connected: true, mapping: 'standard', buttons, axes: [0, 0, 0, 0] };
    navigator.getGamepads = () => [window.__pad];
  });
  const press = (i, on) => page.evaluate(({ i, on }) => {
    window.__pad.buttons[i] = { value: on ? 1 : 0, pressed: on };
  }, { i, on });
  await startBattle(page);
  const before = await telemetry(page);
  expect(before.loadout.selected).toBe(0);

  await press(1, true);
  const fired = await waitForTelemetry(page, (t) => (t.loadout.cooldowns.plasmaOrb ?? 0) > 0);
  expect(fired.energy).toBeLessThan(before.energy);
  await press(1, false);

  await press(4, true);
  await expect.poll(async () => (await telemetry(page)).loadout.selected).toBe(1);
  await press(4, false);
  // The game polls the pad once a frame: let it see the release before the next press.
  await page.waitForTimeout(150);
  // Holding a button fires once: no repeats while held.
  await press(4, true);
  await page.waitForTimeout(400);
  const held = await telemetry(page);
  expect(held.loadout.selected).toBe(2 % held.loadout.slots.length);
  await press(4, false);
});

// Phase 4: progression, garage and challenges.

const profileOf = async (page) => (await telemetry(page)).profile;

/** Ends a fresh Bot Battle on time and returns the results dialog. */
async function finishBattle(page) {
  await startBattle(page);
  await page.evaluate(() => window.__nitro.game.debug.setTimeLeft(1.5));
  const results = page.getByRole('dialog', { name: /Victory|Match over/ });
  await expect(results).toBeVisible({ timeout: 8000 });
  return results;
}

test('a match pays XP and coins, counts toward missions and is saved after a reload', async ({ page }) => {
  const before = await profileOf(page);
  expect(before).toMatchObject({ xp: 0, coins: 0, level: 1 });
  expect(before.stats.matches ?? 0).toBe(0);
  expect(before.daily.missions).toHaveLength(3);
  expect(before.weekly.missions).toHaveLength(3);
  await expect(page.getByTestId('profile-chip')).toContainText('1');

  const results = await finishBattle(page);
  const rewards = results.getByTestId('rewards');
  await expect(rewards).toBeVisible();
  const after = await profileOf(page);
  expect(after.stats.matches).toBe(1);
  // Every finished match pays something, win or lose.
  expect(after.xp).toBeGreaterThan(0);
  expect(after.coins).toBeGreaterThan(0);
  await expect(rewards.locator('.rw-xp')).toHaveText(`+${after.xp.toLocaleString('en-US')} XP`, { timeout: 4000 });
  await expect(rewards.locator('.rw-coins')).toContainText(`+${after.coins.toLocaleString('en-US')}`, { timeout: 4000 });
  // "Play matches" style missions move with every match.
  const progressed = [...after.daily.missions, ...after.weekly.missions].filter((m) => m.progress > 0);
  expect(progressed.length).toBeGreaterThan(0);
  await rewards.locator('summary', { hasText: 'Breakdown' }).click();
  await expect(rewards.locator('.rw-parts li').first()).toBeVisible();
  expectRenderedScene(expect, await shoot(page, 'desktop-results-rewards'));

  await page.reload();
  await waitForTitle(page);
  const kept = await profileOf(page);
  expect(kept.xp).toBe(after.xp);
  expect(kept.coins).toBe(after.coins);
  expect(kept.stats.matches).toBe(1);
  expect(kept.daily).toEqual(after.daily);
});

test('garage: preview, buy and equip cosmetics, and the kart wears them after a reload', async ({ page }) => {
  // Level 3 and enough coins for the Brawler body (1,200 coins from level 3).
  await page.evaluate(() => window.__nitro.game.debug.grant({ coins: 1500, xp: 700 }));
  const start = await profileOf(page);
  expect(start.level).toBe(3);
  expect(start.equipped.body).toBe('phantom');

  await page.getByRole('button', { name: 'Garage' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'garage' && t.garage.active && t.garage.visible);
  const garage = page.getByTestId('garage');
  // The garage opens on the vehicle classes; the cosmetics have their own tabs.
  await expect(garage.getByRole('tab', { name: 'Vehicles' })).toHaveAttribute('aria-selected', 'true');
  await garage.getByRole('tab', { name: 'Bodies' }).click();
  await expect(garage.getByRole('tab', { name: 'Bodies' })).toHaveAttribute('aria-selected', 'true');
  await expect(garage.getByRole('option')).toHaveCount(4);
  // The cards show small 3D renders of each body.
  await expect(garage.locator('img.swatch-thumb')).toHaveCount(4);

  // Selecting an item previews it on the turntable without buying it.
  await garage.locator('[data-item="brawler"]').click();
  await expect.poll(async () => (await telemetry(page)).garage.look.body).toBe('brawler');
  expect((await profileOf(page)).equipped.body).toBe('phantom');
  const action = garage.getByTestId('garage-action');
  await expect(action).toHaveText('Buy · 1,200');
  // A level-locked item cannot be bought.
  await garage.locator('[data-item="comet"]').click();
  await expect(action).toBeDisabled();
  await expect(action).toHaveText('Reach level 8');

  await garage.locator('[data-item="brawler"]').click();
  await action.click();
  await expect(garage.getByRole('status')).toContainText('Brawler bought and equipped');
  await expect(action).toHaveText('Equipped');
  const bought = await profileOf(page);
  expect(bought.equipped.body).toBe('brawler');
  expect(bought.owned).toContain('brawler');
  expect(bought.coins).toBe(start.coins - 1200);

  // Owned items equip for free; a default item is always owned.
  await garage.locator('[data-item="phantom"]').click();
  await expect(action).toHaveText('Equip');
  await action.click();
  await expect.poll(async () => (await profileOf(page)).equipped.body).toBe('phantom');
  await garage.locator('[data-item="brawler"]').click();
  await action.click();
  await expect.poll(async () => (await profileOf(page)).equipped.body).toBe('brawler');

  // Another category: the preview focuses on it and earned items say how to get them.
  await garage.getByRole('tab', { name: 'Victory' }).click();
  await expect.poll(async () => (await telemetry(page)).garage.focus).toBe('victory');
  await garage.locator('[data-item="backflip"]').click();
  await expect(garage.locator('.garage-detail-unlock')).not.toBeEmpty();

  // Dragging the floor to the left turns the turntable back (it turns forward by itself).
  const angle = (await telemetry(page)).garage.angle;
  await page.mouse.move(440, 420);
  await page.mouse.down();
  await page.mouse.move(320, 420, { steps: 6 });
  await page.mouse.up();
  expect((await telemetry(page)).garage.angle - angle).toBeLessThan(-0.4);
  expectRenderedScene(expect, await shoot(page, 'desktop-garage'));

  await page.keyboard.press('Escape');
  await waitForTelemetry(page, (t) => t.screen === 'title' && !t.garage.active);
  await expect.poll(async () => (await telemetry(page)).playerLook?.body).toBe('brawler');

  await page.reload();
  await waitForTitle(page);
  const kept = await profileOf(page);
  expect(kept.equipped.body).toBe('brawler');
  expect(kept.coins).toBe(bought.coins);
  expect((await telemetry(page)).playerLook.body).toBe('brawler');
});

const CLASSES = ['phantom', 'speedster', 'bulldozer', 'hover-runner', 'scrap-beast'];

test('garage: vehicle classes unlock with levels, show their stats, and the chosen class is driven in a match', async ({ page }) => {
  expect((await profileOf(page)).vehicle).toBe('phantom');
  await page.getByRole('button', { name: 'Garage' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'garage' && t.garage.active && t.garage.visible);
  const garage = page.getByTestId('garage');
  const action = garage.getByTestId('garage-action');
  await expect(garage.getByRole('tab', { name: 'Vehicles' })).toHaveAttribute('aria-selected', 'true');
  await expect(garage.getByRole('option')).toHaveCount(CLASSES.length);
  await expect(garage.locator('img.swatch-thumb')).toHaveCount(CLASSES.length);
  await expect(action).toHaveText('Driving');
  await expect(garage.getByTestId('vehicle-stats').locator('.stat-row')).toHaveCount(6);
  await expect(garage.getByTestId('garage-detail')).toContainText('Starter vehicle');

  // A locked class can be looked at and compared, not driven.
  await garage.locator('[data-item="bulldozer"]').click();
  await expect.poll(async () => (await telemetry(page)).garage.vehicle).toBe('bulldozer');
  await expect(action).toBeDisabled();
  await expect(action).toHaveText('Unlocks at level 4');
  await expect(garage.getByLabel('Ram power 5 of 5')).toBeVisible();
  await expect(garage.getByLabel('Top speed 1 of 5')).toBeVisible();
  await expect(garage.locator('[data-item="bulldozer"] .garage-item-badge')).toHaveText('LV 4');

  // Level 9 unlocks every class; each one shows its own model on the turntable.
  await page.evaluate(() => window.__nitro.game.debug.grant({ xp: 4100 }));
  expect((await profileOf(page)).level).toBe(9);
  for (const id of CLASSES) {
    await garage.locator(`[data-item="${id}"]`).click();
    await expect.poll(async () => (await telemetry(page)).garage.vehicle).toBe(id);
    await expect(garage.locator(`[data-item="${id}"] .garage-item-badge`)).toHaveText(id === 'phantom' ? 'Driving' : 'Unlocked');
    await page.waitForTimeout(250);
    expectRenderedScene(expect, await shoot(page, `desktop-garage-${id}`));
  }

  await garage.locator('[data-item="bulldozer"]').click();
  await expect(action).toHaveText('Drive this');
  await action.click();
  await expect(garage.getByRole('status')).toContainText('Bulldozer selected for your next match.');
  await expect(action).toHaveText('Driving');
  expect((await profileOf(page)).vehicle).toBe('bulldozer');
  // Cosmetics are previewed on the class the player drives.
  await garage.getByRole('tab', { name: 'Paint' }).click();
  await expect.poll(async () => (await telemetry(page)).garage.vehicle).toBe('bulldozer');

  await page.keyboard.press('Escape');
  await waitForTelemetry(page, (t) => t.screen === 'title' && !t.garage.active);
  await page.reload();
  await waitForTitle(page);
  expect((await profileOf(page)).vehicle).toBe('bulldozer');

  // The match puts the player in the Bulldozer, with its tougher armour; bots bring their own classes.
  await startBattle(page);
  const t = await telemetry(page);
  expect(t.vehicle).toBe('bulldozer');
  expect(t.maxHealth).toBe(120);
  expect(t.health).toBe(120);
  expect(t.kartClasses.find((k) => k.id === 'player').vehicle).toBe('bulldozer');
  for (const k of t.kartClasses) expect(CLASSES).toContain(k.vehicle);
  expect(new Set(t.kartClasses.map((k) => k.vehicle)).size).toBeGreaterThan(2);
  const hover = t.kartClasses.filter((k) => k.vehicle === 'hover-runner');
  for (const k of hover) expect(k.hover).toBe(true);
  await expect(page.getByLabel('Health 120')).toBeVisible();
  expectRenderedScene(expect, await shoot(page, 'desktop-battle-classes'));
});

test('challenges show missions, achievements and career stats', async ({ page }) => {
  await page.getByRole('button', { name: /^Challenges/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Challenges' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'Daily missions' }).locator('li')).toHaveCount(3);
  await expect(dialog.getByRole('region', { name: 'Weekly challenges' }).locator('li')).toHaveCount(3);
  await expect(dialog.locator('.ch-reset').first()).toContainText(/New in \d/);
  await shoot(page, 'desktop-challenges');

  await dialog.getByRole('tab', { name: 'Achievements' }).click();
  await expect(dialog.locator('.ch-summary')).toHaveText(/^0 of \d+ unlocked$/);
  expect(await dialog.locator('li.ch-achievement').count()).toBeGreaterThanOrEqual(15);

  await dialog.getByRole('tab', { name: 'Stats' }).click();
  await expect(dialog.getByRole('heading', { name: 'Career' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Personal records' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await waitForTelemetry(page, (t) => t.screen === 'title');
  await page.getByRole('button', { name: /^Challenges/ }).click();
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(dialog).toBeHidden();
});
