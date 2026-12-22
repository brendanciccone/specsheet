import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build/index.js';
import { questionsNote } from '../src/build/model.js';
import { loadConfig, pageOmit } from '../src/config.js';

const cli = fileURLToPath(new URL('../bin/specsheet.mjs', import.meta.url));
const viewport = { name: 'Desktop', width: 1440, height: 900 };
const QUESTION = { question: 'Should the draft be kept?', who: 'Product', default: 'Nothing is kept.' };

/** A handoff that has been run, with one open question in it. */
function handoff(config = {}, openQuestions = [QUESTION]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specsheet-questions-'));
  const write = (file, value) => fs.writeFileSync(path.join(dir, file), JSON.stringify(value));
  write('specsheet.config.json', { title: 'Contact form', viewports: [viewport], videos: 'none', ...config });
  write('requirements.json', { requirements: [{ id: 'R1', text: 'A message can be sent.' }], openQuestions });
  fs.mkdirSync(path.join(dir, 'out'));
  write(path.join('out', 'results.json'), {
    finishedAt: '2026-12-22T12:00:00.000Z',
    errors: [],
    scenarios: [
      {
        title: 'Message is sent', flow: 'Contact', declaredStates: {}, notApplicable: {}, covers: ['R1'], viewport,
        status: 'passed', durationMs: 10, error: null, video: null,
        steps: [{ index: 0, title: 'Then it was sent', screen: 'home', state: 'sent', status: 'passed', checks: 1, error: null, screenshot: null }],
      },
    ],
  });
  return dir;
}

/** The files of a handoff that hold the question, or any part of it. */
async function filesWithTheQuestion(dir) {
  const { model } = await build(dir, { png: false, log: () => {} });
  const out = path.join(dir, 'out');
  const files = fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  const found = files.map((entry) => path.join(entry.parentPath, entry.name)).filter((file) => /draft be kept|Nothing is kept|Ask: Product/.test(fs.readFileSync(file, 'utf8')));
  return { model, found: found.map((file) => path.relative(out, file)).sort() };
}

test('open questions are on the page and in the comment, or in neither', async () => {
  const left = handoff();
  const kept = handoff({ comment: { omit: ['findings', 'ticketLink'] } });
  const never = handoff({ omit: ['questions'] });
  const none = handoff({}, []);
  try {
    // Until the person handing off says so, the text is in no file, the page's hidden copy of it included.
    const silent = await filesWithTheQuestion(left);
    assert.deepEqual(silent.found, []);
    const page = fs.readFileSync(path.join(left, 'out', 'handoff.html'), 'utf8');
    assert.doesNotMatch(page, /open question/i);
    assert.equal(JSON.parse(fs.readFileSync(path.join(left, 'out', 'manifest.json'), 'utf8')).counts.openQuestions, 1);

    const said = questionsNote(silent.model, loadConfig(left));
    assert.match(said, /^1 open question left out of the page and the comment\. Ask the person handing off whether to include it\./);
    assert.match(said, /set "omit" under "comment" to \["findings","ticketLink"\] in specsheet\.config\.json, then run "specsheet build <folder>"\.$/);

    // The setting it names does what it says.
    const spoken = await filesWithTheQuestion(kept);
    assert.deepEqual(spoken.found, ['comment.md', 'handoff.html']);
    assert.equal(questionsNote(spoken.model, loadConfig(kept)), '1 open question on the page and in the comment.');

    // Nothing to ask when the section is left out altogether, or when there is no question.
    const off = await filesWithTheQuestion(never);
    assert.deepEqual(off.found, []);
    assert.equal(questionsNote(off.model, loadConfig(never)), null);
    assert.equal(questionsNote((await filesWithTheQuestion(none)).model, loadConfig(none)), null);
  } finally {
    for (const dir of [left, kept, never, none]) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a section that is left out is not in the text behind the copy buttons either', async () => {
  const dir = handoff({ omit: ['requirements', 'states', 'checklist'] });
  try {
    await build(dir, { png: false, log: () => {} });
    const page = fs.readFileSync(path.join(dir, 'out', 'handoff.html'), 'utf8');
    const copied = JSON.parse(/<script type="application\/json" id="specsheet-markdown">([\s\S]*?)<\/script>/.exec(page)[1]);
    for (const name of ['requirements', 'states', 'checklist', 'questions']) assert.equal(name in copied, false, name);
    assert.doesNotMatch(page, /A message can be sent\./);
    assert.match(copied.all, /#### Scenario 1: Message is sent/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('only the questions follow the comment out of the page', () => {
  assert.deepEqual(pageOmit({ omit: ['checklist'], comment: { omit: ['findings', 'questions', 'ticketLink'] } }), ['checklist', 'questions']);
  assert.deepEqual(pageOmit({ omit: [], comment: { omit: ['findings', 'ticketLink'] } }), []);
  assert.deepEqual(pageOmit({}), []);
});

test('the command line says where the open questions are', () => {
  const dir = handoff();
  try {
    const built = spawnSync(process.execPath, [cli, 'build', dir], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    assert.match(built.stdout, /1 open question left out of the page and the comment\./);
    const config = path.join(dir, 'specsheet.config.json');
    fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), comment: { omit: ['findings'] } }));
    assert.match(spawnSync(process.execPath, [cli, 'build', dir], { encoding: 'utf8' }).stdout, /1 open question on the page and in the comment\./);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
