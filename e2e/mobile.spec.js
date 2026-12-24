import { expect, test } from '@playwright/test';
import { expectRenderedScene, openGame, settleAnimations, shoot, telemetry, waitForTelemetry } from './helpers.js';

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
  await settleAnimations(page);
  for (const name of [/^Play/, /^Online/, 'Private room', 'Garage', /^Challenges/, 'Free Drive', 'Settings']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  }
  const logo = await page.locator('.logo-mayhem').boundingBox();
  const tagline = await page.locator('.tagline').boundingBox();
  expect(tagline.y).toBeGreaterThanOrEqual(logo.y + logo.height - 4);
  expectRenderedScene(expect, await shoot(page, 'mobile-title'));

  // Settings open in a dialog with every control on screen, no scrolling needed.
  await page.getByRole('button', { name: 'Settings' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog.getByRole('radiogroup', { name: 'Graphics quality' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('switch', { name: 'Mute all (M)' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
  await shoot(page, 'mobile-title-settings');
  await dialog.getByRole('button', { name: 'Done' }).tap();
  await expect(dialog).toBeHidden();
});

test('touch controls drive and steer with several fingers at once', async ({ page }) => {
  const touch = await touchScreen(page);
  const vp = page.viewportSize();
  await page.getByRole('button', { name: 'Free Drive' }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'playing');
  await expect(page.locator('.touch-controls')).toBeVisible();
  await expect(page.locator('.hud.touch')).toBeVisible();
  // Free Drive has no combat: no ability buttons. The nitro tank lives on its button.
  await expect(page.locator('.btn-ability')).toHaveCount(0);
  await expect(page.locator('.btn-nitro .nitro-ring')).toBeVisible();
  await expect(page.locator('.speedo')).toHaveCount(0);

  // Nothing in the HUD may sit under a thumb button.
  const hudBoxes = [];
  for (const selector of ['.drift-meter', '.mode-chip', '.hud-pause']) {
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
  // The touch HUD is compact: the buttons carry the loadout and the nitro tank, and the
  // scoreboard shows the top three and the player.
  await expect(page.locator('.ability-bar')).toHaveCount(0);
  await expect(page.locator('.hud .nitro')).toHaveCount(0);
  expect(await page.locator('.scoreboard li').count()).toBeLessThanOrEqual(4);
  await expect(page.locator('.scoreboard li.me')).toHaveCount(1);

  // Every HUD block is on screen, and none sits under a thumb button or overlaps another.
  const hud = {};
  for (const selector of ['.scoreboard', '.match-timer', '.minimap', '.vitals', '.hud-pause']) {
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

  // NEXT shows the ability it switches to, and wraps round the loadout.
  const slots = before.loadout.slots.length;
  const cycle = centre(await page.locator('.btn-cycle').boundingBox());
  await touch.down(2, cycle.x, cycle.y);
  await touch.up(2);
  await expect.poll(async () => (await telemetry(page)).loadout.selected).toBe(1);
  await touch.down(3, cycle.x, cycle.y);
  await touch.up(3);
  await expect.poll(async () => (await telemetry(page)).loadout.selected).toBe(2 % slots);
  await shoot(page, 'mobile-battle');
});

test('phones play fullscreen and landscape: leaving either pauses the match', async ({ page }) => {
  const isFullscreen = () => page.evaluate(() => !!document.fullscreenElement);
  const screen = async () => (await telemetry(page)).screen;
  const landscape = page.viewportSize();

  // Play goes fullscreen from the same tap.
  await page.getByRole('button', { name: /^Play/ }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'playing', { timeout: 15_000 });
  expect(await isFullscreen()).toBe(true);

  // Leaving fullscreen (a back gesture) pauses behind a gate; one tap goes back in.
  await page.evaluate(() => document.exitFullscreen());
  await expect(page.getByRole('dialog', { name: 'Match paused' })).toBeVisible();
  expect(await screen()).toBe('paused');
  await shoot(page, 'mobile-fullscreen-gate');
  await page.getByRole('button', { name: 'Back to fullscreen' }).tap();
  await expect.poll(screen).toBe('playing');
  expect(await isFullscreen()).toBe(true);

  // Portrait pauses and asks for a turn; turning back leaves the pause menu up.
  await page.setViewportSize({ width: landscape.height, height: landscape.width });
  await expect(page.getByRole('dialog', { name: 'Turn your phone sideways' })).toBeVisible();
  expect(await screen()).toBe('paused');
  await shoot(page, 'mobile-rotate-gate');
  await page.setViewportSize(landscape);
  await expect(page.getByRole('dialog', { name: 'Turn your phone sideways' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Resume' }).tap();
  await expect.poll(screen).toBe('playing');
});

test('online: the private room dialog and the lobby fit a landscape phone', async ({ page }) => {
  const vp = page.viewportSize();
  await page.getByRole('button', { name: 'Private room' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Private room' });
  await settleAnimations(page);
  for (const name of ['New name', 'Create room', 'Join room', 'Close']) {
    await expect(dialog.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
  await expect(dialog.getByLabel('Room code')).toBeInViewport({ ratio: 1 });
  await shoot(page, 'mobile-online-private-room');
  await dialog.getByRole('button', { name: 'Close' }).tap();
  await expect(dialog).toBeHidden();

  // Quick Play in one tap; the lobby sits clear of the thumbs and the HUD.
  await page.getByRole('button', { name: /^Online/ }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'playing' && t.online?.status === 'connected', { timeout: 15_000 });
  const lobby = page.locator('.lobby-panel');
  await expect(lobby).toContainText('Quick Play');
  await settleAnimations(page);
  const panel = await lobby.boundingBox();
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(vp.width);
  expect(panel.y + panel.height).toBeLessThanOrEqual(vp.height);
  for (const selector of ['.btn-gas', '.btn-brake', '.btn-drift', '.btn-nitro', '.btn-ability', '.match-timer', '.minimap', '.vitals', '.scoreboard']) {
    const box = await page.locator(selector).boundingBox();
    expect(overlaps(panel, box), `lobby overlaps ${selector}`).toBe(false);
  }
  expectRenderedScene(expect, await shoot(page, 'mobile-online-lobby'));
  await page.locator('.hud-pause').tap();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu.getByRole('button', { name: 'Leave match' })).toBeInViewport({ ratio: 1 });
  await shoot(page, 'mobile-online-menu');
  await menu.getByRole('button', { name: 'Leave match' }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'title' && t.online === null, { timeout: 15_000 });
});

test('the garage and challenges fit a landscape phone and work by touch', async ({ page }) => {
  const vp = page.viewportSize();
  const inside = (box) => box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width + 1 && box.y + box.height <= vp.height + 1;
  await page.evaluate(() => window.__nitro.game.debug.grant({ coins: 1000, xp: 400 }));

  await page.getByRole('button', { name: 'Garage' }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'garage' && t.garage.visible);
  const garage = page.getByTestId('garage');
  await settleAnimations(page);
  for (const locator of [garage.getByRole('button', { name: 'Back' }), garage.getByRole('tablist'), garage.getByTestId('garage-action')]) {
    expect(inside(await locator.boundingBox())).toBe(true);
  }
  // The preview keeps the left side free of the panel, and the kart sits in it.
  const panel = await garage.locator('.garage-panel').boundingBox();
  expect(panel.x).toBeGreaterThan(vp.width * 0.4);
  expect((await telemetry(page)).garage.frame.right).toBeLessThan(0.62);

  // The vehicle classes come first; level 2 unlocks the Speedster.
  await expect(garage.getByRole('tab', { name: 'Vehicles' })).toHaveAttribute('aria-selected', 'true');
  await garage.locator('[data-item="speedster"]').tap();
  await expect.poll(async () => (await telemetry(page)).garage.vehicle).toBe('speedster');
  await expect(garage.getByTestId('vehicle-stats')).toBeInViewport({ ratio: 1 });
  await expect(garage.getByTestId('garage-action')).toHaveText('Drive this');
  await garage.getByTestId('garage-action').tap();
  await expect.poll(async () => (await telemetry(page)).profile.vehicle).toBe('speedster');
  expectRenderedScene(expect, await shoot(page, 'mobile-garage-vehicles'));

  await garage.getByRole('tab', { name: 'Paint' }).tap();
  await garage.locator('[data-item="crimson"]').tap();
  await expect(garage.getByTestId('garage-action')).toHaveText('Buy · 400');
  await garage.getByTestId('garage-action').tap();
  await expect.poll(async () => (await telemetry(page)).profile.equipped.paint).toBe('crimson');
  expectRenderedScene(expect, await shoot(page, 'mobile-garage'));
  await garage.getByRole('button', { name: 'Back' }).tap();
  await waitForTelemetry(page, (t) => t.screen === 'title');

  await page.getByRole('button', { name: /^Challenges/ }).tap();
  const dialog = page.getByRole('dialog', { name: 'Challenges' });
  await expect(dialog).toBeVisible();
  await settleAnimations(page);
  await expect(dialog.getByRole('tab', { name: 'Stats' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Back' })).toBeInViewport({ ratio: 1 });
  await shoot(page, 'mobile-challenges');
  await dialog.getByRole('tab', { name: 'Achievements' }).tap();
  await expect(dialog.locator('li.ch-achievement').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Back' }).tap();
  await expect(dialog).toBeHidden();
});
