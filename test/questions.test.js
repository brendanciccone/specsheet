import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build/index.js';
import { questionsNote } from '../src/build/model.js';
import { loadConfig, pageOmit } from '../src/config.js';
import { handoff as made, ran } from './helpers.js';

const cli = fileURLToPath(new URL('../bin/specsheet.mjs', import.meta.url));
const QUESTION = { question: 'Should the draft be kept?', who: 'Product', default: 'Nothing is kept.' };

/** A handoff that has been run, with one open question in it. */
function handoff(t, config = {}, openQuestions = [QUESTION]) {
  const dir = made(t, config, [ran('Message is sent', 'Contact', [{ title: 'Then it was sent', screen: 'home', state: 'sent' }], { covers: ['R1'] })]);
  fs.writeFileSync(path.join(dir, 'requirements.json'), JSON.stringify({ requirements: [{ id: 'R1', text: 'A message can be sent.' }], openQuestions }));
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

test('open questions are on the page and in the comment, or in neither', async (t) => {
  // Until the person handing off says so, the text is in no file.
  const left = handoff(t);
  const silent = await filesWithTheQuestion(left);
  assert.deepEqual(silent.found, []);
  assert.doesNotMatch(fs.readFileSync(path.join(left, 'out', 'handoff.html'), 'utf8'), /open question/i);
  assert.equal(JSON.parse(fs.readFileSync(path.join(left, 'out', 'manifest.json'), 'utf8')).counts.openQuestions, 1);

  const said = questionsNote(silent.model, loadConfig(left));
  assert.match(said, /^1 open question left out of the page and the comment\. Ask the person handing off whether to include it\./);
  assert.match(said, /set "omit" under "comment" to \["findings","ticketLink"\] in specsheet\.config\.json, then run "specsheet build <folder>"\.$/);

  // The setting it names does what it says.
  const kept = handoff(t, { comment: { omit: ['findings', 'ticketLink'] } });
  const spoken = await filesWithTheQuestion(kept);
  assert.deepEqual(spoken.found, ['comment.md', 'handoff.html']);
  assert.equal(questionsNote(spoken.model, loadConfig(kept)), '1 open question on the page and in the comment.');

  // Nothing to ask when the section is left out altogether, or when there is no question.
  for (const dir of [handoff(t, { omit: ['questions'] }), handoff(t, {}, [])]) {
    const none = await filesWithTheQuestion(dir);
    assert.deepEqual(none.found, []);
    assert.equal(questionsNote(none.model, loadConfig(dir)), null);
  }
});

test('only the questions follow the comment out of the page', () => {
  assert.deepEqual(pageOmit({ omit: ['states'], comment: { omit: ['findings', 'questions', 'ticketLink'] } }), ['states', 'questions']);
  assert.deepEqual(pageOmit({ omit: [], comment: { omit: ['findings', 'ticketLink'] } }), []);
  assert.deepEqual(pageOmit({}), []);
});

test('the command line says where the open questions are', (t) => {
  const said = (dir) => spawnSync(process.execPath, [cli, 'build', dir], { encoding: 'utf8' }).stdout;
  assert.match(said(handoff(t)), /1 open question left out of the page and the comment\./);
  assert.match(said(handoff(t, { comment: { omit: ['findings'] } })), /1 open question on the page and in the comment\./);
});
