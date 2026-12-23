import { expect, test } from '@playwright/test';
import { expectRenderedScene, openGame, shoot, telemetry, waitForTelemetry } from './helpers.js';

let problems;

test.beforeEach(async ({ page }) => {
  problems = await openGame(page);
});

test.afterEach(() => {
  expect(problems, problems.join('\n')).toEqual([]);
});

/** Real multi-finger touch through the Chrome DevTools Protocol. */
async function touchScreen(page) {
  const cdp = await page.context().newCDPSession(page);
  const fingers = new Map();
  const points = (ids) => ids.map((id) => ({ id, ...fingers.get(id) }));
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  return {
    down: (id, x, y) => { fingers.set(id, { x, y }); return send('touchStart', points([...fingers.keys()])); },
    move: (id, x, y) => { fingers.set(id, { x, y }); return send('touchMove', points([...fingers.keys()])); },
    // Chrome lifts exactly the fingers listed in a touchEnd (an empty list lifts all).
    up: async (id) => { const lifted = points([id]); fingers.delete(id); await send('touchEnd', lifted); },
  };
}

const centre = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const playerInput = (page) => page.evaluate(() => ({ ...window.__nitro.game.player.input }));

test('title screen fits a landscape phone', async ({ page }) => {
  const vp = page.viewportSize();
  expect((await telemetry(page)).preset).toBe('medium');
  for (const name of [/^Play/, 'Free Drive', 'Settings']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  }
  const logo = await page.locator('.logo-mayhem').boundingBox();
  const tagline = await page.locator('.tagline').boundingBox();
  expect(tagline.y).toBeGreaterThanOrEqual(logo.y + logo.height - 4);
  expectRenderedScene(expect, await shoot(page, 'mobile-title'));
});

test('touch controls drive and steer with several fingers at once', async ({ page }) => {
  const touch = await touchScreen(page);
  const vp = page.viewportSize();
  await page.getByRole('button', { name: 'Free Drive' }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'playing');
  await expect(page.locator('.touch-controls')).toBeVisible();
  await expect(page.locator('.hud.touch')).toBeVisible();
  // Free Drive has no combat: no ability buttons.
  await expect(page.locator('.btn-ability')).toHaveCount(0);

  // Nothing in the HUD may sit under a thumb button.
  const hudBoxes = [];
  for (const selector of ['.speedo', '.nitro', '.drift-meter', '.mode-chip']) {
    if (await page.locator(selector).count()) hudBoxes.push([selector, await page.locator(selector).boundingBox()]);
  }
  expect(hudBoxes.length).toBeGreaterThanOrEqual(2);
  for (const button of ['.btn-gas', '.btn-brake', '.btn-drift', '.btn-nitro']) {
    const b = await page.locator(button).boundingBox();
    for (const [name, h] of hudBoxes) expect(overlaps(b, h), `${button} overlaps ${name}`).toBe(false);
  }

  const gas = centre(await page.locator('.btn-gas').boundingBox());
  await touch.down(1, gas.x, gas.y);
  await waitForTelemetry(page, (t) => t.speedKmh > 40, { timeout: 4000 });

  // Second finger drags the steering pad to full right lock while gas stays held.
  const pad = { x: vp.width * 0.18, y: vp.height * 0.75 };
  await touch.down(2, pad.x, pad.y);
  for (let i = 1; i <= 6; i++) {
    await touch.move(2, pad.x + i * 12, pad.y);
    await page.waitForTimeout(20);
  }
  await expect.poll(() => playerInput(page)).toMatchObject({ steer: 1, throttle: 1 });

  // A third finger tapping inside the pad must not cancel the steering finger.
  await touch.down(3, pad.x - 40, pad.y - 30);
  await touch.up(3);
  await page.waitForTimeout(100);
  expect(await playerInput(page)).toMatchObject({ steer: 1, throttle: 1 });
  await shoot(page, 'mobile-driving');

  await touch.up(2);
  await expect.poll(() => playerInput(page)).toMatchObject({ steer: 0, throttle: 1 });
  await touch.up(1);
  await expect.poll(() => playerInput(page)).toMatchObject({ steer: 0, throttle: 0 });

  // Hold-to-drift and nitro buttons.
  const nitro = centre(await page.locator('.btn-nitro').boundingBox());
  await touch.down(4, nitro.x, nitro.y);
  await expect.poll(() => playerInput(page)).toMatchObject({ nitro: true });
  await touch.up(4);
  const drift = centre(await page.locator('.btn-drift').boundingBox());
  await touch.down(5, drift.x, drift.y);
  await expect.poll(() => playerInput(page)).toMatchObject({ handbrake: true });
  await touch.up(5);
  await expect.poll(() => playerInput(page)).toMatchObject({ handbrake: false, nitro: false });

  // Touch gestures must never scroll or zoom the page.
  const scroll = await page.evaluate(() => [window.scrollX, window.scrollY, window.visualViewport?.scale ?? 1]);
  expect(scroll).toEqual([0, 0, 1]);
});

test('pause button and menu work by touch', async ({ page }) => {
  await page.getByRole('button', { name: 'Free Drive' }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'playing');
  await page.locator('.hud-pause').tap();
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible();
  await shoot(page, 'mobile-pause');
  await page.getByRole('button', { name: 'Resume' }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'playing');
  await expect(page.locator('.touch-controls')).toBeVisible();
});

test('touch bot battle: ability and cycle buttons work and the HUD stays clear of thumbs', async ({ page }) => {
  const touch = await touchScreen(page);
  const vp = page.viewportSize();
  await page.getByRole('button', { name: /^Play/ }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'playing' && t.mode === 'botBattle', { timeout: 15_000 });
  await expect(page.locator('.btn-ability')).toBeVisible();
  await expect(page.locator('.btn-cycle')).toBeVisible();

  // Every HUD block is on screen, and none sits under a thumb button or overlaps another.
  const hud = {};
  for (const selector of ['.scoreboard', '.match-timer', '.minimap', '.vitals', '.ability-bar', '.nitro']) {
    const box = await page.locator(selector).boundingBox();
    expect(box, selector).not.toBeNull();
    expect(box.x, selector).toBeGreaterThanOrEqual(0);
    expect(box.y, selector).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, selector).toBeLessThanOrEqual(vp.width);
    expect(box.y + box.height, selector).toBeLessThanOrEqual(vp.height);
    hud[selector] = box;
  }
  const names = Object.keys(hud);
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      expect(overlaps(hud[names[i]], hud[names[j]]), `${names[i]} overlaps ${names[j]}`).toBe(false);
    }
  }
  for (const button of ['.btn-gas', '.btn-brake', '.btn-drift', '.btn-nitro', '.btn-ability', '.btn-cycle']) {
    const b = await page.locator(button).boundingBox();
    for (const [name, h] of Object.entries(hud)) expect(overlaps(b, h), `${button} overlaps ${name}`).toBe(false);
  }

  await waitForTelemetry(page, (t) => t.match.state === 'playing', { timeout: 6000 });
  const before = await telemetry(page);
  expect(before.loadout.selected).toBe(0);
  const ability = centre(await page.locator('.btn-ability').boundingBox());
  await touch.down(1, ability.x, ability.y);
  await touch.up(1);
  const fired = await waitForTelemetry(page, (t) => (t.loadout.cooldowns.plasmaOrb ?? 0) > 0);
  expect(fired.energy).toBeLessThan(before.energy);

  const cycle = centre(await page.locator('.btn-cycle').boundingBox());
  await touch.down(2, cycle.x, cycle.y);
  await touch.up(2);
  await expect.poll(async () => (await telemetry(page)).loadout.selected).toBe(1);

  // Tapping a slot on the ability bar selects it.
  const slot = centre(await page.locator('.ability-slot').first().boundingBox());
  await touch.down(3, slot.x, slot.y);
  await touch.up(3);
  await expect.poll(async () => (await telemetry(page)).loadout.selected).toBe(0);
  await shoot(page, 'mobile-battle');
});
