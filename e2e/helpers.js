import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCREENSHOT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

// Driver messages some GPUs print for every WebGL context; not problems in the game.
const IGNORED_CONSOLE = [/GL Driver Message/i, /GPU stall due to ReadPixels/i];

/**
 * Opens the game with the debug hook (`?debug` exposes window.__nitro) and waits for
 * the title screen. Returns a live list of page errors, console errors and warnings.
 */
export async function openGame(page, url = '/?debug') {
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    const text = m.text();
    if (!IGNORED_CONSOLE.some((re) => re.test(text))) problems.push(`${m.type()}: ${text}`);
  });
  await page.goto(url);
  await waitForTitle(page);
  return problems;
}

/** Waits for loading to finish and the title screen to show. */
export function waitForTitle(page) {
  return page.waitForFunction(() => window.__nitro?.telemetry().screen === 'title', null, { timeout: 45_000 });
}

/** Waits for the screen's entrance animations (finite CSS animations) to finish, so boxes are final. */
export function settleAnimations(page) {
  return page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => {}))));
}

export const telemetry = (page) => page.evaluate(() => window.__nitro.telemetry());

/** Waits until a telemetry predicate holds, polling the running game. */
export async function waitForTelemetry(page, predicate, { timeout = 10_000, interval = 50 } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await telemetry(page);
    if (predicate(last)) return last;
    await page.waitForTimeout(interval);
  }
  throw new Error(`Telemetry condition not met in ${timeout} ms. Last: ${JSON.stringify(last)}`);
}

/** Moves the player kart (and the camera with it) for a repeatable test start. */
export function teleport(page, position, yaw) {
  return page.evaluate(
    ({ position, yaw }) => {
      const g = window.__nitro.game;
      g.player.teleport(position, yaw);
      g.camera.snap(g.kartView, g.player);
    },
    { position, yaw },
  );
}

/** Smallest signed difference between two angles, in radians. */
export function angleDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Takes a screenshot into e2e/screenshots and returns brightness statistics computed
 * in the page, so a blank or black canvas fails the test instead of passing silently.
 */
export async function shoot(page, name) {
  const buffer = await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`) });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const w = 160;
    const h = Math.round((img.height / img.width) * w);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    let sum = 0;
    let sumSq = 0;
    const buckets = new Set();
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      buckets.add(((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4));
    }
    const n = data.length / 4;
    const mean = sum / n;
    return { mean, stdDev: Math.sqrt(Math.max(0, sumSq / n - mean * mean)), colours: buckets.size };
  }, buffer.toString('base64'));
}

/** A rendered 3D scene: not black, not blown out, with real detail and colour. */
export function expectRenderedScene(expect, stats) {
  expect(stats.mean).toBeGreaterThan(12);
  expect(stats.mean).toBeLessThan(200);
  expect(stats.stdDev).toBeGreaterThan(15);
  expect(stats.colours).toBeGreaterThan(60);
}
