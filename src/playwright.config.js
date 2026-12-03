// The Playwright configuration Specsheet runs with. `specsheet run` points Playwright at this file
// and sets SPECSHEET_DIR to the handoff folder.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { launchOptions, loadConfig, webServers } from './config.js';

const dir = process.env.SPECSHEET_DIR;
if (!dir) {
  throw new Error('SPECSHEET_DIR is not set. Start a run with "specsheet run <folder>".');
}

const config = loadConfig(dir);
const servers = webServers(config);
const out = path.join(dir, 'out');
const pace = Number(process.env.SPECSHEET_PACE ?? config.pace);
// With no videos wanted, nothing is recorded. Recording needs Playwright's own ffmpeg,
// so this also lets a run work where that download is blocked.
const recording = (process.env.SPECSHEET_VIDEOS ?? config.videos) !== 'none';

function video(viewport) {
  if (!recording) return 'off';
  return {
    mode: 'on',
    size: { width: viewport.width, height: viewport.height },
    show: {
      // Highlight what is clicked or typed into. The step captions and the pointer come
      // from the scenario helper, so Playwright's own pointer is off.
      actions: {
        duration: Math.max(300, pace),
        cursor: 'none',
        style: {
          highlight: 'outline: 2px solid rgba(20, 20, 20, 0.75); background: rgba(0, 0, 0, 0.05); border-radius: 6px',
          title: 'display: none',
        },
      },
    },
  };
}

export default defineConfig({
  testDir: path.join(dir, 'scenarios'),
  testMatch: /.*\.scenario\.(js|mjs|ts)$/,
  outputDir: path.join(out, '.run'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: config.timeout,
  expect: { timeout: config.expectTimeout },
  reporter: [[fileURLToPath(new URL('./reporter.js', import.meta.url)), { outputFile: path.join(out, 'results.json') }]],
  use: {
    baseURL: config.baseURL,
    screenshot: 'off',
    trace: 'off',
    // Slow every action down a little so the video can be followed.
    ...launchOptions(config.browser),
    launchOptions: { slowMo: Math.round(pace / 3) },
  },
  projects: config.viewports.map((viewport) => ({
    name: viewport.name,
    use: {
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.scale ?? 1,
      isMobile: viewport.mobile ?? false,
      hasTouch: viewport.mobile ?? false,
      video: video(viewport),
    },
  })),
  // One server or several: a prototype can need a mock backend beside it. Each is left
  // alone if it is already running.
  webServer: servers.length
    ? servers.map((server) => ({
        command: server.command,
        url: server.url ?? config.baseURL,
        cwd: path.resolve(dir, server.cwd ?? '.'),
        reuseExistingServer: true,
        timeout: server.timeout ?? 60000,
        stdout: 'ignore',
        stderr: 'pipe',
      }))
    : undefined,
});
