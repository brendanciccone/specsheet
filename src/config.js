import path from 'node:path';
import { openQuestion, readJson, words } from './util.js';

export const CONFIG_FILE = 'specsheet.config.json';
export const REQUIREMENTS_FILE = 'requirements.json';

/** Jira Cloud's fixed limit for one comment or description. */
export const JIRA_COMMENT_LIMIT = 32767;

export const VIDEO_MODES = ['flow', 'scenario', 'none'];

/** chromium is the browser Playwright downloads. chrome and msedge are ones already on the computer. */
export const BROWSERS = ['chromium', 'chrome', 'msedge'];

/**
 * Where the size check starts to recommend splitting the story. Past these, a handoff is
 * slow to read and the flow is hard to follow. It only ever recommends: nothing is blocked.
 */
export const WARN_AT = { scenarios: 12, screens: 8, requirements: 8 };

const WARN_AT_HELP = `${CONFIG_FILE}: "warnAt" takes a number, or "scenarios", "screens" and "requirements" as numbers.`;

/**
 * The parts of a handoff that can be left out. "findings" is the "To be aware of" list,
 * "notes" the decisions under the requirements, and "ticketLink" the ticket line of the
 * summary.
 */
export const SECTIONS = ['findings', 'requirements', 'notes', 'flow', 'scenarios', 'states', 'assumed', 'questions', 'files', 'ticketLink'];

/** Sections of earlier versions. A config that leaves one out still works. */
const PAST_SECTIONS = ['checklist'];

/** Where pictures and videos go in the ticket comment: in their place in the text, in the list of files, or both. */
export const IMAGE_MODES = ['inline', 'attached', 'both'];

/** The kinds of file that can go to the ticket with the comment, as the config names them. */
export const ATTACH_KINDS = { page: 'page', flow: 'flow', screenshots: 'screenshot', videos: 'video', features: 'feature' };

/**
 * What the ticket comment leaves out unless asked. The findings open the handoff page, so
 * the comment does not say them again. The open questions are for the person handing off,
 * who decides whether they go to the ticket: see pageOmit. The ticket's own key has no
 * place in a comment on that ticket.
 */
export const COMMENT_OMIT = ['findings', 'questions', 'ticketLink'];

/**
 * What the handoff page leaves out. The page goes to the ticket with the comment, so open
 * questions kept out of the one are kept out of the other.
 */
export function pageOmit(config) {
  const questions = config.comment?.omit?.includes('questions') ? ['questions'] : [];
  return [...new Set([...(config.omit ?? []), ...questions])];
}

export const DEFAULTS = {
  title: '',
  ticket: null, // { key, url }
  design: null, // { source, label, link, rebuilt }
  baseURL: 'http://localhost:3000',
  webServer: null, // { command, url, cwd }, or a list of them. null: the prototype is started by someone else
  servers: [], // other addresses that must answer before a run, such as a mock backend
  hide: [], // CSS selectors hidden on every page, for dev-only overlays
  omit: [], // sections left out of the page and the comment. See SECTIONS
  comment: null, // { omit, images, attach }. See commentSettings and pageOmit
  viewports: [{ name: 'Desktop', width: 1440, height: 900 }],
  data: 'mock', // 'mock' | 'real'
  format: 'gherkin', // 'gherkin' | 'checklist'
  warnAt: WARN_AT, // a number sets all three
  commentLimit: JIRA_COMMENT_LIMIT,
  videos: 'flow', // 'flow' (one walkthrough per flow) | 'scenario' (one per scenario) | 'none' (nothing is recorded)
  browser: 'chromium', // 'chromium' (Playwright's own download) | 'chrome' | 'msedge' (already installed)
  pace: 700, // shortest pause after each step, in milliseconds. Captions stay longer when they need it
  timeout: 30000,
  expectTimeout: 5000,
};

const SOURCES = {
  'claude-code': 'Claude Code',
  'claude-design': 'Claude Design',
  paper: 'Paper',
  figma: 'Figma',
};

/**
 * What to call where the design was made. Takes the "design" of the config, or a source
 * name alone. A "label" is used as written, and so is a source that is not one of the
 * known ones, so any tool can be named.
 */
export function sourceLabel(design) {
  const source = design && typeof design === 'object' ? design.source : design;
  const label = design && typeof design === 'object' && typeof design.label === 'string' ? design.label.trim() : '';
  return label || (SOURCES[source] ?? source ?? 'Not stated');
}

const list = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string' && item.trim() !== '');

function sectionList(value, key) {
  if (value === undefined || value === null) return null;
  if (!list(value) || value.some((name) => !SECTIONS.includes(name) && !PAST_SECTIONS.includes(name))) {
    throw new Error(`${CONFIG_FILE}: "${key}" is a list of sections to leave out. The sections are ${SECTIONS.join(', ')}.`);
  }
  return [...new Set(value)].filter((name) => SECTIONS.includes(name));
}

/** The "comment" block of the config with every setting filled in. */
export function commentSettings(raw) {
  if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) {
    throw new Error(`${CONFIG_FILE}: "comment" takes "omit", "images" and "attach".`);
  }
  const images = raw?.images ?? 'inline';
  if (!IMAGE_MODES.includes(images)) {
    throw new Error(`${CONFIG_FILE}: "comment.images" must be one of ${IMAGE_MODES.join(', ')}.`);
  }
  const attach = raw?.attach ?? Object.keys(ATTACH_KINDS);
  if (!Array.isArray(attach) || attach.some((name) => !Object.hasOwn(ATTACH_KINDS, name))) {
    throw new Error(`${CONFIG_FILE}: "comment.attach" is a list of the files that go to the ticket: ${Object.keys(ATTACH_KINDS).join(', ')}.`);
  }
  return { omit: sectionList(raw?.omit, 'comment.omit') ?? [...COMMENT_OMIT], images, attach: [...new Set(attach)] };
}

/** The servers a run starts itself, as a list. Empty when the prototype is started elsewhere. */
export function webServers(config) {
  if (!config.webServer) return [];
  return Array.isArray(config.webServer) ? config.webServer : [config.webServer];
}

/** How Playwright starts the chosen browser: its own Chromium, or an installed Chrome or Edge. */
export function launchOptions(browser) {
  return browser && browser !== 'chromium' ? { channel: browser } : {};
}

export function loadConfig(dir) {
  const raw = readJson(path.join(dir, CONFIG_FILE));
  const config = { ...DEFAULTS, ...raw };

  if (!Array.isArray(config.viewports) || config.viewports.length === 0) {
    throw new Error(`${CONFIG_FILE}: "viewports" needs at least one screen size.`);
  }
  for (const viewport of config.viewports) {
    if (!viewport.name || !Number.isInteger(viewport.width) || !Number.isInteger(viewport.height)) {
      throw new Error(`${CONFIG_FILE}: each viewport needs a name, a width and a height.`);
    }
  }
  // No value, or null, means the usual limits.
  config.warnAt ??= WARN_AT;
  if (typeof config.warnAt === 'number') {
    config.warnAt = { scenarios: config.warnAt, screens: config.warnAt, requirements: config.warnAt };
  } else {
    const plain = config.warnAt !== null && typeof config.warnAt === 'object' && !Array.isArray(config.warnAt);
    if (!plain) throw new Error(WARN_AT_HELP);
    config.warnAt = { ...WARN_AT, ...config.warnAt };
  }
  for (const [key, value] of Object.entries(config.warnAt)) {
    if (!Object.hasOwn(WARN_AT, key) || !Number.isFinite(value) || value < 1) throw new Error(WARN_AT_HELP);
  }
  if (!['mock', 'real'].includes(config.data)) {
    throw new Error(`${CONFIG_FILE}: "data" must be "mock" or "real".`);
  }
  if (!['gherkin', 'checklist'].includes(config.format)) {
    throw new Error(`${CONFIG_FILE}: "format" must be "gherkin" or "checklist".`);
  }
  if (!VIDEO_MODES.includes(config.videos)) {
    throw new Error(`${CONFIG_FILE}: "videos" must be one of ${VIDEO_MODES.join(', ')}.`);
  }
  if (!BROWSERS.includes(config.browser)) {
    throw new Error(`${CONFIG_FILE}: "browser" must be one of ${BROWSERS.join(', ')}.`);
  }
  for (const server of webServers(config)) {
    if (!server || typeof server !== 'object' || typeof server.command !== 'string' || !server.command.trim()) {
      throw new Error(`${CONFIG_FILE}: "webServer" needs a "command" for each server it starts, or null when the prototype is started elsewhere.`);
    }
  }
  config.servers ??= [];
  if (!list(config.servers) || config.servers.some((address) => !/^https?:\/\//.test(address) || !URL.canParse(address))) {
    throw new Error(`${CONFIG_FILE}: "servers" is a list of full addresses, for example ["http://localhost:4000"].`);
  }
  config.hide ??= [];
  if (!list(config.hide)) {
    throw new Error(`${CONFIG_FILE}: "hide" is a list of CSS selectors, for example [".tsqd-open-btn-container"].`);
  }
  config.omit = sectionList(config.omit, 'omit') ?? [];
  config.comment = commentSettings(config.comment);
  return config;
}

/**
 * requirements.json:
 * { "requirements": [{ "id": "R1", "text": "...", "source": "stated" | "inferred", "note": "A decision made here" }],
 *   "openQuestions": [{ "question": "...?", "who": "Who can answer", "default": "What is built if nobody does" }],
 *   "assumed": ["Standard behaviour that is relied on and not written as a scenario"] }
 * An open question can also be a plain line of text.
 */
export function loadRequirements(dir) {
  const raw = readJson(path.join(dir, REQUIREMENTS_FILE), { requirements: [], openQuestions: [], assumed: [] });
  const requirements = (raw.requirements ?? []).map((item, index) => {
    if (!item.id || !item.text) {
      throw new Error(`${REQUIREMENTS_FILE}: requirement ${index + 1} needs an "id" and a "text".`);
    }
    const source = item.source ?? 'stated';
    if (!['stated', 'inferred'].includes(source)) {
      throw new Error(`${REQUIREMENTS_FILE}: ${item.id} has source "${source}". Use "stated" or "inferred".`);
    }
    return { id: String(item.id), text: String(item.text), source, note: words(item.note) };
  });
  // An entry with no question text is kept: `specsheet check` says so, and the handoff
  // leaves it out. It is not worth stopping a run for.
  return {
    requirements,
    openQuestions: (raw.openQuestions ?? []).map(openQuestion),
    assumed: (raw.assumed ?? []).map(String),
  };
}
