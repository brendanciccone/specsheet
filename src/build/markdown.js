// The handoff as Markdown. The same text is used for the Jira comment and for the
// "copy" buttons on the HTML page, so both always say the same thing.

import { sourceLabel } from '../config.js';
import { clock, escapeMarkdown, formatBytes, plural } from '../util.js';
import { featureText, sharedStart, stepLines, uniqueScenarios } from './gherkin.js';

const REQUIREMENT_STATUS = { covered: 'Covered', failing: 'Failing', 'not-covered': 'Not covered' };
const SOURCE = { stated: 'Stated in ticket', inferred: 'Inferred from design' };
const STATE_STATUS = {
  reached: 'Shown',
  missing: 'Not shown',
  failing: 'Failing',
  'not-applicable': 'Does not apply',
};

export function requirementStatus(status) {
  return REQUIREMENT_STATUS[status] ?? status;
}
export function requirementSource(source) {
  return SOURCE[source] ?? source;
}
export function stateStatus(status) {
  return STATE_STATUS[status] ?? status;
}

export function formatDate(iso) {
  const date = iso ? new Date(iso) : new Date();
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function designText(design) {
  if (!design) return 'Not stated';
  const label = sourceLabel(design);
  return design.rebuilt ? `${label}, rebuilt as a browser prototype` : label;
}

export function resultText(model) {
  const { counts } = model;
  const base = `${counts.scenariosPassed} of ${plural(counts.scenarios, 'scenario')} pass, ${counts.stepsPassed} of ${plural(counts.steps, 'step')}`;
  return model.passed ? base : `${base}. This handoff has failing scenarios.`;
}

/** Facts shown at the top of the handoff: [label, value, link]. */
export function summaryFacts(model) {
  const { meta } = model;
  const facts = [];
  if (meta.ticket?.key) facts.push(['Ticket', meta.ticket.key, meta.ticket.url ?? null]);
  facts.push(['Design', designText(meta.design), meta.design?.link ?? null]);
  facts.push(['Screen size', meta.viewportLabels.join('; '), null]);
  facts.push(['Data', meta.data === 'real' ? 'Real data' : 'Mock data', null]);
  facts.push(['Result', resultText(model), null]);
  facts.push(['Run on', formatDate(meta.ranAt), null]);
  return facts;
}

export function rebuiltNote(model) {
  const design = model.meta.design;
  if (!design?.rebuilt) return null;
  const label = sourceLabel(design);
  return `The prototype was rebuilt from the ${label} design. ${label} is the reference for how it looks; the prototype shows how it behaves.`;
}

export function summaryMarkdown(model, { ticketLink = true } = {}) {
  const lines = summaryFacts(model)
    .filter(([label]) => ticketLink || label !== 'Ticket')
    .map(([label, value, link]) => (link ? `- ${label}: [${value}](${link})` : `- ${label}: ${value}`));
  const note = rebuiltNote(model);
  if (note) lines.push('', note);
  return lines.join('\n');
}

export function requirementsMarkdown(model, { notes: withNotes = true } = {}) {
  if (!model.requirements.length) return 'No requirements were listed.';
  const lines = ['| ID | Requirement | From | Status | Proved by |', '|---|---|---|---|---|'];
  for (const item of model.requirements) {
    lines.push(
      `| ${item.id} | ${escapeMarkdown(item.text)} | ${requirementSource(item.source)} | ` +
        `${requirementStatus(item.status)} | ${item.scenarios.map(escapeMarkdown).join('; ') || 'None'} |`,
    );
  }
  // What was decided where the ticket and the design did not say.
  const notes = withNotes ? model.requirements.filter((item) => item.note) : [];
  if (notes.length) lines.push('', 'Notes:', ...notes.map((item) => `- ${escapeMarkdown(item.id)}: ${escapeMarkdown(item.note)}`));
  return lines.join('\n');
}

/** A file's name without its folder: the name it has once it is attached to a ticket. */
export function fileName(file) {
  return String(file).split('/').pop();
}

/**
 * How a scenario is referred to. "1. Name" would be read as a numbered list by Jira and
 * lose its number, so the number comes after a word.
 */
export function scenarioLabel(scenario) {
  return `Scenario ${scenario.number}: ${scenario.title}`;
}

const isPicture = (file) => file.kind === 'screenshot' || (file.kind === 'flow' && file.path.endsWith('.png'));

/**
 * The line that marks where a picture or a video goes in the comment. Whoever posts it puts
 * the file in this place. Null for a file that has no place in a text.
 */
export function placeMarker(file) {
  if (isPicture(file)) return `[image: ${fileName(file.path)}]`;
  return file.kind === 'video' ? `[video: ${fileName(file.path)}]` : null;
}

/**
 * Whether the sections of a comment have a place for this file: a line that starts with its
 * marker. In the middle of a line, the same words are only part of what somebody wrote.
 */
export function hasPlace(file, sections) {
  const marker = placeMarker(file);
  return marker !== null && sections.some((section) => section.split('\n').some((line) => line.startsWith(marker)));
}

export function gherkinMarkdown(flow, model) {
  const text = featureText(flow, { title: model.meta.title, ticketKey: model.meta.ticket?.key });
  return '```gherkin\n' + text.trimEnd() + '\n```';
}

export function checklistLines(flow) {
  const lines = [];
  const scenarios = uniqueScenarios(flow);
  const shared = sharedStart(scenarios);
  if (shared.length) lines.push('Every scenario starts with:', ...shared.map((line) => `- ${line}`), '');
  for (const scenario of scenarios) {
    const ids = scenario.covers.length ? ` (${scenario.covers.join(', ')})` : '';
    lines.push(`- [ ] **${scenarioLabel(scenario)}**${ids}`);
    for (const line of stepLines(scenario, shared.length)) lines.push(`  - ${line}`);
  }
  return lines;
}

/**
 * Each walkthrough video of a flow, and where every scenario starts in it. Empty when there
 * is none. `marker` gives the line that marks a video's place, when it has one in the text.
 */
export function videoChapterLines(flow, marker = () => null) {
  const lines = [];
  for (const [index, video] of (flow.videos ?? []).entries()) {
    const place = marker(video.file);
    if (lines.length) lines.push('');
    // A ticket holds its attachments in one list, so a file is known there by its name alone.
    lines.push(`Walkthrough video (${video.viewportLabel}):${place ? '' : ` ${fileName(video.file)}`}`);
    if (place) lines.push('', place, '');
    for (const scenario of flow.scenarios) {
      if (scenario.chapter?.index === index) lines.push(`- ${clock(scenario.chapter.start)} ${scenarioLabel(scenario)}`);
    }
  }
  return lines;
}

export function scenariosMarkdown(flow, model, format = model.meta.format) {
  const text = format === 'checklist' ? checklistLines(flow).join('\n') : gherkinMarkdown(flow, model);
  const chapters = videoChapterLines(flow);
  return chapters.length ? `${text}\n\n${chapters.join('\n')}` : text;
}

/** The states of each screen on one line: [screen, shown, everything else]. */
export function stateRows(model) {
  const rows = [];
  for (const flow of model.flows) {
    for (const screen of flow.screens) {
      const shown = screen.states.filter((state) => state.status === 'reached').map((state) => state.name);
      const rest = screen.states
        .filter((state) => state.status !== 'reached')
        .map((state) => ({
          status: state.status,
          text: `${state.name}: ${stateStatus(state.status).toLowerCase()}${state.reason ? ` (${state.reason})` : ''}`,
        }));
      rows.push({ screen: screen.name, shown, rest });
    }
  }
  return rows;
}

export function statesMarkdown(model) {
  const rows = stateRows(model);
  if (!rows.length) return 'No states were declared.';
  return [
    '| Screen | Shown | Missing |',
    '|---|---|---|',
    ...rows.map(
      (row) =>
        `| ${escapeMarkdown(row.screen)} | ${escapeMarkdown(row.shown.join(', ') || 'None')} | ${escapeMarkdown(row.rest.map((item) => item.text).join('; ') || 'None')} |`,
    ),
  ].join('\n');
}

/** Who to ask and what happens otherwise, for one open question. Empty when neither was given. */
export function questionDetails(entry) {
  return [entry.who ? `Ask: ${entry.who}` : null, entry.default ? `If unanswered: ${entry.default}` : null].filter(Boolean);
}

export function questionsMarkdown(model) {
  if (!model.openQuestions.length) return 'None.';
  return model.openQuestions
    .map((entry, index) => [`${index + 1}. ${escapeMarkdown(entry.question)}`, ...questionDetails(entry).map((line) => `   - ${escapeMarkdown(line)}`)].join('\n'))
    .join('\n');
}

export const ASSUMED_INTRO = 'Relied on, not tested.';

export function assumedMarkdown(model) {
  return `${ASSUMED_INTRO}\n\n${model.assumed.map((line) => `- ${line}`).join('\n')}`;
}

/** Problems a reader of the ticket should know about. Empty when the run is clean. */
export function problemLines(model) {
  const lines = [];
  for (const item of model.findings.failedSteps) {
    lines.push(`Failing step in "${item.scenario}": ${item.step}`);
  }
  for (const item of model.findings.outside) {
    lines.push(`"${item.scenario}" fails outside its steps.`);
  }
  for (const item of model.findings.unverified) {
    lines.push(`Not verified in "${item.scenario}": ${item.step}`);
  }
  for (const item of model.findings.missingStates) {
    lines.push(`No scenario shows the "${item.state}" state of ${item.screen}.`);
  }
  for (const id of model.findings.uncovered) {
    lines.push(`No scenario covers requirement ${id}.`);
  }
  return lines;
}

export function checklistMarkdown(model) {
  const lines = [`# Acceptance checklist: ${model.meta.title}`, ''];
  for (const flow of model.flows) {
    lines.push(`## ${flow.name}`, '', ...checklistLines(flow), '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** The list of files, each by its name alone, as a ticket lists its attachments. */
export function filesMarkdown(files) {
  return files.map((file) => `- ${fileName(file.path)} (${formatBytes(file.bytes)}): ${file.description}`).join('\n');
}

/** The files made with the page, one line each. The screenshots share one: the page shows them all. */
export function fileLines(files) {
  const line = (name, bytes, what) => `${name} (${formatBytes(bytes)}): ${what}`;
  const shots = files.filter((file) => file.kind === 'screenshot');
  const lines = files.filter((file) => file.kind !== 'screenshot').map((file) => line(file.path, file.bytes, file.description));
  if (shots.length) lines.push(line('screens/', shots.reduce((sum, file) => sum + file.bytes, 0), plural(shots.length, 'screenshot')));
  return lines;
}

/**
 * The pictures of some steps, each as a line that marks its place. Every step comes with its
 * screen size and its line in the scenario's text, counted from 1, or 0 when it has none. The
 * text just above the pictures starts after line `skip` and ends at line `last`. A picture is
 * marked once in a comment: `seen` holds the ones already placed.
 *
 * The steps are written above the pictures, so a caption does not say them again. It says
 * what cannot be told from the text: which step a picture shows when it is not the last one,
 * the screen size when there is more than one, and which step failed.
 */
function pictureLines(steps, { skip = 0, last, sizes }, marker, seen) {
  const pictures = [];
  for (const { step, size, line } of steps) {
    const file = step.shot?.outFile;
    const place = file && !seen.has(file) ? marker(file) : null;
    if (!place) continue;
    seen.add(file);
    pictures.push({ place, step, size, line });
  }
  const unclear = pictures.some(({ line }) => line !== last);
  return pictures.map(({ place, step, size, line }) => {
    let words = '';
    if (step.status === 'failed') words = `fails: ${step.title}`;
    else if (unclear) words = line ? `step ${line - skip}` : `step: ${step.title}`;
    // The name of a screen size stays as it was written: "iPhone 15", not "IPhone 15".
    if (sizes.length > 1) return `${place} ${[size, words].filter(Boolean).join(', ')}`;
    return words ? `${place} ${words[0].toUpperCase()}${words.slice(1)}` : place;
  });
}

/**
 * The scenarios of one flow for the comment, as blocks: the video, what every scenario
 * starts with, then each scenario with its own steps and its own pictures under them, so
 * the words and what they show are read together.
 */
export function scenarioBlocks(flow, model, { format = model.meta.format, marker = () => null, attached = null, seen = new Set() } = {}) {
  const has = (file) => Boolean(file) && (!attached || attached.has(file));
  const blocks = [];
  const intro = [`### Scenarios: ${flow.name}`];
  const chapters = (flow.videos ?? []).some((video) => has(video.file)) ? videoChapterLines(flow, marker) : [];
  if (chapters.length) intro.push(chapters.join('\n'));

  const scenarios = uniqueScenarios(flow);
  // The same scenario at another screen size has pictures of its own.
  const runs = (scenario) => flow.scenarios.filter((other) => other.title === scenario.title);
  const shared = sharedStart(scenarios);
  const sizes = [...new Set(flow.scenarios.map((run) => run.viewport?.name))];

  // The text has the steps of the first screen size. From where another size goes its own way,
  // with a step more or less, its steps have no line in it and are given in words.
  const allSteps = (scenario) =>
    runs(scenario).flatMap((run) => {
      const differs = run.steps.findIndex((step, index) => step.title !== scenario.steps[index]?.title);
      return run.steps.map((step, index) => ({ step, size: run.viewport?.name, line: differs < 0 || index < differs ? index + 1 : 0 }));
    });
  // The shared start is shown once, each step from a scenario where it works. One that fails in
  // some scenarios only is shown under each of those.
  const inStart = ({ line }) => line > 0 && line <= shared.length;
  const start = scenarios.flatMap(allSteps).filter(inStart);
  const failed = ({ step }) => step.status === 'failed';
  const failsInSome = (item) => failed(item) && start.some((other) => other.size === item.size && other.line === item.line && !failed(other));

  if (shared.length) {
    intro.push(
      format === 'checklist'
        ? ['Every scenario starts with:', ...shared.map((line) => `- ${line}`)].join('\n')
        : '```gherkin\nBackground:\n' + shared.map((line) => `  ${line}`).join('\n') + '\n```',
    );
    const shown = sizes.flatMap((size) =>
      shared.map((_, index) => start.find((item) => item.size === size && item.line === index + 1 && item.step.shot?.outFile && !failsInSome(item))),
    );
    const pictures = pictureLines(shown.filter(Boolean), { last: shared.length, sizes }, marker, seen);
    if (pictures.length) intro.push(pictures.join('\n\n'));
  }
  blocks.push(intro.join('\n\n'));

  for (const scenario of scenarios) {
    const ids = scenario.covers.length ? ` (${scenario.covers.join(', ')})` : '';
    // Jira numbers the lines of a code block, so it holds the steps alone: line 3 is step 3.
    const steps = stepLines(scenario, shared.length);
    const parts = [`#### ${scenarioLabel(scenario)}${ids}`];
    parts.push(format === 'checklist' ? steps.map((line) => `- [ ] ${line}`).join('\n') : '```gherkin\n' + steps.join('\n') + '\n```');
    const videos = runs(scenario).filter((run) => has(run.videoFile));
    for (const run of videos) {
      const place = marker(run.videoFile);
      parts.push(place ? `${place}${videos.length > 1 ? ` ${run.viewport.name}` : ''}` : `Video (${run.viewportLabel}): ${fileName(run.videoFile)}`);
    }
    const own = allSteps(scenario).filter((item) => !inStart(item) || failsInSome(item));
    const pictures = pictureLines(own, { skip: shared.length, last: scenario.steps.length, sizes }, marker, seen);
    if (pictures.length) parts.push(pictures.join('\n\n'));
    blocks.push(parts.join('\n\n'));
  }
  return blocks;
}

/**
 * The Jira comment as a list of sections, each a block of Markdown.
 * `files` are the files that go to the ticket with it. `omit` names the sections to leave
 * out. `images` says where the pictures and videos go: "inline" marks each one's place in
 * the text, "attached" names them in a list of files at the end, "both" does both.
 */
export function commentSections(model, files = [], { omit = [], images = 'attached' } = {}) {
  const left = new Set(omit);
  const attached = new Set(files.map((file) => file.path));
  const places = new Map(images === 'attached' ? [] : files.map((file) => [file.path, placeMarker(file)]));
  const marker = (file) => places.get(file) ?? null;

  const sections = [];
  sections.push(`## Design handoff: ${model.meta.title}\n\n${summaryMarkdown(model, { ticketLink: !left.has('ticketLink') })}`);

  const problems = left.has('findings') ? [] : problemLines(model);
  if (problems.length) sections.push(`### To be aware of\n\n${problems.map((line) => `- ${line}`).join('\n')}`);

  if (!left.has('requirements')) sections.push(`### Requirements\n\n${requirementsMarkdown(model, { notes: !left.has('notes') })}`);

  const flowPlace = files.filter((file) => file.kind === 'flow').map((file) => marker(file.path)).find(Boolean);
  if (!left.has('flow') && flowPlace) sections.push(`### User flow\n\n${flowPlace}`);
  if (!left.has('scenarios')) {
    const seen = new Set();
    for (const flow of model.flows) sections.push(...scenarioBlocks(flow, model, { marker, attached, seen }));
  }
  if (!left.has('states')) sections.push(`### States\n\n${statesMarkdown(model)}`);
  if (!left.has('assumed') && model.assumed?.length) sections.push(`### Assumed standard behaviour\n\n${assumedMarkdown(model)}`);
  if (!left.has('questions')) sections.push(`### Open questions\n\n${questionsMarkdown(model)}`);
  // With everything in its place, there is no list: the ticket shows what is attached to it.
  if (!left.has('files') && images !== 'inline' && files.length) sections.push(`### Files\n\n${filesMarkdown(files)}`);
  return sections;
}

function splitLong(text, limit) {
  const parts = [];
  let current = '';
  for (const line of text.split('\n')) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > limit && current) {
      parts.push(current);
      current = line.slice(0, limit);
    } else {
      current = candidate.slice(0, limit);
    }
  }
  if (current) parts.push(current);
  return parts;
}

/** Join sections into as few comments as possible, each within the character limit. */
export function splitComment(sections, limit) {
  const room = limit - 40; // leave space for the "part 1 of 2" line
  const parts = [];
  let current = '';
  for (const section of sections) {
    const pieces = section.length > room ? splitLong(section, room) : [section];
    for (const piece of pieces) {
      const candidate = current ? `${current}\n\n${piece}` : piece;
      if (candidate.length > room && current) {
        parts.push(current);
        current = piece;
      } else {
        current = candidate;
      }
    }
  }
  if (current) parts.push(current);
  if (parts.length <= 1) return parts;
  return parts.map((part, index) => `_Part ${index + 1} of ${parts.length}_\n\n${part}`);
}
