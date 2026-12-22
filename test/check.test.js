import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatSizeCheck, parseScenarioSource, questionNotes, sizeCheck } from '../src/check.js';
import { loadRequirements } from '../src/config.js';
import { folder, writeConfig } from './helpers.js';

const SOURCE = `
import { expect, flow, scenario } from 'specsheet';

flow('Checkout', { states: { 'checkout/payment': ['ready', 'declined'], "checkout/done": ["loaded"] } }, () => {
  scenario('Card is declined', { covers: ['R1', "R2"] }, async ({ page, step }) => {
    await step('Given I am on the payment step', { screen: 'checkout/payment', state: 'ready' }, async () => {
      await page.goto('/pay');
    });
    await step("When I pay with a card the bank declines", { screen: 'checkout/payment', state: 'declined' }, async () => {
      await page.getByRole('button', { name: 'Pay now' }).click();
    });
    await step('Then I see why it failed', async () => {
      await expect(page.getByRole('alert')).toContainText("can't be used");
    });
  });
});

scenario('Loose scenario', async ({ step }) => {
  await step('Given something with a \\'quote\\' in it', async () => {});
});
`;

test('reads flows, scenarios, steps and declared states from source text', () => {
  const flows = parseScenarioSource(SOURCE);
  assert.equal(flows.length, 1);
  const [flow] = flows;
  assert.equal(flow.name, 'Checkout');
  assert.deepEqual(flow.states, { 'checkout/payment': ['ready', 'declined'], 'checkout/done': ['loaded'] });
  assert.equal(flow.scenarios.length, 2);

  const [declined, loose] = flow.scenarios;
  assert.equal(declined.title, 'Card is declined');
  assert.deepEqual(declined.covers, ['R1', 'R2']);
  assert.deepEqual(
    declined.steps.map((step) => [step.title, step.screen, step.state]),
    [
      ['Given I am on the payment step', 'checkout/payment', 'ready'],
      ['When I pay with a card the bank declines', 'checkout/payment', 'declined'],
      ['Then I see why it failed', null, null],
    ],
  );
  assert.equal(loose.steps[0].title, "Given something with a 'quote' in it");
});

test('a step does not pick up screen names from inside its own function', (t) => {
  const flows = parseScenarioSource(`
    flow('F', () => {
      scenario('S', async ({ page, step }) => {
        await step('When I do it', async () => {
          await page.evaluate(() => ({ screen: 'not-a-screen', state: 'nope' }));
        });
      });
    });
  `);
  assert.deepEqual(flows[0].scenarios[0].steps[0], { title: 'When I do it', screen: null, state: null, jumps: false });
});

function handoffFolder(t, { scenarios = 0, requirements = 2 } = {}) {
  const dir = folder(t);
  writeConfig(dir, { title: 'Test' });
  fs.writeFileSync(
    path.join(dir, 'requirements.json'),
    JSON.stringify({
      requirements: Array.from({ length: requirements }, (_, index) => ({
        id: `R${index + 1}`,
        text: `Requirement ${index + 1}`,
        source: index === 0 ? 'inferred' : 'stated',
      })),
    }),
  );
  if (scenarios > 0) {
    fs.mkdirSync(path.join(dir, 'scenarios'));
    const body = Array.from(
      { length: scenarios },
      (_, index) => `
        scenario('Scenario ${index + 1}', async ({ step }) => {
          await step('Given screen ${index + 1}', { screen: 'screen-${index + 1}', state: 'ready' }, async () => {});
        });`,
    ).join('\n');
    fs.writeFileSync(path.join(dir, 'scenarios', 'all.scenario.js'), `flow('Flow', () => {${body}\n});`);
  }
  return dir;
}

test('counts a handoff and stays quiet below the threshold', (t) => {
  const result = sizeCheck(handoffFolder(t, { scenarios: 3 }));
  assert.equal(result.early, false);
  assert.deepEqual(
    { ...result.counts },
    { requirements: 2, stated: 1, inferred: 1, flows: 1, scenarios: 3, steps: 3, screens: 3, states: 3, viewports: 1, openQuestions: 0 },
  );
  assert.deepEqual(result.warnings, []);
  assert.match(formatSizeCheck(result), /No warning\. A split is recommended above 12 scenarios or 8 screens\.$/);
  assert.match(formatSizeCheck(sizeCheck(handoffFolder(t), { screens: 2 })), /or 8 requirements before scenarios are written\.$/);
});

test('recommends a split, without blocking, beyond the thresholds', (t) => {
  assert.deepEqual(sizeCheck(handoffFolder(t, { scenarios: 8 })).warnings, []);

  const screens = sizeCheck(handoffFolder(t, { scenarios: 9 }));
  assert.match(screens.warnings[0], /^This story covers 9 screens\./);

  const result = sizeCheck(handoffFolder(t, { scenarios: 13 }));
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /13 scenarios and 13 screens/);
  assert.match(result.warnings[0], /Splitting it into smaller stories is recommended/);
  assert.match(formatSizeCheck(result), /WARNING/);
});

test('the early check recommends a split on requirements alone', (t) => {
  assert.deepEqual(sizeCheck(handoffFolder(t, { requirements: 8 }), { screens: 3 }).warnings, []);
  const result = sizeCheck(handoffFolder(t, { requirements: 9 }), { screens: 3 });
  assert.match(formatSizeCheck(result), /WARNING: This story covers 9 requirements\./);
});

test('the early check uses the screen count Claude found in the design', (t) => {
  const quiet = sizeCheck(handoffFolder(t), { screens: 8 });
  assert.equal(quiet.early, true);
  assert.equal(quiet.counts.screens, 8);
  assert.deepEqual(quiet.warnings, []);

  const loud = sizeCheck(handoffFolder(t), { screens: 9 });
  assert.match(loud.warnings[0], /9 screens/);
});

test('the early check warns in a folder that was just created', (t) => {
  const cli = fileURLToPath(new URL('../bin/specsheet.mjs', import.meta.url));
  const cwd = folder(t);
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  assert.equal(run('init', 'handoff/HELP-1').status, 0);
  const loud = run('check', 'handoff/HELP-1', '--screens', '9');
  assert.match(loud.stdout, /before scenarios are written/);
  assert.match(loud.stdout, /WARNING: This story covers 9 screens/);
  assert.match(run('check', 'handoff/HELP-1', '--screens', '8').stdout, /No warning/);

  // A count that is missing or is not a number is not taken for a small design.
  for (const wrong of [['--screens'], ['--screens', 'nine'], ['--screens=']]) {
    const refused = run('check', 'handoff/HELP-1', ...wrong);
    assert.equal(refused.status, 2, wrong.join(' '));
    assert.match(refused.stderr, /--screens needs the number of screens/);
  }
});

test('the early check says so when there are no requirements to count', (t) => {
  const result = sizeCheck(handoffFolder(t, { requirements: 0 }), { screens: 4 });
  assert.ok(result.notes.some((note) => note.includes('screen count alone')));
});

test('an open question has to be one a person can answer', (t) => {
  const dir = handoffFolder(t, { scenarios: 1 });
  const file = path.join(dir, 'requirements.json');
  const write = (openQuestions) => fs.writeFileSync(file, JSON.stringify({ requirements: [{ id: 'R1', text: 'Pay by card', note: ' Cards only. ' }], openQuestions }));

  write([{ question: 'Is a receipt emailed?', who: 'Product', default: 'No receipt is sent.' }]);
  const good = sizeCheck(dir);
  assert.equal(good.counts.openQuestions, 1);
  assert.deepEqual(good.notes, []);
  assert.match(formatSizeCheck(good), /\n  1 open question\n/);
  // A note on a requirement is kept, trimmed.
  assert.equal(loadRequirements(dir).requirements[0].note, 'Cards only.');

  // A plain line is still read, and the check says what it lacks.
  write(['No loading state is designed.', { question: 'Is a receipt emailed?', who: 'Product' }]);
  const notes = sizeCheck(dir).notes;
  assert.ok(notes.some((note) => /^Open question 1: does not end in a question mark/.test(note)), notes.join('\n'));
  assert.ok(notes.some((note) => /^Open question 1: missing "who"/.test(note)));
  assert.ok(notes.some((note) => /^Open questions 1, 2: missing "default"/.test(note)));

  // A question mark in the middle is not enough.
  const ask = (question) => questionNotes([{ question, who: 'Product', default: 'Free.' }]);
  assert.match(ask('Should it be free? Say why.')[0], /does not end in a question mark/);
  assert.deepEqual(ask('Should it be free?  '), []);

  // An entry with no question text is noted, and does not stop the check.
  write([{ who: 'Product', default: 'Free.' }, { question: null }]);
  const empty = sizeCheck(dir).notes;
  assert.ok(empty.some((note) => /^Open questions 1, 2: has no "question" text/.test(note)), empty.join('\n'));
  assert.ok(!empty.some((note) => note.includes('question mark')));
  // The check also takes entries as they are written in the file.
  assert.match(questionNotes([{ default: 'x' }, null, 'Plain?'])[0], /^Open questions 1, 2: has no "question" text/);
});

test('many open questions are called out, with where the rest belong', () => {
  const ask = (count) => Array.from({ length: count }, (_, index) => ({ question: `Question ${index + 1}?`, who: 'Design', default: 'As drawn.' }));
  assert.deepEqual(questionNotes(ask(5)), []);
  const [note] = questionNotes(ask(6));
  assert.match(note, /^6 open questions is a lot/);
  assert.match(note, /"note".*"assumed".*designer/);
});

test('a later step that opens a page by its address is noted, the opening step is not', (t) => {
  const dir = handoffFolder(t);
  fs.mkdirSync(path.join(dir, 'scenarios'));
  const write = (second) =>
    fs.writeFileSync(
      path.join(dir, 'scenarios', 'a.scenario.js'),
      `flow('Help', () => {
        scenario('Open settings', async ({ page, step }) => {
          await step('Given I am on the Help page', { screen: 'help', state: 'ready' }, async () => {
            await page.goto('/help');
          });
          await step('When I open Settings from the menu', { screen: 'settings', state: 'ready' }, async () => {
            ${second}
          });
        });
      });`,
    );

  write("await page.getByRole('link', { name: 'Settings' }).click();");
  assert.ok(!sizeCheck(dir).notes.some((note) => note.includes('by its address')));

  write("await page.goto('/settings');");
  const note = sizeCheck(dir).notes.find((item) => item.includes('by its address'));
  assert.match(note, /^1 step opens a page by its address after the scenario has started: "When I open Settings from the menu" in "Open settings"\./);
  assert.match(note, /click that instead\.$/);
});
