import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commentSections } from '../src/build/markdown.js';
import { buildModel, formatFindings } from '../src/build/model.js';
import { renderPage } from '../src/build/page.js';
import { reason, settleSteps } from '../src/reporter.js';
import { cleanError } from '../src/util.js';

// What Playwright says, as a real run gave it. The log is dimmed with colour codes.
const dim = (text) => `\u001b[2m${text}\u001b[22m`;
const cutShort = (action, log) => `${action}: Test timeout of 30000ms exceeded.\nCall log:\n${dim(log.join('\n'))}\n`;
const MISSING = cutShort('locator.click', ["  - waiting for getByRole('button', { name: 'Submit form' })"]);
const tries = (trouble) => [
  "  - waiting for getByRole('button', { name: 'Save draft' })",
  '    - locator resolved to <button>Save draft</button>',
  '  - attempting click action',
  '    2 × waiting for element to be visible, enabled and stable',
  `      - ${trouble}`,
  '    - retrying click action',
  '    - waiting 20ms',
  '    8 × waiting for element to be visible, enabled and stable',
  `      - ${trouble}`,
  '    - retrying click action',
  '      - waiting 500ms',
];
const NOT_THAT_TEXT =
  "Error: \u001b[2mexpect(\u001b[22m\u001b[31mlocator\u001b[39m\u001b[2m).\u001b[22mtoHaveText\u001b[2m(\u001b[22m\u001b[32mexpected\u001b[39m\u001b[2m)\u001b[22m failed\n\n" +
  "Locator:  getByRole('heading')\nExpected: \u001b[32m\"Something else\"\u001b[39m\nReceived: \u001b[31m\"Contact us\"\u001b[39m\nTimeout:  5000ms\n\n" +
  `Call log:\n${dim("  - Expect \"toHaveText\" getByRole('heading') with timeout 5000ms")}\n${dim("  - waiting for getByRole('heading')")}\n`;
const OUT_OF_TIME = '\u001b[31mTest timeout of 30000ms exceeded.\u001b[39m';

test('an action that was cut short says what it was waiting for, and what was wrong with it', () => {
  assert.equal(
    cleanError(MISSING),
    "locator.click: Test timeout of 30000ms exceeded.\nwaiting for getByRole('button', { name: 'Submit form' })\nelement not found",
  );
  for (const trouble of ['element is not enabled', 'element is not visible', 'element is outside of the viewport', 'did not find some options', '<div class="cover"></div> intercepts pointer events']) {
    assert.equal(
      cleanError(cutShort('locator.click', tries(trouble))),
      `locator.click: Test timeout of 30000ms exceeded.\nwaiting for getByRole('button', { name: 'Save draft' })\n${trouble}`,
    );
  }
  // An action can also have a time limit of its own.
  assert.match(cleanError(`TimeoutError: ${MISSING.replace('Test timeout of', 'Timeout')}`), /element not found$/);
  assert.equal(
    cleanError(cutShort('page.goto', ['  - navigating to "http://localhost:3000/help", waiting until "load"'])),
    'page.goto: Test timeout of 30000ms exceeded.\nnavigating to "http://localhost:3000/help", waiting until "load"',
  );
  const event = (head) => `${head}\n=========================== logs ===========================\nwaiting for event "download"\n============================================================`;
  assert.equal(cleanError(event('page.waitForEvent: Test timeout of 30000ms exceeded.')), 'page.waitForEvent: Test timeout of 30000ms exceeded.\nwaiting for event "download"');
  // This one has already said it, so it is not repeated.
  const said = 'TimeoutError: page.waitForEvent: Timeout 5000ms exceeded while waiting for event "download"';
  assert.equal(cleanError(event(said)), said);
});

test('the last thing that was in the way is the one that is named', () => {
  // The button was off at first. Then it worked, and the page it leads to never came.
  const pressed = [...tries('element is not enabled'), '  - element is visible, enabled and stable', '  - performing click action', '  - click action done', '  - waiting for scheduled navigations to finish'];
  assert.match(cleanError(cutShort('locator.click', pressed)), /\{ name: 'Save draft' \}\)\nwaiting for scheduled navigations to finish$/);
  // A button cannot be looked for on a page that has not opened yet.
  const opening = ["  - waiting for getByRole('button', { name: 'Done' })", '    - waiting for "http://localhost:3000/next" navigation to finish...'];
  assert.match(cleanError(cutShort('locator.click', opening)), /\nwaiting for "http:\/\/localhost:3000\/next" navigation to finish\.\.\.$/);
  assert.match(cleanError(cutShort('locator.click', [...opening, '    - navigated to "http://localhost:3000/next"'])), /\{ name: 'Done' \}\)\nelement not found$/);
  // One that is there and hidden is not called missing.
  assert.match(
    cleanError(cutShort('locator.waitFor', ["  - waiting for getByText('Saved') to be visible", '    24 × locator resolved to hidden <p>Saved</p>'])),
    /exceeded\.\nwaiting for getByText\('Saved'\) to be visible$/,
  );
});

test('what a scenario sent or typed is not repeated', () => {
  const request = ['  - → POST http://localhost:3000/api/reset?key=hunter2', '    - user-agent: Playwright/1.65.1', '    - authorization: Bearer hunter2', '    - x-api-key: hunter2'];
  assert.equal(cleanError(cutShort('apiRequestContext.post', request)), 'apiRequestContext.post: Test timeout of 30000ms exceeded.');
  const typed = ["  - waiting for getByLabel('Password')", '    - locator resolved to <input type="password" value="hunter2"/>', '    - fill("hunter2")', '  - attempting fill action', '    2 × waiting for element to be visible, enabled and editable', '      - element is not editable', '    - retrying fill action'];
  assert.equal(cleanError(cutShort('locator.fill', typed)), "locator.fill: Test timeout of 30000ms exceeded.\nwaiting for getByLabel('Password')\nelement is not editable");
  // Playwright adds what the browser wrote when the browser closes under an action.
  const closing = MISSING.replace('\nCall log:', '\nBrowser logs:\n\n<launching> /home/sam/chrome --headless\n<launched> pid=41\n[pid=41][err] ERROR:dbus/bus.cc\nCall log:');
  assert.equal(cleanError(closing), cleanError(MISSING));
});

test('a failed check keeps what the page showed, and drops the log', () => {
  assert.equal(cleanError(NOT_THAT_TEXT), 'Error: expect(locator).toHaveText(expected) failed\nLocator:  getByRole(\'heading\')\nExpected: "Something else"\nReceived: "Contact us"\nTimeout:  5000ms');
  assert.equal(cleanError(undefined), null);
  // Two lists of eight, none of them the same. What the page showed comes last.
  const rows = (sign, word) => Array.from({ length: 8 }, (_, index) => `${sign}   "${word} ${index}",`);
  const lists = ['Error: expect(locator).toHaveText(expected) failed', "Locator: getByRole('listitem')", '- Expected  - 8', '+ Received  + 8', '  Array [', ...rows('-', 'Month'), ...rows('+', 'Row'), '  ]'];
  assert.match(cleanError(lists.join('\n')), /"Row 7"/);
  assert.match(cleanError(Array.from({ length: 40 }, (_, index) => `line ${index}`).join('\n')), /line 23\n\(16 more lines\)$/);
});

const record = (title, extra = {}) => ({ title, status: 'passed', error: null, ...extra });
const node = (title, steps = [], extra = {}) => ({ category: 'test.step', title, steps, ...extra });
const check = (message, stack) => ({ category: 'expect', title: 'Expect', steps: [], ...(message ? { error: { message, stack } } : {}) });
const settle = (steps, result) => settleSteps(steps, { result: { status: 'failed', errors: [], steps: [], ...result }, timeout: 30000 });

test('a step that was cut off has failed, and says what it was waiting for', () => {
  const steps = (extra) => [record('Given I am on the page'), record('When I send it', { status: 'running', ...extra })];
  const tree = (message) => [node('Given I am on the page', [check()]), node('When I send it', [{ category: 'pw:api', title: 'Click', steps: [], error: { message } }])];
  const OVER = 'The scenario ran out of time during this step. It has 30 s in all.';

  // The step heard it itself, once the page was closed.
  const [first, heard] = settle(steps({ error: cleanError(MISSING) }), { status: 'timedOut', errors: [{ message: OUT_OF_TIME }], steps: tree('something else') });
  assert.deepEqual([first.status, first.checks, heard.status, heard.checks], ['passed', 1, 'failed', 0]);
  assert.equal(heard.error, `${OVER}\nlocator.click: Test timeout of 30000ms exceeded.\nwaiting for getByRole('button', { name: 'Submit form' })\nelement not found`);

  // Only Playwright did.
  const noted = settle(steps(), { status: 'timedOut', errors: [{ message: OUT_OF_TIME }, { message: MISSING }], steps: tree(MISSING) });
  assert.equal(noted[1].error, heard.error);

  // It went on after its time, on a page that had been put away. That is not what went wrong.
  const late = settle(steps({ error: 'locator.click: Target page, context or browser has been closed' }), { status: 'timedOut', errors: [{ message: OUT_OF_TIME }], steps: tree('something else') });
  assert.equal(late[1].error, OVER);

  // Nobody did: it was not waiting for anything on the page.
  const unknown = settle(steps(), { status: 'timedOut', errors: [{ message: OUT_OF_TIME }], steps: tree('something else') });
  assert.equal(unknown[1].error, OVER);

  // After a soft check has failed, the status of the scenario no longer says it ran out of time.
  const after = settle(steps(), { status: 'failed', errors: [{ message: NOT_THAT_TEXT }, { message: OUT_OF_TIME }], steps: tree('something else') });
  assert.ok(after[1].error.startsWith(OVER));
});

test('a step that was cut off by something else says what that was', () => {
  const steps = () => [record('Given I am on the page'), record('When I load the list', { status: 'running' })];
  const pending = "Error: expect(locator).toBeVisible() failed\n\nLocator: getByText('Loaded')\nExpected: visible\nError: element(s) not found";
  const tree = [node('Given I am on the page', [check(NOT_THAT_TEXT)]), node('When I load the list', [check(pending)])];

  // A mistake in a made-up answer to a request. The check was still waiting, and is not to blame.
  const mistake = "TypeError: Cannot read properties of undefined (reading 'push')";
  assert.equal(settle(steps(), { errors: [{ message: mistake }, { message: pending }], steps: tree })[1].error, "Cannot read properties of undefined (reading 'push')");

  // A check in an earlier step that nobody waited for.
  const [earlier, later] = settle(steps(), { errors: [{ message: NOT_THAT_TEXT }], steps: tree });
  assert.match(earlier.error, /^expect\(locator\)\.toHaveText\(expected\) failed/);
  assert.match(later.error, /^The scenario ended before this step did\. Is an "await" missing/);

  // The step itself was not waited for. The step() of the scenario says so when it ends.
  const forgotten = 'Error: step("When I load the list") had not finished when the scenario ended.';
  assert.equal(settle(steps(), { errors: [{ message: forgotten }], steps: [node('Given I am on the page'), node('When I load the list')] })[1].error, forgotten.replace('Error: ', ''));
});

test('when the time ran out, that is the first reason given', () => {
  assert.equal(reason([], 30000), null);
  assert.equal(reason(undefined, 30000), null);
  assert.match(reason([{ message: NOT_THAT_TEXT }], 30000), /^expect\(locator\)/);
  assert.equal(reason([{ message: OUT_OF_TIME }], 30000), 'The scenario ran out of time. It has 30 s in all.');
  // The next step had no time left. Its check is not what went wrong.
  assert.match(reason([{ message: OUT_OF_TIME }, { message: NOT_THAT_TEXT }], 120000), /^The scenario ran out of time\. It has 120 s in all\.\nexpect\(locator\)/);
  assert.equal(
    reason([{ message: 'Test timeout of 30000ms exceeded while running "beforeEach" hook.' }, { message: 'Error: page.evaluate: Target page, context or browser has been closed' }], 30000),
    'The scenario ran out of time while running "beforeEach" hook. It has 30 s in all.',
  );
});

test('a failed check that does not stop its step still fails it', () => {
  // expect.soft() notes its error and goes on, and so does a check with no "await".
  const result = { errors: [{ message: NOT_THAT_TEXT }], steps: [node('Given I am on the page', [check()]), node('Then the title is right', [check(), check(NOT_THAT_TEXT)])] };
  const [first, second] = settle([record('Given I am on the page'), record('Then the title is right')], result);
  assert.equal(first.status, 'passed');
  assert.deepEqual([second.status, second.checks], ['failed', 2]);
  assert.match(second.error, /^expect\(locator\)\.toHaveText\(expected\) failed\n[\s\S]*Received: "Contact us"/);
});

test('an error a scenario caught is not held against the step that caught it', () => {
  // The first step tries the check and carries on. The second fails on the same check.
  const failed = cleanError(NOT_THAT_TEXT).replace('Error: ', '');
  const steps = settle([record('When I look for it'), record('Then it is there', { status: 'failed', error: failed })], {
    errors: [{ message: NOT_THAT_TEXT }],
    steps: [node('When I look for it', [check(NOT_THAT_TEXT)]), node('Then it is there', [check(NOT_THAT_TEXT)])],
  });
  assert.deepEqual(steps.map((step) => step.status), ['passed', 'failed']);
});

test('two checks that fail with the same words are told apart by where they are', () => {
  const at = (line) => `${NOT_THAT_TEXT}    at contact.scenario.js:${line}:5`;
  const errors = (...lines) => lines.map((line) => ({ message: NOT_THAT_TEXT, stack: at(line) }));
  const tree = [node('When I look for it', [check(NOT_THAT_TEXT, at(5))]), node('Then it is there', [check(NOT_THAT_TEXT, at(9))])];
  const failed = cleanError(NOT_THAT_TEXT).replace('Error: ', '');
  const statuses = (second, lines) => settle([record('When I look for it'), record('Then it is there', second)], { errors: errors(...lines), steps: tree }).map((step) => step.status);

  // The first was caught. The second did not stop its step, so the step says nothing itself.
  assert.deepEqual(statuses({}, [9]), ['passed', 'failed']);
  // The first did not stop its step, and the second stopped the scenario.
  assert.deepEqual(statuses({ status: 'failed', error: failed }, [5, 9]), ['failed', 'failed']);
  // Playwright can write the place in another way, as for a step with "box". The words are enough then.
  assert.deepEqual(statuses({}, [7]), ['failed', 'failed']);
});

test("Playwright's own steps in a scenario do not shift the count of checks", () => {
  const steps = settle([record('Given I am on the page'), record('Then it is there')], {
    status: 'passed',
    steps: [node('Given I am on the page', [node('part one', [check()]), node('part two')]), node('a helper'), node('Then it is there', [check(), check()])],
  });
  assert.deepEqual(steps.map((step) => step.checks), [1, 2]);
});

const viewport = { name: 'Desktop', width: 1440, height: 900 };
const run = (scenario) =>
  buildModel({
    config: { title: 'Contact form', design: { source: 'claude-code' }, format: 'gherkin', viewports: [viewport] },
    requirements: [{ id: 'R1', text: 'A message can be sent.', source: 'stated' }],
    staticFlows: [{ name: 'Contact', states: {}, scenarios: [{ title: 'Message is sent', covers: ['R1'], steps: ['Given I am on the page', 'Then it was sent'].map((title) => ({ title, screen: 'home', state: 'ready' })) }] }],
    results: {
      finishedAt: '2026-12-22T12:00:00.000Z',
      errors: [],
      scenarios: [{ title: 'Message is sent', flow: 'Contact', declaredStates: {}, notApplicable: {}, covers: ['R1'], viewport, durationMs: 10, error: null, video: null, ...scenario }],
    },
  });
const done = (title, extra = {}) => ({ index: 0, title, screen: 'home', state: 'ready', status: 'passed', checks: 1, error: null, screenshot: null, ...extra });

test('a scenario that fails between its steps is reported with its reason, everywhere', () => {
  const model = run({ status: 'failed', error: 'expect(locator).toBeVisible() failed\nLocator: getByText(\'Sent\')', steps: [done('Given I am on the page')] });
  assert.equal(model.requirements[0].status, 'failing');

  const findings = formatFindings(model);
  assert.match(findings, /Scenarios that failed outside their steps[^\n]*\n  - Contact \/ Message is sent \(Desktop, 1440 × 900\)\n      expect\(locator\)\.toBeVisible\(\) failed\n      Locator: getByText\('Sent'\)/);
  // Also when it covers no requirement that would show it.
  assert.doesNotMatch(formatFindings({ ...model, requirements: [] }), /No findings/);

  const page = renderPage(model, { flowImage: null });
  assert.match(page, /This scenario failed outside its steps\.<\/p><pre class="error">expect\(locator\)\.toBeVisible\(\) failed/);
  assert.match(page, /<li>&quot;Message is sent&quot; fails outside its steps\.<\/li>/);
  assert.match(commentSections(model, []).join('\n'), /- "Message is sent" fails outside its steps\./);
});

test('a scenario that was skipped is not listed as failed outside its steps', () => {
  for (const steps of [[], [done('Given I am on the page')]]) {
    const model = run({ status: 'skipped', steps });
    assert.equal(model.passed, false);
    assert.doesNotMatch(formatFindings(model), /outside their steps/);
    assert.doesNotMatch(renderPage(model, { flowImage: null }) + commentSections(model, []).join('\n'), /outside its steps/);
  }
});

test('a step that failed and let the scenario go on has its own screenshot', () => {
  // Three steps on one screen share the last one's screenshot. The one that failed is not in it.
  const steps = ['Given I am on the page', 'Then the title is right', 'And the button is there'].map((title, index) => done(title, { index, screenshot: `step-0${index + 1}.png` }));
  Object.assign(steps[1], { status: 'failed', error: 'It was not.' });
  const [scenario] = run({ status: 'failed', steps }).flows[0].scenarios;
  assert.deepEqual(scenario.steps.map((step) => step.shot && [step.shot.file, step.shot.failed]), [null, ['step-02.png', true], ['step-03.png', false]]);
});

test('a scenario with a failed step has not passed, whatever the run made of it', () => {
  const model = run({ status: 'passed', steps: [done('Given I am on the page'), done('Then it was sent', { index: 1, status: 'failed', error: 'It was not.' })] });
  assert.equal(model.passed, false);
  assert.equal(model.requirements[0].status, 'failing');
  // The step says why, so the scenario is not listed a second time.
  assert.deepEqual(model.findings.outside, []);
  assert.equal(model.findings.failedSteps.length, 1);
});
