import assert from 'node:assert/strict';
import { test } from 'node:test';
import { featureText, gherkinLine } from '../src/build/gherkin.js';
import { buildGraph, layoutGraph, renderFlowSvg, textWidth } from '../src/build/graph.js';
import { commentSections, splitComment } from '../src/build/markdown.js';
import { buildModel, formatFindings } from '../src/build/model.js';
import { keywordOf, resolveKeywords, stripKeyword } from '../src/util.js';

const viewport = { name: 'Desktop', width: 1440, height: 900 };
const config = { title: 'Pay by card', ticket: { key: 'SHOP-7', url: null }, design: { source: 'figma', link: 'https://example.com/file', rebuilt: true }, data: 'mock', format: 'gherkin', viewports: [viewport] };

const step = (title, screen, state, extra = {}) => ({ title, screen, state, status: 'passed', checks: 1, error: null, screenshot: null, ...extra });
const scenario = (title, covers, steps, status = 'passed') => ({
  title,
  flow: 'Checkout',
  declaredStates: { 'checkout/payment': ['ready', 'submitting', 'declined'], 'checkout/done': ['loaded'] },
  notApplicable: {},
  covers,
  viewport,
  status,
  durationMs: 1000,
  error: null,
  video: null,
  steps: steps.map((item, index) => ({ index, ...item })),
});

function results() {
  return {
    finishedAt: '2026-11-15T12:00:00.000Z',
    errors: [],
    scenarios: [
      scenario('Payment succeeds', ['R1'], [
        step('Given I am on the payment step', 'checkout/payment', 'ready'),
        step('When I pay with a valid card', 'checkout/done', 'loaded', { checks: 0 }),
        step('Then I see my order confirmation', 'checkout/done', 'loaded'),
      ]),
      scenario('Card is declined', ['R2', 'R9'], [
        step('Given I am on the payment step', 'checkout/payment', 'ready'),
        step('When I pay with a card the bank declines', 'checkout/payment', 'declined', { checks: 0 }),
        step('Then I see why it failed', 'checkout/payment', 'declined', { status: 'failed', error: 'Expected: visible\nReceived: hidden' }),
      ], 'failed'),
      scenario('Receipt is offered', ['R1'], [
        step('Given I have paid', 'checkout/done', 'loaded'),
        step('Then I can download a receipt', 'checkout/done', 'loaded', { checks: 0 }),
      ]),
    ],
  };
}

const requirements = [
  { id: 'R1', text: 'Pay by card', source: 'stated' },
  { id: 'R2', text: 'Show a clear error when a card is declined', source: 'stated' },
  { id: 'R3', text: 'Email a receipt', source: 'inferred' },
];

const staticFlows = [
  {
    name: 'Checkout',
    states: {},
    scenarios: [
      {
        title: 'Card is declined',
        covers: ['R2'],
        steps: [
          { title: 'Given I am on the payment step', screen: 'checkout/payment', state: 'ready' },
          { title: 'When I pay with a card the bank declines', screen: 'checkout/payment', state: 'declined' },
          { title: 'Then I see why it failed', screen: 'checkout/payment', state: 'declined' },
          { title: 'And I can try another card', screen: 'checkout/payment', state: 'declined' },
        ],
      },
    ],
  },
];

const model = () => buildModel({ results: results(), config, requirements, openQuestions: ['Is a receipt needed?'], staticFlows });

test('step keywords', () => {
  assert.equal(keywordOf('Given I am here'), 'Given');
  assert.equal(keywordOf('then it works'), 'Then');
  assert.equal(keywordOf('I do a thing'), 'And');
  assert.equal(stripKeyword('When I send the form'), 'I send the form');
  assert.deepEqual(resolveKeywords(['Given a', 'And b', 'When c', 'Then d', 'But e']), ['Given', 'Given', 'When', 'Then', 'Then']);
  assert.equal(gherkinLine('I do a thing'), 'And I do a thing');
});

test('requirements are covered, failing or not covered', () => {
  const status = Object.fromEntries(model().requirements.map((item) => [item.id, item.status]));
  assert.deepEqual(status, { R1: 'covered', R2: 'failing', R3: 'not-covered' });
});

test('findings: failed steps, unverified Then steps, missing states, unknown ids', () => {
  const { findings } = model();
  assert.equal(findings.failedSteps.length, 1);
  assert.equal(findings.failedSteps[0].step, 'Then I see why it failed');
  assert.deepEqual(findings.unverified.map((item) => item.step), ['Then I can download a receipt']);
  assert.deepEqual(findings.missingStates.map((item) => item.state), ['submitting']);
  assert.deepEqual(findings.uncovered, ['R3']);
  assert.deepEqual(findings.unknownIds, [{ scenario: 'Card is declined', id: 'R9' }]);

  const text = formatFindings(model());
  assert.match(text, /2 of 3 scenarios passed/);
  assert.match(text, /States never reached/);
});

test('a state only counts as shown when the steps that land on it pass', () => {
  const states = Object.fromEntries(
    model().flows[0].screens.flatMap((screen) => screen.states.map((state) => [`${screen.name}/${state.name}`, state.status])),
  );
  assert.deepEqual(states, {
    'checkout/payment/ready': 'reached',
    'checkout/payment/submitting': 'missing',
    'checkout/payment/declined': 'failing',
    'checkout/done/loaded': 'reached',
  });
});

test('steps that never ran after a failure are added from the source text', () => {
  const declined = model().flows[0].scenarios[1];
  assert.deepEqual(declined.steps.map((item) => item.status), ['passed', 'passed', 'failed', 'not-run']);
  assert.equal(declined.steps[3].title, 'And I can try another card');
});

test('the steps listed as not run are those after the last one that ran', () => {
  const [open, menu, choose, see, close] = ['Given I am on the payment step', 'When I open the menu', 'And I choose a card', 'Then I see it', 'And I close the menu'];
  const inSource = (titles) => [{ name: 'Checkout', states: {}, scenarios: [{ title: 'Pay', covers: [], steps: titles.map((title) => ({ title, screen: 'checkout/payment', state: 'ready' })) }] }];
  const run = (ran, status, source = [open, menu, choose, see]) => {
    const steps = ran.map((title, index) => step(title, 'checkout/payment', `state-${index}`, status === 'failed' && index === ran.length - 1 ? { status: 'failed', error: 'Expected: visible' } : {}));
    return buildModel({ results: { ...results(), scenarios: [scenario('Pay', [], steps, status)] }, config, requirements: [], staticFlows: inSource(source) });
  };
  const neverRan = (...args) => run(...args).flows[0].scenarios[0].steps.filter((item) => item.status === 'not-run').map((item) => item.title);

  // Only the phone has a menu to open. The desktop passes with one step fewer, and no step twice.
  const desktop = run([open, choose, see], 'passed');
  assert.deepEqual(desktop.flows[0].scenarios[0].steps.map((item) => item.title), [open, choose, see]);
  assert.equal(desktop.counts.stepsNotRun, 0);
  assert.equal(buildGraph(desktop.flows[0]).mainPath.length, 3, 'a scenario that ran to its end is a path to follow');
  // What only the phone does at the end stays in the scenario's text, which is that of the first size.
  assert.deepEqual(neverRan([open, choose, see], 'passed', [open, menu, choose, see, close]), [close]);
  // So does a scenario for the phone alone. The desktop leaves it at once, and that is no fault.
  assert.deepEqual(neverRan([], 'passed'), [open, menu, choose, see]);
  assert.doesNotMatch(formatFindings(run([], 'passed')), /could not start/);

  // One that fails goes on in the source from the step it stopped at, not from as many steps down.
  assert.deepEqual(neverRan([open, choose], 'failed'), [see]);
  assert.deepEqual(neverRan([open, menu], 'failed'), [choose, see]);
  assert.deepEqual(neverRan([], 'failed'), [open, menu, choose, see]);
  // The same words twice are two steps, also when one between them is not taken.
  assert.deepEqual(neverRan([open, choose, menu, choose], 'failed', [open, choose, menu, choose, see]), [see]);
  assert.deepEqual(neverRan([open, choose, choose], 'failed', [open, choose, menu, choose, see]), [see]);
  // A title put together while it runs is not in the source in those words. It counts as the next step there.
  assert.deepEqual(neverRan([open, menu, 'And I choose card 2'], 'failed', [open, menu, 'And I choose card ${number}', see]), [see]);
  assert.deepEqual(neverRan([open, 'And I choose card 2', see], 'failed', [open, menu, choose, 'And I choose card ${number}', see, close]), [close]);
  // One from a function above the flow is not there at all, and one from a function below stands
  // last. The steps after it are found in their place all the same, also when they come twice.
  const twice = [choose, see, menu, close, choose, see];
  assert.deepEqual(neverRan([open, choose, see], 'failed', twice), [menu, close, choose, see]);
  assert.deepEqual(neverRan([open, choose, see], 'failed', [...twice, open]), [menu, close, choose, see]);
  // A loop goes round, and what comes after it is still to come.
  assert.deepEqual(neverRan([open, choose, choose, choose], 'failed', [open, choose, see, close]), [see, close]);
  // One that passed lists no more than its number of steps leaves over.
  assert.deepEqual(neverRan([open, menu, choose], 'passed', [menu, choose, close]), []);
  // A step from a function can stand before one that ran earlier. What ran is not listed again.
  assert.deepEqual(neverRan([open, see], 'failed', [see, open, menu, choose]), [menu, choose]);
  assert.deepEqual(neverRan([choose, open], 'failed', [open, menu, choose, choose]), [menu, choose]);
  assert.deepEqual(neverRan([open, menu, choose, see], 'passed', [menu, choose, close, see, open]), []);
});

test('feature file has tags, scenarios and steps', () => {
  const text = featureText(model().flows[0], { title: 'Pay by card', ticketKey: 'SHOP-7' });
  assert.match(text, /^Feature: Checkout\n {2}SHOP-7: Pay by card\n/);
  assert.match(text, /@R2 @R9\n {2}Scenario: Card is declined\n {4}Given I am on the payment step/);
  assert.match(text, /And I can try another card/);
});

test('user flow: one node per screen and state, one arrow per action', () => {
  const graph = buildGraph(model().flows[0], 'Desktop');
  assert.deepEqual(graph.starts, ['checkout/payment/ready', 'checkout/done/loaded']);
  assert.deepEqual(
    graph.edges.map((edge) => [edge.from, edge.to, edge.label, edge.main]),
    [['checkout/payment/ready', 'checkout/done/loaded', 'I pay with a valid card', true]],
  );
  const missing = graph.nodes.filter((node) => node.missing).map((node) => node.id);
  assert.deepEqual(missing.sort(), ['checkout/payment/declined', 'checkout/payment/submitting']);

  const layout = layoutGraph(graph);
  for (const node of graph.nodes) assert.ok(layout.positions.has(node.id));
  const svg = renderFlowSvg(model());
  assert.match(svg, /^<svg /);
  // A label wraps onto lines, so read its lines back together.
  const words = [...svg.matchAll(/class="edge-label">([^<]*)</g)].map((match) => match[1]).join(' ');
  assert.match(words, /I pay with a valid card/);
});

// A flow with branches inside a screen, a way back, and a change nobody asked for.
function branching() {
  const run = (title, steps) => scenario(title, [], steps.map(([text, screen, state]) => step(text, screen, state)));
  const cart = ['Given I have items in my cart', 'cart', 'ready'];
  const toPay = ['When I check out', 'pay', 'ready'];
  const raw = {
    finishedAt: '2026-11-15T12:00:00.000Z',
    errors: [],
    scenarios: [
      run('Order is placed', [cart, toPay, ['When I pay with a valid card', 'pay', 'sending'], ['Then I see my order number', 'done', 'ready']]),
      run('Card is declined', [cart, toPay, ['When I pay with a bad card', 'pay', 'declined'], ['When I try again', 'pay', 'ready']]),
      run('Back to the cart', [cart, toPay, ['When I go back', 'cart', 'ready']]),
      run('Promo code', [cart, ['When I apply a code', 'cart', 'promo'], ['When I skip to the end', 'done', 'ready']]),
    ].map((item) => ({ ...item, declaredStates: {} })),
  };
  return buildModel({ results: raw, config, requirements: [], openQuestions: [] }).flows[0];
}

test('user flow: a change with no new action is labelled as automatic, not with the last action', () => {
  const graph = buildGraph(branching(), 'Desktop');
  const labels = Object.fromEntries(graph.edges.map((edge) => [`${edge.from} > ${edge.to}`, edge.label]));
  assert.equal(labels['pay/ready > pay/sending'], 'I pay with a valid card');
  assert.equal(labels['pay/sending > done/ready'], 'Automatically');
});

test('user flow: the main path is the scenario that goes through the most screens', () => {
  const graph = buildGraph(branching(), 'Desktop');
  assert.deepEqual(graph.mainPath, ['cart/ready', 'pay/ready', 'pay/sending', 'done/ready']);
  assert.deepEqual(graph.edges.filter((edge) => edge.main).map((edge) => edge.label), ['I check out', 'I pay with a valid card', 'Automatically']);
});

test('user flow: one lane per screen, states branch to the right, and nothing is drawn backwards', () => {
  const graph = buildGraph(branching(), 'Desktop');
  const layout = layoutGraph(graph);
  assert.deepEqual(layout.bands.map((band) => band.screen), ['cart', 'pay', 'done']);

  const at = (id) => layout.positions.get(id);
  // States of one screen share a lane. A state reached from another sits to its right, level with it.
  assert.equal(at('pay/sending').lane, at('pay/ready').lane);
  assert.ok(at('pay/sending').x >= at('pay/ready').x + layout.boxWidth && at('pay/sending').y === at('pay/ready').y);
  // A second state reached from it sits below the first, in the same column.
  assert.equal(at('pay/declined').x, at('pay/sending').x);
  assert.ok(at('pay/declined').y > at('pay/sending').y, 'the main path comes first');
  // The arrow on to the next screen has a row above the state beside it, so it crosses nothing.
  const exit = layout.forward.find((pair) => pair.from === 'cart/ready').exit;
  assert.ok(exit.y < at('cart/promo').y && at('cart/promo').x > at('cart/ready').x);
  assert.deepEqual(layout.tree.map((pair) => `${pair.from} > ${pair.to}`).sort(), ['cart/ready > cart/promo', 'pay/ready > pay/declined', 'pay/ready > pay/sending']);

  // Arrows between lanes only go forward. One that passes over a screen is routed above it.
  for (const pair of layout.forward) assert.ok(at(pair.to).lane > at(pair.from).lane);
  assert.deepEqual(layout.skips.map((pair) => `${pair.from} > ${pair.to}`), ['cart/promo > done/ready']);

  // Going back is text under the state it starts from.
  assert.deepEqual(layout.chips.get('pay/declined'), [['↩ I try again → ready']]);
  assert.deepEqual(layout.chips.get('pay/ready'), [['↩ I go back → cart · ready']]);
  const svg = renderFlowSvg({ meta: { title: 'T', viewports: [viewport] }, flows: [branching()] });
  assert.match(svg, /I go back → cart · ready/);
});

test('user flow: a decision is drawn once, with a branch per answer', () => {
  const ask = (answer) => ({ decision: 'Does the bank accept the card?', answer });
  const raw = {
    finishedAt: '2026-11-15T12:00:00.000Z',
    errors: [],
    scenarios: [
      scenario('Paid', [], [step('Given I am paying', 'pay', 'ready'), step('When I pay with a valid card', 'done', 'ready', ask('Yes'))]),
      scenario('Declined', [], [step('Given I am paying', 'pay', 'ready'), step('When I pay with a bad card', 'pay', 'declined', ask('No'))]),
      scenario('Cancelled', [], [step('Given I am paying', 'pay', 'ready'), step('When I open help', 'pay', 'help'), step('When I close it', 'pay', 'ready', ask('Closed'))]),
    ].map((item) => ({ ...item, declaredStates: {} })),
  };
  const flow = buildModel({ results: raw, config, requirements: [], openQuestions: [] }).flows[0];
  const graph = buildGraph(flow, 'Desktop');
  assert.deepEqual(graph.edges.find((edge) => edge.to === 'pay/declined').decision, { question: 'Does the bank accept the card?', answer: 'No' });

  const layout = layoutGraph(graph, viewport);
  assert.equal(layout.decisions.length, 2);
  const bank = layout.decisions.find((decision) => decision.from === 'pay/ready');
  assert.deepEqual(bank.branches.map((branch) => [branch.answer, branch.kind]), [['Yes', 'forward'], ['No', 'state']]);
  // The question sits below the state it is asked on, and above the state an answer leads to.
  assert.ok(bank.y > layout.positions.get('pay/ready').y && bank.y < layout.positions.get('pay/declined').y);
  // An answer that goes back is text, like any other way back.
  assert.deepEqual(layout.decisions.find((decision) => decision.from === 'pay/help').branches.map((branch) => [branch.answer, branch.kind, branch.back]), [['Closed', 'back', '↩ ready']]);

  const svg = renderFlowSvg({ meta: { title: 'T', viewports: [viewport] }, flows: [flow] });
  assert.equal((svg.match(/class="decision-text">Does the bank accept the card\?</g) ?? []).length, 2);
  assert.match(svg, />No</);
  // Yes is green, No is red, and any other answer is bold on a neutral box.
  const boxOf = (answer) => new RegExp(`class="edge-label-box answer-(\\w+)"/><text[^>]*class="edge-label answer-text-(\\w+)">${answer}<`).exec(svg)?.slice(1);
  assert.deepEqual(boxOf('Yes'), ['yes', 'yes']);
  assert.deepEqual(boxOf('No'), ['no', 'no']);
  assert.deepEqual(boxOf('Closed'), ['other', 'other']);
  assert.match(svg, /\.answer-text-other \{[^}]*font-weight: 600/);
});

test('user flow: answers that lead to the same state share one branch, and none is lost', () => {
  const ask = (answer) => ({ decision: 'How do they pay?', answer });
  const run = (title, steps, status = 'passed') => ({ ...scenario(title, [], steps, status), declaredStates: {} });
  const raw = {
    finishedAt: '2026-11-15T12:00:00.000Z',
    errors: [],
    scenarios: [
      run('Card', [step('Given I am paying', 'pay', 'ready'), step('When I pay by card', 'done', 'ready', ask('Card'))]),
      run('Cash', [step('Given I am paying', 'pay', 'ready'), step('When I pay in cash', 'done', 'ready', ask('Cash'))]),
      // The same action and the same end, answered differently, is still two answers.
      run('Voucher', [step('Given I am paying', 'pay', 'ready'), step('When I pay by card', 'done', 'ready', ask('Voucher'))]),
    ],
  };
  const flow = buildModel({ results: raw, config, requirements: [], openQuestions: [] }).flows[0];
  const graph = buildGraph(flow, 'Desktop');
  assert.deepEqual(graph.edges.map((edge) => edge.decision.answer), ['Card', 'Cash', 'Voucher']);
  const [decision] = layoutGraph(graph, viewport).decisions;
  assert.deepEqual(decision.branches.map((branch) => branch.answer), ['Card / Cash / Voucher']);
});

test('user flow: an arrow that is not drawn says whether it goes back or further down', () => {
  const run = (title, steps) => ({ ...scenario(title, [], steps.map(([text, screen, state]) => step(text, screen, state))), declaredStates: {} });
  const raw = {
    finishedAt: '2026-11-15T12:00:00.000Z',
    errors: [],
    scenarios: [
      run('Step by step', [['Given I start', 'form', 'a'], ['When I fill it in', 'form', 'b'], ['When I confirm', 'form', 'c']]),
      run('Straight there', [['Given I start', 'form', 'a'], ['When I skip ahead', 'form', 'c'], ['When I start again', 'form', 'a']]),
    ],
  };
  const flow = buildModel({ results: raw, config, requirements: [], openQuestions: [] }).flows[0];
  const layout = layoutGraph(buildGraph(flow, 'Desktop'), viewport);
  // c is drawn below b, so b leads down to it. From c, a is back up.
  assert.deepEqual(layout.chips.get('form/b'), [['↳ I confirm → c']]);
  assert.deepEqual(layout.chips.get('form/c'), [['↩ I start again → a']]);
});

test('user flow: a failing scenario is not the main path, and a deep question fits its lane', () => {
  const run = (title, steps, status = 'passed') => ({ ...scenario(title, [], steps, status), declaredStates: {} });
  const ask = (answer) => ({ decision: 'Is the very long question that needs the whole width answered here?', answer });
  const raw = {
    finishedAt: '2026-11-15T12:00:00.000Z',
    errors: [],
    scenarios: [
      // Every step passes, but the scenario failed after its last step.
      run('Long but broken', [step('Given I start', 'one', 'a'), step('When I go on', 'two', 'a'), step('When I go further', 'three', 'a')], 'failed'),
      run('Short and fine', [step('Given I start', 'one', 'a'), step('When I open it', 'one', 'b'), step('When I open more', 'one', 'c'), step('When I choose', 'one', 'd', ask('Yes'))]),
    ],
  };
  const flow = buildModel({ results: raw, config, requirements: [], openQuestions: [] }).flows[0];
  const graph = buildGraph(flow, 'Desktop');
  assert.deepEqual(graph.mainPath, ['one/a', 'one/b', 'one/c', 'one/d']);

  const layout = layoutGraph(graph, viewport);
  const [decision] = layout.decisions;
  const lane = layout.bands.find((band) => band.screen === 'one');
  const widest = Math.max(...decision.lines.map((line) => textWidth(line, 15, true)));
  assert.ok(decision.x + 25 + widest <= lane.x + lane.width, 'the question ends inside its lane');
});

test('a requirement links to the scenario that proves it, in the right flow', async () => {
  const { renderPage } = await import('../src/build/page.js');
  const inFlow = (flow, covers) => ({ ...scenario('Submit <b>', covers, [step('Given I start', flow, 'ready')]), flow, declaredStates: {} });
  const raw = { finishedAt: '2026-11-15T12:00:00.000Z', errors: [], scenarios: [inFlow('Sign up', ['R<1>']), inFlow('Sign in', ['R2'])] };
  const built = buildModel({ results: raw, config, requirements: [{ id: 'R2', text: 'Sign in', source: 'stated' }], openQuestions: [] });
  assert.deepEqual(built.requirements[0].proof, [{ flow: 'Sign in', title: 'Submit <b>', label: 'Scenario 1: Submit <b>' }]);
  const html = renderPage(built, { flowImage: null });
  assert.match(html, /<td><a href="#flow-1-scenario-0">Scenario 1: Submit &lt;b&gt;<\/a><\/td>/);
  // The ids a scenario covers are text, not markup.
  assert.match(html, /<span class="scenario-brief">R&lt;1&gt; · /);
  // With the scenarios left out of the page, there is nothing to link to.
  built.meta.omit = ['scenarios'];
  const short = renderPage(built, { flowImage: null });
  assert.match(short, /<td>Scenario 1: Submit &lt;b&gt;<\/td>/);
  assert.doesNotMatch(short, /href="#flow-/);
});

test('user flow: an action with no words still draws, and screens outrank states for the main path', () => {
  const run = (title, steps) => ({ ...scenario(title, [], steps.map(([text, screen, state]) => step(text, screen, state))), declaredStates: {} });
  const many = Array.from({ length: 6 }, (_, index) => ['When I go on', 'one', `s${index}`]);
  const raw = {
    finishedAt: '2026-11-15T12:00:00.000Z',
    errors: [],
    scenarios: [run('Many states', [['Given I start', 'one', 'a'], ...many]), run('Two screens', [['Given I start', 'one', 'a'], ['When', 'two', 'a']])],
  };
  const flow = buildModel({ results: raw, config, requirements: [], openQuestions: [] }).flows[0];
  const graph = buildGraph(flow, 'Desktop');
  assert.deepEqual(graph.mainPath, ['one/a', 'two/a']);
  assert.ok(graph.edges.every((edge) => edge.label.trim() !== ''));
  const svg = renderFlowSvg({ meta: { title: 'T', viewports: [viewport] }, flows: [flow] });
  assert.doesNotMatch(svg, /NaN|Infinity/);
});

test('user flow: a preview has the shape of its own screenshot', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specsheet-shape-'));
  try {
    // Only the size in a PNG's header is read, so a header is enough.
    const png = (name, width, height) => {
      const head = Buffer.alloc(24);
      head.write('\x89PNG\r\n\x1a\n', 0, 'latin1');
      head.writeUInt32BE(13, 8);
      head.write('IHDR', 12, 'ascii');
      head.writeUInt32BE(width, 16);
      head.writeUInt32BE(height, 20);
      const file = path.join(dir, name);
      fs.writeFileSync(file, head);
      return file;
    };
    const graph = buildGraph(branching(), 'Desktop');
    const node = (id) => graph.nodes.find((item) => item.id === id);
    node('cart/ready').shot = png('page.png', 1440, 900);
    node('pay/ready').shot = png('dialog.png', 1440, 480);
    node('done/ready').shot = png('long.png', 1440, 6000);

    const desktop = layoutGraph(graph, { width: 1440, height: 900 });
    const size = (id) => desktop.sizes.get(id);
    assert.equal(desktop.boxWidth, 250);
    assert.equal(size('cart/ready').thumb, Math.round((230 * 900) / 1440));
    assert.ok(size('pay/ready').thumb < size('cart/ready').thumb, 'a short screenshot gets a short box');
    assert.equal(size('done/ready').thumb, 276, 'a very long page stops at a limit');
    assert.equal(size('done/ready').cut, true);
    assert.equal(size('cart/ready').cut, false);
    // No screenshot: the proportions of the screen size.
    assert.equal(size('cart/promo').thumb, size('cart/ready').thumb);
    // A state below another starts below it.
    assert.ok(desktop.positions.get('pay/declined').y >= desktop.positions.get('pay/sending').y + size('pay/sending').height);

    const phone = layoutGraph(graph, { width: 390, height: 844 });
    assert.equal(phone.boxWidth, 190, 'a phone screen gets a narrower box');
    assert.ok(phone.sizes.get('cart/promo').thumb > 300, 'and a taller one');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('user flow: the words of a label are centred in a box that fits them', () => {
  assert.ok(textWidth('Will it fit', 14) < textWidth('WILL IT FIT', 14), 'capitals are wider');
  assert.ok(textWidth('illicit', 14) < textWidth('mammoth', 14), 'narrow letters are narrower');
  assert.ok(textWidth('Yes', 14, true) > textWidth('Yes', 14), 'bold is wider');

  const svg = renderFlowSvg({ meta: { title: 'T', viewports: [viewport] }, flows: [branching()] });
  const labels = [...svg.matchAll(/<g class="flow-label" data-pad="(\d+)"[^>]*><rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"[^>]*\/>(.*?)<\/g>/g)];
  assert.ok(labels.length >= 5);
  for (const [, pad, x, width, inside] of labels) {
    const lines = [...inside.matchAll(/<text x="([\d.]+)"[^>]*text-anchor="middle"[^>]*>([^<]*)<\/text>/g)];
    assert.ok(lines.length >= 1);
    for (const [, textX, words] of lines) {
      assert.ok(Math.abs(Number(textX) - (Number(x) + Number(width) / 2)) < 0.01, `"${words}" sits in the middle of its box`);
      assert.ok(textWidth(words, 14) + 2 * Number(pad) <= Number(width) + 1, `"${words}" fits its box with room either side`);
    }
  }
});

test('user flow: each flow gets its own drawing', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specsheet-flows-'));
  try {
    // The smallest PNG there is, so each flow has a picture and so a clip path.
    const shot = path.join(dir, 'shot.png');
    fs.writeFileSync(shot, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
    const withShot = (name) => {
      const flow = { ...branching(), name };
      const state = flow.screens[0].states[0];
      state.shots = [{ file: shot, viewport, verified: true }];
      return flow;
    };
    const svg = renderFlowSvg({ meta: { title: 'T', viewports: [viewport] }, flows: [withShot('Checkout'), withShot('Returns')] });
    assert.match(svg, /class="flow-name">Checkout</);
    assert.match(svg, /class="flow-name">Returns</);
    const ids = svg.match(/clipPath id="[^"]+"/g) ?? [];
    assert.equal(ids.length, 2, 'one preview in each flow');
    assert.equal(new Set(ids).size, ids.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the page folds passing scenarios once there are many, and lists them in the contents', async () => {
  const { FOLD_ABOVE, renderPage } = await import('../src/build/page.js');
  const few = renderPage(model(), { flowImage: null });
  assert.equal((few.match(/<details open>/g) ?? []).length, 3, 'a short page shows every scenario');
  assert.match(few, /<nav class="toc no-copy"/);
  assert.match(few, /<a href="#flow-0-scenario-1"><span class="mark bad"/);
  assert.match(few, /<td><a href="#flow-0-scenario-0">Scenario 1: Payment succeeds<\/a>/);
  assert.match(few, /<h3><span class="scenario-number">2\.<\/span> Card is declined<\/h3>/);

  const raw = results();
  for (let index = 0; index < FOLD_ABOVE; index += 1) {
    raw.scenarios.push(scenario(`Extra ${index}`, [], [step('Given I am on the payment step', 'checkout/payment', 'ready')]));
  }
  const many = renderPage(buildModel({ results: raw, config, requirements, openQuestions: [], staticFlows }), { flowImage: null });
  assert.equal((many.match(/<article class="scenario"/g) ?? []).length, 3 + FOLD_ABOVE);
  assert.equal((many.match(/<details open>/g) ?? []).length, 1, 'only the failing scenario is open');
});

test('scenarios are numbered within their flow, once per scenario', () => {
  const raw = results();
  raw.scenarios.push({ ...raw.scenarios[0], viewport: { name: 'Phone', width: 390, height: 844 } });
  const built = buildModel({ results: raw, config, requirements, openQuestions: [], staticFlows });
  assert.deepEqual(built.flows[0].scenarios.map((item) => item.number), [1, 2, 3, 1]);
  assert.deepEqual(built.requirements[0].scenarios, ['Scenario 1: Payment succeeds', 'Scenario 3: Receipt is offered']);
});

test('states are listed one screen to a row', async () => {
  const { statesMarkdown } = await import('../src/build/markdown.js');
  assert.equal(
    statesMarkdown(model()),
    ['| Screen | Shown | Missing |', '|---|---|---|', '| checkout/payment | ready | submitting: not shown; declined: failing |', '| checkout/done | loaded | None |'].join('\n'),
  );
});

test('the video: a caption leads its step, and screenshot moments are cut', async () => {
  const { leadTime } = await import('../src/index.js');
  const { shotCuts } = await import('../src/build/index.js');
  assert.equal(leadTime('Then I see it', 700), 700);
  assert.equal(leadTime('When I send a message with my name, email and text', 700), 350 + 22 * 50);
  assert.equal(leadTime('x'.repeat(300), 700), 1800);
  // Two screenshots close together become one cut. Steps with no full-page screenshot have none.
  assert.deepEqual(shotCuts([{ shotAt: [4000, 4300] }, {}, { shotAt: [4600, 4900] }, { shotAt: [9000, 9200] }]), [[0, 0.12], [3.4, 5.35], [8.4, 9.65]]);
  assert.deepEqual(shotCuts([]), []);
  // A step whose times are missing or broken is left out, not turned into a bad cut.
  assert.deepEqual(shotCuts([{ shotAt: [] }, { shotAt: [1000] }, { shotAt: [1000, null] }, { shotAt: ['a', 'b'] }]), []);

  const { cutFilter } = await import('../src/build/index.js');
  assert.equal(cutFilter([]), '');
  assert.equal(cutFilter([[0, 0.12], [3.8, 5.35]]), "select='not(between(t,0,0.12)+between(t,3.8,5.35))',setpts=N/FRAME_RATE/TB,");
});

test('assumed standard behaviour is listed once, and only when there is some', async () => {
  const { renderPage } = await import('../src/build/page.js');
  const without = model();
  assert.doesNotMatch(commentSections(without, []).join('\n'), /Assumed standard behaviour/);
  assert.doesNotMatch(renderPage(without, { flowImage: null }), /id="assumed"/);

  const built = buildModel({ results: results(), config, requirements, openQuestions: [], assumed: ['Dialogs close on Escape.'], staticFlows });
  assert.match(commentSections(built, []).join('\n'), /### Assumed standard behaviour\n\n[^\n]+\n\n- Dialogs close on Escape\./);
  assert.match(renderPage(built, { flowImage: null }), /<section id="assumed"[\s\S]*<li>Dialogs close on Escape\.<\/li>/);
});

test('the comment says which source is the truth when a design was rebuilt', () => {
  const text = commentSections(model(), []).join('\n\n');
  assert.match(text, /The prototype was rebuilt from the Figma design/);
  assert.match(text, /\| R3 \| Email a receipt \| Inferred from design \| Not covered \| None \|/);
  assert.match(text, /1\. Is a receipt needed\?/);
});

test('a long comment is split into parts that each fit the limit', () => {
  const sections = ['## Title\n\nIntro', `### Big\n\n${'line of text\n'.repeat(300)}`, '### End\n\nDone'];
  const parts = splitComment(sections, 1000);
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(part.length <= 1000, `part is ${part.length} characters`);
  assert.match(parts[0], /^_Part 1 of \d+_/);
  assert.equal(splitComment(['short'], 1000).length, 1);
  assert.doesNotMatch(splitComment(['short'], 1000)[0], /Part 1/);
});

test('videos go inside the page while they fit, and stay out once it is full', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { EMBED_VIDEO_LIMIT, renderPage } = await import('../src/build/page.js');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specsheet-video-'));
  try {
    const built = model();
    const scenarios = built.flows.flatMap((flow) => flow.scenarios);
    assert.ok(scenarios.length >= 2);
    // The first fits. The second would take the page past the limit.
    const sizes = [1024, EMBED_VIDEO_LIMIT];
    scenarios.slice(0, 2).forEach((scenario, index) => {
      scenario.videoFile = `videos/video-${index}.mp4`;
      scenario.videoPath = path.join(dir, `video-${index}.mp4`);
      fs.writeFileSync(scenario.videoPath, Buffer.alloc(sizes[index], 1));
    });

    const html = renderPage(built, { flowImage: null });
    const players = html.match(/<video [^>]*>/g) ?? [];
    assert.equal(players.length, 2);
    assert.match(players[0], /src="data:video\/mp4;base64,/);
    assert.match(players[1], /src="videos\/video-1\.mp4"/);
    assert.ok(html.length < EMBED_VIDEO_LIMIT, 'the large video is not in the page');
    // A video the page carries is named with no link: the page may be all the reader has.
    assert.match(html, />Video: video-0\.mp4</);
    assert.match(html, />Video: <a href="videos\/video-1\.mp4">videos\/video-1\.mp4<\/a></);

    // The same for a walkthrough video.
    const walkthrough = (bytes) => {
      const next = model();
      const file = path.join(dir, 'flow.mp4');
      fs.writeFileSync(file, Buffer.alloc(bytes, 1));
      next.flows[0].videos = [{ file: 'videos/flow.desktop.mp4', path: file, viewportLabel: 'Desktop', seconds: 75 }];
      return renderPage(next, { flowImage: null }).match(/<p class="scenario-meta">Walkthrough video.*?<\/p>/)[0];
    };
    assert.match(walkthrough(1024), /: flow\.desktop\.mp4<\/p>$/);
    assert.match(walkthrough(EMBED_VIDEO_LIMIT + 1), /: <a href="videos\/flow\.desktop\.mp4">videos\/flow\.desktop\.mp4<\/a><\/p>$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a flow video gets a player, and each scenario a link to its start', async () => {
  const { renderPage } = await import('../src/build/page.js');
  const { scenariosMarkdown } = await import('../src/build/markdown.js');
  const built = model();
  const flow = built.flows[0];
  flow.videos = [{ file: 'videos/flow.desktop.mp4', path: '/nowhere/flow.mp4', viewportLabel: 'Desktop', seconds: 75 }];
  flow.scenarios.forEach((scenario, index) => {
    scenario.chapter = { file: 'videos/flow.desktop.mp4', index: 0, start: index * 65.4 };
  });

  const html = renderPage(built, { flowImage: null });
  assert.equal((html.match(/<video /g) ?? []).length, 1);
  assert.match(html, /id="flow-0-video-0"[^>]*src="videos\/flow\.desktop\.mp4"/);
  assert.match(html, /href="videos\/flow\.desktop\.mp4#t=65" data-video="flow-0-video-0" data-start="65\.40">In the video at 1:05</);

  const text = scenariosMarkdown(flow, built);
  assert.match(text, /Walkthrough video \(Desktop\): flow\.desktop\.mp4\n- 0:00 Scenario 1: /);
  assert.match(text, /\n- 1:05 /);
});

test('the videos setting accepts flow, scenario and none only', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { loadConfig } = await import('../src/config.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specsheet-config-'));
  try {
    const write = (value) => fs.writeFileSync(path.join(dir, 'specsheet.config.json'), JSON.stringify(value));
    write({});
    assert.equal(loadConfig(dir).videos, 'flow');
    write({ videos: 'scenario' });
    assert.equal(loadConfig(dir).videos, 'scenario');
    write({ videos: 'all' });
    assert.throws(() => loadConfig(dir), /"videos" must be one of flow, scenario, none/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a caption stays up long enough to read, and never less than the pace', async () => {
  // The helper needs Playwright loaded, which is fine here: nothing is launched.
  const { readingTime } = await import('../src/index.js');
  assert.equal(readingTime('Then I see it', 3000), 3000);
  assert.equal(readingTime('Given I am on the Help page', 700), 700 + 45 * 27);
  assert.equal(readingTime('x'.repeat(200), 700), 4000);
});

test('an open question says who to ask and what is built if nobody answers', async () => {
  const { renderPage } = await import('../src/build/page.js');
  const openQuestions = [{ question: 'Is a receipt emailed?', who: 'Product', default: 'No receipt is sent.' }, 'Is a receipt needed?'];
  const built = buildModel({ results: results(), config, requirements, openQuestions, staticFlows });
  // A plain line and a full question come out in the same shape.
  assert.deepEqual(built.openQuestions[1], { question: 'Is a receipt needed?', who: null, default: null });

  const comment = commentSections(built, []).join('\n');
  assert.match(comment, /1\. Is a receipt emailed\?\n   - Ask: Product\n   - If unanswered: No receipt is sent\.\n2\. Is a receipt needed\?/);
  const page = renderPage(built, { flowImage: null });
  assert.match(page, /<li>Is a receipt emailed\?<span class="question-detail">Ask: Product<\/span><span class="question-detail">If unanswered: No receipt is sent\.<\/span><\/li>/);
  assert.match(page, /<li>Is a receipt needed\?<\/li>/);
  assert.match(page, /<span class="toc-long">Open questions<\/span><span class="toc-short">Questions<\/span><span class="toc-count">2<\/span>/);

  // Text that means something in Markdown is printed as written, on one line.
  const odd = buildModel({
    results: results(),
    config,
    requirements: requirements.map((item) => (item.id === 'R1' ? { ...item, note: 'Use *card*\nonly | no cash' } : item)),
    openQuestions: [{ question: 'Is `total_due` shown?', who: 'A | B', default: 'Not *shown*.' }, { who: 'Nobody', default: 'Nothing.' }],
    staticFlows,
  });
  const text = commentSections(odd, []).join('\n');
  assert.match(text, /- R1: Use \\\*card\\\* only \\\| no cash\n/);
  assert.match(text, /1\. Is \\`total\\_due\\` shown\?\n   - Ask: A \\\| B\n   - If unanswered: Not \\\*shown\\\*\./);
  // An entry with no question text is left out, not printed empty.
  assert.equal(odd.openQuestions.length, 1);
  assert.doesNotMatch(text, /Nobody/);
});

test('a decision made on a requirement is printed with it', async () => {
  const { renderPage } = await import('../src/build/page.js');
  const noted = requirements.map((item) => (item.id === 'R2' ? { ...item, note: 'The error stays until the card is changed.' } : item));
  const built = buildModel({ results: results(), config, requirements: noted, staticFlows });
  assert.match(commentSections(built, []).join('\n'), /\n\nNotes:\n- R2: The error stays until the card is changed\.\n/);
  assert.match(renderPage(built, { flowImage: null }), /<span class="req-note">Note: The error stays until the card is changed\.<\/span>/);
  // No notes, no heading for them.
  assert.doesNotMatch(commentSections(model(), []).join('\n'), /Notes:/);
});

test('user flow: an action is told apart from an answer by its colour', () => {
  const svg = renderFlowSvg(model());
  // Look at the labels on the arrows, not at the legend, which always has the blue box.
  const labels = [...svg.matchAll(/<g class="flow-label"[^>]*><rect[^>]*class="([^"]*)"\/>/g)].map((match) => match[1]);
  assert.ok(labels.length > 0);
  assert.ok(labels.every((name) => name === 'edge-label-box'), labels.join(', '));
  assert.match(svg, />An action</);
  assert.match(svg, /\.edge-label-box \{ fill: #e6f0ff;/);

  // A change nobody asked for keeps a plain box, so it is not read as an action.
  const raw = results();
  raw.scenarios = [scenario('Paid', ['R1'], [step('Given I am on the payment step', 'checkout/payment', 'ready'), step('When I pay', 'checkout/payment', 'submitting'), step('Then I see my order', 'checkout/done', 'loaded')])];
  const auto = renderFlowSvg(buildModel({ results: raw, config, requirements, staticFlows }));
  assert.match(auto, /class="edge-label-box edge-label-box-auto"\/><text[^>]*class="edge-label edge-label-auto">Automatically</);
});

test('the comment puts each scenario under its own heading, with its pictures under its steps', () => {
  const built = model();
  const flow = built.flows[0];
  const shot = (file) => ({ outFile: file, attach: true });
  flow.scenarios[0].steps[0].shot = shot('screens/01-ready.png');
  flow.scenarios[0].steps[2].shot = shot('screens/02-done.png');
  // The same screen in a later scenario: its picture is already in the comment.
  flow.scenarios[2].steps[1].shot = shot('screens/02-done.png');
  const files = [
    { path: 'handoff.html', kind: 'page', bytes: 10, description: 'The page' },
    { path: 'flow.png', kind: 'flow', bytes: 10, description: 'User flow' },
    { path: 'screens/01-ready.png', kind: 'screenshot', bytes: 10, description: 'Ready' },
    { path: 'screens/02-done.png', kind: 'screenshot', bytes: 10, description: 'Done' },
  ];

  const inline = commentSections(built, files, { images: 'inline' }).join('\n\n');
  assert.match(inline, /### User flow\n\n\[image: flow\.png\]/);
  // The block holds the steps alone, so "Step 3" is line 3 of it. The name and the IDs are above it.
  const block = '```gherkin\nGiven I am on the payment step\nWhen I pay with a valid card\nThen I see my order confirmation\n```';
  assert.ok(inline.includes(`#### Scenario 1: Payment succeeds (R1)\n\n${block}\n\n[image: 01-ready.png] Step 1\n\n[image: 02-done.png] Step 3\n`), inline);
  assert.equal(inline.split('[image: 02-done.png]').length, 2, 'a picture is placed once');
  // Pictures in the text are not listed again, and a file is named as the ticket will name it.
  assert.match(inline, /### Files\n\n- handoff\.html \(10 B\): The page$/);

  const attached = commentSections(built, files).join('\n\n');
  assert.doesNotMatch(attached, /\[image: /);
  assert.match(attached, /- 01-ready\.png \(10 B\): Ready/);
  assert.match(attached, /#### Scenario 2: Card is declined/);

  const both = commentSections(built, files, { images: 'both' }).join('\n\n');
  assert.match(both, /\[image: 01-ready\.png\]/);
  assert.match(both, /- 01-ready\.png \(10 B\): Ready/);
});

test('a picture in the comment never says its step again, only what the steps above it do not tell', () => {
  const phone = { name: 'Phone', width: 390, height: 844 };
  const comment = (change, scenarios = results().scenarios) => {
    const built = buildModel({ results: { ...results(), scenarios }, config, requirements, staticFlows });
    const files = change(built.flows[0].scenarios).map((name) => ({ path: `screens/${name}.png`, kind: 'screenshot', bytes: 10, description: name }));
    return commentSections(built, files, { images: 'inline' }).join('\n\n');
  };
  const show = (step, name) => {
    step.shot = { outFile: `screens/${name}.png`, attach: true };
    return name;
  };

  // A picture of the last step needs no words. A step that failed is named: the text above does not say it.
  const alone = comment(([paid, declined]) => [show(paid.steps[2], 'done'), show(declined.steps[2], 'declined')]);
  assert.match(alone, /```\n\n\[image: done\.png\]\n\n#### Scenario 2/);
  assert.match(alone, /\[image: declined\.png\] Fails: Then I see why it failed\n/);
  // An earlier step's picture stands under the last step, so it says which step it shows.
  assert.match(comment(([paid]) => [show(paid.steps[1], 'pay')]), /```\n\n\[image: pay\.png\] Step 2\n/);

  // The same scenario at two screen sizes.
  const [paid] = results().scenarios;
  const sizes = comment(([desktop, small]) => [show(desktop.steps[2], 'desktop'), show(small.steps[2], 'phone')], [paid, { ...paid, viewport: phone }]);
  assert.match(sizes, /\[image: desktop\.png\] Desktop\n\n\[image: phone\.png\] Phone\n/);
  const both = comment(
    ([desktop, small]) => [show(desktop.steps[0], 'start'), show(desktop.steps[2], 'desktop'), show(small.steps[2], 'phone')],
    [paid, { ...paid, viewport: phone }],
  );
  assert.match(both, /\[image: start\.png\] Desktop, step 1\n\n\[image: desktop\.png\] Desktop, step 3\n\n\[image: phone\.png\] Phone, step 3\n/);
  // The size is said for one picture too: the other size may be fine, or have its picture above.
  const failed = { ...paid, viewport: { ...phone, name: 'iPhone 15' }, status: 'failed', steps: paid.steps.map((step, index) => (index === 2 ? { ...step, status: 'failed', error: 'Expected: visible' } : step)) };
  const oneFails = comment(([, small]) => [show(small.steps[2], 'phone')], [paid, failed]);
  assert.match(oneFails, /```\n\n\[image: phone\.png\] iPhone 15, fails: Then I see my order confirmation\n/);

  // The text has the steps of the first size. From a step that only the other size has, its steps are named, not counted.
  const menu = { ...paid, viewport: phone, steps: [paid.steps[0], step('When I open the menu', 'checkout/payment', 'ready'), ...paid.steps.slice(1)] };
  const extra = comment(
    ([desktop, small]) => [show(desktop.steps[2], 'desktop'), show(small.steps[0], 'start'), show(small.steps[1], 'menu'), show(small.steps[3], 'phone')],
    [paid, menu],
  );
  assert.match(extra, /\] Desktop, step 3\n\n\[image: start\.png\] Phone, step 1\n\n\[image: menu\.png\] Phone, step: When I open the menu\n\n\[image: phone\.png\] Phone, step: Then I see my order confirmation\n/);

  // Steps are counted in the text the picture is under, so the shared start is not counted again.
  const shared = comment(
    ([first]) => [show(first.steps[0], 'start'), show(first.steps[1], 'pay'), show(first.steps[2], 'done')],
    results().scenarios.slice(0, 2),
  );
  assert.match(shared, /Background:\n  Given I am on the payment step\n```\n\n\[image: start\.png\]\n/);
  assert.match(shared, /\[image: pay\.png\] Step 1\n\n\[image: done\.png\] Step 2\n/);
});

test('a shared start that fails in some scenarios is shown under those, and once when it fails in all', () => {
  const opening = (failing) => {
    const scenarios = ['One', 'Two', 'Three'].map((title, index) => {
      const fails = failing.includes(index + 1);
      return scenario(title, [], [
        step('Given I am on the payment step', 'checkout/payment', 'ready', fails ? { status: 'failed', error: 'Expected: visible' } : {}),
        step('Then I see my card', 'checkout/payment', 'ready', fails ? { status: 'not-run' } : {}),
      ], fails ? 'failed' : 'passed');
    });
    const built = buildModel({ results: { ...results(), scenarios }, config, requirements: [], staticFlows: [] });
    // Where it works, every scenario starts on the same picture. A failure has one of its own.
    built.flows[0].scenarios.forEach((item, index) => {
      item.steps[0].shot = { outFile: failing.includes(index + 1) ? `screens/failed-${index + 1}.png` : 'screens/ready.png', attach: true };
    });
    const files = ['ready', 'failed-1', 'failed-2', 'failed-3'].map((name) => ({ path: `screens/${name}.png`, kind: 'screenshot', bytes: 10, description: name }));
    const text = commentSections(built, files, { images: 'inline', omit: ['findings', 'requirements', 'states', 'questions'] }).join('\n\n');
    return [...text.matchAll(/^(?:(Background):|#### (Scenario \d).*|\[image: (.*)\.png\](.*))$/gm)].map((match) => match[1] ?? match[2] ?? match[3] + match[4]);
  };
  const fails = ' Fails: Given I am on the payment step';
  assert.deepEqual(opening([]), ['Background', 'ready', 'Scenario 1', 'Scenario 2', 'Scenario 3']);
  assert.deepEqual(opening([1]), ['Background', 'ready', 'Scenario 1', `failed-1${fails}`, 'Scenario 2', 'Scenario 3']);
  assert.deepEqual(opening([2]), ['Background', 'ready', 'Scenario 1', 'Scenario 2', `failed-2${fails}`, 'Scenario 3']);
  assert.deepEqual(opening([1, 2, 3]), ['Background', `failed-1${fails}`, 'Scenario 1', 'Scenario 2', 'Scenario 3']);
});

test('every failure in a shared start has its picture, also when each scenario fails somewhere else', () => {
  const sizes = [{ name: 'Desktop', width: 1440, height: 900 }, { name: 'Phone', width: 390, height: 844 }];
  // For each scenario and size, the step it stops at: 1 or 2 of the start, or 0 when it passes.
  const pictures = (stops) => {
    const titles = ['Given I am on the payment step', 'And I have a card', 'Then I see it'];
    const scenarios = Object.entries(stops).flatMap(([title, at]) => at.map((stop, size) => {
      const steps = titles.map((text, index) => step(text, 'checkout/payment', `state-${index}`, stop && index + 1 >= stop ? { status: index + 1 === stop ? 'failed' : 'not-run' } : {}));
      return { ...scenario(title, [], steps, stop ? 'failed' : 'passed'), viewport: sizes[size] };
    }));
    const built = buildModel({ results: { ...results(), scenarios }, config, requirements: [], staticFlows: [] });
    const files = [];
    for (const item of built.flows[0].scenarios) {
      for (const [index, one] of item.steps.entries()) {
        // Where a step works, every scenario has the same picture of it. A failure has one of its own.
        if (one.status !== 'not-run') one.shot = { outFile: `screens/${one.status === 'failed' ? `${item.title}-fails` : 'ok'}-${index + 1}-${item.viewport.name}.png`, attach: true };
        if (one.shot) files.push({ path: one.shot.outFile, kind: 'screenshot', bytes: 10, description: '' });
      }
    }
    const text = commentSections(built, files, { images: 'inline', omit: ['findings', 'requirements', 'states', 'questions'] }).join('\n\n');
    return [...text.matchAll(/^(?:(Background):|#### (Scenario \d).*|\[image: (.*)\.png\](.*))$/gm)].map((match) => match[1] ?? match[2] ?? match[3] + match[4]);
  };
  // One stops at the first step and the other at the second, so neither step fails in both.
  assert.deepEqual(pictures({ A: [1], B: [2] }), [
    'Background', 'ok-1-Desktop Step 1',
    'Scenario 1', 'A-fails-1-Desktop Fails: Given I am on the payment step',
    'Scenario 2', 'B-fails-2-Desktop Fails: And I have a card',
  ]);
  // One stops on the desktop and the other on the phone. Each size shows the start from the one where it works.
  assert.deepEqual(pictures({ A: [1, 0], B: [0, 1] }), [
    'Background', 'ok-1-Desktop Desktop, step 1', 'ok-2-Desktop Desktop, step 2', 'ok-1-Phone Phone, step 1', 'ok-2-Phone Phone, step 2',
    'Scenario 1', 'A-fails-1-Desktop Desktop, fails: Given I am on the payment step', 'ok-3-Phone Phone, step 1',
    'Scenario 2', 'ok-3-Desktop Desktop, step 1', 'B-fails-1-Phone Phone, fails: Given I am on the payment step',
  ]);
  // Both stop at the same step on the phone, which is said once.
  assert.deepEqual(pictures({ A: [0, 1], B: [0, 1] }), [
    'Background', 'ok-1-Desktop Desktop, step 1', 'ok-2-Desktop Desktop, step 2', 'A-fails-1-Phone Phone, fails: Given I am on the payment step',
    'Scenario 1', 'ok-3-Desktop Desktop',
    'Scenario 2',
  ]);
});

test('a video has its place in the comment as well, and is then not listed again', async () => {
  const comment = (videos, images) => {
    const built = model();
    const flow = built.flows[0];
    const files = [{ path: 'handoff.html', kind: 'page', bytes: 10, description: 'The page' }];
    if (videos === 'flow') {
      flow.videos = [{ file: 'videos/checkout.desktop.mp4', viewportLabel: 'Desktop, 1440 × 900', seconds: 75 }];
      flow.scenarios.forEach((item, index) => (item.chapter = { file: 'videos/checkout.desktop.mp4', index: 0, start: index * 20 }));
      files.push({ path: 'videos/checkout.desktop.mp4', kind: 'video', bytes: 10, description: 'Walkthrough' });
    } else {
      flow.scenarios[0].videoFile = 'videos/paid.desktop.webm';
      files.push({ path: 'videos/paid.desktop.webm', kind: 'video', bytes: 10, description: 'Video of "Payment succeeds"' });
    }
    return commentSections(built, files, { images }).join('\n\n');
  };

  const walkthrough = comment('flow', 'inline');
  assert.match(walkthrough, /### Scenarios: Checkout\n\nWalkthrough video \(Desktop, 1440 × 900\):\n\n\[video: checkout\.desktop\.mp4\]\n\n- 0:00 Scenario 1: Payment succeeds\n- 0:20 Scenario 2/);
  assert.match(walkthrough, /### Files\n\n- handoff\.html \(10 B\): The page$/);
  assert.match(comment('scenario', 'inline'), /```\n\n\[video: paid\.desktop\.webm\]\n/);

  // Files that are only attached are named, as before.
  const attached = comment('flow', 'attached');
  assert.match(attached, /Walkthrough video \(Desktop, 1440 × 900\): checkout\.desktop\.mp4\n- 0:00 Scenario 1/);
  // The video of a second screen size starts a paragraph of its own, not a line of the list above it.
  const { videoChapterLines } = await import('../src/build/markdown.js');
  const videos = ['desktop', 'phone'].map((size) => ({ file: `videos/checkout.${size}.mp4`, viewportLabel: size }));
  const scenarios = [0, 1].map((index) => ({ number: 1, title: 'Paid', chapter: { index, start: 0 } }));
  assert.match(videoChapterLines({ videos, scenarios }).join('\n'), /\n- 0:00 Scenario 1: Paid\n\nWalkthrough video \(phone\)/);
  assert.match(attached, /- checkout\.desktop\.mp4 \(10 B\): Walkthrough$/);
  assert.doesNotMatch(attached, /\[video: /);

  const both = comment('flow', 'both');
  assert.match(both, /\[video: checkout\.desktop\.mp4\]/);
  assert.match(both, /- checkout\.desktop\.mp4 \(10 B\): Walkthrough$/);
});

test('a file has its place on a line of its own, not where a text happens to name it', async () => {
  const { hasPlace } = await import('../src/build/markdown.js');
  const file = { path: 'videos/checkout.desktop.mp4', kind: 'video', bytes: 10, description: 'Walkthrough' };
  const text = 'Show [video: checkout.desktop.mp4] on the page';
  const sections = (options) => {
    const built = buildModel({ results: results(), config, requirements: [{ id: 'R1', text, note: text, source: 'stated' }], openQuestions: [text], assumed: [text], staticFlows });
    built.flows[0].videos = [{ file: file.path, viewportLabel: 'Desktop, 1440 × 900', seconds: 75 }];
    return commentSections(built, [file], options);
  };
  assert.equal(hasPlace(file, sections({ images: 'inline' })), true);
  assert.equal(hasPlace(file, sections({ images: 'attached' })), false);
  // With the scenarios left out it has no place either, so it is in the list of files.
  const short = sections({ images: 'inline', omit: ['scenarios'] });
  assert.equal(hasPlace(file, short), false);
  assert.match(short.at(-1), /^### Files\n\n- checkout\.desktop\.mp4 /);
});

test('sections named in "omit" are left out of the comment and the page', async () => {
  const { renderPage } = await import('../src/build/page.js');
  const built = buildModel({ results: results(), config, requirements: [{ ...requirements[0], note: 'Cards only.' }, ...requirements.slice(1)], openQuestions: ['Is a receipt needed?'], assumed: ['Dialogs close on Escape.'], staticFlows });
  const files = [{ path: 'handoff.html', kind: 'page', bytes: 10, description: 'The page' }];

  const full = commentSections(built, files).join('\n\n');
  for (const heading of ['To be aware of', 'Requirements', 'States', 'Assumed standard behaviour', 'Open questions', 'Files']) assert.match(full, new RegExp(`### ${heading}`));
  assert.match(full, /- Ticket: SHOP-7/);
  assert.match(full, /Notes:\n- R1: Cards only\./);

  const omit = ['findings', 'states', 'assumed', 'questions', 'files', 'notes', 'ticketLink'];
  const text = commentSections(built, files, { omit }).join('\n\n');
  assert.doesNotMatch(text, /To be aware of|### States|Assumed standard behaviour|Open questions|### Files|Notes:|Ticket:/);
  assert.match(text, /### Requirements/);
  assert.match(text, /#### Scenario 1: /);

  built.meta.omit = omit;
  const html = renderPage(built, { flowImage: null, files });
  for (const id of ['states', 'assumed', 'questions']) {
    assert.doesNotMatch(html, new RegExp(`<section id="${id}"`));
    assert.doesNotMatch(html, new RegExp(`href="#${id}"`), `nothing links to ${id}`);
  }
  assert.doesNotMatch(html, /req-note">|open questions?<\/span>|states? not shown<\/span>/);
  assert.match(html, /<section id="requirements"/);
});

test('the config: sections, pictures and files for the ticket are checked', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { loadConfig, sourceLabel } = await import('../src/config.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specsheet-config-'));
  try {
    const load = (value) => {
      fs.writeFileSync(path.join(dir, 'specsheet.config.json'), JSON.stringify(value));
      return loadConfig(dir);
    };
    // The page opens with the findings, and the open questions are the author's to share.
    assert.deepEqual(load({}).comment, { omit: ['findings', 'questions', 'ticketLink'], images: 'inline', attach: ['page', 'flow', 'screenshots', 'videos', 'features'] });
    assert.deepEqual(load({}).omit, []);
    assert.deepEqual(load({ comment: { omit: [], images: 'both', attach: ['page'] } }).comment, { omit: [], images: 'both', attach: ['page'] });
    assert.throws(() => load({ omit: ['state'] }), /"omit" is a list of sections/);
    assert.throws(() => load({ comment: { omit: ['nope'] } }), /"comment\.omit"/);
    assert.throws(() => load({ comment: { images: 'embedded' } }), /"comment\.images"/);
    assert.throws(() => load({ comment: { attach: ['video'] } }), /"comment\.attach"/);
    assert.throws(() => load({ hide: '.dev' }), /"hide" is a list of CSS selectors/);
    assert.throws(() => load({ servers: ['localhost:4000 mock'] }), /"servers"/);
    assert.throws(() => load({ webServer: [{ url: 'http://localhost:1' }] }), /"webServer" needs a "command"/);
    assert.equal(load({ webServer: [{ command: 'a' }, { command: 'b' }] }).webServer.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // Any tool can be named, and a label is used as written.
  assert.equal(sourceLabel({ source: 'claude-code' }), 'Claude Code');
  assert.equal(sourceLabel({ source: 'claude-code', label: 'Onlook prototype' }), 'Onlook prototype');
  assert.equal(sourceLabel({ source: 'Onlook' }), 'Onlook');
  assert.equal(sourceLabel(null), 'Not stated');
});

test('a state is kept from the ticket only when every step that shows it says so', () => {
  const run = results();
  run.scenarios[0].steps[0].screenshot = '/a.png';
  run.scenarios[0].steps[0].attach = false;
  run.scenarios[1].steps[0].screenshot = '/b.png';
  run.scenarios[0].steps[2].screenshot = '/c.png';
  run.scenarios[0].steps[2].attach = false;
  const built = buildModel({ results: run, config, requirements, staticFlows });
  const state = (screen, name) => built.flows[0].screens.find((item) => item.name === screen).states.find((item) => item.name === name);
  assert.equal(state('checkout/payment', 'ready').attach, true, 'another scenario still wants it');
  assert.equal(state('checkout/done', 'loaded').attach, false);
});

test('the video: a long wait for a page is cut, with a moment kept either side', async () => {
  const { afterCuts, loadCuts, videoCuts } = await import('../src/build/index.js');
  // A quick page is left as it loaded.
  assert.deepEqual(loadCuts([{ waits: [[1000, 2500]] }]), []);
  assert.deepEqual(loadCuts([{ waits: [[1500, 9500]] }]), [[1.8, 8.9]]);
  assert.deepEqual(loadCuts([{ waits: 'soon' }, { waits: [[1, null]] }, {}]), []);
  // Together with the screenshot moments, in order, and joined where they meet.
  assert.deepEqual(videoCuts([{ waits: [[1500, 9500]], shotAt: [9000, 9300] }, { shotAt: [14000, 14200] }]), [[0, 0.12], [1.8, 9.75], [13.4, 14.65]]);
  assert.equal(afterCuts(12, [[0, 0.12], [1.8, 9.75]]).toFixed(2), '3.93');
  assert.equal(afterCuts(5, [[1.8, 9.75]]).toFixed(2), '1.80');
});

test('the video: an empty screen and a screen where nothing changes are found', async () => {
  const { quietStretches } = await import('../src/build/index.js');
  const { formatFindings, videoFindingText } = await import('../src/build/model.js');
  const size = 192 * 120;
  const blank = () => {
    const frame = new Uint8Array(size).fill(255);
    frame.fill(90, 0, 40); // a spinner
    return frame;
  };
  let seed = 0;
  const busy = () => {
    const frame = new Uint8Array(size).fill(255);
    seed += 1;
    frame.fill(20, seed * 500, seed * 500 + 3000);
    return frame;
  };
  const fixed = new Uint8Array(size).fill(255);
  fixed.fill(20, 0, 3000);
  const frames = [
    ...Array.from({ length: 4 }, blank), // the title card's two seconds: not judged
    ...Array.from({ length: 12 }, blank), // six seconds of nothing
    ...Array.from({ length: 6 }, busy),
    ...Array.from({ length: 14 }, () => fixed), // seven seconds of the same picture
    ...Array.from({ length: 4 }, busy),
    ...Array.from({ length: 4 }, blank), // two seconds: too short to say
  ];
  assert.deepEqual(quietStretches(frames, { fps: 2, from: 2 }), [
    { kind: 'blank', start: 2, seconds: 6 },
    { kind: 'still', start: 11.5, seconds: 6.5 },
  ]);
  assert.deepEqual(quietStretches([], { fps: 2 }), []);

  const text = videoFindingText({ kind: 'blank', seconds: 6.2, at: 4, file: 'flow.mp4', number: 1, step: 'Given I am on the page', before: false });
  assert.equal(text, 'Video: 6 s with nothing on screen at 0:04 of flow.mp4 (scenario 1, during "Given I am on the page")');
  const built = model();
  built.findings.video.push({ kind: 'still', seconds: 7, at: 65, file: 'flow.mp4', number: 2, step: 'When I pay', before: false });
  assert.match(formatFindings(built), /Video: 7 s where nothing changes at 1:05 of flow\.mp4 \(scenario 2, during "When I pay"\)/);
});

test('a run is told which addresses do not answer before it starts', async () => {
  const { neededAddresses, unanswered } = await import('../src/doctor.js');
  const base = { baseURL: 'http://localhost:3000', webServer: null, servers: ['http://localhost:4000'] };
  // Nothing starts the prototype, so it has to be up, along with what it needs.
  assert.deepEqual(neededAddresses(base), ['http://localhost:3000', 'http://localhost:4000']);
  // A server the run starts itself is not asked for.
  assert.deepEqual(neededAddresses({ ...base, webServer: { command: 'npm start' } }), ['http://localhost:4000']);
  assert.deepEqual(neededAddresses({ ...base, webServer: [{ command: 'a' }, { command: 'b', url: 'http://localhost:4000' }] }), []);
  assert.deepEqual(await unanswered(base, { check: async (address) => address.endsWith('3000') }), ['http://localhost:4000']);
});

test('a downloaded file: text is read, and only its first lines are shown', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { fileExcerpt, fileText } = await import('../src/index.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specsheet-file-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.txt'), '﻿Name\tState\r\nA\tactive\r\n');
    fs.writeFileSync(path.join(dir, 'b.bin'), Buffer.from([1, 0, 2]));
    assert.equal(fileText(path.join(dir, 'a.txt')), 'Name\tState\r\nA\tactive\r\n');
    assert.equal(fileText(path.join(dir, 'b.bin')), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(fileExcerpt('a\r\nb\nc\n', 2), { text: 'a\nb', more: 1 });
  assert.equal(fileExcerpt('x'.repeat(200)).text.length, 160);
});

test('a video player has the shape of the screen that was recorded, so nothing is cut off', async () => {
  const { renderPage } = await import('../src/build/page.js');
  const built = model();
  const flow = built.flows[0];
  flow.videos = [{ file: 'videos/flow.desktop.mp4', path: '/nowhere/flow.mp4', viewport: { name: 'Desktop', width: 1440, height: 1024 }, viewportLabel: 'Desktop', seconds: 75 }];
  flow.scenarios[0].videoFile = 'videos/one.mp4';
  const html = renderPage(built, { flowImage: null });
  assert.match(html, /id="flow-0-video-0" style="--w:1440;--h:1024"/);
  assert.match(html, /<video class="walkthrough no-copy" style="--w:1440;--h:900" controls/);
  assert.match(html, /aspect-ratio: var\(--w, 16\) \/ var\(--h, 10\)/);
});
