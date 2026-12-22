// What several test files share. "npm test" runs only the files that end in .test.js.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const viewport = { name: 'Desktop', width: 1440, height: 900 };

/** An empty folder that is gone again after the test. */
export function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specsheet-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export const writeConfig = (dir, value) => fs.writeFileSync(path.join(dir, 'specsheet.config.json'), JSON.stringify(value));

/** A scenario as a run writes it down. Only what matters to a test has to be given. */
export const ran = (title, flow, steps, more = {}) => ({
  title, flow, declaredStates: {}, notApplicable: {}, covers: [], viewport, status: 'passed', durationMs: 10, error: null, video: null,
  ...more,
  steps: steps.map((step, index) => ({ index, status: 'passed', checks: 1, error: null, screenshot: null, ...step })),
});

export function writeResults(dir, scenarios) {
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'out', 'results.json'), JSON.stringify({ finishedAt: '2026-12-22T12:00:00.000Z', errors: [], scenarios }));
}

/** A handoff folder with a run in it, ready to be built. */
export function handoff(t, config, scenarios) {
  const dir = folder(t);
  writeConfig(dir, { title: 'Contact form', viewports: [viewport], videos: 'none', ...config });
  writeResults(dir, scenarios);
  return dir;
}
