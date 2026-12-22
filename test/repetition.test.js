import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { build } from '../src/build/index.js';
import { featureText, sharedStart } from '../src/build/gherkin.js';
import { checklistLines } from '../src/build/markdown.js';
import { folder, handoff, ran, writeConfig, writeResults } from './helpers.js';

const scenario = (title, steps) => ({ title, covers: [], steps: steps.map((step) => ({ title: step })) });

test('steps every scenario opens with go in a Background, said once', () => {
  const flow = {
    name: 'Contact form',
    scenarios: [
      scenario('Message is sent', ['Given I am on the Help page', 'When I send a message', 'Then I see it was sent']),
      scenario('Invalid email is rejected', ['Given I am on the Help page', 'When I send a bad email', 'Then I see an error']),
    ],
  };
  const text = featureText(flow);
  assert.match(text, /\n {2}Background:\n {4}Given I am on the Help page\n/);
  assert.equal(text.match(/Given I am on the Help page/g).length, 1);
  assert.match(text, /Scenario: Message is sent\n {4}When I send a message\n/);
});

test('a Background takes only the opening Given steps that every scenario shares', () => {
  const opening = 'Given I am on the Help page';
  // One scenario opens differently: no Background.
  assert.deepEqual(sharedStart([scenario('A', [opening, 'When a']), scenario('B', ['Given I am signed in', 'When b'])]), []);
  // One scenario only: nothing to share.
  assert.deepEqual(sharedStart([scenario('A', [opening, 'When a'])]), []);
  // Every scenario keeps at least one step of its own.
  assert.deepEqual(sharedStart([scenario('A', [opening]), scenario('B', [opening])]), []);
  // A When step is never moved, even when every scenario has the same one.
  assert.deepEqual(sharedStart([scenario('A', [opening, 'When I open the form', 'Then a']), scenario('B', [opening, 'When I open the form', 'Then b'])]), [opening]);
});

test('a scenario left starting with "And" takes the keyword it continues', () => {
  const flow = {
    name: 'Account',
    scenarios: [
      scenario('Signed in', ['Given I am on the Help page', 'And I am signed in', 'Then I see my name']),
      scenario('Signed out', ['Given I am on the Help page', 'And I am signed out', 'Then I see a sign-in link']),
    ],
  };
  const text = featureText(flow);
  assert.match(text, /Scenario: Signed in\n {4}Given I am signed in\n {4}Then I see my name/);
  assert.doesNotMatch(text, /Scenario: Signed in\n {4}And/);
});

test('the checklist says the shared opening once too', () => {
  const lines = checklistLines({
    scenarios: [
      scenario('Message is sent', ['Given I am on the Help page', 'When I send a message']),
      scenario('Sending fails', ['Given I am on the Help page', 'When the server is down']),
    ],
  });
  assert.deepEqual(lines.slice(0, 3), ['Every scenario starts with:', '- Given I am on the Help page', '']);
  assert.equal(lines.filter((line) => line.includes('Help page')).length, 1);
});

test('the handoff page shows each screenshot once, and points back to it after that', async (t) => {
  let shots = 0;
  const run = (title, end, status = 'passed') => ran(title, 'Contact form', ['ready', end].map((state) => ({
    title: state === 'ready' ? 'Given I am on the Help page' : `Then I see the ${end} state`,
    screen: 'help/contact', state, screenshot: `.run/shot-${(shots += 1)}.png`,
    ...(state === end && status === 'failed' ? { status, error: 'Expected: visible' } : {}),
  })), { status });
  // Three scenarios that all start on the same page. The last one fails at its end.
  const dir = handoff(t, {}, [run('Message is sent', 'sent'), run('Invalid email is rejected', 'invalid-email'), run('Sending fails', 'send-failed', 'failed')]);
  const out = path.join(dir, 'out');
  fs.mkdirSync(path.join(out, '.run'));
  for (let shot = 1; shot <= shots; shot += 1) fs.writeFileSync(path.join(out, '.run', `shot-${shot}.png`), `picture ${shot}`);

  await build(dir, { png: false });
  const html = fs.readFileSync(path.join(out, 'handoff.html'), 'utf8');
  const figures = [...html.matchAll(/<figure id="(shot-\d+)" data-file="([^"]+)"/g)];
  const files = figures.map((match) => match[2]);
  assert.equal(new Set(files).size, files.length, 'no screenshot is shown twice');
  const [, ready] = figures.find((match) => match[2].includes('ready'));
  assert.deepEqual([...html.matchAll(/<a class="same-shot" href="#(shot-\d+)"/g)].map((match) => match[1]), [ready, ready], 'the two later scenarios point back to the first one');
  assert.ok(files.some((file) => file.startsWith('screens/failed-')), 'the failed step still shows its own screenshot');
  assert.match(fs.readFileSync(path.join(out, 'features', 'contact-form.feature'), 'utf8'), /Background:\n {4}Given I am on the Help page/);
});

test('a screen and state that several flows show has one picture, and all of them use it', async (t) => {
  const dir = folder(t);
  const out = path.join(dir, 'out');
  const viewports = [{ name: 'Desktop', width: 1440, height: 900 }, { name: 'Phone', width: 390, height: 844 }];
  fs.mkdirSync(path.join(out, '.run'), { recursive: true });
  writeConfig(dir, { title: 'Account', viewports, videos: 'none' });
  // Two flows that open on the same page. What is given is added to the opening step of each, for all sizes or by size.
  const handoff = async (signUp, signIn) => {
    writeResults(dir, [['sign-up', signUp], ['sign-in', signIn]].flatMap(([flow, opening]) => viewports.map((viewport) => {
      const steps = [{ title: 'Given I am on the start page', state: 'ready', ...(opening[viewport.name] ?? opening) }, { title: 'Then I am in', state: flow }];
      return ran('It works', flow, steps.map((step, index) => {
        const screenshot = path.join('.run', `${flow}-${index}.${viewport.name}.png`);
        // A picture that says whose it is.
        fs.writeFileSync(path.join(out, screenshot), `${flow}, ${step.state}, ${viewport.name}`);
        return { screen: 'start', screenshot, ...step };
      }), { viewport });
    })));
    const { attachments } = await build(dir, { png: false });
    const html = fs.readFileSync(path.join(out, 'handoff.html'), 'utf8');
    return {
      sent: attachments.filter((file) => file.kind === 'screenshot').map((file) => file.name),
      // The picture that each box in the drawing opens, and the pictures there are on the page.
      boxes: [...html.matchAll(/<g class="flow-node"(?:[^>]* data-file="([^"]*)")?/g)].map((match) => path.basename(match[1] ?? '')),
      figures: [...html.matchAll(/<figure id="shot-\d+" data-file="([^"]+)"/g)].map((match) => path.basename(match[1])),
    };
  };
  const ready = ['01-start--ready.desktop.png', '02-start--ready.phone.png'];
  const rest = ['03-start--sign-up.desktop.png', '04-start--sign-up.phone.png', '05-start--sign-in.desktop.png', '06-start--sign-in.phone.png'];
  const picture = (name) => fs.readFileSync(path.join(out, 'screens', name), 'utf8');

  const both = await handoff({}, {});
  assert.deepEqual(fs.readdirSync(path.join(out, 'screens')).sort(), [...ready, ...rest]);
  assert.deepEqual(both.sent, [...ready, ...rest]);
  assert.deepEqual(both.figures.sort(), [...ready, ...rest]);
  assert.deepEqual(both.boxes, [ready[0], rest[0], ready[0], rest[2]], 'the first box of either flow opens the same picture');
  assert.deepEqual(ready.map(picture), ['sign-up, ready, Desktop', 'sign-up, ready, Phone']);

  // A picture that was taken after a check comes first, whichever flow it is from.
  await handoff({ checks: 0 }, {});
  assert.deepEqual(ready.map(picture), ['sign-in, ready, Desktop', 'sign-in, ready, Phone']);

  // A flow that took no picture of it says so in its box, and the picture gets its number where it is first shown.
  assert.deepEqual((await handoff({ screenshot: null }, {})).boxes, ['', '01-start--sign-up.desktop.png', '03-start--ready.desktop.png', '05-start--sign-in.desktop.png']);

  // It is kept from the ticket only when both flows say so. When one does, the ticket gets the other's.
  assert.deepEqual((await handoff({ attach: false }, { checks: 0 })).sent, [...ready, ...rest]);
  assert.deepEqual(ready.map(picture), ['sign-in, ready, Desktop', 'sign-in, ready, Phone']);
  assert.deepEqual((await handoff({ checks: 0 }, { attach: false })).sent, [...ready, ...rest]);
  assert.deepEqual(ready.map(picture), ['sign-up, ready, Desktop', 'sign-up, ready, Phone']);
  assert.deepEqual((await handoff({ attach: false }, { attach: false })).sent, rest);
  assert.deepEqual((await handoff({ Desktop: {}, Phone: { attach: false } }, { attach: false })).sent, [ready[0], ...rest], 'each size by itself');
});

test('the page writes the scenarios out once, and names the files made with it', async (t) => {
  // "checklist" was a section of the page. A config that leaves it out still works.
  for (const setting of [{ format: 'gherkin' }, { format: 'checklist' }, { omit: ['checklist', 'files'] }]) {
    const dir = handoff(t, setting, [ran('Message is sent', 'Contact', [{ title: 'Then I see a thank-you note', screen: 'home', state: 'sent' }])]);
    await build(dir, { png: false });
    const read = (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8');
    const page = read('handoff.html');
    assert.equal(page.split('I see a thank-you note').length, 2, JSON.stringify(setting));
    assert.doesNotMatch(page, /id="checklist"|href="#checklist"/);
    if (setting.omit) assert.doesNotMatch(page, /id="files"|href="#files"/);
    else assert.match(page, /<a href="#files">[\s\S]*<section id="files"[\s\S]*<li>features\/contact\.feature \(\d+ B\): Gherkin for[^<]*<\/li><li>checklist\.md /);
    assert.doesNotMatch(page, /href="(?!#)[^"]*\.(md|feature|svg|png|html)"/, 'no link to a file that may not be beside the page');
    assert.doesNotMatch(read('comment.md'), /Files/);
    assert.match(read('checklist.md'), /I see a thank-you note/);
  }
});
