// The handoff as one HTML file. It is a plain document on purpose: real headings, paragraphs,
// tables and images, so a selection pastes cleanly into Jira, Confluence, Notion or a doc.

import fs from 'node:fs';
import { clock, escapeHtml, plural, stripKeyword } from '../util.js';
import { FIT_LABELS } from './graph.js';
import { gherkinLine } from './gherkin.js';
import {
  ASSUMED_INTRO,
  fileLines,
  fileName,
  problemLines,
  questionDetails,
  rebuiltNote,
  requirementSource,
  requirementStatus,
  stateRows,
  summaryFacts,
} from './markdown.js';

const STYLE = `
:root {
  color-scheme: light dark;
  --ink: #1a1a1a; --muted: #636363; --line: #dedede; --page: #ffffff; --soft: #f5f5f5;
  --accent: #1a5fd0; --good: #1a7f37; --bad: #cf222e; --warn: #b35900;
}
@media (prefers-color-scheme: dark) {
  :root {
    --ink: #ededed; --muted: #a8a8a8; --line: #3a3a3a; --page: #161616; --soft: #222222;
    --accent: #8ab4f8; --good: #56d364; --bad: #ff7b72; --warn: #f0a23b;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 880px; margin: 0 auto; padding: 36px 20px 96px; }
h1 { margin: 0; font-size: 30px; line-height: 1.2; text-wrap: balance; }
h2 { margin: 0 0 14px; padding-bottom: 8px; font-size: 21px; line-height: 1.3; border-bottom: 1px solid var(--line); }
h3 { margin: 0; font-size: 17px; line-height: 1.35; }
p, ul, ol { margin: 0 0 10px; }
ul, ol { padding-left: 22px; }
li { margin-bottom: 4px; }
a { color: var(--accent); }
section { margin-top: 44px; }
section, article { scroll-margin-top: 12px; }
button { padding: 6px 10px; color: var(--ink); font: inherit; font-size: 13px; line-height: 1.2; background: var(--soft);
  border: 1px solid var(--line); border-radius: 6px; cursor: pointer; }
button:hover { border-color: var(--muted); }
:is(button, summary):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.good { color: var(--good); font-weight: 600; }
.bad { color: var(--bad); font-weight: 600; }
.warn { color: var(--warn); font-weight: 600; }
.meta { margin: 8px 0 0; color: var(--muted); font-size: 14px; }
.meta a { color: inherit; }
.note { margin-top: 14px; padding: 10px 14px; background: var(--soft); border: 1px solid var(--line); border-radius: 8px; }

/* The contents: a list beside the page, or on a narrow screen a row of tabs that stays at the top. */
.toc { position: sticky; top: 0; font-size: 14px; }
.toc ul { margin: 0; padding: 0; list-style: none; }
.toc li { margin: 0; }
.toc a { display: flex; gap: 6px; color: var(--ink); text-decoration: none; }
.toc-title { margin: 0 0 6px; color: var(--muted); font-size: 12px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.toc-short { display: none; }
/* How many things a part holds that need a look. */
.toc-count { flex: none; align-self: center; min-width: 18px; padding: 0 6px; border-radius: 9px; font-size: 12px; font-weight: 600; line-height: 18px; text-align: center;
  color: var(--warn); background: color-mix(in srgb, var(--warn) 14%, transparent); }
@media (min-width: 1240px) {
  body { display: grid; grid-template-columns: 260px minmax(0, 880px); justify-content: center; column-gap: 28px; }
  main { margin: 0; width: 100%; }
  .toc { align-self: start; max-height: 100vh; overflow-y: auto; padding: 40px 0 40px 16px; }
  .toc a { padding: 3px 8px; border-radius: 6px; }
  .toc a:hover { background: var(--soft); }
  .toc a.current { color: var(--accent); font-weight: 600; background: var(--soft); }
  .toc ul ul { margin: 2px 0 8px; }
  .toc ul ul a { padding-left: 10px; color: var(--muted); line-height: 1.35; }
  .mark { flex: none; width: 14px; text-align: center; }
}
@media (max-width: 1239px) {
  .toc { z-index: 5; background: var(--page); border-bottom: 1px solid var(--line); }
  .toc-title, .toc ul ul { display: none; }
  /* The row fades out at its right edge, which says that it goes on. */
  .toc > ul { display: flex; max-width: 880px; margin: 0 auto; padding: 0 32px 0 10px; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none;
    -webkit-mask: linear-gradient(to left, transparent, #000 32px); mask: linear-gradient(to left, transparent, #000 32px); }
  .toc a { padding: 12px 10px 10px; color: var(--muted); font-weight: 500; white-space: nowrap; border-bottom: 2px solid transparent; }
  .toc a:hover, .toc a.current { color: var(--ink); }
  .toc a.current { border-bottom-color: var(--accent); }
  section, article { scroll-margin-top: 60px; }
}
/* On a phone the tabs take their short names, so more of them fit. */
@media (max-width: 719px) { .toc-long { display: none; } .toc-short { display: inline; } }

/* A tile is a grey outline with no fill. Only the number of one that needs a look is
   coloured, so a run with nothing wrong has no colour on this row at all. */
.stats { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 0; padding: 0; list-style: none; }
.stats a { display: block; padding: 8px 14px; color: var(--muted); font-size: 13px; text-decoration: none; border: 1px solid var(--line); border-radius: 10px; }
.stats a:hover { border-color: var(--muted); }
.stats strong { display: block; color: var(--ink); font-size: 20px; line-height: 1.2; }
.stats .bad { color: var(--bad); }
.stats .warn { color: var(--warn); }

.table-wrap { overflow-x: auto; }
/* A wide table keeps columns that can be read on a phone, and scrolls sideways instead. */
@media (max-width: 719px) { .table-wrap table:has(th:nth-child(4)) { min-width: 640px; } }
table { width: 100%; border-collapse: collapse; font-size: 15px; }
th, td { padding: 8px 10px; text-align: left; vertical-align: top; border: 1px solid var(--line); }
th { background: var(--soft); font-weight: 600; white-space: nowrap; }
.detail { display: block; margin-top: 2px; color: var(--muted); font-size: 14px; }
.questions li + li { margin-top: 10px; }

/* The whole drawing fits the window, unless that makes its words too small to read. Then it scrolls. A click shows it larger. */
.drawing { max-height: 90vh; overflow: auto; border: 1px solid var(--line); border-radius: 8px; background: #fff; cursor: zoom-in; }
.drawing svg { display: block; width: max(0.6px * var(--w), min(100%, 1px * var(--w), 80vh * var(--w) / var(--h))); height: auto; margin: 0 auto; }
.flow-node[role] { outline: none; }
.flow-node[role]:is(:hover, :focus-visible) > rect:first-of-type { stroke: #1a1a1a; stroke-width: 2.5; }

.scenario { margin-top: 12px; border: 1px solid var(--line); border-radius: 10px; }
summary { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; padding: 12px 16px; cursor: pointer; list-style: none; border-radius: 10px; }
summary::-webkit-details-marker { display: none; }
/* A chevron that turns to point down when its part is open. */
summary::before { content: ""; flex: none; align-self: center; width: 16px; height: 16px; background: var(--muted);
  -webkit-mask: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M6 3.5 10.5 8 6 12.5' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\") center / contain no-repeat; mask: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M6 3.5 10.5 8 6 12.5' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\") center / contain no-repeat; transition: transform 0.15s ease; }
details[open] > summary::before { transform: rotate(90deg); }
summary:hover { background: var(--soft); }
summary h3 { flex: 1 1 260px; }
.scenario-number { margin-right: 2px; color: var(--muted); font-weight: 600; }
.scenario-brief, .scenario-meta { color: var(--muted); font-size: 14px; }
.scenario-body { padding: 0 16px 6px; }
.step { margin: 0 0 6px; }
.flag { font-style: normal; font-size: 14px; }
.same-shot { margin-left: 6px; color: var(--muted); font-size: 13px; white-space: nowrap; }
pre.error { margin: 4px 0 10px; padding: 10px 12px; overflow-x: auto; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--bad); background: var(--soft); border: 1px solid var(--line); border-radius: 6px; white-space: pre-wrap; }
figure { margin: 12px 0 22px; }
figure img { display: block; max-width: 100%; max-height: 460px; border: 1px solid var(--line); border-radius: 8px; background: #fff; cursor: zoom-in; }
figcaption { margin-top: 6px; color: var(--muted); font-size: 13px; }
/* The player has the shape of the screen that was recorded, so none of the video is cut off.
   The picture shown before it plays is a full-page screenshot, which is taller: its top is shown.
   A tall screen, such as a phone, is kept to the height of the window. */
video { display: block; width: min(100%, 720px, calc(80vh * var(--w, 16) / var(--h, 10))); height: auto; margin: 0 0 16px; border: 1px solid var(--line, #dedede); border-radius: 8px; background: var(--soft); aspect-ratio: var(--w, 16) / var(--h, 10); object-fit: cover; object-position: top; }
video[hidden] { display: none; }

/* A picture at full size, over the page. */
dialog { width: 100%; height: 100%; max-width: none; max-height: none; padding: 16px 24px 40px; overflow: auto; border: 0; background: rgba(15, 15, 15, 0.86); }
dialog form { position: sticky; top: 0; max-width: 1200px; margin: 0 auto 14px; text-align: right; }
dialog img { display: block; max-width: min(100%, 1200px); margin: 0 auto; border-radius: 8px; background: #fff; cursor: zoom-in; }
dialog.zoomed img { max-width: none; cursor: zoom-out; }

footer { margin-top: 56px; padding-top: 14px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }
footer svg { width: 16px; height: 16px; margin-right: 6px; vertical-align: -3px; }
@media print {
  body { display: block; }
  .toc, button, video { display: none; }
  .drawing { max-height: none; }
  .drawing svg { width: auto; max-width: 100%; }
}
`;

const SCRIPT = `
(function () {
  function all(selector, root) { return [].slice.call((root || document).querySelectorAll(selector)); }
  function onClick(selector, act) {
    document.addEventListener('click', function (event) {
      var hit = event.target.closest(selector);
      if (hit) act(hit, event);
    });
  }

  // Fit each label of the drawing to its words in this browser's own font.
  all('.drawing svg').forEach(${FIT_LABELS});

  // Until a video is played, show the first screenshot of what it plays: its own first frame is blank.
  all('video').forEach(function (video) {
    var first = video.closest('article, section').querySelector('figure img, .same-shot');
    if (first && first.hash) first = document.querySelector(first.hash + ' img');
    if (first) video.poster = first.src;
  });

  // The contents mark the part being read: the last one to have reached the top of the screen.
  var tabs = document.querySelector('.toc ul');
  var links = all('.toc a');
  var marked = null;
  function top(link) { return document.querySelector(link.hash).getBoundingClientRect().top; }
  function mark() {
    var now = links.filter(function (link) { return top(link) < 100; }).pop();
    // The last parts of the page cannot reach the top. There it is the one a link led to, or the last.
    if (scrollY + innerHeight > document.documentElement.scrollHeight - 2) {
      now = links.filter(function (link) { return link.hash === location.hash && top(link) > 0; })[0] || links[links.length - 1];
    }
    if (now === marked) return;
    marked = now;
    links.forEach(function (link) { link.classList.toggle('current', !!now && link.parentElement.contains(now)); });
    tabs.scrollLeft = now ? now.closest('.toc > ul > li').offsetLeft - 40 : 0;
  }
  addEventListener('scroll', mark, { passive: true });
  mark();

  // A link to a folded scenario, or to a picture in one, opens it.
  function reveal() {
    var part = document.getElementById(location.hash.slice(1));
    var fold = part && (part.matches('article') ? part.querySelector('details') : part.closest('details'));
    if (!fold || fold.open) return;
    fold.open = true;
    part.scrollIntoView();
  }
  addEventListener('hashchange', reveal);
  onClick('a[href^="#"]', function () { setTimeout(reveal); });
  reveal();
  onClick('button[data-fold]', function (button) {
    all('details', button.closest('section')).forEach(function (fold) { fold.open = button.dataset.fold === 'open'; });
  });
  addEventListener('beforeprint', function () { all('details').forEach(function (fold) { fold.open = true; }); });

  // "In the video at 0:12" plays the walkthrough from there. With no player to do it, the link opens the file.
  onClick('a.chapter', function (link, event) {
    var video = document.getElementById(link.dataset.video);
    if (!video || video.hidden) return;
    event.preventDefault();
    video.currentTime = Number(link.dataset.start) + 0.05;
    video.scrollIntoView({ behavior: 'smooth', block: 'center' });
    video.play().catch(function () {});
  });

  // A picture opens at full size. So does the drawing, and in it a box opens its screenshot.
  var viewer = document.querySelector('dialog');
  function show(src) {
    viewer.className = '';
    viewer.querySelector('img').src = src;
    viewer.showModal();
  }
  function showDrawing(target) {
    var node = target.closest('.flow-node[role]');
    var image = node && document.querySelector('figure[data-file="' + node.dataset.file + '"] img');
    var svg = new XMLSerializer().serializeToString(target.closest('.drawing').querySelector('svg'));
    show(image ? image.src : 'data:image/svg+xml,' + encodeURIComponent(svg));
  }
  onClick('figure img', function (image) { show(image.src); });
  onClick('.drawing', function (_, event) { showDrawing(event.target); });
  document.addEventListener('keydown', function (event) {
    if (!['Enter', ' '].includes(event.key) || !event.target.matches('.flow-node')) return;
    event.preventDefault(); // or the same key press closes the picture again
    showDrawing(event.target);
  });
  onClick('dialog', function (_, event) {
    if (event.target.matches('img')) viewer.classList.toggle('zoomed');
    else viewer.close();
  });
})();
`;

function dataUri(file) {
  try {
    return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}

// The page carries its videos inside itself, so the one file can be moved or sent on its
// own. Past this total the rest are played from the videos folder beside the page, to
// keep the file a size that still opens and sends easily.
export const EMBED_VIDEO_LIMIT = 15 * 1024 * 1024;
let embeddedVideoBytes = 0;

/** The video as a data URI, or null when it is missing or the page is already full. */
function videoUri(file) {
  try {
    const size = fs.statSync(file).size;
    if (embeddedVideoBytes + size > EMBED_VIDEO_LIMIT) return null;
    embeddedVideoBytes += size;
    const type = file.endsWith('.webm') ? 'video/webm' : 'video/mp4';
    return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}

/**
 * A video with its name above it. The name is a link only when the page does not carry the
 * video. A page downloaded from a ticket has no videos folder beside it, and the player of a
 * video that is not there hides itself.
 */
function videoHtml({ file, path, viewport }, words, label, id = null) {
  const carried = videoUri(path);
  const name = carried ? escapeHtml(fileName(file)) : `<a href="${escapeHtml(file)}">${escapeHtml(file)}</a>`;
  const shape = viewport?.width > 0 && viewport.height > 0 ? ` style="--w:${viewport.width};--h:${viewport.height}"` : '';
  return (
    `<p class="scenario-meta">${escapeHtml(words)}: ${name}</p>` +
    `<video${id ? ` id="${id}"` : ''}${shape} controls preload="metadata" src="${escapeHtml(carried || file)}" ` +
    `aria-label="${escapeHtml(label)}" onerror="this.hidden=true"></video>`
  );
}

/**
 * A step's screenshot. A screen and state that an earlier step already shows get a link to
 * that picture instead of the same picture again, so scenarios that all start on one page
 * do not repeat it. The screenshot of a failed step is always shown.
 */
function shotHtml(step, scenario, shown) {
  const { file, outFile, screen, state, failed } = step.shot;
  const where = [screen, state].filter(Boolean).join(' · ');
  const earlier = failed ? null : shown.files.get(outFile);
  if (earlier) return { inline: `<a class="same-shot" href="#${earlier}" title="${escapeHtml(where)}">screenshot ↑</a>` };
  const uri = dataUri(file);
  if (!uri) return {};
  shown.count += 1;
  const id = `shot-${shown.count}`;
  if (outFile && !failed) shown.files.set(outFile, id);
  // The screen size is under the title of the page, so a caption names it only when there are two.
  const caption = [where, shown.many ? scenario.viewport.name : null, failed ? 'when the step failed' : null].filter(Boolean).join(' — ');
  return {
    block:
      `<figure id="${id}" data-file="${escapeHtml(outFile ?? '')}">` +
      `<img src="${uri}" alt="${escapeHtml(`Screenshot: ${scenario.title}, ${step.title}`)}" loading="lazy" />` +
      `<figcaption>${escapeHtml(caption)}</figcaption></figure>`,
  };
}

function stepHtml(step, scenario, shown) {
  const line = gherkinLine(step.title);
  let flag = '';
  if (step.status === 'failed') flag = ' <em class="flag bad">(Failing)</em>';
  else if (step.status === 'not-run') flag = ' <em class="flag warn">(Did not run)</em>';
  else if (step.resolvedKeyword === 'Then' && step.checks === 0) flag = ' <em class="flag warn">(Not verified)</em>';
  const shot = step.shot ? shotHtml(step, scenario, shown) : {};
  const error = step.status === 'failed' && step.error ? `<pre class="error">${escapeHtml(step.error)}</pre>` : '';
  return (
    `<p class="step"><strong>${escapeHtml(line.split(/\s+/)[0])}</strong> ${escapeHtml(stripKeyword(line))}${flag}${shot.inline ?? ''}</p>` +
    error +
    (shot.block ?? '')
  );
}

function scenarioHtml(scenario, { id, title, flowKey, open, shown }) {
  let video = '';
  if (scenario.videoFile) {
    video = videoHtml({ file: scenario.videoFile, path: scenario.videoPath, viewport: scenario.viewport }, 'Video', `Video of ${scenario.title}`);
  } else if (scenario.chapter) {
    // A link that also works with no script: the browser opens the file at this second.
    const { file, index, start } = scenario.chapter;
    video =
      `<p class="scenario-meta"><a class="chapter" href="${escapeHtml(file)}#t=${Math.floor(start)}" ` +
      `data-video="${flowKey}-video-${index}" data-start="${start.toFixed(2)}">In the video at ${clock(start)}</a></p>`;
  }

  // A failed step says why under the step. These two have no step to say it under.
  const trouble = scenario.steps.length === 0 ? 'This scenario could not start.' : scenario.outside ? 'This scenario failed outside its steps.' : '';
  const problem = trouble && `<p class="bad">${trouble}</p>${scenario.error ? `<pre class="error">${escapeHtml(scenario.error)}</pre>` : ''}`;

  const result = scenario.status === 'passed' ? '<span class="good">Passes</span>' : '<span class="bad">Fails</span>';
  const brief = [escapeHtml(scenario.covers.join(', ')), result].filter(Boolean).join(' · ');
  return (
    `<article class="scenario" id="${id}"><details${open ? ' open' : ''}>` +
    `<summary><h3><span class="scenario-number">${scenario.number}.</span> ${escapeHtml(title)}</h3> <span class="scenario-brief">${brief}</span></summary>` +
    `<div class="scenario-body">${video}${problem}${scenario.steps.map((step) => stepHtml(step, scenario, shown)).join('')}</div></details></article>`
  );
}

const list = (lines) => `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`;

/** A table. The heads are plain words, and the cells are HTML. */
function table(heads, rows) {
  const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join('')}</tr>`;
  return `<div class="table-wrap"><table><thead>${row(heads, 'th')}</thead><tbody>${rows.map((cells) => row(cells, 'td')).join('')}</tbody></table></div>`;
}

const TONES = { covered: 'good', failing: 'bad' };
const toned = (status, text) => `<span class="${TONES[status] ?? 'warn'}">${escapeHtml(text)}</span>`;

/** The contents: every section, and under a flow its scenarios. */
function contentsHtml(sections) {
  const entry = ({ id, title, short, count, items = [] }) => {
    // A long name has a short one for the row of tabs on a phone. Only one of the two is shown.
    const name = short ? `<span class="toc-long">${escapeHtml(title)}</span><span class="toc-short">${escapeHtml(short)}</span>` : escapeHtml(title);
    const inner = items.map(
      (item) =>
        `<li><a href="#${item.id}"><span class="mark ${item.passed ? 'good' : 'bad'}" aria-hidden="true">${item.passed ? '✓' : '✕'}</span>` +
        `<span>${escapeHtml(item.title)}${item.passed ? '' : ' (fails)'}</span></a></li>`,
    );
    return `<li><a href="#${id}">${name}${count ? `<span class="toc-count">${count}</span>` : ''}</a>${inner.length ? `<ul>${inner.join('')}</ul>` : ''}</li>`;
  };
  return `<nav class="toc" aria-label="Contents"><p class="toc-title">Contents</p><ul>${sections.map(entry).join('')}</ul></nav>`;
}

/** Scenarios are shown open while the page is short. Past this many, only failing ones are. */
export const FOLD_ABOVE = 6;

export function renderPage(model, { flowSvg = null, files = [], icon = '' } = {}) {
  embeddedVideoBytes = 0;
  const { meta, counts } = model;
  // The sections this handoff was set up to leave out. Each is gone from the page, the
  // contents and the numbers at the top alike.
  const left = new Set(meta.omit ?? []);
  const sections = [];
  const add = (id, title, body, more = {}) => {
    if (body && !left.has(id)) sections.push({ id, title, body, ...more });
  };

  // What needs attention comes first. The plain facts are one line under the title.
  const problems = problemLines(model);
  add('findings', 'To be aware of', problems.length && list(problems), { short: 'Notices', count: problems.length });

  // What proves a requirement is a link, unless the scenarios are left out of the page.
  const scenarioIds = new Map();
  model.flows.forEach((flow, flowIndex) => {
    flow.scenarios.forEach((scenario, index) => {
      const name = `${flow.name}\n${scenario.title}`;
      if (!scenarioIds.has(name)) scenarioIds.set(name, `flow-${flowIndex}-scenario-${index}`);
    });
  });
  const proof = ({ flow, title, label }) =>
    left.has('scenarios') ? escapeHtml(label) : `<a href="#${scenarioIds.get(`${flow}\n${title}`)}">${escapeHtml(label)}</a>`;
  const requirements = model.requirements.map((item) => [
    escapeHtml(item.id),
    escapeHtml(item.text) + (item.note && !left.has('notes') ? `<span class="detail">Note: ${escapeHtml(item.note)}</span>` : ''),
    escapeHtml(requirementSource(item.source)),
    toned(item.status, requirementStatus(item.status)),
    item.proof.map(proof).join('; ') || 'None',
  ]);
  add('requirements', 'Requirements', requirements.length ? table(['ID', 'Requirement', 'From', 'Status', 'Proved by'], requirements) : '<p>No requirements were listed.</p>');

  const [, width, height] = /width="([\d.]+)" height="([\d.]+)"/.exec(flowSvg ?? '') ?? [];
  add('flow', 'User flow', flowSvg && `<div class="drawing" style="--w:${width};--h:${height}">${flowSvg}</div>`);

  // The scenarios, one section per flow. Each screenshot appears once on the page.
  const manyViewports = meta.viewports.length > 1;
  const shown = { files: new Map(), count: 0, many: manyViewports };
  const fold = counts.scenarios > FOLD_ABOVE;
  (left.has('scenarios') ? [] : model.flows).forEach((flow, flowIndex) => {
    const flowKey = `flow-${flowIndex}`;
    const videos = (flow.videos ?? []).map((video, index) =>
      videoHtml(video, `Walkthrough video, every scenario in order (${video.viewportLabel}, ${clock(video.seconds)})`, `Walkthrough video of ${flow.name}`, `${flowKey}-video-${index}`),
    );
    const name = (scenario) => (manyViewports ? `${scenario.title} (${scenario.viewport.name})` : scenario.title);
    const items = flow.scenarios.map((scenario, index) => ({
      id: `${flowKey}-scenario-${index}`,
      title: `${scenario.number}. ${name(scenario)}`,
      passed: scenario.status === 'passed',
    }));
    // Folded to one line each when there are many, so the list can be read at a glance.
    const scenarios = flow.scenarios.map((scenario, index) =>
      scenarioHtml(scenario, { id: items[index].id, title: name(scenario), flowKey, open: !fold || !items[index].passed, shown }),
    );
    const failed = items.filter((item) => !item.passed).length;
    const count =
      `<p class="scenario-meta">${plural(items.length, 'scenario')}${failed ? ` · <span class="bad">${failed} failing</span>` : ''} ` +
      '<button type="button" data-fold="open">Open all</button> <button type="button" data-fold="close">Fold all</button></p>';
    add(flowKey, `Scenarios: ${flow.name}`, videos.join('') + count + scenarios.join(''), {
      // One flow needs no name on a small screen. With several, the name tells them apart.
      short: model.flows.length > 1 ? flow.name : 'Scenarios',
      items,
    });
  });

  const states = stateRows(model).map((row) => [
    escapeHtml(row.screen),
    escapeHtml(row.shown.join(', ') || 'None'),
    row.rest.map((item) => toned(item.status, item.text)).join('; ') || 'None',
  ]);
  add('states', 'States', states.length ? table(['Screen', 'Shown', 'Missing'], states) : '<p>No states were declared.</p>');
  add('assumed', 'Assumed standard behaviour', model.assumed?.length && `<p>${escapeHtml(ASSUMED_INTRO)}</p>${list(model.assumed)}`, { short: 'Assumed' });

  const question = (entry) =>
    `<li>${escapeHtml(entry.question)}${questionDetails(entry).map((line) => `<span class="detail">${escapeHtml(line)}</span>`).join('')}</li>`;
  const questions = model.openQuestions.length ? `<ol class="questions">${model.openQuestions.map(question).join('')}</ol>` : '<p>None.</p>';
  add('questions', 'Open questions', questions, { short: 'Questions', count: model.openQuestions.length });

  // Files, with no links: a page that comes from a ticket has no folder beside it.
  add('files', 'Files', files.length && list(fileLines(files)));

  // The facts of the run, on one line.
  const facts = summaryFacts(model)
    .filter(([label]) => label !== 'Result' && (label !== 'Ticket' || !left.has('ticketLink')))
    .map(([label, value, link]) => {
      const text = escapeHtml(label === 'Run on' ? `Run on ${value}` : value);
      return link ? `<a href="${escapeHtml(link)}">${text}</a>` : text;
    })
    .join(' · ');
  const note = rebuiltNote(model);

  // The numbers a reader wants first, each a link to where it is explained.
  const failing = sections.flatMap((section) => section.items ?? []).find((item) => !item.passed);
  const tiles = [
    [(failing ?? sections.find((section) => section.items))?.id, `${counts.scenariosPassed} of ${counts.scenarios}`, counts.scenarios === 1 ? 'scenario passes' : 'scenarios pass', model.passed ? '' : 'bad'],
    ['requirements', `${counts.requirementsCovered} of ${counts.requirements}`, 'requirements proven', counts.requirementsCovered === counts.requirements ? '' : 'warn'],
    ['states', counts.statesMissing, counts.statesMissing === 1 ? 'state not shown' : 'states not shown', counts.statesMissing ? 'warn' : ''],
    ['questions', counts.openQuestions, counts.openQuestions === 1 ? 'open question' : 'open questions', counts.openQuestions ? 'warn' : ''],
  ]
    .filter(([id]) => id && !left.has(id))
    .map(([id, value, label, tone]) => `<li><a href="#${id}"><strong class="${tone}">${value}</strong>${label}</a></li>`);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Handoff: ${escapeHtml(meta.title)}</title>
<style>${STYLE}</style>
</head>
<body>
${contentsHtml(sections)}
<main>
<header><h1>${escapeHtml(meta.title)}</h1><p class="meta">${facts}</p>${note ? `<p class="note">${escapeHtml(note)}</p>` : ''}<ul class="stats">${tiles.join('')}</ul></header>
${sections.map(({ id, title, body }) => `<section id="${id}"><h2>${escapeHtml(title)}</h2>${body}</section>`).join('\n')}
<footer>${icon}Made with Specsheet.</footer>
</main>
<dialog aria-label="Picture at full size"><form method="dialog"><button>Close</button></form><img alt="" /></dialog>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
