// What a run says about a prototype that does not work, in a real browser. The unit tests
// cover the same ground from recorded messages. Only this one notices when an update to
// Playwright changes how a scenario ends. It needs a browser, so "npm test" leaves it out:
//
//   SPECSHEET_TEST_BROWSER=1 node --test test/browser.test.js

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { folder } from './helpers.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const skip = process.env.SPECSHEET_TEST_BROWSER ? false : 'needs a browser: set SPECSHEET_TEST_BROWSER=1';

const SCENARIOS = `
import { expect, flow, scenario } from 'specsheet';

const open = async (page) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Contact us' })).toBeVisible();
};

flow('Contact', { states: { home: ['ready', 'sent'] } }, () => {
  scenario('The button is missing', { covers: ['R1'] }, async ({ page, step }) => {
    await step('Given I am on the page', { screen: 'home', state: 'ready' }, async () => { await open(page); });
    await step('When I send it', { screen: 'home', state: 'sent' }, async () => { await page.getByRole('button', { name: 'Submit form' }).click(); });
    await step('Then it was sent', { screen: 'home', state: 'sent' }, async () => { await expect(page.getByRole('status')).toHaveText('Sent'); });
  });
  scenario('The button is off', { covers: ['R1'] }, async ({ page, step }) => {
    await step('Given I am on the page', { screen: 'home', state: 'ready' }, async () => { await open(page); });
    // The answer is waited for from before the click, as Playwright's own examples do it.
    await step('When I save it', { screen: 'home', state: 'sent' }, async () => {
      const answer = page.waitForResponse('**/save');
      await page.getByRole('button', { name: 'Save draft' }).click();
      await answer;
    });
  });
  scenario('The button is covered', { covers: ['R1'] }, async ({ page, step }) => {
    await step('Given I am on the page', { screen: 'home', state: 'ready' }, async () => { await open(page); });
    await step('When I ask for help', { screen: 'home', state: 'sent' }, async () => { await page.getByRole('button', { name: 'Help' }).click(); });
  });
  scenario('It takes too long', { covers: ['R1'] }, async ({ page, step }) => {
    await step('Given I am on the page', { screen: 'home', state: 'ready' }, async () => { await open(page); });
    await step('When I wait', { screen: 'home', state: 'sent' }, async () => { await page.waitForTimeout(60000); });
  });
  scenario('A check that goes on', { covers: ['R1'] }, async ({ page, step }) => {
    await step('Then the title is right', { screen: 'home', state: 'ready' }, async () => { await open(page); await expect.soft(page.getByRole('heading')).toHaveText('Write to us'); });
  });
  scenario('Nobody waits', { covers: ['R1'] }, async ({ page, step }) => {
    await step('Given I am on the page', { screen: 'home', state: 'ready' }, async () => { await open(page); });
    step('Then the title is right', { screen: 'home', state: 'ready' }, async () => { await expect(page.getByRole('heading')).toHaveText('Write to us'); });
  });
  // Straight after it: what the last one left running must not fail this one.
  scenario('It works', { covers: ['R2'] }, async ({ page, step }) => {
    await step('Given I am on the page', { screen: 'home', state: 'ready' }, async () => { await open(page); });
    await step('Then the title is there', { screen: 'home', state: 'ready' }, async () => { await expect(page.getByRole('heading')).toHaveText('Contact us'); });
  });
  // One action can take most of the time a scenario has, and still be right.
  scenario('The next page is slow', { covers: ['R2'] }, async ({ page, step }) => {
    await step('Given I am on the page', { screen: 'home', state: 'ready' }, async () => { await open(page); });
    await step('When I go on', { screen: 'home', state: 'ready' }, async () => { await page.getByRole('link', { name: 'Next' }).click(); await expect(page).toHaveURL(/slow/); });
  });
  scenario('Between the steps', { covers: ['R1'] }, async ({ page, step }) => {
    await step('Given I am on the page', { screen: 'home', state: 'ready' }, async () => { await open(page); });
    await expect(page.getByText('Nowhere to be seen')).toBeVisible();
  });
});
`;

test('a run names what is missing, and passes no step that did not finish', { skip }, async (t) => {
  const dir = folder(t);
  const server = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    const html =
      '<!doctype html><title>Contact</title><h1>Contact us</h1><button>Send</button> <button disabled>Save draft</button> <a href="/slow">Next</a>' +
      '<div style="position:relative"><button>Help</button><div class="cover" style="position:absolute;inset:0"></div></div>';
    setTimeout(() => response.end(html), request.url === '/slow' ? 4500 : 0);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  // The scenario file imports the program by its name, as it does in a project.
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.symlinkSync(root, path.join(dir, 'node_modules', 'specsheet'), 'junction');
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }');
  fs.mkdirSync(path.join(dir, 'handoff', 'scenarios'), { recursive: true });
  const write = (file, value) => fs.writeFileSync(path.join(dir, 'handoff', file), JSON.stringify(value));
  // A short limit keeps this quick. It also has to cover starting the browser, after every failure.
  write('specsheet.config.json', { title: 'Contact', baseURL: `http://127.0.0.1:${server.address().port}`, videos: 'none', timeout: 8000, expectTimeout: 1000 });
  write('requirements.json', { requirements: [{ id: 'R1', text: 'A message can be sent.' }, { id: 'R2', text: 'The page has a title.' }] });
  fs.writeFileSync(path.join(dir, 'handoff', 'scenarios', 'contact.scenario.js'), SCENARIOS);

  let said = '';
  const code = await new Promise((resolve, reject) => {
    const run = spawn(process.execPath, [path.join(root, 'bin', 'specsheet.mjs'), 'run', 'handoff', '--fast'], { cwd: dir });
    for (const stream of [run.stdout, run.stderr]) stream.on('data', (text) => { said += text; });
    run.on('error', reject);
    run.on('close', resolve);
  });
  assert.equal(code, 1, said);

  const { scenarios } = JSON.parse(fs.readFileSync(path.join(dir, 'handoff', 'out', 'results.json'), 'utf8'));
  const last = (title) => scenarios.find((scenario) => scenario.title === title).steps.at(-1);
  // The reason has to be there every time. Playwright by itself gives most of these none.
  const over = (doing) => `The scenario ran out of time during this step. It has 8 s in all.\n${doing}: Test timeout of 8000ms exceeded.`;
  const failed = {
    'The button is missing': `${over('locator.click')}\nwaiting for getByRole('button', { name: 'Submit form' })\nelement not found`,
    'The button is off': `${over('locator.click')}\nwaiting for getByRole('button', { name: 'Save draft' })\nelement is not enabled`,
    'The button is covered': `${over('locator.click')}\nwaiting for getByRole('button', { name: 'Help' })\n<div class="cover"></div> intercepts pointer events`,
    'It takes too long': over('page.waitForTimeout'),
    'A check that goes on': `expect(locator).toHaveText(expected) failed\nLocator:  getByRole('heading')\nExpected: "Write to us"\nReceived: "Contact us"\nTimeout:  1000ms`,
    'Nobody waits': 'step("Then the title is right") had not finished when the scenario ended. Is there an "await" in front of step()?',
  };
  for (const [title, reason] of Object.entries(failed)) {
    assert.equal(last(title).status, 'failed', title);
    assert.equal(last(title).error, reason, title);
    // Someone has to be able to see what the page showed. A step nobody waited for has no such moment.
    if (title !== 'Nobody waits') assert.ok(last(title).screenshot, title);
  }
  for (const title of ['It works', 'The next page is slow']) assert.equal(scenarios.find((scenario) => scenario.title === title).status, 'passed', said);
  assert.equal(last('Between the steps').status, 'passed');
  assert.match(said, /failed outside their steps[^\n]*\n  - Contact \/ Between the steps [^\n]*\n(?: {6}[^\n]*\n)*? {6}Locator: getByText\('Nowhere to be seen'\)/);
  assert.match(said, /Run: 2 of 9 scenarios passed/);
  // The step after a failed one has not run, and is not said to have.
  const handoff = path.join(dir, 'handoff', 'out', 'handoff.html');
  assert.match(fs.readFileSync(handoff, 'utf8'), /it was sent <em class="flag warn">\(Did not run\)<\/em>/);

  // A box in the drawing opens its screenshot with either key that presses a button.
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(pathToFileURL(handoff).href);
  for (const key of ['Enter', 'Space']) {
    await page.locator('.flow-node[role]').first().press(key);
    assert.match(await page.locator('dialog img').getAttribute('src'), /^data:image\/png/, key);
    assert.ok(await page.locator('dialog[open]').isVisible(), key);
    await page.keyboard.press('Escape');
  }
});
