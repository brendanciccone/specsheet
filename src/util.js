import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const KEYWORDS = ['Given', 'When', 'Then', 'And', 'But'];

/** "Given I am on the Help page" -> "Given". Steps without a keyword count as "And". */
export function keywordOf(title) {
  const first = String(title).trim().split(/\s+/)[0] ?? '';
  const match = KEYWORDS.find((k) => k.toLowerCase() === first.toLowerCase());
  return match ?? 'And';
}

/** "When I send the form" -> "I send the form". */
export function stripKeyword(title) {
  const text = String(title).trim();
  const first = text.split(/\s+/)[0] ?? '';
  return KEYWORDS.some((k) => k.toLowerCase() === first.toLowerCase())
    ? text.slice(first.length).trim()
    : text;
}

/** Given/When/Then for a step, resolving And/But to the keyword they continue. */
export function resolveKeywords(titles) {
  let current = 'Given';
  return titles.map((title) => {
    const keyword = keywordOf(title);
    if (keyword !== 'And' && keyword !== 'But') current = keyword;
    return current;
  });
}

/** Eight hex characters that stay the same for the same text, to tell names apart. */
export function fingerprint(text) {
  return createHash('sha256').update(String(text).normalize('NFC')).digest('hex').slice(0, 8);
}

const SLUG_BYTES = 60;

/**
 * A name for a file: "Contact form" -> "contact-form". Letters in any script are kept, so
 * "Оплата" stays "оплата" instead of disappearing. A name that is cut to fit, or that has
 * no letters or digits at all, ends in a fingerprint of the whole name, so two such names
 * never share a file. The result is at most 60 bytes, which keeps a file name made of
 * three of them under the 255-byte limit of common file systems.
 */
export function slug(text) {
  const source = String(text).normalize('NFC');
  const full = source.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  if (full && Buffer.byteLength(full) <= SLUG_BYTES) return full;
  const suffix = `-${fingerprint(source)}`;
  let kept = '';
  for (const character of full) {
    if (Buffer.byteLength(kept + character) > SLUG_BYTES - suffix.length) break;
    kept += character;
  }
  return `${kept.replace(/-+$/, '') || 'item'}${suffix}`;
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** Escape the characters that would change meaning inside a Markdown table cell or line. */
export function escapeMarkdown(text) {
  return String(text ?? '').replace(/([|\\`*_])/g, '\\$1').replace(/\n/g, ' ');
}

export function readJson(file, fallback = undefined) {
  if (!fs.existsSync(file)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing file: ${file}`);
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${file}: ${error.message}`);
  }
}

export function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** "Desktop, 1440 × 900" */
export function viewportLabel(viewport) {
  if (!viewport) return '';
  return `${viewport.name}, ${viewport.width} × ${viewport.height}`;
}

// What Playwright's call log says an action was waiting for, and what was in its way. Only
// lines of these two kinds are ever repeated: the log also has the headers of a request and
// the text typed into a field, passwords included.
const TARGET = /^(?:waiting for|navigating to) /;
const TROUBLE =
  /^(?:element (?:is not|is outside|was detached)|did not find some options|option being selected is not|performing \w+ action$|waiting for (?:scheduled navigations|.*navigation to finish))|intercepts pointer events$/;

/**
 * What an action was waiting for when it was cut short, from Playwright's call log: the
 * control it looked for, and the last thing that was wrong with it. Only the log says so.
 * The rest of it is the same few lines again for every try.
 */
function waitedFor(log) {
  const lines = log.split('\n').map((line) => line.replace(/^\s*(?:- )?(?:\d+ × )?/, '').trim());
  const target = lines.find((line) => TARGET.test(line));
  // What was wrong before a new page opened no longer is.
  const since = lines.slice(lines.findLastIndex((line) => line.startsWith('navigated to')) + 1);
  const trouble = since.findLast((line) => TROUBLE.test(line));
  const missing = /^waiting for (?:getBy|locator\()/.test(target ?? '') && !since.some((line) => line.startsWith('locator resolved to'));
  return [target, trouble ?? (missing ? 'element not found' : null)].filter(Boolean);
}

// Long enough for the lines of a comparison that say what the page really showed.
const ERROR_LINES = 24;

// An action that was still waiting when its own time was up, or the scenario's.
const CUT_SHORT = /timeout (?:of )?\d+ms exceeded|: Test ended\./i;

/**
 * An error message without terminal colour codes and Playwright's call log. An action that
 * was cut short keeps the part of the log that says what it was waiting for. A check says so
 * by itself.
 */
export function cleanError(message) {
  if (!message) return null;
  // eslint-disable-next-line no-control-regex
  let [head, log = ''] = String(message).replace(/\u001b\[[0-9;]*m/g, '').split(/\n(?:Call log:|=+ logs =+)/);
  const cut = CUT_SHORT.test(head);
  // What the browser wrote about itself. It says why a browser did not start, and nothing here.
  if (cut) head = head.split('\nBrowser logs:')[0];
  const lines = head.split('\n').map((line) => line.trimEnd()).filter((line) => line.trim());
  if (cut && !/^Locator:/m.test(head)) lines.push(...waitedFor(log).filter((line) => !head.includes(line)));
  if (lines.length > ERROR_LINES) lines.splice(ERROR_LINES, Infinity, `(${lines.length - ERROR_LINES} more lines)`);
  return lines.join('\n').trim();
}

/** Seconds as minutes and seconds, for example 1:05. */
export function clock(seconds) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** A piece of text with the space around it taken off, or null when there is none. */
export function words(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * An open question as the outputs use it. requirements.json gives either a line of text,
 * or the question with who can answer it and what is built if nobody does.
 */
export function openQuestion(item) {
  if (item && typeof item === 'object') {
    return { question: words(item.question) ?? '', who: words(item.who), default: words(item.default) };
  }
  return { question: String(item ?? '').trim(), who: null, default: null };
}
