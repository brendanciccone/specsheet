// Turns the raw results of a run into the model every output is rendered from.

import { CONFIG_FILE, pageOmit } from '../config.js';
import { clock, openQuestion, plural, resolveKeywords, viewportLabel } from '../util.js';

const stateKey = (screen, state) => `${screen}/${state ?? ''}`;

/**
 * The steps in a scenario's source text that come after the last one that ran. The run is
 * followed there by title, not by count: a step inside an `if` can be in the source and not in
 * the run. One whose title is not there in those words counts as the next step.
 */
function neverRan(source, steps, passed) {
  const titles = source.map((item) => item.title.trim());
  const ran = steps.map((step) => step.title);
  let found = 0;
  let next = 0;
  for (const [index, title] of ran.entries()) {
    const ahead = titles.indexOf(title, found);
    // One that stands further back is from a loop or a function. The run goes on from there,
    // unless it only does again what it did before.
    const at = ahead < 0 ? titles.indexOf(title) : ahead;
    if (at < 0) next += 1;
    else if (at === ahead || ran.indexOf(title) === index) found = next = at + 1;
  }
  // A scenario that passed lists no more than its number of steps leaves over.
  if (passed) next = Math.max(next, ran.length);
  // The same words twice are two steps. One that ran as often as it is written so far has run.
  const times = (list, title) => list.filter((item) => item === title).length;
  return source.filter((_, index) => index >= next && times(titles.slice(0, index + 1), titles[index]) > times(ran, titles[index]));
}

function buildScenario(raw, staticScenario) {
  const steps = raw.steps.map((step) => ({ ...step }));

  // A failed step stops the scenario. Add the steps that never ran, from the source text. A
  // scenario that passed can have some too: at its end, or all of them, for another screen size.
  if (staticScenario) {
    for (const missing of neverRan(staticScenario.steps, steps, raw.status === 'passed')) {
      steps.push({
        index: steps.length,
        title: missing.title,
        screen: missing.screen,
        state: missing.state,
        status: 'not-run',
        checks: 0,
        error: null,
        screenshot: null,
      });
    }
  }

  const keywords = resolveKeywords(steps.map((step) => step.title));
  steps.forEach((step, index) => {
    step.resolvedKeyword = keywords[index];
    step.shot = null;
  });

  // Consecutive steps that land on the same screen and state share one screenshot,
  // taken after the last of them, when the page has settled and the checks have run.
  let index = 0;
  while (index < steps.length) {
    const step = steps[index];
    if (step.status === 'not-run') {
      index += 1;
      continue;
    }
    let last = index;
    if (step.screen) {
      while (
        last + 1 < steps.length &&
        steps[last + 1].status !== 'not-run' &&
        steps[last + 1].screen === step.screen &&
        steps[last + 1].state === step.state
      ) {
        last += 1;
      }
    }
    const group = steps.slice(index, last + 1);
    // A state only counts as shown when every step that lands on it passed.
    const groupPassed = group.every((item) => item.status === 'passed');
    for (const item of group) item.groupPassed = groupPassed;
    for (const item of group) {
      // A step can fail and the scenario go on, after a soft check. Its own screenshot shows why.
      const failed = item.status === 'failed';
      if (!item.screenshot || (item !== group.at(-1) && !failed)) continue;
      item.shot = {
        file: item.screenshot,
        screen: item.screen,
        state: item.state,
        failed,
        // A step can keep its screenshot on the page and out of what goes to the ticket.
        attach: item.attach !== false,
        verified: groupPassed && group.some((other) => other.checks > 0),
      };
    }
    index = last + 1;
  }

  // With a failed step, a scenario has not passed, whatever the run made of it.
  const failed = steps.some((step) => step.status === 'failed');
  const passed = raw.status === 'passed' && !failed;
  return {
    title: raw.title,
    flow: raw.flow,
    covers: raw.covers ?? [],
    viewport: raw.viewport,
    viewportLabel: viewportLabel(raw.viewport),
    status: passed ? 'passed' : 'failed',
    // It started and failed, and no step did: the error came from somewhere around them.
    outside: steps.length > 0 && !passed && !failed && raw.status !== 'skipped',
    rawStatus: raw.status,
    error: raw.error,
    durationMs: raw.durationMs,
    video: raw.video,
    steps,
  };
}

export function buildModel({ results, config, requirements, openQuestions = [], assumed = [], staticFlows = [] }) {
  const staticByKey = new Map();
  for (const flow of staticFlows) {
    for (const scenario of flow.scenarios) staticByKey.set(`${flow.name}::${scenario.title}`, scenario);
  }

  // Flows, in the order they first appear.
  const flows = [];
  const flowByName = new Map();
  for (const raw of results.scenarios) {
    let flow = flowByName.get(raw.flow);
    if (!flow) {
      flow = { name: raw.flow, scenarios: [], declared: {}, notApplicable: {} };
      flowByName.set(raw.flow, flow);
      flows.push(flow);
    }
    for (const [screen, states] of Object.entries(raw.declaredStates ?? {})) {
      flow.declared[screen] = [...new Set([...(flow.declared[screen] ?? []), ...states])];
    }
    Object.assign(flow.notApplicable, raw.notApplicable ?? {});
    flow.scenarios.push(buildScenario(raw, staticByKey.get(`${raw.flow}::${raw.title}`)));
  }

  // Number the scenarios of each flow, so they can be referred to and found quickly.
  // A scenario run at two screen sizes keeps one number.
  for (const flow of flows) {
    const numbers = new Map();
    for (const scenario of flow.scenarios) {
      if (!numbers.has(scenario.title)) numbers.set(scenario.title, numbers.size + 1);
      scenario.number = numbers.get(scenario.title);
    }
  }

  // Screens and states for each flow: what was declared, and what a passing step reached.
  for (const flow of flows) {
    const reached = new Map();
    const failing = new Map();
    for (const scenario of flow.scenarios) {
      for (const step of scenario.steps) {
        if (!step.screen || step.status === 'not-run') continue;
        if (!step.groupPassed) {
          failing.set(stateKey(step.screen, step.state), { screen: step.screen, state: step.state });
          continue;
        }
        const key = stateKey(step.screen, step.state);
        const entry = reached.get(key) ?? { screen: step.screen, state: step.state, shots: [] };
        if (step.shot) entry.shots.push({ ...step.shot, viewport: scenario.viewport, scenario: scenario.title });
        reached.set(key, entry);
      }
    }

    const screens = new Map();
    const ensure = (screen) => {
      if (!screens.has(screen)) screens.set(screen, { name: screen, states: [] });
      return screens.get(screen);
    };
    for (const [screen, states] of Object.entries(flow.declared)) {
      for (const state of states) {
        const key = stateKey(screen, state);
        const hit = reached.get(key);
        const reason = flow.notApplicable[key] ?? null;
        ensure(screen).states.push({
          name: state,
          declared: true,
          status: hit ? 'reached' : failing.has(key) ? 'failing' : reason ? 'not-applicable' : 'missing',
          reason,
          shots: hit?.shots ?? [],
        });
      }
    }
    for (const entry of reached.values()) {
      const screen = ensure(entry.screen);
      if (entry.state == null) continue;
      if (screen.states.some((state) => state.name === entry.state)) continue;
      screen.states.push({ name: entry.state, declared: false, status: 'reached', reason: null, shots: entry.shots });
    }
    for (const [key, entry] of failing) {
      if (reached.has(key) || entry.state == null) continue;
      const screen = ensure(entry.screen);
      if (screen.states.some((state) => state.name === entry.state)) continue;
      screen.states.push({ name: entry.state, declared: false, status: 'failing', reason: null, shots: [] });
    }
    flow.screens = [...screens.values()];
    // A state's screenshot goes to the ticket unless every step that shows it says not to.
    for (const screen of flow.screens) {
      for (const state of screen.states) state.attach = !state.shots.length || state.shots.some((shot) => shot.attach !== false);
    }
  }

  const allScenarios = flows.flatMap((flow) => flow.scenarios);
  const knownIds = new Set(requirements.map((item) => item.id));

  const requirementRows = requirements.map((item) => {
    const covering = allScenarios.filter((scenario) => scenario.covers.includes(item.id));
    let status = 'not-covered';
    if (covering.length) status = covering.every((scenario) => scenario.status === 'passed') ? 'covered' : 'failing';
    // Each covering scenario once, however many screen sizes it ran at. Two flows can
    // have a scenario of the same name, so the flow is part of what identifies it.
    const proof = [];
    for (const scenario of covering) {
      if (proof.some((entry) => entry.flow === scenario.flow && entry.title === scenario.title)) continue;
      proof.push({ flow: scenario.flow, title: scenario.title, label: `Scenario ${scenario.number}: ${scenario.title}` });
    }
    return { ...item, status, scenarios: proof.map((entry) => entry.label), proof };
  });

  // `video` is filled in by the build, once the videos exist to be looked at.
  const findings = { failedSteps: [], outside: [], unverified: [], missingStates: [], uncovered: [], unknownIds: [], noSteps: [], video: [] };
  for (const flow of flows) {
    for (const scenario of flow.scenarios) {
      if (scenario.steps.length === 0) {
        findings.noSteps.push({ flow: flow.name, scenario: scenario.title, error: scenario.error });
      }
      if (scenario.outside) {
        findings.outside.push({ flow: flow.name, scenario: scenario.title, viewport: scenario.viewportLabel, error: scenario.error });
      }
      for (const step of scenario.steps) {
        if (step.status === 'failed') {
          findings.failedSteps.push({
            flow: flow.name,
            scenario: scenario.title,
            viewport: scenario.viewportLabel,
            step: step.title,
            error: step.error,
          });
        }
        if (step.status === 'passed' && step.resolvedKeyword === 'Then' && step.checks === 0) {
          findings.unverified.push({ flow: flow.name, scenario: scenario.title, step: step.title });
        }
      }
      for (const id of scenario.covers) {
        if (!knownIds.has(id)) findings.unknownIds.push({ scenario: scenario.title, id });
      }
    }
    for (const screen of flow.screens) {
      for (const state of screen.states) {
        if (state.status === 'missing') findings.missingStates.push({ flow: flow.name, screen: screen.name, state: state.name });
      }
    }
  }
  findings.uncovered = requirementRows.filter((item) => item.status === 'not-covered').map((item) => item.id);
  // The same Then step can be unverified at several screen sizes. Report it once.
  findings.unverified = findings.unverified.filter(
    (item, index, list) =>
      list.findIndex((other) => other.scenario === item.scenario && other.step === item.step) === index,
  );

  const questions = openQuestions.map(openQuestion).filter((entry) => entry.question);
  const executed = allScenarios.flatMap((scenario) => scenario.steps);
  const counts = {
    flows: flows.length,
    scenarios: allScenarios.length,
    scenariosPassed: allScenarios.filter((scenario) => scenario.status === 'passed').length,
    steps: executed.length,
    stepsPassed: executed.filter((step) => step.status === 'passed').length,
    stepsFailed: executed.filter((step) => step.status === 'failed').length,
    stepsNotRun: executed.filter((step) => step.status === 'not-run').length,
    requirements: requirementRows.length,
    requirementsCovered: requirementRows.filter((item) => item.status === 'covered').length,
    statesReached: flows.flatMap((flow) => flow.screens.flatMap((screen) => screen.states)).filter((s) => s.status === 'reached').length,
    statesMissing: findings.missingStates.length,
    openQuestions: questions.length,
  };

  return {
    meta: {
      title: config.title || 'Design handoff',
      ticket: config.ticket,
      design: config.design,
      data: config.data,
      format: config.format,
      omit: pageOmit(config),
      viewports: config.viewports,
      viewportLabels: config.viewports.map(viewportLabel),
      ranAt: results.finishedAt,
    },
    requirements: requirementRows,
    openQuestions: questions,
    assumed,
    flows,
    findings,
    errors: results.errors ?? [],
    counts,
    passed: counts.scenarios > 0 && counts.scenariosPassed === counts.scenarios,
  };
}

/** One video finding as a line: what was seen, for how long, when, and in which step. */
export function videoFindingText(item) {
  const what = item.kind === 'blank' ? 'with nothing on screen' : 'where nothing changes';
  const where = [`scenario ${item.number}`, item.step ? `${item.before ? 'before' : 'during'} "${item.step}"` : null].filter(Boolean).join(', ');
  const file = item.file ? ` of ${item.file}` : '';
  return `Video: ${Math.round(item.seconds)} s ${what} at ${clock(item.at)}${file} (${where})`;
}

/**
 * Where the open questions are, to say at the end of a run. They are kept out of the page and
 * the comment until the person handing off is asked. Null when there are none, or when the
 * config leaves the section out altogether.
 */
export function questionsNote(model, config) {
  const count = model.openQuestions.length;
  if (!count || config.omit.includes('questions')) return null;
  if (!config.comment.omit.includes('questions')) return `${plural(count, 'open question')} on the page and in the comment.`;
  const omit = config.comment.omit.filter((name) => name !== 'questions');
  return (
    `${plural(count, 'open question')} left out of the page and the comment. Ask the person handing off whether to include ${count === 1 ? 'it' : 'them'}.\n` +
    `To include ${count === 1 ? 'it' : 'them'} in both: set "omit" under "comment" to ${JSON.stringify(omit)} in ${CONFIG_FILE}, then run "specsheet build <folder>".`
  );
}

/** The findings as short plain text, for the terminal and for Claude to read. */
export function formatFindings(model) {
  const { counts, findings } = model;
  const lines = [];
  lines.push(
    `Run: ${counts.scenariosPassed} of ${counts.scenarios} scenarios passed, ` +
      `${counts.stepsPassed} of ${counts.steps} steps passed.`,
  );

  if (model.errors.length) {
    lines.push('', 'The scenario files could not be loaded:');
    for (const error of model.errors) lines.push(...error.split('\n').map((line) => `  ${line}`));
  }
  if (findings.noSteps.length) {
    lines.push('', 'Scenarios that could not start:');
    for (const item of findings.noSteps) {
      lines.push(`  - ${item.flow} / ${item.scenario}`);
      if (item.error) lines.push(...item.error.split('\n').map((line) => `      ${line}`));
    }
  }
  if (findings.failedSteps.length) {
    lines.push('', 'Failed steps (the prototype does not do what the scenario says):');
    for (const item of findings.failedSteps) {
      lines.push(`  - ${item.flow} / ${item.scenario} (${item.viewport})`);
      lines.push(`    ${item.step}`);
      if (item.error) lines.push(...item.error.split('\n').map((line) => `      ${line}`));
    }
  }
  if (findings.outside.length) {
    lines.push('', 'Scenarios that failed outside their steps (something before, between or after them went wrong):');
    for (const item of findings.outside) {
      lines.push(`  - ${item.flow} / ${item.scenario} (${item.viewport})`);
      if (item.error) lines.push(...item.error.split('\n').map((line) => `      ${line}`));
    }
  }
  if (findings.unverified.length) {
    lines.push('', 'Unverified "Then" steps (no check inside the step):');
    for (const item of findings.unverified) lines.push(`  - ${item.scenario}: ${item.step}`);
  }
  if (findings.missingStates.length) {
    lines.push('', 'States never reached (declared, but no step lands on them):');
    for (const item of findings.missingStates) lines.push(`  - ${item.screen}: ${item.state}`);
  }
  const failing = model.requirements.filter((item) => item.status === 'failing');
  if (findings.uncovered.length || failing.length) {
    lines.push('', 'Requirements not proven:');
    for (const id of findings.uncovered) lines.push(`  - ${id}: no scenario covers it`);
    for (const item of failing) lines.push(`  - ${item.id}: a covering scenario fails`);
  }
  if (findings.unknownIds.length) {
    lines.push('', 'Scenarios that name a requirement id that is not in requirements.json:');
    for (const item of findings.unknownIds) lines.push(`  - ${item.scenario}: ${item.id}`);
  }
  if (findings.video?.length) {
    lines.push('', 'Video (a stretch the viewer would sit through with nothing to see):');
    for (const item of findings.video) lines.push(`  - ${videoFindingText(item)}`);
  }
  const clean =
    !findings.video?.length &&
    !findings.failedSteps.length &&
    !findings.outside.length &&
    !findings.unverified.length &&
    !findings.missingStates.length &&
    !findings.uncovered.length &&
    !failing.length &&
    !findings.unknownIds.length &&
    !findings.noSteps.length &&
    !model.errors.length;
  if (clean) lines.push('', 'No findings.');
  return lines.join('\n');
}
