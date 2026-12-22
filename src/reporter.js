// Playwright reporter that writes one results file for the whole run.
// Everything Specsheet builds afterwards (page, user flow, feature files, comment) reads this file.

import fs from 'node:fs';
import path from 'node:path';
import { cleanError } from './util.js';

function parse(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function walk(steps, visit) {
  for (const step of steps ?? []) {
    visit(step);
    walk(step.steps, visit);
  }
}

function countChecks(step) {
  let count = 0;
  walk(step.steps, (child) => {
    if (child.category === 'expect') count += 1;
  });
  return count;
}

/** What an error says, as the step that threw it notes it: Playwright puts the kind of error in front. */
const said = (error) => cleanError(error.message ?? error.value)?.replace(/^\w*Error: /, '') ?? null;

// What Playwright notes when a scenario's time is up. What the scenario was waiting for, when
// Playwright can tell, comes after it as an error of its own.
const OUT_OF_TIME = /^Test timeout of \d+ms exceeded( while [^\n]*)?\.$/;

// What anything still running says once the time is up and the page has been put away.
const PUT_AWAY = /Target page, context or browser has been closed/;

/**
 * Why a scenario ended, from the errors Playwright noted. `late` is the sentence that says
 * its time ran out, or null when it did not. `others` is everything else that went wrong.
 */
function whyEnded(errors, timeout) {
  const all = (errors ?? []).map((error) => ({ error, text: said(error) })).filter((item) => item.text);
  const over = all.map((item) => OUT_OF_TIME.exec(item.text)).find(Boolean);
  const late = over ? (where = over[1] ?? '') => `The scenario ran out of time${where}. It has ${Math.round(timeout / 1000)} s in all.` : null;
  return { late, others: all.filter((item) => !OUT_OF_TIME.test(item.text) && !(over && PUT_AWAY.test(item.text))) };
}

/**
 * Why a scenario failed. When its time ran out, that comes first: what else went wrong may
 * only have gone wrong because no time was left for it.
 */
export function reason(errors, timeout) {
  const { late, others } = whyEnded(errors, timeout);
  return [late?.(), others[0]?.text].filter(Boolean).join('\n') || null;
}

/**
 * Finish what a scenario recorded about its steps, with what Playwright knows: how many
 * checks each step made, and why a step failed when the step itself could not say. That is
 * a step that was still running when the scenario ended, and one with a failed check that
 * did not stop it: a soft check, or a check that nobody waited for.
 */
export function settleSteps(steps, { result, timeout }) {
  const nodes = [];
  const failures = [];
  walk(result.steps, (node) => {
    if (node.category === 'test.step') nodes.push(node);
    if (node.error?.message) failures.push(node);
  });
  const { late, others } = whyEnded(result.errors, timeout);

  // Playwright lists the steps in the order they started. A scenario can have steps of
  // Playwright's own among them, so go by the name as well.
  let at = -1;
  const nodeOf = new Map();
  for (const step of steps) {
    const next = nodes.findIndex((node, index) => index > at && node.title === step.title);
    if (next < 0) continue;
    nodeOf.set(step, nodes[next]);
    at = next;
  }

  // Where an error came from. Two checks can fail with the same words, such as one that the
  // scenario caught and one after it: the place in the file tells them apart.
  const sources = ({ message, stack }) => {
    const same = failures.filter((node) => node.error.message === message);
    const exact = same.filter((node) => node.error.stack === stack);
    return new Set(exact.length ? exact : same);
  };
  const holds = (node, found) => {
    let held = false;
    walk(node ? [node] : [], (child) => (held ||= found.has(child)));
    return held;
  };
  const untold = new Map(steps.map((step) => [step, new Set()]));
  let stray;
  for (const { error, text } of others) {
    const found = sources(error);
    const from = steps.filter((step) => holds(nodeOf.get(step), found));
    // Leave out what a step has already told.
    if ((from.length ? from : steps).some((step) => step.error === text)) continue;
    for (const step of from) untold.get(step).add(text);
    // One that no step led to, such as a mistake in a made-up answer to a request.
    if (!nodes.some((node) => holds(node, found))) stray ??= text;
  }

  for (const step of steps) {
    const node = nodeOf.get(step);
    step.checks = node ? countChecks(node) : 0;
    if (step.status === 'failed') continue;

    const own = [...untold.get(step)].join('\n');
    if (step.status === 'running') {
      // When the time ran out, add what the step was waiting for. When something else ended the
      // scenario, that is the reason: what the step was doing then only failed because of it.
      const heard = PUT_AWAY.test(step.error) ? null : step.error;
      step.error = late
        ? [late(' during this step'), heard || own || stray].filter(Boolean).join('\n')
        : (stray ?? 'The scenario ended before this step did. Is an "await" missing, in front of step() or inside an earlier step?');
      step.status = 'failed';
    } else if (own) {
      step.error = own;
      step.status = 'failed';
    }
  }
  return steps;
}

export default class SpecsheetReporter {
  constructor(options = {}) {
    this.outputFile = options.outputFile;
    this.scenarios = [];
  }

  // Specsheet prints its own short summary, so Playwright should not add a terminal reporter.
  printsToStdio() {
    return true;
  }

  onBegin(config) {
    this.rootDir = config.rootDir;
    this.startedAt = new Date().toISOString();
    this.errors = [];
  }

  // Errors outside any scenario, such as a scenario file that cannot be loaded.
  onError(error) {
    this.errors.push(cleanError(error?.message ?? String(error)));
  }

  onTestEnd(test, result) {
    const annotations = Object.fromEntries(
      test.annotations
        .filter((item) => item.type.startsWith('specsheet:'))
        .map((item) => [item.type.slice('specsheet:'.length), parse(item.description, null)]),
    );

    const attachment = result.attachments.find((item) => item.name === 'specsheet-steps');
    const steps = attachment?.body ? parse(attachment.body.toString('utf8'), []) : [];

    settleSteps(steps, { result, timeout: test.timeout });

    // Store file paths relative to the output folder, so the folder can be moved later.
    const base = this.outputFile ? path.dirname(this.outputFile) : null;
    const portable = (file) => (file && base ? path.relative(base, file) : file);
    for (const step of steps) step.screenshot = portable(step.screenshot);

    const project = test.parent.project();
    const size = project?.use?.viewport ?? null;
    const video = portable(result.attachments.find((item) => item.name === 'video')?.path ?? null);
    const flow = annotations.flow ?? { name: 'Unnamed flow', states: {}, notApplicable: {} };

    const record = {
      title: test.title,
      flow: flow.name,
      declaredStates: flow.states ?? {},
      notApplicable: flow.notApplicable ?? {},
      covers: annotations.covers ?? [],
      viewport: { name: project?.name ?? 'Default', width: size?.width ?? null, height: size?.height ?? null },
      file: path.relative(this.rootDir, test.location.file),
      status: result.status, // passed | failed | timedOut | skipped | interrupted
      durationMs: result.duration,
      error: reason(result.errors, test.timeout),
      steps,
      video,
    };

    // With retries, keep only the last attempt of each scenario at each screen size.
    const key = `${record.file}::${record.flow}::${record.title}::${record.viewport.name}`;
    const existing = this.scenarios.findIndex((item) => item.key === key);
    if (existing >= 0) this.scenarios[existing] = { key, ...record };
    else this.scenarios.push({ key, ...record });
  }

  onEnd(result) {
    const output = {
      version: 1,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      status: result.status,
      // A fast run has no pauses and no captions, so its videos are not the ones handed off.
      fast: process.env.SPECSHEET_PACE === '0',
      errors: this.errors ?? [],
      scenarios: this.scenarios.map(({ key, ...rest }) => rest),
    };
    if (this.outputFile) {
      fs.mkdirSync(path.dirname(this.outputFile), { recursive: true });
      fs.writeFileSync(this.outputFile, JSON.stringify(output, null, 2));
    }
  }
}
