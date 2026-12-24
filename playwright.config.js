import fs from 'node:fs';
import path from 'node:path';
import { chromium, defineConfig, devices } from '@playwright/test';

/**
 * Browser tests run against the production build served by `vite preview`, so
 * `npm run test:e2e` builds first. WebGL needs a GPU-backed Chromium, so headless
 * Chromium is started with ANGLE on the real GPU (SwiftShader on Linux CI).
 */

/** Playwright's own Chromium when installed (`npx playwright install chromium`).
 *  Otherwise PW_CHROMIUM_PATH, or the newest Chromium already in Playwright's cache. */
function chromiumExecutable() {
  if (process.env.PW_CHROMIUM_PATH) return process.env.PW_CHROMIUM_PATH;
  const expected = chromium.executablePath();
  if (fs.existsSync(expected)) return undefined;
  const versionDir = path.resolve(path.dirname(expected), '..');
  const cacheDir = path.dirname(versionDir);
  const inside = path.relative(versionDir, expected);
  if (!fs.existsSync(cacheDir)) return undefined;
  const builds = fs
    .readdirSync(cacheDir)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const dir of builds) {
    const candidate = path.join(cacheDir, dir, inside);
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function gpuArgs() {
  // After a GPU reset Chrome blocks WebGL for the site for a while. In tests that would
  // turn one driver hiccup into failures for every later test in the same browser.
  const common = ['--ignore-gpu-blocklist', '--disable-domain-blocking-for-3d-apis'];
  if (process.platform === 'win32') return ['--use-angle=d3d11', ...common];
  if (process.platform === 'darwin') return ['--use-angle=metal', ...common];
  return ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...common];
}

const launchOptions = { executablePath: chromiumExecutable(), args: gpuArgs() };

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // One browser at a time: every test renders a full 3D scene on the GPU.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions,
  },
  projects: [
    {
      name: 'desktop',
      testMatch: /desktop\.spec\.js/,
      use: { browserName: 'chromium', viewport: { width: 1280, height: 720 } },
    },
    {
      name: 'mobile',
      testMatch: /mobile\.spec\.js/,
      use: { ...devices['Pixel 7 landscape'], browserName: 'chromium' },
    },
    {
      name: 'online',
      testMatch: /online\.spec\.js/,
      use: { browserName: 'chromium', viewport: { width: 1280, height: 720 } },
    },
  ],
  webServer: [
    {
      command: 'npm run preview',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      // The game server for online tests, with short waits and matches. Its own
      // instance every run (a server someone left running has the long timings).
      command: 'npm run server',
      url: 'http://127.0.0.1:2567/__healthcheck',
      reuseExistingServer: false,
      timeout: 30_000,
      env: { PORT: '2567', QUICK_PLAY_WAIT: '3', MATCH_SECONDS: '20' },
    },
  ],
});
