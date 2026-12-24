import { expect, test } from '@playwright/test';
import {
  expectRenderedScene, openGame, settleAnimations, shoot, telemetry, waitForTelemetry, waitForTitle,
} from './helpers.js';

// Online play against the real game server that playwright.config.js starts, with short
// timings: Quick Play waits 3 s for people, matches last 20 s.

let problems;

test.beforeEach(async ({ page }) => {
  problems = await openGame(page);
});

test.afterEach(() => {
  expect(problems, problems.join('\n')).toEqual([]);
});

const connected = (page, timeout = 15_000) => waitForTelemetry(
  page, (t) => t.screen === 'playing' && t.online?.status === 'connected', { timeout },
);

/** Where a kart is on this page: its own ('player') or another seat's ('k3'). */
const kartAt = (page, id) => page.evaluate((id) => {
  const v = window.__nitro.game.sim.vehicles.find((k) => k.id === id);
  return v ? { x: v.currPos.x, y: v.currPos.y, z: v.currPos.z } : null;
}, id);

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Drops console lines a test causes on purpose (the browser logs failed requests itself). */
function forget(list, pattern) {
  for (let i = list.length - 1; i >= 0; i--) if (pattern.test(list[i])) list.splice(i, 1);
}

async function drive(page, ms) {
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(ms);
  await page.keyboard.up('KeyW');
}

async function leaveMatch(page) {
  await page.locator('.hud-pause').click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toContainText('The match keeps going');
  await expect(menu.getByRole('button', { name: /^Restart/ })).toHaveCount(0);
  await menu.getByRole('button', { name: 'Leave match' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'title' && t.online === null, { timeout: 15_000 });
}

test('Quick Play: one click from the title into a room that bots fill', async ({ page }) => {
  const online = page.getByRole('button', { name: /^Online/ });
  await expect(online).toContainText(/Quick Play · as [A-Z][a-z]+[A-Z][a-z]+\d\d/);
  await online.click();
  const t = await connected(page);
  expect(t.mode).toBe('online');
  expect(t.online.room.isPrivate).toBe(false);

  // The lobby: free driving while the room waits for people.
  const lobby = page.locator('.lobby-panel');
  await expect(lobby).toContainText('Quick Play');
  await expect(lobby).toContainText(/Match starts in \d+s/);
  await expect(page.locator('.match-timer')).toHaveText('LOBBY');
  await expect(page.locator('.ping-chip')).toHaveText(/^\d+ ms$/);
  await expect(page.locator('.mode-name')).toHaveText('ONLINE BATTLE · QUICK PLAY');
  expectRenderedScene(expect, await shoot(page, 'online-lobby'));

  // No one else came: bots take the other seven seats, tagged as bots.
  const full = await waitForTelemetry(page, (t) => t.online.phase !== 'waiting' && t.online.room.players.length === 8, { timeout: 15_000 });
  expect(full.online.room.players.filter((p) => p.isBot)).toHaveLength(7);
  expect(full.online.room.players.filter((p) => p.me)).toHaveLength(1);
  await waitForTelemetry(page, (t) => t.online.phase === 'playing', { timeout: 8000 });
  await expect(lobby).toBeHidden();
  await expect(page.locator('.scoreboard .bot-tag')).toHaveCount(7);

  // The predicted kart drives and stays on the server's path.
  const before = await kartAt(page, 'player');
  await drive(page, 2000);
  const after = await kartAt(page, 'player');
  expect(distance(before, after)).toBeGreaterThan(8);
  const driven = await telemetry(page);
  expect(driven.online.lastError).toBeLessThan(0.25);
  expectRenderedScene(expect, await shoot(page, 'online-quick-play'));

  await leaveMatch(page);
});

test('with Volcano Core picked, online rooms still play Neon Circuit and the title gets the volcano back', async ({ page }) => {
  await page.getByRole('radio', { name: 'Volcano Core' }).click();
  await waitForTelemetry(page, (t) => t.screen === 'title' && t.arenaView === 'volcano-core' && !t.busy, { timeout: 20_000 });

  // Rooms are not synced per arena yet: the server and the client both run Neon Circuit.
  await page.getByRole('button', { name: /^Online/ }).click();
  const t = await connected(page);
  expect(t.arena).toBe('neon-circuit');
  expect(t.arenaView).toBe('neon-circuit');
  await expect(page.locator('.mode-arena')).toHaveText('NEON CIRCUIT');
  const before = await kartAt(page, 'player');
  await drive(page, 1500);
  expect(distance(before, await kartAt(page, 'player'))).toBeGreaterThan(5);
  expect((await telemetry(page)).online.lastError).toBeLessThan(0.25);

  await leaveMatch(page);
  await waitForTelemetry(page, (t) => t.arena === 'volcano-core' && t.arenaView === 'volcano-core' && !t.busy, { timeout: 20_000 });
  await expect(page.getByRole('radio', { name: 'Volcano Core' })).toHaveAttribute('aria-checked', 'true');
  expectRenderedScene(expect, await shoot(page, 'online-back-to-volcano'));
});

test('private room: a friend joins with the invite link, the host starts, both see each other drive', async ({ page, browser }) => {
  test.setTimeout(150_000);
  // The host makes a room without bots.
  await page.getByRole('button', { name: 'Private room' }).click();
  const dialog = page.getByRole('dialog', { name: 'Private room' });
  await expect(dialog.getByRole('button', { name: 'Create room' })).toBeVisible();
  await shoot(page, 'online-private-dialog');
  const nameBefore = await dialog.getByTestId('player-name').textContent();
  await dialog.getByRole('button', { name: 'New name' }).click();
  await expect(dialog.getByTestId('player-name')).not.toHaveText(nameBefore);
  const hostName = await dialog.getByTestId('player-name').textContent();
  await dialog.getByRole('radio', { name: 'Off' }).click();
  await expect(dialog).toContainText('Only real players');
  await dialog.getByRole('button', { name: 'Create room' }).click();
  await connected(page);

  const lobby = page.locator('.lobby-panel');
  const code = (await page.getByTestId('room-code').textContent()).trim();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
  await expect(lobby).toContainText('Private room');
  await expect(lobby).toContainText('1/8 players');
  await expect(lobby).toContainText(`${hostName} (you)`);
  await expect(lobby.getByRole('button', { name: 'Need one more player' })).toBeDisabled();
  expect(await page.evaluate(() => window.__nitro.game.inviteLink())).toBe(`http://127.0.0.1:4173/?room=${code}`);

  // The friend opens the invite link in a browser of their own.
  const friendContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const friend = await friendContext.newPage();
  const friendProblems = await openGame(friend, `/?debug&room=${code}`);
  const join = friend.getByRole('dialog', { name: 'Private room' });
  await expect(join.getByLabel('Room code')).toHaveValue(code);
  await join.getByRole('button', { name: 'Join room' }).click();
  const f = await connected(friend);
  expect(f.online.room.code).toBe(code);
  expect(f.online.room.isHost).toBe(false);
  await expect(friend.locator('.lobby-panel')).toContainText('Waiting for the host');
  await expect(lobby).toContainText('2/8 players');

  // The host starts; no bots join.
  await lobby.getByRole('button', { name: 'Start match' }).click();
  await waitForTelemetry(page, (t) => t.online.phase === 'playing', { timeout: 10_000 });
  await waitForTelemetry(friend, (t) => t.online.phase === 'playing', { timeout: 10_000 });
  const started = await telemetry(page);
  expect(started.online.room.players).toHaveLength(2);
  expect(started.online.room.players.some((p) => p.isBot)).toBe(false);

  // The friend drives; the host sees that kart move.
  const friendSeat = `k${f.online.slot}`;
  const seenBefore = await kartAt(page, friendSeat);
  const ownBefore = await kartAt(friend, 'player');
  await drive(friend, 2500);
  await friend.waitForTimeout(300);
  const ownAfter = await kartAt(friend, 'player');
  const seenAfter = await kartAt(page, friendSeat);
  expect(distance(ownBefore, ownAfter)).toBeGreaterThan(10);
  expect(distance(seenBefore, seenAfter)).toBeGreaterThan(10);
  // Both agree where the friend is (the host draws it 100 ms behind).
  expect(distance(seenAfter, ownAfter)).toBeLessThan(4);
  expectRenderedScene(expect, await shoot(page, 'online-private-host'));
  expectRenderedScene(expect, await shoot(friend, 'online-private-friend'));

  // The match ends on time: results with rewards, then back to the room.
  const results = page.getByRole('dialog', { name: /Victory!|Match over/ });
  await expect(results).toBeVisible({ timeout: 40_000 });
  await expect(results.locator('.place-sub')).toHaveText('of 2 · Online Battle');
  await expect(results.getByTestId('rewards')).toBeVisible();
  await expect(results).toContainText(/Next lobby in \d+s/);
  await expect(friend.getByRole('dialog', { name: /Victory!|Match over/ })).toBeVisible({ timeout: 5000 });
  await settleAnimations(page);
  await shoot(page, 'online-results');
  await results.getByRole('button', { name: 'Back to the arena' }).click();
  await expect(lobby).toContainText(/Match over|Start when your friends are in/);
  // The room gets the next match ready; the friend's results close by themselves.
  await waitForTelemetry(page, (t) => t.online.phase === 'waiting' && t.online.round === 2, { timeout: 30_000 });
  await waitForTelemetry(friend, (t) => t.screen === 'playing' && t.online.round === 2, { timeout: 10_000 });
  await expect(page.getByTestId('room-code')).toHaveText(code);

  // The friend leaves; the host is alone again.
  await leaveMatch(friend);
  await expect(lobby).toContainText('1/8 players', { timeout: 10_000 });
  expect(friendProblems, friendProblems.join('\n')).toEqual([]);
  await friendContext.close();
});

test('a room code that does not exist says so on the title', async ({ page }) => {
  await page.getByRole('button', { name: 'Private room' }).click();
  const dialog = page.getByRole('dialog', { name: 'Private room' });
  const input = dialog.getByLabel('Room code');
  // Pasting a whole invite link keeps just the code.
  await input.fill('https://example.com/?room=zz-zz9');
  await expect(input).toHaveValue('ZZZZ9');
  await dialog.getByRole('button', { name: 'Join room' }).click();
  await expect(dialog.getByRole('alert')).toContainText(/room/i, { timeout: 10_000 });
  const t = await telemetry(page);
  expect(t.screen).toBe('title');
  expect(t.online).toBe(null);
  // The browser's own log line for the server's "no such room" answer.
  forget(problems, /Failed to load resource: the server responded with a status of 522/);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('with 150 ms of lag the kart still answers at once, and a dropped connection comes back', async ({ page }) => {
  await page.goto('/?debug&lag=150');
  await waitForTitle(page);
  await page.getByRole('button', { name: /^Online/ }).click();
  const t = await connected(page);
  const joinedAt = Date.now();
  await waitForTelemetry(page, (t) => t.online.rtt >= 150, { timeout: 8000 });

  // Prediction: the kart moves on the first frames of throttle, before the server hears of it.
  const before = await kartAt(page, 'player');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(250);
  const early = await kartAt(page, 'player');
  await page.waitForTimeout(1500);
  const mid = await telemetry(page);
  await page.keyboard.up('KeyW');
  expect(distance(before, early)).toBeGreaterThan(0.3);
  expect(mid.online.pending).toBeGreaterThan(4); // inputs in flight to the server
  expect(mid.online.lastError).toBeLessThan(0.1);
  expect(mid.online.corrections).toBeLessThan(mid.online.seq / 10);
  await expect(page.locator('.ping-chip')).toHaveText(/^1\d\d ms|^[2-9]\d\d ms/);

  // The network drops for a few seconds: the game says so, then gets the same seat back.
  // (The client library only reconnects rooms it has been in for 5 s.)
  await page.waitForTimeout(Math.max(0, 6000 - (Date.now() - joinedAt)));
  await page.context().setOffline(true);
  await waitForTelemetry(page, (t) => t.online?.status === 'reconnecting', { timeout: 5000, interval: 20 });
  await expect(page.locator('.net-banner')).toContainText('Reconnecting');
  await shoot(page, 'online-reconnecting');
  await page.waitForTimeout(2000);
  await page.context().setOffline(false);
  const back = await waitForTelemetry(page, (t) => t.online?.status === 'connected', { timeout: 20_000 });
  expect(back.online.slot).toBe(t.online.slot);
  expect(back.online.roomId).toBe(t.online.roomId);
  await expect(page.locator('.net-banner')).toBeHidden();
  // The client library's notice and failed retries while offline: the drop, not a fault.
  forget(problems, /Network offline|ERR_INTERNET_DISCONNECTED|WebSocket connection to .* failed/);
  await leaveMatch(page);
});
